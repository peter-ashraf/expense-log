import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Calendar,
  CreditCard,
  CornerUpLeft,
  RotateCcw,
  CopyCheck,
  Plus,
  Lock,
} from 'lucide-react';
import { appToast as toast } from '../../lib/motionConfig';
import { billing, store } from '../../lib/bridge';
import Priv from '../Priv';

export default function NeedsReviewSheet({
  open,
  initialTab = 'review', // 'review' | 'missing'
  billingCtx,
  currency = 'EGP',
  privacyBlur = false,
  isReadOnly = false,
  onOpenAddEntry,
  onClose,
}) {
  const [tab, setTab] = useState(initialTab);
  const [staged, setStaged] = useState({}); // { [entryId]: { action, txType, moveToPreviousStatement, transactionDate, effectiveDate } }
  const [editingDateId, setEditingDateId] = useState(null);

  const {
    needsReviewItems = [],
    sameDayDuplicates = [],
    fmtMoney,
    fmtShortDate,
    runWithLockGuard,
    today,
  } = billingCtx || {};

  useEffect(() => {
    if (!open) return;
    setTab(initialTab || (needsReviewItems.length > 0 ? 'review' : 'missing'));
    setStaged({});
    setEditingDateId(null);
  }, [open, initialTab]);

  // Drop staged entries that were already resolved/removed externally.
  useEffect(() => {
    if (!open) return;
    const validIds = new Set(needsReviewItems.map((it) => it.id));
    setStaged((prev) => {
      const next = {};
      let changed = false;
      for (const [id, val] of Object.entries(prev)) {
        if (validIds.has(id)) next[id] = val;
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [open, needsReviewItems]);

  const stagedCount = Object.keys(staged).length;

  const preview = useMemo(() => {
    if (!open || stagedCount === 0) return null;
    try {
      return store.previewReviewResolutions(staged, today);
    } catch {
      return null;
    }
  }, [open, staged, stagedCount, today]);

  const previewById = useMemo(() => {
    const map = {};
    for (const it of preview?.items || []) map[it.entryId] = it;
    return map;
  }, [preview]);

  const stageAction = (item, action, extra = {}) => {
    if (isReadOnly) return;
    setStaged((prev) => {
      const cur = prev[item.id];
      // Tapping an already-active non-date pill toggles it off for easy 1-tap undo.
      if (action !== 'editDate' && cur && cur.action === action) {
        const next = { ...prev };
        delete next[item.id];
        return next;
      }
      if (action === 'refund') {
        return { ...prev, [item.id]: { action: 'refund', txType: 'refund' } };
      }
      if (action === 'payment') {
        const eff = item.txDate || item.date;
        return { ...prev, [item.id]: { action: 'payment', txType: 'payment', effectiveDate: eff } };
      }
      if (action === 'movePrev') {
        return {
          ...prev,
          [item.id]: {
            action: 'movePrev',
            txType: item.txType === 'payment' ? 'refund' : (item.txType || 'refund'),
            moveToPreviousStatement: true,
          },
        };
      }
      if (action === 'editDate') {
        const nextDate = extra.transactionDate || item.txDate || item.date;
        return {
          ...prev,
          [item.id]: {
            action: 'editDate',
            txType: item.txType === 'payment' ? 'refund' : (item.txType || 'refund'),
            transactionDate: nextDate,
            updateEntryDate: true,
          },
        };
      }
      return prev;
    });
    if (action !== 'editDate') {
      setEditingDateId((cur) => (cur === item.id ? null : cur));
    }
  };

  const handleApply = () => {
    if (isReadOnly || stagedCount === 0) return;
    const payload = {};
    for (const [id, val] of Object.entries(staged)) {
      const { action: _ignore, ...resolution } = val;
      payload[id] = resolution;
    }
    const label = stagedCount === 1
      ? 'apply this review resolution'
      : `apply ${stagedCount} review resolutions`;
    const res = runWithLockGuard(() => store.applyReviewResolutions(payload), label);
    if (res.ok) {
      const n = res.result?.appliedCount || stagedCount;
      setStaged({});
      setEditingDateId(null);
      toast.success(`Resolved ${n} ${n === 1 ? 'entry' : 'entries'} & queued Sheet sync`);
      if (needsReviewItems.length <= n) {
        onClose?.();
      }
    }
  };

  const formatDelta = (piasters) => {
    if (!piasters) return 'No change';
    const sign = piasters > 0 ? '+' : '−';
    return `${sign}${fmtMoney(Math.abs(piasters))}`;
  };

  const modal = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="needs-review-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="tt-modal-overlay fixed inset-0 z-[74] flex flex-col justify-end sm:justify-center items-center"
        >
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Needs Review Resolution"
            data-testid="needs-review-sheet"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
            className="tt-modal-sheet bl-fixed-sheet relative z-10 w-full max-w-[520px] rounded-t-[26px] sm:rounded-[26px] shadow-2xl"
          >
            {/* Fixed Header */}
            <div
              className="bl-fixed-sheet-head px-4 pt-3 pb-2.5 border-b flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--bl-border)', background: 'var(--bg-sheet)' }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <AlertTriangle size={14} style={{ color: 'var(--bl-warn)' }} />
                  <h3 className="text-[14.5px] font-bold truncate" style={{ color: 'var(--bl-text)' }}>
                    Review Entries
                  </h3>
                  {needsReviewItems.length > 0 && (
                    <span className="bl-chip bl-chip-warn" data-testid="review-sheet-count">
                      {needsReviewItems.length}
                    </span>
                  )}
                </div>
                <div className="text-[10.5px] truncate mt-0.5" style={{ color: 'var(--bl-text-3)' }}>
                  Tap an action to preview Due Next before syncing to Sheet
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="p-2 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--bl-surface-2)', color: 'var(--bl-text-2)' }}
              >
                <X size={15} />
              </button>
            </div>

            {/* Fixed Tabs */}
            <div
              className="bl-fixed-sheet-tabs px-4 py-2 border-b"
              style={{ borderColor: 'var(--bl-border)', background: 'var(--bg-sheet)' }}
            >
              <div className="bl-seg grid-cols-2" role="tablist" aria-label="Review tabs">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'review'}
                  data-testid="review-tab-items"
                  className={tab === 'review' ? 'is-active' : ''}
                  onClick={() => setTab('review')}
                >
                  Needs review ({needsReviewItems.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'missing'}
                  data-testid="review-tab-missing"
                  className={tab === 'missing' ? 'is-active' : ''}
                  onClick={() => setTab('missing')}
                >
                  Missing / dup check ({sameDayDuplicates.length})
                </button>
              </div>
            </div>

            {/* Compact Scrollable Body */}
            <div className="bl-fixed-sheet-body px-4 py-2.5 space-y-2 scroll-fade-y scroll-fade-compact">
              {tab === 'review' && (
                <>
                  {needsReviewItems.length === 0 ? (
                    <div className="bl-card p-5 text-center space-y-1.5" data-testid="review-empty-state">
                      <CheckCircle2 size={22} className="mx-auto" style={{ color: 'var(--bl-ok)' }} />
                      <div className="text-[13px] font-bold">All entries reviewed</div>
                      <div className="text-[11px]" style={{ color: 'var(--bl-text-3)' }}>
                        Every credit and payment is classified and aligned with its statement cycle.
                      </div>
                    </div>
                  ) : (
                    needsReviewItems.map((item) => {
                      const sel = staged[item.id] || null;
                      const prevInfo = previewById[item.id] || null;
                      const isDateOpen = editingDateId === item.id || sel?.action === 'editDate';
                      const activeDate = sel?.transactionDate || item.txDate || item.date;

                      return (
                        <div
                          key={item.id}
                          data-testid={`review-row-${item.id}`}
                          className="bl-card p-2.5 space-y-2"
                          style={sel ? { borderColor: 'var(--bl-accent)' } : undefined}
                        >
                          {/* Compact Item Header: Title/Source + Date/Key + Amount */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-bold truncate" style={{ color: 'var(--bl-text)' }}>
                                {item.title || item.sourceLabel}
                              </div>
                              <div className="text-[10px] mt-0.5 flex items-center gap-1 flex-wrap" style={{ color: 'var(--bl-text-3)' }}>
                                <span className="bl-num font-semibold" style={{ color: 'var(--bl-text-2)' }}>
                                  {item.txDate || item.date}
                                </span>
                                <span>· {item.cardName}</span>
                                <span>· {item.sourceLabel}</span>
                                <span className="bl-chip bl-chip-neutral" style={{ padding: '0 5px', fontSize: 9 }}>
                                  {item.statementKey}
                                </span>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="bl-num text-[13px] font-extrabold whitespace-nowrap" style={{ color: 'var(--bl-ok)' }}>
                                <Priv on={privacyBlur} mask="••••">{`−${fmtMoney(item.amountPiasters)}`}</Priv>
                              </div>
                              <div className="text-[9.5px] font-semibold" style={{ color: 'var(--bl-warn)' }}>
                                {sel ? `Staged: ${sel.action === 'payment' ? 'Payment' : sel.action === 'refund' ? 'Refund' : sel.action === 'movePrev' ? `→ ${item.prevStatementKey}` : 'Date edit'}` : 'Provisional refund'}
                              </div>
                            </div>
                          </div>

                          {/* 1-Tap Action Grid (2x2 for zero truncation on 390px phones) */}
                          {!isReadOnly && (
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                data-testid={`action-refund-${item.id}`}
                                onClick={() => stageAction(item, 'refund')}
                                className="px-2 py-1.5 rounded-xl text-[11px] font-bold border inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
                                style={{
                                  backgroundColor: sel?.action === 'refund' ? 'var(--bl-ok)' : 'var(--bl-surface-2)',
                                  borderColor: sel?.action === 'refund' ? 'var(--bl-ok)' : 'var(--bl-border)',
                                  color: sel?.action === 'refund' ? '#FFFFFF' : 'var(--bl-text)',
                                }}
                              >
                                <CheckCircle2 size={11} className="shrink-0" />
                                <span>Confirm refund</span>
                              </button>

                              <button
                                type="button"
                                data-testid={`action-payment-${item.id}`}
                                onClick={() => stageAction(item, 'payment')}
                                className="px-2 py-1.5 rounded-xl text-[11px] font-bold border inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
                                style={{
                                  backgroundColor: sel?.action === 'payment' ? 'var(--bl-accent)' : 'var(--bl-surface-2)',
                                  borderColor: sel?.action === 'payment' ? 'var(--bl-accent)' : 'var(--bl-border)',
                                  color: sel?.action === 'payment' ? 'var(--bl-accent-fg)' : 'var(--bl-text)',
                                }}
                              >
                                <CreditCard size={11} className="shrink-0" />
                                <span>As payment</span>
                              </button>

                              <button
                                type="button"
                                data-testid={`action-prev-${item.id}`}
                                onClick={() => stageAction(item, 'movePrev')}
                                title={`Move to previous statement (${item.prevStatementKey})`}
                                className="px-2 py-1.5 rounded-xl text-[11px] font-bold border inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
                                style={{
                                  backgroundColor: sel?.action === 'movePrev' ? 'var(--bl-warn)' : 'var(--bl-surface-2)',
                                  borderColor: sel?.action === 'movePrev' ? 'var(--bl-warn)' : 'var(--bl-border)',
                                  color: sel?.action === 'movePrev' ? '#111827' : 'var(--bl-text)',
                                }}
                              >
                                <CornerUpLeft size={11} className="shrink-0" />
                                <span>Move to {item.prevStatementKey}</span>
                              </button>

                              <button
                                type="button"
                                data-testid={`action-date-${item.id}`}
                                onClick={() => {
                                  if (isDateOpen) {
                                    setEditingDateId(null);
                                    if (sel?.action === 'editDate') {
                                      setStaged((prev) => {
                                        const next = { ...prev };
                                        delete next[item.id];
                                        return next;
                                      });
                                    }
                                  } else {
                                    setEditingDateId(item.id);
                                    stageAction(item, 'editDate', { transactionDate: activeDate });
                                  }
                                }}
                                className="px-2 py-1.5 rounded-xl text-[11px] font-bold border inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
                                style={{
                                  backgroundColor: isDateOpen ? 'var(--bl-accent-soft)' : 'var(--bl-surface-2)',
                                  borderColor: isDateOpen ? 'var(--bl-accent)' : 'var(--bl-border)',
                                  color: isDateOpen ? 'var(--bl-accent)' : 'var(--bl-text)',
                                }}
                              >
                                <Calendar size={11} className="shrink-0" />
                                <span>Edit date</span>
                              </button>
                            </div>
                          )}

                          {/* Inline Date Editor */}
                          {isDateOpen && !isReadOnly && (
                            <div
                              className="rounded-xl p-2 flex items-center gap-2 border"
                              style={{ backgroundColor: 'var(--bl-surface-2)', borderColor: 'var(--bl-border)' }}
                            >
                              <span className="text-[10.5px] font-semibold shrink-0" style={{ color: 'var(--bl-text-2)' }}>
                                Tx date
                              </span>
                              <input
                                type="date"
                                data-testid={`input-date-${item.id}`}
                                value={activeDate}
                                onChange={(e) => {
                                  if (billing.isValidIsoDate(e.target.value)) {
                                    stageAction(item, 'editDate', { transactionDate: e.target.value });
                                  }
                                }}
                                className="bl-input text-[12px] py-1 px-2 flex-1"
                              />
                            </div>
                          )}

                          {/* Per-row Staged Change Pill */}
                          {prevInfo && (
                            <div
                              className="rounded-lg px-2 py-1 text-[10px] flex items-center justify-between gap-2"
                              style={{ backgroundColor: 'var(--bl-accent-soft)', color: 'var(--bl-accent)' }}
                              data-testid={`review-preview-row-${item.id}`}
                            >
                              <span className="truncate font-semibold">
                                {prevInfo.oldTxType} → <b>{prevInfo.nextTxType}</b>
                                {' · '}
                                {prevInfo.oldStatementKey === prevInfo.nextStatementKey
                                  ? `stmt ${prevInfo.nextStatementKey}`
                                  : <>stmt {prevInfo.oldStatementKey} → <b>{prevInfo.nextStatementKey}</b></>}
                                {prevInfo.oldDate !== prevInfo.nextDate && ` · ${fmtShortDate(prevInfo.oldDate)} → ${fmtShortDate(prevInfo.nextDate)}`}
                              </span>
                              {prevInfo.lockedKey && (
                                <span className="inline-flex items-center gap-0.5 font-bold shrink-0" style={{ color: 'var(--bl-warn)' }}>
                                  <Lock size={9} /> {prevInfo.lockedKey}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </>
              )}

              {tab === 'missing' && (
                <div className="space-y-2.5" data-testid="missing-dup-check-panel">
                  <div className="bl-card p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-bold inline-flex items-center gap-1.5">
                        <CopyCheck size={14} style={{ color: 'var(--bl-ok)' }} />
                        Same-day charge protection active
                      </span>
                      <span className="bl-chip bl-chip-ok">No auto-dedup</span>
                    </div>
                    <p className="text-[11px] leading-snug" style={{ color: 'var(--bl-text-2)' }}>
                      Duplicate-looking charges (for example, two identical <b>WE 136.80</b> charges on the same day) are never auto-dropped. Incoming SMS matching a same-day charge now open for confirmation instead of being discarded.
                    </p>
                    {!isReadOnly && onOpenAddEntry && (
                      <button
                        type="button"
                        data-testid="btn-log-missing-charge"
                        onClick={() => {
                          onClose?.();
                          onOpenAddEntry();
                        }}
                        className="mt-1 px-3 py-1.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1"
                        style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
                      >
                        <Plus size={12} /> Log a missing charge
                      </button>
                    )}
                  </div>

                  {sameDayDuplicates.length === 0 ? (
                    <div className="bl-card p-4 text-center text-[11.5px]" style={{ color: 'var(--bl-text-3)' }}>
                      No same-day identical card charges logged yet. If your bank statement shows two identical charges on the same day and only one appears in Activity, tap <b>Log a missing charge</b> above.
                    </div>
                  ) : (
                    <div className="bl-card overflow-hidden">
                      <div
                        className="px-3 py-2 border-b text-[11px] font-bold flex items-center justify-between"
                        style={{ borderColor: 'var(--bl-border)', backgroundColor: 'var(--bl-surface-2)' }}
                      >
                        <span>Same-day identical charges kept ({sameDayDuplicates.length})</span>
                        <span style={{ color: 'var(--bl-ok)' }}>All counted</span>
                      </div>
                      <div className="divide-y" style={{ borderColor: 'var(--bl-border)' }}>
                        {sameDayDuplicates.map((g) => (
                          <div key={g.key} className="px-3 py-2 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-[11.5px]">
                              <span className="font-bold truncate">
                                {g.date} · {g.cardName}
                              </span>
                              <span className="bl-num font-extrabold shrink-0 whitespace-nowrap">
                                <Priv on={privacyBlur} mask="••••">{fmtMoney(g.amountPiasters)}</Priv> × {g.entries.length}
                              </span>
                            </div>
                            <div className="space-y-0.5 pl-2 text-[10.5px]" style={{ color: 'var(--bl-text-3)' }}>
                              {g.entries.map((e) => (
                                <div key={e.id} className="flex items-center justify-between gap-2">
                                  <span className="truncate">{e.description}</span>
                                  <span className="bl-chip bl-chip-neutral shrink-0" style={{ padding: '0 4px', fontSize: 9 }}>
                                    {e.statementKey}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Fixed Footer — Live Due Next Preview + Apply & Sync */}
            {tab === 'review' && needsReviewItems.length > 0 && !isReadOnly && (
              <div
                className="bl-fixed-sheet-foot px-4 pt-2.5 border-t space-y-2"
                style={{ borderColor: 'var(--bl-border)', background: 'var(--bg-sheet)' }}
                data-testid="review-fixed-footer"
              >
                {preview ? (
                  <div
                    className="rounded-xl px-3 py-2 border space-y-1"
                    style={{ backgroundColor: 'var(--bl-surface-2)', borderColor: 'var(--bl-border)' }}
                    data-testid="review-due-next-preview"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold" style={{ color: 'var(--bl-text-2)' }}>
                        Due Next preview
                      </span>
                      <span
                        className="bl-num font-extrabold whitespace-nowrap"
                        style={{
                          color: preview.combined.delta.dueNext < 0
                            ? 'var(--bl-ok)'
                            : preview.combined.delta.dueNext > 0
                              ? 'var(--bl-warn)'
                              : 'var(--bl-text-2)',
                        }}
                      >
                        <Priv on={privacyBlur} mask="••••">{formatDelta(preview.combined.delta.dueNext)}</Priv>
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[12px] font-extrabold bl-num">
                      <span className="whitespace-nowrap" style={{ color: 'var(--bl-text-2)' }}>
                        <Priv on={privacyBlur} mask="••••">{fmtMoney(preview.combined.before.dueNext)}</Priv>
                      </span>
                      <ArrowRight size={12} style={{ color: 'var(--bl-accent)' }} />
                      <span className="whitespace-nowrap" style={{ color: 'var(--bl-accent)' }}>
                        <Priv on={privacyBlur} mask="••••">{fmtMoney(preview.combined.after.dueNext)}</Priv>
                      </span>
                    </div>
                    {preview.combined.delta.statementTotalDue !== 0 && (
                      <div className="text-[10px] flex items-center justify-between gap-2" style={{ color: 'var(--bl-text-3)' }}>
                        <span>Statement total</span>
                        <span className="bl-num whitespace-nowrap">
                          <Priv on={privacyBlur} mask="••••">{fmtMoney(preview.combined.before.statementTotalDue)}</Priv>
                          {' → '}
                          <Priv on={privacyBlur} mask="••••">{fmtMoney(preview.combined.after.statementTotalDue)}</Priv>
                        </span>
                      </div>
                    )}
                    {preview.lockedItems.length > 0 && (
                      <div className="text-[10px] font-semibold flex items-center gap-1" style={{ color: 'var(--bl-warn)' }}>
                        <Lock size={10} />
                        <span>Locked statement ({preview.lockedItems[0].statementKey}) will prompt to reopen</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] text-center" style={{ color: 'var(--bl-text-3)' }}>
                    Select an action on any entry above to preview its exact impact on Due Next
                  </div>
                )}

                <div className="flex items-center gap-2">
                  {stagedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setStaged({});
                        setEditingDateId(null);
                      }}
                      className="px-3 py-2.5 rounded-2xl text-[12px] font-bold border inline-flex items-center gap-1"
                      style={{
                        backgroundColor: 'var(--bl-surface-2)',
                        borderColor: 'var(--bl-border-strong)',
                        color: 'var(--bl-text-2)',
                      }}
                    >
                      <RotateCcw size={12} /> Reset
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="btn-apply-review-resolutions"
                    disabled={stagedCount === 0}
                    onClick={handleApply}
                    className="flex-1 py-2.5 rounded-2xl text-[13px] font-extrabold transition-opacity disabled:opacity-45"
                    style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
                  >
                    {stagedCount > 0 ? `Apply & Sync (${stagedCount})` : 'Select actions to apply'}
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modal, document.body);
}
