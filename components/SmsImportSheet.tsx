'use client';
import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, Loader2, MessageSquareText, Trash2, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import { parseSmsMessages, type BulkEntryPayload } from '@/lib/api';
import type { SmsParseCandidate } from '@/lib/sms/types';
import {
  ENTRY_TYPES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  PAYMENT_MODES,
  type AnyCategory,
  type EntryType,
  type PaymentMode,
} from '@/lib/constants';
import { CATEGORY_META, MODE_META } from '@/lib/meta';
import { capitalize, parseAmountInput, todayIST, uid } from '@/lib/format';

interface ReviewRow {
  id: string;
  rawSms: string;
  matched: boolean;
  bankName: string | null;
  amountText: string;
  type: EntryType;
  category: AnyCategory;
  mode: PaymentMode;
  spentOn: string;
  personName: string;
  isPossiblePerson: boolean;
  referenceNumber: string | null;
  note: string;
}

function toReviewRow(c: SmsParseCandidate): ReviewRow {
  return {
    id: c.id,
    rawSms: c.rawSms,
    matched: c.matched,
    bankName: c.bankName,
    amountText: c.amountPaise != null ? String(c.amountPaise / 100) : '',
    type: c.type,
    category: c.category,
    mode: c.mode || 'upi',
    spentOn: c.spentOn,
    personName: c.personName || '',
    isPossiblePerson: c.isPossiblePerson,
    referenceNumber: c.referenceNumber,
    note: c.note || '',
  };
}

export default function SmsImportSheet() {
  const { smsSheetOpen, setSmsSheetOpen, confirmAndSaveEntries, toast } = useStore();

  if (!smsSheetOpen) return null;

  return (
    <SmsImportModal
      onClose={() => setSmsSheetOpen(false)}
      onSave={confirmAndSaveEntries}
      onToast={(kind, message) => toast({ kind, message })}
    />
  );
}

