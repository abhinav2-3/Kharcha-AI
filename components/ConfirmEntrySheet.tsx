'use client';
import { useEffect, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { useStore } from '@/lib/store';
import type { ConfirmationCandidate, BulkEntryPayload } from '@/lib/api';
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
import { capitalize, parseAmountInput, todayIST } from '@/lib/format';

interface EditableCandidate {
  clientId: string;
  rawText: string;
  source: ConfirmationCandidate['source'];
  amountText: string;
  type: EntryType;
  category: AnyCategory;
  mode: PaymentMode;
  personName: string;
  note: string;
  spentOn: string;
  ambiguityReason: string | null;
}

export default function ConfirmEntrySheet() {
  const {
    pendingConfirmation,
    setPendingConfirmation,
    confirmAndSaveEntries,
    toast,
  } = useStore();

  if (!pendingConfirmation || pendingConfirmation.length === 0) return null;

  return (
    <ConfirmForm
      candidates={pendingConfirmation}
      onClose={() => setPendingConfirmation(null)}
      onSave={confirmAndSaveEntries}
      onError={(msg) => toast({ kind: 'error', message: msg })}
    />
  );
}

function ConfirmForm({
  candidates,
  onClose,
  onSave,
  onError,
}: {
  candidates: ConfirmationCandidate[];
  onClose: () => void;
  onSave: (items: BulkEntryPayload[]) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const today = todayIST();
  const [items, setItems] = useState<EditableCandidate[]>(() =>
    candidates.map((c) => ({
      clientId: c.clientId,
      rawText: c.rawText,
      source: c.source,
      amountText: c.amount != null ? String(c.amount / 100) : '',
      type: c.type,
      category: c.category,
      mode: c.mode || 'cash',
      personName: c.personName || '',
      note: c.note || '',
      spentOn: c.spentOn || today,
      ambiguityReason: c.ambiguityReason,
    }))
  );
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const updateItem = (idx: number, patch: Partial<EditableCandidate>) => {
    setItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const handleTypeChange = (idx: number, nextType: EntryType) => {
    const current = items[idx];
    let nextCategory = current.category;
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
    updateItem(idx, { type: nextType, category: nextCategory });
  };

  const validateItem = (item: EditableCandidate) => {
    const amt = parseAmountInput(item.amountText);
    const amountValid = amt !== null && amt > 0 && amt <= 10_000_000;
    const personValid =
      item.type !== 'lent' && item.type !== 'borrowed'
        ? true
        : item.personName.trim().length > 0;
    const dateValid = Boolean(item.spentOn) && item.spentOn <= today;
    return { amt, amountValid, personValid, dateValid, valid: amountValid && personValid && dateValid };
  };

  const handleConfirm = async () => {
    setTouched(true);
    const validated = items.map(validateItem);
    if (validated.some((v) => !v.valid)) return;

    setSaving(true);
    try {
      const payload: BulkEntryPayload[] = items.map((item, i) => ({
        clientId: item.clientId,
        rawText: item.rawText,
        source: item.source,
        amountPaise: Math.round((validated[i].amt ?? 0) * 100),
        type: item.type,
        category: item.category,
        mode: item.mode,
        personName:
          item.type === 'lent' || item.type === 'borrowed'
            ? capitalize(item.personName.trim())
            : item.personName.trim() || null,
        note: item.note.trim() ? capitalize(item.note.trim()) : null,
        isSettled: false,
        spentOn: item.spentOn,
        spentAt: new Date(`${item.spentOn}T12:00:00+05:30`).toISOString(),
        parseStatus: 'manual',
      }));

      await onSave(payload);
      onClose();
    } catch (err: any) {
      onError(err?.message || 'Could not save entry. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm transaction details"
    >
      <div className="anim-fade absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onClose} />
      <div className="anim-sheet relative flex max-h-[92dvh] w-full max-w-[430px] flex-col rounded-t-[28px] bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2 className="text-[18px] font-semibold text-ink">Confirm Before Saving</h2>
            <p className="text-[12.5px] text-ink2">Verify type, person, and amount</p>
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

        <div className="overflow-y-auto px-5 py-4 space-y-5">
          {items.map((item, idx) => {
            const v = validateItem(item);
            const isLendBorrow = item.type === 'lent' || item.type === 'borrowed';
            const availableCats =
              item.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

            return (
              <div
                key={item.clientId}
                className="space-y-4 rounded-2xl border border-line bg-bg p-4"
              >
                <div className="rounded-xl bg-tint px-3 py-2 text-[13px] text-ink2">
                  &ldquo;{item.rawText}&rdquo;
                </div>

                {item.ambiguityReason && (
                  <div className="flex items-start gap-2 rounded-xl border border-line bg-warn-bg px-3 py-2.5 text-[13px] text-ink">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    <span>{item.ambiguityReason}</span>
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block text-[12.5px] font-medium text-ink2">
                    Transaction Type
                  </label>
                  <div className="grid grid-cols-4 gap-1 rounded-xl bg-tint p-1">
                    {ENTRY_TYPES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => handleTypeChange(idx, t)}
                        className={`rounded-lg py-2 text-[12.5px] font-semibold capitalize transition-all ${
                          item.type === t
                            ? 'bg-surface text-ink shadow-sm'
                            : 'text-ink2 hover:text-ink'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                {isLendBorrow && (
                  <div>
                    <label className="mb-1.5 block text-[12.5px] font-medium text-ink2">
                      Person Name *
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={item.personName}
                      onChange={(e) => updateItem(idx, { personName: e.target.value })}
                      placeholder="e.g. Ravi, Aditya"
                      className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-[15px] text-ink outline-none focus:border-s1"
                    />
                    {touched && !v.personValid && (
                      <p className="mt-1 text-[12px] font-medium text-danger">
                        Person name is required for {item.type}.
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1.5 block text-[12.5px] font-medium text-ink2">
                      Amount (₹)
                    </label>
                    <input
                      type="number"
                      step="any"
                      inputMode="decimal"
                      value={item.amountText}
                      onChange={(e) => updateItem(idx, { amountText: e.target.value })}
                      className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-[16px] font-bold text-ink outline-none focus:border-s1"
                    />
                    {touched && !v.amountValid && (
                      <p className="mt-1 text-[12px] font-medium text-danger">
                        Enter a valid amount.
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[12.5px] font-medium text-ink2">
                      Date
                    </label>
                    <input
                      type="date"
                      max={today}
                      value={item.spentOn}
                      onChange={(e) => updateItem(idx, { spentOn: e.target.value })}
                      className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-[14px] text-ink outline-none focus:border-s1"
                    />
                  </div>
                </div>

                {!isLendBorrow && (
                  <div>
                    <label className="mb-1.5 block text-[12.5px] font-medium text-ink2">
                      Category
                    </label>
                    <select
                      value={item.category}
                      onChange={(e) =>
                        updateItem(idx, { category: e.target.value as AnyCategory })
                      }
                      className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-[14px] text-ink outline-none focus:border-s1"
                    >
                      {availableCats.map((cat) => (
                        <option key={cat} value={cat}>
                          {CATEGORY_META[cat]?.label || cat}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1.5 block text-[12.5px] font-medium text-ink2">
                      Mode
                    </label>
                    <select
                      value={item.mode}
                      onChange={(e) =>
                        updateItem(idx, { mode: e.target.value as PaymentMode })
                      }
                      className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-[14px] text-ink outline-none focus:border-s1"
                    >
                      {PAYMENT_MODES.filter((m) => m !== 'unknown').map((m) => (
                        <option key={m} value={m}>
                          {MODE_META[m]?.label || m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[12.5px] font-medium text-ink2">
                      Note
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={item.note}
                      onChange={(e) => updateItem(idx, { note: e.target.value })}
                      placeholder="Optional"
                      className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-[14px] text-ink outline-none focus:border-s1"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-3 border-t border-line px-5 py-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="h-12 rounded-2xl border border-line px-5 text-[15px] font-semibold text-ink hover:bg-tint"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleConfirm}
            className="h-12 flex-1 rounded-2xl bg-accent text-[16px] font-semibold text-accent-ink shadow-md hover:opacity-95 active:scale-[0.98] disabled:opacity-50 transition-all"
          >
            {saving ? 'Saving...' : 'Confirm & Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
