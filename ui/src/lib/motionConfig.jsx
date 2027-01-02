import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import NumberFlow from '@number-flow/react';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';

const SPEED_KEY = 'el_anim_speed';
const VALID_SPEEDS = ['0.85', '1', '1.25'];

const MotionContext = createContext({
  animSpeed: '1',
  speedNum: 1,
  setAnimSpeed: () => {},
  prefersReducedMotion: false,
});

export function MotionConfigProvider({ children }) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [animSpeed, setAnimSpeedState] = useState(() => {
    try {
      const saved = localStorage.getItem(SPEED_KEY);
      return VALID_SPEEDS.includes(saved) ? saved : '1';
    } catch {
      return '1';
    }
  });

  const setAnimSpeed = useCallback((next) => {
    const val = VALID_SPEEDS.includes(String(next)) ? String(next) : '1';
    setAnimSpeedState(val);
    try {
      localStorage.setItem(SPEED_KEY, val);
    } catch {
      /* ignore */
    }
  }, []);

  const speedNum = Number(animSpeed) || 1;
  const value = useMemo(
    () => ({ animSpeed, speedNum, setAnimSpeed, prefersReducedMotion }),
    [animSpeed, speedNum, setAnimSpeed, prefersReducedMotion]
  );

  return <MotionContext.Provider value={value}>{children}</MotionContext.Provider>;
}

export function useAnimSpeed() {
  return useContext(MotionContext);
}

export function scaleDur(sec, speedNum = 1) {
  if (speedNum === 0.85) return sec * 1.18;
  if (speedNum === 1.25) return sec * 0.78;
  return sec;
}

export function scaleSpring(springObj, speedNum = 1) {
  if (!springObj || springObj.type !== 'spring') return springObj;
  const mult = speedNum === 0.85 ? 0.78 : speedNum === 1.25 ? 1.24 : 1;
  return {
    ...springObj,
    stiffness: Math.round((springObj.stiffness || 360) * mult),
    damping: Math.round(
      (springObj.damping || 28) * (speedNum === 0.85 ? 0.92 : speedNum === 1.25 ? 1.04 : 1)
    ),
  };
}

/**
 * MagneticTiltCard — 3D micro-tilt on desktop pointer move AND iOS touch press.
 */
export function MagneticTiltCard({ children, className = '', style }) {
  const { speedNum, prefersReducedMotion } = useAnimSpeed();
  const cardRef = useRef(null);
  const [tilt, setTilt] = useState({ x: 50, y: 50, rx: 0, ry: 0, active: false });

  if (prefersReducedMotion) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }

  const computeTilt = (clientX, clientY) => {
    const el = cardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = ((clientX - r.left) / Math.max(1, r.width)) * 100;
    const py = ((clientY - r.top) / Math.max(1, r.height)) * 100;
    const rx = ((py - 50) / 50) * -4.2;
    const ry = ((px - 50) / 50) * 5.0;
    setTilt({ x: px, y: py, rx, ry, active: true });
  };

  const resetTilt = () => {
    if (tilt.active) setTilt((t) => ({ ...t, rx: 0, ry: 0, active: false }));
  };

  return (
    <motion.div
      ref={cardRef}
      onMouseMove={(e) => computeTilt(e.clientX, e.clientY)}
      onMouseLeave={resetTilt}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch') computeTilt(e.clientX, e.clientY);
      }}
      onPointerUp={resetTilt}
      onPointerCancel={resetTilt}
      animate={{ rotateX: tilt.rx, rotateY: tilt.ry }}
      transition={scaleSpring({ type: 'spring', stiffness: 360, damping: 26 }, speedNum)}
      className={`relative overflow-hidden ${className}`}
      style={{ ...style, transformPerspective: 900 }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200 z-20"
        style={{
          opacity: tilt.active ? 0.45 : 0,
          background: `radial-gradient(210px circle at ${tilt.x}% ${tilt.y}%, rgba(255,255,255,0.16), transparent 70%)`,
        }}
      />
      {children}
    </motion.div>
  );
}

/**
 * SlotNumberFlow — Bouncy slot-spring NumberFlow respecting animSpeed and reduced motion.
 */
export function SlotNumberFlow({ value, format, locales = 'en-US', className = '', ...rest }) {
  const { speedNum, prefersReducedMotion } = useAnimSpeed();
  const durMult = speedNum === 0.85 ? 1.22 : speedNum === 1.25 ? 0.78 : 1;

  if (prefersReducedMotion) {
    return (
      <NumberFlow
        value={value}
        format={format}
        locales={locales}
        className={className}
        animated={false}
        {...rest}
      />
    );
  }

  return (
    <NumberFlow
      value={value}
      format={format}
      locales={locales}
      className={className}
      transformTiming={{
        duration: Math.round(580 * durMult),
        easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
      }}
      spinTiming={{
        duration: Math.round(580 * durMult),
        easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
      }}
      opacityTiming={{ duration: Math.round(280 * durMult), easing: 'ease-out' }}
      {...rest}
    />
  );
}

const islandListeners = new Set();

function emitIsland(type, message, opts = {}) {
  const action = opts && typeof opts === 'object' && opts.action ? opts.action : null;
  const duration = typeof opts?.duration === 'number' && opts.duration > 0
    ? opts.duration
    : (action ? 6500 : 2800);
  islandListeners.forEach((fn) =>
    fn({ id: Date.now() + Math.random(), type, message: String(message || ''), action, duration })
  );
}

