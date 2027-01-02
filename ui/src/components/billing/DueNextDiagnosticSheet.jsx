import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  Copy,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  ChevronDown,
  ChevronUp,
  Terminal,
} from 'lucide-react';
import { appToast as toast } from '../../lib/motionConfig';
import { billing, store } from '../../lib/bridge';
import Priv from '../Priv';

export default function DueNextDiagnosticSheet({
  open,
  cardId = null,
  billingCtx,
  currency = 'EGP',
  privacyBlur = false,
  isReadOnly = false,
  onOpenReview,
  onClose,
}) {
  const { cards, byCardId, fmtMoney, logDueNextDiagnostic } = billingCtx;
  const [pickedCardId, setPickedCardId] = useState('');
  const [filterType, setFilterType] = useState('all'); // 'all' | 'purchase' | 'installment' | 'fee' | 'refund' | 'mismatch'
  const [showContext, setShowContext] = useState(false);

  useEffect(() => {
    if (!open) return;
    const valid = cardId && cardId !== 'all' && cards.some((c) => c.id === cardId);
    setPickedCardId(valid ? cardId : (cards[0]?.id || ''));
    setFilterType('all');
    setShowContext(false);
  }, [open, cardId, cards]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const summary = pickedCardId ? byCardId[pickedCardId] || null : null;
  const diag = useMemo(() => {
    if (!summary) return null;
    return summary.dueNextDiagnostic || billing.buildDueNextDiagnostic(summary);
  }, [summary]);

  const repairableMismatches = useMemo(
    () => (diag?.cutoffMismatches || []).filter((m) => !m.manualStatementOverride),
    [diag]
  );

  const handleCopyLog = async () => {
    if (!diag) return;
    const text = logDueNextDiagnostic?.(diag.cardId) || billing.formatDueNextDiagnosticLog(diag, currency);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        toast.success('Audit log copied & printed to console');
      } else {
        toast.success('Audit log printed to browser console');
      }
    } catch {
      toast.success('Audit log printed to browser console');
    }
  };

  const handleRepairMismatches = () => {
    if (!diag || isReadOnly) return;
    try {
      const res = store.applyCardRulesChange(diag.cardId, null, { reassignStatements: true });
      toast.success(`Reassigned ${res.reassignedCount} ${res.reassignedCount === 1 ? 'entry' : 'entries'} to cutoff day ${diag.cutoffDay}`);
    } catch (e) {
      toast.error(e.message || 'Could not reassign statement keys');
    }
  };

  const anchorLabel = (src) => {
    if (src === 'stageBSeed') return 'Stage B Seed';
    if (src === 'legacyBalanceAnchor') return 'Bank Outstanding Anchor';
    if (src === 'legacyBalanceAnchorMidCycle') return 'Mid-cycle Bank Anchor';
    return 'Full Transaction History';
  };

  const modal = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="due-next-audit-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="tt-modal-overlay fixed inset-0 z-[72] flex flex-col justify-end sm:justify-center items-center"
        >
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Due Next Audit and Sum Proof"
            data-testid="due-next-diagnostic-sheet"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
            className="tt-modal-sheet bl-fixed-sheet relative z-10 w-full max-w-[520px] rounded-t-[26px] sm:rounded-[26px] shadow-2xl"
          >
            {/* Fixed Header */}
            <div
              className="bl-fixed-sheet-head px-4 pt-3 pb-2.5 border-b flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--bl-border)', background: 'var(--bg-sheet)' }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Terminal size={14} style={{ color: 'var(--bl-accent)' }} />
                  <h3 className="text-[14.5px] font-bold truncate" style={{ color: 'var(--bl-text)' }}>
                    Due Next Audit
                  </h3>
                </div>
                {diag && (
                  <div className="text-[10.5px] truncate mt-0.5" style={{ color: 'var(--bl-text-3)' }}>
                    {diag.cardName} · Cutoff {diag.cutoffDay}th · Due {diag.dueDay}th · {anchorLabel(diag.anchorSource)}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {diag && (
                  <button
                    type="button"
                    data-testid="btn-copy-audit-log"
                    onClick={handleCopyLog}
                    className="bl-pill inline-flex items-center gap-1"
                    style={{ padding: '5px 9px', fontSize: '11px' }}
                    title="Copy full audit log and print to console"
                  >
                    <Copy size={11} />
                    <span>Copy log</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="p-2 rounded-full"
                  style={{ backgroundColor: 'var(--bl-surface-2)', color: 'var(--bl-text-2)' }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Card selector when multiple cards */}
            {cards.length > 1 && (
              <div
                className="bl-fixed-sheet-tabs px-4 py-2 border-b flex items-center gap-1.5 overflow-x-auto no-scrollbar"
                style={{ borderColor: 'var(--bl-border)', background: 'var(--bg-sheet)' }}
              >
                {cards.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setPickedCardId(c.id)}
                    className={`bl-pill ${c.id === pickedCardId ? 'is-active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: '11px' }}
                  >
                    {c.name || c.accountName}
                  </button>
                ))}
              </div>
            )}

            {/* Scrollable Body */}
            <div className="bl-fixed-sheet-body px-4 py-3 space-y-3 scroll-fade-y scroll-fade-compact">
              {!diag ? (
                <div className="bl-card p-5 text-center text-[12px]" style={{ color: 'var(--bl-text-3)' }}>
                  No billing card selected.
                </div>
              ) : (
                <>
                  {/* Top Sum Proof Banner */}
                  <div className="bl-card p-3 space-y-2" data-testid="diag-sum-proof">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--bl-accent)' }}>
                        Algebraic Proof
                      </span>
                      <span
                        className={`bl-chip ${diag.ledgerIdentity.matches && diag.dueNextMatchesClosedUnpaid ? 'bl-chip-ok' : 'bl-chip-warn'}`}
                        data-testid="diag-identity-badge"
                      >
                        {diag.ledgerIdentity.matches && diag.dueNextMatchesClosedUnpaid ? (
                          <><CheckCircle2 size={10} /> Identity verified</>
                        ) : (
                          <><AlertTriangle size={10} /> Check reconciliation</>
                        )}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl p-2" style={{ backgroundColor: 'var(--bl-surface-2)' }}>
                        <div className="text-[9.5px] font-bold uppercase" style={{ color: 'var(--bl-text-3)' }}>Statement Total</div>
                        <div className="bl-num text-[13px] font-extrabold mt-0.5">
                          <Priv on={privacyBlur} mask="••••">{fmtMoney(diag.totalDueNextStatementsDue)}</Priv>
                        </div>
                      </div>
                      <div className="rounded-xl p-2" style={{ backgroundColor: 'var(--bl-surface-2)' }}>
                        <div className="text-[9.5px] font-bold uppercase" style={{ color: 'var(--bl-text-3)' }}>Paid After Close</div>
                        <div className="bl-num text-[13px] font-extrabold mt-0.5" style={{ color: 'var(--bl-ok)' }}>
                          <Priv on={privacyBlur} mask="••••">{fmtMoney(diag.totalDueNextPaid)}</Priv>
                        </div>
                      </div>
                      <div className="rounded-xl p-2" style={{ backgroundColor: 'var(--bl-accent-soft)' }}>
                        <div className="text-[9.5px] font-bold uppercase" style={{ color: 'var(--bl-accent)' }}>Due Next</div>
                        <div className="bl-num text-[13px] font-extrabold mt-0.5" style={{ color: 'var(--bl-accent)' }}>
                          <Priv on={privacyBlur} mask="••••">{fmtMoney(diag.totalDueNextRemaining)}</Priv>
                        </div>
                      </div>
                    </div>

                    <div className="text-[10.5px] space-y-0.5 pt-1 border-t" style={{ borderColor: 'var(--bl-border)', color: 'var(--bl-text-2)' }}>
                      <div className="flex justify-between gap-2">
                        <span>Anchor ({anchorLabel(diag.anchorSource)}{diag.anchorDate ? ` · ${diag.anchorDate}` : ''})</span>
                        <span className="bl-num font-bold shrink-0 whitespace-nowrap"><Priv on={privacyBlur} mask="••••">{fmtMoney(diag.anchorAmountPiasters)}</Priv></span>
                      </div>
                      {diag.anchorSource === 'legacyBalanceAnchorMidCycle' && diag.anchorLoggedNetUpToDatePiasters !== null && diag.anchorLoggedNetUpToDatePiasters !== undefined && (
                        <div className="flex justify-between gap-2 text-[10px]" style={{ color: 'var(--bl-text-3)' }}>
                          <span>
                            Back-solved opening ({diag.anchorOpeningCycleKey}) = anchor − logged ≤ {diag.anchorDate} (<Priv on={privacyBlur} mask="••••">{fmtMoney(diag.anchorLoggedNetUpToDatePiasters)}</Priv>)
                          </span>
                          <span className="bl-num font-bold shrink-0 whitespace-nowrap" style={{ color: 'var(--bl-text-2)' }}>
                            <Priv on={privacyBlur} mask="••••">{fmtMoney(diag.anchorOpeningCarryPiasters)}</Priv>
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between gap-2">
                        <span>Total Owed vs Ledger Identity</span>
                        <span className="bl-num font-bold shrink-0 whitespace-nowrap">
                          <Priv on={privacyBlur} mask="••••">{fmtMoney(diag.ledgerIdentity.totalOwed)}</Priv>
                          {' = '}
                          <Priv on={privacyBlur} mask="••••">{fmtMoney(diag.ledgerIdentity.ledgerIdentityTotal)}</Priv>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Cutoff Mismatch Alert */}
                  {diag.cutoffMismatches.length > 0 && (
                    <div
                      className="rounded-2xl p-3 space-y-2 border"
                      style={{ backgroundColor: 'var(--bl-warn-soft)', borderColor: 'var(--bl-warn)' }}
                      data-testid="diag-mismatch-alert"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-1.5 text-[11.5px]" style={{ color: 'var(--bl-warn)' }}>
                          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                          <span>
                            <b>{diag.cutoffMismatches.length}</b> {diag.cutoffMismatches.length === 1 ? 'entry has' : 'entries have'} a stamped <code>statementKey</code> that differs from cutoff day {diag.cutoffDay}.
                          </span>
                        </div>
                        {!isReadOnly && repairableMismatches.length > 0 && (
                          <button
                            type="button"
                            onClick={handleRepairMismatches}
                            className="px-2.5 py-1 rounded-full text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0"
                            style={{ backgroundColor: 'var(--bl-warn)', color: '#111827' }}
                          >
                            <Wrench size={10} /> Repair ({repairableMismatches.length})
                          </button>
                        )}
                      </div>
                      <div className="space-y-1 text-[10.5px]">
                        {diag.cutoffMismatches.slice(0, 8).map((m) => (
                          <div key={`${m.id}-${m.date}`} className="flex items-center justify-between gap-2">
                            <span className="truncate">
                              <b>{m.date}</b> · {m.description} ({m.stampedStatementKey} → {m.computedStatementKey}{m.manualStatementOverride ? ', manual' : ''})
                            </span>
                            <span className="bl-num font-bold shrink-0">
                              <Priv on={privacyBlur} mask="•••">{fmtMoney(m.amountPiasters)}</Priv>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Needs Review Shortcut */}
                  {diag.needsReviewEntries && diag.needsReviewEntries.length > 0 && !isReadOnly && onOpenReview && (
                    <button
                      type="button"
                      data-testid="diag-open-review-btn"
                      onClick={() => {
                        onClose?.();
                        onOpenReview('review');
                      }}
                      className="w-full rounded-2xl px-3 py-2.5 border flex items-center justify-between gap-2 text-left"
                      style={{ backgroundColor: 'var(--bl-warn-soft)', borderColor: 'var(--bl-warn)' }}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 text-[11.5px]" style={{ color: 'var(--bl-warn)' }}>
                        <AlertTriangle size={14} className="shrink-0" />
                        <span className="truncate font-bold">
                          {diag.needsReviewEntries.length} {diag.needsReviewEntries.length === 1 ? 'entry needs' : 'entries need'} review
                        </span>
                      </div>
                      <span
                        className="px-2.5 py-1 rounded-full text-[10.5px] font-extrabold shrink-0"
                        style={{ backgroundColor: 'var(--bl-warn)', color: '#111827' }}
                      >
                        Resolve
                      </span>
                    </button>
                  )}

                  {/* Per-Statement Formula + Itemized Entries */}
                  {diag.statements.length === 0 ? (
                    <div className="bl-card p-4 text-center text-[12px]" style={{ color: 'var(--bl-text-3)' }}>
                      No closed statements yet — all activity is in open cycle {diag.openKey}.
                    </div>
                  ) : (
                    diag.statements.map((st) => {
                      const filteredEntries = st.entries.filter((e) => {
                        if (filterType === 'all') return true;
                        if (filterType === 'mismatch') return e.statementKeyMismatch;
                        if (filterType === 'fee') return e.txType === 'fee' || e.txType === 'interest';
                        return e.txType === filterType;
                      });
                      const filteredSum = filteredEntries.reduce((acc, e) => acc + e.signedImpactPiasters, 0);

                      return (
                        <div key={st.key} className="bl-card overflow-hidden" data-testid={`diag-stmt-${st.key}`}>
                          {/* Statement header */}
                          <div
                            className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2"
                            style={{ borderColor: 'var(--bl-border)', backgroundColor: 'var(--bl-surface-2)' }}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[13px] font-extrabold">Statement {st.key}</span>
                                <span className="bl-chip bl-chip-neutral">{st.status}</span>
                                {st.sumProof.entriesMatchNetTransactions && st.sumProof.formulaMatchesCalculatedTotalDue && (
                                  <span className="bl-chip bl-chip-ok">
                                    <CheckCircle2 size={9} /> Sum OK
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--bl-text-3)' }}>
                                {st.periodStart} – {st.periodEnd} · Due {st.dueDate || st.effectivePayByDate}
                                {st.dueDate && st.effectivePayByDate && st.effectivePayByDate !== st.dueDate
                                  ? ` · Pay by ${st.effectivePayByDate}`
                                  : ''}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="bl-num text-[13px] font-extrabold">
                                <Priv on={privacyBlur} mask="••••">{fmtMoney(st.totalDue)}</Priv>
                              </div>
                              <div className="text-[10px]" style={{ color: 'var(--bl-text-3)' }}>
                                Rem <Priv on={privacyBlur} mask="•••">{fmtMoney(st.remainingDue)}</Priv>
                              </div>
                            </div>
                          </div>

                          {/* Algebraic equation breakdown */}
                          <div className="px-3.5 py-2.5 border-b space-y-1 text-[11px]" style={{ borderColor: 'var(--bl-border)' }}>
                            <div className="flex justify-between gap-2">
                              <span style={{ color: 'var(--bl-text-2)' }}>Opening / carried balance</span>
                              <span className="bl-num font-bold shrink-0 whitespace-nowrap"><Priv on={privacyBlur} mask="••••">{fmtMoney(st.openingBalance)}</Priv></span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="min-w-0" style={{ color: 'var(--bl-text-2)' }}>
                                Cycle payments ({st.cyclePayments.length})
                                {st.prepaymentsApplied > 0 && (
                                  <span style={{ color: 'var(--bl-text-3)' }}>
                                    {' '}· prepay <Priv on={privacyBlur} mask="•••">{fmtMoney(st.prepaymentsApplied)}</Priv>
                                  </span>
                                )}
                              </span>
                              <span className="bl-num font-bold shrink-0 whitespace-nowrap" style={{ color: 'var(--bl-ok)' }}>
                                −<Priv on={privacyBlur} mask="••••">{fmtMoney(st.cyclePaymentsTotal)}</Priv>
                              </span>
                            </div>
                            {st.cyclePayments.map((p) => (
                              <div key={`${p.id}-${p.effectiveDate}`} className="pl-3 flex justify-between gap-2 text-[10px]" style={{ color: 'var(--bl-text-3)' }}>
                                <span className="truncate">
                                  {p.effectiveDate} · {p.description} (prior {fmtMoney(p.appliedToPriorTotal)}, prepay {fmtMoney(p.appliedAsPrepayment)})
                                </span>
                                <span className="bl-num shrink-0 whitespace-nowrap"><Priv on={privacyBlur} mask="•••">{fmtMoney(p.amount)}</Priv></span>
                              </div>
                            ))}
                            <div className="flex justify-between gap-2">
                              <span className="min-w-0" style={{ color: 'var(--bl-text-2)' }}>
                                Gross charges (Purch {fmtMoney(st.purchases)} · EPP {fmtMoney(st.installments)} · Fees {fmtMoney(st.fees + st.interest)})
                              </span>
                              <span className="bl-num font-bold shrink-0 whitespace-nowrap">+<Priv on={privacyBlur} mask="••••">{fmtMoney(st.grossCharges)}</Priv></span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span style={{ color: 'var(--bl-text-2)' }}>Refunds &amp; credits</span>
                              <span className="bl-num font-bold shrink-0 whitespace-nowrap" style={{ color: 'var(--bl-ok)' }}>−<Priv on={privacyBlur} mask="••••">{fmtMoney(st.refunds)}</Priv></span>
                            </div>
                            <div className="flex justify-between gap-2 pt-1 border-t font-bold" style={{ borderColor: 'var(--bl-border)' }}>
                              <span>Net transactions ({st.entries.length} items)</span>
                              <span className="bl-num shrink-0 whitespace-nowrap"><Priv on={privacyBlur} mask="••••">{fmtMoney(st.netTransactions)}</Priv></span>
                            </div>
                            <div className="flex justify-between gap-2 font-extrabold">
                              <span>Statement Total Due{st.bankTotalDue !== null ? ' (reconciled)' : ''}</span>
                              <span className="bl-num shrink-0 whitespace-nowrap"><Priv on={privacyBlur} mask="••••">{fmtMoney(st.totalDue)}</Priv></span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span style={{ color: 'var(--bl-text-2)' }}>Paid after close ({st.paymentsAppliedDetail.length})</span>
                              <span className="bl-num font-bold" style={{ color: 'var(--bl-accent)' }}>−<Priv on={privacyBlur} mask="••••">{fmtMoney(st.paidAmount)}</Priv></span>
                            </div>
                            {st.paymentsAppliedDetail.map((p) => (
                              <div key={`${p.id}-${p.effectiveDate}-${p.paymentCycleKey}`} className="pl-3 flex justify-between gap-2 text-[10px]" style={{ color: 'var(--bl-text-3)' }}>
                                <span className="truncate">{p.effectiveDate} · {p.description} (cycle {p.paymentCycleKey})</span>
                                <span className="bl-num shrink-0">−<Priv on={privacyBlur} mask="•••">{fmtMoney(p.amount)}</Priv></span>
                              </div>
                            ))}
                          </div>

                          {/* Filter bar */}
                          <div className="px-3.5 py-2 border-b flex items-center gap-1 overflow-x-auto no-scrollbar" style={{ borderColor: 'var(--bl-border)' }}>
                            {[
                              { id: 'all', label: `All (${st.entries.length})` },
                              { id: 'purchase', label: 'Purchases' },
                              { id: 'installment', label: 'EPP' },
                              { id: 'fee', label: 'Fees' },
                              { id: 'refund', label: 'Refunds' },
                              ...(st.entries.some((e) => e.statementKeyMismatch) ? [{ id: 'mismatch', label: 'Mismatches' }] : []),
                            ].map((f) => (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => setFilterType(f.id)}
                                className={`bl-pill ${filterType === f.id ? 'is-active' : ''}`}
                                style={{ padding: '3px 8px', fontSize: '10px' }}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>

                          {/* Entry-by-entry ledger */}
                          <div className="divide-y max-h-[260px] overflow-y-auto" style={{ borderColor: 'var(--bl-border)' }}>
                            {filteredEntries.length === 0 ? (
                              <div className="p-3 text-center text-[11px]" style={{ color: 'var(--bl-text-3)' }}>
                                No entries in this filter.
                              </div>
                            ) : (
                              filteredEntries.map((e, i) => (
                                <div
                                  key={`${e.id || i}-${e.transactionDate}`}
                                  className="px-3.5 py-2 flex items-start justify-between gap-2 text-[11px]"
                                  data-testid={`diag-entry-${e.id || i}`}
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold truncate" style={{ color: 'var(--bl-text)' }}>
                                      {e.description}
                                    </div>
                                    <div className="flex items-center gap-1 flex-wrap mt-0.5 text-[9.5px]" style={{ color: 'var(--bl-text-3)' }}>
                                      <span className="bl-num">{e.transactionDate}</span>
                                      <span className="bl-chip bl-chip-neutral" style={{ padding: '0 5px', fontSize: 9 }}>
                                        {e.txType}
                                      </span>
                                      <span
                                        className={`bl-chip ${e.statementKeyMismatch ? 'bl-chip-warn' : 'bl-chip-neutral'}`}
                                        style={{ padding: '0 5px', fontSize: 9 }}
                                      >
                                        {e.statementKey}{e.statementKeyMismatch ? ` ≠ ${e.computedStatementKey}` : ''}
                                      </span>
                                      {e.manualStatementOverride && (
                                        <span className="bl-chip bl-chip-neutral" style={{ padding: '0 5px', fontSize: 9 }}>manual</span>
                                      )}
                                      {e.needsReview && (
                                        <span className="bl-chip bl-chip-warn" style={{ padding: '0 5px', fontSize: 9 }}>review</span>
                                      )}
                                      {e.source === 'syntheticEpp' && (
                                        <span className="bl-chip bl-chip-accent" style={{ padding: '0 5px', fontSize: 9 }}>scheduled EPP</span>
                                      )}
                                    </div>
                                  </div>
                                  <span
                                    className="bl-num font-extrabold shrink-0"
                                    style={{ color: e.signedImpactPiasters < 0 ? 'var(--bl-ok)' : 'var(--bl-text)' }}
                                  >
                                    <Priv on={privacyBlur} mask="••••">
                                      {e.signedImpactPiasters < 0 ? `−${fmtMoney(Math.abs(e.signedImpactPiasters))}` : `+${fmtMoney(e.signedImpactPiasters)}`}
                                    </Priv>
                                  </span>
                                </div>
                              ))
                            )}
                          </div>

                          {/* Subtotal proof footer */}
                          <div
                            className="px-3.5 py-2 border-t flex items-center justify-between text-[11px] font-extrabold"
                            style={{ borderColor: 'var(--bl-border)', backgroundColor: 'var(--bl-surface-2)' }}
                          >
                            <span>Shown subtotal ({filteredEntries.length})</span>
                            <span className="bl-num">
                              <Priv on={privacyBlur} mask="••••">{fmtMoney(filteredSum)}</Priv>
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}

                  {/* Collapsible Open-Cycle Refunds, Prior Cycles & Excluded Items */}
                  <div className="bl-card overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowContext((v) => !v)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-[11.5px] font-bold"
                    >
                      <span>
                        Prior cycles ({diag.priorStatements.length}) · Post-cutoff refunds ({diag.openCycleSummary?.postCutoffRefunds?.length || 0}) · Excluded ({diag.excludedEntries.length})
                      </span>
                      {showContext ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                    {showContext && (
                      <div className="px-3.5 pb-3 pt-1 border-t space-y-2.5 text-[10.5px]" style={{ borderColor: 'var(--bl-border)' }}>
                        {diag.priorStatements.length > 0 && (
                          <div className="space-y-1">
                            <div className="font-bold uppercase text-[9.5px]" style={{ color: 'var(--bl-text-3)' }}>Prior closed statements</div>
                            {diag.priorStatements.map((ps) => (
                              <div key={ps.key} className="flex justify-between gap-2">
                                <span>
                                  <b>{ps.key}</b> ({ps.status}{ps.isSeed ? ', seed' : ps.isAnchorStatement ? ', anchor' : ''}, {ps.entriesCount} items)
                                </span>
                                <span className="bl-num font-semibold">
                                  Due <Priv on={privacyBlur} mask="•••">{fmtMoney(ps.totalDue)}</Priv> · Paid <Priv on={privacyBlur} mask="•••">{fmtMoney(ps.paidAmount)}</Priv>
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {diag.openCycleSummary && (
                          <div className="space-y-1">
                            <div className="font-bold uppercase text-[9.5px]" style={{ color: 'var(--bl-text-3)' }}>
                              Post-cutoff refunds in open cycle {diag.openCycleSummary.key} (NOT netted against Due Next)
                            </div>
                            {diag.openCycleSummary.postCutoffRefunds.length === 0 ? (
                              <div style={{ color: 'var(--bl-text-3)' }}>None in open cycle.</div>
                            ) : (
                              diag.openCycleSummary.postCutoffRefunds.map((r, idx) => (
                                <div key={`${r.id || idx}`} className="flex justify-between gap-2">
                                  <span className="truncate">{r.transactionDate} · {r.description} ({r.statementKey})</span>
                                  <span className="bl-num font-bold shrink-0" style={{ color: 'var(--bl-ok)' }}>
                                    −<Priv on={privacyBlur} mask="•••">{fmtMoney(r.amountPiasters)}</Priv>
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        )}

                        {diag.excludedEntries.length > 0 && (
                          <div className="space-y-1">
                            <div className="font-bold uppercase text-[9.5px]" style={{ color: 'var(--bl-text-3)' }}>
                              Excluded entries ({diag.excludedEntries.length})
                            </div>
                            {diag.excludedEntries.slice(0, 12).map((ex, idx) => (
                              <div key={`${ex.id || idx}`} className="flex justify-between gap-2" style={{ color: 'var(--bl-text-2)' }}>
                                <span className="truncate">{ex.date} · {ex.description} ({ex.reason})</span>
                                <span className="bl-num shrink-0"><Priv on={privacyBlur} mask="•••">{fmtMoney(ex.amountPiasters)}</Priv></span>
                              </div>
                            ))}
                            {diag.excludedEntries.length > 12 && (
                              <div style={{ color: 'var(--bl-text-3)' }}>+ {diag.excludedEntries.length - 12} more excluded historical entries</div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            <div
              className="bl-fixed-sheet-foot tt-modal-footer px-4 pt-2.5 border-t flex items-center gap-2"
              style={{ borderColor: 'var(--bl-border)', backgroundColor: 'var(--bg-sheet)' }}
            >
              {diag && (
                <button
                  type="button"
                  onClick={handleCopyLog}
                  className="px-4 py-2.5 rounded-2xl text-[12.5px] font-bold border inline-flex items-center justify-center gap-1.5 shrink-0"
                  style={{ borderColor: 'var(--bl-border-strong)', backgroundColor: 'var(--bl-surface-2)', color: 'var(--bl-text)' }}
                >
                  <Copy size={13} />
                  <span>Copy log</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-2.5 rounded-2xl text-[13px] font-bold"
                style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
              >
                Done
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
