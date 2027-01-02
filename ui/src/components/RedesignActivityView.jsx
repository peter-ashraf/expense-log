import React, { useEffect, useMemo, useState } from 'react';
import Priv from './Priv';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useIsPresent } from 'motion/react';
import {
  SlotNumberFlow as NumberFlow,
  appToast as toast,
} from '../lib/motionConfig';
import {
  Search,
  X,
  MapPin,
  MapPinOff,
  CheckSquare,
  Square,
  Copy,
  Trash2,
  ArrowRightLeft,
  Tag,
  Calendar,
  Pencil,
  Layers,
  Check,
} from 'lucide-react';
import { formatAmt, getCategoryColor, getDayLabel, getMonthKey } from '../lib/helpers';
import { plainTotal, formatTotal, copyText } from '../lib/copyTotal';
import SlidingHighlight from './SlidingHighlight';
import RedesignSelect from './RedesignSelect';

/**
 * 4 GENUINELY DIFFERENT Activity Toolbars, Lists & Footers:
 * - Daybreak: iOS rounded search + pill chips → Day-grouped inset cards w/ 4px color bar → rounded footer
 * - Atelier:  Underlined search + plain underlined text tabs → Flush hairline register w/ 52px serif day numeral → double-ruled footer
 * - Sage:     Soft 9999px pill search + botanical capsules → Week-grouped 24px cards w/ proportional spend bars → floating pill footer
 * - Slate:    Single-row spreadsheet toolbar w/ Category dropdown → Sticky-header full data <table> → attached totals row
 */
