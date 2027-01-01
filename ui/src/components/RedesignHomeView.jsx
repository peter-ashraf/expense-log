import React, { useMemo, useRef, useState } from 'react';
import Priv from './Priv';
import { motion } from 'motion/react';
import {
  SlotNumberFlow as NumberFlow,
  appToast as toast,
  scaleSpring,
  useAnimSpeed,
} from '../lib/motionConfig';
import confetti from 'canvas-confetti';
import {
  Eye,
  EyeOff,
  Flame,
  TrendingUp,
  TrendingDown,
  ChevronRight,
  Sparkles,
  Wallet,
  Repeat,
  ListFilter,
  Check,
  CreditCard,
  Banknote,
} from 'lucide-react';
import {
  buildPaceSeries,
  formatAmt,
  formatEGP,
  getCategoryColor,
} from '../lib/helpers';
import { computeStreak, util, weeklySeries } from '../lib/bridge';
import SwipeableTxRow from './SwipeableTxRow';
import SlidingHighlight from './SlidingHighlight';
import { PlansCard, StatementCard } from './Installments';

function pointsToSmoothPath(pts) {
  if (!pts.length) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const pt3 = pts[Math.min(i + 2, pts.length - 1)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (pt3.x - p1.x) / 6;
    const cp2y = p2.y - (pt3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

/**
 * 4 GENUINELY DIFFERENT Home Architectures (distinct even in B&W wireframe):
 * - Daybreak: iOS 2-Zone Bento Hero (Ring + Stacked Wallet Deck) → 3-Col Bento Row → Swipeable Inset List
 * - Atelier:  Editorial Broadsheet (Masthead + 2px Rule + Underlined Tabs + 3-Col Folio + 62/38 Newspaper Columns)
 * - Sage:     Botanical Sanctuary (Centered Gradient Hero + Thick 14px Timeline w/ Floating Day Bubble + 50/50 Scale Split)
 * - Slate:    Financial Terminal (Command Bar + 3-Col Telemetry Grid + 4-Cell Strip + 58/42 Tables Workspace)
 */
export default function RedesignHomeView({
  concept,
  account,
  setAccount,
  month,
  months = [],
  accounts = [],
  allEntries = [],
  monthEntries = [],
  monthStart = 0,
  monthAvailable = 0,
  monthIncome = 0,
  monthSpent = 0,
  effectiveBudget = 0,
  subscriptions = [],
  catOrder = [],
  currency = 'EGP',
  privacyBlur = false,
  onTogglePrivacy,
  activeFlipMode = null,
  onOpenBreakdown,
  onEditTx,
  onDeleteTx,
  onInstallmentsTx,
  onNavigateActivity,
  onNavigateSubscriptions,
  onNavigateBudget,
  hasSwipedHint,
  onFirstSwipe,
  isViewer = false,
  viewerInfo = null,
  view = null,
  installmentsOn = false,
  onOpenPlan,
  billingCtx = null,
}) {
  const chartSvgRef = useRef(null);
  const [scrubDay, setScrubDay] = useState(null);
  const [streakAnimating, setStreakAnimating] = useState(false);
  const { speedNum, prefersReducedMotion } = useAnimSpeed();

  const activeAccountObj = accounts.find((a) => a.name === account) || null;
  const isCash = activeAccountObj?.type === 'cash';

  const [mYear, mNum] = (month || util.currentKey()).split('-').map(Number);
  const daysInMonth = new Date(mYear || 2026, mNum || 1, 0).getDate();
  const today = util.todayStr();
  const isCurrentMonth = month === today.slice(0, 7);
  const currentDay = isCurrentMonth ? Math.max(1, Number(today.slice(8, 10))) : daysInMonth;
  const monthShort = month ? util.keyShort(month) : '';
  const monthLabel = month ? util.keyLabel(month) : '';

  // Hero figures matching HomeView's exact business logic
  let heroLabel = 'Available balance';
  let heroAmount = monthAvailable;
  let heroSub = `Opened with ${formatAmt(monthStart)} ${currency}`;
  let meterShown = effectiveBudget > 0 || !activeAccountObj;
  let budgetPct = 0;
  let heroHeld = 0;
  let heroCredit = null;
  let heroToPay = null;

  if (activeAccountObj) {
    if (isCash) {
      const hasCashStart = Number(activeAccountObj.limit) > 0;
      heroLabel = `${activeAccountObj.name} · ${hasCashStart ? 'on hand' : 'spent this month'}`;
      heroAmount = hasCashStart ? activeAccountObj.balance : monthSpent;
      heroSub = hasCashStart
        ? `${formatAmt(monthSpent)} ${currency} spent this month`
        : 'Enter cash on hand in Settings to track balance';
      meterShown = false;
    } else {
      const lim = Number(activeAccountObj.limit) || 0;
      heroHeld = isCurrentMonth ? Number(activeAccountObj.planHeld) || 0 : 0;
      heroCredit =
        isCurrentMonth && Number(activeAccountObj.creditLimit) > 0 && activeAccountObj.creditAvail != null
          ? Number(activeAccountObj.creditAvail)
          : null;
      heroToPay = isCurrentMonth ? Number(activeAccountObj.cardToPay) || 0 : null;
      heroLabel = `${activeAccountObj.name} · ${lim > 0 ? 'left this month' : 'spent this month'}`;
      heroAmount = lim > 0 ? Math.max(0, lim - monthSpent) : monthSpent;
      heroSub =
        lim > 0
          ? monthSpent > lim
            ? `Over ${formatAmt(lim)} limit by ${formatAmt(monthSpent - lim)} ${currency}`
            : `Monthly limit ${formatAmt(lim)} ${currency}`
          : 'No limit set · Add one in Accounts & Budget';
      meterShown = lim > 0;
      budgetPct = lim > 0 ? Math.min(100, Math.round((monthSpent / lim) * 100)) : 0;
    }
  } else {
    const live = accounts.filter((a) => !a.archived);
    const cards = live.filter((a) => a.type !== 'cash');
    if (isCurrentMonth && cards.length) {
      heroToPay = Math.round(cards.reduce((n, a) => n + (Number(a.cardToPay) || 0), 0) * 100) / 100;
    }
    const credited = cards.filter((a) => Number(a.creditLimit) > 0 && a.creditAvail != null);
    if (isCurrentMonth && credited.length) {
      const cardSum = credited.reduce((n, a) => n + Number(a.creditAvail), 0);
      const cashSum = live
        .filter((a) => a.type === 'cash' && Number(a.limit) > 0)
        .reduce((n, a) => n + Number(a.balance || 0), 0);
      heroAmount = Math.round((cardSum + cashSum) * 100) / 100;
      heroSub = `Card credit ${formatAmt(cardSum)} + cash ${formatAmt(cashSum)} ${currency}`;
    }
    const funds = effectiveBudget > 0 ? effectiveBudget : monthStart + monthIncome;
    budgetPct = funds > 0 ? Math.min(100, Math.round((monthSpent / funds) * 100)) : 0;
  }

  const daysRemaining = Math.max(1, daysInMonth - currentDay + 1);
  const dailyBudgetBase = effectiveBudget > 0 ? effectiveBudget : monthStart + monthIncome;
  const dailySafe = Math.max(0, Math.round((dailyBudgetBase - monthSpent) / daysRemaining));
  const dayPct = Math.min(96, Math.max(6, Math.round((currentDay / Math.max(1, daysInMonth)) * 100)));

  // Per-account spend summary for Wallet Deck & Slate Matrix
  const accountStats = useMemo(
    () =>
      accounts.map((acc) => {
        const isAccCash = acc.type === 'cash';
        const spent = allEntries
          .filter((e) => e.type === 'expense' && e.date.slice(0, 7) === month && e.account === acc.name)
          .reduce((s, e) => s + e.amount, 0);
        const limit = isAccCash ? 0 : Number(acc.limit) || 0;
        const pct = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
        const displayVal = isAccCash && acc.limit > 0 ? acc.balance : spent;
        return { ...acc, isAccCash, spent, limit, pct, displayVal };
      }),
    [accounts, allEntries, month]
  );

  // Spending Pace SVG Series
  const paceData = useMemo(() => {
    const thisMonthSeries = buildPaceSeries(allEntries, month, account, currentDay, daysInMonth);
    const curIdx = months.findIndex((m) => m.key === month);
    const prevMonthObj = curIdx >= 0 && curIdx + 1 < months.length ? months[curIdx + 1] : null;
    const prevSeries = prevMonthObj
      ? buildPaceSeries(allEntries, prevMonthObj.key, account, daysInMonth, daysInMonth)
      : [];

    const maxVal = Math.max(
      effectiveBudget > 0 ? effectiveBudget * 1.05 : 0,
      thisMonthSeries[thisMonthSeries.length - 1]?.value || 0,
      prevSeries[prevSeries.length - 1]?.value || 0,
      1000
    );

    const W = 320;
    const H = 118;
    const padX = 8;
    const padTop = 12;
    const padBot = 12;
    const plotW = W - padX * 2;
    const plotH = H - padTop - padBot;

    const toCoord = (day, val) => ({
      x: padX + ((day - 1) / Math.max(1, daysInMonth - 1)) * plotW,
      y: padTop + plotH - (val / maxVal) * plotH,
      day,
      value: val,
    });

    const curCoords = thisMonthSeries.map((p) => toCoord(p.day, p.value));
    const prevCoords = prevSeries.map((p) => toCoord(p.day, p.value));
    const budgetY = effectiveBudget > 0 ? padTop + plotH - (effectiveBudget / maxVal) * plotH : null;

    return {
      W,
      H,
      padX,
      plotW,
      curCoords,
      prevCoords,
      curPath: pointsToSmoothPath(curCoords),
      prevPath: pointsToSmoothPath(prevCoords),
      budgetY,
    };
  }, [allEntries, month, months, account, currentDay, daysInMonth, effectiveBudget]);

  // 7-day sparkline for Slate banner
  const sparkData = useMemo(() => {
    const endDay = isCurrentMonth ? today : `${month}-${String(daysInMonth).padStart(2, '0')}`;
    const rawAllExp = allEntries
      .filter((e) => e.type === 'expense' && !e.isNonPurchase && (account === 'all' || e.account === account))
      .map((e) => ({ date: e.date, type: 'Expense', amount: e.amount }));
    const wk = weeklySeries(rawAllExp, endDay);
    return wk.days.map((d) => ({
      date: d.date,
      label: util.dateLong(d.date),
      amt: Math.max(0, d.amt || 0),
    }));
  }, [allEntries, month, isCurrentMonth, today, daysInMonth, account]);

  const activeDay = scrubDay ?? currentDay;
  const activePoint =
    paceData.curCoords[Math.min(Math.max(0, activeDay - 1), paceData.curCoords.length - 1)] || {
      x: paceData.padX,
      y: paceData.H - 12,
      day: activeDay,
      value: 0,
    };
  const expectedPaceAtDay =
    effectiveBudget > 0 ? Math.round((effectiveBudget / daysInMonth) * activeDay) : null;
  const paceDelta = expectedPaceAtDay !== null ? expectedPaceAtDay - activePoint.value : null;

  const handleChartPointer = (clientX) => {
    const svg = chartSvgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * paceData.W;
    const norm = Math.min(1, Math.max(0, (relX - paceData.padX) / paceData.plotW));
    const day = Math.round(1 + norm * (daysInMonth - 1));
    setScrubDay(Math.min(currentDay, Math.max(1, day)));
  };

  const nextSub = useMemo(() => {
    const live = subscriptions.filter((s) => !s.paused && !s.ended && !s.noMoreRenewals);
    const due = live
      .filter((s) => !s.paidThisMonth && !s.skippedThisMonth)
      .sort((a, b) => a.daysLeft - b.daysLeft);
    return due[0] || live.sort((a, b) => a.daysLeft - b.daysLeft)[0] || null;
  }, [subscriptions]);

  const streakInfo = useMemo(() => {
    const dates = new Set(allEntries.map((e) => e.date));
    return computeStreak(dates, today, util.weekStart());
  }, [allEntries, today]);

  const topCats = useMemo(() => {
    const map = {};
    for (const tx of monthEntries) {
      if (tx.type !== 'expense' || tx.isNonPurchase || !tx.category) continue;
      map[tx.category] = (map[tx.category] || 0) + tx.amount;
    }
    const total = Object.values(map).reduce((s, v) => s + v, 0) || 1;
    return Object.entries(map)
      .map(([cat, amount]) => ({
        cat,
        amount,
        pct: Math.round((amount / total) * 100),
        color: getCategoryColor(cat, catOrder),
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);
  }, [monthEntries, catOrder]);

  const visibleHomeEntries = billingCtx?.billingActive
    ? monthEntries.filter((tx) => !tx.isFeeOrInterest)
    : monthEntries;
  const latestSix = visibleHomeEntries.slice(0, 6);
  const chipItems = [{ id: 'all', name: 'All' }, ...accounts];

  const handleStreakTap = () => {
    setStreakAnimating(true);
    confetti({ particleCount: 44, spread: 58, origin: { y: 0.62 }, disableForReducedMotion: true });
    toast.success(
      streakInfo.streak > 0
        ? `${streakInfo.streak}-Day Streak! Best: ${streakInfo.best} days 🔥`
        : 'Log an entry today to start your streak!'
    );
    setTimeout(() => setStreakAnimating(false), 650);
  };

  const renderPaceSvg = ({ fillArea = true, height = 112 } = {}) => (
    <div
      className="relative select-none touch-none"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        handleChartPointer(e.clientX);
      }}
      onPointerMove={(e) => {
        if (e.buttons > 0 || e.pointerType === 'touch') handleChartPointer(e.clientX);
      }}
      onPointerUp={() => setScrubDay(null)}
      onPointerCancel={() => setScrubDay(null)}
      onPointerLeave={() => setScrubDay(null)}
    >
      <svg ref={chartSvgRef} viewBox={`0 0 ${paceData.W} ${paceData.H}`} style={{ height }} className="w-full overflow-visible">
        <defs>
          <linearGradient id={`rdPace-${concept}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--tt-accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--tt-accent)" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        {paceData.budgetY !== null && (
          <line
            x1={paceData.padX}
            x2={paceData.W - paceData.padX}
            y1={paceData.budgetY}
            y2={paceData.budgetY}
            stroke="var(--tt-border-strong)"
            strokeWidth="1"
            strokeDasharray="4 4"
          />
        )}
        {paceData.prevPath && (
          <path
            d={paceData.prevPath}
            fill="none"
            stroke="var(--tt-text-3)"
            strokeOpacity="0.38"
            strokeWidth="1.4"
            strokeDasharray="3 4"
          />
        )}
        {fillArea && paceData.curCoords.length > 1 && (
          <path
            d={`${paceData.curPath} L ${paceData.curCoords[paceData.curCoords.length - 1].x} ${paceData.H - 12} L ${paceData.curCoords[0].x} ${paceData.H - 12} Z`}
            fill={`url(#rdPace-${concept})`}
          />
        )}
        {paceData.curPath && (
          <path
            d={paceData.curPath}
            fill="none"
            stroke="var(--tt-accent)"
            strokeWidth={fillArea ? '2.4' : '2'}
            strokeLinecap="round"
          />
        )}
        <line
          x1={activePoint.x}
          x2={activePoint.x}
          y1={6}
          y2={paceData.H - 10}
          stroke="var(--tt-accent)"
          strokeOpacity="0.4"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        <circle cx={activePoint.x} cy={activePoint.y} r="3.6" fill="var(--tt-surface)" stroke="var(--tt-accent)" strokeWidth="2.2" />
      </svg>
    </div>
  );

  const renderCardExtras = () => (
    <>
      {view && activeAccountObj && !isCash && isCurrentMonth && (
        <StatementCard view={view} account={activeAccountObj} currency={currency} privacyBlur={privacyBlur} />
      )}
      {view && (
        <PlansCard
          view={view}
          account={account}
          currency={currency}
          privacyBlur={privacyBlur}
          onOpen={isViewer ? undefined : onOpenPlan}
        />
      )}
    </>
  );

  // ============================================================================
  // 1. DAYBREAK — Native iOS Bento & Wallet Deck (2-Zone Hero + 3-Col Bento Row)
  // ============================================================================
  const renderDaybreak = () => {
    const ringRadius = 42;
    const ringCirc = 2 * Math.PI * ringRadius;
    const ringOffset = ringCirc * (1 - budgetPct / 100);
    const subRadius = 15;
    const subCirc = 2 * Math.PI * subRadius;
    const subOffset = nextSub ? subCirc * (1 - Math.min(1, Math.max(0.08, (31 - Math.max(0, nextSub.daysLeft)) / 31))) : subCirc;

    return (
      <div className="tt-dash">
        {/* Top 2-Zone Bento: Big Ring Hero (60%) + Mini Wallet Deck (40%) */}
        <div className={`tt-db-bento-top ${accountStats.length > 0 ? '' : 'is-single'}`}>
          <div className="tt-db-hero flex-col items-stretch gap-4">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--tt-text-3)' }}>
                    {heroLabel}
                  </span>
                  <button
                    type="button"
                    onClick={onTogglePrivacy}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold"
                    style={{ backgroundColor: 'var(--tt-surface-2)', color: 'var(--tt-text-2)' }}
                  >
                    {privacyBlur ? <EyeOff size={11} /> : <Eye size={11} />}
                    <span>{privacyBlur ? 'Hidden' : 'Hide'}</span>
                  </button>
                </div>
                <button type="button" onClick={onTogglePrivacy} className="mt-1.5 flex items-baseline gap-2 text-left">
                  <span className="tt-db-timer tt-mono">
                    <Priv on={privacyBlur} mask="••••••">
                      <NumberFlow value={heroAmount} format={{ maximumFractionDigits: 2 }} />
                    </Priv>
                  </span>
                  <span className="text-[13px] font-bold" style={{ color: 'var(--tt-text-3)' }}>{currency}</span>
                </button>
                <div className="text-[12px] mt-1" style={{ color: 'var(--tt-text-2)' }}>
                  <Priv on={privacyBlur} mask="••••">{heroSub}</Priv>
                </div>
                {heroToPay !== null && (
                  <div
                    className="text-[11px] font-bold mt-0.5"
                    data-testid="hero-to-pay"
                    style={{ color: heroToPay > 0 ? 'var(--tt-accent)' : 'var(--tt-ok)' }}
                  >
                    {heroToPay > 0 ? (
                      <>Card to pay: <Priv on={privacyBlur} mask="••••">{formatAmt(heroToPay)} {currency}</Priv></>
                    ) : (
                      'Card settled · nothing to pay'
                    )}
                  </div>
                )}
                {heroCredit !== null && (
                  <div className="text-[11px] mt-0.5" style={{ color: heroCredit < 0 ? 'var(--tt-danger)' : 'var(--tt-text-3)' }}>
                    Avail credit: <Priv on={privacyBlur} mask="••••">{formatAmt(heroCredit)} / {formatAmt(activeAccountObj.creditLimit)} {currency}</Priv>
                  </div>
                )}
                {heroHeld > 0 && (
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--tt-text-3)' }}>
                    Installments held: <Priv on={privacyBlur} mask="••••">{formatAmt(heroHeld)} {currency}</Priv>
                  </div>
                )}
              </div>

              {meterShown && (
                <div className="tt-ring-wrap-lg" aria-label={`${budgetPct}% used`}>
                  <svg width="100%" height="100%" viewBox="0 0 100 100">
                    <circle cx="50" cy="50" r={ringRadius} fill="none" stroke="var(--tt-surface-2)" strokeWidth="8" />
                    <circle
                      cx="50"
                      cy="50"
                      r={ringRadius}
                      fill="none"
                      stroke={budgetPct > 90 ? 'var(--tt-danger)' : 'var(--tt-accent)'}
                      strokeWidth="8"
                      strokeLinecap="round"
                      strokeDasharray={ringCirc}
                      strokeDashoffset={ringOffset}
                      transform="rotate(-90 50 50)"
                      style={{ transition: 'stroke-dashoffset 480ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                    />
                  </svg>
                  <div className="tt-ring-center tt-mono">
                    <span className="text-[18px]"><Priv on={privacyBlur} mask="••">{budgetPct}</Priv>%</span>
                    <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--tt-text-3)' }}>used</span>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                data-flip-tile="income"
                onClick={(e) => onOpenBreakdown('income', e.currentTarget.getBoundingClientRect())}
                className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-left transition-transform active:scale-[0.98]"
                style={{ backgroundColor: 'var(--tt-ok-soft)', opacity: activeFlipMode === 'income' ? 0 : 1 }}
              >
                <span className="inline-flex items-center gap-1.5 text-[12px] font-bold tt-pos">
                  <TrendingUp size={14} /> Income
                </span>
                <span className="tt-mono text-[14px] font-extrabold tt-pos">
                  <Priv on={privacyBlur} mask="••••">+{formatAmt(monthIncome)}</Priv>
                </span>
              </button>
              <button
                type="button"
                data-flip-tile="spent"
                onClick={(e) => onOpenBreakdown('spent', e.currentTarget.getBoundingClientRect())}
                className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-left transition-transform active:scale-[0.98]"
                style={{ backgroundColor: 'var(--tt-surface-2)', opacity: activeFlipMode === 'spent' ? 0 : 1 }}
              >
                <span className="inline-flex items-center gap-1.5 text-[12px] font-bold" style={{ color: 'var(--tt-text-2)' }}>
                  <TrendingDown size={14} className="tt-neg" /> Spent
                </span>
                <span className="tt-mono text-[14px] font-extrabold">
                  <Priv on={privacyBlur} mask="••••">−{formatAmt(monthSpent)}</Priv>
                </span>
              </button>
            </div>
          </div>

          {/* Right Zone: Stacked Mini Wallet Deck */}
          {accountStats.length > 0 && (
            <div className="tt-db-wallet-deck">
              <div className="flex items-center justify-between px-1 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--tt-text-3)' }}>
                  Wallets
                </span>
                {account !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setAccount('all')}
                    className="text-[11px] font-bold"
                    style={{ color: 'var(--tt-accent)' }}
                  >
                    Show All
                  </button>
                )}
              </div>
              {accountStats.map((acc) => {
                const active = account === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setAccount(active ? 'all' : acc.id)}
                    className={`tt-db-wallet-card ${active ? 'active' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          className="w-7 h-7 rounded-xl inline-flex items-center justify-center shrink-0"
                          style={{ backgroundColor: active ? 'var(--tt-accent)' : 'var(--tt-surface-2)', color: active ? 'var(--tt-accent-fg)' : acc.color }}
                        >
                          {acc.isAccCash ? <Banknote size={14} /> : <CreditCard size={14} />}
                        </span>
                        <span className="text-[13px] font-bold truncate">{acc.name}</span>
                      </span>
                      <span className="tt-mono text-[13px] font-extrabold shrink-0">
                        <Priv on={privacyBlur} mask="••••">{formatAmt(acc.displayVal)}</Priv>
                      </span>
                    </div>
                    {!acc.isAccCash && isCurrentMonth && (
                      <div className="flex items-center justify-between gap-2 text-[11px] mt-1 pl-9">
                        <span style={{ color: 'var(--tt-text-3)' }}>Spent</span>
                        <span
                          className="tt-mono font-bold"
                          data-testid="account-to-pay"
                          style={{ color: (Number(acc.cardToPay) || 0) > 0 ? 'var(--tt-accent)' : 'var(--tt-ok)' }}
                        >
                          {(Number(acc.cardToPay) || 0) > 0 ? (
                            <>To pay <Priv on={privacyBlur} mask="••••">{formatAmt(acc.cardToPay)}</Priv></>
                          ) : (
                            'Settled'
                          )}
                        </span>
                      </div>
                    )}
                    {!acc.isAccCash && acc.limit > 0 && (
                      <div className="h-1.5 rounded-full overflow-hidden mt-2" style={{ backgroundColor: 'var(--tt-surface-2)' }}>
                        <div className="h-full rounded-full" style={{ width: `${Math.max(4, acc.pct)}%`, backgroundColor: acc.color }} />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Middle 3-Column Bento Row */}
        <div className="tt-db-bento-mid">
          <div className="tt-card p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[12px] font-bold">Spending Pace</span>
              <span className="tt-mono text-[11px] font-bold" style={{ color: paceDelta !== null && paceDelta < 0 ? 'var(--tt-danger)' : 'var(--tt-ok)' }}>
                {paceDelta === null ? `${daysRemaining}d left` : paceDelta >= 0 ? `−${formatEGP(paceDelta)}` : `+${formatEGP(Math.abs(paceDelta))}`}
              </span>
            </div>
            {renderPaceSvg({ fillArea: true, height: 92 })}
          </div>

          <div className="tt-card p-3.5 flex flex-col justify-between gap-3">
            {nextSub ? (
              <button type="button" onClick={onNavigateSubscriptions} className="flex items-center gap-3 text-left">
                <div className="relative w-10 h-10 shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 36 36" className="w-10 h-10 -rotate-90">
                    <circle cx="18" cy="18" r={subRadius} fill="none" stroke="var(--tt-surface-2)" strokeWidth="3.5" />
                    <circle cx="18" cy="18" r={subRadius} fill="none" stroke={nextSub.daysLeft < 0 ? 'var(--tt-warn)' : 'var(--tt-accent)'} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={subCirc} strokeDashoffset={subOffset} />
                  </svg>
                  <span className="absolute text-[9.5px] font-bold tt-mono">{nextSub.daysLeft < 0 ? `${-nextSub.daysLeft}d!` : `${nextSub.daysLeft}d`}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--tt-text-3)' }}>Next Renewal</div>
                  <div className="text-[13px] font-bold truncate">{nextSub.name}</div>
                  <div className="text-[11px] tt-mono" style={{ color: 'var(--tt-text-2)' }}>
                    <Priv on={privacyBlur} mask="••••">{formatAmt(nextSub.amount)} {currency}</Priv>
                  </div>
                </div>
              </button>
            ) : (
              <div className="text-[12px]" style={{ color: 'var(--tt-text-3)' }}>No upcoming renewals</div>
            )}

            {!isViewer && (
              <motion.button
                type="button"
                onClick={handleStreakTap}
                animate={streakAnimating ? { scale: [1, 1.04, 0.98, 1] } : { scale: 1 }}
                transition={prefersReducedMotion ? { duration: 0 } : scaleSpring({ type: 'spring', stiffness: 420, damping: 24 }, speedNum)}
                className="flex items-center justify-between pt-2.5 border-t"
                style={{ borderColor: 'var(--tt-divider)' }}
              >
                <span className="inline-flex items-center gap-1.5 text-[12px] font-bold">
                  <Flame size={14} style={{ color: 'var(--tt-warn)' }} />
                  {streakInfo.streak}d Streak
                </span>
                <span className="flex items-center gap-1">
                  {streakInfo.week.map((d) => (
                    <span
                      key={d.date}
                      className="w-3.5 h-3.5 rounded-full inline-flex items-center justify-center"
                      style={{
                        backgroundColor: d.on ? 'var(--tt-ok)' : 'var(--tt-surface-2)',
                        color: '#FFFFFF',
                      }}
                    >
                      {d.on && <Check size={8} strokeWidth={3} />}
                    </span>
                  ))}
                </span>
              </motion.button>
            )}
          </div>

          <div className="tt-card p-3.5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold">Top Categories</span>
              <button type="button" onClick={() => onNavigateActivity()} className="text-[11px] font-semibold" style={{ color: 'var(--tt-accent)' }}>All</button>
            </div>
            {topCats.length === 0 ? (
              <div className="text-[12px] py-4 text-center" style={{ color: 'var(--tt-text-3)' }}>No expenses</div>
            ) : (
              topCats.slice(0, 3).map((c) => (
                <button key={c.cat} type="button" onClick={() => onNavigateActivity({ category: c.cat })} className="w-full text-left">
                  <div className="flex justify-between text-[11.5px] mb-1">
                    <span className="font-semibold truncate">{c.cat}</span>
                    <span className="tt-mono font-bold">{c.pct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--tt-surface-2)' }}>
                    <div className="h-full rounded-full" style={{ width: `${c.pct}%`, backgroundColor: c.color }} />
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {renderCardExtras()}

        {/* Bottom: Latest Transactions inset card */}
        <div className="tt-card p-3.5">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-[14px] font-bold">Latest Transactions</h3>
            <button
              type="button"
              onClick={() => onNavigateActivity()}
              className="text-[11.5px] font-semibold inline-flex items-center gap-0.5"
              style={{ color: 'var(--tt-accent)' }}
            >
              See all <ChevronRight size={13} />
            </button>
          </div>
          {latestSix.length === 0 ? (
            <div className="text-[12px] py-3 text-center" style={{ color: 'var(--tt-text-3)' }}>No entries this month.</div>
          ) : (
            <div className="space-y-2">
              {latestSix.slice(0, 5).map((tx, idx) => (
                <SwipeableTxRow
                  key={tx.id}
                  tx={tx}
                  accounts={accounts}
                  catOrder={catOrder}
                  currency={currency}
                  onEdit={onEditTx}
                  onDelete={onDeleteTx}
                  onInstallments={onInstallmentsTx}
                  privacyBlur={privacyBlur}
                  showSwipeHint={idx === 0 && !hasSwipedHint}
                  onFirstSwipe={onFirstSwipe}
                  showDate
                  isViewer={isViewer}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  // ============================================================================
  // 2. ATELIER — Editorial Broadsheet (ZERO card boxes, ZERO drop shadows, ZERO pills)
  // ============================================================================
  const renderAtelier = () => {
    const todayDate = (() => {
      const [y, m, d] = today.split('-').map(Number);
      return y && m && d ? new Date(y, m - 1, d) : new Date();
    })();
    const todayFormatted = todayDate.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
    const editorialHeadline =
      paceDelta !== null && paceDelta >= 0
        ? `Under pace by ${formatEGP(paceDelta)} ${currency} with ${daysRemaining} days left.`
        : paceDelta !== null
          ? `Running ${formatEGP(Math.abs(paceDelta))} ${currency} ahead of budget pace.`
          : `${monthEntries.length} ${monthEntries.length === 1 ? 'entry' : 'entries'} recorded in ${monthLabel}.`;

    return (
      <div className="tt-at-broadsheet">
        {/* Masthead */}
        <div className="tt-at-masthead">
          <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--tt-text-3)' }}>
            <span>{todayFormatted}</span>
            <span>{monthLabel} Edition</span>
          </div>
          <h2 className="tt-at-headline mt-2">{editorialHeadline}</h2>
        </div>

        {/* Plain Underlined Account Text Links (NOT pills) */}
        {accounts.length > 1 && (
          <div className="tt-at-tabs" role="tablist" aria-label="Accounts">
            {chipItems.map((acc) => (
              <button
                key={acc.id}
                type="button"
                role="tab"
                aria-selected={account === acc.id}
                onClick={() => setAccount(acc.id)}
                className={`tt-at-tab ${account === acc.id ? 'active' : ''}`}
              >
                {acc.name}
              </button>
            ))}
          </div>
        )}

        {/* 3-Column Newspaper Balance Folio */}
        <div className="tt-at-folio">
          <div className="tt-at-folio-cell">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: 'var(--tt-text-3)' }}>
                {heroLabel}
              </span>
              <button type="button" onClick={onTogglePrivacy} className="text-[10.5px] underline" style={{ color: 'var(--tt-text-3)' }}>
                {privacyBlur ? 'Show' : 'Hide'}
              </button>
            </div>
            <div className="tt-serif mt-1" style={{ fontSize: 40, fontWeight: 600, lineHeight: 1.05, letterSpacing: '-0.025em' }}>
              <Priv on={privacyBlur} mask="••••••">
                <NumberFlow value={heroAmount} format={{ maximumFractionDigits: 2 }} />
              </Priv>
            </div>
            <div className="text-[11.5px] mt-1" style={{ color: 'var(--tt-text-2)' }}>
              {currency} · <Priv on={privacyBlur} mask="••••">{heroSub}</Priv>
            </div>
          </div>

          <div className="tt-at-folio-cell flex flex-col justify-between gap-2">
            <button
              type="button"
              data-flip-tile="income"
              onClick={(e) => onOpenBreakdown('income', e.currentTarget.getBoundingClientRect())}
              className="flex items-baseline justify-between text-left w-full"
            >
              <span className="text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--tt-text-3)' }}>Inflow</span>
              <span className="tt-serif tt-pos text-[20px] font-semibold">
                <Priv on={privacyBlur} mask="••••">+{formatAmt(monthIncome)}</Priv>
              </span>
            </button>
            <div className="h-px" style={{ backgroundColor: 'var(--tt-divider)' }} />
            <button
              type="button"
              data-flip-tile="spent"
              onClick={(e) => onOpenBreakdown('spent', e.currentTarget.getBoundingClientRect())}
              className="flex items-baseline justify-between text-left w-full"
            >
              <span className="text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--tt-text-3)' }}>Outflow</span>
              <span className="tt-serif text-[20px] font-semibold">
                <Priv on={privacyBlur} mask="••••">−{formatAmt(monthSpent)}</Priv>
              </span>
            </button>
          </div>

          <div className="tt-at-folio-cell flex flex-col justify-between">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--tt-text-3)' }}>
                Daily Allowance
              </div>
              <div className="tt-serif text-[24px] font-semibold mt-0.5" style={{ color: 'var(--tt-accent)' }}>
                <Priv on={privacyBlur} mask="••••">{formatEGP(dailySafe)} {currency}</Priv>
              </div>
            </div>
            <div>
              <div className="flex justify-between text-[10.5px] tt-mono mb-1" style={{ color: 'var(--tt-text-3)' }}>
                <span>{budgetPct}% used</span>
                <span>{daysRemaining}d left</span>
              </div>
              <div className="h-[2px] w-full" style={{ backgroundColor: 'var(--tt-divider)' }}>
                <div className="h-full" style={{ width: `${budgetPct}%`, backgroundColor: 'var(--tt-accent)' }} />
              </div>
            </div>
          </div>
        </div>

        {/* 2-Column Newspaper Body (62% Register | 38% Margin Notes) */}
        <div className="tt-at-columns">
          <div className="tt-at-col-main">
            <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--tt-text)' }}>
              <h3 className="tt-serif text-[17px] font-semibold">Recent Ledger Register</h3>
              <button
                type="button"
                onClick={() => onNavigateActivity()}
                className="text-[10.5px] font-bold uppercase tracking-[0.1em] underline"
                style={{ color: 'var(--tt-accent)' }}
              >
                Full Register →
              </button>
            </div>
            {latestSix.length === 0 ? (
              <div className="text-[12.5px] py-6 text-center" style={{ color: 'var(--tt-text-3)' }}>No entries recorded.</div>
            ) : (
              <div>
                {latestSix.map((tx) => {
                  const d = new Date(`${tx.date}T00:00:00`);
                  const dayNum = Number.isNaN(d.getTime()) ? tx.date.slice(8, 10) : String(d.getDate());
                  const dow = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { weekday: 'short' });
                  return (
                    <div
                      key={tx.id}
                      role={!isViewer ? 'button' : undefined}
                      tabIndex={!isViewer ? 0 : undefined}
                      onClick={() => !isViewer && onEditTx?.(tx)}
                      onKeyDown={(e) => { if (!isViewer && e.key === 'Enter') onEditTx?.(tx); }}
                      className="tt-ts-at-row cursor-pointer"
                    >
                      <div className="tt-ts-at-date">
                        <div className="tt-ts-at-day">{dayNum}</div>
                        <div className="tt-ts-at-dow">{dow}</div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold truncate">{tx.title}</div>
                        <div className="text-[11px] truncate" style={{ color: 'var(--tt-text-3)' }}>
                          {tx.displayCategory || tx.category} · {tx.account}
                        </div>
                      </div>
                      <div className={`tt-mono text-[14px] font-bold whitespace-nowrap ${tx.type === 'income' ? 'tt-pos' : ''}`}>
                        <Priv on={privacyBlur} mask="••••">
                          {tx.type === 'income' ? '+' : '−'}{formatAmt(tx.origAmount ?? tx.amount)}
                        </Priv>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pt-5">
              <div className="flex items-center justify-between pb-1.5 mb-2 border-b" style={{ borderColor: 'var(--tt-divider)' }}>
                <span className="text-[10.5px] font-bold uppercase tracking-[0.12em]" style={{ color: 'var(--tt-text-3)' }}>
                  Cumulative Spend Curve
                </span>
                <span className="tt-mono text-[11px]" style={{ color: 'var(--tt-text-2)' }}>
                  {monthShort} {activeDay}: <Priv on={privacyBlur} mask="••••">{formatEGP(activePoint.value)} {currency}</Priv>
                </span>
              </div>
              {renderPaceSvg({ fillArea: false, height: 100 })}
            </div>
          </div>

          <aside className="tt-at-col-side">
            <div className="pb-2 border-b" style={{ borderColor: 'var(--tt-text)' }}>
              <h3 className="tt-serif text-[17px] font-semibold">Expenditure Index</h3>
            </div>
            {topCats.length === 0 ? (
              <div className="text-[12px] py-4" style={{ color: 'var(--tt-text-3)' }}>No expenses</div>
            ) : (
              <div>
                {topCats.map((item, idx) => (
                  <button
                    key={item.cat}
                    type="button"
                    onClick={() => onNavigateActivity({ category: item.cat })}
                    className="tt-at-row"
                  >
                    <div className="flex-1 min-w-0 pr-2">
                      <div className="flex items-baseline gap-2">
                        <span className="tt-mono text-[10.5px]" style={{ color: 'var(--tt-accent)' }}>
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="text-[13px] font-semibold truncate">{item.cat}</span>
                      </div>
                      <div className="h-[2px] w-full mt-1.5" style={{ backgroundColor: 'var(--tt-divider)' }}>
                        <div className="h-full" style={{ width: `${item.pct}%`, backgroundColor: 'var(--tt-accent)' }} />
                      </div>
                    </div>
                    <span className="tt-mono text-[13px] font-bold shrink-0">
                      <Priv on={privacyBlur} mask="••••">{formatAmt(item.amount)}</Priv>
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="mt-4 pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--tt-divider)' }}>
              {nextSub && (
                <button type="button" onClick={onNavigateSubscriptions} className="w-full text-left">
                  <div className="text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--tt-text-3)' }}>
                    Next Scheduled Renewal
                  </div>
                  <div className="flex justify-between items-baseline mt-0.5">
                    <span className="tt-serif text-[15px] font-semibold">{nextSub.name}</span>
                    <span className="tt-mono text-[13px] font-bold" style={{ color: 'var(--tt-accent)' }}>
                      <Priv on={privacyBlur} mask="••••">{formatAmt(nextSub.amount)}</Priv>
                    </span>
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--tt-text-3)' }}>
                    {nextSub.daysLeft < 0 ? `${-nextSub.daysLeft} days overdue` : `Due in ${nextSub.daysLeft} days`}
                  </div>
                </button>
              )}

              {!isViewer && (
                <button type="button" onClick={handleStreakTap} className="w-full text-left pt-2 border-t" style={{ borderColor: 'var(--tt-divider)' }}>
                  <div className="text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: 'var(--tt-text-3)' }}>
                    Logging Cadence
                  </div>
                  <div className="tt-serif text-[15px] font-semibold mt-0.5">
                    {streakInfo.streak}-day streak <span className="text-[11.5px] font-sans font-normal" style={{ color: 'var(--tt-text-3)' }}>(best {streakInfo.best}d)</span>
                  </div>
                </button>
              )}
            </div>

            <div className="mt-4 space-y-3">{renderCardExtras()}</div>
          </aside>
        </div>
      </div>
    );
  };

  // ============================================================================
  // 3. SAGE — Nordic Botanical Sanctuary (Centered Hero + Thick Timeline + 50/50 Scale Split)
  // ============================================================================
  const renderSage = () => {
    const flowTotal = Math.max(1, monthIncome + monthSpent);
    const incPct = Math.round((monthIncome / flowTotal) * 100);
    const expPct = 100 - incPct;

    return (
      <div className="tt-dash">
        {/* Centered Sanctuary Hero */}
        <div className="tt-sg-sanctuary">
          {accounts.length > 1 && (
            <div className="flex justify-center overflow-x-auto no-scrollbar">
              <div className="inline-flex gap-1 p-1 rounded-full" style={{ backgroundColor: 'var(--tt-surface-2)' }}>
                {chipItems.map((acc) => {
                  const active = account === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setAccount(acc.id)}
                      className="px-3.5 py-1 rounded-full text-[12px] font-bold transition-colors whitespace-nowrap"
                      style={{
                        backgroundColor: active ? 'var(--tt-accent)' : 'transparent',
                        color: active ? 'var(--tt-accent-fg)' : 'var(--tt-text-2)',
                      }}
                    >
                      {acc.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="text-center">
            <div className="text-[11px] font-bold uppercase tracking-widest" style={{ color: 'var(--tt-text-3)' }}>
              {heroLabel}
            </div>
            <button type="button" onClick={onTogglePrivacy} className="tt-mono text-[40px] font-extrabold leading-tight mt-1">
              <Priv on={privacyBlur} mask="••••••">
                <NumberFlow value={heroAmount} format={{ maximumFractionDigits: 2 }} />
              </Priv>
              <span className="text-[15px] font-semibold ml-1.5" style={{ color: 'var(--tt-text-3)' }}>{currency}</span>
            </button>
            <div className="flex items-center justify-center gap-2 mt-1.5">
              <span className="text-[12px]" style={{ color: 'var(--tt-text-2)' }}>
                <Priv on={privacyBlur} mask="••••">{heroSub}</Priv>
              </span>
              <button
                type="button"
                onClick={onTogglePrivacy}
                className="px-2.5 py-0.5 rounded-full text-[11px] font-bold"
                style={{ backgroundColor: 'var(--tt-accent-soft)', color: 'var(--tt-accent)' }}
              >
                {privacyBlur ? 'Show' : 'Hide'}
              </button>
            </div>
          </div>

          {/* Thick 14px Monthly Rhythm Timeline with Floating Today Bubble */}
          <div className="pt-5">
            <div className="tt-sg-track-lg">
              <div
                className="tt-sg-fill"
                style={{
                  width: `${budgetPct}%`,
                  background: budgetPct > 90 ? 'var(--tt-danger)' : 'var(--tt-accent)',
                }}
              />
              {isCurrentMonth && (
                <div className="tt-sg-today-wrap" style={{ left: `${dayPct}%` }}>
                  <span className="tt-sg-today-bubble tt-mono">Day {currentDay}</span>
                  <span className="tt-sg-break-mark-lg" />
                </div>
              )}
            </div>
            <div className="flex flex-wrap justify-center gap-2 mt-4">
              <span className="tt-sg-stat-pill">Used: <strong className="tt-mono">{budgetPct}%</strong></span>
              <span className="tt-sg-stat-pill">Safe Daily: <strong className="tt-mono"><Priv on={privacyBlur} mask="••••">{formatEGP(dailySafe)} {currency}</Priv></strong></span>
              <span className="tt-sg-stat-pill">Remaining: <strong className="tt-mono">{daysRemaining}d</strong></span>
            </div>
          </div>
        </div>

        {/* 50/50 Organic Split Cards */}
        <div className="tt-sg-split">
          {/* Left: Cashflow Balance Scale + Pace Curve */}
          <div className="tt-ts-sg-card p-4 flex flex-col gap-3">
            <h3 className="text-[14px] font-bold">Cashflow Balance Scale</h3>
            <div className="tt-sg-scale">
              <div className="tt-sg-scale-in" style={{ width: `${incPct}%` }} />
              <div className="tt-sg-scale-out" style={{ width: `${expPct}%` }} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-flip-tile="income"
                onClick={(e) => onOpenBreakdown('income', e.currentTarget.getBoundingClientRect())}
                className="px-3 py-2 rounded-2xl text-left"
                style={{ backgroundColor: 'var(--tt-ok-soft)' }}
              >
                <div className="text-[10.5px] font-bold tt-pos">Income ({incPct}%)</div>
                <div className="tt-mono text-[15px] font-extrabold tt-pos">
                  <Priv on={privacyBlur} mask="••••">+{formatAmt(monthIncome)}</Priv>
                </div>
              </button>
              <button
                type="button"
                data-flip-tile="spent"
                onClick={(e) => onOpenBreakdown('spent', e.currentTarget.getBoundingClientRect())}
                className="px-3 py-2 rounded-2xl text-left"
                style={{ backgroundColor: 'var(--tt-surface-2)' }}
              >
                <div className="text-[10.5px] font-bold" style={{ color: 'var(--tt-text-3)' }}>Spent ({expPct}%)</div>
                <div className="tt-mono text-[15px] font-extrabold">
                  <Priv on={privacyBlur} mask="••••">−{formatAmt(monthSpent)}</Priv>
                </div>
              </button>
            </div>
            <div className="pt-1">{renderPaceSvg({ fillArea: true, height: 96 })}</div>
          </div>

          {/* Right: Rhythm, Renewals & Thick Category Capsules */}
          <div className="tt-ts-sg-card p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[14px] font-bold">Spending Rhythm</h3>
              <button type="button" onClick={() => onNavigateActivity()} className="text-[11.5px] font-bold" style={{ color: 'var(--tt-accent)' }}>
                Explore →
              </button>
            </div>
            {topCats.length === 0 ? (
              <div className="text-[12px] py-3 text-center" style={{ color: 'var(--tt-text-3)' }}>No expenses yet</div>
            ) : (
              <div className="space-y-2.5">
                {topCats.slice(0, 4).map((item) => (
                  <button
                    key={item.cat}
                    type="button"
                    onClick={() => onNavigateActivity({ category: item.cat })}
                    className="w-full text-left"
                  >
                    <div className="flex justify-between text-[12.5px] mb-1">
                      <span className="font-bold">{item.cat}</span>
                      <span className="tt-mono font-bold"><Priv on={privacyBlur} mask="••••">{formatAmt(item.amount)}</Priv></span>
                    </div>
                    <div className="h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--tt-surface-2)' }}>
                      <div className="h-full rounded-full" style={{ width: `${Math.max(5, item.pct)}%`, backgroundColor: item.color }} />
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="mt-auto pt-3 border-t flex flex-wrap gap-2" style={{ borderColor: 'var(--tt-divider)' }}>
              {nextSub && (
                <button type="button" onClick={onNavigateSubscriptions} className="tt-sg-stat-pill">
                  <Sparkles size={12} style={{ color: 'var(--tt-accent)' }} />
                  <span>{nextSub.name} · {nextSub.daysLeft < 0 ? `${-nextSub.daysLeft}d late` : `in ${nextSub.daysLeft}d`}</span>
                </button>
              )}
              {!isViewer && (
                <button type="button" onClick={handleStreakTap} className="tt-sg-stat-pill">
                  <Flame size={12} style={{ color: 'var(--tt-warn)' }} />
                  <span>{streakInfo.streak}d streak</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {renderCardExtras()}

        {/* Recent Moments with Proportional Spend Bars */}
        <div className="tt-ts-sg-card">
          <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: 'var(--tt-divider)' }}>
            <h3 className="text-[14px] font-bold">Recent Moments</h3>
            <button type="button" onClick={() => onNavigateActivity()} className="text-[11.5px] font-bold" style={{ color: 'var(--tt-accent)' }}>
              See all →
            </button>
          </div>
          {latestSix.length === 0 ? (
            <div className="p-5 text-center text-[12px]" style={{ color: 'var(--tt-text-3)' }}>No transactions yet</div>
          ) : (
            latestSix.slice(0, 5).map((tx) => {
              const maxAmt = Math.max(1, ...latestSix.map((x) => x.origAmount ?? x.amount));
              const wPct = Math.max(6, Math.round(((tx.origAmount ?? tx.amount) / maxAmt) * 100));
              return (
                <div
                  key={tx.id}
                  role={!isViewer ? 'button' : undefined}
                  tabIndex={!isViewer ? 0 : undefined}
                  onClick={() => !isViewer && onEditTx?.(tx)}
                  onKeyDown={(e) => { if (!isViewer && e.key === 'Enter') onEditTx?.(tx); }}
                  className="tt-ts-sg-row cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-bold truncate">{tx.title}</div>
                      <div className="text-[11px]" style={{ color: 'var(--tt-text-3)' }}>
                        {tx.date.slice(5)} · {tx.displayCategory || tx.category} · {tx.account}
                      </div>
                    </div>
                    <span className={`tt-mono text-[14px] font-bold shrink-0 ${tx.type === 'income' ? 'tt-pos' : ''}`}>
                      <Priv on={privacyBlur} mask="••••">
                        {tx.type === 'income' ? '+' : '−'}{formatAmt(tx.origAmount ?? tx.amount)}
                      </Priv>
                    </span>
                  </div>
                  <div className="tt-ts-sg-dur-track">
                    <div
                      className="tt-ts-sg-dur-fill"
                      style={{ width: `${wPct}%`, background: tx.type === 'income' ? 'var(--tt-ok)' : 'var(--tt-accent)' }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  // ============================================================================
  // 4. SLATE — Pro Financial Terminal (Command Bar + 3-Col Telemetry + 58/42 Tables)
  // ============================================================================
  const renderSlate = () => {
    const sw = 128;
    const sh = 46;
    const maxSpark = Math.max(dailySafe * 1.25, ...sparkData.map((x) => x.amt), 100);
    const barW = sparkData.length ? Math.max(8, Math.floor((sw - (sparkData.length - 1) * 5) / sparkData.length)) : 12;
    const safeY = dailySafe > 0 ? sh - Math.round((dailySafe / maxSpark) * (sh - 6)) - 2 : null;

    return (
      <div className="tt-dash">
        {/* Single-Row Studio Command Bar */}
        <div className="tt-sl-cmdbar">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {chipItems.map((acc) => {
              const active = account === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => setAccount(acc.id)}
                  className={`tt-sl-tab ${active ? 'active' : ''}`}
                >
                  {acc.name.toUpperCase()}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 shrink-0 tt-mono">
            <span className="text-[10.5px] font-bold px-2 py-1 rounded-[6px]" style={{ backgroundColor: 'var(--tt-surface-2)', color: budgetPct > 90 ? 'var(--tt-danger)' : 'var(--tt-text-2)' }}>
              BUDGET {budgetPct}%
            </span>
            <button
              type="button"
              onClick={onTogglePrivacy}
              className="text-[10.5px] font-bold px-2 py-1 rounded-[6px] border"
              style={{ borderColor: 'var(--tt-border-strong)', color: 'var(--tt-text-2)' }}
            >
              {privacyBlur ? 'SHOW' : 'MASK'}
            </button>
          </div>
        </div>

        {/* 3-Column Studio Telemetry Grid (50% Banner | 25% KV Box | 25% Accounts Table) */}
        <div className="tt-sl-telemetry">
          <div className="tt-sl-banner">
            <div className="tt-sl-banner-top">
              <div className="min-w-0 flex-1">
                <div className="tt-sl-status tt-mono">
                  <span className={`tt-live-dot ${budgetPct > 90 ? 'is-idle' : 'is-live'}`} />
                  <span>{heroLabel}</span>
                </div>
                <button type="button" onClick={onTogglePrivacy} className="tt-sl-timer tt-mono text-left">
                  <Priv on={privacyBlur} mask="••••••">
                    <NumberFlow value={heroAmount} format={{ maximumFractionDigits: 2 }} />
                  </Priv>{' '}
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--tt-banner-muted)' }}>{currency}</span>
                </button>
                <div className="tt-sl-sub tt-mono">
                  <Priv on={privacyBlur} mask="••••">{heroSub}</Priv>
                </div>
              </div>
              <div className="shrink-0 flex flex-col items-end">
                <div className="tt-mono text-[9.5px] font-bold uppercase tracking-wider mb-1" style={{ color: 'var(--tt-banner-muted)' }}>
                  7D SPEND
                </div>
                <svg width={sw} height={sh} viewBox={`0 0 ${sw} ${sh}`} aria-label="Last 7 days spending">
                  {safeY !== null && safeY > 2 && safeY < sh - 2 && (
                    <line x1="0" y1={safeY} x2={sw} y2={safeY} stroke="var(--tt-border-strong)" strokeDasharray="3 3" strokeWidth="1" />
                  )}
                  {sparkData.map((d, idx) => {
                    const bh = Math.max(4, Math.round((d.amt / maxSpark) * (sh - 6)));
                    const x = idx * (barW + 5);
                    const y = sh - bh - 1;
                    const fill = dailySafe > 0 && d.amt > dailySafe ? 'var(--tt-danger)' : 'var(--tt-accent)';
                    return (
                      <rect key={d.date} x={x} y={y} width={barW} height={bh} rx="2" fill={fill} opacity="0.92">
                        <title>{`${d.label}: ${formatAmt(d.amt)} ${currency}`}</title>
                      </rect>
                    );
                  })}
                </svg>
              </div>
            </div>
            <div className="tt-sl-actions">
              <button type="button" className="tt-sl-btn-sec" onClick={(e) => onOpenBreakdown('income', e.currentTarget.getBoundingClientRect())}>
                <TrendingUp size={13} className="tt-pos" /> <span>INCOME</span>
              </button>
              <button type="button" className="tt-sl-btn-sec" onClick={(e) => onOpenBreakdown('spent', e.currentTarget.getBoundingClientRect())}>
                <TrendingDown size={13} className="tt-neg" /> <span>SPENT</span>
              </button>
            </div>
          </div>

          {/* Middle: Dense 4-Row Key-Value Telemetry Box */}
          <div className="tt-sl-kv-box">
            <div className="tt-sl-kv-row">
              <span className="tt-sl-kv-k">SAFE / DAY</span>
              <span className="tt-sl-kv-v tt-acc"><Priv on={privacyBlur} mask="••••">{formatEGP(dailySafe)}</Priv></span>
            </div>
            <div className="tt-sl-kv-row">
              <span className="tt-sl-kv-k">INFLOW</span>
              <span className="tt-sl-kv-v tt-pos"><Priv on={privacyBlur} mask="••••">+{formatAmt(monthIncome)}</Priv></span>
            </div>
            <div className="tt-sl-kv-row">
              <span className="tt-sl-kv-k">OUTFLOW</span>
              <span className="tt-sl-kv-v"><Priv on={privacyBlur} mask="••••">−{formatAmt(monthSpent)}</Priv></span>
            </div>
            <button type="button" onClick={handleStreakTap} className="tt-sl-kv-row w-full text-left cursor-pointer">
              <span className="tt-sl-kv-k">STREAK</span>
              <span className="tt-sl-kv-v" style={{ color: 'var(--tt-warn)' }}>{streakInfo.streak}D</span>
            </button>
          </div>

          {/* Right: Accounts Matrix Mini-Table */}
          <div className="tt-ts-sl-wrap">
            <table className="tt-ts-sl-table" style={{ minWidth: 0 }}>
              <thead>
                <tr>
                  <th>Account</th>
                  <th style={{ textAlign: 'right' }}>Val</th>
                  <th style={{ textAlign: 'right' }}>%</th>
                </tr>
              </thead>
              <tbody>
                {accountStats.map((acc) => (
                  <tr
                    key={acc.id}
                    className="cursor-pointer"
                    style={account === acc.id ? { background: 'var(--tt-accent-soft)' } : undefined}
                    onClick={() => setAccount(account === acc.id ? 'all' : acc.id)}
                  >
                    <td className="font-semibold truncate max-w-[90px]">{acc.name}</td>
                    <td className="tt-mono font-bold" style={{ textAlign: 'right' }}>
                      <Priv on={privacyBlur} mask="•••">{formatEGP(acc.displayVal)}</Priv>
                    </td>
                    <td className="tt-mono" style={{ textAlign: 'right', color: 'var(--tt-text-3)', fontSize: 11 }}>
                      {acc.limit > 0 ? `${acc.pct}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 4-Cell Segmented Command Strip */}
        <div className="tt-sl-strip tt-mono">
          <button type="button" className="tt-sl-strip-btn" onClick={() => onNavigateActivity()}>
            <ListFilter size={13} className="tt-acc" /> <span>LEDGER</span>
          </button>
          <button type="button" className="tt-sl-strip-btn" onClick={onNavigateBudget}>
            <Wallet size={13} /> <span>BUDGET</span>
          </button>
          <button type="button" className="tt-sl-strip-btn" onClick={onNavigateSubscriptions}>
            <Repeat size={13} /> <span>SUBS</span>
          </button>
          <button type="button" className="tt-sl-strip-btn" onClick={handleStreakTap}>
            <Flame size={13} style={{ color: 'var(--tt-warn)' }} /> <span>{streakInfo.streak}D</span>
          </button>
        </div>

        {/* 58% / 42% Studio Workspace */}
        <div className="tt-sl-workspace">
          <div className="space-y-3 min-w-0">
            <div className="tt-ts-sl-wrap">
              <div className="flex items-center justify-between px-3 py-2 border-b" style={{ borderColor: 'var(--tt-border)', backgroundColor: 'var(--tt-surface-2)' }}>
                <span className="tt-mono text-[10.5px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--tt-text-3)' }}>
                  RECENT // LEDGER ({latestSix.length})
                </span>
                <button type="button" onClick={() => onNavigateActivity()} className="tt-mono text-[10.5px] font-bold" style={{ color: 'var(--tt-accent)' }}>
                  OPEN ALL →
                </button>
              </div>
              {latestSix.length === 0 ? (
                <div className="p-4 text-center text-[12px]" style={{ color: 'var(--tt-text-3)' }}>No entries</div>
              ) : (
                <table className="tt-ts-sl-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Merchant</th>
                      <th>Cat</th>
                      <th>Acc</th>
                      <th style={{ textAlign: 'right' }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {latestSix.map((tx) => (
                      <tr key={tx.id} className={!isViewer ? 'cursor-pointer' : ''} onClick={() => !isViewer && onEditTx?.(tx)}>
                        <td className="tt-mono whitespace-nowrap" style={{ fontSize: 11, color: 'var(--tt-text-2)' }}>{tx.date.slice(5)}</td>
                        <td className="font-semibold max-w-[140px] truncate">{tx.title}</td>
                        <td className="text-[11px] whitespace-nowrap" style={{ color: 'var(--tt-text-3)' }}>{tx.displayCategory || tx.category}</td>
                        <td className="text-[11px] whitespace-nowrap" style={{ color: 'var(--tt-text-3)' }}>{tx.account}</td>
                        <td className={`tt-mono font-bold whitespace-nowrap ${tx.type === 'income' ? 'tt-pos' : ''}`} style={{ textAlign: 'right' }}>
                          <Priv on={privacyBlur} mask="••••">{tx.type === 'income' ? '+' : '−'}{formatAmt(tx.origAmount ?? tx.amount)}</Priv>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {renderCardExtras()}
          </div>

          <div className="space-y-3 min-w-0">
            <div className="tt-card p-3.5">
              <div className="flex items-center justify-between mb-1">
                <span className="tt-mono text-[10.5px] font-extrabold uppercase tracking-wider" style={{ color: 'var(--tt-text-3)' }}>
                  VELOCITY // CUMULATIVE
                </span>
                <span className="tt-mono text-[11px] font-bold">
                  <Priv on={privacyBlur} mask="••••">{formatEGP(activePoint.value)} {currency}</Priv>
                </span>
              </div>
              {renderPaceSvg({ fillArea: true, height: 108 })}
            </div>

            <div className="tt-ts-sl-wrap">
              <div className="px-3 py-2 border-b tt-mono text-[10.5px] font-extrabold uppercase tracking-wider" style={{ borderColor: 'var(--tt-border)', backgroundColor: 'var(--tt-surface-2)', color: 'var(--tt-text-3)' }}>
                ALLOCATION // CATEGORIES
              </div>
              <table className="tt-ts-sl-table" style={{ minWidth: 0 }}>
                <thead>
                  <tr>
                    <th>Category</th>
                    <th style={{ textAlign: 'right' }}>%</th>
                    <th style={{ textAlign: 'right' }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {topCats.map((c) => (
                    <tr key={c.cat} className="cursor-pointer" onClick={() => onNavigateActivity({ category: c.cat })}>
                      <td className="font-semibold">{c.cat}</td>
                      <td className="tt-mono" style={{ textAlign: 'right', color: 'var(--tt-text-3)' }}>{c.pct}%</td>
                      <td className="tt-mono font-bold" style={{ textAlign: 'right' }}>
                        <Priv on={privacyBlur} mask="••••">{formatAmt(c.amount)}</Priv>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="tt-screen-inner px-4 pt-2 pb-28 space-y-3">
      {isViewer && viewerInfo && (
        <div className="tt-card p-3 flex items-center justify-between gap-2">
          <div>
            <div className="text-[13px] font-bold">Hi {viewerInfo.name || 'there'} 👋</div>
            {viewerInfo.note && <div className="text-[11px]" style={{ color: 'var(--tt-text-2)' }}>{viewerInfo.note}</div>}
          </div>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold" style={{ backgroundColor: 'var(--tt-ok-soft)', color: 'var(--tt-ok)' }}>
            View only
          </span>
        </div>
      )}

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
