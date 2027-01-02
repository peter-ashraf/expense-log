import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import Priv from './Priv';
import {
  SlotNumberFlow as NumberFlow,
  scaleDur,
  scaleSpring,
  useAnimSpeed,
} from '../lib/motionConfig';
import { MapPin, ArrowRight, Sparkles, Store } from 'lucide-react';
import { formatAmt, formatEGP, getCategoryColor } from '../lib/helpers';
import { computeAllTime, computeInsights, inst, scopedMonth, topMerchants, util, weeklySeries } from '../lib/bridge';
import SlidingHighlight from './SlidingHighlight';

/**
 * 4 GENUINELY DIFFERENT Insights Architectures:
 * - Daybreak: Donut + 2×2 iOS Metric Tiles Split → Rounded Trend Bars → Places, Merchants, Insights
 * - Atelier:  Numbered Editorial Summary Strip → Stacked Horizontal Ribbon (no donut!) → Numbered Index → Pull-Quote Insights
 * - Sage:     Unified Sanctuary KPI Card (Savings Capsule + Pills) → Organic Category Capsules → Full-Pill Bars
 * - Slate:    Bordered 4-Col Monospace Strip → 2×2 Console Grid (Category Matrix Table | Gridline Bars | Merchants Table | Log Diagnostics)
 */
function filterPurchaseScoped(scopedObj, ledgerMeta, accounts = []) {
  if (!scopedObj) return scopedObj;
  const accTypeByName = new Map((accounts || []).map((a) => [String(a.name || '').toLowerCase(), a.type || '']));
  const entries = (scopedObj.entries || [])
    .filter((e) => {
      if (e.type !== 'Expense') return true;
      const metaType = ledgerMeta?.[e.id]?.txType;
      if (metaType === 'fee' || metaType === 'interest' || metaType === 'cashAdvance') return false;
      if (/-fee$|-settle$/.test(String(e.id || ''))) return false;
      if (!e.category) return false;
      return true;
    })
    .map((e) => {
      if (e.type !== 'Income') return e;
      return {
        ...e,
        _inflowKind: inst.classifyInflow(e, {
          accountType: accTypeByName.get(String(e.account || '').toLowerCase()) || '',
          meta: ledgerMeta?.[e.id] || null,
        }),
      };
    });
  const spent = Math.round(
    entries
      .filter((e) => e.type === 'Expense')
      .reduce((s, e) => s + (e.converted ? 0 : (Number(e.amount) || 0)), 0) * 100
  ) / 100;
  return { ...scopedObj, entries, spent };
}

