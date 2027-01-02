import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X, Lock, Unlock, AlertTriangle, Plus } from 'lucide-react';
import { appToast as toast } from '../../lib/motionConfig';
import { billing, store } from '../../lib/bridge';
import Priv from '../Priv';

export default function StatementDetailSheet({
  open,
  statement,
  card,
  currency = 'EGP',
  privacyBlur = false,
  isReadOnly = false,
  view,
  onOpenAudit,
  onClose,
}) {
  const [bankDue, setBankDue] = useState('');
  const [effPayBy, setEffPayBy] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open || !statement) return;
    setBankDue(
      statement.bankTotalDue !== null && statement.bankTotalDue !== undefined
        ? String(billing.fromPiasters(statement.bankTotalDue))
        : ''
    );
    setEffPayBy(statement.effectivePayByDate || statement.dueDate || '');
    setNotes(statement.notes || '');
  }, [open, statement?.key, card?.id]);

  if (!statement || !card) return null;

  const bankPiasters = bankDue.trim() === '' ? null : billing.toPiasters(bankDue);
  const unexplainedDiff = bankPiasters !== null ? bankPiasters - statement.totalDue : null;
  const datesDiffer = Boolean(statement.dueDate && statement.effectivePayByDate && statement.dueDate !== statement.effectivePayByDate);

  const handleSaveReconcile = () => {
    try {
      store.reconcileStatement(card.id, statement.key, {
        bankTotalDue: bankPiasters,
        effectivePayByDate: effPayBy || statement.dueDate,
        lock: true,
        notes,
      });
      toast.success(`Statement ${statement.key} reconciled & locked`);
      onClose?.();
    } catch (e) {
      toast.error(e.message || 'Could not reconcile statement');
    }
  };

  const handleReopen = () => {
    try {
      store.reopenStatement(card.id, statement.key);
      toast.success(`Statement ${statement.key} re-opened (needs reconciliation)`);
    } catch (e) {
      toast.error(e.message || 'Could not re-open statement');
    }
  };

  const handleClassifyFee = () => {
    if (!unexplainedDiff || unexplainedDiff === 0) return;
    try {
      const amt = billing.fromPiasters(Math.abs(unexplainedDiff));
      store.addEntry(
        {
          date: statement.periodEnd || billing.cairoTodayStr(),
          description: `Bank statement difference (${statement.key})`,
          amount: amt,
          type: unexplainedDiff > 0 ? 'Expense' : 'Income',
          category: unexplainedDiff > 0 ? '' : 'Income',
          sub: unexplainedDiff > 0 ? '' : 'Income',
          account: card.accountName || card.name,
        },
        {
          cardId: card.id,
          txType: unexplainedDiff > 0 ? 'fee' : 'refund',
          feeType: unexplainedDiff > 0 ? 'other' : '',
          statementKey: statement.key,
          manualStatementOverride: true,
          notes: 'Classified from reconciliation difference',
        }
      );
      toast.success(`Logged ${billing.formatPiasters(Math.abs(unexplainedDiff), currency)} adjustment`);
    } catch (e) {
      toast.error(e.message || 'Could not classify difference');
    }
  };

  const line = (label, valPiasters, { color, note, prefix = '' } = {}) => (
    <div className="flex items-start justify-between gap-2 py-1 text-[12px]">
      <div className="min-w-0">
        <span style={{ color: 'var(--bl-text-2)' }}>{label}</span>
        {note && <div className="text-[10px]" style={{ color: 'var(--bl-text-3)' }}>{note}</div>}
      </div>
      <span className="bl-num font-bold shrink-0" style={{ color: color || 'var(--bl-text)' }}>
        <Priv on={privacyBlur} mask="••••">{`${prefix}${billing.formatPiasters(valPiasters, currency)}`}</Priv>
      </span>
    </div>
  );

  const modal = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="statement-detail-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="tt-modal-overlay fixed inset-0 z-[70] flex flex-col justify-end items-center"
        >
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Statement ${statement.key} details`}
            data-testid="statement-detail-sheet"
            initial={{ y: '105%' }}
            animate={{ y: 0 }}
            exit={{ y: '105%' }}
            transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] }}
            className="tt-modal-sheet bl-fixed-sheet relative z-10 w-full max-w-[480px] rounded-t-[28px] border-t shadow-2xl"
            style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--bl-border-strong)' }}
          >
            <div className="bl-fixed-sheet-head tt-modal-header px-4 pt-3 pb-2.5 border-b flex items-center justify-between gap-2" style={{ borderColor: 'var(--bl-border)', backgroundColor: 'var(--bg-sheet)' }}>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="text-[15px] font-bold" style={{ color: 'var(--bl-text)' }}>
                    Statement {statement.key}
                  </h3>
                  {statement.isSeed && <span className="bl-chip bl-chip-neutral">Seed</span>}
                  {statement.locked && (
                    <span className="bl-chip bl-chip-neutral">
                      <Lock size={9} /> Locked
                    </span>
                  )}
                  {statement.needsReconciliation && (
                    <span className="bl-chip bl-chip-warn">Needs reconciliation</span>
                  )}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--bl-text-3)' }}>
                  {card.name || card.accountName} · {statement.periodStart} – {statement.periodEnd}
                </div>
              </div>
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

            <div className="bl-fixed-sheet-body tt-modal-body scroll-fade-y scroll-fade-compact px-4 py-3 space-y-3">
              {/* Dates */}
              <div className="bl-card p-3 flex items-center justify-between gap-2 text-[11.5px]">
                <div>
                  <div style={{ color: 'var(--bl-text-3)' }}>Nominal due date</div>
                  <div className="font-bold">{statement.dueDate || '—'}</div>
                </div>
                <div className="text-right">
                  <div style={{ color: datesDiffer ? 'var(--bl-warn)' : 'var(--bl-text-3)' }}>
                    Effective pay-by{datesDiffer ? ' (override)' : ''}
                  </div>
                  <div className="font-bold" style={{ color: datesDiffer ? 'var(--bl-warn)' : 'var(--bl-text)' }}>
                    {statement.effectivePayByDate || statement.dueDate || '—'}
                  </div>
                </div>
              </div>

              {/* Full statement breakdown (strictly additive to Statement Total Due) */}
              {(() => {
                const calcDue = statement.calculatedTotalDue ?? statement.totalDue ?? 0;
                const bankAdj = (statement.bankTotalDue !== null && statement.bankTotalDue !== undefined)
                  ? ((statement.totalDue ?? 0) - calcDue)
                  : 0;
                const cyclePay = statement.cyclePaymentsTotal || 0;
                const prepay = statement.prepaymentsApplied || 0;
                const appliedPrior = Math.max(0, cyclePay - prepay);
                const unpaidPrior = statement.unpaidPriorAfterCyclePayments || 0;
                const payNote = privacyBlur
                  ? 'Applied to prior balance first'
                  : (appliedPrior > 0 && prepay > 0)
                    ? `${billing.formatPiasters(appliedPrior, currency)} to prior · ${billing.formatPiasters(prepay, currency)} prepay`
                    : prepay > 0
                      ? 'Prepayment toward this cycle'
                      : 'Applied to prior balance';
                return (
                  <div className="bl-card p-3.5 divide-y" style={{ borderColor: 'var(--bl-border)' }}>
                    <div className="pb-1.5 space-y-0.5">
                      {statement.isSeed ? (
                        <>
                          {line('Opening balance seed', calcDue)}
                          {bankAdj !== 0 && line('Bank reconciliation adjustment', bankAdj, { prefix: bankAdj > 0 ? '+' : '', color: bankAdj < 0 ? 'var(--bl-ok)' : 'var(--bl-warn)' })}
                        </>
                      ) : (
                        <>
                          {line('Opening balance', statement.openingBalance || 0, { color: (statement.openingBalance || 0) < 0 ? 'var(--bl-ok)' : undefined })}
                          {cyclePay > 0 && line('Cycle payments received', cyclePay, { color: 'var(--bl-ok)', prefix: '−', note: payNote })}
                          {unpaidPrior > 0 && line('Prior unpaid (tracked on older statement)', unpaidPrior, { color: 'var(--bl-text-3)', prefix: '−', note: 'Remains due on previous cycle' })}
                          {line('Purchases', statement.purchases || 0)}
                          {(statement.cashAdvances || 0) > 0 && line('Cash advances', statement.cashAdvances)}
                          {line('Posted EPP slices', statement.installments || 0)}
                          {line('Confirmed fees', statement.fees || 0)}
                          {line('Confirmed interest', statement.interest || 0)}
                          {line('Refunds', statement.refunds || 0, { color: 'var(--bl-ok)', prefix: '−', note: 'Non-payment balance credit' })}
                          {bankAdj !== 0 && line('Bank reconciliation adjustment', bankAdj, { prefix: bankAdj > 0 ? '+' : '', color: bankAdj < 0 ? 'var(--bl-ok)' : 'var(--bl-warn)' })}
                        </>
                      )}
                    </div>
                    <div className="py-2 space-y-0.5">
                      {line('Statement Total Due', statement.totalDue || 0)}
                      {line('Minimum Due', statement.minimumDue || 0)}
                      {line('Payments applied after close', statement.paidAmount || 0, { color: 'var(--bl-accent)', prefix: '−' })}
                    </div>
                <div className="pt-2 flex items-center justify-between text-[13px] font-extrabold">
                  <span>{statement.isOpen ? 'Open cycle balance' : 'Unpaid remainder'}</span>
                  <span className="bl-num">
                    <Priv on={privacyBlur} mask="••••">
                      {billing.formatPiasters(
                        statement.isOpen ? statement.totalDue : Math.max(0, statement.totalDue - statement.paidAmount),
                        currency
                      )}
                    </Priv>
                  </span>
                </div>
                  </div>
                );
              })()}

              {onOpenAudit && (
                <button
                  type="button"
                  onClick={() => {
                    onClose?.();
                    onOpenAudit(card.id);
                  }}
                  className="w-full py-2.5 rounded-xl text-[12px] font-bold border"
                  style={{ borderColor: 'var(--bl-border-strong)', color: 'var(--bl-accent)', backgroundColor: 'var(--bl-surface)' }}
                >
                  Inspect counted entries &amp; sum proof (<Priv on={privacyBlur} mask="••">{(statement.entries || []).length}</Priv>)
                </button>
              )}

              {/* Reconcile / Lock with Bank Statement */}
              {!isReadOnly && (
                <div className="bl-card p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[12.5px] font-bold">Reconcile / Lock with Bank Statement</h4>
                    {statement.locked && !statement.isSeed && (
                      <button
                        type="button"
                        onClick={handleReopen}
                        className="bl-chip bl-chip-warn"
                      >
                        <Unlock size={10} /> Re-open
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                    <div className="min-w-0">
                      <label className="text-[10.5px] font-bold block mb-1" style={{ color: 'var(--bl-text-2)' }}>
                        Bank total due ({currency})
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        data-masked={privacyBlur ? '1' : undefined}
                        value={bankDue}
                        onChange={(e) => setBankDue(e.target.value)}
                        placeholder={privacyBlur ? '••••' : String(billing.fromPiasters(statement.totalDue))}
                        style={privacyBlur ? { WebkitTextSecurity: 'disc' } : undefined}
                        className="bl-input bl-num"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="text-[10.5px] font-bold block mb-1" style={{ color: 'var(--bl-text-2)' }}>
                        Effective pay-by
                      </label>
                      <input
                        type="date"
                        value={effPayBy}
                        onChange={(e) => setEffPayBy(e.target.value)}
                        className="bl-input"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10.5px] font-bold block mb-1" style={{ color: 'var(--bl-text-2)' }}>
                      Notes
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional bank statement note"
                      className="bl-input"
                    />
                  </div>

                  {unexplainedDiff !== null && unexplainedDiff !== 0 && (
                    <div
                      className="rounded-xl p-2.5 flex items-center justify-between gap-2 text-[11px]"
                      style={{ backgroundColor: 'var(--bl-warn-soft)', color: 'var(--bl-warn)' }}
                    >
                      <span className="inline-flex items-start gap-1.5">
                        <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                        <span>
                          Difference: <b className="bl-num"><Priv on={privacyBlur} mask="•••">{billing.formatPiasters(unexplainedDiff, currency)}</Priv></b>
                        </span>
                      </span>
                      {!statement.locked && (
                        <button
                          type="button"
                          onClick={handleClassifyFee}
                          className="px-2.5 py-1 rounded-full text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0"
                          style={{ backgroundColor: 'var(--bl-warn)', color: '#111827' }}
                        >
                          <Plus size={10} /> Classify as fee
                        </button>
                      )}
                    </div>
                  )}

                </div>
              )}
            </div>

            <div
              className="bl-fixed-sheet-foot tt-modal-footer px-4 pt-2.5 border-t flex items-center gap-2"
              style={{ borderColor: 'var(--bl-border)', backgroundColor: 'var(--bg-sheet)' }}
            >
              {!isReadOnly && !statement.locked && !statement.isSeed ? (
                <button
                  type="button"
                  onClick={handleSaveReconcile}
                  className="flex-1 py-3 rounded-2xl text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5"
                  style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
                >
                  <Lock size={14} />
                  <span>Reconcile &amp; Lock</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-3 rounded-2xl text-[13.5px] font-bold border"
                  style={{ borderColor: 'var(--bl-border-strong)', backgroundColor: 'var(--bl-surface-2)', color: 'var(--bl-text)' }}
                >
                  Close
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
