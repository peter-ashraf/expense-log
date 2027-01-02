import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Plus,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Calendar,
  X,
  Archive,
  Lock,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { appToast as toast } from '../../lib/motionConfig';
import { billing, store } from '../../lib/bridge';
import { PageHeader, Section, Row, FieldRow, Toggle, Segmented, Block } from '../SettingsKit';
import Priv from '../Priv';

const maskedStyle = (privacyBlur) => (privacyBlur ? { WebkitTextSecurity: 'disc' } : undefined);

const numOrZero = (raw) => {
  const n = parseFloat(String(raw ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};

function CardRulesDiffModal({ open, pending, currency = 'EGP', privacyBlur = false, isReadOnly = false, onCancel, onConfirm }) {
  const preview = pending?.preview || null;
  const isRepair = pending?.kind === 'repair';
  const [ackHistorical, setAckHistorical] = useState(false);

  useEffect(() => {
    setAckHistorical(false);
  }, [open, pending]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onCancel?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  const fmt = (p) => billing.formatPiasters(p || 0, currency);
  const needsAck = Boolean(preview?.rewritesHistoricalStatements);
  const affected = preview?.affectedStatements || [];
  const closedAffectedCount = affected.filter((s) => s.wasClosed).length;
  const paidAffectedCount = affected.filter((s) => s.wasPaid).length;

  const modal = (
    <AnimatePresence>
      {open && preview && (
        <motion.div
          key="rules-diff-modal"
          className="tt-modal-overlay fixed inset-0 z-[75] flex items-end sm:items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
        >
          <button type="button" aria-label="Close" className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onCancel} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Preview statement reassignment"
            data-testid="card-rules-diff-modal"
            className="tt-modal-sheet bl-fixed-sheet relative z-10 w-full max-w-[460px] rounded-t-[26px] sm:rounded-[26px] shadow-2xl"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
          >
            <div className="tt-modal-header bl-fixed-sheet-head pt-2.5 pb-2.5 px-4 border-b flex items-center justify-between gap-3" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              <div className="min-w-0">
                <h3 className="text-[16px] font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                  {isRepair ? 'Reassign mismatched entries' : preview.anchorChanged ? 'Confirm anchor & rule change' : 'Confirm billing rule change'}
                </h3>
                <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                  {isRepair
                    ? `Align entries with cutoff day ${pending.cutoffDay}`
                    : `Preview before saving · ${pending.cardName || 'Card'}`}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={onCancel}
                className="shrink-0 w-8 h-8 rounded-full inline-flex items-center justify-center"
                style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
              >
                <X size={15} />
              </button>
            </div>

            <div className="tt-modal-body bl-fixed-sheet-body px-4 py-3 space-y-3 scroll-fade-y scroll-fade-compact text-[12px]">
              {(preview.anchorChanged || preview.rewritesHistoricalStatements) && (
                <div
                  data-testid="anchor-history-warning"
                  className="rounded-xl p-3 border space-y-1 text-[11.5px] leading-snug"
                  style={{
                    backgroundColor: 'var(--bl-warn-soft)',
                    borderColor: 'color-mix(in srgb, var(--bl-warn) 45%, transparent)',
                    color: 'var(--bl-warn)',
                  }}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle size={14} className="shrink-0" />
                    <span>Historical statements will change</span>
                  </div>
                  <div style={{ color: 'var(--bl-text)' }}>
                    {preview.anchorChanged
                      ? 'Changing the legacy balance anchor recalculates the back-solved opening carry across historical statements.'
                      : 'This rule change alters previously closed statement totals.'}
                    {closedAffectedCount > 0 && (
                      <> <b>{closedAffectedCount} closed</b>{paidAffectedCount > 0 ? <> (<b>{paidAffectedCount} already paid</b>)</> : null} statement{closedAffectedCount === 1 ? '' : 's'} affected.</>
                    )}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                <div className="rounded-xl p-2.5 space-y-1.5" style={{ backgroundColor: 'var(--bl-surface-2)' }}>
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--bl-text-3)' }}>Before</div>
                  <div>
                    <div className="text-[10.5px]" style={{ color: 'var(--bl-text-3)' }}>Due Next</div>
                    <div className="font-bold bl-num"><Priv on={privacyBlur}>{fmt(preview.oldDueNext)}</Priv></div>
                  </div>
                  <div>
                    <div className="text-[10.5px]" style={{ color: 'var(--bl-text-3)' }}>Current Cycle</div>
                    <div className="font-bold bl-num"><Priv on={privacyBlur}>{fmt(preview.oldCurrentCycle)}</Priv></div>
                  </div>
                  <div>
                    <div className="text-[10.5px]" style={{ color: 'var(--bl-text-3)' }}>Total Owed</div>
                    <div className="font-bold bl-num"><Priv on={privacyBlur}>{fmt(preview.oldTotalOwed)}</Priv></div>
                  </div>
                  {preview.dueDayChanged && preview.oldDueDate && (
                    <div>
                      <div className="text-[10.5px]" style={{ color: 'var(--bl-text-3)' }}>Pay-by</div>
                      <div className="font-semibold">{preview.oldDueDate}</div>
                    </div>
                  )}
                </div>

                <div className="rounded-xl p-2.5 space-y-1.5" style={{ backgroundColor: 'var(--bl-accent-soft)' }}>
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--bl-accent)' }}>After</div>
                  <div>
                    <div className="text-[10.5px]" style={{ color: 'var(--bl-text-2)' }}>Due Next</div>
                    <div className="font-bold bl-num"><Priv on={privacyBlur}>{fmt(preview.newDueNext)}</Priv></div>
                  </div>
                  <div>
                    <div className="text-[10.5px]" style={{ color: 'var(--bl-text-2)' }}>Current Cycle</div>
                    <div className="font-bold bl-num"><Priv on={privacyBlur}>{fmt(preview.newCurrentCycle)}</Priv></div>
                  </div>
                  <div>
                    <div className="text-[10.5px]" style={{ color: 'var(--bl-text-2)' }}>Total Owed</div>
                    <div className="font-bold bl-num"><Priv on={privacyBlur}>{fmt(preview.newTotalOwed)}</Priv></div>
                  </div>
                  {preview.dueDayChanged && preview.newDueDate && (
                    <div>
                      <div className="text-[10.5px]" style={{ color: 'var(--bl-text-2)' }}>Pay-by</div>
                      <div className="font-semibold">{preview.newDueDate}</div>
                    </div>
                  )}
                </div>
              </div>

              <div className="bl-card p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--bl-text-2)' }}>Entries reassigned</span>
                  <b className="bl-num" data-testid="diff-moved-count">{preview.movedCount}</b>
                </div>
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--bl-text-2)' }}>Skipped (manual override)</span>
                  <b className="bl-num" data-testid="diff-skipped-manual">{preview.skippedManual}</b>
                </div>
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--bl-text-2)' }}>Skipped (locked / seeded)</span>
                  <b className="bl-num" data-testid="diff-skipped-locked">{preview.skippedLocked}</b>
                </div>
              </div>

              {preview.groupedMoves?.length > 0 && (
                <div className="bl-card p-3 space-y-2">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--bl-text-3)' }}>
                    Statement shifts
                  </div>
                  <div className="space-y-1.5">
                    {preview.groupedMoves.map((g) => (
                      <div key={`${g.fromKey}-${g.toKey}`} className="flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="inline-flex items-center gap-1 font-semibold min-w-0 truncate">
                          <span>{g.fromKey}</span>
                          <ArrowRight size={11} className="shrink-0" style={{ color: 'var(--bl-accent)' }} />
                          <span>{g.toKey}</span>
                          <span style={{ color: 'var(--bl-text-3)', fontWeight: 500 }}>({g.count})</span>
                        </span>
                        <span className="bl-num font-semibold shrink-0">
                          <Priv on={privacyBlur}>{fmt(g.amountPiasters)}</Priv>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {preview.dueDayChanged && (
                <div className="rounded-xl px-3 py-2 text-[11px]" style={{ backgroundColor: 'var(--bl-surface-2)', color: 'var(--bl-text-2)' }}>
                  Custom per-statement pay-by overrides (holidays/weekends) are preserved.
                  {preview.statementUpdates?.length > 0
                    ? ` ${preview.statementUpdates.length} default pay-by date${preview.statementUpdates.length === 1 ? '' : 's'} will update.`
                    : ''}
                </div>
              )}

              {affected.length > 0 && (
                <div className="bl-card p-3 space-y-2" data-testid="diff-affected-statements">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--bl-text-3)' }}>
                    Affected statements ({affected.length})
                  </div>
                  <div className="space-y-1.5">
                    {affected.map((s) => (
                      <div key={s.key} className="flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold">{s.key}</span>
                          <span className={`bl-chip ${s.wasPaid ? 'bl-chip-warn' : s.isOpen ? 'bl-chip-accent' : 'bl-chip-neutral'}`} style={{ padding: '0 5px', fontSize: 9.5 }}>
                            {s.wasPaid ? 'Paid' : s.isOpen ? 'Open' : 'Closed'}
                          </span>
                        </span>
                        <span className="bl-num font-semibold shrink-0 text-right">
                          <Priv on={privacyBlur} mask="••••">
                            {fmt(s.oldTotalDue)} → {fmt(s.newTotalDue)}{' '}
                            <span style={{ color: s.deltaTotalDue > 0 ? 'var(--bl-danger)' : 'var(--bl-ok)' }}>
                              ({s.deltaTotalDue > 0 ? '+' : ''}{fmt(s.deltaTotalDue)})
                            </span>
                          </Priv>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {needsAck && (
                <label className="flex items-start gap-2 text-[11.5px] cursor-pointer pt-0.5" data-testid="anchor-ack-label">
                  <input
                    type="checkbox"
                    checked={ackHistorical}
                    onChange={(e) => setAckHistorical(e.target.checked)}
                    data-testid="anchor-ack-checkbox"
                    className="mt-0.5"
                  />
                  <span>I understand this rewrites historical statement totals.</span>
                </label>
              )}

              <div className="text-[11px]" style={{ color: 'var(--bl-text-3)' }}>
                Payments keep their effective-date FIFO allocation and are never reassigned.
              </div>
            </div>

            <div className="tt-modal-footer bl-fixed-sheet-foot px-4 pt-2.5 border-t flex gap-2" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={onCancel}
                className="flex-1 h-11 rounded-xl text-[13.5px] font-semibold border"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isReadOnly || (needsAck && !ackHistorical)}
                data-testid="btn-confirm-rules-diff"
                onClick={onConfirm}
                className="tt-modal-primary-btn flex-1 h-11 rounded-xl text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
                style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
              >
                <CheckCircle2 size={15} />
                <span>{isRepair ? 'Reassign entries' : 'Confirm & save'}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}

export function UnifiedCardEditorSheet({
  open,
  mode = 'edit',
  cardId = null,
  accountName = '',
  billingCtx,
  allAccounts = [],
  currency = 'EGP',
  privacyBlur = false,
  isReadOnly = false,
  onClose,
  onOpenSeed,
  onRequestDeleteAccount,
  onSwitchToAddCash,
}) {
  const isAdd = mode === 'add';
  const cards = billingCtx?.cards || [];
  const statements = billingCtx?.statements || {};

  const existingCard = useMemo(() => {
    if (isAdd) return null;
    if (cardId) {
      const byId = cards.find((c) => c.id === cardId);
      if (byId) return byId;
    }
    if (accountName) {
      const lower = String(accountName).toLowerCase();
      return cards.find((c) => String(c.accountName || c.name || '').toLowerCase() === lower) || null;
    }
    return null;
  }, [isAdd, cardId, accountName, cards]);

  const linkedAcc = useMemo(() => {
    if (isAdd) return null;
    const targetName = existingCard?.accountName || existingCard?.name || accountName;
    if (!targetName) return null;
    const lower = String(targetName).toLowerCase();
    return allAccounts.find((a) => String(a.name).toLowerCase() === lower) || null;
  }, [isAdd, existingCard, accountName, allAccounts]);

  const isMain = !isAdd && linkedAcc && allAccounts[0]?.name === linkedAcc.name;
  const isSeeded = Boolean(existingCard?.seedStatementKey);

  const [tab, setTab] = useState('cycle');
  const [draft, setDraft] = useState(null);
  const [ovStmtKey, setOvStmtKey] = useState('');
  const [ovPayBy, setOvPayBy] = useState('');
  const [pendingDiff, setPendingDiff] = useState(null);
  const [anchorUnlocked, setAnchorUnlocked] = useState(false);

  useEffect(() => {
    if (!open) {
      setPendingDiff(null);
      setAnchorUnlocked(false);
      return;
    }
    const base = existingCard || billing.DEFAULT_CARD_CONFIG;
    const defaultName = existingCard ? existingCard.name : (linkedAcc?.name || accountName || '');
    const defaultLimit = existingCard && existingCard.creditLimit
      ? String(billing.fromPiasters(existingCard.creditLimit))
      : (linkedAcc?.creditLimit > 0 ? String(linkedAcc.creditLimit) : '');
    setTab('cycle');
    setOvStmtKey(billing.cairoTodayStr().slice(0, 7));
    setOvPayBy('');
    setPendingDiff(null);
    setAnchorUnlocked(false);
    setDraft({
      id: existingCard ? existingCard.id : '',
      name: isAdd ? '' : defaultName,
      accountName: isAdd ? '' : (existingCard?.accountName || linkedAcc?.name || defaultName),
      cutoffDay: String(existingCard ? existingCard.cutoffDay : (linkedAcc?.closingDay >= 1 && linkedAcc?.closingDay <= 31 ? linkedAcc.closingDay : (base.cutoffDay ?? 8))),
      dueDay: String(base.dueDay ?? 5),
      dueMonthOffset: String(base.dueMonthOffset ?? 1),
      creditLimit: defaultLimit,
      deductUnpostedEppFromLimit: base.deductUnpostedEppFromLimit !== false,
      minPaymentPercent: String(base.minPaymentPercent ?? 5),
      cashAdvanceMinMode: base.cashAdvanceMinMode || 'percent',
      paymentAllocationOrder: base.paymentAllocationOrder || 'cashAdvanceFirst',
      monthlyInterestRate: String(base.monthlyInterestRate ?? 3.99),
      cashAdvanceFeePercent: String(base.cashAdvanceFeePercent ?? 4),
      cashAdvanceFeeMin: String(billing.fromPiasters(base.cashAdvanceFeeMin ?? 4000)),
      eppMinAmount: String(billing.fromPiasters(base.eppMinAmount ?? 50000)),
      eppMinMonths: String(base.eppMinMonths ?? 3),
      eppMaxMonths: String(base.eppMaxMonths ?? 60),
      eppFirstInstallmentOffsetMonths: String(base.eppFirstInstallmentOffsetMonths ?? 1),
      eppEarlySettlementFeePercent: String(base.eppEarlySettlementFeePercent ?? 5),
      monthlyBudget: !isAdd && linkedAcc?.limit > 0 ? String(linkedAcc.limit) : '',
      last4: !isAdd ? (linkedAcc?.last4 || '') : '',
      anchor: !isAdd && !isSeeded && linkedAcc?.balanceAnchorDate && linkedAcc?.balanceAnchor != null
        ? String(linkedAcc.balanceAnchor)
        : '',
      anchorDate: !isAdd && !isSeeded ? (linkedAcc?.balanceAnchorDate || '') : '',
    });
  }, [open, isAdd, existingCard?.id, linkedAcc?.name, accountName]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || pendingDiff) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, pendingDiff, onClose]);

  const mismatch = useMemo(() => {
    if (!open || isAdd || !existingCard?.id) return null;
    try {
      return store.detectCardCutoffMismatches(existingCard.id);
    } catch {
      return null;
    }
  }, [open, isAdd, existingCard?.id, existingCard?.cutoffDay, billingCtx?.ledgerMeta, billingCtx?.statements, billingCtx?.cards]);

  const existingOverrides = useMemo(() => {
    if (!existingCard?.id) return [];
    return Object.values(statements || {}).filter((s) => s && s.cardId === existingCard.id && s.effectivePayByDate);
  }, [existingCard?.id, statements]);

  const cycleRuleChanged = Boolean(
    existingCard &&
    draft &&
    (
      Number(draft.cutoffDay) !== Number(existingCard.cutoffDay) ||
      Number(draft.dueDay) !== Number(existingCard.dueDay) ||
      Number(draft.dueMonthOffset) !== Number(existingCard.dueMonthOffset)
    )
  );

  const buildRulesPayload = () => {
    const nm = draft.name.trim();
    const accNm = (isAdd ? nm : (draft.accountName.trim() || nm));
    return {
      ...(existingCard ? { id: existingCard.id } : {}),
      name: nm,
      accountName: accNm,
      cutoffDay: Number(draft.cutoffDay),
      dueDay: Number(draft.dueDay),
      dueMonthOffset: Number(draft.dueMonthOffset),
      creditLimit: draft.creditLimit.trim() === '' ? null : billing.toPiasters(draft.creditLimit),
      deductUnpostedEppFromLimit: Boolean(draft.deductUnpostedEppFromLimit),
      minPaymentPercent: Number(draft.minPaymentPercent),
      cashAdvanceMinMode: draft.cashAdvanceMinMode,
      paymentAllocationOrder: draft.paymentAllocationOrder,
      monthlyInterestRate: Number(draft.monthlyInterestRate),
      cashAdvanceFeePercent: Number(draft.cashAdvanceFeePercent),
      cashAdvanceFeeMin: billing.toPiasters(draft.cashAdvanceFeeMin),
      eppMinAmount: billing.toPiasters(draft.eppMinAmount),
      eppMinMonths: Number(draft.eppMinMonths),
      eppMaxMonths: Number(draft.eppMaxMonths),
      eppFirstInstallmentOffsetMonths: Number(draft.eppFirstInstallmentOffsetMonths),
      eppEarlySettlementFeePercent: Number(draft.eppEarlySettlementFeePercent),
    };
  };

  const applyAccountPatch = (accName, patch) => {
    if (!accName || !Object.keys(patch).length) return;
    store.updateAccount(accName, patch);
  };

  const handleSave = () => {
    if (!draft || isReadOnly) return;
    const nm = draft.name.trim();
    if (!nm) return toast.error('Card name is required.');
    const last4 = String(draft.last4 || '').trim();
    if (last4 && !/^\d{4}$/.test(last4)) return toast.error('Card last 4 digits must be exactly 4 digits.');

    const cutoffN = Number(draft.cutoffDay);
    if (!Number.isInteger(cutoffN) || cutoffN < 1 || cutoffN > 31) return toast.error('Cutoff day must be an integer 1–31.');
    const dueN = Number(draft.dueDay);
    if (!Number.isInteger(dueN) || dueN < 1 || dueN > 31) return toast.error('Due day must be an integer 1–31.');

    const ancRaw = String(draft.anchor ?? '').trim().replace(/,/g, '');
    const ancDate = String(draft.anchorDate || '').trim();
    if (!isSeeded && ancRaw && (!isFinite(Number(ancRaw)) || !/^\d{4}-\d{2}-\d{2}$/.test(ancDate))) {
      return toast.error(isFinite(Number(ancRaw)) ? 'Bank outstanding needs an "as of" date' : 'Bank outstanding must be a number');
    }
    const anchor = ancRaw ? Math.round(Number(ancRaw) * 100) / 100 : null;

    try {
      const rulesPayload = buildRulesPayload();
      const budget = numOrZero(draft.monthlyBudget);
      const creditMajor = rulesPayload.creditLimit ? billing.fromPiasters(rulesPayload.creditLimit) : 0;

      if (isAdd) {
        const existsAcc = allAccounts.find((a) => a.name.toLowerCase() === nm.toLowerCase());
        let finalAccName = existsAcc ? existsAcc.name : '';
        if (!existsAcc) {
          const err = store.nameError(nm, allAccounts.map((a) => a.name));
          if (err) return toast.error(err);
          finalAccName = store.addAccount(nm, 'card', budget);
        }
        const accPatch = {
          closingDay: rulesPayload.cutoffDay,
          creditLimit: creditMajor,
          ...(last4 ? { last4 } : {}),
          ...(anchor !== null ? { balanceAnchor: anchor, balanceAnchorDate: ancDate } : {}),
        };
        applyAccountPatch(finalAccName, accPatch);
        store.saveBillingCard({ ...rulesPayload, name: finalAccName, accountName: finalAccName });
        toast.success('Card added');
        onClose?.();
        return;
      }

      const targetAccName = linkedAcc?.name || existingCard?.accountName || nm;
      const accountPatch = {};
      if (linkedAcc) {
        if (budget !== (linkedAcc.limit > 0 ? linkedAcc.limit : 0)) accountPatch.limit = budget;
        if (last4 !== (linkedAcc.last4 || '')) accountPatch.last4 = last4;
        if (rulesPayload.cutoffDay !== (linkedAcc.closingDay || 0)) accountPatch.closingDay = rulesPayload.cutoffDay;
        if (creditMajor !== (linkedAcc.creditLimit || 0)) accountPatch.creditLimit = creditMajor;
        // M6 safeguard: never write balanceAnchor/balanceAnchorDate on v2 seeded cards.
        if (!isSeeded) {
          const oldAnc = linkedAcc.balanceAnchorDate ? linkedAcc.balanceAnchor : null;
          if (anchor !== oldAnc || (anchor !== null && ancDate !== linkedAcc.balanceAnchorDate)) {
            Object.assign(
              accountPatch,
              anchor === null ? { balanceAnchor: '', balanceAnchorDate: '' } : { balanceAnchor: anchor, balanceAnchorDate: ancDate }
            );
          }
        }
      }

      if (!existingCard) {
        // Account exists without a billingCards row yet — create it and apply account patch.
        store.saveBillingCard({ ...rulesPayload, name: targetAccName, accountName: targetAccName });
        applyAccountPatch(targetAccName, accountPatch);
        toast.success(`${targetAccName} saved`);
        onClose?.();
        return;
      }

      const hasAnchorPatch =
        Object.prototype.hasOwnProperty.call(accountPatch, 'balanceAnchor') ||
        Object.prototype.hasOwnProperty.call(accountPatch, 'balanceAnchorDate');
      const previewOpts = hasAnchorPatch
        ? {
            nextLegacyAnchor:
              anchor === null
                ? null
                : { amountPiasters: billing.toPiasters(anchor), date: ancDate },
          }
        : {};
      const preview = store.previewCardRulesChange(existingCard.id, rulesPayload, null, previewOpts);
      if (preview.hasImpact) {
        setPendingDiff({
          kind: 'save',
          cardName: existingCard.name || targetAccName,
          cutoffDay: rulesPayload.cutoffDay,
          rulesPayload,
          accountPatch,
          targetAccName,
          preview,
        });
        return;
      }

      store.applyCardRulesChange(existingCard.id, rulesPayload, { reassignStatements: false });
      applyAccountPatch(targetAccName, accountPatch);
      toast.success(`${existingCard.name || targetAccName} saved`);
      onClose?.();
    } catch (e) {
      toast.error(e.message || 'Could not save card rules');
    }
  };

  const handleConfirmDiff = () => {
    if (!pendingDiff || isReadOnly) return;
    try {
      if (pendingDiff.kind === 'repair') {
        const res = store.applyCardRulesChange(existingCard.id, null, { reassignStatements: true });
        toast.success(`Reassigned ${res.reassignedCount} ${res.reassignedCount === 1 ? 'entry' : 'entries'} to cutoff day ${existingCard.cutoffDay}`);
        setPendingDiff(null);
        return;
      }
      const res = store.applyCardRulesChange(existingCard.id, pendingDiff.rulesPayload, { reassignStatements: true });
      applyAccountPatch(pendingDiff.targetAccName, pendingDiff.accountPatch);
      toast.success(
        res.reassignedCount > 0
          ? `Saved rules · reassigned ${res.reassignedCount} ${res.reassignedCount === 1 ? 'entry' : 'entries'}`
          : 'Card billing rules saved'
      );
      setPendingDiff(null);
      onClose?.();
    } catch (e) {
      toast.error(e.message || 'Could not apply rule changes');
    }
  };

  const handleSaveEffectiveDate = () => {
    if (!existingCard?.id || !billing.isValidStatementKey(ovStmtKey) || !billing.isValidIsoDate(ovPayBy)) {
      toast.error('Enter a valid statement key (YYYY-MM) and effective pay-by date.');
      return;
    }
    try {
      store.saveStatementMeta(existingCard.id, ovStmtKey, { effectivePayByDate: ovPayBy });
      toast.success(`Saved pay-by date for ${ovStmtKey}`);
      setOvPayBy('');
    } catch (e) {
      toast.error(e.message || 'Could not save pay-by date');
    }
  };

  const tabs = [
    { id: 'cycle', label: 'Cycle' },
    { id: 'interest', label: 'Interest & EPP' },
    { id: 'bank', label: 'Bank & SMS' },
  ];

  const sheetTitle = isAdd ? 'New credit card' : `Edit ${existingCard?.name || linkedAcc?.name || accountName || 'card'}`;

  const modal = (
    <AnimatePresence>
      {open && draft && (
        <motion.div
          key="unified-card-editor"
          className="tt-modal-overlay fixed inset-0 z-[60] flex items-end sm:items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <button type="button" aria-label="Close" className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={sheetTitle}
            data-testid="unified-card-editor"
            className="tt-modal-sheet set-sheet bl-fixed-sheet relative z-10 w-full max-w-[460px] rounded-t-[26px] sm:rounded-[26px] shadow-2xl"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
          >
            {/* Fixed Header */}
            <div className="tt-modal-header bl-fixed-sheet-head pt-2 pb-2.5 px-4 border-b" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              <div className="tt-modal-grabber mx-auto w-9 h-[5px] rounded-full mb-2" style={{ backgroundColor: 'var(--border-strong)' }} />
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-[16px] font-bold truncate whitespace-nowrap min-w-0" style={{ color: 'var(--text-primary)' }}>
                  {sheetTitle}
                </h3>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={onClose}
                  className="shrink-0 w-8 h-8 rounded-full inline-flex items-center justify-center"
                  style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Fixed 3-Tab Segmented Bar */}
            <div className="bl-fixed-sheet-tabs px-4 py-2.5 border-b" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              <div role="tablist" aria-label="Card editor sections">
                <Segmented value={tab} onChange={setTab} options={tabs} size="sm" />
              </div>
            </div>

            {/* Scrollable Middle Region ONLY */}
            <div className="tt-modal-body bl-fixed-sheet-body px-4 py-3 space-y-4 scroll-fade-y scroll-fade-compact">
              {tab === 'cycle' && (
                <>
                  {!isAdd && mismatch && mismatch.movedCount > 0 && (
                    <div
                      data-testid="cutoff-mismatch-banner"
                      className="rounded-2xl p-3 space-y-2 border"
                      style={{
                        backgroundColor: 'var(--bl-warn-soft)',
                        borderColor: 'color-mix(in srgb, var(--bl-warn) 35%, transparent)',
                        color: 'var(--bl-warn)',
                      }}
                    >
                      <div className="flex items-start gap-2 text-[12px] leading-snug font-semibold">
                        <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                        <span>
                          {mismatch.movedCount} {mismatch.movedCount === 1 ? "entry doesn't" : "entries don't"} match cutoff day {existingCard?.cutoffDay}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isReadOnly}
                        data-testid="btn-preview-reassign"
                        onClick={() =>
                          setPendingDiff({
                            kind: 'repair',
                            cardName: existingCard?.name,
                            cutoffDay: existingCard?.cutoffDay,
                            preview: mismatch,
                          })
                        }
                        className="w-full h-9 rounded-xl text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5"
                        style={{ backgroundColor: 'var(--bl-warn)', color: '#fff' }}
                      >
                        <RefreshCw size={13} />
                        <span>Preview &amp; reassign</span>
                      </button>
                    </div>
                  )}

                  <Section title="Statement cycle">
                    <FieldRow label="Cutoff day" sub="1–31" htmlFor="uce-cutoff">
                      <input
                        id="uce-cutoff"
                        data-testid="input-cutoff-day"
                        className="set-input"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="31"
                        value={draft.cutoffDay}
                        onChange={(e) => setDraft({ ...draft, cutoffDay: e.target.value })}
                        style={{ width: 72 }}
                      />
                    </FieldRow>
                    <FieldRow label="Due day" sub="1–31" htmlFor="uce-due">
                      <input
                        id="uce-due"
                        data-testid="input-due-day"
                        className="set-input"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="31"
                        value={draft.dueDay}
                        onChange={(e) => setDraft({ ...draft, dueDay: e.target.value })}
                        style={{ width: 72 }}
                      />
                    </FieldRow>
                    <FieldRow label="Due month offset" sub="Months after close" htmlFor="uce-offset">
                      <input
                        id="uce-offset"
                        data-testid="input-due-offset"
                        className="set-input"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        max="3"
                        value={draft.dueMonthOffset}
                        onChange={(e) => setDraft({ ...draft, dueMonthOffset: e.target.value })}
                        style={{ width: 72 }}
                      />
                    </FieldRow>
                  </Section>

                  <Section title="Credit limit & minimum">
                    <FieldRow label="Credit limit" sub="Optional" htmlFor="uce-credit">
                      <input
                        id="uce-credit"
                        className="set-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={draft.creditLimit}
                        onChange={(e) => setDraft({ ...draft, creditLimit: e.target.value })}
                        placeholder={privacyBlur ? '••••' : 'None'}
                        style={{ width: 112, ...maskedStyle(privacyBlur) }}
                      />
                      <span className="set-unit">{currency}</span>
                    </FieldRow>
                    <Row
                      label="Deduct unposted EPP"
                      sub="Subtract remaining EPP from limit"
                      right={
                        <Toggle
                          label="Deduct unposted EPP from limit"
                          checked={draft.deductUnpostedEppFromLimit}
                          onChange={() => setDraft({ ...draft, deductUnpostedEppFromLimit: !draft.deductUnpostedEppFromLimit })}
                        />
                      }
                    />
                    <FieldRow label="Minimum payment %" htmlFor="uce-minpct">
                      <input
                        id="uce-minpct"
                        className="set-input"
                        type="text"
                        inputMode="decimal"
                        value={draft.minPaymentPercent}
                        onChange={(e) => setDraft({ ...draft, minPaymentPercent: e.target.value })}
                        style={{ width: 72 }}
                      />
                      <span className="set-unit">%</span>
                    </FieldRow>
                    <Block label="Cash-advance min due mode">
                      <Segmented
                        size="sm"
                        value={draft.cashAdvanceMinMode}
                        onChange={(v) => setDraft({ ...draft, cashAdvanceMinMode: v })}
                        options={[
                          { id: 'percent', label: 'Percent (CIB)' },
                          { id: 'full', label: 'Full balance' },
                        ]}
                      />
                    </Block>
                  </Section>

                  {existingCard?.id && (
                    <Section footer={existingOverrides.length ? `Saved pay-by overrides: ${existingOverrides.map((o) => `${o.key} → ${o.effectivePayByDate}`).join(', ')}` : 'Override weekend/holiday pay-by dates per statement.'}>
                      <details>
                        <summary className="px-4 py-2.5 text-[12.5px] font-medium cursor-pointer flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                          <Calendar size={14} style={{ color: '#0EA5E9' }} />
                          <span>Statement pay-by override (optional)</span>
                        </summary>
                        <div className="px-4 pb-3 pt-1 space-y-2.5">
                          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                            <div className="min-w-0">
                              <label htmlFor="uce-ov-key" className="text-[11px] font-semibold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                                Statement
                              </label>
                              <input
                                id="uce-ov-key"
                                className="bl-input"
                                value={ovStmtKey}
                                onChange={(e) => setOvStmtKey(e.target.value)}
                                placeholder="2027-01"
                              />
                            </div>
                            <div className="min-w-0">
                              <label htmlFor="uce-ov-date" className="text-[11px] font-semibold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                                Effective pay-by
                              </label>
                              <input
                                id="uce-ov-date"
                                className="bl-input"
                                type="date"
                                value={ovPayBy}
                                onChange={(e) => setOvPayBy(e.target.value)}
                              />
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleSaveEffectiveDate}
                            className="w-full h-9 rounded-xl text-[12.5px] font-semibold border"
                            style={{ borderColor: 'var(--border-strong)', color: 'var(--accent)' }}
                          >
                            Save pay-by override
                          </button>
                        </div>
                      </details>
                    </Section>
                  )}
                </>
              )}

              {tab === 'interest' && (
                <>
                  <Section
                    title="Interest & allocation"
                    footer={
                      draft.paymentAllocationOrder === 'cashAdvanceFirst'
                        ? 'cashAdvanceFirst is flagged as assumed order — unverified in the Payment Simulator.'
                        : 'Applied in Payment Simulator projections.'
                    }
                  >
                    <FieldRow label="Monthly interest %" htmlFor="uce-rate">
                      <input
                        id="uce-rate"
                        className="set-input"
                        type="text"
                        inputMode="decimal"
                        value={draft.monthlyInterestRate}
                        onChange={(e) => setDraft({ ...draft, monthlyInterestRate: e.target.value })}
                        style={{ width: 76 }}
                      />
                      <span className="set-unit">%</span>
                    </FieldRow>
                    <Block label="Payment allocation order">
                      <Segmented
                        size="sm"
                        value={draft.paymentAllocationOrder}
                        onChange={(v) => setDraft({ ...draft, paymentAllocationOrder: v })}
                        options={[
                          { id: 'cashAdvanceFirst', label: 'Cash adv.' },
                          { id: 'lowestRateFirst', label: 'Low rate' },
                          { id: 'proportional', label: 'Proport.' },
                        ]}
                      />
                    </Block>
                    <FieldRow label="Cash advance fee %" htmlFor="uce-cafee">
                      <input
                        id="uce-cafee"
                        className="set-input"
                        type="text"
                        inputMode="decimal"
                        value={draft.cashAdvanceFeePercent}
                        onChange={(e) => setDraft({ ...draft, cashAdvanceFeePercent: e.target.value })}
                        style={{ width: 72 }}
                      />
                      <span className="set-unit">%</span>
                    </FieldRow>
                    <FieldRow label="Cash advance min fee" htmlFor="uce-camin">
                      <input
                        id="uce-camin"
                        className="set-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={draft.cashAdvanceFeeMin}
                        onChange={(e) => setDraft({ ...draft, cashAdvanceFeeMin: e.target.value })}
                        style={{ width: 92, ...maskedStyle(privacyBlur) }}
                      />
                      <span className="set-unit">{currency}</span>
                    </FieldRow>
                  </Section>

                  <Section title="EPP defaults">
                    <FieldRow label="Minimum EPP amount" htmlFor="uce-eppmin">
                      <input
                        id="uce-eppmin"
                        className="set-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={draft.eppMinAmount}
                        onChange={(e) => setDraft({ ...draft, eppMinAmount: e.target.value })}
                        style={{ width: 96, ...maskedStyle(privacyBlur) }}
                      />
                      <span className="set-unit">{currency}</span>
                    </FieldRow>
                    <FieldRow label="Tenor range (months)">
                      <input
                        className="set-input"
                        type="number"
                        inputMode="numeric"
                        aria-label="Minimum EPP months"
                        value={draft.eppMinMonths}
                        onChange={(e) => setDraft({ ...draft, eppMinMonths: e.target.value })}
                        style={{ width: 58 }}
                      />
                      <span className="set-unit" style={{ minWidth: 12, textAlign: 'center' }}>–</span>
                      <input
                        className="set-input"
                        type="number"
                        inputMode="numeric"
                        aria-label="Maximum EPP months"
                        value={draft.eppMaxMonths}
                        onChange={(e) => setDraft({ ...draft, eppMaxMonths: e.target.value })}
                        style={{ width: 58 }}
                      />
                    </FieldRow>
                    <FieldRow label="First slice offset" sub="+1 = next statement" htmlFor="uce-eppoff">
                      <input
                        id="uce-eppoff"
                        className="set-input"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        max="3"
                        value={draft.eppFirstInstallmentOffsetMonths}
                        onChange={(e) => setDraft({ ...draft, eppFirstInstallmentOffsetMonths: e.target.value })}
                        style={{ width: 64 }}
                      />
                    </FieldRow>
                    <FieldRow label="Early settlement fee %" htmlFor="uce-eppsettle">
                      <input
                        id="uce-eppsettle"
                        className="set-input"
                        type="text"
                        inputMode="decimal"
                        value={draft.eppEarlySettlementFeePercent}
                        onChange={(e) => setDraft({ ...draft, eppEarlySettlementFeePercent: e.target.value })}
                        style={{ width: 72 }}
                      />
                      <span className="set-unit">%</span>
                    </FieldRow>
                  </Section>
                </>
              )}

              {tab === 'bank' && (
                <>
                  {isAdd && onSwitchToAddCash && (
                    <button
                      type="button"
                      onClick={onSwitchToAddCash}
                      className="text-[12px] font-semibold underline-offset-2 hover:underline px-1"
                      style={{ color: 'var(--accent)' }}
                    >
                      Add a cash wallet instead
                    </button>
                  )}

                  <Section title="Identity & budget">
                    {isAdd ? (
                      <FieldRow label="Card name" htmlFor="uce-name">
                        <input
                          id="uce-name"
                          className="set-input"
                          maxLength={30}
                          autoComplete="off"
                          value={draft.name}
                          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                          placeholder="e.g. CIB Platinum"
                          style={{ width: 168 }}
                        />
                      </FieldRow>
                    ) : (
                      <Row label="Card name" value={existingCard?.name || linkedAcc?.name || accountName} />
                    )}
                    <FieldRow label="Monthly budget" sub="Your own spending target" htmlFor="uce-budget">
                      <input
                        id="uce-budget"
                        className="set-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={draft.monthlyBudget}
                        onChange={(e) => setDraft({ ...draft, monthlyBudget: e.target.value })}
                        placeholder={privacyBlur ? '••••' : 'None'}
                        style={{ width: 112, ...maskedStyle(privacyBlur) }}
                      />
                      <span className="set-unit">{currency}</span>
                    </FieldRow>
                  </Section>

                  <Section title="Bank SMS" footer="The 4 digits your bank's texts mention (ending with 1234). Bank SMS for this card are logged to it.">
                    <FieldRow
                      label="Card last 4 digits"
                      sub={draft.last4 && !/^\d{4}$/.test(draft.last4) ? 'Enter exactly 4 digits' : 'Optional'}
                      htmlFor="uce-last4"
                    >
                      <input
                        id="uce-last4"
                        className="set-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        autoComplete="off"
                        placeholder="1234"
                        value={draft.last4}
                        onChange={(e) => setDraft({ ...draft, last4: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                        style={{ width: 84 }}
                      />
                    </FieldRow>
                  </Section>

                  {isSeeded ? (
                    <div
                      data-testid="bank-outstanding-seeded-guard"
                      className="bl-card p-3.5 space-y-2 text-[12px]"
                      style={{ backgroundColor: 'var(--bl-surface-2)' }}
                    >
                      <div className="flex items-start gap-2">
                        <Lock size={14} className="shrink-0 mt-0.5" style={{ color: 'var(--bl-accent)' }} />
                        <div className="space-y-1 min-w-0">
                          <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                            Managed by Stage B seed ({existingCard.seedStatementKey})
                          </div>
                          <div className="text-[11.5px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                            Legacy bank outstanding anchor is disabled on seeded cards so balances never conflict. Adjust opening balances in Seed Statement or reconcile closed cycles in Insights.
                          </div>
                        </div>
                      </div>
                      {onOpenSeed && (
                        <button
                          type="button"
                          onClick={() => {
                            const cid = existingCard.id;
                            onClose?.();
                            onOpenSeed(cid);
                          }}
                          className="w-full h-9 rounded-xl text-[12.5px] font-semibold border"
                          style={{ borderColor: 'var(--bl-accent)', color: 'var(--bl-accent)' }}
                        >
                          Open Seed Statement
                        </button>
                      )}
                    </div>
                  ) : (
                    <Section title="Pre-seed bank outstanding (optional)" footer="For reference before Stage B seed setup. Applying a seed statement clears this legacy anchor automatically.">
                      <details open={Boolean(draft.anchor)}>
                        <summary className="px-4 py-2.5 text-[12px] cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                          Match bank&apos;s outstanding (pre-seed)
                        </summary>
                        <div className="px-4 pb-3 pt-1 space-y-2.5">
                          {Boolean(linkedAcc?.balanceAnchorDate) && !anchorUnlocked && (
                            <div
                              data-testid="anchor-lock-warning"
                              className="rounded-xl p-2.5 border space-y-2 text-[11.5px] leading-snug"
                              style={{
                                backgroundColor: 'var(--bl-warn-soft)',
                                borderColor: 'color-mix(in srgb, var(--bl-warn) 38%, transparent)',
                                color: 'var(--bl-text)',
                              }}
                            >
                              <div className="flex items-start gap-1.5">
                                <Lock size={13} className="shrink-0 mt-0.5" style={{ color: 'var(--bl-warn)' }} />
                                <span>
                                  Changing a pre-seed anchor back-solves historical statements and can change past paid totals. Prefer Seed Statement (Stage B) instead.
                                </span>
                              </div>
                              <button
                                type="button"
                                data-testid="btn-unlock-anchor"
                                onClick={() => setAnchorUnlocked(true)}
                                className="w-full h-8 rounded-lg text-[12px] font-bold border"
                                style={{ borderColor: 'var(--bl-warn)', color: 'var(--bl-warn)' }}
                              >
                                Unlock anchor
                              </button>
                            </div>
                          )}
                          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                            <div className="min-w-0">
                              <label htmlFor="uce-anchor" className="text-[11px] font-semibold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                                Bank outstanding
                              </label>
                              <input
                                id="uce-anchor"
                                data-testid="input-legacy-anchor"
                                type="text"
                                inputMode="decimal"
                                autoComplete="off"
                                readOnly={Boolean(linkedAcc?.balanceAnchorDate) && !anchorUnlocked}
                                disabled={Boolean(linkedAcc?.balanceAnchorDate) && !anchorUnlocked}
                                placeholder={privacyBlur ? '••••' : 'e.g. -980.01'}
                                value={draft.anchor}
                                onChange={(e) => setDraft({ ...draft, anchor: e.target.value, anchorDate: draft.anchorDate || billing.cairoTodayStr() })}
                                style={maskedStyle(privacyBlur)}
                                className="bl-input bl-num disabled:opacity-60"
                              />
                            </div>
                            <div className="min-w-0">
                              <label htmlFor="uce-anchor-date" className="text-[11px] font-semibold block mb-1" style={{ color: 'var(--text-secondary)' }}>
                                As of
                              </label>
                              <input
                                id="uce-anchor-date"
                                data-testid="input-legacy-anchor-date"
                                type="date"
                                readOnly={Boolean(linkedAcc?.balanceAnchorDate) && !anchorUnlocked}
                                disabled={Boolean(linkedAcc?.balanceAnchorDate) && !anchorUnlocked}
                                value={draft.anchorDate}
                                onChange={(e) => setDraft({ ...draft, anchorDate: e.target.value })}
                                className="bl-input disabled:opacity-60"
                              />
                            </div>
                          </div>
                        </div>
                      </details>
                    </Section>
                  )}

                  {!isAdd && linkedAcc && (
                    isMain ? (
                      <p className="px-4 text-[12px] leading-snug inline-flex items-start gap-1.5" style={{ color: 'var(--text-muted)' }}>
                        <Lock size={12} className="mt-0.5 shrink-0" />
                        This is the main account, so it can&apos;t be archived or deleted.
                      </p>
                    ) : (
                      <Section footer="Delete lets you move this card's entries to another account first (guarded by statement locks).">
                        <Row
                          icon={Archive}
                          color="#64748B"
                          label={linkedAcc.archived ? 'Restore card' : 'Archive card'}
                          sub={linkedAcc.archived ? 'Show it on Home again' : 'Hide it; entries stay'}
                          onClick={() => {
                            store.updateAccount(linkedAcc.name, { archived: !linkedAcc.archived });
                            toast.success(linkedAcc.archived ? `${linkedAcc.name} restored` : `${linkedAcc.name} archived`);
                            onClose?.();
                          }}
                          chevron={false}
                        />
                        <Row
                          icon={Trash2}
                          color="#F43F5E"
                          label="Delete card…"
                          danger
                          onClick={() => {
                            const nm = linkedAcc.name;
                            onClose?.();
                            onRequestDeleteAccount?.(nm);
                          }}
                          chevron={false}
                        />
                      </Section>
                    )
                  )}
                </>
              )}
            </div>

            {/* Fixed Footer */}
            <div className="tt-modal-footer bl-fixed-sheet-foot px-4 pt-2.5 border-t flex gap-2" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 h-11 rounded-xl text-[13.5px] font-semibold border"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isReadOnly}
                data-testid="btn-card-editor-save"
                onClick={handleSave}
                className="tt-modal-primary-btn flex-1 h-11 rounded-xl text-[13.5px] font-bold disabled:opacity-45"
                style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
              >
                {isAdd ? 'Add card' : cycleRuleChanged ? 'Preview & save' : 'Save changes'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      {typeof document !== 'undefined' ? createPortal(modal, document.body) : modal}
      <CardRulesDiffModal
        open={Boolean(pendingDiff)}
        pending={pendingDiff}
        currency={currency}
        privacyBlur={privacyBlur}
        isReadOnly={isReadOnly}
        onCancel={() => setPendingDiff(null)}
        onConfirm={handleConfirmDiff}
      />
    </>
  );
}

export function BillingCardsPage({ billingCtx, isReadOnly = false, onEditCard, onAddCard }) {
  const { cards } = billingCtx;

  const mismatchCounts = useMemo(() => {
    const map = {};
    for (const c of cards || []) {
      try {
        map[c.id] = store.detectCardCutoffMismatches(c.id).movedCount || 0;
      } catch {
        map[c.id] = 0;
      }
    }
    return map;
  }, [cards, billingCtx?.ledgerMeta, billingCtx?.statements]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Cards & billing cycles"
        subtitle="One unified editor for cutoffs, limits, SMS & EPP defaults."
      />
      <Section title={`Configured cards (${cards.length})`}>
        {cards.map((c) => {
          const mm = mismatchCounts[c.id] || 0;
          return (
            <Row
              key={c.id}
              icon={CreditCard}
              color="#6366F1"
              label={c.name || c.accountName}
              sub={`Closes ${c.cutoffDay} · Due ${c.dueDay} (+${c.dueMonthOffset}m) · Min ${c.minPaymentPercent}%`}
              badge={mm > 0 ? `${mm} mismatch` : null}
              testId={`billing-card-row-${c.id}`}
              onClick={() => onEditCard?.(c)}
            />
          );
        })}
        {!isReadOnly && (
          <Row
            icon={Plus}
            color="#10B981"
            label="Add billing card"
            testId="btn-add-billing-card"
            onClick={() => onAddCard?.()}
            chevron={false}
          />
        )}
      </Section>
    </div>
  );
}

export function BillingFeesPage({ billingCtx, currency = 'EGP', privacyBlur = false, isReadOnly = false }) {
  const { cards, feeTemplates, subDuplicates, fmtMoney } = billingCtx;
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [feeType, setFeeType] = useState('statementFee');
  const [dayOfMonth, setDayOfMonth] = useState('8');
  const [cardId, setCardId] = useState(cards[0]?.id || '');

  const handleAdd = () => {
    if (!name.trim() || billing.toPiasters(amount) <= 0) {
      toast.error('Enter a fee name and positive amount.');
      return;
    }
    try {
      store.saveRecurringFeeTemplate({
        cardId,
        name: name.trim(),
        feeType,
        amountPiasters: billing.toPiasters(amount),
        dayOfMonth: Number(dayOfMonth) || 8,
        enabled: true,
      });
      setName('');
      setAmount('');
      toast.success('Recurring fee template saved');
    } catch (e) {
      toast.error(e.message || 'Could not save template');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Recurring fee templates"
        subtitle="Display-only predictions in Fees & Interest until confirmed."
      />

      {subDuplicates.length > 0 && (
        <div className="bl-card p-3 flex items-start gap-2 text-[11.5px]" style={{ backgroundColor: 'var(--bl-warn-soft)', color: 'var(--bl-warn)' }}>
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>
            Possible duplicate with Subscriptions:{' '}
            {subDuplicates.map((d) => `${d.templateName} ↔ ${d.subscriptionName}`).join(', ')}.
          </span>
        </div>
      )}

      <Section title={`Templates (${feeTemplates.length})`} footer="Templates never overlap with Subscriptions unless matched above.">
        {feeTemplates.length === 0 && (
          <Row label="No templates yet" sub="Add SMS alerts, stamp duty, or annual fees below" />
        )}
        {feeTemplates.map((tpl) => (
          <Row
            key={tpl.id}
            label={tpl.name}
            sub={
              <>
                <Priv on={privacyBlur}>{fmtMoney(tpl.amountPiasters || 0)}</Priv>
                {` · day ${tpl.dayOfMonth} · ${tpl.feeType}`}
              </>
            }
            right={
              !isReadOnly && (
                <button
                  type="button"
                  aria-label={`Delete ${tpl.name}`}
                  onClick={() => store.deleteRecurringFeeTemplate(tpl.id)}
                  className="p-2 rounded-lg"
                  style={{ color: 'var(--bl-danger)' }}
                >
                  <Trash2 size={14} />
                </button>
              )
            }
            chevron={false}
          />
        ))}
      </Section>

      {!isReadOnly && (
        <Section title="Add template">
          <FieldRow label="Name">
            <input className="set-input" style={{ width: 150 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="SMS Alert Fee" />
          </FieldRow>
          <FieldRow label="Amount">
            <input className="set-input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="15" />
            <span className="set-unit">{currency}</span>
          </FieldRow>
          <FieldRow label="Day of month">
            <input className="set-input" type="number" min="1" max="31" value={dayOfMonth} onChange={(e) => setDayOfMonth(e.target.value)} style={{ width: 68 }} />
          </FieldRow>
          <FieldRow label="Type">
            <select className="set-input" value={feeType} onChange={(e) => setFeeType(e.target.value)} style={{ width: 150 }}>
              {billing.FEE_TYPES.map((ft) => (
                <option key={ft.id} value={ft.id}>{ft.label}</option>
              ))}
            </select>
          </FieldRow>
          {cards.length > 0 && (
            <FieldRow label="Card">
              <select className="set-input" value={cardId} onChange={(e) => setCardId(e.target.value)} style={{ width: 140 }}>
                <option value="">All cards</option>
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>{c.name || c.accountName}</option>
                ))}
              </select>
            </FieldRow>
          )}
          <Row icon={Plus} color="#10B981" label="Add template" onClick={handleAdd} chevron={false} />
        </Section>
      )}
    </div>
  );
}

export function SeedStatementSheet({
  open,
  initialCardId = '',
  billingCtx,
  currency = 'EGP',
  privacyBlur = false,
  isReadOnly = false,
  onClose,
}) {
  const { cards, statements, byCardId, fmtMoney } = billingCtx;
  const today = billingCtx.today || billing.cairoTodayStr();

  const [cardId, setCardId] = useState('');
  const [seedKey, setSeedKey] = useState('');
  const [seedDate, setSeedDate] = useState('');
  const [seedDueDate, setSeedDueDate] = useState('');
  const [seedEffPayBy, setSeedEffPayBy] = useState('');
  const [seedMinDue, setSeedMinDue] = useState('');
  const [openingBal, setOpeningBal] = useState('');
  const [needsReconciliation, setNeedsReconciliation] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [diffResult, setDiffResult] = useState(null);
  const [confirmed, setConfirmed] = useState(false);

  const selectedCard = useMemo(() => cards.find((c) => c.id === cardId) || null, [cards, cardId]);

  const computePrefillFor = (card, key) => {
    if (!card || !billing.isValidStatementKey(key)) return null;
    const period = billing.statementPeriod(key, card);
    const sum = byCardId?.[card.id] || null;
    const stmt = sum?.statements?.find((s) => s.key === key) || null;
    const savedMeta = statements?.[`${card.id}:${key}`] || statements?.[key] || null;
    const existingSeedMatch = card.seedStatementKey === key;
    const nominalDue = (existingSeedMatch && billing.isValidIsoDate(card.seedDueDate))
      ? card.seedDueDate
      : (stmt?.dueDate || period.dueDate);
    const effPayBy =
      (billing.isValidIsoDate(savedMeta?.effectivePayByDate) && savedMeta.effectivePayByDate) ||
      (billing.isValidIsoDate(stmt?.effectivePayByDate) && stmt.effectivePayByDate) ||
      (existingSeedMatch && billing.isValidIsoDate(card.seedEffectivePayByDate) && card.seedEffectivePayByDate) ||
      nominalDue;
    const closeDate = (existingSeedMatch && billing.isValidIsoDate(card.seedDate))
      ? card.seedDate
      : (stmt?.periodEnd || period.periodEnd);
    const computedPiasters = stmt
      ? (stmt.calculatedTotalDue !== undefined ? stmt.calculatedTotalDue : stmt.totalDue)
      : 0;
    return {
      period,
      computedPiasters,
      openingBalStr: billing.fromPiasters(computedPiasters).toFixed(2),
      seedDate: closeDate,
      seedDueDate: nominalDue,
      seedEffPayBy: effPayBy,
    };
  };

  useEffect(() => {
    if (!open) return;
    const targetCard = cards.find((c) => c.id === initialCardId) || cards[0] || null;
    if (!targetCard) return;
    const openKey = billing.statementFor(today, targetCard, statements).key;
    const defaultKey = billing.addMonthsKey(openKey, -1);
    const pre = computePrefillFor(targetCard, defaultKey);
    setCardId(targetCard.id);
    setSeedKey(defaultKey);
    setSeedDate(pre?.seedDate || '');
    setSeedDueDate(pre?.seedDueDate || '');
    setSeedEffPayBy(pre?.seedEffPayBy || '');
    setSeedMinDue('');
    setOpeningBal(pre?.openingBalStr || '0.00');
    setNeedsReconciliation(false);
    setShowAdvanced(false);
    setDiffResult(null);
    setConfirmed(false);
  }, [open, initialCardId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleCardChange = (nextCardId) => {
    const nextCard = cards.find((c) => c.id === nextCardId) || null;
    setCardId(nextCardId);
    setDiffResult(null);
    setConfirmed(false);
    if (!nextCard) return;
    const openKey = billing.statementFor(today, nextCard, statements).key;
    const defaultKey = billing.addMonthsKey(openKey, -1);
    const pre = computePrefillFor(nextCard, defaultKey);
    setSeedKey(defaultKey);
    setSeedDate(pre?.seedDate || '');
    setSeedDueDate(pre?.seedDueDate || '');
    setSeedEffPayBy(pre?.seedEffPayBy || '');
    setSeedMinDue('');
    setOpeningBal(pre?.openingBalStr || '0.00');
  };

  const handleSeedKeyChange = (val) => {
    setSeedKey(val);
    setDiffResult(null);
    setConfirmed(false);
    if (selectedCard && billing.isValidStatementKey(val)) {
      const pre = computePrefillFor(selectedCard, val);
      if (pre) {
        setSeedDate(pre.seedDate);
        setSeedDueDate(pre.seedDueDate);
        setSeedEffPayBy(pre.seedEffPayBy);
        setOpeningBal(pre.openingBalStr);
      }
    }
  };

  const computedInfo = useMemo(() => {
    if (!selectedCard || !billing.isValidStatementKey(seedKey)) return null;
    return computePrefillFor(selectedCard, seedKey);
  }, [selectedCard, seedKey, byCardId, statements]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlePreview = () => {
    if (!selectedCard) return toast.error('Select a card first.');
    if (!billing.isValidStatementKey(seedKey)) return toast.error('Use YYYY-MM for seed statement.');
    try {
      const res = store.previewStageBSeedSetup({
        cardId: selectedCard.id,
        seedStatementKey: seedKey,
        seedDate: seedDate || null,
        seedDueDate: seedDueDate || null,
        seedEffectivePayByDate: seedEffPayBy || null,
        seedMinimumDue: seedMinDue.trim() === '' ? null : billing.toPiasters(seedMinDue),
        openingBalanceSeed: billing.toPiasters(openingBal),
      });
      setDiffResult(res);
      setConfirmed(false);
    } catch (e) {
      toast.error(e.message || 'Could not preview seed statement');
    }
  };

  const handleApply = () => {
    if (!diffResult || !confirmed || isReadOnly || !selectedCard) return;
    try {
      store.applyStageBSeedSetup({
        cardId: selectedCard.id,
        confirmed: true,
        seedStatementKey: seedKey,
        seedDate: seedDate || null,
        seedDueDate: seedDueDate || null,
        seedEffectivePayByDate: seedEffPayBy || null,
        seedMinimumDue: seedMinDue.trim() === '' ? null : billing.toPiasters(seedMinDue),
        openingBalanceSeed: billing.toPiasters(openingBal),
        needsReconciliation,
      });
      toast.success(`Stage B seed applied for ${seedKey}`);
      setDiffResult(null);
      setConfirmed(false);
      onClose?.();
    } catch (e) {
      toast.error(e.message || 'Could not apply seed statement');
    }
  };

  const modal = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="seed-statement-sheet"
          className="tt-modal-overlay fixed inset-0 z-[65] flex items-end sm:items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <button type="button" aria-label="Close" className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Seed statement (Stage B)"
            data-testid="seed-statement-sheet"
            className="tt-modal-sheet set-sheet bl-fixed-sheet relative z-10 w-full max-w-[460px] rounded-t-[26px] sm:rounded-[26px] shadow-2xl"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
          >
            {/* Fixed Header */}
            <div className="tt-modal-header bl-fixed-sheet-head pt-2 pb-2.5 px-4 border-b" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              <div className="tt-modal-grabber mx-auto w-9 h-[5px] rounded-full mb-2" style={{ backgroundColor: 'var(--border-strong)' }} />
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-[16px] font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                    Seed statement (Stage B)
                  </h3>
                  <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                    Confirm the most recent closed statement boundary
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={onClose}
                  className="shrink-0 w-8 h-8 rounded-full inline-flex items-center justify-center"
                  style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Scrollable Middle */}
            <div className="tt-modal-body bl-fixed-sheet-body px-4 py-3 space-y-3.5 scroll-fade-y scroll-fade-compact">
              {!diffResult ? (
                <>
                  <Section title="Opening statement">
                    <FieldRow label="Card" htmlFor="seed-card">
                      <select
                        id="seed-card"
                        className="set-input"
                        value={cardId}
                        onChange={(e) => handleCardChange(e.target.value)}
                        style={{ width: 178, maxWidth: '56vw', fontSize: 14, textAlign: 'left', paddingLeft: 10, paddingRight: 10 }}
                      >
                        {cards.map((c) => <option key={c.id} value={c.id}>{c.name || c.accountName}</option>)}
                      </select>
                    </FieldRow>
                    <FieldRow label="Closed statement" sub="YYYY-MM" htmlFor="seed-key">
                      <input
                        id="seed-key"
                        data-testid="seed-statement-key-input"
                        className="set-input"
                        value={seedKey}
                        onChange={(e) => handleSeedKeyChange(e.target.value)}
                        style={{ width: 112 }}
                        placeholder="2026-12"
                      />
                    </FieldRow>
                    {computedInfo && (() => {
                      const dispClose = seedDate || computedInfo.seedDate;
                      const dispDue = seedDueDate || computedInfo.seedDueDate;
                      const dispEff = seedEffPayBy || computedInfo.seedEffPayBy || dispDue;
                      const diff = Boolean(dispDue && dispEff && dispEff !== dispDue);
                      return (
                        <div className="px-4 py-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          Closes <b>{dispClose}</b> · Due <b>{dispDue}</b>
                          {diff ? <> · <b style={{ color: 'var(--bl-warn)' }}>Pay by {dispEff}</b></> : null}
                          {' · '}Min: <b>{seedMinDue.trim() ? `${seedMinDue} ${currency}` : 'Auto'}</b>
                        </div>
                      );
                    })()}
                    <FieldRow
                      label="Opening balance"
                      sub="Computed from entries — confirm or edit"
                      htmlFor="seed-opening"
                    >
                      <input
                        id="seed-opening"
                        data-testid="seed-opening-input"
                        className="set-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={openingBal}
                        onChange={(e) => setOpeningBal(e.target.value)}
                        placeholder={privacyBlur ? '••••' : '0.00'}
                        style={{ width: 116, ...maskedStyle(privacyBlur) }}
                      />
                      <span className="set-unit">{currency}</span>
                    </FieldRow>
                    {computedInfo && (
                      <div className="px-4 pb-2.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        App-computed total:{' '}
                        <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(computedInfo.computedPiasters)}</Priv></b>
                      </div>
                    )}
                  </Section>

                  <div className="bl-card overflow-hidden">
                    <button
                      type="button"
                      data-testid="seed-advanced-toggle"
                      aria-expanded={showAdvanced}
                      onClick={() => setShowAdvanced((v) => !v)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between text-[12.5px] font-semibold"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>Advanced options</span>
                      {showAdvanced ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                    {showAdvanced && (
                      <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t" data-testid="seed-advanced-section" style={{ borderColor: 'var(--bl-border)' }}>
                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                          <div className="min-w-0">
                            <label htmlFor="seed-date" className="text-[10.5px] font-bold block mb-1" style={{ color: 'var(--bl-text-2)' }}>
                              Closing date
                            </label>
                            <input
                              id="seed-date"
                              data-testid="seed-date-input"
                              type="date"
                              value={seedDate}
                              onChange={(e) => setSeedDate(e.target.value)}
                              className="bl-input"
                            />
                          </div>
                          <div className="min-w-0">
                            <label htmlFor="seed-due" className="text-[10.5px] font-bold block mb-1" style={{ color: 'var(--bl-text-2)' }}>
                              Nominal due
                            </label>
                            <input
                              id="seed-due"
                              data-testid="seed-due-input"
                              type="date"
                              value={seedDueDate}
                              onChange={(e) => setSeedDueDate(e.target.value)}
                              className="bl-input"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                          <div className="min-w-0">
                            <label htmlFor="seed-eff" className="text-[10.5px] font-bold block mb-1" style={{ color: 'var(--bl-text-2)' }}>
                              Effective pay-by
                            </label>
                            <input
                              id="seed-eff"
                              data-testid="seed-eff-input"
                              type="date"
                              value={seedEffPayBy}
                              onChange={(e) => setSeedEffPayBy(e.target.value)}
                              className="bl-input"
                            />
                          </div>
                          <div className="min-w-0">
                            <label htmlFor="seed-min" className="text-[10.5px] font-bold block mb-1" style={{ color: 'var(--bl-text-2)' }}>
                              Min due override ({currency})
                            </label>
                            <input
                              id="seed-min"
                              type="text"
                              inputMode="decimal"
                              autoComplete="off"
                              value={seedMinDue}
                              onChange={(e) => setSeedMinDue(e.target.value)}
                              placeholder="Auto"
                              style={maskedStyle(privacyBlur)}
                              className="bl-input bl-num"
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                              Needs reconciliation
                            </div>
                            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Flag seed statement for follow-up review
                            </div>
                          </div>
                          <Toggle
                            label="Mark seed statement as needs reconciliation"
                            checked={needsReconciliation}
                            onChange={() => setNeedsReconciliation((v) => !v)}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="space-y-3 text-[12px]" data-testid="stage-b-diff">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-[13.5px]">Before / After Diff (as of {diffResult.diff.asOfDate || today})</div>
                    {diffResult.diff.totalOwedDelta !== 0 && (
                      <span
                        data-testid="stage-b-delta-pill"
                        className={`bl-chip ${diffResult.diff.totalOwedDelta > 0 ? 'bl-chip-warn' : 'bl-chip-ok'} bl-num`}
                      >
                        <Priv on={privacyBlur} mask="••••">
                          {diffResult.diff.totalOwedDelta > 0 ? '+' : ''}{fmtMoney(diffResult.diff.totalOwedDelta)}
                        </Priv>
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                    <div className="rounded-xl p-2.5 space-y-1" style={{ backgroundColor: 'var(--bl-surface-2)' }}>
                      <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--bl-text-3)' }}>Before (Today)</div>
                      <div>Due next: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.diff.dueNextBefore ?? diffResult.before?.closedUnpaidTotal ?? 0)}</Priv></b></div>
                      <div>Current cycle: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.diff.currentCycleBefore ?? diffResult.before?.currentCycleNet ?? 0)}</Priv></b></div>
                      <div>Total owed: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.diff.totalOwedBefore ?? diffResult.before?.totalOwed ?? 0)}</Priv></b></div>
                      <div>Seed: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.diff.openingBalanceSeedBefore || 0)}</Priv></b></div>
                      <div>Legacy anchor: {diffResult.diff.hadLegacyAnchor ? <b className="bl-num"><Priv on={privacyBlur}>{String(diffResult.diff.balanceAnchorBefore)}</Priv></b> : 'None'}</div>
                    </div>
                    <div className="rounded-xl p-2.5 space-y-1" style={{ backgroundColor: 'var(--bl-accent-soft)' }}>
                      <div className="text-[10px] font-bold uppercase" style={{ color: 'var(--bl-accent)' }}>After (Today)</div>
                      <div>Due next: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.diff.dueNextAfter ?? diffResult.after?.closedUnpaidTotal ?? 0)}</Priv></b></div>
                      <div>Current cycle: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.diff.currentCycleAfter ?? diffResult.after?.currentCycleNet ?? 0)}</Priv></b></div>
                      <div>Total owed: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.diff.totalOwedAfter ?? diffResult.after?.totalOwed ?? 0)}</Priv></b></div>
                      <div>Seed: <b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.diff.openingBalanceSeedAfter || 0)}</Priv></b></div>
                      {diffResult.diff.seedDueDate && (
                        <div>Due: <b>{diffResult.diff.seedDueDate}</b></div>
                      )}
                      {diffResult.diff.seedEffectivePayByDate && diffResult.diff.seedEffectivePayByDate !== diffResult.diff.seedDueDate && (
                        <div>Pay by: <b style={{ color: 'var(--bl-warn)' }}>{diffResult.diff.seedEffectivePayByDate}</b></div>
                      )}
                      <div>Legacy anchor: <b>Cleared</b></div>
                    </div>
                  </div>
                  {diffResult.diff.hadLegacyAnchor && (
                    <div
                      data-testid="stage-b-anchor-explain"
                      className="rounded-xl p-3 border text-[11.5px] leading-snug space-y-1"
                      style={{
                        backgroundColor: 'var(--bl-warn-soft)',
                        borderColor: 'color-mix(in srgb, var(--bl-warn) 38%, transparent)',
                        color: 'var(--bl-text)',
                      }}
                    >
                      <div className="font-bold" style={{ color: 'var(--bl-warn)' }}>Legacy anchor clearing</div>
                      <div>
                        Your old pre-seed anchor (<b className="bl-num"><Priv on={privacyBlur}>{String(diffResult.diff.balanceAnchorBefore)}</Priv></b> as of <b>{diffResult.diff.balanceAnchorDateBefore}</b>) is cleared and replaced by the locked <b>{diffResult.diff.seedStatementKey}</b> closing balance (<b className="bl-num"><Priv on={privacyBlur}>{fmtMoney(diffResult.diff.openingBalanceSeedAfter || 0)}</Priv></b>) plus entries after <b>{diffResult.diff.seedDate}</b>.
                        {diffResult.diff.totalOwedDelta !== 0 ? (
                          <> Total Owed changes by <b className="bl-num"><Priv on={privacyBlur}>{diffResult.diff.totalOwedDelta > 0 ? '+' : ''}{fmtMoney(diffResult.diff.totalOwedDelta)}</Priv></b> because the locked seed replaces the estimated back-solved carry.</>
                        ) : (
                          <> Total Owed remains unchanged.</>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="bl-card p-3 text-[11.5px]" style={{ color: 'var(--bl-text-2)' }}>
                    Historical entries excluded before/on seed boundary: <b><Priv on={privacyBlur} mask="••">{diffResult.diff.excludedHistoricalCount}</Priv></b>
                  </div>
                  <label className="flex items-start gap-2 text-[11.5px] cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      I confirm locking statement <b>{diffResult.diff.seedStatementKey}</b> as the concrete opening boundary and clearing any legacy balance anchor.
                    </span>
                  </label>
                </div>
              )}
            </div>

            {/* Fixed Footer */}
            <div className="tt-modal-footer bl-fixed-sheet-foot px-4 pt-2.5 border-t flex gap-2" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              {!diffResult ? (
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 h-11 rounded-xl text-[13.5px] font-semibold border"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="btn-seed-preview"
                    onClick={handlePreview}
                    className="tt-modal-primary-btn flex-1 h-11 rounded-xl text-[13.5px] font-bold"
                    style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
                  >
                    Preview diff
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => { setDiffResult(null); setConfirmed(false); }}
                    className="flex-1 h-11 rounded-xl text-[13.5px] font-semibold border"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={!confirmed || isReadOnly}
                    data-testid="btn-seed-confirm"
                    onClick={handleApply}
                    className="tt-modal-primary-btn flex-1 h-11 rounded-xl text-[13.5px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                    style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
                  >
                    <CheckCircle2 size={14} /> Confirm seed
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}

export function BillingSeedPage({ billingCtx, onOpenSeed }) {
  const { cards } = billingCtx;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Seed statement (Stage B)"
        subtitle="Lock a concrete bank opening statement using the compact modal sheet."
      />
      <Section title={`Cards (${cards.length})`}>
        {cards.map((c) => (
          <Row
            key={c.id}
            icon={Lock}
            color="#D97706"
            label={c.name || c.accountName}
            sub={c.seedStatementKey ? `Seeded at ${c.seedStatementKey}` : 'Not seeded yet'}
            onClick={() => onOpenSeed?.(c.id)}
          />
        ))}
      </Section>
    </div>
  );
}

export function StageAConfirmModal({ open, preview, busy = false, onCancel, onConfirm }) {
  const [overrides, setOverrides] = useState({});

  useEffect(() => {
    if (!open || !preview) return;
    const init = {};
    for (const c of preview.cards || []) {
      init[c.accountName.toLowerCase()] = {
        cutoffDay: String(c.cutoffDay),
        dueDay: String(c.dueDay),
        dueMonthOffset: String(c.dueMonthOffset),
      };
    }
    setOverrides(init);
  }, [open, preview]);

  const setCardField = (key, field, value) => {
    setOverrides((prev) => ({
      ...prev,
      [key]: { ...(prev[key] || {}), [field]: value },
    }));
  };

  const handleConfirm = () => {
    const cleanOverrides = {};
    for (const c of preview?.cards || []) {
      const k = c.accountName.toLowerCase();
      const row = overrides[k] || {};
      const cutoffDay = Number(row.cutoffDay);
      const dueDay = Number(row.dueDay);
      const dueMonthOffset = Number(row.dueMonthOffset);
      if (!Number.isInteger(cutoffDay) || cutoffDay < 1 || cutoffDay > 31) {
        return toast.error(`${c.accountName}: Cutoff day must be 1–31.`);
      }
      if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
        return toast.error(`${c.accountName}: Due day must be 1–31.`);
      }
      if (!Number.isInteger(dueMonthOffset) || dueMonthOffset < 0 || dueMonthOffset > 3) {
        return toast.error(`${c.accountName}: Due offset must be 0–3.`);
      }
      cleanOverrides[k] = { cutoffDay, dueDay, dueMonthOffset };
    }
    onConfirm?.(cleanOverrides);
  };

  const modal = (
    <AnimatePresence>
      {open && preview && (
        <motion.div
          key="stage-a-confirm-modal"
          className="tt-modal-overlay fixed inset-0 z-[70] flex items-end sm:items-center justify-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <button type="button" aria-label="Close" className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onCancel} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Stage A billing card rules"
            data-testid="stage-a-confirm-modal"
            className="tt-modal-sheet bl-fixed-sheet relative z-10 w-full max-w-[460px] rounded-t-[26px] sm:rounded-[26px] shadow-2xl"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
          >
            <div className="tt-modal-header bl-fixed-sheet-head pt-2.5 pb-2.5 px-4 border-b flex items-center justify-between gap-3" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              <div className="min-w-0">
                <h3 className="text-[16px] font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                  Confirm card cycle rules
                </h3>
                <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                  Stage A stamps {preview.totalEntriesToStamp} entries using these cutoffs
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={onCancel}
                className="shrink-0 w-8 h-8 rounded-full inline-flex items-center justify-center"
                style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}
              >
                <X size={15} />
              </button>
            </div>

            <div className="tt-modal-body bl-fixed-sheet-body px-4 py-3 space-y-3 scroll-fade-y scroll-fade-compact">
              {preview.hasLegacyCycleFields && (
                <div className="rounded-xl p-2.5 text-[11.5px] flex items-start gap-2" style={{ backgroundColor: 'var(--bl-warn-soft)', color: 'var(--bl-warn)' }}>
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  <span>Legacy closing/due settings detected. Verify each card&apos;s cutoff day before stamping statements.</span>
                </div>
              )}

              {(preview.cards || []).map((c) => {
                const k = c.accountName.toLowerCase();
                const row = overrides[k] || { cutoffDay: String(c.cutoffDay), dueDay: String(c.dueDay), dueMonthOffset: String(c.dueMonthOffset) };
                return (
                  <Section
                    key={c.accountName}
                    title={c.accountName}
                    footer={
                      c.legacyClosingDay || c.legacyDueDays
                        ? `Legacy sheet values: ${c.legacyClosingDay ? `closing day ${c.legacyClosingDay}` : 'no closing day'}${c.legacyDueDays ? ` · due ${c.legacyDueDays} days after close` : ''}.`
                        : `${c.entryCount} entries will be assigned to statements.`
                    }
                  >
                    <FieldRow label="Cutoff day" sub="1–31">
                      <input
                        className="set-input"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="31"
                        value={row.cutoffDay}
                        onChange={(e) => setCardField(k, 'cutoffDay', e.target.value)}
                        style={{ width: 68 }}
                      />
                    </FieldRow>
                    <FieldRow label="Due day" sub="1–31">
                      <input
                        className="set-input"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="31"
                        value={row.dueDay}
                        onChange={(e) => setCardField(k, 'dueDay', e.target.value)}
                        style={{ width: 68 }}
                      />
                    </FieldRow>
                    <FieldRow label="Due month offset" sub="Months after close">
                      <input
                        className="set-input"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        max="3"
                        value={row.dueMonthOffset}
                        onChange={(e) => setCardField(k, 'dueMonthOffset', e.target.value)}
                        style={{ width: 68 }}
                      />
                    </FieldRow>
                  </Section>
                );
              })}
            </div>

            <div className="tt-modal-footer bl-fixed-sheet-foot px-4 pt-2.5 border-t flex gap-2" style={{ background: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}>
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                className="flex-1 h-11 rounded-xl text-[13.5px] font-semibold border"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                data-testid="btn-stage-a-confirm"
                onClick={handleConfirm}
                className="tt-modal-primary-btn flex-1 h-11 rounded-xl text-[13.5px] font-bold disabled:opacity-45"
                style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
              >
                {busy ? 'Upgrading…' : 'Confirm & upgrade'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
