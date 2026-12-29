import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useMotionValue, useSpring, useReducedMotion } from 'motion/react';
import NumberFlow from '@number-flow/react';
import confetti from 'canvas-confetti';
import { Sparkles, X, RotateCw, Pencil, Pause, Play, Ban, Undo2, Check } from 'lucide-react';
import { formatAmt } from '../lib/helpers';
import { SubLogo, StatusBadge, SubForm, renewLine, HeaderIcon, nextField } from './SubParts';

const RATINGS = [
  { id: 'love', emoji: '🔥', label: '🔥 Worth it' },
  { id: 'meh', emoji: '😐', label: '😐 Okay' },
  { id: 'sleep', emoji: '💤', label: '💤 Sleepy' },
];

const PEEK = 58;
// a real card: ISO ID-1 proportions (85.6 x 54 mm), about 398x251 on a 430px-wide screen
const CARD_RATIO = 1.586;
const OPEN_PORTAL_TRANSITION = { duration: 0.52, ease: [0.22, 1, 0.36, 1] };
const EXIT_PORTAL_TRANSITION = { duration: 0.44, ease: [0.32, 0.72, 0, 1] };

// ---- card finish: brand gradient, diagonal sheen, faint noise, thin inner border; text colour picked for AA contrast
function hexRgb(c) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c || '').trim());
  if (!m) return [99, 102, 241];
  const h = m[1].length === 3 ? m[1].split('').map((x) => x + x).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
const mixRgb = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgbCss = (a) => `rgb(${a[0]}, ${a[1]}, ${a[2]})`;
function lum([r, g, b]) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const INK = [17, 20, 28];
const WHITE = [255, 255, 255];
// The card is drawn from a lighter top-left stop to a deeper bottom-right one. White text is used when it reaches 4.5:1
// on the lightest part of the card; otherwise the base is deepened a little (keeps the brand hue), and only if that is
// not enough the card switches to dark ink.
export function cardFinish(color) {
  const c = hexRgb(color);
  let base = c;
  for (let k = 0; k < 6 && contrast(WHITE, mixRgb(base, WHITE, 0.1)) < 4.5; k++) base = mixRgb(base, [0, 0, 0], 0.12);
  const whiteOk = contrast(WHITE, mixRgb(base, WHITE, 0.1)) >= 4.5;
  if (!whiteOk) base = c;
  const top = mixRgb(base, WHITE, 0.1);
  const bottom = mixRgb(base, [0, 0, 0], whiteOk ? 0.38 : 0.18);
  return {
    dark: !whiteOk,
    fg: whiteOk ? '#FFFFFF' : rgbCss(INK),
    sub: whiteOk ? 'rgba(255,255,255,0.78)' : 'rgba(17,20,28,0.72)',
    background: `radial-gradient(130% 120% at 0% 0%, ${rgbCss(top)} 0%, ${rgbCss(base)} 46%, ${rgbCss(bottom)} 100%)`,
  };
}

function BrandMark({ sub, size = 34 }) {
  return <SubLogo sub={sub} size={size} inner={Math.round(size * 0.55)} radius={Math.round(size * 0.29)} />;
}