function SmsImportModal({
  onClose,
  onSave,
  onToast,
}: {
  onClose: () => void;
  onSave: (items: BulkEntryPayload[]) => Promise<void>;
  onToast: (kind: 'error' | 'warn' | 'info' | 'success', message: string) => void;
}) {
  const today = todayIST();
  const [step, setStep] = useState<'paste' | 'review'>('paste');
  const [rawText, setRawText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleParse = async () => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      onToast('warn', 'Paste at least one bank SMS message first.');
      return;
    }

    setParsing(true);
    try {
      const candidates = await parseSmsMessages(trimmed);
      if (candidates.length === 0) {
        onToast('warn', 'No SMS messages could be parsed.');
        return;
      }
      setRows(candidates.map(toReviewRow));
      setTouched(false);
      setStep('review');
    } catch (err: any) {
      onToast('error', err?.message || 'Failed to parse SMS messages.');
    } finally {
      setParsing(false);
    }
  };

  const updateRow = (id: string, patch: Partial<ReviewRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const handleTypeChange = (row: ReviewRow, nextType: EntryType) => {
    let nextCategory = row.category;
    if (nextType === 'income' && !(INCOME_CATEGORIES as readonly string[]).includes(nextCategory)) {
      nextCategory = 'other_income';
    } else if (
      nextType === 'expense' &&
      !(EXPENSE_CATEGORIES as readonly string[]).includes(nextCategory)
    ) {
      nextCategory = 'other';
    } else if (nextType === 'lent') {
      nextCategory = 'other';
    } else if (nextType === 'borrowed') {
      nextCategory = 'other_income';
    }
    updateRow(row.id, { type: nextType, category: nextCategory });
  };

  const validateRow = (r: ReviewRow) => {
    const amt = parseAmountInput(r.amountText);
    const amountValid = amt !== null && amt > 0 && amt <= 10_000_000;
    const personValid =
      r.type !== 'lent' && r.type !== 'borrowed' ? true : r.personName.trim().length > 0;
    const dateValid = Boolean(r.spentOn) && r.spentOn <= today;
    return {
      amt,
      amountValid,
      personValid,
      dateValid,
      valid: amountValid && personValid && dateValid,
    };
  };

  const handleBulkSave = async () => {
    setTouched(true);
    if (rows.length === 0) return;

    const validations = rows.map(validateRow);
    if (validations.some((v) => !v.valid)) {
      onToast('warn', 'Please fix highlighted fields before saving.');
      return;
    }

    setSaving(true);
    try {
      const payload: BulkEntryPayload[] = rows.map((r, i) => ({
        clientId: uid(),
        rawText: r.rawSms.slice(0, 500),
        source: 'sms',
        amountPaise: Math.round((validations[i].amt ?? 0) * 100),
        type: r.type,
        category: r.category,
        mode: r.mode,
        personName:
          r.type === 'lent' || r.type === 'borrowed'
            ? capitalize(r.personName.trim())
            : r.personName.trim() || null,
        note: r.note.trim() ? capitalize(r.note.trim()) : null,
        isSettled: false,
        referenceNumber: r.referenceNumber,
        spentOn: r.spentOn,
        spentAt: new Date(`${r.spentOn}T12:00:00+05:30`).toISOString(),
        parseStatus: 'manual',
      }));

      await onSave(payload);
      onClose();
    } catch (err: any) {
      onToast('error', err?.message || 'Failed to save imported entries.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="Bulk bank SMS import"
    >
      <div className="anim-fade absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onClose} />
      <div className="anim-sheet relative flex max-h-[92dvh] w-full max-w-[430px] flex-col rounded-t-[28px] bg-surface shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="flex items-center gap-2.5">
            {step === 'review' && (
              <button
                type="button"
                aria-label="Back to paste"
                onClick={() => setStep('paste')}
                className="grid h-8 w-8 place-items-center rounded-full bg-tint text-ink hover:opacity-80"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div>
              <h2 className="text-[18px] font-semibold text-ink">
                {step === 'paste' ? 'Import Bank SMS' : `Review (${rows.length})`}
              </h2>
              <p className="text-[12.5px] text-ink2">
                {step === 'paste'
                  ? 'Paste one or multiple bank debit/credit SMS messages'
                  : 'Edit any field before saving to your ledger'}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-full bg-tint text-ink hover:opacity-80"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        {step === 'paste' ? (
          <div className="overflow-y-auto px-5 py-4 space-y-4">
            <div className="flex items-start gap-2.5 rounded-2xl bg-tint px-3.5 py-3 text-[13px] text-ink2">
              <MessageSquareText size={16} className="mt-0.5 shrink-0 text-ink" />
              <span>
                Structured fields (amount, date, recipient, RRN) are extracted locally via bank
                templates. Nothing is saved until you review.
              </span>
            </div>

            <textarea
              rows={7}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={`Paste bank SMS messages (one per line or separated by blank lines)...\n\nExample:\nSent Rs.20.00 from A/c *4368 on 26-11-26 to Shri Shri Balaji swadisht Pani.RRN 633014734163.Avl Bal Rs.2727.03`}
              className="w-full rounded-2xl border border-line bg-bg p-3.5 text-[14px] leading-relaxed text-ink placeholder:text-muted outline-none focus:border-s1"
            />
          </div>
        ) : (
          <div className="overflow-y-auto px-5 py-4 space-y-4">
            {rows.length === 0 ? (
              <p className="py-8 text-center text-[14px] text-ink2">
                All rows removed. Go back to paste more SMS messages.
              </p>
            ) : (
              rows.map((row, idx) => {
                const v = validateRow(row);
                const isLendBorrow = row.type === 'lent' || row.type === 'borrowed';
                const availableCats =
                  row.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

                return (
                  <div
                    key={row.id}
                    className="space-y-3 rounded-2xl border border-line bg-bg p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">
                          #{idx + 1} • {row.bankName || 'Unmatched SMS'}
                          {row.referenceNumber ? ` • RRN ${row.referenceNumber}` : ''}
                        </span>
                        <p className="mt-0.5 line-clamp-2 text-[12px] text-ink2">
                          {row.rawSms}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Remove row"
                        onClick={() => removeRow(row.id)}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-tint hover:text-danger"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>

                    {row.isPossiblePerson && (
                      <div className="rounded-xl border border-line bg-warn-bg p-3">
                        <div className="flex items-start gap-2 text-[12.5px] font-medium text-ink">
                          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                          <span>
                            &ldquo;{row.personName || row.note}&rdquo; looks like a person. Log as a
                            regular expense or lending money?
                          </span>
                        </div>
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleTypeChange(row, 'expense')}
                            className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${
                              row.type === 'expense'
                                ? 'border-ink bg-ink text-bg'
                                : 'border-line bg-surface text-ink'
                            }`}
                          >
                            Regular Expense
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTypeChange(row, 'lent')}
                            className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors ${
                              row.type === 'lent'
                                ? 'border-ink bg-ink text-bg'
                                : 'border-line bg-surface text-ink'
                            }`}
                          >
                            Lent Money
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-4 gap-1 rounded-xl bg-tint p-1">
                      {ENTRY_TYPES.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => handleTypeChange(row, t)}
                          className={`rounded-lg py-1.5 text-[12px] font-semibold capitalize transition-all ${
                            row.type === t
                              ? 'bg-surface text-ink shadow-sm'
                              : 'text-ink2 hover:text-ink'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="mb-1 block text-[11.5px] font-medium text-ink2">
                          Amount (₹)
                        </label>
                        <input
                          type="number"
                          step="any"
                          inputMode="decimal"
                          value={row.amountText}
                          onChange={(e) => updateRow(row.id, { amountText: e.target.value })}
                          className={`h-10 w-full rounded-xl border bg-surface px-3 text-[15px] font-bold text-ink outline-none focus:border-s1 ${
                            touched && !v.amountValid ? 'border-danger' : 'border-line'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11.5px] font-medium text-ink2">
                          Date
                        </label>
                        <input
                          type="date"
                          max={today}
                          value={row.spentOn}
                          onChange={(e) => updateRow(row.id, { spentOn: e.target.value })}
                          className={`h-10 w-full rounded-xl border bg-surface px-3 text-[13px] text-ink outline-none focus:border-s1 ${
                            touched && !v.dateValid ? 'border-danger' : 'border-line'
                          }`}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {isLendBorrow ? (
                        <div>
                          <label className="mb-1 block text-[11.5px] font-medium text-ink2">
                            Person Name *
                          </label>
                          <input
                            type="text"
                            maxLength={100}
                            value={row.personName}
                            onChange={(e) => updateRow(row.id, { personName: e.target.value })}
                            placeholder="Person name"
                            className={`h-10 w-full rounded-xl border bg-surface px-3 text-[13.5px] text-ink outline-none focus:border-s1 ${
                              touched && !v.personValid ? 'border-danger' : 'border-line'
                            }`}
                          />
                        </div>
                      ) : (
                        <div>
                          <label className="mb-1 block text-[11.5px] font-medium text-ink2">
                            Category
                          </label>
                          <select
                            value={row.category}
                            onChange={(e) =>
                              updateRow(row.id, { category: e.target.value as AnyCategory })
                            }
                            className="h-10 w-full rounded-xl border border-line bg-surface px-2.5 text-[13.5px] text-ink outline-none focus:border-s1"
                          >
                            {availableCats.map((cat) => (
                              <option key={cat} value={cat}>
                                {CATEGORY_META[cat]?.label || cat}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="mb-1 block text-[11.5px] font-medium text-ink2">
                          Mode
                        </label>
                        <select
                          value={row.mode}
                          onChange={(e) =>
                            updateRow(row.id, { mode: e.target.value as PaymentMode })
                          }
                          className="h-10 w-full rounded-xl border border-line bg-surface px-2.5 text-[13.5px] text-ink outline-none focus:border-s1"
                        >
                          {PAYMENT_MODES.filter((m) => m !== 'unknown').map((m) => (
                            <option key={m} value={m}>
                              {MODE_META[m]?.label || m}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11.5px] font-medium text-ink2">
                        Note / Recipient
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={row.note}
                        onChange={(e) => updateRow(row.id, { note: e.target.value })}
                        className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13.5px] text-ink outline-none focus:border-s1"
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center gap-3 border-t border-line px-5 py-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          {step === 'paste' ? (
            <button
              type="button"
              disabled={parsing || !rawText.trim()}
              onClick={handleParse}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-accent text-[16px] font-semibold text-accent-ink shadow-md hover:opacity-95 active:scale-[0.98] disabled:opacity-50 transition-all"
            >
              {parsing && <Loader2 size={18} className="animate-spin" />}
              <span>{parsing ? 'Parsing SMS...' : 'Parse SMS'}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="h-12 rounded-2xl border border-line px-5 text-[15px] font-semibold text-ink hover:bg-tint"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || rows.length === 0}
                onClick={handleBulkSave}
                className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-accent text-[16px] font-semibold text-accent-ink shadow-md hover:opacity-95 active:scale-[0.98] disabled:opacity-50 transition-all"
              >
                {saving && <Loader2 size={18} className="animate-spin" />}
                <span>{saving ? 'Saving...' : `Save ${rows.length} ${rows.length === 1 ? 'Entry' : 'Entries'}`}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
