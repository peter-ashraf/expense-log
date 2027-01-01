import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X, AlertTriangle, Info, CheckCircle2, CreditCard, ArrowRight } from 'lucide-react';
import { appToast as toast } from '../../lib/motionConfig';
import { billing, store, util } from '../../lib/bridge';
import Priv from '../Priv';

export function usePaymentSimulator({
  billingCtx,
  initialCardId = null,
  initialAmount = '',
  initialDate = '',
  onSuccess,
}) {
  const { cards = [], byCardId = {}, fmtMoney, runWithLockGuard } = billingCtx || {};
  const [pickedCardId, setPickedCardId] = useState(() => (initialCardId && initialCardId !== 'all' ? initialCardId : ''));
  const [preset, setPreset] = useState('statementInFull');
  const [customAmt, setCustomAmt] = useState(initialAmount || '');
  const [effDate, setEffDate] = useState(initialDate || billing.cairoTodayStr());
  const [usingRefund, setUsingRefund] = useState(false);

  useEffect(() => {
    if (initialCardId && initialCardId !== 'all') setPickedCardId(initialCardId);
    else if (initialCardId === 'all') setPickedCardId('');
  }, [initialCardId]);

  const card = cards.find((c) => c.id === pickedCardId) || null;
  const summary = card ? byCardId[card.id] || null : null;

  const presetValues = useMemo(() => {
    if (!summary) return { minimumDue: 0, originalMinimumDue: 0, minimumMet: false, statementInFull: 0, totalOwed: 0 };
    const closedUnpaid = (summary.closedStatements || [])
      .map((s) => ({ ...s, unpaid: Math.max(0, s.totalDue - s.paidAmount) }))
      .filter((s) => s.unpaid > 0);
    const minimumDue = closedUnpaid.reduce((acc, s) => acc + Math.max(0, Math.min(s.unpaid, s.minimumDue - s.paidAmount)), 0);
    const originalMinimumDue = closedUnpaid.reduce((acc, s) => acc + Math.max(0, s.minimumDue || 0), 0);
    return {
      minimumDue,
      originalMinimumDue,
      minimumMet: closedUnpaid.length > 0 && originalMinimumDue > 0 && minimumDue === 0,
      statementInFull: closedUnpaid.reduce((acc, s) => acc + s.unpaid, 0),
      totalOwed: Math.max(0, summary.totalOwed || 0),
    };
  }, [summary]);

  useEffect(() => {
    if (preset === 'minimumDue' && presetValues.minimumMet) {
      setPreset('statementInFull');
    }
  }, [preset, presetValues.minimumMet]);

  const customPiasters = useMemo(() => billing.toPiasters(customAmt), [customAmt]);

  const sim = useMemo(() => {
    if (!card || !summary) return null;
    try {
      return billing.simulatePayment({
        card,
        billing: summary,
        preset,
        customAmount: customPiasters,
        effectiveDate: effDate,
        usingRefund,
      });
    } catch {
      return null;
    }
  }, [card, summary, preset, customPiasters, effDate, usingRefund]);

  const reset = (nextCardId = initialCardId, nextAmt = initialAmount, nextDate = initialDate) => {
    setPickedCardId(nextCardId && nextCardId !== 'all' ? nextCardId : '');
    setPreset('statementInFull');
    setCustomAmt(nextAmt || '');
    setEffDate(nextDate || billing.cairoTodayStr());
    setUsingRefund(false);
  };

  const handleConfirm = () => {
    if (!card || !sim) return;
    const payPiasters = sim.paymentAmount;
    if (!(payPiasters > 0)) {
      toast.error('Enter a payment amount greater than zero.');
      return;
    }
    const amt = billing.fromPiasters(payPiasters);
    const res = runWithLockGuard(() => {
      store.addEntry(
        {
          date: effDate,
          description: `Card payment · ${card.name || card.accountName}`,
          amount: amt,
          type: 'Income',
          category: 'Income',
          sub: 'Income',
          account: card.accountName || card.name,
        },
        {
          cardId: card.id,
          txType: 'payment',
          effectiveDate: effDate,
          transactionDate: effDate,
        }
      );
    }, 'log this card payment');
    if (res.ok) {
      util.haptic(12);
      toast.success(`Logged payment of ${fmtMoney(payPiasters)} to ${card.name || card.accountName}`);
      onSuccess?.(res);
    }
  };

  return {
    pickedCardId,
    setPickedCardId,
    card,
    summary,
    preset,
    setPreset,
    presetValues,
    customAmt,
    setCustomAmt,
    effDate,
    setEffDate,
    usingRefund,
    setUsingRefund,
    sim,
    handleConfirm,
    reset,
  };
}