// An Apple Wallet style card face: logo + name (category · account under it) and the status on top, the amount as the
// hero, and the "cardholder line" (next date, per year) at the bottom. Behind the front card only the top strip shows,
// so that strip carries the amount too (`strip`).
function CardFrontContent({
  sub,
  currency = 'EGP',
  strip = false,
  isFocused = false,
  showFlipToBack = false,
  onFlipToBack,
  onClose,
}) {
  const nf = nextField(sub);
  const fin = cardFinish(sub.color);
  const per = sub.yearly ? 'year' : 'month';
  return (
    <div
      style={{
        background: fin.background,
        color: fin.fg,
        boxShadow: '0 1px 1px rgba(0,0,0,0.08), 0 10px 24px -10px rgba(0,0,0,0.45), inset 0 0 0 1px rgba(255,255,255,0.15)',
      }}
      className="relative w-full h-full rounded-[18px] px-4 pt-3.5 pb-3.5 flex flex-col overflow-hidden select-none"
    >
      {/* soft diagonal sheen + faint noise */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: 'linear-gradient(118deg, rgba(255,255,255,0.20) 0%, rgba(255,255,255,0.06) 34%, rgba(255,255,255,0) 52%)' }}
      />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 wcard-noise" style={{ opacity: 0.08 }} />

      {/* Top strip (all that shows of the cards behind) */}
      <div className="relative z-10 flex items-start gap-2.5 min-h-[34px]">
        <BrandMark sub={sub} />
        <div className="flex-1 min-w-0 pt-px">
          <div className="text-[15px] font-bold leading-[18px] truncate tracking-[-0.01em]">{sub.name}</div>
          <div className="text-[10.5px] font-medium leading-[14px] truncate" style={{ color: fin.sub }}>
            {sub.category || 'Subscription'} · {sub.account || 'Card'}
          </div>
        </div>
        <div className="shrink-0 flex items-center gap-1.5 pt-px">
          {strip ? (
            <>
              <StatusBadge sub={sub} />
              <div className="text-[15px] font-bold tabular-nums leading-[18px]">
                {formatAmt(sub.amount)} <span className="text-[10px] font-semibold" style={{ color: fin.sub }}>{currency}</span>
              </div>
            </>
          ) : (
            !showFlipToBack && <StatusBadge sub={sub} />
          )}
        </div>
        {showFlipToBack && !isFocused && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onFlipToBack?.();
            }}
            className="ml-1 w-7 h-7 rounded-full bg-black/25 border border-white/20 flex items-center justify-center text-white/95 hover:bg-black/40 active:scale-90 transition-transform"
            aria-label="Flip to details"
            title="Flip to details"
          >
            <RotateCw size={13} />
          </button>
        )}
        {isFocused && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose?.();
            }}
            className="ml-1 w-7 h-7 rounded-full bg-black/25 flex items-center justify-center text-white/90 hover:bg-black/40"
            aria-label="Close card"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* Hero: the amount, like a card's balance */}
      <div className="relative z-10 flex-1 flex flex-col justify-center">
        <div className="font-display tabular-nums leading-none tracking-[-0.02em]">
          <span className="text-[34px] font-bold">{formatAmt(sub.amount)}</span>
          <span className="text-[14px] font-semibold ml-1.5" style={{ color: fin.sub }}>{currency} / {per}</span>
        </div>
      </div>

      {/* Cardholder line */}
      <div className="relative z-10 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[9px] font-semibold uppercase tracking-[0.14em]" style={{ color: fin.sub }}>{nf.label}</div>
          <div className="text-[13px] font-semibold tabular-nums truncate">{nf.value}</div>
        </div>
        <div className="text-right min-w-0">
          <div className="text-[9px] font-semibold uppercase tracking-[0.14em]" style={{ color: fin.sub }}>Per year</div>
          <div className="text-[13px] font-semibold tabular-nums truncate">
            {formatAmt(sub.costs ? sub.costs.year : sub.amount * 12)} {currency}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function WalletStack3D({
  subscriptions = [],
  currency = 'EGP',
  onRateSubscription,
  onLogSubPaid,
  onSkipSubMonth,
  onEditSub,
  onSaveSub,
  onPauseSub,
  onRequestCancel,
  onUndoCancel,
  accounts = [],
  categories,
  yearlySupported = true,
  focusedSubId,
  setFocusedSubId,
  isViewer = false,
}) {
  const [editing, setEditing] = useState(false);
  const [savedPulse, setSavedPulse] = useState(0);
  const reduceMotion = useReducedMotion();
  // view <-> edit inside the same card: a short crossfade with a slight slide / blur, never a size change
  const swapMotion = reduceMotion
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.12 } }
    : {
        initial: { opacity: 0, y: 8, filter: 'blur(4px)' },
        animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
        exit: { opacity: 0, y: -6, filter: 'blur(4px)' },
        transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
      };
  useEffect(() => {
    if (!savedPulse) return;
    const t = setTimeout(() => setSavedPulse(0), 1100);
    return () => clearTimeout(t);
  }, [savedPulse]);
  const stackRef = useRef(null);
  const cardRefs = useRef({});
  const sheenRef = useRef(null);
  const portalCardRef = useRef(null);

  const seqTimersRef = useRef([]);
  const closingRef = useRef(false);
  const stageRef = useRef('idle');
  const targetIdRef = useRef(null);
  const prevTargetIdxRef = useRef(-1);
  const focusedSubIdRef = useRef(focusedSubId);
  focusedSubIdRef.current = focusedSubId;

  const [cardHeight, setCardHeight] = useState(222);
  const [stage, setStage] = useState('idle');
  const [targetId, setTargetId] = useState(null);
  const [portalFocus, setPortalFocus] = useState(null);
  const [hiddenSlotId, setHiddenSlotId] = useState(null);
  const [showFront, setShowFront] = useState(false);

  const rawTiltX = useMotionValue(0);
  const tiltX = useSpring(rawTiltX, { stiffness: 280, damping: 24 });

  const clearSeqTimers = () => {
    for (const id of seqTimersRef.current) clearTimeout(id);
    seqTimersRef.current = [];
  };

  useEffect(() => {
    return () => clearSeqTimers();
  }, []);

  useLayoutEffect(() => {
    const el = stackRef.current;
    if (!el) return;
    const updateH = () => {
      const w = el.clientWidth;
      if (w > 0) setCardHeight(Math.round(w / CARD_RATIO));
    };
    updateH();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateH);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, []);

  const resetTilt = () => {
    rawTiltX.set(0);
    if (sheenRef.current) sheenRef.current.style.opacity = '0';
  };

  const buildSnapshot = (subId) => {
    const cardEl = cardRefs.current[subId];
    const shell =
      typeof document !== 'undefined'
        ? document.getElementById('phone-shell') || document.body
        : null;
    const sr = shell
      ? shell.getBoundingClientRect()
      : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };

    // the opened card is the same card (same 1.586 ratio, as wide as the stack), so opening / closing only moves it
    const slot = cardRefs.current[subId] ? cardRefs.current[subId].getBoundingClientRect() : null;
    const targetW = Math.round(slot && slot.width ? slot.width : Math.min(400, Math.max(260, sr.width - 32)));
    const targetH = Math.round(targetW / CARD_RATIO);
    const centerX =
      sr.left + (shell?.clientLeft || 0) + (shell?.clientWidth || sr.width) / 2;
    const centerY =
      sr.top + (shell?.clientTop || 0) + (shell?.clientHeight || sr.height) / 2 - 14;

    let dx = 0;
    let dy = 80;
    let fromW = targetW * 0.95;
    let fromH = targetH * 0.85;

    if (cardEl) {
      const r = cardEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        dx = r.left + r.width / 2 - centerX;
        dy = r.top + r.height / 2 - centerY;
        fromW = r.width;
        fromH = r.height;
      }
    }

    return { subId, dx, dy, fromW, fromH, targetW, targetH };
  };

  const startOpen = (subId) => {
    if (!subId) return;
    setEditing(false);
    clearSeqTimers();
    closingRef.current = false;

    const idx = subscriptions.findIndex((s) => s.id === subId);
    if (idx < 0) return;

    if (idx < subscriptions.length - 1) {
      prevTargetIdxRef.current = idx;
      targetIdRef.current = subId;
      setTargetId(subId);
      stageRef.current = 'clearing';
      setStage('clearing');
      setHiddenSlotId(null);
      setPortalFocus(null);
      if (focusedSubIdRef.current !== subId) {
        setFocusedSubId?.(subId);
      }

      const t = setTimeout(() => {
        const snapshot = buildSnapshot(subId);
        resetTilt();
        setShowFront(false);
        setHiddenSlotId(subId);
        setPortalFocus(snapshot);
        stageRef.current = 'open';
        setStage('open');
      }, 380);
      seqTimersRef.current.push(t);
    } else {
      resetTilt();
      setShowFront(false);
      prevTargetIdxRef.current = idx;
      const snapshot = buildSnapshot(subId);
      targetIdRef.current = subId;
      setTargetId(subId);
      setHiddenSlotId(subId);
      setPortalFocus(snapshot);
      stageRef.current = 'open';
      setStage('open');
      if (focusedSubIdRef.current !== subId) {
        setFocusedSubId?.(subId);
      }
    }
  };

  const handleClose = () => {
    setEditing(false);   // tapping outside / closing discards an unsaved edit
    resetTilt();
    const curStage = stageRef.current;
    if (curStage !== 'clearing' && curStage !== 'open') return;

    if (focusedSubIdRef.current !== null && focusedSubIdRef.current !== undefined) {
      closingRef.current = true;
      setFocusedSubId?.(null);
    }

    if (curStage === 'clearing') {
      clearSeqTimers();
      targetIdRef.current = null;
      setTargetId(null);
      stageRef.current = 'restoring';
      setStage('restoring');
      const t = setTimeout(() => {
        stageRef.current = 'idle';
        setStage('idle');
      }, 260);
      seqTimersRef.current.push(t);
      return;
    }

    if (curStage === 'open') {
      stageRef.current = 'returning';
      setStage('returning');
      setPortalFocus(null);
    }
  };

  useLayoutEffect(() => {
    if (focusedSubId && focusedSubId !== targetIdRef.current) {
      startOpen(focusedSubId);
    } else if (!focusedSubId && targetIdRef.current) {
      if (closingRef.current) {
        closingRef.current = false;
      } else {
        handleClose();
      }
    }
  }, [focusedSubId]);

  useEffect(() => {
    if (stage !== 'open' && stage !== 'clearing') return;
    const onKey = (e) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage]);

  const openId = portalFocus?.subId || null;
  const focusedSub = openId ? subscriptions.find((s) => s.id === openId) || null : null;
  const targetIdx = targetId ? subscriptions.findIndex((s) => s.id === targetId) : -1;

  const stackContainerHeight =
    subscriptions.length > 0 ? cardHeight + (subscriptions.length - 1) * PEEK : 0;

  const portalHost =
    typeof document !== 'undefined'
      ? document.getElementById('phone-shell') || document.body
      : null;

  const handlePortalMove = (e) => {
    const el = portalCardRef.current;
    if (!el || editing) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height - 0.5) * 2));
    rawTiltX.set(-ny * 5);

    if (sheenRef.current) {
      const px = ((e.clientX - rect.left) / rect.width) * 100;
      const py = ((e.clientY - rect.top) / rect.height) * 100;
      sheenRef.current.style.opacity = '1';
      sheenRef.current.style.background = `radial-gradient(210px circle at ${px.toFixed(1)}% ${py.toFixed(1)}%, rgba(255,255,255,0.16), transparent 65%)`;
    }
  };

  const brandColor = focusedSub ? focusedSub.color || '#6366F1' : '#6366F1';
  const isBusy = Boolean(targetId);

  return (
    <>
      <div
        ref={stackRef}
        className="relative pt-1 pb-2"
        style={{ height: stackContainerHeight }}
      >
        {subscriptions.map((sub, idx) => {
          const isHiddenSlot = sub.id === hiddenSlotId;
          const isBelow = targetIdx >= 0 && idx > targetIdx;
          const isAbove = targetIdx >= 0 && idx < targetIdx;

          const animateState = isBelow
            ? { y: 520, scale: 1, opacity: 1 }
            : isAbove
              ? { y: 0, scale: 1, opacity: 1 }
              : { y: 0, scale: 1, opacity: 1 };

          const transitionCfg = isBelow
            ? {
                duration: 0.58,
                delay: (subscriptions.length - 1 - idx) * 0.05,
                ease: [0.36, 0.06, 0.24, 1],
              }
            : isAbove
              ? { duration: 0.44, ease: [0.22, 1, 0.36, 1] }
              : stage === 'restoring' && targetIdx < 0
                ? {
                    duration: 0.52,
                    delay:
                      prevTargetIdxRef.current >= 0 && idx > prevTargetIdxRef.current
                        ? (idx - prevTargetIdxRef.current - 1) * 0.048
                        : 0,
                    ease: [0.22, 1, 0.36, 1],
                  }
                : { duration: 0.36, ease: [0.22, 1, 0.36, 1] };

          return (
            <motion.div
              key={sub.id}
              ref={(el) => {
                cardRefs.current[sub.id] = el;
              }}
              role="button"
              tabIndex={0}
              aria-label={`Inspect ${sub.name} subscription`}
              onClick={() => startOpen(sub.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  startOpen(sub.id);
                }
              }}
              animate={animateState}
              transition={transitionCfg}
              className="absolute left-0 right-0 cursor-pointer focus:outline-none"
              style={{
                top: idx * PEEK,
                height: cardHeight,
                zIndex: idx + 1,
                willChange: 'transform',
                pointerEvents: isHiddenSlot || isBusy ? 'none' : 'auto',
                visibility: isHiddenSlot ? 'hidden' : 'visible',
              }}
            >
              <motion.div
                whileTap={isBusy ? undefined : { scale: 0.985 }}
                transition={{ duration: 0.12 }}
                className="w-full h-full"
              >
                <CardFrontContent sub={sub} currency={currency} strip={idx < subscriptions.length - 1} />
              </motion.div>
            </motion.div>
          );
        })}
      </div>

      {/* Portaled 3D Focused & Flippable Card Modal */}
      {portalHost &&
        createPortal(
          <AnimatePresence
            onExitComplete={() => {
              if (stageRef.current === 'returning') {
                setHiddenSlotId(null);
                targetIdRef.current = null;
                setTargetId(null);
                stageRef.current = 'restoring';
                setStage('restoring');
                clearSeqTimers();
                const t = setTimeout(() => {
                  stageRef.current = 'idle';
                  setStage('idle');
                  prevTargetIdxRef.current = -1;
                }, 680);
                seqTimersRef.current.push(t);
              }
            }}
          >
            {focusedSub && portalFocus && (
              <div
                key={`wallet-focus-${portalFocus.subId}`}
                className="fixed sm:absolute inset-0 z-[58] pointer-events-auto"
              >
                {/* Sibling 1: GPU-composited scrim without backdrop blur stall */}
                <motion.div
                  data-testid="wallet3d-scrim"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.34 } }}
                  transition={{ duration: 0.32 }}
                  style={{ backgroundColor: 'rgba(5, 6, 11, 0.88)' }}
                  className="absolute inset-0"
                  onClick={handleClose}
                />

                {/* Sibling 2: Hint positioned cleanly BELOW the centered card */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.85 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.22 }}
                  style={{ top: `calc(50% + ${Math.round(portalFocus.targetH / 2 + 6)}px)` }}
                  className="absolute inset-x-0 text-center text-[12px] font-semibold text-white pointer-events-none"
                >
                  Tap outside to put it back
                </motion.div>

                {/* Sibling 3: Centered Flight Box */}
                <motion.div
                  ref={portalCardRef}
                  // zero squish: the box changes its real width / height (text reflows, never stretches) and moves;
                  // it is never scaled, so nothing can distort however different the stack slot's shape is
                  initial={{
                    x: portalFocus.dx,
                    y: portalFocus.dy,
                    width: portalFocus.fromW,
                    height: portalFocus.fromH,
                    marginLeft: -portalFocus.fromW / 2,
                    marginTop: -portalFocus.fromH / 2 - 14,
                  }}
                  animate={{
                    x: 0,
                    y: 0,
                    width: portalFocus.targetW,
                    height: portalFocus.targetH,
                    marginLeft: -portalFocus.targetW / 2,
                    marginTop: -portalFocus.targetH / 2 - 14,
                  }}
                  exit={{
                    x: portalFocus.dx,
                    y: portalFocus.dy,
                    width: portalFocus.fromW,
                    height: portalFocus.fromH,
                    marginLeft: -portalFocus.fromW / 2,
                    marginTop: -portalFocus.fromH / 2 - 14,
                    transition: EXIT_PORTAL_TRANSITION,
                  }}
                  transition={OPEN_PORTAL_TRANSITION}
                  onClick={(e) => e.stopPropagation()}
                  onPointerMove={handlePortalMove}
                  onPointerLeave={resetTilt}
                  onPointerUp={resetTilt}
                  onPointerCancel={resetTilt}
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    perspective: 1200,
                  }}
                >
                  {/* Face 1: Front Face */}
                  <motion.div
                    initial={{ rotateY: 0 }}
                    animate={{ rotateY: showFront ? 0 : -180 }}
                    exit={{ rotateY: 0, transition: EXIT_PORTAL_TRANSITION }}
                    transition={OPEN_PORTAL_TRANSITION}
                    onClick={() => {
                      if (showFront) setShowFront(false);
                    }}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                      pointerEvents: showFront ? 'auto' : 'none',
                      rotateX: tiltX,
                    }}
                  >
                    <CardFrontContent
                      sub={focusedSub}
                      currency={currency}
                      isFocused={false}
                      showFlipToBack={showFront}
                      onFlipToBack={() => setShowFront(false)}
                    />
                  </motion.div>

                  {/* Face 2: Dark Metallic Back Face (same fixed size as the front; edit happens inside it) */}
                  <motion.div
                    initial={{ rotateY: 180 }}
                    animate={{ rotateY: showFront ? 180 : 0 }}
                    exit={{ rotateY: 180, transition: EXIT_PORTAL_TRANSITION }}
                    transition={OPEN_PORTAL_TRANSITION}
                    className="rounded-[18px] border overflow-hidden select-none"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                      pointerEvents: showFront ? 'none' : 'auto',
                      rotateX: tiltX,
                      backgroundImage: `radial-gradient(120% 80% at 12% 0%, ${brandColor}36 0%, transparent 56%), linear-gradient(155deg, rgba(15,18,28,0.92), rgba(8,10,18,0.98))`,
                      borderColor: `${brandColor}55`,
                      boxShadow: `0 28px 60px -16px rgba(0, 0, 0, 0.72), 0 0 28px -8px ${brandColor}44, inset 0 1px 0 rgba(255, 255, 255, 0.16)`,
                    }}
                  >
                    <div className="pointer-events-none absolute inset-0 wcard-noise" />
                    <div
                      className="pointer-events-none absolute -top-1/2 -left-1/4 -right-1/4 h-[80%] -rotate-6 opacity-25"
                      style={{
                        background:
                          'linear-gradient(175deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0) 60%)',
                      }}
                    />
                    <AnimatePresence mode="wait" initial={false}>
                      {editing ? (
                        <motion.div
                          key="edit"
                          {...swapMotion}
                          className="absolute inset-0 flex flex-col p-3.5 gap-2"
                          style={{ backgroundColor: 'var(--bg-sheet)', color: 'var(--text-primary)' }}
                        >
                          <div className="flex items-center justify-between gap-2 shrink-0">
                            <h3 className="text-[14px] font-extrabold truncate">Edit {focusedSub.name}</h3>
                            <div className="flex items-center gap-1 shrink-0">
                              <HeaderIcon label="Cancel editing" light onClick={() => setEditing(false)}>
                                <X size={14} />
                              </HeaderIcon>
                              <HeaderIcon label="Save changes" light primary type="submit" form={`subedit-${focusedSub.id}`}>
                                <Check size={14} strokeWidth={3} />
                              </HeaderIcon>
                            </div>
                          </div>
                          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar scroll-fade-y scroll-fade-compact -mx-2 px-2 pb-2">
                            <SubForm
                              key={`edit-${focusedSub.id}`}
                              formId={`subedit-${focusedSub.id}`}
                              compact
                              initial={focusedSub.raw || focusedSub}
                              accounts={accounts}
                              categories={categories}
                              currency={currency}
                              yearlySupported={yearlySupported}
                              onCancel={() => setEditing(false)}
                              onSave={(payload) => {
                                onSaveSub?.(payload);
                                setEditing(false);
                                setSavedPulse(Date.now());
                              }}
                            />
                          </div>
                        </motion.div>
                      ) : (
                        <motion.div key="view" {...swapMotion} className="absolute inset-0 p-3.5 text-white flex flex-col justify-between gap-1.5">
                    {/* Header: every card action is a small icon here, so the back keeps the front's height */}
                    <div className="relative z-10 flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <BrandMark sub={focusedSub} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h3 className="font-display text-[16px] font-extrabold leading-tight truncate text-white">
                              {focusedSub.name}
                            </h3>
                            <AnimatePresence>
                              {savedPulse && (
                                <motion.span
                                  key={savedPulse}
                                  initial={reduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.5 }}
                                  animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: [0.5, 1.25, 1] }}
                                  exit={{ opacity: 0 }}
                                  transition={{ duration: 0.36 }}
                                  role="status"
                                  aria-label="Saved"
                                  className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0"
                                >
                                  <Check size={10} strokeWidth={3.5} />
                                </motion.span>
                              )}
                            </AnimatePresence>
                          </div>
                          <div className="text-[11px] leading-snug text-white/70 line-clamp-2 break-words">
                            {renewLine(focusedSub)}
                          </div>
                          {!focusedSub.paidThisMonth && (
                            <div className="mt-0.5"><StatusBadge sub={focusedSub} /></div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {!isViewer && onSaveSub && (
                          <HeaderIcon label={`Edit ${focusedSub.name}`} onClick={() => { setShowFront(false); setEditing(true); }}>
                            <Pencil size={12} />
                          </HeaderIcon>
                        )}
                        {!isViewer && onPauseSub && (
                          <HeaderIcon label={focusedSub.paused ? `Resume ${focusedSub.name}` : `Pause ${focusedSub.name}`} onClick={() => onPauseSub(focusedSub)}>
                            {focusedSub.paused ? <Play size={12} /> : <Pause size={12} />}
                          </HeaderIcon>
                        )}
                        {!isViewer && focusedSub.ends && onUndoCancel ? (
                          <HeaderIcon label="Undo cancel" onClick={() => onUndoCancel(focusedSub)}>
                            <Undo2 size={12} />
                          </HeaderIcon>
                        ) : (
                          !isViewer && onRequestCancel && (
                            <HeaderIcon label="Cancel subscription" tone="danger" onClick={() => onRequestCancel(focusedSub)}>
                              <Ban size={12} />
                            </HeaderIcon>
                          )
                        )}
                        <HeaderIcon label="Peek front of card" onClick={() => setShowFront(true)}>
                          <RotateCw size={12} />
                        </HeaderIcon>
                        <HeaderIcon label="Close card" onClick={handleClose}>
                          <X size={14} />
                        </HeaderIcon>
                      </div>
                    </div>

                    {/* Breakdown Grid: Per Week / Per Day / Per Year */}
                    <div className="relative z-10 grid grid-cols-3 gap-1.5">
                      <div className="p-2 rounded-xl border bg-white/[0.07] border-white/12">
                        <div className="text-[9px] font-bold uppercase text-white/55">Per Week</div>
                        <div className="text-[13px] font-extrabold tabular-nums text-white">
                          <NumberFlow value={focusedSub.costs.week} format={{ maximumFractionDigits: 0 }} /> {currency}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl border bg-white/[0.07] border-white/12">
                        <div className="text-[9px] font-bold uppercase text-white/55">Per Day</div>
                        <div className="text-[13px] font-extrabold tabular-nums text-white">
                          <NumberFlow value={focusedSub.costs.day} format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }} /> {currency}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl border bg-white/[0.07] border-white/12">
                        <div className="text-[9px] font-bold uppercase text-white/55">Per Year</div>
                        <div className="text-[13px] font-extrabold tabular-nums text-white">
                          <NumberFlow value={focusedSub.costs.year} format={{ maximumFractionDigits: 0 }} />
                        </div>
                      </div>
                    </div>

                    {/* Value Rating Selector */}
                    {!isViewer && (
                      <div className="relative z-10 grid grid-cols-3 gap-1.5">
                        {RATINGS.map((r) => {
                          const active = focusedSub.rating === r.id;
                          return (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => onRateSubscription?.(focusedSub.id, r.id)}
                              className="py-1.5 rounded-xl text-[11px] font-bold border transition-colors"
                              style={{
                                backgroundColor: active ? '#FFFFFF' : 'rgba(255,255,255,0.08)',
                                borderColor: active ? '#FFFFFF' : 'rgba(255,255,255,0.14)',
                                color: active ? '#0B1020' : '#FFFFFF',
                              }}
                            >
                              {r.label}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Action Buttons */}
                    {!isViewer && (
                      <div className={`relative z-10 grid gap-2 ${focusedSub.paidThisMonth ? 'grid-cols-1' : 'grid-cols-2'}`}>
                        <button
                          type="button"
                          disabled={!focusedSub.canLog}
                          onClick={() => {
                            onLogSubPaid?.(focusedSub);
                            confetti({ particleCount: 44, spread: 56, origin: { y: 0.6 } });
                            handleClose();
                          }}
                          className="py-2 rounded-xl text-[12px] font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-transform disabled:opacity-60"
                          style={{ backgroundColor: '#FFFFFF', color: '#0B1020' }}
                        >
                          <Sparkles size={13} />
                          <span>{focusedSub.paidThisMonth ? (focusedSub.yearly ? 'Paid ✓' : 'Paid this month ✓') : focusedSub.canLog ? 'Log as paid' : 'No renewal due'}</span>
                        </button>

                        {!focusedSub.paidThisMonth && (
                        <button
                          type="button"
                          disabled={!focusedSub.canLog}
                          onClick={() => {
                            onSkipSubMonth?.(focusedSub);
                            handleClose();
                          }}
                          className="py-2 rounded-xl text-[12px] font-bold border bg-white/10 border-white/18 text-white active:scale-[0.98] transition-transform disabled:opacity-40"
                        >
                          {focusedSub.skippedThisMonth ? 'Undo skip' : focusedSub.yearly ? 'Skip this year' : 'Skip month'}
                        </button>
                        )}
                      </div>
                    )}

                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div
                      ref={sheenRef}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[18px] transition-opacity duration-200"
                      style={{ opacity: 0 }}
                    />
                  </motion.div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          portalHost
        )}
    </>
  );
}