export const appToast = Object.assign(
  (msg, opts) => {
    emitIsland('info', msg, opts);
  },
  {
    success: (msg, opts) => emitIsland('success', msg, opts),
    error: (msg, opts) => emitIsland('error', msg, opts),
    warning: (msg, opts) => emitIsland('error', msg, opts),
    info: (msg, opts) => emitIsland('info', msg, opts),
    dismiss: () => islandListeners.forEach((fn) => fn(null)),
  }
);

/**
 * DynamicIslandToaster — Apple Dynamic Island morphing pill with inline Undo action support.
 */
export function DynamicIslandToaster({ isRedesign = false }) {
  const { speedNum, prefersReducedMotion } = useAnimSpeed();
  const [island, setIsland] = useState(null);
  const [dockPlacement, setDockPlacement] = useState('default'); // 'default' | 'top-safe' | 'bottom-safe'
  const timerRef = useRef(null);
  const handledIdRef = useRef(null);

  useEffect(() => {
    const handler = (evt) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (!evt) {
        setIsland(null);
        return;
      }
      setIsland(evt);
      const ms = typeof evt.duration === 'number' && evt.duration > 0
        ? evt.duration
        : (evt.action ? 6500 : 2800);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setIsland(null);
      }, ms);
    };
    islandListeners.add(handler);
    return () => {
      islandListeners.delete(handler);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  useLayoutEffect(() => {
    if (!island || typeof document === 'undefined') {
      setDockPlacement('default');
      return;
    }
    const sheets = Array.from(document.querySelectorAll('[role="dialog"], .tt-modal-sheet'));
    const visible = sheets.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (visible.length === 0) {
      setDockPlacement('default');
      return;
    }
    const topMost = visible[visible.length - 1].getBoundingClientRect();
    setDockPlacement(topMost.top >= 56 ? 'top-safe' : 'bottom-safe');
  }, [island]);

  const isBottomDock = dockPlacement === 'bottom-safe';
  const layerStyle =
    dockPlacement === 'bottom-safe'
      ? { paddingBottom: 'calc(var(--safe-b, env(safe-area-inset-bottom, 0px)) + 84px)' }
      : dockPlacement === 'top-safe'
        ? { paddingTop: 'max(8px, var(--safe-t, env(safe-area-inset-top, 0px)))' }
        : { paddingTop: 'var(--toast-top, max(12px, var(--safe-t, env(safe-area-inset-top, 0px))))' };

  const content = (
    <div
      data-testid="toast-layer"
      data-toast-placement={dockPlacement}
      className={`fixed inset-x-0 ${isBottomDock ? 'bottom-0' : 'top-0'} z-[9999] flex justify-center px-4 pointer-events-none`}
      style={layerStyle}
    >
      <AnimatePresence>
        {island && (
          <motion.div
            key={island.id}
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: isBottomDock ? 22 : -22, scale: 0.72 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: isBottomDock ? 16 : -16, scale: 0.78 }}
            transition={
              prefersReducedMotion
                ? { duration: 0.15 }
                : scaleSpring({ type: 'spring', stiffness: 460, damping: 28 }, speedNum)
            }
            className="pointer-events-auto max-w-full"
          >
            <div
              className={
                isRedesign
                  ? 'tt-toast-pill px-3.5 py-2 flex items-center gap-2 max-w-full'
                  : 'px-3.5 py-2 rounded-full flex items-center gap-2 shadow-2xl border max-w-full'
              }
              style={
                isRedesign
                  ? undefined
                  : {
                      backgroundColor: '#0B0D14',
                      borderColor: 'rgba(255,255,255,0.14)',
                      color: '#F8FAFC',
                      boxShadow: '0 14px 36px rgba(0,0,0,0.48)',
                    }
              }
            >
              {island.type === 'success' && <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />}
              {island.type === 'error' && <AlertCircle size={15} className="text-rose-500 shrink-0" />}
              {island.type === 'info' && <Info size={15} className="text-sky-500 shrink-0" />}
              <span className="text-[12px] font-semibold tracking-tight truncate min-w-0">{island.message}</span>
              {island.action && (
                <button
                  type="button"
                  data-testid="toast-undo-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    const clickedId = island.id;
                    if (handledIdRef.current === clickedId) return;
                    handledIdRef.current = clickedId;
                    if (timerRef.current) {
                      clearTimeout(timerRef.current);
                      timerRef.current = null;
                    }
                    try {
                      island.action.onClick?.();
                    } finally {
                      // Only dismiss if onClick did NOT replace the toast with a new one (e.g. "Restored ...")
                      setIsland((cur) => (cur && cur.id === clickedId ? null : cur));
                    }
                  }}
                  className="ml-1 min-h-[30px] px-3 py-1 rounded-full text-[12px] font-bold transition-colors shrink-0 whitespace-nowrap touch-manipulation cursor-pointer"
                  style={
                    isRedesign
                      ? { backgroundColor: 'var(--tt-accent-soft)', color: 'var(--tt-accent)' }
                      : { backgroundColor: 'rgba(255,255,255,0.15)', color: '#FFFFFF' }
                  }
                >
                  {island.action.label}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
