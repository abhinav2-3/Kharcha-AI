'use client';
import { useState, useMemo } from 'react';
import Link from 'next/link';
import { ArrowDownRight, ArrowUpRight, ChevronRight, Plus, Sparkles } from 'lucide-react';
import { useStore } from '@/lib/store';
import { byCategory, byDay, inMonth, totals } from '@/lib/stats';
import {
  dayOfMonth,
  daysInMonth,
  monthName,
  monthOf,
  rupees,
  shiftMonth,
  todayIST,
} from '@/lib/format';
import { useCountUp } from '@/lib/hooks';
import dynamic from 'next/dynamic';
import MonthSwitcher from '@/components/MonthSwitcher';
import Section from '@/components/Section';
import EntryRow from '@/components/EntryRow';
import CategoryBars from '@/components/charts/CategoryBars';
import HomeClaimNudge from '@/components/HomeClaimNudge';
import GoogleSignInButton from '@/components/GoogleSignInButton';
import AddIncomeSheet from '@/components/AddIncomeSheet';
import BudgetSetupCard from '@/components/BudgetSetupCard';
import BudgetBars from '@/components/charts/BudgetBars';
import LendBorrowCard from '@/components/LendBorrowCard';

const DailyChart = dynamic(() => import('@/components/charts/DailyChart'), {
  ssr: false,
  loading: () => <div className="h-44 w-full skel rounded-2xl animate-pulse" />,
});

const ENGLISH_QUICK_CHIPS = [
  '500 for coffee with cash',
  '300 for fuel via UPI',
  '20 for tea and 30 for snacks',
  'Salary credited 45000',
  '1200 electricity bill via card',
];

