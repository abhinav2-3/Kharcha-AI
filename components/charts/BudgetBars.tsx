'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, Edit3, X, Check } from 'lucide-react';
import { useStore } from '@/lib/store';
import { CATEGORY_META } from '@/lib/meta';
import { rupees, parseAmountInput } from '@/lib/format';
import type { AnyCategory } from '@/lib/constants';
import CategoryChip from '../CategoryChip';

interface Props {
  categorySpents: { category: AnyCategory; paise: number }[];
}

export default function BudgetBars({ categorySpents }: Props) {
  const router = useRouter();
  const { budgets, updateBudget, setFilter, toast } = useStore();
  const [editingCat, setEditingCat] = useState<string | null>(null);
  const [editAmountStr, setEditAmountStr] = useState('');

  if (!budgets || budgets.length === 0) return null;

  // Build a map of category -> spent in paise
  const spentMap = new Map<string, number>(categorySpents.map((c) => [c.category, c.paise]));

  const handleStartEdit = (cat: string, currentLimitPaise: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingCat(cat);
    setEditAmountStr(String(Math.round(currentLimitPaise / 100)));
  };

  const handleSaveEdit = async (cat: string, e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const parsed = parseAmountInput(editAmountStr);
    if (parsed == null || parsed < 0) {
      toast({ kind: 'error', message: 'Enter a valid amount or 0 to remove.' });
      return;
    }
    const newLimitPaise = Math.round(parsed * 100);
    await updateBudget(cat, newLimitPaise);
    toast({
      kind: 'success',
      message:
        newLimitPaise === 0
          ? `Removed budget cap for ${CATEGORY_META[cat as AnyCategory]?.label || cat}.`
          : `Updated limit to ${rupees(newLimitPaise)}.`,
    });
    setEditingCat(null);
  };

  return (
    <ul className="divide-y divide-line/60">
      {budgets.map((b) => {
        const meta = CATEGORY_META[b.category as AnyCategory] || CATEGORY_META.other;
        const spentPaise = spentMap.get(b.category) || 0;
        const ratio = b.limitPaise > 0 ? spentPaise / b.limitPaise : 0;
        const percent = Math.round(ratio * 100);
        const isEditing = editingCat === b.category;

        // Color logic based on thresholds
        // <70% bg-ink, 70-89% bg-warn, 90-99% bg-danger/80, ≥100% bg-danger
        let barColor = 'bg-ink';
        let badgeColor = 'text-ink2';

        if (percent >= 100) {
          barColor = 'bg-danger';
          badgeColor = 'text-danger font-semibold';
        } else if (percent >= 90) {
          barColor = 'bg-danger/80';
          badgeColor = 'text-danger font-semibold';
        } else if (percent >= 70) {
          barColor = 'bg-warn';
          badgeColor = 'text-warn font-semibold';
        }

        return (
          <li key={b.category}>
            {isEditing ? (
              <form
                onSubmit={(e) => handleSaveEdit(b.category, e)}
                className="flex items-center justify-between gap-3 px-5 py-3 bg-tint/40"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CategoryChip category={b.category as AnyCategory} />
                  <span className="truncate text-[15px] font-medium text-ink">
                    {meta.label}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center rounded-lg border border-line bg-surface px-2.5 py-1 focus-within:border-ink transition-colors">
                    <span className="text-[13px] font-semibold text-ink2">₹</span>
                    <input
                      type="number"
                      autoFocus
                      inputMode="numeric"
                      value={editAmountStr}
                      onChange={(e) => setEditAmountStr(e.target.value)}
                      className="w-20 bg-transparent pl-1 text-[13.5px] font-semibold text-ink outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    aria-label="Save limit"
                    className="grid h-8 w-8 place-items-center rounded-full bg-ink text-bg active:scale-95 transition-all"
                  >
                    <Check size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingCat(null);
                    }}
                    aria-label="Cancel"
                    className="grid h-8 w-8 place-items-center rounded-full text-ink2 hover:bg-tint active:scale-95 transition-colors"
                  >
                    <X size={15} />
                  </button>
                </div>
              </form>
            ) : (
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  setFilter({ kind: 'category', category: b.category as AnyCategory });
                  router.push('/history');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setFilter({ kind: 'category', category: b.category as AnyCategory });
                    router.push('/history');
                  }
                }}
                className="group flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-tint/60 active:bg-tint cursor-pointer"
              >
                <CategoryChip category={b.category as AnyCategory} />

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-[15px] font-medium text-ink">
                      {meta.label}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="num text-[13.5px] text-ink2">
                        <span className="font-semibold text-ink">{rupees(spentPaise)}</span> of{' '}
                        {rupees(b.limitPaise)}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleStartEdit(b.category, b.limitPaise, e)}
                        aria-label={`Edit ${meta.label} budget`}
                        title="Edit limit"
                        className="opacity-0 group-hover:opacity-100 p-1 text-ink2 hover:text-ink transition-opacity"
                      >
                        <Edit3 size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Slim Progress Bar */}
                  <div className="mt-1.5 flex items-center gap-2.5">
                    <div className="h-1.5 flex-1 rounded-full bg-tint overflow-hidden">
                      <div
                        className={`h-1.5 rounded-full transition-all duration-300 ${barColor}`}
                        style={{ width: `${Math.min(100, Math.max(3, percent))}%` }}
                      />
                    </div>
                    <span className={`num w-11 text-right text-[11.5px] font-medium ${badgeColor}`}>
                      {percent}%
                    </span>
                  </div>
                </div>

                <ChevronRight
                  size={16}
                  className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5"
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