export default function RedesignInsightsView({
  concept,
  viewData,
  month,
  months = [],
  account,
  allEntries = [],
  monthEntries = [],
  catOrder = [],
  monthlyBudget = 0,
  currency = 'EGP',
  privacyBlur = false,
  onNavigateActivity,
  billingCtx = null,
}) {
  const [selectedCat, setSelectedCat] = useState(null);
  const [trendMode, setTrendMode] = useState('7d');
  const [selectedBarIdx, setSelectedBarIdx] = useState(null);
  const [insightScope, setInsightScope] = useState('month');
  const { speedNum, prefersReducedMotion } = useAnimSpeed();

  const monthShort = month ? util.keyShort(month) : '';
  const [mYear, mNum] = (month || util.currentKey()).split('-').map(Number);
  const daysInMonth = new Date(mYear || 2026, mNum || 1, 0).getDate();
  const today = util.todayStr();
  const isCurrent = month === today.slice(0, 7);
  const currentDay = isCurrent ? Math.max(1, Number(today.slice(8, 10))) : daysInMonth;
  const daysLabel = `over ${currentDay} ${currentDay === 1 ? 'day' : 'days'}`;

  const monthExpenses = useMemo(() => monthEntries.filter((t) => t.type === 'expense' && !t.isNonPurchase), [monthEntries]);
  const monthIncome = useMemo(
    () => monthEntries
      .filter((t) => t.type === 'income' && t.inflowKind !== 'cardPayment' && t.inflowKind !== 'refund')
      .reduce((s, t) => s + t.amount, 0),
    [monthEntries]
  );
  const totalSpent = useMemo(() => monthExpenses.reduce((s, t) => s + t.amount, 0), [monthExpenses]);

  const catSegments = useMemo(() => {
    const map = {};
    for (const tx of monthExpenses) {
      if (!tx.category) continue;
      map[tx.category] = (map[tx.category] || 0) + tx.amount;
    }
    const entries = Object.entries(map)
      .map(([cat, amount]) => ({
        cat,
        amount,
        pct: totalSpent > 0 ? Math.round((amount / totalSpent) * 100) : 0,
        color: getCategoryColor(cat, catOrder),
      }))
      .sort((a, b) => b.amount - a.amount);

    const R = 56;
    const C = 2 * Math.PI * R;
    let offset = 0;
    return entries.map((e) => {
      const len = totalSpent > 0 ? (e.amount / totalSpent) * C : 0;
      const seg = { ...e, len, dashOffset: -offset, circumference: C, radius: R };
      offset += len;
      return seg;
    });
  }, [monthExpenses, totalSpent, catOrder]);

  const activeSegment = catSegments.find((s) => s.cat === selectedCat) || null;
  const donutCenterAmount = activeSegment ? activeSegment.amount : totalSpent;
  const donutCenterLabel = activeSegment ? `${activeSegment.cat} · ${activeSegment.pct}%` : `${monthShort} Total`;

  const largestTx = useMemo(() => {
    if (!monthExpenses.length) return { amount: 0, seller: 'None', title: 'None' };
    return [...monthExpenses].sort((a, b) => b.amount - a.amount)[0];
  }, [monthExpenses]);

  const dailyAvg = Math.round((totalSpent / Math.max(1, currentDay)) * 100) / 100;
  const savingsRate = monthIncome > 0 ? Math.max(0, Math.round(((monthIncome - totalSpent) / monthIncome) * 100)) : null;

  const trendBars = useMemo(() => {
    if (trendMode === '7d') {
      const endDay = isCurrent ? today : `${month}-${String(daysInMonth).padStart(2, '0')}`;
      const rawAllExp = allEntries
        .filter((e) => e.type === 'expense' && !e.isNonPurchase && (account === 'all' || e.account === account))
        .map((e) => ({ date: e.date, type: 'Expense', amount: e.amount }));
      const wk = weeklySeries(rawAllExp, endDay);
      return wk.days.map((d) => ({
        label: String(Number(d.date.slice(8, 10))),
        fullLabel: util.dateLong(d.date),
        value: d.amt,
      }));
    }
    const recent6 = [...months].reverse().slice(-6);
    return recent6.map((m) => {
      const spent = allEntries
        .filter((e) => e.type === 'expense' && !e.isNonPurchase && e.date.slice(0, 7) === m.key && (account === 'all' || e.account === account))
        .reduce((s, e) => s + e.amount, 0);
      return { label: util.keyShort(m.key), fullLabel: m.label, value: spent };
    });
  }, [trendMode, month, isCurrent, today, daysInMonth, allEntries, account, months]);

  const maxBar = Math.max(1, ...trendBars.map((b) => b.value));
  const activeBar =
    selectedBarIdx !== null && trendBars[selectedBarIdx]
      ? trendBars[selectedBarIdx]
      : trendBars[trendBars.length - 1] || { fullLabel: '', value: 0 };

  const realPlaces = useMemo(() => {
    const source =
      insightScope === 'all'
        ? allEntries.filter((e) => e.type === 'expense' && !e.isNonPurchase && (account === 'all' || e.account === account))
        : monthExpenses;
    const map = new Map();
    for (const tx of source) {
      if (!tx.locationRaw) continue;
      if (util.isNonPhysicalOrOnlineEntry(tx, { ledgerMeta: billingCtx?.ledgerMeta?.[tx.id] || null })) continue;
      const loc = util.parseLoc(tx.locationRaw);
      const label = (loc?.place || '').trim() || (loc?.lat != null ? `${loc.lat.toFixed(3)}, ${loc.lon.toFixed(3)}` : '');
      if (!label) continue;
      const key = label.toLowerCase();
      const cur = map.get(key) || { id: label, label, total: 0, count: 0 };
      cur.total += tx.amount;
      cur.count += 1;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.total - a.total).slice(0, 6);
  }, [allEntries, monthExpenses, insightScope, account, billingCtx?.ledgerMeta]);

  const merchants = useMemo(() => {
    const raw = monthExpenses.map((e) => e.raw || { type: 'Expense', seller: e.seller, description: e.title, amount: e.amount });
    return topMerchants(raw, 5);
  }, [monthExpenses]);
  const maxMerchant = Math.max(1, merchants[0]?.amt || 1);

  const smartInsights = useMemo(() => {
    const chronoMonths = [...months].reverse();
    const mName = (k) => util.keyLabel(k).split(' ')[0];
    const lm = billingCtx?.ledgerMeta;
    const accs = viewData?.accounts || [];
    if (insightScope === 'all') {
      return computeAllTime({
        months: chronoMonths.map((mo) => ({ key: mo.key, entries: filterPurchaseScoped(scopedMonth(viewData, mo.key, account), lm, accs).entries })),
        today,
        fmt: formatAmt,
        monthName: mName,
      });
    }
    const idx = chronoMonths.findIndex((mo) => mo.key === month);
    const curScoped = filterPurchaseScoped(scopedMonth(viewData, month, account), lm, accs);
    const prevScoped = idx > 0 ? filterPurchaseScoped(scopedMonth(viewData, chronoMonths[idx - 1].key, account), lm, accs) : null;
    const history = chronoMonths.flatMap((mo) =>
      filterPurchaseScoped(scopedMonth(viewData, mo.key, account), lm, accs).entries.filter((e) => e.type === 'Expense')
    );
    return computeInsights({ m: curScoped, prev: prevScoped, today, fmt: formatAmt, monthName: mName, budget: monthlyBudget, history });
  }, [insightScope, months, viewData, month, account, today, monthlyBudget, billingCtx?.ledgerMeta]);

  const toneColor = (tone) => (tone === 'good' ? 'var(--tt-ok)' : tone === 'warn' ? 'var(--tt-warn)' : 'var(--tt-accent)');
  const toneTag = (tone) => (tone === 'good' ? 'OK' : tone === 'warn' ? 'WARN' : 'INFO');

  const renderTrendToggle = (rounded = 'rounded-[9px]') => (
    <SlidingHighlight
      activeKey={trendMode}
      onSelect={(next) => { setTrendMode(next); setSelectedBarIdx(null); }}
      className="flex p-0.5 rounded-xl border"
      style={{ backgroundColor: 'var(--tt-surface-2)', borderColor: 'var(--tt-border)' }}
      pillClassName={rounded}
      pillStyle={{ backgroundColor: 'var(--tt-accent)' }}
    >
      {[{ id: '7d', label: '7D' }, { id: '6m', label: '6M' }].map((t) => (
        <button
          key={t.id}
          type="button"
          data-hl={t.id}
          onClick={() => { setTrendMode(t.id); setSelectedBarIdx(null); }}
          className={`relative px-2.5 py-1 text-[11px] font-bold ${rounded} z-10`}
          style={{ color: trendMode === t.id ? 'var(--tt-accent-fg)' : 'var(--tt-text-2)' }}
        >
          {t.label}
        </button>
      ))}
    </SlidingHighlight>
  );

  // ============================================================================
  // 1. DAYBREAK — Donut + 2×2 iOS Metric Tiles Split
  // ============================================================================
  const renderDaybreak = () => (
    <div className="space-y-3.5">
      <div className="tt-db-bento-top">
        <div className="tt-card p-4 flex flex-col items-center">
          <div className="w-full flex items-center justify-between mb-2">
            <h3 className="text-[14.5px] font-bold">Category Breakdown</h3>
            {selectedCat && (
              <button type="button" onClick={() => onNavigateActivity({ category: selectedCat })} className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full" style={{ backgroundColor: 'var(--tt-accent-soft)', color: 'var(--tt-accent)' }}>
                View <ArrowRight size={11} />
              </button>
            )}
          </div>
          {catSegments.length === 0 ? (
            <div className="text-[12px] py-10" style={{ color: 'var(--tt-text-3)' }}>No expenses this month.</div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-4 w-full">
              <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
                <svg viewBox="0 0 148 148" className="w-36 h-36 -rotate-90">
                  <circle cx="74" cy="74" r="56" fill="none" stroke="var(--tt-surface-2)" strokeWidth="15" />
                  {catSegments.map((seg) => (
                    <circle key={seg.cat} cx="74" cy="74" r={seg.radius} fill="none" stroke={seg.color} strokeWidth={selectedCat === seg.cat ? 21 : 15} strokeDasharray={`${Math.max(0, seg.len - 2)} ${seg.circumference}`} strokeDashoffset={seg.dashOffset} opacity={selectedCat && selectedCat !== seg.cat ? 0.3 : 1} className="cursor-pointer transition-all duration-300" onClick={() => setSelectedCat((c) => (c === seg.cat ? null : seg.cat))} />
                  ))}
                </svg>
                <button type="button" onClick={() => setSelectedCat(null)} className="absolute inset-7 rounded-full flex flex-col items-center justify-center text-center">
                  <span className="text-[9px] font-bold uppercase" style={{ color: 'var(--tt-text-3)' }}>{donutCenterLabel}</span>
                  <span className="text-[18px] font-extrabold tt-mono"><Priv on={privacyBlur} mask="••••"><NumberFlow value={donutCenterAmount} format={{ maximumFractionDigits: 2 }} /></Priv></span>
                </button>
              </div>
              <div className="flex-1 w-full grid grid-cols-1 gap-1.5">
                {catSegments.slice(0, 5).map((seg) => (
                  <button key={seg.cat} type="button" onClick={() => setSelectedCat((c) => (c === seg.cat ? null : seg.cat))} className="flex items-center justify-between px-2.5 py-1.5 rounded-xl" style={{ backgroundColor: selectedCat === seg.cat ? 'var(--tt-accent-soft)' : 'var(--tt-surface-2)' }}>
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
                      <span className="text-[12px] font-semibold truncate">{seg.cat}</span>
                    </span>
                    <span className="tt-mono text-[12px] font-bold"><Priv on={privacyBlur} mask="••%">{`${seg.pct}%`}</Priv></span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="tt-metric-card is-static"><div className="tt-metric-top"><span>Daily Avg</span></div><div className="tt-metric-val tt-mono"><Priv on={privacyBlur} mask="••••">{formatAmt(dailyAvg)}</Priv></div><div className="tt-metric-sub">{daysLabel}</div></div>
          <div className="tt-metric-card is-static"><div className="tt-metric-top"><span>Entries</span></div><div className="tt-metric-val tt-mono"><Priv on={privacyBlur} mask="••">{monthEntries.length}</Priv></div><div className="tt-metric-sub">{monthShort}</div></div>
          <div className="tt-metric-card is-static"><div className="tt-metric-top"><span>Largest</span></div><div className="tt-metric-val tt-mono"><Priv on={privacyBlur} mask="••••">{formatAmt(largestTx.amount)}</Priv></div><div className="tt-metric-sub truncate"><Priv on={privacyBlur} mask="••••••">{largestTx.seller || largestTx.title}</Priv></div></div>
          <div className="tt-metric-card is-static"><div className="tt-metric-top"><span>Savings</span></div><div className={`tt-metric-val tt-mono ${savingsRate === null || privacyBlur ? '' : 'tt-pos'}`} style={savingsRate === null || privacyBlur ? { color: 'var(--tt-text-3)' } : undefined}><Priv on={privacyBlur} mask="••%">{savingsRate === null ? '—' : `${savingsRate}%`}</Priv></div><div className="tt-metric-sub">{savingsRate === null ? 'No real income' : 'of real income'}</div></div>
        </div>
      </div>

      <div className="tt-ins-grid">
        <div className="tt-card p-4">
          <div className="flex items-center justify-between mb-3">
            <div><div className="text-[11px]" style={{ color: 'var(--tt-text-3)' }}>{activeBar?.fullLabel}</div><div className="text-[17px] font-extrabold tt-mono"><Priv on={privacyBlur} mask="••••">{`${formatAmt(activeBar?.value || 0)} ${currency}`}</Priv></div></div>
            {renderTrendToggle('rounded-[9px]')}
          </div>
          <div className="grid grid-flow-col auto-cols-fr gap-2 items-end h-28 pt-2">
            {trendBars.map((b, i) => {
              const active = selectedBarIdx === null ? i === trendBars.length - 1 : selectedBarIdx === i;
              const hPct = b.value > 0 ? Math.max(10, Math.round((b.value / maxBar) * 100)) : 4;
              return (
                <button key={`${b.label}-${i}`} type="button" onClick={() => setSelectedBarIdx(selectedBarIdx === i ? null : i)} className="flex flex-col items-center justify-end h-full gap-1.5">
                  <div className="w-full flex-1 flex items-end justify-center">
                    <motion.div
                      initial={prefersReducedMotion ? false : { height: 0 }}
                      animate={{ height: privacyBlur ? '45%' : `${hPct}%` }}
                      transition={prefersReducedMotion ? { duration: 0 } : { ...scaleSpring({ type: 'spring', stiffness: 260, damping: 24 }, speedNum), delay: scaleDur(i * 0.03, speedNum) }}
                      className="w-full max-w-[26px] rounded-t-xl"
                      style={{ backgroundColor: privacyBlur ? 'var(--tt-border-strong)' : (active ? 'var(--tt-accent)' : 'var(--tt-surface-3)'), opacity: privacyBlur ? 0.4 : 1 }}
                    />
                  </div>
                  <span className="text-[10px] font-bold tt-mono" style={{ color: active ? 'var(--tt-accent)' : 'var(--tt-text-3)' }}>{b.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="tt-card p-4 space-y-2.5">
          <div className="flex items-center gap-1.5"><Store size={14} style={{ color: 'var(--tt-accent)' }} /><h3 className="text-[14px] font-bold">Top Merchants</h3></div>
          {merchants.length === 0 ? <div className="text-[12px]" style={{ color: 'var(--tt-text-3)' }}>No merchants</div> : merchants.map((m) => (
            <button key={m.name} type="button" onClick={() => onNavigateActivity({ search: m.name })} className="w-full text-left">
              <div className="flex justify-between text-[12px] mb-1"><span className="font-semibold truncate"><Priv on={privacyBlur} mask="••••••">{m.name}</Priv> (<Priv on={privacyBlur} mask="•×">{`${m.n}×`}</Priv>)</span><span className="tt-mono font-bold"><Priv on={privacyBlur} mask="••••">{formatAmt(m.amt)}</Priv></span></div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--tt-surface-2)' }}><div className="h-full rounded-full" style={{ width: privacyBlur ? '100%' : `${Math.round((m.amt / maxMerchant) * 100)}%`, backgroundColor: privacyBlur ? 'var(--tt-border-strong)' : 'var(--tt-accent)', opacity: privacyBlur ? 0.4 : 1 }} /></div>
            </button>
          ))}
        </div>

        <div className="tt-card p-4 tt-ins-span-2 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[14px] font-bold"><Sparkles size={14} style={{ color: 'var(--tt-accent)' }} /> Smart Insights</span>
            <button type="button" onClick={() => setInsightScope((s) => (s === 'month' ? 'all' : 'month'))} className="tt-chip-btn active">{insightScope === 'month' ? 'This Month' : 'All Time'}</button>
          </div>
          {!smartInsights.enough ? (
            <div className="py-2 text-center space-y-2">
              <div className="text-[12px]" style={{ color: 'var(--tt-text-3)' }}>
                {insightScope === 'all' ? 'Add at least 3 expenses across months to spot patterns.' : `Add at least 2 expenses in ${monthShort} to spot patterns.`}
              </div>
              {insightScope === 'month' && (
                <button type="button" data-testid="insights-view-all-time" onClick={() => setInsightScope('all')} className="tt-chip-btn active">
                  View All Time
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {smartInsights.items.map((ins) => (
                <button key={ins.id} type="button" disabled={!ins.q} onClick={() => ins.q && onNavigateActivity({ search: ins.q })} className="w-full text-left p-3 rounded-2xl disabled:cursor-default" style={{ backgroundColor: 'var(--tt-surface-2)', borderLeft: `3px solid ${toneColor(ins.tone)}` }}>
                  <div className="flex justify-between gap-2"><span className="text-[12.5px] font-bold">{ins.title}</span>{ins.badge && <span className="text-[10.5px] font-bold tt-mono" style={{ color: toneColor(ins.tone) }}>{ins.badge}</span>}</div>
                  <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--tt-text-2)' }}>{ins.detail}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  // ============================================================================
  // 2. ATELIER — Numbered Editorial Strip + Stacked Proportion Ribbon (NO donut!) + Pull-Quotes
  // ============================================================================
  const renderAtelier = () => (
    <div className="tt-at-broadsheet space-y-5">
      {/* Numbered 4-Col Editorial Summary Strip */}
      <div className="tt-at-num-strip">
        {[
          { n: '01', k: `Daily Avg (${daysLabel})`, v: `${formatAmt(dailyAvg)} ${currency}` },
          { n: '02', k: 'Largest Outflow', v: `${formatAmt(largestTx.amount)} ${currency}` },
          { n: '03', k: savingsRate === null ? 'Savings (No real income)' : 'Savings Rate', v: savingsRate === null ? '—' : `${savingsRate}%`, pos: savingsRate !== null && !privacyBlur },
          { n: '04', k: 'Entries', v: String(monthEntries.length) },
        ].map((item) => (
          <div key={item.n} className="tt-at-num-cell">
            <span className="tt-mono text-[10px]" style={{ color: 'var(--tt-accent)' }}>{item.n}</span>
            <div className="text-[10px] font-bold uppercase tracking-[0.1em] mt-0.5" style={{ color: 'var(--tt-text-3)' }}>{item.k}</div>
            <div className={`tt-serif text-[20px] font-semibold mt-1 ${item.pos ? 'tt-pos' : ''}`}>
              <Priv on={privacyBlur} mask="••••">{item.v}</Priv>
            </div>
          </div>
        ))}
      </div>

      {/* Full-Width Stacked Horizontal Proportion Ribbon (NO circular donut!) */}
      <div>
        <div className="flex items-baseline justify-between pb-2 border-b" style={{ borderColor: 'var(--tt-text)' }}>
          <h3 className="tt-serif text-[18px] font-semibold">Expenditure Allocation</h3>
          <span className="tt-mono text-[12px]" style={{ color: 'var(--tt-text-3)' }}>
            Total <Priv on={privacyBlur} mask="••••">{`${formatAmt(totalSpent)} ${currency}`}</Priv>
          </span>
        </div>
        {catSegments.length > 0 && (
          <div className="flex w-full h-7 mt-3 overflow-hidden border" style={{ borderColor: 'var(--tt-border-strong)' }}>
            {catSegments.map((seg) => (
              <button
                key={seg.cat}
                type="button"
                title={privacyBlur ? seg.cat : `${seg.cat}: ${seg.pct}%`}
                onClick={() => onNavigateActivity({ category: seg.cat })}
                style={
                  privacyBlur
                    ? { flex: 1, backgroundColor: 'var(--tt-border-strong)', opacity: 0.45 }
                    : { width: `${Math.max(2, seg.pct)}%`, backgroundColor: seg.color }
                }
                className="h-full border-r border-white/25 transition-opacity hover:opacity-85"
              />
            ))}
          </div>
        )}
        <div className="mt-2">
          {catSegments.map((seg, idx) => (
            <button key={seg.cat} type="button" onClick={() => onNavigateActivity({ category: seg.cat })} className="tt-at-row">
              <div className="flex items-center gap-3 min-w-0">
                <span className="tt-mono text-[11px]" style={{ color: 'var(--tt-accent)' }}>{String(idx + 1).padStart(2, '0')}</span>
                <span className="w-2.5 h-2.5 shrink-0" style={{ backgroundColor: seg.color }} />
                <span className="text-[13.5px] font-semibold truncate">{seg.cat}</span>
              </div>
              <div className="flex items-baseline gap-4 shrink-0 tt-mono">
                <span className="text-[11.5px]" style={{ color: 'var(--tt-text-3)' }}><Priv on={privacyBlur} mask="••%">{`${seg.pct}%`}</Priv></span>
                <span className="text-[13.5px] font-bold"><Priv on={privacyBlur} mask="••••">{formatAmt(seg.amount)}</Priv></span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Sharp 2px Bar Chart */}
      <div>
        <div className="flex items-baseline justify-between pb-2 border-b" style={{ borderColor: 'var(--tt-text)' }}>
          <h3 className="tt-serif text-[18px] font-semibold">Spending Cadence</h3>
          {renderTrendToggle('rounded-[2px]')}
        </div>
        <div className="grid grid-flow-col auto-cols-fr gap-2.5 items-end h-28 pt-4">
          {trendBars.map((b, i) => {
            const active = selectedBarIdx === null ? i === trendBars.length - 1 : selectedBarIdx === i;
            const hPct = b.value > 0 ? Math.max(8, Math.round((b.value / maxBar) * 100)) : 3;
            return (
              <button key={`${b.label}-${i}`} type="button" onClick={() => setSelectedBarIdx(selectedBarIdx === i ? null : i)} className="flex flex-col items-center justify-end h-full gap-1.5">
                <div className="w-full flex-1 flex items-end justify-center">
                  <div className="w-full max-w-[20px]" style={{ height: privacyBlur ? '45%' : `${hPct}%`, backgroundColor: privacyBlur ? 'var(--tt-border-strong)' : (active ? 'var(--tt-accent)' : 'var(--tt-border-strong)'), opacity: privacyBlur ? 0.4 : 1 }} />
                </div>
                <span className="text-[10px] tt-mono" style={{ color: active ? 'var(--tt-accent)' : 'var(--tt-text-3)' }}>{b.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2-Col Print Dossier: Merchants | Places */}
      <div className="tt-at-columns" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div className="tt-at-col-main">
          <h3 className="tt-serif text-[16px] font-semibold pb-2 border-b" style={{ borderColor: 'var(--tt-text)' }}>Frequent Merchants</h3>
          {merchants.map((m) => (
            <button key={m.name} type="button" onClick={() => onNavigateActivity({ search: m.name })} className="tt-at-row">
              <span className="text-[13px] font-semibold truncate"><Priv on={privacyBlur} mask="••••••">{m.name}</Priv> <span className="text-[11px] tt-mono" style={{ color: 'var(--tt-text-3)' }}>(<Priv on={privacyBlur} mask="•×">{`${m.n}×`}</Priv>)</span></span>
              <span className="tt-mono text-[13px] font-bold"><Priv on={privacyBlur} mask="••••">{formatAmt(m.amt)}</Priv></span>
            </button>
          ))}
        </div>
        <div className="tt-at-col-side">
          <h3 className="tt-serif text-[16px] font-semibold pb-2 border-b" style={{ borderColor: 'var(--tt-text)' }}>Places</h3>
          {realPlaces.length === 0 ? <div className="text-[12px] py-3" style={{ color: 'var(--tt-text-3)' }}>No location tags yet.</div> : realPlaces.map((p) => (
            <button key={p.id} type="button" onClick={() => onNavigateActivity({ place: p.label })} className="tt-at-row">
              <span className="text-[13px] truncate">{p.label}</span>
              <span className="tt-mono text-[13px] font-bold shrink-0"><Priv on={privacyBlur} mask="••••">{formatAmt(p.total)}</Priv></span>
            </button>
          ))}
        </div>
      </div>

      {/* Pull-Quote Editorial Insights */}
      <div className="space-y-2.5 pt-2">
        <div className="flex items-center justify-between pb-1.5 border-b" style={{ borderColor: 'var(--tt-text)' }}>
          <h3 className="tt-serif text-[18px] font-semibold">Editorial Notes</h3>
          <button type="button" onClick={() => setInsightScope((s) => (s === 'month' ? 'all' : 'month'))} className="tt-mono text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--tt-accent)' }}>{insightScope === 'month' ? 'This Month' : 'All Time'}</button>
        </div>
        {!smartInsights.enough ? (
          <div className="text-[12px] py-2 space-y-2" style={{ color: 'var(--tt-text-3)' }}>
            <div>{insightScope === 'all' ? 'Add at least 3 expenses across months to spot patterns.' : `Add at least 2 expenses in ${monthShort} to spot patterns.`}</div>
            {insightScope === 'month' && (
              <button type="button" data-testid="insights-view-all-time" onClick={() => setInsightScope('all')} className="tt-mono text-[11px] font-bold underline" style={{ color: 'var(--tt-accent)' }}>
                View All Time
              </button>
            )}
          </div>
        ) : (
          smartInsights.items.map((ins) => (
            <div key={ins.id} className="pl-3.5 py-1.5" style={{ borderLeft: `3px solid ${toneColor(ins.tone)}` }}>
              <div className="tt-serif text-[15px] font-semibold">{ins.title} {ins.badge && <span className="tt-mono text-[11px] ml-2" style={{ color: toneColor(ins.tone) }}>{ins.badge}</span>}</div>
              <div className="text-[12px] mt-0.5" style={{ color: 'var(--tt-text-2)' }}>{ins.detail}</div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  // ============================================================================
  // 3. SAGE — Unified Sanctuary KPI Card + Organic Capsules + Full-Pill Bars
  // ============================================================================
  const renderSage = () => (
    <div className="space-y-4">
      <div className="tt-sg-sanctuary">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest" style={{ color: 'var(--tt-text-3)' }}>Savings Rate</div>
            <div className={`tt-mono text-[38px] font-extrabold leading-none mt-1 ${savingsRate === null || privacyBlur ? '' : 'tt-pos'}`} style={savingsRate === null || privacyBlur ? { color: 'var(--tt-text-3)' } : undefined}>
              <Priv on={privacyBlur} mask="••%">{savingsRate === null ? '—' : `${savingsRate}%`}</Priv>
            </div>
            {savingsRate === null && (
              <div className="text-[10.5px] mt-1" style={{ color: 'var(--tt-text-3)' }}>No real income</div>
            )}
          </div>
          <div className="flex-1 max-w-[420px]">
            <div className="h-4 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--tt-surface-2)' }}>
              <div
                className="h-full rounded-full"
                style={
                  privacyBlur
                    ? { width: '100%', backgroundColor: 'var(--tt-border-strong)', opacity: 0.35 }
                    : savingsRate === null
                      ? { width: '0%', backgroundColor: 'var(--tt-border-strong)' }
                      : { width: `${Math.max(4, savingsRate)}%`, backgroundColor: 'var(--tt-accent)' }
                }
              />
            </div>
            <div className="flex flex-wrap gap-2 mt-3">
              <span className="tt-sg-stat-pill">Avg ({daysLabel}): <strong className="tt-mono"><Priv on={privacyBlur} mask="••••">{`${formatAmt(dailyAvg)}/d`}</Priv></strong></span>
              <span className="tt-sg-stat-pill">Largest: <strong className="tt-mono"><Priv on={privacyBlur} mask="••••">{formatAmt(largestTx.amount)}</Priv></strong></span>
              <span className="tt-sg-stat-pill">Entries: <strong className="tt-mono"><Priv on={privacyBlur} mask="••">{monthEntries.length}</Priv></strong></span>
            </div>
          </div>
        </div>
      </div>

      <div className="tt-sg-split">
        <div className="tt-ts-sg-card p-4 space-y-3">
          <h3 className="text-[14.5px] font-bold">Category Balance</h3>
          {catSegments.map((seg) => (
            <button key={seg.cat} type="button" onClick={() => onNavigateActivity({ category: seg.cat })} className="w-full text-left">
              <div className="flex justify-between text-[12.5px] mb-1">
                <span className="font-bold">{seg.cat}</span>
                <span className="tt-mono"><Priv on={privacyBlur} mask="••%">{`${seg.pct}%`}</Priv> · <Priv on={privacyBlur} mask="••••">{formatAmt(seg.amount)}</Priv></span>
              </div>
              <div className="h-3 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--tt-surface-2)' }}>
                <div className="h-full rounded-full" style={privacyBlur ? { width: '100%', backgroundColor: 'var(--tt-border-strong)', opacity: 0.4 } : { width: `${Math.max(5, seg.pct)}%`, backgroundColor: seg.color }} />
              </div>
            </button>
          ))}
        </div>

        <div className="tt-ts-sg-card p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div><div className="text-[11px]" style={{ color: 'var(--tt-text-3)' }}>{activeBar?.fullLabel}</div><div className="text-[17px] font-extrabold tt-mono"><Priv on={privacyBlur} mask="••••">{`${formatAmt(activeBar?.value || 0)} ${currency}`}</Priv></div></div>
            {renderTrendToggle('rounded-full')}
          </div>
          <div className="grid grid-flow-col auto-cols-fr gap-2 items-end h-32 pt-2">
            {trendBars.map((b, i) => {
              const active = selectedBarIdx === null ? i === trendBars.length - 1 : selectedBarIdx === i;
              const hPct = b.value > 0 ? Math.max(12, Math.round((b.value / maxBar) * 100)) : 5;
              return (
                <button key={`${b.label}-${i}`} type="button" onClick={() => setSelectedBarIdx(selectedBarIdx === i ? null : i)} className="flex flex-col items-center justify-end h-full gap-1.5">
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div className="w-full max-w-[24px] rounded-full" style={{ height: privacyBlur ? '45%' : `${hPct}%`, backgroundColor: privacyBlur ? 'var(--tt-border-strong)' : (active ? 'var(--tt-accent)' : 'var(--tt-accent-soft)'), opacity: privacyBlur ? 0.4 : 1 }} />
                  </div>
                  <span className="text-[10px] font-bold tt-mono" style={{ color: active ? 'var(--tt-accent)' : 'var(--tt-text-3)' }}>{b.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="tt-ts-sg-card p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-[14.5px] font-bold">Calm Highlights</h3>
          <button type="button" onClick={() => setInsightScope((s) => (s === 'month' ? 'all' : 'month'))} className="tt-sg-stat-pill">{insightScope === 'month' ? 'This Month' : 'All Time'}</button>
        </div>
        {!smartInsights.enough ? (
          <div className="py-2 text-center space-y-2">
            <div className="text-[12px]" style={{ color: 'var(--tt-text-3)' }}>
              {insightScope === 'all' ? 'Add at least 3 expenses across months to spot patterns.' : `Add at least 2 expenses in ${monthShort} to spot patterns.`}
            </div>
            {insightScope === 'month' && (
              <button type="button" data-testid="insights-view-all-time" onClick={() => setInsightScope('all')} className="tt-sg-stat-pill font-bold">
                View All Time
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {smartInsights.items.map((ins) => (
              <div key={ins.id} className="p-3 rounded-2xl" style={{ backgroundColor: 'color-mix(in srgb, var(--tt-accent-soft) 35%, var(--tt-surface-2))' }}>
                <div className="text-[12.5px] font-bold">{ins.title}</div>
                <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--tt-text-2)' }}>{ins.detail}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  // ============================================================================
  // 4. SLATE — Monospace 4-Col Strip + 2×2 Studio Console Grid w/ Data Tables
  // ============================================================================
  const renderSlate = () => (
    <div className="space-y-3">
      {/* Single Bordered 4-Column Monospace Metric Strip */}
      <div className="tt-sl-metric-strip">
        {[
          { k: 'DAILY_AVG', v: formatAmt(dailyAvg), s: `${currency} · ${daysLabel}` },
          { k: 'TX_COUNT', v: String(monthEntries.length), s: monthShort },
          { k: 'MAX_OUTFLOW', v: formatAmt(largestTx.amount), s: largestTx.seller || largestTx.title, maskSub: true },
          { k: 'SAVINGS_RATE', v: savingsRate === null ? '—' : `${savingsRate}%`, s: savingsRate === null ? 'NO REAL INCOME' : 'OF REAL INCOME', pos: savingsRate !== null && !privacyBlur },
        ].map((item) => (
          <div key={item.k} className="tt-sl-metric-cell">
            <div className="tt-mono text-[10px] font-bold tracking-wider" style={{ color: 'var(--tt-text-3)' }}>{item.k}</div>
            <div className={`tt-mono text-[22px] font-extrabold mt-0.5 ${item.pos ? 'tt-pos' : ''}`}><Priv on={privacyBlur} mask="••••">{item.v}</Priv></div>
            <div className="tt-mono text-[10px] truncate" style={{ color: 'var(--tt-text-3)' }}>
              {item.maskSub ? <Priv on={privacyBlur} mask="••••••">{item.s}</Priv> : item.s}
            </div>
          </div>
        ))}
      </div>

      {/* 2×2 Studio Console Grid */}
      <div className="tt-ins-grid">
        {/* 1. Category Matrix Table */}
        <div className="tt-ts-sl-wrap">
          <div className="px-3 py-2 border-b tt-mono text-[10.5px] font-extrabold uppercase tracking-wider" style={{ borderColor: 'var(--tt-border)', backgroundColor: 'var(--tt-surface-2)', color: 'var(--tt-text-3)' }}>
            ALLOCATION // CATEGORY MATRIX
          </div>
          <table className="tt-ts-sl-table" style={{ minWidth: 0 }}>
            <thead>
              <tr><th>Category</th><th>%</th><th>Share</th><th style={{ textAlign: 'right' }}>Total</th></tr>
            </thead>
            <tbody>
              {catSegments.map((seg) => (
                <tr key={seg.cat} className="cursor-pointer" onClick={() => onNavigateActivity({ category: seg.cat })}>
                  <td className="font-semibold">{seg.cat}</td>
                  <td className="tt-mono" style={{ color: 'var(--tt-text-3)' }}><Priv on={privacyBlur} mask="••%">{`${seg.pct}%`}</Priv></td>
                  <td style={{ width: 90 }}>
                    <div className="h-1.5 w-full" style={{ backgroundColor: 'var(--tt-surface-2)' }}>
                      <div className="h-full" style={privacyBlur ? { width: '100%', backgroundColor: 'var(--tt-border-strong)', opacity: 0.4 } : { width: `${seg.pct}%`, backgroundColor: seg.color }} />
                    </div>
                  </td>
                  <td className="tt-mono font-bold" style={{ textAlign: 'right' }}><Priv on={privacyBlur} mask="••••">{formatAmt(seg.amount)}</Priv></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 2. Sharp Gridline Trend Panel */}
        <div className="tt-card p-3.5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="tt-mono text-[10px] font-extrabold tracking-wider" style={{ color: 'var(--tt-text-3)' }}>VELOCITY // {trendMode.toUpperCase()} TREND</div>
              <div className="tt-mono text-[17px] font-extrabold"><Priv on={privacyBlur} mask="••••">{`${formatAmt(activeBar?.value || 0)} ${currency}`}</Priv></div>
            </div>
            {renderTrendToggle('rounded-[6px]')}
          </div>
          <div className="grid grid-flow-col auto-cols-fr gap-2 items-end h-28 pt-2 border-t border-b border-dashed" style={{ borderColor: 'var(--tt-border)' }}>
            {trendBars.map((b, i) => {
              const active = selectedBarIdx === null ? i === trendBars.length - 1 : selectedBarIdx === i;
              const hPct = b.value > 0 ? Math.max(8, Math.round((b.value / maxBar) * 100)) : 3;
              return (
                <button key={`${b.label}-${i}`} type="button" onClick={() => setSelectedBarIdx(selectedBarIdx === i ? null : i)} className="flex flex-col items-center justify-end h-full gap-1">
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div className="w-full max-w-[22px] rounded-t-[2px]" style={{ height: privacyBlur ? '45%' : `${hPct}%`, backgroundColor: privacyBlur ? 'var(--tt-border-strong)' : (active ? 'var(--tt-accent)' : 'var(--tt-surface-3)'), opacity: privacyBlur ? 0.4 : 1 }} />
                  </div>
                  <span className="text-[10px] tt-mono font-bold" style={{ color: active ? 'var(--tt-accent)' : 'var(--tt-text-3)' }}>{b.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Top Merchants Table */}
        <div className="tt-ts-sl-wrap">
          <div className="px-3 py-2 border-b tt-mono text-[10.5px] font-extrabold uppercase tracking-wider" style={{ borderColor: 'var(--tt-border)', backgroundColor: 'var(--tt-surface-2)', color: 'var(--tt-text-3)' }}>
            MERCHANTS // TOP <Priv on={privacyBlur} mask="•">{merchants.length}</Priv>
          </div>
          <table className="tt-ts-sl-table" style={{ minWidth: 0 }}>
            <thead><tr><th>Merchant</th><th>Visits</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
            <tbody>
              {merchants.map((m) => (
                <tr key={m.name} className="cursor-pointer" onClick={() => onNavigateActivity({ search: m.name })}>
                  <td className="font-semibold"><Priv on={privacyBlur} mask="••••••">{m.name}</Priv></td>
                  <td className="tt-mono" style={{ color: 'var(--tt-text-3)' }}><Priv on={privacyBlur} mask="•×">{`${m.n}×`}</Priv></td>
                  <td className="tt-mono font-bold" style={{ textAlign: 'right' }}><Priv on={privacyBlur} mask="••••">{`${formatAmt(m.amt)} ${currency}`}</Priv></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* 4. Monospace Log Diagnostics */}
        <div className="tt-card p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="tt-mono text-[10.5px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--tt-text-3)' }}>SIGNALS // DIAGNOSTICS</span>
            <button type="button" onClick={() => setInsightScope((s) => (s === 'month' ? 'all' : 'month'))} className="tt-sl-tab active">{insightScope === 'month' ? 'MONTH' : 'ALL'}</button>
          </div>
          {!smartInsights.enough ? (
            <div className="py-4 text-center space-y-2">
              <div className="tt-mono text-[11.5px]" style={{ color: 'var(--tt-text-3)' }}>
                {insightScope === 'all' ? 'INSUFFICIENT_DATA (MIN 3 TX)' : 'INSUFFICIENT_DATA (MIN 2 TX)'}
              </div>
              {insightScope === 'month' && (
                <button type="button" data-testid="insights-view-all-time" onClick={() => setInsightScope('all')} className="tt-sl-tab active">
                  VIEW ALL TIME
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--tt-divider)' }}>
              {smartInsights.items.map((ins) => (
                <div key={ins.id} className="py-2 flex items-start gap-2.5">
                  <span className="tt-mono text-[9.5px] font-extrabold px-1.5 py-0.5 rounded-[4px] shrink-0 mt-0.5" style={{ backgroundColor: 'var(--tt-surface-2)', color: toneColor(ins.tone) }}>
                    [{toneTag(ins.tone)}]
                  </span>
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-bold">{ins.title}</div>
                    <div className="text-[11px]" style={{ color: 'var(--tt-text-2)' }}>{ins.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="tt-screen-inner px-4 pt-2 pb-28">
      {concept === 'atelier'
        ? renderAtelier()
        : concept === 'sage'
          ? renderSage()
          : concept === 'slate'
            ? renderSlate()
            : renderDaybreak()}
    </div>
  );
}