export default function HomePage() {
  const { entries, sorted, loaded, month, setDraft, serverStats, user, budgets } = useStore();
  const [showAddIncome, setShowAddIncome] = useState(false);
  const today = todayIST();
  const isCurrent = month === monthOf(today);
  const upto = isCurrent ? dayOfMonth(today) : daysInMonth(month);
  const prevMonth = shiftMonth(month, -1);

  const m = useMemo(() => inMonth(entries, month), [entries, month]);
  const localTotals = totals(m);

  // Dual stats reconciliation: zero-latency optimistic local calculation,
  // reconciled with server aggregation when server has more historical entries than loaded in memory
  const isServerMonth = serverStats?.range?.from?.startsWith(month);
  const serverHasMore = isServerMonth && (serverStats?.totals?.transactionCount ?? 0) > m.length;

  const spent = serverHasMore ? serverStats.totals.expense.paise : localTotals.spent;
  const income = serverHasMore ? serverStats.totals.income.paise : localTotals.income;
  const balance = serverHasMore
    ? income -
      spent +
      (serverStats?.lendBorrow?.toPayBackPaise ?? 0) -
      (serverStats?.lendBorrow?.toReceivePaise ?? 0)
    : localTotals.balance;

  const prevSoFar = useMemo(
    () =>
      totals(
        inMonth(entries, prevMonth).filter((e) => dayOfMonth(e.spentOn) <= upto)
      ).spent,
    [entries, prevMonth, upto]
  );

  const hasPrev = prevSoFar > 0;
  const delta = spent - prevSoFar;
  const daily = useMemo(() => byDay(m, month, upto), [m, month, upto]);
  const localCats = useMemo(() => byCategory(m), [m]);

  const cats = useMemo(() => {
    if (serverHasMore && serverStats?.byCategory?.length > 0) {
      const expenseCats = serverStats.byCategory.filter((c: any) => c.type === 'expense');
      const total = serverStats.totals?.expense?.paise || 1;
      return expenseCats.map((c: any) => ({
        category: c.category,
        paise: c.totalPaise,
        share: c.totalPaise / total,
      }));
    }
    return localCats;
  }, [serverHasMore, serverStats, localCats]);

  const hero = useCountUp(spent);
  const avg = upto ? Math.round(spent / upto / 100) * 100 : 0;

  // Entries requiring immediate attention (pending, failed/missing amount, or just added)
  const attention = sorted.filter(
    (e) => e.sync !== 'synced' || e.parseStatus === 'failed' || e.amount == null || e.fresh
  );
  const hasPending = attention.some((e) => e.sync === 'pending');
  const needsFix = attention.some(
    (e) => e.sync === 'error' || e.parseStatus === 'failed' || e.amount == null
  );
  const attentionTitle = hasPending
    ? 'Adding...'
    : needsFix
    ? 'Needs Attention'
    : 'Just Added';

  const recent = sorted.filter((e) => !attention.includes(e)).slice(0, 6);
  const currentMonthName = monthName(month);
  const isEmpty = loaded && entries.length === 0;

  return (
    <div>
      {/* Brand Hero Header */}
      <section className="border-b border-line bg-surface px-5 pb-6 pt-[calc(env(safe-area-inset-top)+14px)] text-ink">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="Kharcha Logo"
              width={26}
              height={26}
              className="h-[26px] w-[26px] rounded-lg object-contain dark:invert"
            />
            <span className="text-[18px] font-bold tracking-tight text-ink">Kharcha</span>
          </div>
          <MonthSwitcher />
        </div>

        {/* Clickable Spent Section -> Navigates to Insights (Spending by Category) */}
        <Link
          href="/insights#spending-by-category"
          aria-label={`Spent in ${currentMonthName}: ${rupees(Math.round(hero))}. Click to view spending by category.`}
          className="group mt-6 block rounded-2xl transition-all active:scale-[0.99] cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[14px] text-ink2 font-medium">
              Spent in {currentMonthName}
            </span>
            <span className="flex items-center gap-0.5 text-[12px] font-medium text-ink2 group-hover:text-ink transition-colors">
              <span>Category breakdown</span>
              <ChevronRight
                size={14}
                className="transition-transform group-hover:translate-x-0.5"
              />
            </span>
          </div>

          {loaded ? (
            <p
              className="num mt-1 text-[52px] font-bold leading-[1.05] tracking-[-0.04em] text-ink"
              aria-live="polite"
            >
              {rupees(Math.round(hero))}
            </p>
          ) : (
            <div className="skel mt-2 h-[58px] w-56" />
          )}

          <div className="mt-2 min-h-[28px]">
            {loaded && hasPrev && (
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-tint px-3 py-0.5 text-[12.5px] font-medium text-ink2">
                {delta <= 0 ? <ArrowDownRight size={14} /> : <ArrowUpRight size={14} />}
                {rupees(Math.abs(delta))} {delta <= 0 ? 'less' : 'more'} than {monthName(prevMonth)}{' '}
                {isCurrent ? 'so far' : ''}
              </span>
            )}
          </div>
        </Link>

        {/* Income & Balance Summary (Non-clickable cards, Income has dedicated '+' button) */}
        <dl className="mt-5 grid grid-cols-2 border-t border-line/70 pt-4">
          <div className="flex items-center justify-between pr-4">
            <div>
              <dt className="text-[12.5px] text-ink2 font-medium">Income</dt>
              <dd className="num mt-0.5 text-[17px] font-semibold text-ink">
                {loaded ? rupees(income) : '—'}
              </dd>
            </div>
            <button
              type="button"
              onClick={() => setShowAddIncome(true)}
              aria-label="Add income"
              title="Add income"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink hover:border-ink hover:bg-tint active:scale-95 transition-all shadow-2xs"
            >
              <Plus size={16} strokeWidth={2} />
            </button>
          </div>
          <div className="border-l border-line/70 pl-5">
            <dt className="text-[12.5px] text-ink2 font-medium">Remaining Balance</dt>
            <dd className="num mt-0.5 text-[17px] font-semibold text-ink">
              {loaded
                ? `${balance < 0 ? '-' : ''}${rupees(Math.abs(balance))}`
                : '—'}
            </dd>
          </div>
        </dl>
      </section>

      {/* Content Area */}
      {!loaded ? (
        <div className="mt-7 space-y-4 px-5" aria-label="Loading content">
          <div className="skel h-5 w-36" />
          <div className="skel h-40 w-full" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="skel h-12 w-full" />
          ))}
        </div>
      ) : isEmpty ? (
        <section className="px-5 pt-9">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent-ink shadow-sm">
            <Sparkles size={22} />
          </span>
          <h2 className="mt-4 text-[22px] font-bold leading-tight text-ink">
            Log your first expense
          </h2>
          <p className="mt-2 max-w-[320px] text-[15px] leading-relaxed text-ink2">
            Type below or tap the microphone. Amount, category, and payment mode will be
            extracted automatically.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {ENGLISH_QUICK_CHIPS.map((chipText) => (
              <button
                key={chipText}
                onClick={() => setDraft(chipText)}
                className="rounded-full border border-line bg-surface px-4 py-2 text-[14px] font-medium text-ink hover:bg-tint transition-colors active:scale-95"
              >
                {chipText}
              </button>
            ))}
          </div>

          {user?.isGuest !== false && (
            <div className="mt-9 border-t border-line/60 pt-6">
              <p className="mb-3 text-[13.5px] text-ink2">
                Already saved your expenses on another device?
              </p>
              <GoogleSignInButton
                theme="outline"
                size="medium"
                text="signin_with"
                shape="pill"
                width={240}
              />
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Claim Account Nudge (Triggers on 3+ entries, once a day) */}
          <HomeClaimNudge />

          {/* Budget Setup Card (Dismissible nudge for unbudgeted users with ≥3 expenses) */}
          <BudgetSetupCard usedCategories={cats} />

          {/* Attention drawer */}
          {attention.length > 0 && (
            <Section title={attentionTitle} pad={false}>
              <ul className="divide-y divide-line bg-surface shadow-sm rounded-2xl mx-5 overflow-hidden">
                {attention.map((e) => (
                  <li key={e.clientId}>
                    <EntryRow entry={e} showDay />
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {/* Daily spending chart */}
          <Section
            title="Daily Spending"
            aside={spent > 0 ? `Avg ${rupees(avg)} a day` : undefined}
          >
            {spent > 0 ? (
              <DailyChart data={daily} month={month} entries={entries} />
            ) : (
              <p className="rounded-2xl bg-tint px-4 py-6 text-center text-[15px] text-ink2">
                No spending logged in {currentMonthName}.
              </p>
            )}
          </Section>

          {/* Monthly Category Budgets */}
          {budgets.length > 0 && (
            <Section title="Monthly Budgets" aside="Tap to view" pad={false}>
              <BudgetBars categorySpents={cats} />
            </Section>
          )}

          {/* Top categories breakdown */}
          {cats.length > 0 && (
            <Section title="Top Categories" href="/insights" pad={false}>
              <CategoryBars rows={cats} limit={4} />
            </Section>
          )}

          {/* Lend & Borrow Summary Widget (separate from regular categories) */}
          <LendBorrowCard />

          {/* Recent list */}
          <Section title="Recent Activity" href="/history" pad={false}>
            <ul className="divide-y divide-line/70">
              {recent.map((e) => (
                <li key={e.clientId}>
                  <EntryRow entry={e} showDay />
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}

      {/* Add Income Drawer Modal */}
      <AddIncomeSheet
        isOpen={showAddIncome}
        onClose={() => setShowAddIncome(false)}
      />
    </div>
  );
}