export function PaymentSimulatorFields({
  simState,
  billingCtx,
  currency = 'EGP',
  privacyBlur = false,
  onChangeAmount,
  onChangeDate,
}) {
  const { cards = [], byCardId = {}, fmtMoney, fmtShortDate } = billingCtx;
  const {
    setPickedCardId,
    card,
    summary,
    preset,
    setPreset,
    presetValues,
    customAmt,
    setCustomAmt,
    effDate,
    setEffDate,
    usingRefund,
    setUsingRefund,
    sim,
  } = simState;

  if (!card) {
    return (
      <div className="space-y-3" data-testid="all-cards-pay-guard">
        <div
          className="rounded-xl p-3 text-[12px] flex items-start gap-2"
          style={{ backgroundColor: 'var(--bl-warn-soft)', color: 'var(--bl-text)' }}
        >
          <AlertTriangle size={15} className="shrink-0 mt-0.5" style={{ color: 'var(--bl-warn)' }} />
          <span>Select a single credit card first — combined or cross-card payments are not allowed.</span>
        </div>
        <div className="space-y-2">
          {cards.map((c) => {
            const s = byCardId[c.id];
            return (
              <button
                key={c.id}
                type="button"
                data-testid={`pick-pay-card-${c.id}`}
                onClick={() => setPickedCardId(c.id)}
                className="w-full bl-card p-3 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform"
              >
                <div className="min-w-0">
                  <div className="text-[13.5px] font-bold flex items-center gap-1.5">
                    <CreditCard size={14} style={{ color: 'var(--bl-accent)' }} />
                    <span className="truncate">{c.name || c.accountName}</span>
                  </div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--bl-text-2)' }}>
                    Due next: <Priv on={privacyBlur} mask="••••">{fmtMoney(s?.closedUnpaidTotal || 0)}</Priv>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="bl-num text-[13px] font-bold">
                    <Priv on={privacyBlur} mask="••••">{fmtMoney(s?.totalOwed || 0)}</Priv>
                  </div>
                  <div className="text-[10px] font-semibold inline-flex items-center gap-0.5" style={{ color: 'var(--bl-accent)' }}>
                    Select <ArrowRight size={10} />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="payment-simulator-body">
      {/* Card header / switch when multiple cards */}
      {cards.length > 1 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {cards.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setPickedCardId(c.id)}
              className={`bl-pill ${c.id === card.id ? 'is-active' : ''}`}
            >
              {c.name || c.accountName}
            </button>
          ))}
        </div>
      )}

      {/* Presets */}
      <div>
        <div className="text-[10.5px] font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--bl-text-3)' }}>
          Payment preset · {card.name || card.accountName}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {[
            { id: 'minimumDue', label: 'Minimum due', val: presetValues.minimumDue, met: presetValues.minimumMet, origVal: presetValues.originalMinimumDue },
            { id: 'statementInFull', label: 'Statement in full', sub: 'no interest', val: presetValues.statementInFull },
            { id: 'totalOwed', label: 'Card total owed', sub: card.name || card.accountName, val: presetValues.totalOwed },
            { id: 'custom', label: 'Custom', val: null },
          ].map((p) => {
            const active = preset === p.id;
            const isMet = Boolean(p.met);
            return (
              <button
                key={p.id}
                type="button"
                data-testid={`pay-preset-${p.id}`}
                data-met={isMet ? 'true' : undefined}
                disabled={isMet}
                aria-disabled={isMet || undefined}
                aria-pressed={active}
                onClick={() => {
                  if (isMet) return;
                  setPreset(p.id);
                  if (p.val !== null) onChangeAmount?.(String(billing.fromPiasters(p.val)));
                }}
                className={`p-2.5 rounded-xl border text-left transition-colors ${isMet ? 'opacity-75 cursor-not-allowed' : ''}`}
                style={{
                  backgroundColor: active ? 'var(--bl-accent-soft)' : 'var(--bl-surface-2)',
                  borderColor: active ? 'var(--bl-accent)' : 'var(--bl-border)',
                  color: 'var(--bl-text)',
                }}
              >
                <div className="text-[11.5px] font-bold leading-tight">
                  {p.label}
                  {p.sub && <span className="text-[10px] font-medium ml-1" style={{ color: 'var(--bl-ok)' }}>({p.sub})</span>}
                </div>
                {isMet ? (
                  <>
                    <div className="text-[12px] font-extrabold mt-0.5" style={{ color: 'var(--bl-ok)' }}>
                      Minimum met ✓
                    </div>
                    <div className="bl-num text-[10.5px] font-medium" style={{ color: 'var(--bl-text-3)' }}>
                      Orig. <Priv on={privacyBlur} mask="••••">{fmtMoney(p.origVal)}</Priv>
                    </div>
                  </>
                ) : (
                  p.val !== null && (
                    <div className="bl-num text-[13px] font-extrabold mt-0.5">
                      <Priv on={privacyBlur} mask="••••">{fmtMoney(p.val)}</Priv>
                    </div>
                  )
                )}
              </button>
            );
          })}
        </div>
      </div>

      {preset === 'custom' && (
        <div>
          <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--bl-text-2)' }}>
            Custom amount ({currency})
          </label>
          <input
            type="text"
            inputMode="decimal"
            data-testid="pay-custom-amount-input"
            value={customAmt}
            onChange={(e) => {
              setCustomAmt(e.target.value);
              onChangeAmount?.(e.target.value);
            }}
            placeholder="0.00"
            className="bl-input bl-num text-[16px]"
          />
        </div>
      )}

      {/* Effective date */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-end">
        <div className="min-w-0">
          <label className="text-[11px] font-bold block mb-1" style={{ color: 'var(--bl-text-2)' }}>
            Effective payment date
          </label>
          <input
            type="date"
            data-testid="pay-effective-date-input"
            value={effDate}
            onChange={(e) => {
              setEffDate(e.target.value);
              onChangeDate?.(e.target.value);
            }}
            className="bl-input"
          />
        </div>
        <button
          type="button"
          onClick={() => setUsingRefund((u) => !u)}
          aria-pressed={usingRefund}
          className="bl-pill h-[38px]"
          style={usingRefund ? { backgroundColor: 'var(--bl-warn-soft)', borderColor: 'var(--bl-warn)', color: 'var(--bl-warn)' } : undefined}
        >
          Using refund?
        </button>
      </div>

      {/* Refund caveat (always visible) */}
      <div
        className="rounded-xl px-3 py-2 text-[11px] flex items-start gap-2"
        style={{ backgroundColor: usingRefund ? 'var(--bl-warn-soft)' : 'var(--bl-surface-2)', color: usingRefund ? 'var(--bl-warn)' : 'var(--bl-text-2)' }}
      >
        <Info size={13} className="shrink-0 mt-0.5" />
        <span>
          Refunds reduce your open cycle balance only — they <b>do not count as payments</b> toward closed statement dues or minimum due.
        </span>
      </div>

      {/* Live simulation preview */}
      {sim && (
        <div
          className="rounded-2xl border p-3 space-y-2 text-[12px]"
          style={{
            backgroundColor: sim.tone === 'warning' ? 'var(--bl-warn-soft)' : 'var(--bl-surface-2)',
            borderColor: sim.tone === 'warning' ? 'var(--bl-warn)' : 'var(--bl-border)',
          }}
          data-testid="payment-sim-preview"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold" style={{ color: 'var(--bl-text-2)' }}>Debt after payment</span>
            <span
              className="bl-num font-extrabold text-[14px]"
              style={{ color: sim.isCreditBalance ? 'var(--bl-ok)' : 'var(--bl-text)' }}
            >
              <Priv on={privacyBlur} mask="••••">
                {sim.isCreditBalance
                  ? `Credit ${fmtMoney(Math.abs(sim.debtAfterPayment))}`
                  : fmtMoney(sim.debtAfterPayment)}
              </Priv>
            </span>
          </div>

          {sim.isOverpayment && (
            <div className="flex items-center justify-between gap-2 text-[11.5px]" style={{ color: 'var(--bl-ok)' }}>
              <span>Prepayment to current cycle</span>
              <span className="bl-num font-bold">
                <Priv on={privacyBlur} mask="••••">{fmtMoney(sim.prepaymentToCurrentCycle)}</Priv>
              </span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--bl-text-2)' }}>
              <span>Interest consequence</span>
              <span className="bl-chip bl-chip-neutral">{sim.interestLabel}</span>
            </span>
            <span
              className="bl-num font-bold"
              style={{ color: sim.estimatedInterestPiasters > 0 ? 'var(--bl-warn)' : 'var(--bl-ok)' }}
            >
              {sim.estimatedInterestPiasters > 0 ? (
                <Priv on={privacyBlur} mask="••••">{fmtMoney(sim.estimatedInterestPiasters)}</Priv>
              ) : (
                <span className="inline-flex items-center gap-1"><CheckCircle2 size={12} /> <Priv on={privacyBlur} mask="••••">{fmtMoney(0)}</Priv></span>
              )}
            </span>
          </div>

          {summary?.hasActiveCashAdvance && (
            <div className="text-[10.5px] leading-snug" style={{ color: 'var(--bl-warn)' }}>
              Active cash advance waives the interest-free rule — accrued daily cash-advance interest remains estimated even when paying Total owed.
            </div>
          )}

          {sim.appliedToStatements.length > 0 && (
            <div className="pt-1.5 border-t space-y-1" style={{ borderColor: 'var(--bl-border)' }}>
              <div className="flex items-center justify-between text-[10.5px]" style={{ color: 'var(--bl-text-3)' }}>
                <span>FIFO allocation preview</span>
                {sim.allocationOrderUnverified && (
                  <span
                    className="bl-chip bl-chip-warn"
                    title="Bank payment allocation order (cashAdvanceFirst) is assumed and unverified."
                  >
                    assumed order — unverified
                  </span>
                )}
              </div>
              {sim.appliedToStatements.map((a) => (
                <div key={a.statementKey} className="flex items-center justify-between text-[11px]">
                  <span style={{ color: 'var(--bl-text-2)' }}>
                    {a.statementKey} (by {fmtShortDate(a.effectivePayByDate)}){' '}
                    {!a.onTime && <span style={{ color: 'var(--bl-warn)' }}>· late</span>}
                  </span>
                  <span className="bl-num font-semibold">
                    <Priv on={privacyBlur} mask="••••">{fmtMoney(a.applied)}</Priv>
                    {a.remaining > 0 && (
                      <span style={{ color: 'var(--bl-text-3)' }}>
                        {' '}(rem <Priv on={privacyBlur} mask="•••">{fmtMoney(a.remaining)}</Priv>)
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function PaymentSimulatorFooter({ simState, billingCtx, privacyBlur = false, onCancel }) {
  const { fmtMoney } = billingCtx;
  const { card, sim, handleConfirm } = simState;
  const ready = Boolean(card && sim && sim.paymentAmount > 0);

  return (
    <div
      className="bl-fixed-sheet-foot tt-modal-footer px-4 pt-2.5 border-t flex items-center gap-2"
      style={{ borderColor: 'var(--bl-border, var(--border-subtle))', backgroundColor: 'var(--bg-sheet)' }}
    >
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-3 rounded-2xl text-[13px] font-semibold border shrink-0"
          style={{
            borderColor: 'var(--bl-border, var(--border-subtle))',
            color: 'var(--bl-text-2, var(--text-secondary))',
            backgroundColor: 'var(--bl-surface-2, var(--bg-pill))',
          }}
        >
          Cancel
        </button>
      )}
      <button
        type="button"
        data-testid="confirm-payment-btn"
        disabled={!ready}
        onClick={handleConfirm}
        className="flex-1 py-3 rounded-2xl text-[14px] font-bold disabled:opacity-45 active:scale-[0.99] transition-transform"
        style={{ backgroundColor: 'var(--bl-accent, var(--accent))', color: 'var(--bl-accent-fg, var(--accent-fg))' }}
      >
        {!card
          ? 'Select a card to continue'
          : (
            <>
              Confirm payment{' '}
              {sim && sim.paymentAmount > 0 ? (
                <>· <Priv on={privacyBlur} mask="••••">{fmtMoney(sim.paymentAmount)}</Priv></>
              ) : ''}
            </>
          )}
      </button>
    </div>
  );
}

export function PaymentSimulatorBody({
  billingCtx,
  initialCardId = null,
  currency = 'EGP',
  privacyBlur = false,
  onSuccess,
  embedded = false,
  initialAmount = '',
  onChangeAmount,
  initialDate = '',
  onChangeDate,
}) {
  const simState = usePaymentSimulator({
    billingCtx,
    initialCardId,
    initialAmount,
    initialDate,
    onSuccess,
  });

  return (
    <div className="space-y-3">
      <PaymentSimulatorFields
        simState={simState}
        billingCtx={billingCtx}
        currency={currency}
        privacyBlur={privacyBlur}
        onChangeAmount={onChangeAmount}
        onChangeDate={onChangeDate}
      />
      {!embedded && (
        <button
          type="button"
          data-testid="confirm-payment-btn"
          disabled={!simState.sim || !(simState.sim.paymentAmount > 0)}
          onClick={simState.handleConfirm}
          className="w-full py-3 rounded-2xl text-[14px] font-bold disabled:opacity-45 active:scale-[0.99] transition-transform"
          style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
        >
          Confirm payment{' '}
          {simState.sim && simState.sim.paymentAmount > 0 ? (
            <>· <Priv on={privacyBlur} mask="••••">{billingCtx.fmtMoney(simState.sim.paymentAmount)}</Priv></>
          ) : ''}
        </button>
      )}
    </div>
  );
}

export default function PaymentSimulatorSheet({
  open,
  cardId,
  billingCtx,
  currency = 'EGP',
  privacyBlur = false,
  onClose,
}) {
  const simState = usePaymentSimulator({
    billingCtx,
    initialCardId: cardId,
    onSuccess: onClose,
  });

  useEffect(() => {
    if (open) simState.reset(cardId, '', '');
  }, [open, cardId]);

  const modal = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="payment-sim-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="tt-modal-overlay fixed inset-0 z-[65] flex flex-col justify-end items-center"
        >
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Payment Simulator"
            data-testid="payment-simulator-sheet"
            initial={{ y: '105%' }}
            animate={{ y: 0 }}
            exit={{ y: '105%' }}
            transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] }}
            className="tt-modal-sheet bl-fixed-sheet relative z-10 w-full max-w-[480px] rounded-t-[28px] border-t shadow-2xl"
            style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--bl-border-strong)' }}
          >
            <div
              className="bl-fixed-sheet-head tt-modal-header px-4 pt-3 pb-2.5 border-b flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--bl-border)', backgroundColor: 'var(--bg-sheet)' }}
            >
              <div>
                <h3 className="text-[15px] font-bold" style={{ color: 'var(--bl-text)' }}>Payment simulator</h3>
                <div className="text-[11px]" style={{ color: 'var(--bl-text-3)' }}>Live interest &amp; FIFO allocation preview</div>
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
            <div className="bl-fixed-sheet-body tt-modal-body px-4 py-3 scroll-fade-y scroll-fade-compact">
              <PaymentSimulatorFields
                simState={simState}
                billingCtx={billingCtx}
                currency={currency}
                privacyBlur={privacyBlur}
              />
            </div>
            <PaymentSimulatorFooter
              simState={simState}
              billingCtx={billingCtx}
              privacyBlur={privacyBlur}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
