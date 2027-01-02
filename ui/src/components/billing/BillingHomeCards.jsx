import React from 'react';
import {
  Eye,
  EyeOff,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CreditCard,
  Banknote,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  FileSearch,
  ChevronRight,
} from 'lucide-react';
import Priv from '../Priv';
import { formatAmt } from '../../lib/helpers';
import { util } from '../../lib/bridge';

export default function BillingHomeCards({
  billingCtx,
  accounts = [],
  account = 'all',
  month = '',
  monthStart = 0,
  monthAvailable = 0,
  monthIncome = 0,
  monthCardPayments = 0,
  monthRefunds = 0,
  monthSpent = 0,
  effectiveBudget = 0,
  monthEntries = [],
  activeFlipMode = null,
  onOpenBreakdown,
  onNavigateActivity,
  onNavigateBudget,
  currency = 'EGP',
  privacyBlur = false,
  onTogglePrivacy,
  onOpenPaySim,
  onOpenAudit,
  isReadOnly = false,
}) {
  const { cards, homeModel, selectCard, fmtMoney, fmtShortDate } = billingCtx;
  if (!homeModel) return null;

  const { dueNext, currentCycle, totalOwed, isAllCards } = homeModel;
  const cashAccounts = accounts.filter((a) => a.type === 'cash' && !a.archived);
  const activeAccountObj = accounts.find((a) => a.name === account) || null;
  const isCashMode = Boolean(billingCtx.isCashSelected && activeAccountObj && activeAccountObj.type === 'cash');
  const today = util.todayStr();
  const isCurrentMonth = !month || month === today.slice(0, 7);
  const monthShort = month ? util.keyShort(month) : '';
  const cashLimit = isCashMode ? (Number(activeAccountObj.limit) || 0) : 0;
  const cashBalance = isCashMode ? (Number(activeAccountObj.balance) || 0) : 0;
  const cashMonthNet = isCashMode ? (Math.round((monthIncome - monthSpent) * 100) / 100) : 0;
  const excludedInflowTotal = Math.round(((Number(monthCardPayments) || 0) + (Number(monthRefunds) || 0)) * 100) / 100;

  // Restored old dashboard stats: Total, Remaining Credit, Spent, Income
  let totalLabel = 'Total available';
  let totalAmount = monthAvailable;
  let totalSub = `Opened ${formatAmt(monthStart)} ${currency}`;
  let budgetPct = 0;

  if (isCashMode) {
    totalLabel = `${activeAccountObj.name} · balance`;
    totalAmount = cashBalance;
    totalSub = cashLimit > 0
      ? `Starting ${formatAmt(cashLimit)} ${currency}`
      : (monthShort ? `${monthShort} net flow` : 'Cash wallet');
    const cashFunds = effectiveBudget > 0 ? effectiveBudget : (cashLimit > 0 ? cashLimit : Math.max(0, monthIncome));
    budgetPct = cashFunds > 0 ? Math.min(100, Math.round((monthSpent / cashFunds) * 100)) : 0;
  } else if (activeAccountObj && activeAccountObj.type !== 'cash') {
    const lim = Number(activeAccountObj.limit) || 0;
    totalLabel = lim > 0 ? `${activeAccountObj.name} · left` : `${activeAccountObj.name} · spent`;
    totalAmount = lim > 0 ? Math.max(0, lim - monthSpent) : monthSpent;
    totalSub = lim > 0
      ? monthSpent > lim
        ? `Over ${formatAmt(lim)} by ${formatAmt(monthSpent - lim)}`
        : `Budget ${formatAmt(lim)} ${currency}`
      : (monthShort ? `${monthShort} spend` : 'No monthly budget');
    budgetPct = lim > 0 ? Math.min(100, Math.round((monthSpent / lim) * 100)) : 0;
  } else {
    const live = accounts.filter((a) => !a.archived);
    const cardAccs = live.filter((a) => a.type !== 'cash');
    const credited = cardAccs.filter((a) => Number(a.creditLimit) > 0 && a.creditAvail != null);
    if (isCurrentMonth && credited.length) {
      const cardSum = credited.reduce((n, a) => n + Number(a.creditAvail), 0);
      const cashSum = live
        .filter((a) => a.type === 'cash' && Number(a.limit) > 0)
        .reduce((n, a) => n + Number(a.balance || 0), 0);
      totalAmount = Math.round((cardSum + cashSum) * 100) / 100;
      totalSub = cashSum > 0
        ? `Credit ${formatAmt(cardSum)} + Cash ${formatAmt(cashSum)}`
        : `Available card credit`;
    } else if (totalOwed.availableCredit !== null && totalOwed.creditLimit > 0) {
      const availMajor = Math.round(totalOwed.availableCredit) / 100;
      const cashSum = live
        .filter((a) => a.type === 'cash' && Number(a.limit) > 0)
        .reduce((n, a) => n + Number(a.balance || 0), 0);
      totalAmount = Math.round((availMajor + cashSum) * 100) / 100;
      totalSub = cashSum > 0
        ? `Credit ${formatAmt(availMajor)} + Cash ${formatAmt(cashSum)}`
        : `Available card credit`;
    }
    const funds = effectiveBudget > 0 ? effectiveBudget : monthStart + monthIncome;
    budgetPct = funds > 0 ? Math.min(100, Math.round((monthSpent / funds) * 100)) : 0;
  }

  const hasCreditLimit = !isCashMode && totalOwed.creditLimit > 0 && totalOwed.availableCredit !== null;
  const availLimitPct = hasCreditLimit
    ? Math.min(100, Math.max(0, Math.round((totalOwed.availableCredit / totalOwed.creditLimit) * 100)))
    : null;

  const dueStatusText = dueNext.remaining <= 0
    ? dueNext.totalDue > 0
      ? 'Paid'
      : 'Nothing due'
    : dueNext.isOverdue
      ? `${Math.abs(dueNext.daysLeft)}d overdue`
      : dueNext.daysLeft === 0
        ? 'Due today'
        : dueNext.daysLeft !== null
          ? `${dueNext.daysLeft}d left`
          : '';

  const dueStatusCls =
    dueNext.remaining <= 0
      ? 'bl-chip-ok'
      : dueNext.isOverdue
        ? 'bl-chip-danger'
        : dueNext.daysLeft !== null && dueNext.daysLeft <= 5
          ? 'bl-chip-warn'
          : 'bl-chip-accent';

  const paidPct = Math.round((dueNext.paidRatio || 0) * 100);
  const visibleMonthEntries = monthEntries.filter((tx) => !tx.isFeeOrInterest);
  const latestTx = visibleMonthEntries[0] || monthEntries[0] || null;
  const auditCardId = isAllCards ? (cards[0]?.id || 'all') : homeModel.card?.id;

  const isAllTabActive = isAllCards && !isCashMode;

  return (
    <div className="bl-home-wrap" data-testid="billing-home-cards">
      {/* Compact Single-Line Account/Card Switcher + Hide Numbers toggle */}
      <div className="flex items-center gap-1.5 min-w-0">
        <div
          className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5"
          role="tablist"
          aria-label="Accounts and cards"
        >
          {(cards.length > 1 || cashAccounts.length > 0) && (
            <button
              type="button"
              role="tab"
              aria-selected={isAllTabActive}
              data-testid="card-tab-all"
              onClick={() => selectCard('all')}
              className={`bl-pill ${isAllTabActive ? 'is-active' : ''}`}
              style={{ padding: '4px 9px', fontSize: '11px' }}
            >
              All
            </button>
          )}
          {cards.map((c) => {
            const accName = c.accountName || c.name;
            const active = !isAllCards && String(account).toLowerCase() === String(accName).toLowerCase();
            return (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`card-tab-${c.id}`}
                onClick={() => selectCard(accName)}
                className={`bl-pill inline-flex items-center gap-1 ${active ? 'is-active' : ''}`}
                style={{ padding: '4px 8px', fontSize: '11px' }}
              >
                <CreditCard size={10} />
                <span>{c.name || accName}</span>
              </button>
            );
          })}
          {cashAccounts.map((ca) => {
            const active = String(account).toLowerCase() === String(ca.name).toLowerCase();
            return (
              <button
                key={ca.name}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`cash-tab-${ca.name}`}
                onClick={() => selectCard(ca.name)}
                className={`bl-pill inline-flex items-center gap-1 ${active ? 'is-active' : ''}`}
                style={{ padding: '4px 8px', fontSize: '11px' }}
              >
                <Banknote size={10} />
                <span>{ca.name}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onTogglePrivacy}
          data-testid="hide-numbers-toggle"
          aria-pressed={privacyBlur}
          aria-label={privacyBlur ? 'Show numbers' : 'Hide numbers'}
          title={privacyBlur ? 'Show numbers' : 'Hide numbers'}
          className="bl-pill inline-flex items-center justify-center shrink-0"
          style={{ width: 28, height: 26, padding: 0 }}
        >
          {privacyBlur ? <EyeOff size={13} /> : <Eye size={13} />}
        </button>
      </div>

      {/* Main Responsive Bento: Left = Restored Overview Stats, Right = Billing Cycle Cards */}
      <div className="bl-dash-bento">
        {/* SECTION 1 — Restored Dashboard Stats (Total, Remaining Credit, Spent, Income) */}
        <section className="bl-card p-3 space-y-2.5" data-testid="dashboard-overview-stats">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[10px] font-extrabold uppercase tracking-[0.08em] truncate" style={{ color: 'var(--bl-text-3)' }}>
                {totalLabel}
              </span>
              {monthShort && (
                <span className="bl-chip bl-chip-neutral" style={{ padding: '1px 6px', fontSize: '9.5px' }}>
                  {monthShort}
                </span>
              )}
            </div>
            {effectiveBudget > 0 ? (
              <span
                className={`bl-chip ${!privacyBlur && budgetPct > 90 ? 'bl-chip-danger' : 'bl-chip-neutral'}`}
                style={{ padding: '1px 6px', fontSize: '9.5px' }}
              >
                <Priv on={privacyBlur} mask="••%">{`${budgetPct}%`}</Priv> budget
              </span>
            ) : (
              onNavigateBudget && (
                <button
                  type="button"
                  onClick={onNavigateBudget}
                  className="text-[10px] font-semibold"
                  style={{ color: 'var(--bl-accent)' }}
                >
                  Set budget
                </button>
              )
            )}
          </div>

          {/* Primary Row: Total + Remaining Credit (or Month Net in Cash mode) side-by-side */}
          <div className={`grid gap-2.5 items-end ${(hasCreditLimit || isCashMode) ? 'grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]' : 'grid-cols-1'}`}>
            <div className="min-w-0">
              <div
                className="bl-num font-extrabold leading-none tracking-tight truncate"
                style={{ fontSize: 'clamp(22px, 5.8vw, 27px)', color: 'var(--bl-text)' }}
                data-testid="dashboard-total-amount"
              >
                <Priv on={privacyBlur} mask="••••••">{`${formatAmt(totalAmount)}`}</Priv>
                <span className="text-[11px] font-semibold ml-1" style={{ color: 'var(--bl-text-3)' }}>
                  {currency}
                </span>
              </div>
              <div className="text-[10.5px] mt-1 truncate" style={{ color: 'var(--bl-text-3)' }}>
                <Priv on={privacyBlur} mask="••••">{totalSub}</Priv>
              </div>
            </div>

            {isCashMode && (
              <div
                className="rounded-xl px-2.5 py-2 border min-w-0"
                style={{ backgroundColor: 'var(--bl-surface-2)', borderColor: 'var(--bl-border)' }}
                data-testid="cash-month-net"
              >
                <div className="flex items-center justify-between gap-1 text-[9.5px] font-bold uppercase tracking-wide" style={{ color: 'var(--bl-text-3)' }}>
                  <span className="truncate">Month Net</span>
                  <span className="shrink-0">{monthShort || 'Now'}</span>
                </div>
                <div
                  className="bl-num text-[14.5px] font-extrabold leading-tight mt-0.5 truncate"
                  style={{ color: privacyBlur ? 'var(--bl-text)' : (cashMonthNet >= 0 ? 'var(--bl-ok)' : 'var(--bl-danger)') }}
                >
                  <Priv on={privacyBlur} mask="••••">
                    {`${cashMonthNet >= 0 ? '+' : '−'}${formatAmt(Math.abs(cashMonthNet))} ${currency}`}
                  </Priv>
                </div>
                <div className="text-[9.5px] mt-0.5 truncate" style={{ color: 'var(--bl-text-3)' }}>
                  Inflow − outflow
                </div>
              </div>
            )}

            {hasCreditLimit && (
              <div
                className="rounded-xl px-2.5 py-2 border min-w-0"
                style={{ backgroundColor: 'var(--bl-surface-2)', borderColor: 'var(--bl-border)' }}
                data-testid="home-available-credit"
              >
                <div className="flex items-center justify-between gap-1 text-[9.5px] font-bold uppercase tracking-wide" style={{ color: 'var(--bl-text-3)' }}>
                  <span className="truncate">Rem. Credit</span>
                  <span className="bl-num shrink-0" style={{ color: !privacyBlur && totalOwed.availableCredit <= 0 ? 'var(--bl-danger)' : 'var(--bl-text-2)' }}>
                    <Priv on={privacyBlur} mask="••%">{`${availLimitPct}%`}</Priv>
                  </span>
                </div>
                <div
                  className="bl-num text-[14.5px] font-extrabold leading-tight mt-0.5 truncate"
                  style={{ color: !privacyBlur && totalOwed.availableCredit <= 0 ? 'var(--bl-danger)' : 'var(--bl-text)' }}
                >
                  <Priv on={privacyBlur} mask="••••">{fmtMoney(totalOwed.availableCredit, currency)}</Priv>
                </div>
                <div className="h-1 rounded-full overflow-hidden mt-1" style={{ backgroundColor: 'var(--bl-border)' }}>
                  <div
                    className="h-full rounded-full"
                    style={
                      privacyBlur
                        ? { width: '100%', backgroundColor: 'var(--bl-border)', opacity: 0.45 }
                        : {
                            width: `${availLimitPct}%`,
                            backgroundColor: totalOwed.availableCredit <= 0 ? 'var(--bl-danger)' : 'var(--bl-ok)',
                          }
                    }
                  />
                </div>
                {totalOwed.remainingEppBalance > 0 && (
                  <div className="text-[9.5px] mt-0.5 truncate" style={{ color: 'var(--bl-text-3)' }} data-testid="home-remaining-epp">
                    EPP held <Priv on={privacyBlur} mask="•••">{fmtMoney(totalOwed.remainingEppBalance, currency)}</Priv>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Tappable Spent & Income Stat Tiles */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-flip-tile="spent"
              data-testid="dashboard-spent-tile"
              onClick={(e) => onOpenBreakdown?.('spent', e.currentTarget.getBoundingClientRect())}
              className="rounded-xl px-2.5 py-2 text-left border active:scale-[0.98] transition-[transform,opacity]"
              style={{
                backgroundColor: 'var(--bl-surface-2)',
                borderColor: 'var(--bl-border)',
                opacity: activeFlipMode === 'spent' ? 0 : 1,
              }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold" style={{ color: 'var(--bl-text-2)' }}>
                  <TrendingDown size={11} style={{ color: 'var(--bl-danger)' }} />
                  Spent
                </span>
                <ArrowUpRight size={11} style={{ color: 'var(--bl-text-3)' }} />
              </div>
              <div className="bl-num text-[15px] font-extrabold mt-0.5 truncate" style={{ color: 'var(--bl-text)' }}>
                <Priv on={privacyBlur} mask="••••">{`−${formatAmt(monthSpent)} ${currency}`}</Priv>
              </div>
            </button>

            <button
              type="button"
              data-flip-tile="income"
              data-testid="dashboard-income-tile"
              onClick={(e) => onOpenBreakdown?.('income', e.currentTarget.getBoundingClientRect())}
              className="rounded-xl px-2.5 py-2 text-left border active:scale-[0.98] transition-[transform,opacity]"
              style={{
                backgroundColor: 'var(--bl-ok-soft)',
                borderColor: 'color-mix(in srgb, var(--bl-ok) 22%, var(--bl-border))',
                opacity: activeFlipMode === 'income' ? 0 : 1,
              }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold" style={{ color: 'var(--bl-ok)' }}>
                  <TrendingUp size={11} />
                  Income
                </span>
                <ArrowUpRight size={11} style={{ color: 'var(--bl-ok)' }} />
              </div>
              <div className="bl-num text-[15px] font-extrabold mt-0.5 truncate" style={{ color: 'var(--bl-ok)' }}>
                <Priv on={privacyBlur} mask="••••">{`+${formatAmt(monthIncome)} ${currency}`}</Priv>
              </div>
              {excludedInflowTotal > 0 && (
                <div
                  data-testid="income-excluded-subcaption"
                  className="text-[9.5px] mt-0.5 truncate"
                  style={{ color: 'var(--bl-text-3)' }}
                >
                  Excl. <Priv on={privacyBlur} mask="••••">{formatAmt(excludedInflowTotal)}</Priv> pay/ref
                </div>
              )}
            </button>
          </div>
        </section>

        {/* SECTION 2 — Cash Wallet Summary (Cash mode) OR Billing Cycle Cards (Cards/All mode) */}
        {isCashMode ? (
          <section className="space-y-2" aria-label="Cash wallet summary">
            <div className="bl-card p-3 space-y-2.5" data-testid="cash-wallet-summary">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Banknote size={13} style={{ color: 'var(--bl-accent)' }} />
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.08em] truncate" style={{ color: 'var(--bl-accent)' }}>
                    Cash Wallet
                  </span>
                </div>
                <span className="bl-chip bl-chip-neutral shrink-0">No billing cycle</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl px-2.5 py-2 border" style={{ backgroundColor: 'var(--bl-surface-2)', borderColor: 'var(--bl-border)' }}>
                  <div className="text-[9.5px] font-bold uppercase tracking-wide" style={{ color: 'var(--bl-text-3)' }}>
                    Inflow · {monthShort || 'Now'}
                  </div>
                  <div className="bl-num text-[15px] font-extrabold mt-0.5 truncate" style={{ color: 'var(--bl-ok)' }}>
                    <Priv on={privacyBlur} mask="••••">{`+${formatAmt(monthIncome)} ${currency}`}</Priv>
                  </div>
                </div>
                <div className="rounded-xl px-2.5 py-2 border" style={{ backgroundColor: 'var(--bl-surface-2)', borderColor: 'var(--bl-border)' }}>
                  <div className="text-[9.5px] font-bold uppercase tracking-wide" style={{ color: 'var(--bl-text-3)' }}>
                    Outflow · {monthShort || 'Now'}
                  </div>
                  <div className="bl-num text-[15px] font-extrabold mt-0.5 truncate" style={{ color: 'var(--bl-text)' }}>
                    <Priv on={privacyBlur} mask="••••">{`−${formatAmt(monthSpent)} ${currency}`}</Priv>
                  </div>
                </div>
              </div>
              {onNavigateActivity && (
                <button
                  type="button"
                  onClick={() => onNavigateActivity()}
                  className="w-full py-2 rounded-xl text-[11.5px] font-bold inline-flex items-center justify-center gap-1 border"
                  style={{ borderColor: 'var(--bl-border-strong)', backgroundColor: 'var(--bl-surface-2)', color: 'var(--bl-accent)' }}
                >
                  <span>View cash activity</span>
                  <ArrowRight size={12} />
                </button>
              )}
            </div>
          </section>
        ) : (
        <section className="space-y-2" aria-label="Credit card billing cycle">
          {/* Card 1 — Due Next (compact primary card) */}
          <div
            role="button"
            tabIndex={0}
            data-testid="card-due-next"
            onClick={() => onOpenPaySim?.(isAllCards ? 'all' : homeModel.card?.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenPaySim?.(isAllCards ? 'all' : homeModel.card?.id);
              }
            }}
            className="bl-card bl-card-primary p-3 text-left cursor-pointer active:scale-[0.99] transition-transform"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                <span className="text-[10px] font-extrabold uppercase tracking-[0.08em]" style={{ color: 'var(--bl-accent)' }}>
                  Due Next
                </span>
                {dueNext.isSeed && <span className="bl-chip bl-chip-neutral">Seed</span>}
                {dueNext.closedCount > 1 && (
                  <span className="bl-chip bl-chip-neutral">{dueNext.closedCount} cycles</span>
                )}
                {dueNext.mismatchCount > 0 && (
                  <span className="bl-chip bl-chip-warn">{dueNext.mismatchCount} cutoff</span>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {dueStatusText && (
                  <span className={`bl-chip ${dueStatusCls}`}>
                    {dueNext.remaining <= 0 && <CheckCircle2 size={10} />}
                    {dueStatusText}
                  </span>
                )}
                <button
                  type="button"
                  data-testid="btn-open-due-next-audit"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenAudit?.(auditCardId);
                  }}
                  title="Inspect Due Next entries & sum proof"
                  aria-label="Inspect Due Next entries and sum proof"
                  className="bl-chip bl-chip-neutral hover:opacity-85"
                  style={{ padding: '2px 7px' }}
                >
                  <FileSearch size={10} />
                  <span>Proof</span>
                </button>
              </div>
            </div>

            <div className="mt-1.5 flex items-end justify-between gap-2">
              <div className="min-w-0">
                <div
                  className="bl-num leading-none font-extrabold tracking-tight whitespace-nowrap"
                  style={{ fontSize: 'clamp(20px, 5.6vw, 25px)' }}
                  data-testid="due-next-amount"
                >
                  <Priv on={privacyBlur} mask="••••••">{fmtMoney(dueNext.remaining, currency)}</Priv>
                </div>
                <div className="text-[10.5px] mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5" style={{ color: 'var(--bl-text-2)' }}>
                  {dueNext.nominalDueDate ? (
                    <>
                      <span>Due {fmtShortDate(dueNext.nominalDueDate)}</span>
                      {dueNext.datesDiffer && (
                        <span className="bl-chip bl-chip-warn" style={{ padding: '0 5px', fontSize: '9.5px' }}>
                          Pay by {fmtShortDate(dueNext.effectivePayByDate)}
                        </span>
                      )}
                    </>
                  ) : (
                    <span>No closed balance due</span>
                  )}
                </div>
              </div>

              {!isReadOnly && (
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 whitespace-nowrap"
                  style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
                >
                  <span>{isAllCards ? 'Select' : 'Pay'}</span>
                  <ArrowRight size={11} />
                </span>
              )}
            </div>

            {/* Paid-so-far progress bar */}
            <div className="mt-2">
              <div className="bl-progress" style={{ height: 5 }} aria-label={privacyBlur ? 'Payments applied (hidden)' : 'Payments applied'}>
                <i
                  style={
                    privacyBlur
                      ? { width: '100%', backgroundColor: 'var(--bl-border)', opacity: 0.45 }
                      : {
                          width: `${dueNext.totalDue > 0 ? paidPct : 0}%`,
                          backgroundColor: dueNext.remaining <= 0 ? 'var(--bl-ok)' : 'var(--bl-accent)',
                        }
                  }
                />
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px]" style={{ color: 'var(--bl-text-2)' }}>
                <span className="bl-num">
                  Paid <Priv on={privacyBlur} mask="••••">{fmtMoney(dueNext.paid, currency)}</Priv> /{' '}
                  <Priv on={privacyBlur} mask="••••">{fmtMoney(dueNext.totalDue, currency)}</Priv>
                </span>
                {dueNext.minimumMet ? (
                  <span className="bl-num font-semibold inline-flex items-center gap-1" style={{ color: 'var(--bl-ok)' }} data-testid="due-next-min-met">
                    <span>Min met ✓</span>
                    <span style={{ color: 'var(--bl-text-3)', fontWeight: 500 }}>
                      · <Priv on={privacyBlur} mask="••••">{fmtMoney(dueNext.minimumDue, currency)}</Priv>
                    </span>
                  </span>
                ) : (
                  <span className="bl-num font-semibold" style={{ color: 'var(--bl-text)' }}>
                    Min <Priv on={privacyBlur} mask="••••">{fmtMoney(dueNext.remainingMin, currency)}</Priv>
                  </span>
                )}
              </div>
            </div>

            {dueNext.hasActiveCashAdvance && (
              <div
                className="mt-1.5 px-2 py-1 rounded-lg text-[10px] font-medium flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--bl-warn-soft)', color: 'var(--bl-warn)' }}
              >
                <AlertTriangle size={11} className="shrink-0" />
                <span className="truncate">
                  Cash advance accrues daily interest
                  {dueNext.estimatedCashAdvanceInterestPiasters > 0 && (
                    <> (~<Priv on={privacyBlur} mask="•••">{fmtMoney(dueNext.estimatedCashAdvanceInterestPiasters, currency)}</Priv>)</>
                  )}
                </span>
              </div>
            )}
          </div>

          {/* Cards 2 & 3 — Side-by-side compact 2-column row (Current Cycle | Total Owed) */}
          <div className="grid grid-cols-2 gap-2">
            {/* Card 2 — Current Cycle */}
            <div className="bl-card p-2.5 min-w-0" data-testid="card-current-cycle">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9.5px] font-extrabold uppercase tracking-[0.06em] truncate" style={{ color: 'var(--bl-text-3)' }}>
                  Current Cycle
                </span>
                {currentCycle.daysUntilClose !== null && (
                  <span className="bl-chip bl-chip-neutral shrink-0" style={{ padding: '1px 5px', fontSize: '9px' }}>
                    {currentCycle.daysUntilClose <= 0 ? 'Today' : `${currentCycle.daysUntilClose}d`}
                  </span>
                )}
              </div>

              <div
                className="bl-num text-[17px] leading-tight font-extrabold tracking-tight mt-1 truncate"
                style={{ color: currentCycle.isCredit ? 'var(--bl-ok)' : 'var(--bl-text)' }}
                data-testid="current-cycle-amount"
              >
                <Priv on={privacyBlur} mask="••••••">
                  {currentCycle.isCredit
                    ? `−${fmtMoney(Math.abs(currentCycle.net), currency)}`
                    : fmtMoney(currentCycle.net, currency)}
                </Priv>
              </div>

              <div className="mt-1 text-[9.5px] leading-snug" style={{ color: 'var(--bl-text-3)' }}>
                {currentCycle.isCredit ? (
                  'Credit balance'
                ) : (currentCycle.projectedNominalDueDate || currentCycle.projectedDueDate) ? (
                  <>
                    Proj. due {fmtShortDate(currentCycle.projectedNominalDueDate || currentCycle.projectedDueDate)}
                    {currentCycle.projectedDatesDiffer && currentCycle.projectedEffectivePayByDate && (
                      <>
                        {' · '}
                        <span style={{ color: 'var(--bl-warn)', fontWeight: 700 }}>
                          Pay by {fmtShortDate(currentCycle.projectedEffectivePayByDate)}
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  'Open cycle net'
                )}
              </div>
            </div>

            {/* Card 3 — Total Owed */}
            <div className="bl-card p-2.5 min-w-0" data-testid="card-total-owed">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[9.5px] font-extrabold uppercase tracking-[0.06em] truncate" style={{ color: 'var(--bl-text-3)' }}>
                  Total Owed
                </span>
                <span
                  className={`bl-chip shrink-0 ${totalOwed.isCredit ? 'bl-chip-ok' : 'bl-chip-neutral'}`}
                  style={{ padding: '1px 5px', fontSize: '9px' }}
                >
                  {totalOwed.isCredit ? 'Credit' : 'Bank'}
                </span>
              </div>

              <div
                className="bl-num text-[17px] leading-tight font-extrabold tracking-tight mt-1 truncate"
                style={{ color: totalOwed.isCredit ? 'var(--bl-ok)' : 'var(--bl-text)' }}
                data-testid="total-owed-amount"
              >
                <Priv on={privacyBlur} mask="••••••">
                  {totalOwed.isCredit
                    ? `−${fmtMoney(Math.abs(totalOwed.totalOwed), currency)}`
                    : fmtMoney(totalOwed.totalOwed, currency)}
                </Priv>
              </div>

              <div className="mt-1 text-[9.5px] truncate" style={{ color: 'var(--bl-text-3)' }}>
                {!hasCreditLimit && totalOwed.remainingEppBalance > 0 ? (
                  <>EPP <Priv on={privacyBlur} mask="•••">{fmtMoney(totalOwed.remainingEppBalance, currency)}</Priv> unposted</>
                ) : (
                  'Due next + open cycle'
                )}
              </div>
            </div>
          </div>
        </section>
        )}
      </div>

      {/* Compact single-row Activity quick-peek bar (keeps Home zero-long-scroll) */}
      {onNavigateActivity && (
        <button
          type="button"
          onClick={() => onNavigateActivity()}
          data-testid="dashboard-recent-strip"
          className="bl-card px-3 py-2 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform"
        >
          <div className="min-w-0 flex items-center gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider shrink-0" style={{ color: 'var(--bl-text-3)' }}>
              {isCashMode ? 'Latest Cash' : 'Latest'}
            </span>
            {latestTx ? (
              <span className="text-[11.5px] font-semibold truncate" style={{ color: 'var(--bl-text)' }}>
                <Priv on={privacyBlur} mask="••••••">{latestTx.title}</Priv>{' '}
                <span className="bl-num font-bold" style={{ color: latestTx.type === 'income' ? 'var(--bl-ok)' : 'var(--bl-text-2)' }}>
                  <Priv on={privacyBlur} mask="•••">
                    {latestTx.type === 'income' ? '+' : '−'}{formatAmt(latestTx.origAmount ?? latestTx.amount)} {currency}
                  </Priv>
                </span>
              </span>
            ) : (
              <span className="text-[11px]" style={{ color: 'var(--bl-text-3)' }}>
                No entries in {monthShort || 'this month'}
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-0.5 text-[10.5px] font-bold shrink-0" style={{ color: 'var(--bl-accent)' }}>
            <span><Priv on={privacyBlur} mask="••">{visibleMonthEntries.length}</Priv></span>
            <ChevronRight size={12} />
          </span>
        </button>
      )}
    </div>
  );
}

