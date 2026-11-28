'use client';
import { useState, useMemo } from 'react';
import { Sliders, X, Check } from 'lucide-react';
import { useStore } from '@/lib/store';
import { CATEGORY_META } from '@/lib/meta';
import type { AnyCategory } from '@/lib/constants';
import CategoryChip from './CategoryChip';
import { parseAmountInput } from '@/lib/format';

interface Props {
  usedCategories: { category: AnyCategory; paise: number }[];
}

export default function BudgetSetupCard({ usedCategories }: Props) {
  const { entries, budgets, updateBudgetsBulk, month, toast } = useStore();
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(`kharcha.budget_setup_dismissed.${month}`) === 'true';
    } catch {
      return false;
    }
  });

  const [limits, setLimits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Pick top categories user has actually spent on (up to 4)
  const targetCategories = useMemo(
    () => usedCategories.slice(0, 4).map((c) => c.category),
    [usedCategories]
  );

  // Guard: ≥3 expenses logged, budgets.length === 0, not dismissed, and has target categories
  if (
    dismissed ||
    budgets.length > 0 ||
    entries.length < 3 ||
    targetCategories.length === 0
  ) {
    return null;
  }

  const handleDismiss = () => {
    try {
      localStorage.setItem(`kharcha.budget_setup_dismissed.${month}`, 'true');
    } catch {}
    setDismissed(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const itemsToSave: { category: string; limitPaise: number }[] = [];

    for (const cat of targetCategories) {
      const val = limits[cat];
      if (val) {
        const parsed = parseAmountInput(val);
        if (parsed && parsed > 0) {
          itemsToSave.push({
            category: cat,
            limitPaise: Math.round(parsed * 100),
          });
        }
      }
    }

    if (itemsToSave.length === 0) {
      toast({
        kind: 'info',
        message: 'Enter a monthly limit for at least one category.',
      });
      return;
    }

    setSaving(true);
    try {
      await updateBudgetsBulk(itemsToSave);
      toast({
        kind: 'success',
        message: `Set monthly limits for ${itemsToSave.length} ${
          itemsToSave.length === 1 ? 'category' : 'categories'
        }!`,
      });
    } catch {
      toast({ kind: 'error', message: 'Could not save budget caps.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="relative mx-5 my-4 overflow-hidden rounded-2xl border border-line bg-surface p-5 shadow-sm animate-in fade-in slide-in-from-top-2 duration-300">
      {/* Dismiss Button */}
      <button
        onClick={handleDismiss}
        aria-label="Maybe later"
        className="absolute right-3.5 top-3.5 grid h-8 w-8 place-items-center rounded-full text-ink2 hover:bg-tint hover:text-ink active:scale-95 transition-colors"
      >
        <X size={17} />
      </button>

      <div className="flex items-start gap-3.5 pr-7">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-tint text-ink shadow-xs">
          <Sliders size={20} />
        </span>
        <div>
          <h3 className="text-[16px] font-semibold tracking-tight text-ink">
            Set Monthly Category Budgets
          </h3>
          <p className="mt-1 text-[13.5px] leading-relaxed text-ink2">
            Get smart nudges when spending nears your monthly limit.
          </p>
        </div>
      </div>

      <form onSubmit={handleSave} className="mt-4 space-y-2.5">
        <div className="divide-y divide-line/60 rounded-xl border border-line bg-bg overflow-hidden">
          {targetCategories.map((cat) => {
            const meta = CATEGORY_META[cat as AnyCategory] || { label: cat };
            return (
              <div
                key={cat}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <CategoryChip category={cat as AnyCategory} />
                  <span className="truncate text-[14px] font-medium text-ink">
                    {meta.label}
                  </span>
                </div>
                <div className="flex items-center rounded-lg border border-line bg-surface px-2.5 py-1 focus-within:border-ink transition-colors">
                  <span className="text-[13px] font-semibold text-ink2">₹</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    placeholder="e.g. 5000"
                    value={limits[cat] || ''}
                    onChange={(e) =>
                      setLimits((prev) => ({ ...prev, [cat]: e.target.value }))
                    }
                    className="w-24 bg-transparent pl-1 text-[14px] font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted"
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleDismiss}
            className="rounded-full px-4 py-2 text-[13px] font-medium text-ink2 hover:bg-tint transition-colors"
          >
            Maybe Later
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-bg shadow-xs active:scale-95 transition-all disabled:opacity-40"
          >
            <Check size={14} />
            <span>{saving ? 'Saving...' : 'Save Budgets'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
