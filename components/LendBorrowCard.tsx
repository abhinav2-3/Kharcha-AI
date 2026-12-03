'use client';
import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Check, ChevronDown, ChevronUp } from 'lucide-react';
import { useStore } from '@/lib/store';
import { lendBorrowSummary } from '@/lib/stats';
import { dayLabel, rupees } from '@/lib/format';
import Section from './Section';

export default function LendBorrowCard() {
  const { entries, toggleSettle, setEditingId } = useStore();
  const [expanded, setExpanded] = useState(false);

  const summary = useMemo(() => lendBorrowSummary(entries), [entries]);
  const hasAny =
    summary.toReceivePaise > 0 ||
    summary.toPayBackPaise > 0 ||
    summary.unsettledLentEntries.length > 0 ||
    summary.unsettledBorrowedEntries.length > 0;

  if (!hasAny) return null;

  const unsettledAll = [
    ...summary.unsettledLentEntries,
    ...summary.unsettledBorrowedEntries,
  ].sort((a, b) => (b.spentAt || '').localeCompare(a.spentAt || ''));

  const peopleLabel = (count: number) => `${count} ${count === 1 ? 'person' : 'people'}`;

  return (
    <Section
      title="Lend & Borrow"
      aside={`${unsettledAll.length} unsettled`}
    >
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink2">
            <ArrowUpRight size={14} className="text-ink" />
            <span>To Receive</span>
          </div>
          <p className="num mt-1 text-[22px] font-bold tracking-tight text-ink">
            {rupees(summary.toReceivePaise)}
          </p>
          <p className="mt-0.5 text-[12px] text-muted">
            {peopleLabel(summary.receivePeopleCount)}
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink2">
            <ArrowDownLeft size={14} className="text-ink" />
            <span>To Pay Back</span>
          </div>
          <p className="num mt-1 text-[22px] font-bold tracking-tight text-ink">
            {rupees(summary.toPayBackPaise)}
          </p>
          <p className="mt-0.5 text-[12px] text-muted">
            {peopleLabel(summary.payBackPeopleCount)}
          </p>
        </div>
      </div>

      {unsettledAll.length > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-surface py-2 text-[13px] font-medium text-ink2 hover:bg-tint hover:text-ink transition-colors"
        >
          <span>{expanded ? 'Hide unsettled entries' : `Manage ${unsettledAll.length} unsettled`}</span>
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      )}

      {expanded && unsettledAll.length > 0 && (
        <ul className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {unsettledAll.map((item) => {
            const isLent = item.type === 'lent';
            return (
              <li
                key={item.clientId}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <button
                  type="button"
                  onClick={() => setEditingId(item.clientId)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-[15px] font-semibold text-ink">
                    {item.personName || item.note || 'Unknown'}
                  </p>
                  <p className="text-[12.5px] text-ink2">
                    {isLent ? 'Lent' : 'Borrowed'} • {dayLabel(item.spentOn)}
                  </p>
                </button>
                <span className="num text-[15px] font-semibold text-ink">
                  {rupees(item.amount ?? 0)}
                </span>
                <button
                  type="button"
                  onClick={() => toggleSettle(item.clientId)}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-tint px-3 py-1.5 text-[12.5px] font-semibold text-ink hover:bg-accent hover:text-accent-ink transition-colors active:scale-95"
                >
                  <Check size={13} />
                  <span>Settle</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
