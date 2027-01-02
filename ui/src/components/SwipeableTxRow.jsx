import React, { useEffect, useRef, useState } from 'react';
import Priv from './Priv';
import { motion, useMotionValue, useTransform, animate } from 'motion/react';
import { scaleSpring, useAnimSpeed } from '../lib/motionConfig';
import { Pencil, Trash2, MapPin, Check, Layers, AlertTriangle, ArrowLeftRight } from 'lucide-react';
import CategoryIcon from './CategoryIcon';
import { formatAmt } from '../lib/helpers';
import { resolveSwipeSnap, SWIPE_WIDTHS } from '../lib/swipeSnap';
import { useLongPress } from '../lib/useLongPress';

export default function SwipeableTxRow({
  tx,
  accounts = [],
  catOrder = [],
  currency = 'EGP',
  onEdit,
  onDelete,
  onInstallments,   // card expenses: swipe right → convert to installments (or open the plan)
  onReclassify,     // card refund/payment: open resolution sheet
  privacyBlur = false,
  selectMode = false,
  isSelected = false,
  onToggleSelect,
  onLongPressSelect,   // long-press an entry: enter selection mode with it selected
  showSwipeHint = false,
  onFirstSwipe,
  showDate = false,
  isViewer = false,
}) {
  const x = useMotionValue(0);
  const { speedNum, prefersReducedMotion } = useAnimSpeed();
  const swipeSpring = prefersReducedMotion
    ? { duration: 0.12 }
    : scaleSpring({ type: 'spring', stiffness: 360, damping: 16, mass: 0.9 }, speedNum);
  const leftActScale = useTransform(x, [-136, -60, 0], [1.05, 0.88, 0.6]);
  const leftActOpacity = useTransform(x, [-95, -25, 0], [1, 0.65, 0]);
  const rightActScale = useTransform(x, [0, 35, 92], [0.6, 0.88, 1.05]);
  const rightActOpacity = useTransform(x, [0, 20, 70], [0, 0.65, 1]);
  const [openSide, setOpenSide] = useState(null);   // 'left' (Edit/Delete) | 'right' (Installments) | null
  const isOpen = openSide !== null;
  const draggingRef = useRef(false);
  const startStateRef = useRef('closed');
  // iOS haptic-touch feel: the row eases down to 0.96 while held, pops back on trigger, snaps back on cancel
  const pressScale = useMotionValue(1);
  const press = useMotionValue(0);   // 0..1 darkening while held
  const lift = useMotionValue(0);    // 0..1 soft shadow after the pop
  const filter = useTransform(press, (v) => `brightness(${1 - 0.06 * v})`);
  const boxShadow = useTransform(lift, (v) => `0 ${(10 * v).toFixed(1)}px ${(26 * v).toFixed(1)}px rgba(0,0,0,${(0.22 * v).toFixed(3)})`);
  const holdTimer = useRef(null);
  const popped = useRef(false);
  const reduced = () => {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
  };
  const clearHold = () => { clearTimeout(holdTimer.current); holdTimer.current = null; };
  const startHold = () => {
    popped.current = false;
    clearHold();
    if (reduced()) return;
    holdTimer.current = setTimeout(() => {   // quick taps and scrolls never start the shrink
      animate(pressScale, 0.96, { duration: 0.35, ease: 'easeIn' });
      animate(press, 1, { duration: 0.35, ease: 'easeIn' });
    }, 100);
  };
  const releaseHold = () => {
    clearHold();
    if (popped.current) return;   // the pop animation finishes on its own
    animate(pressScale, 1, { duration: 0.14, ease: 'easeOut' });
    animate(press, 0, { duration: 0.14 });
  };
  const lp = useLongPress(
    () => {
      popped.current = true;
      clearHold();
      navigator.vibrate?.(10);
      if (!reduced()) {
        animate(press, 0, { duration: 0.2 });
        animate(pressScale, 1.02, { type: 'spring', stiffness: 700, damping: 20 })
          .then(() => animate(pressScale, 1, { type: 'spring', stiffness: 400, damping: 22 }));
        animate(lift, 1, { duration: 0.12 }).then(() => animate(lift, 0, { duration: 0.5, delay: 0.25 }));
      }
      onLongPressSelect?.(tx.id);
    },
    { enabled: !selectMode && Boolean(onLongPressSelect) },
  );
  const stopPress = () => { lp.cancel(); releaseHold(); };
  useEffect(() => () => clearHold(), []);

  const acc = accounts.find((a) => a.name === tx.account);
  const isIncome = tx.type === 'income';
  const canSwipe = !isViewer && !selectMode;
  const canInst = canSwipe && Boolean(onInstallments) && !isIncome && Boolean(acc) && acc.type !== 'cash' && !tx.instPlan;
  const sellerExtra =
    tx.seller && tx.title && tx.seller.trim().toLowerCase() !== tx.title.trim().toLowerCase()
      ? tx.seller
      : '';

  const closeRow = () => {
    setOpenSide(null);
    animate(x, 0, swipeSpring);
  };

  const handleDragStart = () => {
    draggingRef.current = true;
    startStateRef.current = openSide || 'closed';
    stopPress();
    if (showSwipeHint && onFirstSwipe) onFirstSwipe();
  };

  const handleDragEnd = (_, info) => {
    const snap = resolveSwipeSnap({ startState: startStateRef.current, offset: x.get(), velocity: info.velocity.x, canRight: canInst });
    if (snap === 'left') {
      setOpenSide('left');
      animate(x, -SWIPE_WIDTHS.left, swipeSpring);
    } else if (snap === 'right') {
      setOpenSide('right');
      animate(x, SWIPE_WIDTHS.right, swipeSpring);
    } else {
      closeRow();
    }
    setTimeout(() => {
      draggingRef.current = false;
    }, 60);
  };

  const handleRowClick = () => {
    if (lp.consumeClick()) return;   // the click that follows a long-press
    if (draggingRef.current) return;
    if (selectMode) {
      onToggleSelect?.(tx.id);
      return;
    }
    if (isOpen) {
      closeRow();
      return;
    }
    if (!isViewer) onEdit?.(tx);
  };

  return (
    <div className="relative overflow-hidden rounded-2xl">
      {/* Revealed Swipe Actions */}
      {canInst && (
        <div className="absolute inset-y-0 left-0 flex items-center pl-1.5">
          <motion.button
            type="button"
            data-testid="swipe-installments"
            tabIndex={openSide === 'right' ? 0 : -1}
            aria-hidden={openSide === 'right' ? undefined : true}
            aria-label={tx.converted ? `Open the installment plan of ${tx.title}` : `Convert ${tx.title} to installments`}
            onClick={() => {
              closeRow();
              onInstallments?.(tx);
            }}
            className="h-[calc(100%-8px)] w-[82px] rounded-xl text-white flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold active:scale-95 transition-transform"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
              ...(prefersReducedMotion ? {} : { scale: rightActScale, opacity: rightActOpacity }),
            }}
          >
            <Layers size={14} />
            <span>{tx.converted ? 'Plan' : 'Installments'}</span>
          </motion.button>
        </div>
      )}
      {canSwipe && (
        <div className="absolute inset-y-0 right-0 flex items-center gap-1.5 pr-1.5">
          <motion.button
            type="button"
            tabIndex={isOpen ? 0 : -1}
            aria-hidden={isOpen ? undefined : true}
            aria-label={`Edit ${tx.title}`}
            onClick={() => {
              closeRow();
              onEdit?.(tx);
            }}
            style={prefersReducedMotion ? undefined : { scale: leftActScale, opacity: leftActOpacity }}
            className="h-[calc(100%-8px)] w-[58px] rounded-xl bg-indigo-500 text-white flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold active:scale-95 transition-transform"
          >
            <Pencil size={14} />
            <span>Edit</span>
          </motion.button>
          <motion.button
            type="button"
            tabIndex={isOpen ? 0 : -1}
            aria-hidden={isOpen ? undefined : true}
            aria-label={`Delete ${tx.title}`}
            onClick={() => {
              closeRow();
              onDelete?.(tx);
            }}
            style={prefersReducedMotion ? undefined : { scale: leftActScale, opacity: leftActOpacity }}
            className="h-[calc(100%-8px)] w-[58px] rounded-xl bg-rose-500 text-white flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold active:scale-95 transition-transform"
          >
            <Trash2 size={14} />
            <span>Delete</span>
          </motion.button>
        </div>
      )}

      {/* Draggable Foreground Row */}
      <motion.div
        style={{
          x: canSwipe ? x : 0,
          backgroundColor: 'var(--bg-card-solid)',
          borderColor: isSelected ? 'var(--accent)' : 'var(--border-subtle)',
          scale: pressScale,
          filter,
          boxShadow,
          WebkitTouchCallout: 'none',
          WebkitUserSelect: 'none',
          userSelect: 'none',
        }}
        drag={canSwipe ? 'x' : false}
        dragConstraints={{
          left: openSide === 'right' ? 0 : -136,
          right: openSide === 'left' ? 0 : canInst ? 96 : 0,
        }}
        dragElastic={0.36}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onClick={handleRowClick}
        onPointerDown={(e) => { lp.handlers.onPointerDown(e); if (!selectMode && onLongPressSelect) startHold(); }}
        onPointerMove={lp.handlers.onPointerMove}
        onPointerUp={() => { lp.handlers.onPointerUp(); releaseHold(); }}
        onPointerLeave={stopPress}
        onPointerCancel={stopPress}
        onContextMenu={lp.handlers.onContextMenu}
        {...(selectMode
          ? { role: 'checkbox', 'aria-checked': isSelected }
          : !isViewer
            ? { role: 'button' }
            : {})}
        tabIndex={selectMode || !isViewer ? 0 : undefined}
        aria-label={`${tx.title}, ${isIncome ? 'income' : tx.category}, ${privacyBlur ? 'amount hidden' : tx.converted ? `-${formatAmt(tx.origAmount)} ${currency}, paid in installments` : `${isIncome ? '+' : '-'}${formatAmt(tx.amount)} ${currency}`}${tx.date ? `, ${tx.date}` : ''}${selectMode ? '' : isViewer ? '' : '. Opens the editor'}`}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleRowClick();
          } else if (e.key === 'Escape' && isOpen) {
            closeRow();
          }
        }}
        className={`relative z-10 flex items-center gap-3 px-3 py-2.5 rounded-2xl border select-none touch-pan-y ${
          !isViewer || selectMode ? 'cursor-pointer' : ''
        }`}
      >
        {selectMode && (
          <div
            aria-hidden="true"
            className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 border transition-colors"
            style={{
              backgroundColor: isSelected ? 'var(--accent)' : 'transparent',
              borderColor: isSelected ? 'var(--accent)' : 'var(--border-strong)',
              color: isSelected ? 'var(--accent-fg)' : 'transparent',
            }}
          >
            <Check size={12} strokeWidth={3} />
          </div>
        )}

        <CategoryIcon
          category={isIncome ? 'Income' : tx.category}
          catOrder={catOrder}
        />

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[14px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
              {tx.title}
            </span>
            {sellerExtra && (
              <span className="text-[11px] truncate shrink-0" style={{ color: 'var(--text-muted)' }}>
                {sellerExtra}
              </span>
            )}
            {tx.pending && (
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--warning)' }}
                title="Waiting to sync"
              />
            )}
            {showSwipeHint && canSwipe && (
              <span
                className="text-[9px] font-medium px-1.5 py-0.5 rounded-full shrink-0"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                ‹ swipe
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            {!isIncome && !tx.isNonPurchase && !tx.category ? (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold shrink-0"
                style={{
                  backgroundColor: 'rgba(245, 158, 11, 0.14)',
                  color: 'var(--warning, #F59E0B)',
                }}
              >
                <AlertTriangle size={10} />
                Missing category
              </span>
            ) : (
              <span className="truncate">
                {tx.isNonPurchase
                  ? (tx.displayCategory || (isIncome ? 'Income' : 'Charge'))
                  : isIncome
                    ? 'Income'
                    : `${tx.category} · ${tx.subCategory || tx.sub || ''}`}
              </span>
            )}
            {accounts.length > 1 && tx.account && (
              <>
                <span>·</span>
                <span
                  className="inline-flex items-center gap-1 shrink-0 font-medium"
                  style={{ color: acc?.color || 'var(--text-secondary)' }}
                >
                  {tx.account}
                </span>
              </>
            )}
            {showDate && (
              <>
                <span>·</span>
                <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
                  {tx.date.slice(5)}
                </span>
              </>
            )}
          </div>

          {tx.locationRaw && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (tx.mapHref) window.open(tx.mapHref, '_blank', 'noopener');
              }}
              aria-label={`Open ${tx.place || 'location'} in Maps`}
              className="mt-0.5 inline-flex items-center gap-1 text-[10.5px] font-medium hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              <MapPin size={10} />
              <span className="truncate max-w-[200px]">{tx.place || 'Location'}</span>
            </button>
          )}
        </div>

        <div className="text-right shrink-0">
          <div
            className={`text-[14px] font-bold tabular-nums transition-[filter] duration-200`}
            style={{
              color: isIncome ? 'var(--positive)' : 'var(--text-primary)',
            }}
          >
            {/* a converted purchase shows its full amount; it counts 0 in totals (the monthly installments count) */}
            <Priv on={privacyBlur} mask="••••">{`${isIncome ? '+' : '-'}${formatAmt(tx.converted ? tx.origAmount : tx.amount)}`}</Priv>
          </div>
          {tx.converted ? (
            <div className="inline-flex items-center gap-1 text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
              <span>{currency}</span>
              <span data-testid="installments-badge" className="px-1.5 py-px rounded-full font-semibold" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>Installments</span>
            </div>
          ) : (
            <div className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>{currency}</div>
          )}
          {onReclassify && !isViewer && !selectMode && (
            <button
              type="button"
              data-testid={`reclassify-chrono-${tx.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onReclassify(tx);
              }}
              aria-label={`Reclassify ${tx.title}`}
              className="mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 border"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'color-mix(in srgb, var(--accent) 35%, var(--border-subtle))',
                color: 'var(--accent)',
              }}
            >
              <ArrowLeftRight size={9} />
              <span>Reclassify</span>
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}
