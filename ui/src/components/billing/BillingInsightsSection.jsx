import React, { useState } from 'react';
import { Lock, AlertTriangle } from 'lucide-react';
import Priv from '../Priv';
import StatementDetailSheet from './StatementDetailSheet';

export default function BillingInsightsSection({
  billingCtx,
  month,
  viewData,
  currency = 'EGP',
  privacyBlur = false,
  isReadOnly = false,
  onOpenAudit,
  renderCalendarInsights,
}) {
  const [mode, setMode] = useState('cycle'); // 'cycle' | 'calendar'
  const [detailStmtKey, setDetailStmtKey] = useState(null);

  const { cards, insightsCard, selectCard, statementBars, calendarSplit, fmtMoney, fmtShortDate } = billingCtx;
  const maxVal = Math.max(100, ...statementBars.map((s) => Math.max(0, s.totalDue || 0)));
  const activeStatement = detailStmtKey ? statementBars.find((s) => s.key === detailStmtKey) || null : null;

  const fmtRangeLabel = (rawLabel) => {
    if (!rawLabel) return '—';
    const parts = String(rawLabel).split('..');
    if (parts.length !== 2) return rawLabel;
    const fmt = (iso) => (fmtShortDate ? fmtShortDate(iso) : iso.slice(5));
    return `${fmt(parts[0])} – ${fmt(parts[1])}`;
  };
  const beforeGross = calendarSplit ? (calendarSplit.beforeCutoff.gross ?? Math.max(0, calendarSplit.beforeCutoff.total)) : 0;
  const afterGross = calendarSplit ? (calendarSplit.afterCutoff.gross ?? Math.max(0, calendarSplit.afterCutoff.total)) : 0;
  const beforeRefunds = calendarSplit ? (calendarSplit.beforeCutoff.refunds || 0) : 0;
  const afterRefunds = calendarSplit ? (calendarSplit.afterCutoff.refunds || 0) : 0;

  const splitBeforePct =
    calendarSplit && (beforeGross + afterGross > 0)
      ? Math.round((beforeGross / (beforeGross + afterGross)) * 100)
      : 50;

  return (
    <div className="space-y-3" data-testid="billing-insights-section">
      {/* Segmented toggle */}
      <div className="bl-seg grid-cols-2" role="tablist" aria-label="Insights mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'cycle'}
          data-testid="insights-mode-cycle"
          className={mode === 'cycle' ? 'is-active' : ''}
          onClick={() => setMode('cycle')}
        >
          Billing cycle
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'calendar'}
          data-testid="insights-mode-calendar"
          className={mode === 'calendar' ? 'is-active' : ''}
          onClick={() => setMode('calendar')}
        >
          Calendar
        </button>
      </div>

      {/* Card selector if multiple cards */}
      {cards.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {cards.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                selectCard(c.accountName || c.name);
                setDetailStmtKey(null);
              }}
              className={`bl-pill ${insightsCard?.id === c.id ? 'is-active' : ''}`}
            >
              {c.name || c.accountName}
            </button>
          ))}
        </div>
      )}

      {mode === 'cycle' && (
        <div className="space-y-3" data-testid="insights-billing-cycle">
          {/* Statement bar chart */}
          <div className="bl-card p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold">Statements by due date</h3>
                <div className="text-[10.5px]" style={{ color: 'var(--bl-text-3)' }}>
                  Tap a bar for full breakdown &amp; bank reconciliation
                </div>
              </div>
              {insightsCard && (
                <span className="bl-chip bl-chip-neutral">Cutoff {insightsCard.cutoffDay}th</span>
              )}
            </div>

            {statementBars.length === 0 ? (
              <div className="py-8 text-center text-[12px]" style={{ color: 'var(--bl-text-3)' }}>
                No statement history yet.
              </div>
            ) : (
              <div className="grid grid-flow-col auto-cols-fr gap-2.5 items-end pt-4" style={{ minHeight: 150 }}>
                {statementBars.map((s) => {
                  const pct = Math.max(8, Math.round((Math.max(0, s.totalDue || 0) / maxVal) * 100));
                  const barColor = s.isOpen
                    ? 'var(--bl-accent)'
                    : s.unpaid <= 0
                      ? 'var(--bl-ok)'
                      : 'var(--bl-warn)';
                  return (
                    <button
                      key={s.key}
                      type="button"
                      data-testid={`stmt-bar-${s.key}`}
                      onClick={() => setDetailStmtKey(s.key)}
                      className="flex flex-col items-center gap-1.5 group min-w-0"
                    >
                      <span className="bl-num text-[9.5px] font-bold leading-tight text-center break-words" style={{ color: 'var(--bl-text-2)' }}>
                        <Priv on={privacyBlur} mask="•••">{fmtMoney(Math.max(0, s.totalDue || 0))}</Priv>
                      </span>
                      <div className="w-full h-24 rounded-xl flex items-end p-1" style={{ backgroundColor: 'var(--bl-surface-2)' }}>
                        <div
                          className="w-full rounded-lg transition-all duration-300 group-active:scale-95"
                          style={
                            privacyBlur
                              ? { height: '50%', backgroundColor: 'var(--bl-border-strong)', opacity: 0.45 }
                              : { height: `${pct}%`, backgroundColor: barColor }
                          }
                        />
                      </div>
                      <span className="text-[10px] font-bold leading-tight text-center" style={{ color: 'var(--bl-text)' }}>
                        {s.label}
                      </span>
                      <div className="flex items-center gap-1 min-h-[14px]">
                        {s.isSeed && <span className="bl-chip bl-chip-neutral" style={{ padding: '0 4px', fontSize: 9 }}>Seed</span>}
                        {s.locked && <Lock size={9} style={{ color: 'var(--bl-text-3)' }} />}
                        {s.needsReconciliation && <AlertTriangle size={9} style={{ color: 'var(--bl-warn)' }} />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tappable statement summary list */}
          <div className="bl-card overflow-hidden">
            <div className="divide-y" style={{ borderColor: 'var(--bl-border)' }}>
              {[...statementBars].reverse().map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setDetailStmtKey(s.key)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[13px] font-bold">{s.label}</span>
                      {s.isOpen && <span className="bl-chip bl-chip-accent">Open</span>}
                      {s.isSeed && <span className="bl-chip bl-chip-neutral">Seed</span>}
                      {s.locked && <span className="bl-chip bl-chip-neutral"><Lock size={9} /> Locked</span>}
                      {s.needsReconciliation && <span className="bl-chip bl-chip-warn">Needs reconciliation</span>}
                    </div>
                    <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--bl-text-3)' }}>
                      {s.periodStart} – {s.periodEnd}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="bl-num text-[13px] font-extrabold">
                      <Priv on={privacyBlur} mask="••••">{fmtMoney(s.totalDue || 0)}</Priv>
                    </div>
                    <div className="text-[10px]" style={{ color: s.unpaid <= 0 && !s.isOpen ? 'var(--bl-ok)' : 'var(--bl-text-3)' }}>
                      {s.isOpen ? 'In progress' : s.unpaid <= 0 ? 'Paid' : <>Rem <Priv on={privacyBlur} mask="•••">{fmtMoney(s.unpaid)}</Priv></>}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {mode === 'calendar' && (
        <div className="space-y-3" data-testid="insights-calendar-mode">
          {/* Required label banner */}
          <div className="bl-card p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[12px] font-bold">Spending by month (not amount due)</span>
              {month && <span className="bl-chip bl-chip-neutral">{month}</span>}
            </div>

            {calendarSplit && (
              <div className="space-y-1.5" data-testid="calendar-cycle-split">
                <div className="text-[10.5px]" style={{ color: 'var(--bl-text-3)' }}>
                  Two-cycle split for {insightsCard?.name || insightsCard?.accountName} (cutoff day {calendarSplit.cutoffDay})
                </div>
                <div className="h-2.5 rounded-full overflow-hidden flex" style={{ backgroundColor: 'var(--bl-surface-2)' }}>
                  {privacyBlur ? (
                    <div style={{ width: '100%', backgroundColor: 'var(--bl-border-strong)', opacity: 0.45 }} />
                  ) : (
                    <>
                      <div style={{ width: `${splitBeforePct}%`, backgroundColor: 'var(--bl-accent)' }} />
                      <div style={{ width: `${100 - splitBeforePct}%`, backgroundColor: 'var(--bl-warn)' }} />
                    </>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                  <div className="min-w-0">
                    <div className="leading-snug" style={{ color: 'var(--bl-text-3)' }}>
                      Before cutoff ({fmtRangeLabel(calendarSplit.beforeCutoff.label)})
                    </div>
                    <div className="bl-num font-bold" style={{ color: 'var(--bl-accent)' }}>
                      <Priv on={privacyBlur} mask="••••">{fmtMoney(beforeGross)}</Priv>
                    </div>
                    {beforeRefunds > 0 && (
                      <div className="bl-num text-[10px]" style={{ color: 'var(--bl-ok)' }}>
                        −<Priv on={privacyBlur} mask="•••">{fmtMoney(beforeRefunds)}</Priv> refunds
                      </div>
                    )}
                    <div style={{ color: 'var(--bl-text-3)' }}>
                      → {calendarSplit.beforeCutoff.statementKey} ({calendarSplit.beforeCutoff.count})
                    </div>
                  </div>
                  <div className="text-right min-w-0">
                    <div className="leading-snug" style={{ color: 'var(--bl-text-3)' }}>
                      After cutoff ({fmtRangeLabel(calendarSplit.afterCutoff.label)})
                    </div>
                    <div className="bl-num font-bold" style={{ color: 'var(--bl-warn)' }}>
                      <Priv on={privacyBlur} mask="••••">{fmtMoney(afterGross)}</Priv>
                    </div>
                    {afterRefunds > 0 && (
                      <div className="bl-num text-[10px]" style={{ color: 'var(--bl-ok)' }}>
                        −<Priv on={privacyBlur} mask="•••">{fmtMoney(afterRefunds)}</Priv> refunds
                      </div>
                    )}
                    <div style={{ color: 'var(--bl-text-3)' }}>
                      → {calendarSplit.afterCutoff.statementKey} ({calendarSplit.afterCutoff.count})
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {renderCalendarInsights?.()}
        </div>
      )}

      <StatementDetailSheet
        open={Boolean(activeStatement)}
        statement={activeStatement}
        card={insightsCard}
        currency={currency}
        privacyBlur={privacyBlur}
        isReadOnly={isReadOnly}
        view={viewData}
        onOpenAudit={onOpenAudit ? (cid) => {
          setDetailStmtKey(null);
          onOpenAudit(cid || insightsCard?.id);
        } : undefined}
        onClose={() => setDetailStmtKey(null)}
      />
    </div>
  );
}
