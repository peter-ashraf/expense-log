import React from 'react';
import { Eye, EyeOff, AlertTriangle, ArrowRight, CreditCard, Banknote, Sparkles, CheckCircle2 } from 'lucide-react';
import Priv from '../Priv';

export default function BillingHomeCards({
  billingCtx,
  accounts = [],
  account = 'all',
  currency = 'EGP',
  privacyBlur = false,
  onTogglePrivacy,
  onOpenPaySim,
  isReadOnly = false,
}) {
  const { cards, homeModel, selectCard, fmtMoney, fmtShortDate } = billingCtx;
  if (!homeModel) return null;

  const { dueNext, currentCycle, totalOwed, isAllCards } = homeModel;
  const cashAccounts = accounts.filter((a) => a.type === 'cash' && !a.archived);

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
  const availLimitPct =
    totalOwed.creditLimit > 0 && totalOwed.availableCredit !== null
      ? Math.min(100, Math.max(0, Math.round((totalOwed.availableCredit / totalOwed.creditLimit) * 100)))
      : null;

  return (
    <div className="bl-home-wrap" data-testid="billing-home-cards">
      {/* Compact Card Switcher + Hide Numbers toggle */}
      <div className="flex items-start gap-1.5 min-w-0">
        <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1" role="tablist" aria-label="Cards">
          {cards.length > 1 && (
            <button
              type="button"
              role="tab"
              aria-selected={isAllCards}
              data-testid="card-tab-all"
              onClick={() => selectCard('all')}
              className={`bl-pill ${isAllCards ? 'is-active' : ''}`}
              style={{ padding: '4px 9px', fontSize: '11px' }}
            >
              All Cards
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
          {cashAccounts.map((ca) => (
            <button
              key={ca.name}
              type="button"
              role="tab"
              aria-selected={account === ca.name}
              onClick={() => selectCard(ca.name)}
              className="bl-pill inline-flex items-center gap-1"
              style={{ padding: '4px 8px', fontSize: '11px' }}
            >
              <Banknote size={10} />
              <span>{ca.name}</span>
            </button>
          ))}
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

      <div className="bl-home-cards-grid space-y-2.5 md:space-y-0">
        {/* Card 1 — Due Next (tapping opens Payment Simulator) */}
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
          className="bl-card bl-card-primary bl-home-card-span p-3.5 text-left cursor-pointer active:scale-[0.99] transition-transform"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[10.5px] font-extrabold uppercase tracking-[0.08em]" style={{ color: 'var(--bl-accent)' }}>
                Due Next
              </span>
              {dueNext.isSeed && <span className="bl-chip bl-chip-neutral">Seed</span>}
              {isAllCards && dueNext.closedCount > 1 && (
                <span className="bl-chip bl-chip-neutral">{dueNext.closedCount} cycles</span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {dueStatusText && (
                <span className={`bl-chip ${dueStatusCls}`}>
                  {dueNext.remaining <= 0 && <CheckCircle2 size={10} />}
                  {dueStatusText}
                </span>
              )}
            </div>
          </div>

          <div className="mt-1.5 flex items-end justify-between gap-2">
            <div className="min-w-0">
              <div
                className="bl-num leading-none font-extrabold tracking-tight whitespace-nowrap"
                style={{ fontSize: 'clamp(22px, 6.4vw, 29px)' }}
                data-testid="due-next-amount"
              >
                <Priv on={privacyBlur} mask="••••••">{fmtMoney(dueNext.remaining, currency)}</Priv>
              </div>
              <div className="text-[11px] mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5" style={{ color: 'var(--bl-text-2)' }}>
                {dueNext.nominalDueDate ? (
                  <>
                    <span>Due {fmtShortDate(dueNext.nominalDueDate)}</span>
                    {dueNext.datesDiffer && (
                      <span className="bl-chip bl-chip-warn" style={{ padding: '1px 6px' }}>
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11.5px] font-bold shrink-0 whitespace-nowrap"
                style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
              >
                <span>{isAllCards ? 'Select card' : 'Pay'}</span>
                <ArrowRight size={12} />
              </span>
            )}
          </div>

          {/* Paid-so-far progress bar (strictly payments — never refunds or needsReview) */}
          <div className="mt-2.5">
            <div className="bl-progress" aria-label={privacyBlur ? 'Payments applied (hidden)' : 'Payments applied'}>
              <i
                style={
                  privacyBlur
                    ? {
                        width: '100%',
                        backgroundColor: 'var(--bl-border)',
                        opacity: 0.45,
                      }
                    : {
                        width: `${dueNext.totalDue > 0 ? paidPct : 0}%`,
                        backgroundColor: dueNext.remaining <= 0 ? 'var(--bl-ok)' : 'var(--bl-accent)',
                      }
                }
              />
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px]" style={{ color: 'var(--bl-text-2)' }}>
              <span className="bl-num">
                Paid <Priv on={privacyBlur} mask="••••">{fmtMoney(dueNext.paid, currency)}</Priv> of{' '}
                <Priv on={privacyBlur} mask="••••">{fmtMoney(dueNext.totalDue, currency)}</Priv>
              </span>
              {dueNext.minimumMet ? (
                <span className="bl-num font-semibold inline-flex items-center gap-1" style={{ color: 'var(--bl-ok)' }} data-testid="due-next-min-met">
                  <span>Minimum met ✓</span>
                  <span style={{ color: 'var(--bl-text-3)', fontWeight: 500 }}>
                    · <Priv on={privacyBlur} mask="••••">{fmtMoney(dueNext.minimumDue, currency)}</Priv>
                  </span>
                </span>
              ) : (
                <span className="bl-num font-semibold" style={{ color: 'var(--bl-text)' }}>
                  Min due <Priv on={privacyBlur} mask="••••">{fmtMoney(dueNext.remainingMin, currency)}</Priv>
                </span>
              )}
            </div>
          </div>

          {dueNext.hasActiveCashAdvance ? (
            <div
              className="mt-2 px-2.5 py-1.5 rounded-xl text-[10.5px] font-medium flex items-start gap-1.5"
              style={{ backgroundColor: 'var(--bl-warn-soft)', color: 'var(--bl-warn)' }}
            >
              <AlertTriangle size={12} className="shrink-0 mt-0.5" />
              <span>
                Active cash advance accrues daily interest
                {dueNext.estimatedCashAdvanceInterestPiasters > 0 && (
                  <> (~<Priv on={privacyBlur} mask="•••">{fmtMoney(dueNext.estimatedCashAdvanceInterestPiasters, currency)}</Priv> est.)</>
                )}
                .
              </span>
            </div>
          ) : dueNext.remaining > 0 ? (
            <div className="mt-1.5 text-[10.5px] inline-flex items-center gap-1" style={{ color: 'var(--bl-text-3)' }}>
              <Sparkles size={11} style={{ color: 'var(--bl-ok)' }} />
              <span>Pay full statement by {fmtShortDate(dueNext.effectivePayByDate)} to avoid interest</span>
            </div>
          ) : (
            <div className="mt-1.5 text-[10.5px] inline-flex items-center gap-1" style={{ color: 'var(--bl-ok)' }}>
              <CheckCircle2 size={11} />
              <span>No closed statement interest due</span>
            </div>
          )}
        </div>

        {/* Card 2 — Current Cycle */}
        <div className="bl-card p-3.5" data-testid="card-current-cycle">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[10.5px] font-extrabold uppercase tracking-[0.08em]" style={{ color: 'var(--bl-text-3)' }}>
                Current Cycle
              </span>
              {currentCycle.isCredit && <span className="bl-chip bl-chip-ok">Credit Balance</span>}
            </div>
            {currentCycle.daysUntilClose !== null && (
              <span className="bl-chip bl-chip-neutral">
                {currentCycle.daysUntilClose <= 0 ? 'Closes today' : `Closes in ${currentCycle.daysUntilClose}d`}
              </span>
            )}
          </div>

          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <div
              className="bl-num text-[24px] leading-tight font-extrabold tracking-tight"
              style={{ color: currentCycle.isCredit ? 'var(--bl-ok)' : 'var(--bl-text)' }}
              data-testid="current-cycle-amount"
            >
              <Priv on={privacyBlur} mask="••••••">
                {currentCycle.isCredit
                  ? `−${fmtMoney(Math.abs(currentCycle.net), currency)}`
                  : fmtMoney(currentCycle.net, currency)}
              </Priv>
            </div>
            {currentCycle.projectedDueDate && (
              <span className="text-[10.5px] font-semibold shrink-0" style={{ color: 'var(--bl-text-2)' }}>
                Proj. due {fmtShortDate(currentCycle.projectedDueDate)}
              </span>
            )}
          </div>

          <div className="mt-1 text-[10.5px]" style={{ color: 'var(--bl-text-3)' }}>
            {isAllCards
              ? 'Combined open-cycle spend net of post-cutoff refunds'
              : `${fmtShortDate(currentCycle.periodStart)} – ${fmtShortDate(currentCycle.periodEnd)} · net of post-cutoff refunds`}
          </div>
        </div>

        {/* Card 3 — Total Owed */}
        <div className="bl-card p-3.5" data-testid="card-total-owed">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[10.5px] font-extrabold uppercase tracking-[0.08em]" style={{ color: 'var(--bl-text-3)' }}>
                Total Owed
              </span>
              {totalOwed.isCredit ? (
                <span className="bl-chip bl-chip-ok">Credit Balance</span>
              ) : (
                <span className="bl-chip bl-chip-neutral">Matches bank balance</span>
              )}
            </div>
          </div>

          <div
            className="bl-num text-[24px] leading-tight font-extrabold tracking-tight mt-1.5"
            style={{ color: totalOwed.isCredit ? 'var(--bl-ok)' : 'var(--bl-text)' }}
            data-testid="total-owed-amount"
          >
            <Priv on={privacyBlur} mask="••••••">
              {totalOwed.isCredit
                ? `−${fmtMoney(Math.abs(totalOwed.totalOwed), currency)}`
                : fmtMoney(totalOwed.totalOwed, currency)}
            </Priv>
          </div>

          <div className="mt-1.5 space-y-1 text-[10.5px]" style={{ color: 'var(--bl-text-2)' }}>
            {totalOwed.availableCredit !== null && totalOwed.creditLimit > 0 && (
              <div className="flex items-center justify-between gap-2" data-testid="home-available-credit">
                <span>Available credit</span>
                <span className="bl-num font-semibold" style={{ color: !privacyBlur && totalOwed.availableCredit <= 0 ? 'var(--bl-danger)' : 'var(--bl-text)' }}>
                  <Priv on={privacyBlur} mask="••••">{fmtMoney(totalOwed.availableCredit, currency)}</Priv>
                  <span style={{ color: 'var(--bl-text-3)' }}>
                    {' / '}
                    <Priv on={privacyBlur} mask="••••">{fmtMoney(totalOwed.creditLimit, currency)}</Priv>
                    {availLimitPct !== null ? (
                      <> (<Priv on={privacyBlur} mask="••%">{`${availLimitPct}%`}</Priv>)</>
                    ) : ''}
                  </span>
                </span>
              </div>
            )}
            {totalOwed.remainingEppBalance > 0 && (
              <div className="flex items-center justify-between gap-2" data-testid="home-remaining-epp">
                <span>Remaining EPP <span style={{ color: 'var(--bl-text-3)' }}>(unposted, separate)</span></span>
                <span className="bl-num font-semibold" style={{ color: 'var(--bl-text)' }}>
                  <Priv on={privacyBlur} mask="••••">{fmtMoney(totalOwed.remainingEppBalance, currency)}</Priv>
                </span>
              </div>
            )}
            {!totalOwed.remainingEppBalance && !(totalOwed.availableCredit !== null && totalOwed.creditLimit > 0) && (
              <div style={{ color: 'var(--bl-text-3)' }}>
                Closed unpaid + current cycle net
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
