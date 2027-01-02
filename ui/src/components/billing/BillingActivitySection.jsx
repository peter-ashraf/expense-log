import React, { useMemo, useState } from 'react';
import { Plus, AlertTriangle, Check, Layers, Pencil, Trash2, Lock, Sparkles, Undo2, X, ArrowLeftRight, Search, MapPin } from 'lucide-react';
import { appToast as toast } from '../../lib/motionConfig';
import { billing, store } from '../../lib/bridge';
import Priv from '../Priv';

export default function BillingActivitySection({
  billingCtx,
  categories = { order: [], map: {} },
  searchQuery = '',
  setSearchQuery,
  catFilter = 'All',
  setCatFilter,
  placeFilter = '',
  setPlaceFilter,
  currency = 'EGP',
  privacyBlur = false,
  isViewer = false,
  isReadOnly = false,
  onEditTx,
  onDeleteTx,
  onInstallmentsTx,
  onOpenFeeEntry,
  onOpenReview,
  renderChronological,
}) {
  const [mode, setMode] = useState('statement'); // 'statement' | 'chrono' | 'fees'
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'purchase' | 'payment' | 'refund'
  const [adjustingFeeId, setAdjustingFeeId] = useState(null);
  const [adjustAmt, setAdjustAmt] = useState('');
  const { statementGroups, feesLedger, needsReviewCount = 0, lastReviewUndo = null, fmtMoney, fmtShortDate, runWithLockGuard } = billingCtx;

  const catPills = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const raw of categories?.order || []) {
      const c = String(raw || '').trim();
      if (!c || c.toLowerCase() === 'income' || seen.has(c.toLowerCase())) continue;
      seen.add(c.toLowerCase());
      out.push(c);
    }
    for (const g of statementGroups || []) {
      for (const tx of g.items || []) {
        if (tx.type === 'income' || tx.isNonPurchase) continue;
        const c = String(tx.category || '').trim();
        if (!c || c.toLowerCase() === 'income' || seen.has(c.toLowerCase())) continue;
        seen.add(c.toLowerCase());
        out.push(c);
      }
    }
    return ['All', ...out];
  }, [categories?.order, statementGroups]);

  const activeCat = catFilter || 'All';
  const trimmedSearch = String(searchQuery || '').trim().toLowerCase();
  const hasStatementFilter = Boolean(
    trimmedSearch || typeFilter !== 'all' || activeCat !== 'All' || String(placeFilter || '').trim()
  );

  const clearStatementFilters = () => {
    setTypeFilter('all');
    setSearchQuery?.('');
    setCatFilter?.('All');
    setPlaceFilter?.('');
  };

  const filteredStatementGroups = useMemo(() => {
    if (!hasStatementFilter) return statementGroups;
    const placeTarget = String(placeFilter || '').trim().toLowerCase();
    return (statementGroups || [])
      .map((g) => {
        const items = (g.items || []).filter((tx) => {
          if (typeFilter === 'purchase' && (tx.isRefund || tx.isPayment || tx.isFeeOrInterest)) return false;
          if (typeFilter === 'payment' && !tx.isPayment) return false;
          if (typeFilter === 'refund' && !tx.isRefund) return false;
          if (activeCat !== 'All' && (tx.isNonPurchase || tx.category !== activeCat)) return false;
          if (placeTarget && !String(tx.place || '').toLowerCase().includes(placeTarget)) return false;
          if (trimmedSearch) {
            const hay = `${tx.title} ${tx.seller || ''} ${tx.category || ''} ${tx.displayCategory || ''} ${tx.subCategory || ''} ${tx.place || ''} ${tx.note || ''} ${tx.origAmount ?? tx.amount} ${tx.statementKey || ''} ${g.cardName || ''}`.toLowerCase();
            if (!hay.includes(trimmedSearch)) return false;
          }
          return true;
        });
        return { ...g, items };
      })
      .filter((g) => g.items.length > 0);
  }, [statementGroups, hasStatementFilter, typeFilter, activeCat, placeFilter, trimmedSearch]);

  const totalStatementMatches = useMemo(
    () => filteredStatementGroups.reduce((n, g) => n + g.items.length, 0),
    [filteredStatementGroups]
  );

  const handleUndoReviewBatch = () => {
    if (!lastReviewUndo) return;
    const res = runWithLockGuard(() => store.undoReviewBatch(lastReviewUndo.id), 'undo review batch');
    if (res.ok && res.result?.restored) {
      toast.success(`Restored ${res.result.restoredCount} ${res.result.restoredCount === 1 ? 'entry' : 'entries'}`);
    }
  };

  const handleConfirmReview = (tx, txType) => {
    const res = runWithLockGuard(() => {
      store.confirmReviewItem(tx.id, { txType });
    }, `mark "${tx.title}" as ${txType}`);
    if (res.ok) {
      toast.success(txType === 'payment' ? 'Confirmed as payment' : 'Confirmed as balance credit (refund)');
    }
  };

  const handleConfirmPredicted = (pf, overrideAmount = null) => {
    const amtP = overrideAmount !== null ? billing.toPiasters(overrideAmount) : pf.amountPiasters;
    if (!(amtP > 0)) {
      toast.error('Fee amount must be greater than zero.');
      return;
    }
    const res = runWithLockGuard(() => {
      store.confirmPredictedFee(
        { ...pf, amountPiasters: amtP },
        { description: pf.description }
      );
    }, `confirm predicted fee "${pf.description}"`);
    if (res.ok) {
      setAdjustingFeeId(null);
      setAdjustAmt('');
      toast.success(`Confirmed ${pf.description} (${fmtMoney(amtP)})`);
    }
  };

  const statusChipCls = (st) => {
    if (st === 'Paid') return 'bl-chip-ok';
    if (st === 'Unpaid' || st === 'Partially paid' || st === 'Needs reconciliation') return 'bl-chip-warn';
    if (st === 'Seed' || st === 'Locked') return 'bl-chip-neutral';
    return 'bl-chip-accent';
  };

  return (
    <div className="space-y-3" data-testid="billing-activity-section">
      {/* Undo last Review Entries batch */}
      {lastReviewUndo && !isReadOnly && (
        <div
          data-testid="activity-undo-review-banner"
          className="w-full rounded-2xl px-3.5 py-2.5 border flex items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--bl-accent-soft)',
            borderColor: 'color-mix(in srgb, var(--bl-accent) 42%, var(--bl-border))',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Undo2 size={15} className="shrink-0" style={{ color: 'var(--bl-accent)' }} />
            <div className="min-w-0">
              <div className="text-[12.5px] font-extrabold truncate" style={{ color: 'var(--bl-text)' }}>
                Applied review ({lastReviewUndo.count})
              </div>
              <div className="text-[10.5px] truncate" style={{ color: 'var(--bl-text-2)' }}>
                Restore previous type, statement &amp; review status
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="btn-undo-review-batch"
              onClick={handleUndoReviewBatch}
              className="px-2.5 py-1 rounded-full text-[11px] font-extrabold"
              style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
            >
              Undo
            </button>
            <button
              type="button"
              onClick={() => store.clearLastReviewUndo()}
              aria-label="Dismiss undo banner"
              className="p-1 rounded-full"
              style={{ color: 'var(--bl-text-2)' }}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Compact Needs Review Banner */}
      {needsReviewCount > 0 && !isReadOnly && onOpenReview && (
        <button
          type="button"
          data-testid="activity-needs-review-banner"
          onClick={() => onOpenReview('review')}
          className="w-full rounded-2xl px-3.5 py-2.5 border flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform"
          style={{
            backgroundColor: 'var(--bl-warn-soft)',
            borderColor: 'color-mix(in srgb, var(--bl-warn) 42%, var(--bl-border))',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle size={15} className="shrink-0" style={{ color: 'var(--bl-warn)' }} />
            <div className="min-w-0">
              <div className="text-[12.5px] font-extrabold truncate" style={{ color: 'var(--bl-text)' }}>
                <Priv on={privacyBlur} mask="••">{needsReviewCount}</Priv> {needsReviewCount === 1 ? 'entry needs' : 'entries need'} review
              </div>
              <div className="text-[10.5px] truncate" style={{ color: 'var(--bl-text-2)' }}>
                Reclassify payments, move statements &amp; preview Due Next
              </div>
            </div>
          </div>
          <span
            className="px-2.5 py-1 rounded-full text-[11px] font-extrabold shrink-0"
            style={{ backgroundColor: 'var(--bl-warn)', color: '#111827' }}
          >
            Review
          </span>
        </button>
      )}

      {/* Shared segmented view toggle */}
      <div className="bl-seg grid-cols-3" role="tablist" aria-label="Activity view mode">
        {[
          { id: 'statement', label: 'By Statement' },
          { id: 'chrono', label: 'Chronological' },
          { id: 'fees', label: 'Fees & Interest' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={mode === t.id}
            data-testid={`activity-mode-${t.id}`}
            className={mode === t.id ? 'is-active' : ''}
            onClick={() => setMode(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {mode === 'chrono' && renderChronological?.()}

      {mode === 'statement' && (
        <div className="space-y-3" data-testid="activity-by-statement">
          {/* Search + Type + Category + Place Filters */}
          <div className="space-y-2" data-testid="statement-filters">
            <div
              className="flex items-center gap-2 px-3 py-2 rounded-2xl border"
              style={{ backgroundColor: 'var(--bl-surface)', borderColor: 'var(--bl-border)' }}
            >
              <Search size={14} className="shrink-0" style={{ color: 'var(--bl-text-3)' }} />
              <input
                type="text"
                data-testid="statement-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery?.(e.target.value)}
                placeholder="Search statement entries..."
                aria-label="Search statement entries"
                className="flex-1 min-w-0 bg-transparent text-[13px] outline-none"
                style={{ color: 'var(--bl-text)' }}
              />
              {trimmedSearch && (
                <button
                  type="button"
                  onClick={() => setSearchQuery?.('')}
                  aria-label="Clear search"
                  className="p-0.5 rounded-full"
                  style={{ color: 'var(--bl-text-3)' }}
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {[
                { id: 'all', label: 'All' },
                { id: 'purchase', label: 'Purchases' },
                { id: 'payment', label: 'Payments' },
                { id: 'refund', label: 'Refunds' },
                { id: 'fees', label: 'Fees' },
              ].map((t) => {
                const active = typeFilter === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    data-testid={`statement-type-${t.id}`}
                    onClick={() => {
                      if (t.id === 'fees') setMode('fees');
                      else setTypeFilter(t.id);
                    }}
                    className={`bl-pill shrink-0 ${active ? 'is-active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: '11px' }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {placeFilter && (
                <button
                  type="button"
                  data-testid="statement-place-pill"
                  onClick={() => setPlaceFilter?.('')}
                  className="bl-pill is-active shrink-0 inline-flex items-center gap-1"
                  style={{ padding: '4px 9px', fontSize: '11px' }}
                >
                  <MapPin size={10} />
                  <span>{placeFilter}</span>
                  <X size={10} />
                </button>
              )}
              {catPills.map((cat) => {
                const active = activeCat === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCatFilter?.(cat)}
                    className={`bl-pill shrink-0 ${active ? 'is-active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: '11px' }}
                  >
                    {cat === 'All' ? 'All categories' : cat}
                  </button>
                );
              })}
            </div>

            {hasStatementFilter && (
              <div className="flex items-center justify-between gap-2 px-1 text-[11px]" style={{ color: 'var(--bl-text-2)' }}>
                <span>
                  <Priv on={privacyBlur} mask="••">{totalStatementMatches}</Priv> matching {totalStatementMatches === 1 ? 'entry' : 'entries'}
                </span>
                <button
                  type="button"
                  data-testid="statement-clear-filters"
                  onClick={clearStatementFilters}
                  className="font-bold"
                  style={{ color: 'var(--bl-accent)' }}
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>

          {statementGroups.length === 0 ? (
            <div className="bl-card p-6 text-center text-[12.5px]" style={{ color: 'var(--bl-text-3)' }}>
              No credit-card statement entries yet.
            </div>
          ) : filteredStatementGroups.length === 0 ? (
            <div className="bl-card p-6 text-center space-y-2.5" style={{ color: 'var(--bl-text-3)' }}>
              <div className="text-[12.5px]">No statement entries match your filters.</div>
              <button
                type="button"
                onClick={clearStatementFilters}
                className="bl-pill is-active"
                style={{ padding: '5px 12px', fontSize: '11.5px' }}
              >
                Clear filters
              </button>
            </div>
          ) : (
            filteredStatementGroups.map((g) => {
              const dueTotal = g.statement ? Math.max(0, g.statement.totalDue) : 0;
              return (
                <section key={g.key} className="bl-card overflow-hidden">
                  <div
                    className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2"
                    style={{ borderColor: 'var(--bl-border)', backgroundColor: 'var(--bl-surface-2)' }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="text-[13px] font-extrabold">{g.dueLabel}</h3>
                        {g.datesDiffer && g.payByLabel && (
                          <span className="bl-chip bl-chip-warn" data-testid={`stmt-group-payby-${g.statementKey}`}>
                            {g.payByLabel}
                          </span>
                        )}
                        <span className={`bl-chip ${statusChipCls(g.status)}`}>
                          {g.status === 'Locked' && <Lock size={9} />}
                          {g.status}
                        </span>
                      </div>
                      <div className="text-[10.5px] mt-0.5 truncate" style={{ color: 'var(--bl-text-3)' }}>
                        {g.cardName} · {g.periodLabel}
                      </div>
                    </div>
                    {g.statement && (
                      <div className="text-right shrink-0">
                        <div className="bl-num text-[13px] font-extrabold">
                          <Priv on={privacyBlur} mask="••••">{fmtMoney(dueTotal)}</Priv>
                        </div>
                        <div className="text-[10px]" style={{ color: 'var(--bl-text-3)' }}>
                          {g.statement.isOpen ? 'Cycle net' : 'Statement due'}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="divide-y" style={{ borderColor: 'var(--bl-border)' }}>
                    {g.items.map((tx) => {
                      const amtP = billing.toPiasters(tx.origAmount ?? tx.amount);
                      const isCredit = tx.isRefund || tx.isPayment;
                      const isConverted = Boolean(tx.converted);
                      return (
                        <div
                          key={tx.id}
                          className="px-3.5 py-2.5 space-y-1.5"
                          style={{ borderColor: 'var(--bl-border)' }}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => !isViewer && onEditTx?.(tx)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[13px] font-bold truncate" style={{ color: 'var(--bl-text)' }}>
                                  {tx.title}
                                </span>
                                {tx.dueChip && <span className="bl-chip bl-chip-accent">{tx.dueChip}</span>}
                                {tx.payByChip && <span className="bl-chip bl-chip-warn">{tx.payByChip}</span>}
                                {tx.isCashAdvance && <span className="bl-chip bl-chip-danger">Cash advance</span>}
                                {tx.txType === 'fee' && <span className="bl-chip bl-chip-warn">Fee</span>}
                                {tx.txType === 'interest' && <span className="bl-chip bl-chip-warn">Interest</span>}
                                {isConverted && <span className="bl-chip bl-chip-neutral">Converted to EPP</span>}
                              </div>

                              <div className="text-[10.5px] mt-0.5 flex items-center gap-1.5 flex-wrap" style={{ color: 'var(--bl-text-3)' }}>
                                <span>{fmtShortDate(tx.txDate || tx.date)}</span>
                                {tx.isCashAdvance
                                  ? <span>· Cash advance</span>
                                  : (!tx.isNonPurchase && (tx.subCategory || tx.category))
                                    ? <span>· {tx.subCategory || tx.category}</span>
                                    : null}
                                {tx.isRefund && (
                                  <span className="font-semibold" style={{ color: 'var(--bl-ok)' }}>
                                    · Balance credit (not a payment)
                                  </span>
                                )}
                                {tx.isPayment && (
                                  <span className="font-semibold" style={{ color: 'var(--bl-accent)' }}>
                                    · Payment applied
                                  </span>
                                )}
                              </div>
                            </button>

                            <div className="text-right shrink-0">
                              <div
                                className="bl-num text-[13px] font-extrabold"
                                style={{
                                  color: isConverted
                                    ? 'var(--bl-text-3)'
                                    : isCredit
                                      ? 'var(--bl-ok)'
                                      : 'var(--bl-text)',
                                  textDecoration: isConverted ? 'line-through' : 'none',
                                }}
                              >
                                <Priv on={privacyBlur} mask="••••">
                                  {isCredit ? `−${fmtMoney(amtP)}` : fmtMoney(amtP)}
                                </Priv>
                              </div>
                              {!isReadOnly && (
                                <div className="inline-flex items-center gap-1 mt-1">
                                  {onInstallmentsTx && !isCredit && !tx.instPlan && !tx.isFeeOrInterest && (
                                    <button
                                      type="button"
                                      onClick={() => onInstallmentsTx(tx)}
                                      title="Convert to EPP"
                                      aria-label={`Convert ${tx.title} to EPP`}
                                      className="p-1 rounded-lg"
                                      style={{ backgroundColor: 'var(--bl-surface-2)', color: 'var(--bl-accent)' }}
                                    >
                                      <Layers size={11} />
                                    </button>
                                  )}
                                  {isCredit && onOpenReview && (
                                    <button
                                      type="button"
                                      data-testid={`reclassify-tx-${tx.id}`}
                                      onClick={() => onOpenReview({ tab: 'review', entryId: tx.id })}
                                      title="Reclassify refund / payment or move statement"
                                      aria-label={`Reclassify ${tx.title}`}
                                      className="px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 border"
                                      style={{
                                        backgroundColor: 'var(--bl-accent-soft)',
                                        borderColor: 'color-mix(in srgb, var(--bl-accent) 35%, var(--bl-border))',
                                        color: 'var(--bl-accent)',
                                      }}
                                    >
                                      <ArrowLeftRight size={10} />
                                      <span>Reclassify</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onEditTx?.(tx)}
                                    title="Edit"
                                    aria-label={`Edit ${tx.title}`}
                                    className="p-1 rounded-lg"
                                    style={{ backgroundColor: 'var(--bl-surface-2)', color: 'var(--bl-text-2)' }}
                                  >
                                    <Pencil size={11} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteTx?.(tx)}
                                    title="Delete"
                                    aria-label={`Delete ${tx.title}`}
                                    className="p-1 rounded-lg"
                                    style={{ backgroundColor: 'var(--bl-danger-soft)', color: 'var(--bl-danger)' }}
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* 1-tap Needs Review confirmation */}
                          {tx.needsReview && !isReadOnly && (
                            <div
                              className="rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 flex-wrap"
                              style={{ backgroundColor: 'var(--bl-warn-soft)' }}
                              data-testid={`needs-review-${tx.id}`}
                            >
                              <span className="text-[10.5px] font-semibold inline-flex items-center gap-1" style={{ color: 'var(--bl-warn)' }}>
                                <AlertTriangle size={12} />
                                Needs review · counted as balance credit
                              </span>
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  data-testid={`confirm-refund-${tx.id}`}
                                  onClick={() => handleConfirmReview(tx, 'refund')}
                                  className="px-2.5 py-1 rounded-full text-[10.5px] font-bold border"
                                  style={{ backgroundColor: 'var(--bl-surface-solid)', borderColor: 'var(--bl-border-strong)', color: 'var(--bl-text)' }}
                                >
                                  Refund
                                </button>
                                <button
                                  type="button"
                                  data-testid={`confirm-payment-${tx.id}`}
                                  onClick={() => handleConfirmReview(tx, 'payment')}
                                  className="px-2.5 py-1 rounded-full text-[10.5px] font-bold"
                                  style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
                                >
                                  Payment
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {((g.statement?.fees || 0) + (g.statement?.interest || 0)) > 0 && (
                    <button
                      type="button"
                      data-testid={`stmt-fees-link-${g.statementKey}`}
                      onClick={() => setMode('fees')}
                      className="w-full px-3.5 py-2 border-t flex items-center justify-between gap-2 text-left text-[11.5px] font-semibold"
                      style={{
                        borderColor: 'var(--bl-border)',
                        backgroundColor: 'var(--bl-surface-2)',
                        color: 'var(--bl-warn)',
                      }}
                    >
                      <span>Fees &amp; interest · <Priv on={privacyBlur} mask="••••">{fmtMoney((g.statement?.fees || 0) + (g.statement?.interest || 0))}</Priv></span>
                      <span>View ledger →</span>
                    </button>
                  )}
                </section>
              );
            })
          )}
        </div>
      )}

      {mode === 'fees' && (
        <div className="space-y-3" data-testid="activity-fees-ledger">
          <div className="bl-card p-3.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--bl-text-3)' }}>
                Confirmed Fees &amp; Interest
              </div>
              <div className="bl-num text-[20px] font-extrabold mt-0.5">
                <Priv on={privacyBlur} mask="••••">{fmtMoney(feesLedger.totalConfirmedPiasters)}</Priv>
              </div>
            </div>
            {!isReadOnly && (
              <button
                type="button"
                data-testid="add-fee-entry-btn"
                onClick={() => onOpenFeeEntry?.()}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-full text-[12px] font-bold shrink-0"
                style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
              >
                <Plus size={13} />
                <span>Fee / Interest</span>
              </button>
            )}
          </div>

          {/* Predicted recurring fees (visually distinct dashed cards) */}
          {feesLedger.predictedFees.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10.5px] font-bold uppercase tracking-wider px-1" style={{ color: 'var(--bl-text-3)' }}>
                Predicted (display only until confirmed)
              </div>
              {feesLedger.predictedFees.map((pf) => {
                const isAdj = adjustingFeeId === pf.id;
                return (
                  <div key={pf.id} className="bl-card-dashed p-3 space-y-2" data-testid={`predicted-fee-${pf.id}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[13px] font-bold">{pf.description}</span>
                          <span className="bl-chip bl-chip-neutral">
                            <Sparkles size={9} /> Predicted
                          </span>
                        </div>
                        <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--bl-text-3)' }}>
                          {pf.cardName} · {pf.statementKey} · {fmtShortDate(pf.transactionDate)}
                        </div>
                      </div>
                      <div className="bl-num text-[13.5px] font-extrabold shrink-0">
                        <Priv on={privacyBlur} mask="••••">{fmtMoney(pf.amountPiasters)}</Priv>
                      </div>
                    </div>

                    {!isReadOnly && (
                      isAdj ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={adjustAmt}
                            onChange={(e) => setAdjustAmt(e.target.value)}
                            placeholder={privacyBlur ? '••••' : String(billing.fromPiasters(pf.amountPiasters))}
                            className="bl-input bl-num flex-1"
                          />
                          <button
                            type="button"
                            onClick={() => handleConfirmPredicted(pf, adjustAmt || billing.fromPiasters(pf.amountPiasters))}
                            className="px-3 py-2 rounded-xl text-[11.5px] font-bold"
                            style={{ backgroundColor: 'var(--bl-accent)', color: 'var(--bl-accent-fg)' }}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => { setAdjustingFeeId(null); setAdjustAmt(''); }}
                            className="px-2.5 py-2 rounded-xl text-[11.5px] font-semibold border"
                            style={{ borderColor: 'var(--bl-border-strong)', color: 'var(--bl-text-2)' }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            data-testid={`confirm-predicted-${pf.id}`}
                            onClick={() => handleConfirmPredicted(pf)}
                            className="flex-1 py-1.5 rounded-xl text-[11.5px] font-bold inline-flex items-center justify-center gap-1"
                            style={{ backgroundColor: 'var(--bl-ok-soft)', color: 'var(--bl-ok)' }}
                          >
                            <Check size={12} /> Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustingFeeId(pf.id);
                              setAdjustAmt(String(billing.fromPiasters(pf.amountPiasters)));
                            }}
                            className="flex-1 py-1.5 rounded-xl text-[11.5px] font-bold border"
                            style={{ borderColor: 'var(--bl-border-strong)', color: 'var(--bl-text-2)' }}
                          >
                            Adjust
                          </button>
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Confirmed fees & interest */}
          <div className="bl-card overflow-hidden">
            <div className="px-3.5 py-2 border-b text-[10.5px] font-bold uppercase tracking-wider" style={{ borderColor: 'var(--bl-border)', color: 'var(--bl-text-3)' }}>
              Confirmed entries (<Priv on={privacyBlur} mask="••">{feesLedger.confirmedFees.length}</Priv>)
            </div>
            {feesLedger.confirmedFees.length === 0 ? (
              <div className="p-5 text-center text-[12px]" style={{ color: 'var(--bl-text-3)' }}>
                No confirmed fees or interest logged yet.
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--bl-border)' }}>
                {feesLedger.confirmedFees.map((tx) => (
                  <div
                    key={tx.id}
                    data-testid={`fee-ledger-row-${tx.id}`}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => !isViewer && onEditTx?.(tx)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[13px] font-bold truncate">{tx.title}</span>
                        <span className="bl-chip bl-chip-warn">
                          {tx.feeLabel || (tx.txType === 'interest' ? 'Interest charged' : 'Fee')}
                        </span>
                      </div>
                      <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--bl-text-3)' }}>
                        {tx.billingCard?.name || tx.account} · {tx.statementKey} · {fmtShortDate(tx.txDate || tx.date)}
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="bl-num text-[13px] font-extrabold">
                        <Priv on={privacyBlur} mask="••••">{fmtMoney(billing.toPiasters(tx.origAmount ?? tx.amount))}</Priv>
                      </div>
                      {!isReadOnly && (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            data-testid={`edit-fee-${tx.id}`}
                            onClick={() => onEditTx?.(tx)}
                            title="Edit fee"
                            aria-label={`Edit ${tx.title}`}
                            className="p-1 rounded-lg"
                            style={{ backgroundColor: 'var(--bl-surface-2)', color: 'var(--bl-text-2)' }}
                          >
                            <Pencil size={11} />
                          </button>
                          <button
                            type="button"
                            data-testid={`delete-fee-${tx.id}`}
                            onClick={() => onDeleteTx?.(tx)}
                            title="Delete fee"
                            aria-label={`Delete ${tx.title}`}
                            className="p-1 rounded-lg"
                            style={{ backgroundColor: 'var(--bl-danger-soft)', color: 'var(--bl-danger)' }}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