export default function RedesignActivityView({
  concept,
  month,
  account,
  accounts = [],
  categories = { order: [], map: {} },
  entries = [],
  currency = 'EGP',
  searchQuery,
  setSearchQuery,
  catFilter,
  setCatFilter,
  placeFilter,
  setPlaceFilter,
  privacyBlur = false,
  onEditTx,
  onDeleteTx,
  onInstallmentsTx,
  onBulkDelete,
  onBulkMoveAccount,
  onBulkChangeCategory,
  onBulkClearLocation,
  isViewer = false,
  isReadOnly = false,
  billingCtx = null,
  onOpenReview,
}) {
  const isPresent = useIsPresent();
  const [typeFilter, setTypeFilter] = useState('all');
  const [onlyLocation, setOnlyLocation] = useState(false);
  const [allMonths, setAllMonths] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const [bulkSubmenu, setBulkSubmenu] = useState(null);
  const [pendingCat, setPendingCat] = useState(categories.order[0] || '');

  const catPills = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const raw of categories.order || []) {
      const c = String(raw || '').trim();
      if (!c || c.toLowerCase() === 'income' || seen.has(c.toLowerCase())) continue;
      seen.add(c.toLowerCase());
      out.push(c);
    }
    for (const tx of entries || []) {
      if (tx.type === 'income' || tx.isNonPurchase) continue;
      const c = String(tx.category || '').trim();
      if (!c || c.toLowerCase() === 'income' || seen.has(c.toLowerCase())) continue;
      seen.add(c.toLowerCase());
      out.push(c);
    }
    return ['All', ...out];
  }, [categories.order, entries]);
  const catOrder = categories.order || [];

  const matchesFilter = (tx) => {
    if (billingCtx?.billingActive && tx.isFeeOrInterest) return false;
    if (account !== 'all' && tx.account !== account) return false;
    if (typeFilter === 'expense' && tx.type !== 'expense') return false;
    if (typeFilter === 'income') {
      if (tx.type !== 'income') return false;
      if (
        tx.inflowKind === 'cardPayment' ||
        tx.inflowKind === 'refund' ||
        tx.isPayment ||
        tx.isRefund ||
        tx.isCardEntry ||
        tx.needsReview
      ) {
        return false;
      }
    }
    if (onlyLocation && !tx.locationRaw) return false;
    if (placeFilter) {
      const target = placeFilter.toLowerCase();
      if (!(tx.place || '').toLowerCase().includes(target)) return false;
    }
    if (catFilter !== 'All' && (tx.isNonPurchase || tx.category !== catFilter)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const hay = `${tx.title} ${tx.seller || ''} ${tx.category} ${tx.displayCategory || ''} ${tx.subCategory || ''} ${
        tx.place || ''
      } ${tx.note || ''} ${tx.amount}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  const { allFiltered, currentGrouped, earlierMatches, allVisibleIds, filteredNet, filteredCount } = useMemo(() => {
    const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date));
    const current = [];
    const earlier = [];

    for (const tx of sorted) {
      if (!matchesFilter(tx)) continue;
      const mKey = getMonthKey(tx.date);
      if (mKey === month) current.push(tx);
      else if (allMonths || searchQuery.trim().length > 0 || placeFilter) earlier.push(tx);
    }

    const groupByDay = (list) => {
      const groups = [];
      const map = new Map();
      for (const tx of list) {
        if (!map.has(tx.date)) {
          const g = { date: tx.date, items: [], net: 0 };
          map.set(tx.date, g);
          groups.push(g);
        }
        const g = map.get(tx.date);
        g.items.push(tx);
        g.net += tx.type === 'income' ? tx.amount : -tx.amount;
      }
      return groups;
    };

    const combined = [...current, ...earlier];
    let net = 0;
    for (const tx of combined) net += tx.type === 'income' ? tx.amount : -tx.amount;

    return {
      allFiltered: combined,
      currentGrouped: groupByDay(current),
      earlierMatches: groupByDay(earlier),
      allVisibleIds: combined.map((t) => t.id),
      filteredNet: Math.round(net * 100) / 100,
      filteredCount: combined.length,
    };
  }, [entries, month, account, typeFilter, onlyLocation, placeFilter, catFilter, searchQuery, allMonths]);

  const hasActiveFilter =
    typeFilter !== 'all' ||
    onlyLocation ||
    Boolean(placeFilter) ||
    catFilter !== 'All' ||
    searchQuery.trim().length > 0;

  const clearFilters = () => {
    setTypeFilter('all');
    setOnlyLocation(false);
    setPlaceFilter('');
    setCatFilter('All');
    setSearchQuery('');
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const selectedNet = useMemo(() => {
    const set = new Set(selectedIds);
    let net = 0;
    for (const tx of entries) {
      if (set.has(tx.id)) net += tx.type === 'income' ? tx.amount : -tx.amount;
    }
    return Math.round(net * 100) / 100;
  }, [entries, selectedIds]);

  const copySelectedTotal = async () => {
    const ok = await copyText(plainTotal(selectedNet));
    if (ok) toast.success(`Copied total ${formatTotal(selectedNet, currency)}`);
    else toast.error('Could not copy the total');
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds([]);
    setBulkSubmenu(null);
  };

  useEffect(() => {
    if (!selectMode) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') exitSelectMode(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectMode]);

  const canInstallmentTx = (tx) => {
    if (isViewer || selectMode || !onInstallmentsTx || tx.type === 'income' || tx.isNonPurchase || tx.instPlan) return false;
    const acc = accounts.find((a) => a.name === tx.account);
    return Boolean(acc) && acc.type !== 'cash';
  };

  const renderSelectBox = (tx) =>
    selectMode && (
      <span
        className="w-5 h-5 rounded-md border inline-flex items-center justify-center shrink-0"
        style={{
          backgroundColor: selectedSet.has(tx.id) ? 'var(--tt-accent)' : 'transparent',
          borderColor: selectedSet.has(tx.id) ? 'var(--tt-accent)' : 'var(--tt-border-strong)',
          color: 'var(--tt-accent-fg)',
        }}
      >
        {selectedSet.has(tx.id) && <Check size={12} strokeWidth={3} />}
      </span>
    );

  const canReclassifyTx = (tx) => {
    if (!billingCtx?.billingActive || isReadOnly || !onOpenReview || tx.type !== 'income') return false;
    const accKey = String(tx.account || '').toLowerCase();
    return (billingCtx.cards || []).some((c) => String(c.accountName || c.name || '').toLowerCase() === accKey);
  };

  const renderRowActions = (tx) =>
    !isViewer && !selectMode && (
      <div className="inline-flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
        {canReclassifyTx(tx) && (
          <button
            type="button"
            data-testid={`reclassify-chrono-${tx.id}`}
            title="Reclassify refund / payment"
            aria-label={`Reclassify ${tx.title}`}
            onClick={() => onOpenReview({ tab: 'review', entryId: tx.id })}
            className="px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 border mr-0.5"
            style={{
              backgroundColor: 'var(--bl-accent-soft, var(--tt-accent-soft))',
              borderColor: 'color-mix(in srgb, var(--bl-accent, var(--tt-accent)) 35%, var(--tt-border))',
              color: 'var(--bl-accent, var(--tt-accent))',
            }}
          >
            <ArrowRightLeft size={10} />
            <span>Reclassify</span>
          </button>
        )}
        {canInstallmentTx(tx) && (
          <button type="button" className="tt-entry-act" title="Installments" aria-label={`Installments for ${tx.title}`} onClick={() => onInstallmentsTx(tx)}>
            <Layers size={12} />
          </button>
        )}
        <button type="button" className="tt-entry-act" title="Edit" aria-label={`Edit ${tx.title}`} onClick={() => onEditTx?.(tx)}>
          <Pencil size={12} />
        </button>
        <button type="button" className="tt-entry-act del" title="Delete" aria-label={`Delete ${tx.title}`} onClick={() => onDeleteTx?.(tx)}>
          <Trash2 size={12} />
        </button>
      </div>
    );

  const handleRowTap = (tx) => {
    if (selectMode) toggleSelect(tx.id);
    else if (!isViewer) onEditTx?.(tx);
  };

  // ============================================================================
  // 1. DAYBREAK — iOS Rounded Search + Pills → Inset Color-Bar Cards
  // ============================================================================
  const renderDaybreak = () => (
    <>
      <div className="space-y-2">
        <div className="tt-search-bar flex items-center gap-2">
          <Search size={15} style={{ color: 'var(--tt-text-3)' }} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search seller, place, note, ${currency}…`}
            className="flex-1 bg-transparent outline-none text-[14px]"
            style={{ color: 'var(--tt-text)' }}
          />
          {searchQuery && (
            <button type="button" onClick={() => setSearchQuery('')} className="w-6 h-6 rounded-full inline-flex items-center justify-center" style={{ backgroundColor: 'var(--tt-surface-2)', color: 'var(--tt-text-2)' }}>
              <X size={13} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="tt-ts-controls flex-1 min-w-0">
            {[{ id: 'all', label: 'All' }, { id: 'expense', label: 'Expenses' }, { id: 'income', label: 'Income' }].map((item) => (
              <button key={item.id} type="button" onClick={() => setTypeFilter(item.id)} className={`tt-chip-btn ${typeFilter === item.id ? 'active' : ''}`}>
                {item.label}
              </button>
            ))}
            <button type="button" onClick={() => setOnlyLocation((v) => !v)} className={`tt-chip-btn ${onlyLocation ? 'active' : ''}`}>
              <MapPin size={12} /> <span>Location</span>
            </button>
            <button type="button" onClick={() => setAllMonths((v) => !v)} className={`tt-chip-btn ${allMonths ? 'active' : ''}`}>
              <Calendar size={12} /> <span>All Months</span>
            </button>
          </div>
          <button type="button" onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))} className={`tt-chip-btn shrink-0 ${selectMode ? 'active' : ''}`}>
            <CheckSquare size={12} /> <span>{selectMode ? 'Done' : 'Select'}</span>
          </button>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {placeFilter && (
            <button type="button" onClick={() => setPlaceFilter('')} className="tt-chip-btn active">
              <MapPin size={11} /> <span>{placeFilter}</span> <X size={11} />
            </button>
          )}
          <SlidingHighlight activeKey={catFilter} className="flex items-center gap-1.5 w-max" pillClassName="rounded-full" pillStyle={{ backgroundColor: 'var(--tt-accent)' }}>
            {catPills.map((cat) => (
              <button
                key={cat}
                type="button"
                data-hl={cat}
                onClick={() => setCatFilter(cat)}
                className="relative px-3 py-1 text-[11.5px] font-semibold rounded-full shrink-0 z-10 transition-colors"
                style={{ color: catFilter === cat ? 'var(--tt-accent-fg)' : 'var(--tt-text-2)', backgroundColor: catFilter === cat ? 'transparent' : 'var(--tt-surface-2)' }}
              >
                {cat === 'All' ? 'All categories' : cat}
              </button>
            ))}
          </SlidingHighlight>
        </div>
      </div>

      {allFiltered.length === 0 ? (
        <div className="tt-card p-8 text-center">
          <div className="text-[14px] font-bold">No matching transactions</div>
          <div className="text-[12px] mt-1" style={{ color: 'var(--tt-text-3)' }}>Try clearing a filter.</div>
        </div>
      ) : (
        <div className="space-y-4">
          {[...currentGrouped, ...earlierMatches].map((group) => (
            <div key={group.date} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[12px] font-bold" style={{ color: 'var(--tt-text-2)' }}>{getDayLabel(group.date)}</span>
                <span className="text-[11.5px] font-bold tt-mono" style={{ color: group.net >= 0 ? 'var(--tt-ok)' : 'var(--tt-text-3)' }}>
                  <Priv on={privacyBlur} mask="••••">{group.net >= 0 ? '+' : ''}{Math.round(group.net).toLocaleString('en-US')} {currency}</Priv>
                </span>
              </div>
              <div className="tt-ts-db-list">
                {group.items.map((tx) => {
                  const barColor = tx.isCashAdvance ? 'var(--tt-danger)' : tx.type === 'income' ? 'var(--tt-ok)' : getCategoryColor(tx.category, catOrder);
                  const catLabel = tx.displayCategory || tx.category;
                  return (
                    <div
                      key={tx.id}
                      onClick={() => handleRowTap(tx)}
                      className="tt-ts-db-card cursor-pointer"
                      style={selectedSet.has(tx.id) ? { borderColor: 'var(--tt-accent)', background: 'var(--tt-accent-soft)' } : undefined}
                    >
                      <div className="tt-ts-bar" style={{ background: barColor }} />
                      <div className="flex-1 min-w-0 flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {renderSelectBox(tx)}
                            <strong className="text-[13.5px] truncate">{tx.title}</strong>
                            {catLabel && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ background: 'var(--tt-surface-2)', color: 'var(--tt-text-2)' }}>{catLabel}</span>
                            )}
                          </div>
                          {renderRowActions(tx)}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11.5px] truncate" style={{ color: 'var(--tt-text-3)' }}>
                            {tx.account}{!tx.isNonPurchase && tx.subCategory && tx.subCategory !== tx.category ? ` · ${tx.subCategory}` : ''}{tx.place ? ` · ${tx.place}` : ''}
                          </span>
                          <strong className={`tt-mono text-[14px] shrink-0 ${tx.type === 'income' ? 'tt-pos' : ''}`}>
                            <Priv on={privacyBlur} mask="••••">{tx.type === 'income' ? '+' : '−'}{formatAmt(tx.origAmount ?? tx.amount)} {currency}</Priv>
                          </strong>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="tt-ts-footer">
        <div>
          <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--tt-text-3)' }}>
            {hasActiveFilter ? 'Filtered' : 'Period'} Total · <Priv on={privacyBlur} mask="••">{filteredCount}</Priv> entries
          </div>
          {hasActiveFilter && <button type="button" onClick={clearFilters} className="text-[11px] font-bold underline" style={{ color: 'var(--tt-accent)' }}>Clear filters</button>}
        </div>
        <div className={`tt-mono text-[18px] font-extrabold ${filteredNet >= 0 ? 'tt-pos' : ''}`}>
          <Priv on={privacyBlur} mask="••••">{filteredNet >= 0 ? '+' : ''}<NumberFlow value={filteredNet} format={{ maximumFractionDigits: 2 }} /> <span className="text-[11px]" style={{ color: 'var(--tt-text-3)' }}>{currency}</span></Priv>
        </div>
      </div>
    </>
  );

  // ============================================================================
  // 2. ATELIER — Underlined Broadsheet Toolbar + Flush Hairline Register + Double-Ruled Total
  // ============================================================================
  const renderAtelier = () => (
    <div className="tt-at-broadsheet space-y-4">
      <div className="space-y-3">
        <div className="flex items-center gap-2 pb-1.5 border-b" style={{ borderColor: 'var(--tt-text)' }}>
          <Search size={15} style={{ color: 'var(--tt-text-3)' }} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search the register (${currency}, seller, place)…`}
            className="flex-1 bg-transparent outline-none text-[14.5px] tt-serif"
            style={{ color: 'var(--tt-text)' }}
          />
          {searchQuery && <button type="button" onClick={() => setSearchQuery('')} className="text-[11px] underline" style={{ color: 'var(--tt-text-3)' }}>Clear</button>}
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="tt-at-tabs" style={{ borderBottom: 0 }}>
            {[{ id: 'all', label: 'All Entries' }, { id: 'expense', label: 'Outflow' }, { id: 'income', label: 'Inflow' }].map((item) => (
              <button key={item.id} type="button" onClick={() => setTypeFilter(item.id)} className={`tt-at-tab ${typeFilter === item.id ? 'active' : ''}`}>
                {item.label}
              </button>
            ))}
            <button type="button" onClick={() => setOnlyLocation((v) => !v)} className={`tt-at-tab ${onlyLocation ? 'active' : ''}`}>Located</button>
            <button type="button" onClick={() => setAllMonths((v) => !v)} className={`tt-at-tab ${allMonths ? 'active' : ''}`}>Archive</button>
          </div>
          <button type="button" onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))} className={`tt-at-tab ${selectMode ? 'active' : ''}`}>
            {selectMode ? 'Done' : 'Select'}
          </button>
        </div>

        <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-1 border-b" style={{ borderColor: 'var(--tt-divider)' }}>
          {catPills.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className="text-[11.5px] font-semibold whitespace-nowrap pb-1 border-b-2 transition-colors"
              style={{
                borderColor: catFilter === cat ? 'var(--tt-accent)' : 'transparent',
                color: catFilter === cat ? 'var(--tt-accent)' : 'var(--tt-text-3)',
              }}
            >
              {cat === 'All' ? 'All categories' : cat}
            </button>
          ))}
        </div>
      </div>

      {allFiltered.length === 0 ? (
        <div className="py-10 text-center tt-serif text-[16px]" style={{ color: 'var(--tt-text-3)' }}>No matching ledger entries.</div>
      ) : (
        <div className="tt-ts-at-wrap">
          {allFiltered.map((tx) => {
            const d = new Date(`${tx.date}T00:00:00`);
            const dayNum = Number.isNaN(d.getTime()) ? tx.date.slice(8, 10) : String(d.getDate());
            const dow = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { weekday: 'short' });
            return (
              <div
                key={tx.id}
                onClick={() => handleRowTap(tx)}
                className="tt-ts-at-row cursor-pointer"
                style={{ gridTemplateColumns: '52px minmax(0, 1fr) auto', background: selectedSet.has(tx.id) ? 'var(--tt-accent-soft)' : undefined }}
              >
                <div className="tt-ts-at-date">
                  {selectMode ? renderSelectBox(tx) : (
                    <>
                      <div className="tt-ts-at-day" style={{ fontSize: 22 }}>{dayNum}</div>
                      <div className="tt-ts-at-dow">{dow}</div>
                    </>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold truncate">{tx.title}</div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--tt-text-3)' }}>
                    {tx.displayCategory || tx.category} · {tx.account}{tx.place ? ` · ${tx.place}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <strong className={`tt-serif text-[16px] font-semibold ${tx.type === 'income' ? 'tt-pos' : ''}`}>
                    <Priv on={privacyBlur} mask="••••">{tx.type === 'income' ? '+' : '−'}{formatAmt(tx.origAmount ?? tx.amount)}</Priv>
                  </strong>
                  {renderRowActions(tx)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Double-Ruled Accounting Total Footer */}
      <div className="tt-at-double-foot">
        <div>
          <span className="text-[10.5px] font-bold uppercase tracking-[0.12em]" style={{ color: 'var(--tt-text-3)' }}>
            Register Net (<Priv on={privacyBlur} mask="••">{filteredCount}</Priv> entries)
          </span>
          {hasActiveFilter && <button type="button" onClick={clearFilters} className="ml-3 text-[11px] underline" style={{ color: 'var(--tt-accent)' }}>Clear</button>}
        </div>
        <div className={`tt-serif text-[22px] font-semibold ${filteredNet >= 0 ? 'tt-pos' : ''}`}>
          <Priv on={privacyBlur} mask="••••">{filteredNet >= 0 ? '+' : ''}{formatAmt(filteredNet)} {currency}</Priv>
        </div>
      </div>
    </div>
  );

  // ============================================================================
  // 3. SAGE — Soft Pill Search → Week-Grouped 24px Cards w/ Proportional Bars
  // ============================================================================
  const renderSage = () => {
    const groups = new Map();
    allFiltered.forEach((tx) => {
      const d = new Date(`${tx.date}T00:00:00`);
      const weekStart = new Date(d);
      weekStart.setDate(d.getDate() - d.getDay());
      const key = Number.isNaN(weekStart.getTime()) ? 'Entries' : `Week of ${weekStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
      if (!groups.has(key)) groups.set(key, { items: [], net: 0 });
      const g = groups.get(key);
      g.items.push(tx);
      g.net += tx.type === 'income' ? tx.amount : -tx.amount;
    });

    return (
      <div className="space-y-3.5">
        <div className="tt-search-bar flex items-center gap-2" style={{ borderRadius: 9999, paddingLeft: 16, paddingRight: 12 }}>
          <Search size={15} style={{ color: 'var(--tt-accent)' }} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Find an entry, merchant, or place…"
            className="flex-1 bg-transparent outline-none text-[14px]"
            style={{ color: 'var(--tt-text)' }}
          />
          {searchQuery && <button type="button" onClick={() => setSearchQuery('')} className="w-6 h-6 rounded-full inline-flex items-center justify-center" style={{ backgroundColor: 'var(--tt-surface-2)' }}><X size={13} /></button>}
        </div>

        <div className="flex items-center gap-2">
          <div className="tt-ts-controls flex-1 min-w-0">
            {[{ id: 'all', label: 'All' }, { id: 'expense', label: 'Expenses' }, { id: 'income', label: 'Income' }].map((item) => (
              <button key={item.id} type="button" onClick={() => setTypeFilter(item.id)} className={`tt-chip-btn ${typeFilter === item.id ? 'active' : ''}`} style={{ borderRadius: 9999 }}>
                {item.label}
              </button>
            ))}
            <button type="button" onClick={() => setOnlyLocation((v) => !v)} className={`tt-chip-btn ${onlyLocation ? 'active' : ''}`} style={{ borderRadius: 9999 }}>
              <MapPin size={12} /> <span>Places</span>
            </button>
            <button type="button" onClick={() => setAllMonths((v) => !v)} className={`tt-chip-btn ${allMonths ? 'active' : ''}`} style={{ borderRadius: 9999 }}>
              <Calendar size={12} /> <span>All</span>
            </button>
          </div>
          <button type="button" onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))} className={`tt-chip-btn shrink-0 ${selectMode ? 'active' : ''}`} style={{ borderRadius: 9999 }}>
            <CheckSquare size={12} /> <span>{selectMode ? 'Done' : 'Select'}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {placeFilter && (
            <button type="button" onClick={() => setPlaceFilter('')} className="tt-chip-btn active" style={{ borderRadius: 9999 }}>
              <MapPin size={11} /> <span>{placeFilter}</span> <X size={11} />
            </button>
          )}
          {catPills.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCatFilter(cat)}
              className={`tt-chip-btn shrink-0 ${catFilter === cat ? 'active' : ''}`}
              style={{ borderRadius: 9999 }}
            >
              {cat === 'All' ? 'All categories' : cat}
            </button>
          ))}
        </div>

        {allFiltered.length === 0 ? (
          <div className="tt-ts-sg-card p-8 text-center text-[13px]" style={{ color: 'var(--tt-text-3)' }}>No entries match your filters.</div>
        ) : (
          Array.from(groups.entries()).map(([label, g]) => {
            const maxAmt = Math.max(1, ...g.items.map((x) => x.origAmount ?? x.amount));
            return (
              <div key={label} className="tt-ts-sg-group">
                <div className="flex items-center justify-between px-2 pb-1.5">
                  <span className="tt-ts-sg-head" style={{ padding: 0 }}>{label} · <Priv on={privacyBlur} mask="••">{g.items.length}</Priv></span>
                  <span className={`tt-mono text-[11.5px] font-bold ${g.net >= 0 ? 'tt-pos' : ''}`} style={{ color: g.net < 0 ? 'var(--tt-text-3)' : undefined }}>
                    <Priv on={privacyBlur} mask="••••">{g.net >= 0 ? '+' : ''}{Math.round(g.net).toLocaleString('en-US')} {currency}</Priv>
                  </span>
                </div>
                <div className="tt-ts-sg-card">
                  {g.items.map((tx) => {
                    const pct = Math.max(6, Math.round(((tx.origAmount ?? tx.amount) / maxAmt) * 100));
                    const color = tx.isCashAdvance ? 'var(--tt-danger)' : tx.type === 'income' ? 'var(--tt-ok)' : getCategoryColor(tx.category, catOrder);
                    const catLabel = tx.displayCategory || tx.category;
                    return (
                      <div key={tx.id} onClick={() => handleRowTap(tx)} className="tt-ts-sg-row cursor-pointer" style={selectedSet.has(tx.id) ? { background: 'var(--tt-accent-soft)' } : undefined}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {renderSelectBox(tx)}
                            <strong className="text-[13.5px] truncate">{tx.title}</strong>
                            {catLabel && (
                              <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ backgroundColor: 'var(--tt-surface-2)', color }}>{catLabel}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <strong className={`tt-mono text-[13.5px] ${tx.type === 'income' ? 'tt-pos' : ''}`}>
                              <Priv on={privacyBlur} mask="••••">{tx.type === 'income' ? '+' : '−'}{formatAmt(tx.origAmount ?? tx.amount)}</Priv>
                            </strong>
                            {renderRowActions(tx)}
                          </div>
                        </div>
                        <div className="tt-ts-sg-dur-track">
                          <div className="tt-ts-sg-dur-fill" style={privacyBlur ? { width: '50%', background: 'var(--tt-border-strong)', opacity: 0.45 } : { width: `${pct}%`, background: color }} />
                        </div>
                        <div className="flex justify-between text-[11px] tt-mono" style={{ color: 'var(--tt-text-3)' }}>
                          <span>{tx.date.slice(5)} · {tx.account}</span>
                          {tx.place && <span className="truncate max-w-[160px]">{tx.place}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}

        <div className="tt-ts-footer" style={{ borderRadius: 9999, paddingLeft: 20, paddingRight: 20 }}>
          <span className="text-[12px] font-bold" style={{ color: 'var(--tt-text-2)' }}><Priv on={privacyBlur} mask="••">{filteredCount}</Priv> entries</span>
          <strong className={`tt-mono text-[17px] ${filteredNet >= 0 ? 'tt-pos' : ''}`}>
            <Priv on={privacyBlur} mask="••••">{filteredNet >= 0 ? '+' : ''}{formatAmt(filteredNet)} {currency}</Priv>
          </strong>
        </div>
      </div>
    );
  };

  // ============================================================================
  // 4. SLATE — Dense Spreadsheet Toolbar (w/ Category Dropdown) + Sticky <table> + Totals Row
  // ============================================================================
  const renderSlate = () => (
    <div className="space-y-2.5">
      <div className="tt-sl-toolbar">
        <div className="tt-search-bar flex items-center gap-2 flex-1 min-w-[180px]" style={{ borderRadius: 8 }}>
          <Search size={14} style={{ color: 'var(--tt-text-3)' }} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter merchant, note, amount…"
            className="flex-1 bg-transparent outline-none text-[13px] tt-mono"
            style={{ color: 'var(--tt-text)' }}
          />
          {searchQuery && <button type="button" onClick={() => setSearchQuery('')} className="tt-entry-act"><X size={13} /></button>}
        </div>

        <div className="w-[156px] shrink-0">
          <RedesignSelect
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            ariaLabel="Filter by category"
            options={catPills.map((c) => ({ value: c, label: c === 'All' ? 'All Categories' : c }))}
          />
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {[{ id: 'all', label: 'ALL' }, { id: 'expense', label: 'EXP' }, { id: 'income', label: 'INC' }].map((item) => (
            <button key={item.id} type="button" onClick={() => setTypeFilter(item.id)} className={`tt-sl-tab ${typeFilter === item.id ? 'active' : ''}`}>
              {item.label}
            </button>
          ))}
          <button type="button" onClick={() => setOnlyLocation((v) => !v)} className={`tt-sl-tab ${onlyLocation ? 'active' : ''}`}>LOC</button>
          <button type="button" onClick={() => setAllMonths((v) => !v)} className={`tt-sl-tab ${allMonths ? 'active' : ''}`}>ALL MO</button>
          <button type="button" onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))} className={`tt-sl-tab ${selectMode ? 'active' : ''}`}>
            {selectMode ? 'DONE' : 'SELECT'}
          </button>
        </div>
      </div>

      <div className="tt-ts-sl-wrap">
        <table className="tt-ts-sl-table">
          <thead>
            <tr>
              {selectMode && <th style={{ width: 32 }} />}
              <th>Date</th>
              <th>Merchant</th>
              <th>Category</th>
              <th>Account</th>
              <th>Place</th>
              <th style={{ textAlign: 'right' }}>Amount</th>
              {!isViewer && !selectMode && <th style={{ textAlign: 'right' }}>Act</th>}
            </tr>
          </thead>
          <tbody>
            {allFiltered.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-center py-8 tt-mono" style={{ color: 'var(--tt-text-3)' }}>
                  0 ROWS MATCHING FILTER
                </td>
              </tr>
            ) : (
              allFiltered.map((tx) => (
                <tr key={tx.id} onClick={() => handleRowTap(tx)} className="cursor-pointer" style={selectedSet.has(tx.id) ? { background: 'var(--tt-accent-soft)' } : undefined}>
                  {selectMode && <td>{renderSelectBox(tx)}</td>}
                  <td className="tt-mono whitespace-nowrap" style={{ fontSize: 11.5, fontWeight: 700 }}>{tx.date}</td>
                  <td className="font-semibold max-w-[180px] truncate">{tx.title}</td>
                  <td style={{ fontSize: 11.5, color: tx.isCashAdvance ? 'var(--tt-danger)' : getCategoryColor(tx.category, catOrder), fontWeight: 700, whiteSpace: 'nowrap' }}>{tx.displayCategory || tx.category}</td>
                  <td className="text-[11.5px] whitespace-nowrap" style={{ color: 'var(--tt-text-2)' }}>{tx.account}</td>
                  <td className="text-[11px] max-w-[120px] truncate" style={{ color: 'var(--tt-text-3)' }}>{tx.place || '—'}</td>
                  <td className={`tt-mono font-bold whitespace-nowrap ${tx.type === 'income' ? 'tt-pos' : ''}`} style={{ textAlign: 'right' }}>
                    <Priv on={privacyBlur} mask="••••">{tx.type === 'income' ? '+' : '−'}{formatAmt(tx.origAmount ?? tx.amount)}</Priv>
                  </td>
                  {!isViewer && !selectMode && <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{renderRowActions(tx)}</td>}
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr style={{ backgroundColor: 'var(--tt-surface-2)' }}>
              <td colSpan={selectMode ? 6 : 5} className="tt-mono text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--tt-text-3)' }}>
                ROWS: <Priv on={privacyBlur} mask="••">{filteredCount}</Priv>{hasActiveFilter ? ' · FILTERED' : ''}
                {hasActiveFilter && <button type="button" onClick={clearFilters} className="ml-3 underline" style={{ color: 'var(--tt-accent)' }}>RESET</button>}
              </td>
              <td colSpan={!isViewer && !selectMode ? 2 : 1} className={`tt-mono text-[13px] font-extrabold whitespace-nowrap ${filteredNet >= 0 ? 'tt-pos' : ''}`} style={{ textAlign: 'right' }}>
                NET: <Priv on={privacyBlur} mask="••••">{filteredNet >= 0 ? '+' : ''}{formatAmt(filteredNet)} {currency}</Priv>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );

  return (
    <div className={`tt-screen-inner px-4 pt-2 space-y-3 ${selectMode ? 'pb-48 has-floating-bar' : 'pb-32'}`}>
      {concept === 'slate'
        ? renderSlate()
        : concept === 'atelier'
          ? renderAtelier()
          : concept === 'sage'
            ? renderSage()
            : renderDaybreak()}

      {/* Multi-Select Floating Bar */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isPresent && selectMode && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 20 }}
                transition={{ duration: 0.18 }}
                className="absolute inset-x-3 max-w-[520px] mx-auto z-30 rounded-2xl border p-3 shadow-2xl space-y-2.5"
                style={{
                  bottom: 'calc(5.8rem + var(--safe-b, env(safe-area-inset-bottom, 0px)))',
                  backgroundColor: 'var(--tt-surface)',
                  borderColor: 'var(--tt-border-strong)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={exitSelectMode} aria-label="Cancel selection" className="tt-icon-btn"><X size={15} /></button>
                  <div className="text-[12.5px] font-bold flex-1 min-w-0 truncate">
                    {selectedIds.length} selected ·{' '}
                    <span className="tt-mono" style={{ color: 'var(--tt-accent)' }}>
                      <Priv on={privacyBlur} mask="••••">{selectedNet >= 0 ? '+' : ''}<NumberFlow value={selectedNet} format={{ maximumFractionDigits: 2 }} /> {currency}</Priv>
                    </span>
                  </div>
                  <button type="button" onClick={copySelectedTotal} disabled={selectedIds.length === 0} aria-label="Copy total" className="tt-icon-btn disabled:opacity-40"><Copy size={15} /></button>
                  <button type="button" onClick={() => setSelectedIds(selectedIds.length === allVisibleIds.length ? [] : allVisibleIds)} aria-label="Select all" className="tt-icon-btn">
                    {selectedIds.length === allVisibleIds.length ? <Square size={15} /> : <CheckSquare size={15} />}
                  </button>
                </div>

                {!isViewer && bulkSubmenu === 'account' && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {accounts.map((acc) => (
                      <button key={acc.name} type="button" disabled={selectedIds.length === 0} onClick={() => { onBulkMoveAccount(selectedIds, acc.name); exitSelectMode(); }} className="tt-chip-btn">
                        → {acc.name}
                      </button>
                    ))}
                  </div>
                )}

                {!isViewer && bulkSubmenu === 'category' && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex flex-wrap gap-1.5">
                      {categories.order.map((cat) => (
                        <button key={cat} type="button" onClick={() => setPendingCat(cat)} className={`tt-chip-btn ${pendingCat === cat ? 'active' : ''}`}>{cat}</button>
                      ))}
                    </div>
                    {pendingCat && (categories.map[pendingCat] || []).length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {(categories.map[pendingCat] || []).map((sub) => (
                          <button key={sub} type="button" disabled={selectedIds.length === 0} onClick={() => { onBulkChangeCategory(selectedIds, pendingCat, sub); exitSelectMode(); }} className="tt-chip-btn active">{sub}</button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {!isViewer && (
                  <div className="grid grid-cols-4 gap-1.5">
                    <button type="button" disabled={selectedIds.length === 0 || accounts.length < 2} onClick={() => setBulkSubmenu((s) => (s === 'account' ? null : 'account'))} className="tt-btn tt-btn--secondary tt-btn--sm"><ArrowRightLeft size={14} /> <span>Move</span></button>
                    <button type="button" disabled={selectedIds.length === 0} onClick={() => { if (!pendingCat && categories.order.length) setPendingCat(categories.order[0]); setBulkSubmenu((s) => (s === 'category' ? null : 'category')); }} className="tt-btn tt-btn--secondary tt-btn--sm"><Tag size={14} /> <span>Cat</span></button>
                    <button type="button" data-testid="bulk-clear-location" disabled={!entries.some((tx) => selectedSet.has(tx.id) && tx.locationRaw)} onClick={() => { onBulkClearLocation?.(selectedIds); exitSelectMode(); }} className="tt-btn tt-btn--secondary tt-btn--sm" title="Remove location from selected"><MapPinOff size={14} /> <span>Loc</span></button>
                    <button type="button" disabled={selectedIds.length === 0} onClick={() => { onBulkDelete(selectedIds); exitSelectMode(); }} className="tt-btn tt-btn--danger tt-btn--sm"><Trash2 size={14} /> <span>Del</span></button>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.getElementById('phone-stage') || document.body
        )}
    </div>
  );
}
