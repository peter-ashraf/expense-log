import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Priv from './Priv';
import { motion, AnimatePresence } from 'motion/react';
import {
  ChevronDown,
  ChevronLeft,
  RefreshCw,
  Check,
  Eye,
  Sun,
  Moon,
  Monitor,
  Palette,
} from 'lucide-react';
import { formatAmt, formatEGP } from '../lib/helpers';
import { getExpenseHeaderGreeting } from '../lib/headerGreeting';
import StylePicker from './StylePicker';

export default function TopBar({
  activeTab,
  settingsPage,
  onBackSettings,
  month,
  setMonth,
  months = [],
  account = 'all',
  syncStatus = 'idle',
  pendingCount = 0,
  onSync,
  isViewer = false,
  currency = 'EGP',
  privacyBlur = false,
  isRedesign = false,
  concept = 'obsidian',
  onSetConcept,
  themeMode = 'dark',
  resolvedTheme = 'dark',
  onSetTheme,
  userName = '',
  onSetUserName,
  allEntries = [],
  monthSpent = 0,
  effectiveBudget = 0,
  nextSub = null,
  hideMobileSubbar = false,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [stylePopOpen, setStylePopOpen] = useState(false);
  const [hoveredKey, setHoveredKey] = useState(null);
  const [hlRect, setHlRect] = useState({ top: 0, height: 48 });
  const [now, setNow] = useState(() => new Date());

  const pillRef = useRef(null);
  const menuRef = useRef(null);
  const stylePopRef = useRef(null);
  const suppressClickUntilRef = useRef(0);
  const gestureRef = useRef({
    source: null,
    timer: 0,
    holding: false,
    x: 0,
    y: 0,
    x0: 0,
    y0: 0,
    hoveredKey: null,
    cleanup: null,
  });

  useEffect(() => {
    if (!isRedesign) return undefined;
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, [isRedesign]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  useEffect(() => {
    if (!stylePopOpen) return undefined;
    const onDocDown = (e) => {
      if (stylePopRef.current && !stylePopRef.current.contains(e.target)) {
        setStylePopOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setStylePopOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('touchstart', onDocDown, { passive: true });
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('touchstart', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [stylePopOpen]);

  const currentMonthObj = months.find((m) => m.key === month) || months[0] || {
    key: month || '',
    label: month || 'No data',
    short: month || '',
    available: 0,
    count: 0,
  };

  const trackPointer = useCallback((x, y) => {
    const menuEl = menuRef.current;
    if (!menuEl) return;
    const el = document.elementFromPoint(x, y);
    const row = el && el.closest ? el.closest('[data-month-key]') : null;
    const validRow = row && menuEl.contains(row) ? row : null;
    const nextKey = validRow ? validRow.getAttribute('data-month-key') : null;

    const g = gestureRef.current;
    if (nextKey !== g.hoveredKey) {
      g.hoveredKey = nextKey;
      setHoveredKey(nextKey);
      if (validRow) {
        setHlRect({ top: validRow.offsetTop, height: validRow.offsetHeight });
        navigator.vibrate?.(4);
      }
    }
  }, []);

  const clearActiveGesture = useCallback(() => {
    const g = gestureRef.current;
    clearTimeout(g.timer);
    g.timer = 0;
    if (g.cleanup) {
      g.cleanup();
      g.cleanup = null;
    }
    g.source = null;
    g.holding = false;
    g.hoveredKey = null;
    setHoveredKey(null);
  }, []);

  useEffect(() => {
    return () => clearActiveGesture();
  }, [clearActiveGesture]);

  const beginPointerGesture = useCallback(
    (e, source) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!months.length) return;

      clearActiveGesture();
      const g = gestureRef.current;
      g.source = source;
      g.x = g.x0 = e.clientX;
      g.y = g.y0 = e.clientY;
      g.holding = source === 'menu';
      g.hoveredKey = null;

      const startHold = () => {
        if (g.source !== 'pill' || g.holding) return;
        g.holding = true;
        setMenuOpen(true);
        navigator.vibrate?.(6);
        setTimeout(() => trackPointer(g.x, g.y), 30);
      };

      if (source === 'pill') {
        g.timer = window.setTimeout(startHold, 240);
      } else if (source === 'menu') {
        trackPointer(g.x, g.y);
      }

      const onPointerMove = (ev) => {
        if (!g.source) return;
        g.x = ev.clientX;
        g.y = ev.clientY;

        if (g.source === 'pill' && !g.holding) {
          if (Math.hypot(g.x - g.x0, g.y - g.y0) > 10) {
            clearTimeout(g.timer);
            g.timer = 0;
            startHold();
          }
          return;
        }

        if (g.holding) {
          trackPointer(g.x, g.y);
        }
      };

      const finish = (ev, cancelled) => {
        if (!g.source) return;
        g.x = ev.clientX ?? g.x;
        g.y = ev.clientY ?? g.y;
        const wasHolding = g.holding;
        const gestureSource = g.source;

        if (wasHolding && !cancelled) {
          trackPointer(g.x, g.y);
          const pickedKey = g.hoveredKey;
          suppressClickUntilRef.current = performance.now() + 450;

          if (pickedKey) {
            setMonth(pickedKey);
            setMenuOpen(false);
          } else if (gestureSource === 'pill') {
            const r = pillRef.current?.getBoundingClientRect();
            const overPill =
              r &&
              g.x >= r.left &&
              g.x <= r.right &&
              g.y >= r.top &&
              g.y <= r.bottom;
            if (!overPill) {
              setMenuOpen(false);
            }
          } else if (gestureSource === 'menu') {
            setMenuOpen(false);
          }
        } else if (wasHolding && cancelled && gestureSource === 'pill') {
          setMenuOpen(false);
        }

        clearActiveGesture();
      };

      const onPointerUp = (ev) => finish(ev, false);
      const onPointerCancel = (ev) => finish(ev, true);

      window.addEventListener('pointermove', onPointerMove, true);
      window.addEventListener('pointerup', onPointerUp, true);
      window.addEventListener('pointercancel', onPointerCancel, true);

      g.cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove, true);
        window.removeEventListener('pointerup', onPointerUp, true);
        window.removeEventListener('pointercancel', onPointerCancel, true);
      };
    },
    [clearActiveGesture, months.length, setMonth, trackPointer]
  );

  const isSettings = activeTab === 'settings';
  const isSettingsSubpage = isSettings && settingsPage !== 'home';
  const isSyncing = syncStatus === 'syncing';

  let syncLabel = 'Ready';
  let dotColor = '#10B981';
  if (syncStatus === 'syncing') {
    syncLabel = 'Syncing…';
    dotColor = 'var(--accent)';
  } else if (syncStatus === 'offline') {
    syncLabel = pendingCount ? `Offline · ${pendingCount}` : 'Offline';
    dotColor = '#F59E0B';
  } else if (syncStatus === 'retrying') {
    syncLabel = pendingCount ? `Retry · ${pendingCount}` : 'Reconnecting';
    dotColor = '#F59E0B';
  } else if (syncStatus === 'error') {
    syncLabel = pendingCount ? `Issue · ${pendingCount}` : 'Sync issue';
    dotColor = '#F43F5E';
  } else if (pendingCount > 0) {
    syncLabel = `${pendingCount} pending`;
    dotColor = '#F59E0B';
  } else if (syncStatus === 'synced') {
    syncLabel = 'Synced';
    dotColor = '#10B981';
  }

  const pageTitle =
    activeTab === 'home'
      ? 'Home'
      : activeTab === 'activity'
        ? 'Activity'
        : activeTab === 'insights'
          ? 'Insights'
          : 'Settings';

  const { greeting, subtitle } = useMemo(
    () =>
      getExpenseHeaderGreeting({
        displayName: userName,
        allEntries,
        monthSpent,
        effectiveBudget,
        nextSub,
        month,
        now,
      }),
    [userName, allEntries, monthSpent, effectiveBudget, nextSub, month, now]
  );

  const renderMonthDropdown = (compact = false) => (
    <div className="relative" style={{ zIndex: menuOpen ? 90 : undefined }}>
      <button
        ref={pillRef}
        type="button"
        disabled={!months.length}
        aria-expanded={menuOpen}
        aria-haspopup="listbox"
        onPointerDown={(e) => {
          if (!menuOpen) beginPointerGesture(e, 'pill');
        }}
        onClick={() => {
          if (performance.now() < suppressClickUntilRef.current) return;
          if (months.length) setMenuOpen((o) => !o);
        }}
        className={
          isRedesign
            ? `tt-month-pill ${menuOpen ? 'open' : ''}`
            : `month-pill inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[13px] font-bold border active:scale-95 transition-transform ${
                menuOpen ? 'open' : ''
              }`
        }
        style={{
          ...(isRedesign
            ? {}
            : {
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }),
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
        }}
      >
        <span className="font-display">{compact ? currentMonthObj.short || currentMonthObj.label : currentMonthObj.label}</span>
        <ChevronDown
          size={14}
          className={`transition-transform duration-200 ${menuOpen ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-secondary)' }}
        />
      </button>

      <AnimatePresence>
        {menuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              className="fixed inset-0 z-[240]"
              onClick={() => {
                if (performance.now() < suppressClickUntilRef.current) return;
                setMenuOpen(false);
              }}
            />
            <motion.div
              ref={menuRef}
              role="listbox"
              initial={{ opacity: 0, y: -8, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 460, damping: 32 }}
              className={`absolute left-0 top-full mt-2 w-64 max-h-[60vh] overflow-y-auto overflow-x-hidden no-scrollbar scroll-fade-y scroll-fade-compact rounded-2xl border p-1.5 shadow-2xl z-[250] ${isRedesign ? 'tt-month-menu' : ''}`}
              style={{
                transformOrigin: '24px 0',
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                backdropFilter: isRedesign ? 'none' : 'blur(24px)',
                WebkitBackdropFilter: isRedesign ? 'none' : 'blur(24px)',
                touchAction: months.length > 7 ? 'pan-y' : 'none',
                userSelect: 'none',
                WebkitUserSelect: 'none',
              }}
            >
              <div
                aria-hidden="true"
                className="menu-hl"
                style={{
                  position: 'absolute',
                  left: 6,
                  right: 6,
                  top: 0,
                  borderRadius: 12,
                  pointerEvents: 'none',
                  zIndex: 0,
                  backgroundColor: 'color-mix(in srgb, var(--text-primary) 11%, transparent)',
                  transition:
                    'transform 180ms cubic-bezier(0.3, 1.25, 0.5, 1), height 160ms ease, opacity 120ms ease',
                  transform: `translateY(${hlRect.top}px)`,
                  height: `${hlRect.height}px`,
                  opacity: hoveredKey ? 1 : 0,
                }}
              />

              <div
                className="relative z-10 px-3 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wide flex items-center justify-between gap-2"
                style={{ color: 'var(--text-muted)' }}
                data-testid="month-picker-scope-header"
              >
                <span className="truncate">{account === 'all' ? 'All accounts' : account}</span>
                <span className="shrink-0">Purchase spend &amp; net</span>
              </div>

              {months.map((m, idx) => {
                const active = m.key === month;
                const netVal = m.net ?? Math.round(((m.income || 0) - (m.spent || 0)) * 100) / 100;
                const netColor = netVal > 0 ? 'var(--positive)' : netVal < 0 ? 'var(--negative)' : 'var(--text-secondary)';
                const netText = `${netVal > 0 ? '+' : netVal < 0 ? '−' : ''}${formatAmt(Math.abs(netVal))} ${currency}`;
                return (
                  <motion.button
                    key={m.key}
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-month-key={m.key}
                    initial={{ opacity: 0, y: -5 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.02, duration: 0.18 }}
                    onPointerDown={(e) => {
                      if (months.length <= 7) beginPointerGesture(e, 'menu');
                    }}
                    onClick={() => {
                      if (performance.now() < suppressClickUntilRef.current) return;
                      setMonth(m.key);
                      setMenuOpen(false);
                    }}
                    className="relative z-10 w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    }}
                  >
                    <div>
                      <div
                        className="text-[13px] font-bold flex items-center gap-1.5"
                        style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                      >
                        {m.label}
                        {active && <Check size={13} />}
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <Priv on={privacyBlur} mask="••">{m.count}</Priv> {m.count === 1 ? 'entry' : 'entries'} · Spent <Priv on={privacyBlur} mask="••••">{formatAmt(m.spent || 0)}</Priv>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[9.5px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                        Month net
                      </div>
                      <div
                        className="text-[12px] font-bold tabular-nums"
                        style={{ color: netColor }}
                      >
                        <Priv on={privacyBlur} mask="••••">{netText}</Priv>
                      </div>
                    </div>
                  </motion.button>
                );
              })}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );

  const initials = userName.trim()
    ? userName
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('')
    : '';

  const renderStyleStudioTrigger = () => (
    <div className="relative" ref={stylePopRef}>
      <button
        type="button"
        onClick={() => setStylePopOpen((o) => !o)}
        className={
          isRedesign
            ? 'tt-avatar-btn'
            : 'h-[30px] min-w-[30px] px-2 rounded-full inline-flex items-center justify-center border active:scale-95 transition-transform'
        }
        style={
          isRedesign
            ? undefined
            : {
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--accent)',
              }
        }
        title="Switch Style & Display Name"
        aria-label="Switch Style and Display Name"
        aria-expanded={stylePopOpen}
      >
        {initials ? initials : <Palette size={15} />}
      </button>

      <AnimatePresence>
        {stylePopOpen && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="tt-style-pop space-y-3"
          >
            <div
              className="flex items-center justify-between gap-2 pb-2 border-b"
              style={{ borderColor: 'var(--tt-divider, var(--border-subtle))' }}
            >
              <div>
                <div
                  className="text-[13px] font-bold"
                  style={{ color: 'var(--tt-text, var(--text-primary))' }}
                >
                  Appearance
                </div>
                <div
                  className="text-[11px]"
                  style={{ color: 'var(--tt-text-3, var(--text-muted))' }}
                >
                  Switch style, theme &amp; greeting
                </div>
              </div>
              <div
                className="flex items-center gap-1 p-0.5 rounded-lg border"
                style={{
                  backgroundColor: 'var(--tt-surface-2, var(--bg-pill))',
                  borderColor: 'var(--tt-border, var(--border-subtle))',
                }}
              >
                {[
                  { id: 'light', icon: Sun, label: 'Light mode' },
                  { id: 'dark', icon: Moon, label: 'Dark mode' },
                  { id: 'system', icon: Monitor, label: 'System mode' },
                ].map(({ id, icon: MIcon, label }) => {
                  const active = themeMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-label={label}
                      title={label}
                      onClick={() => onSetTheme?.(id)}
                      className="w-7 h-7 rounded-md inline-flex items-center justify-center transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--tt-surface, var(--bg-card-solid))' : 'transparent',
                        color: active ? 'var(--tt-accent, var(--accent))' : 'var(--tt-text-3, var(--text-muted))',
                        boxShadow: active ? '0 1px 3px rgba(0,0,0,0.12)' : 'none',
                      }}
                    >
                      <MIcon size={13} />
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="quick-display-name"
                className="block text-[10px] font-bold uppercase tracking-wider mb-1"
                style={{ color: 'var(--tt-text-3, var(--text-muted))' }}
              >
                First Name (Greeting)
              </label>
              <input
                id="quick-display-name"
                type="text"
                value={userName}
                onChange={(e) => onSetUserName?.(e.target.value)}
                placeholder="e.g. Peter"
                maxLength={32}
                className="tt-field w-full h-10 px-3 text-[13px] rounded-xl border outline-none"
                style={{
                  backgroundColor: 'var(--tt-surface-2, var(--bg-pill))',
                  borderColor: 'var(--tt-border-strong, var(--border-strong))',
                  color: 'var(--tt-text, var(--text-primary))',
                }}
              />
            </div>

            <StylePicker
              compact
              value={concept}
              onChange={(next) => {
                onSetConcept?.(next);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  // REDESIGN HEADER (Daybreak / Atelier / Sage / Slate)
  if (isRedesign) {
    const cycleTheme = () => {
      const next = themeMode === 'light' ? 'dark' : themeMode === 'dark' ? 'system' : 'light';
      onSetTheme?.(next);
    };
    const ModeIcon = themeMode === 'system' ? Monitor : resolvedTheme === 'dark' ? Sun : Moon;
    const modeLabel =
      themeMode === 'system'
        ? 'Theme: System'
        : resolvedTheme === 'dark'
          ? 'Theme: Dark'
          : 'Theme: Light';

    return (
      <>
        <header className="tt-header">
          <div className="tt-header-inner">
            {/* Desktop Left: Title / Back Pill + Month switcher */}
            <div className="tt-header-left">
              {isSettingsSubpage ? (
                <button
                  type="button"
                  onClick={onBackSettings}
                  className="tt-month-pill"
                >
                  <ChevronLeft size={15} />
                  <span>{settingsPage?.startsWith('card:') ? 'Wallets' : 'Settings'}</span>
                </button>
              ) : (
                <>
                  <h1 className="tt-header-title">{pageTitle}</h1>
                  {!isSettings && renderMonthDropdown(true)}
                </>
              )}
            </div>

            {/* Center on Desktop, Left-Aligned on Mobile (page title hidden on mobile) */}
            <div className="tt-header-center">
              <div className="tt-header-greeting">{greeting}</div>
              <div className="tt-header-quote">{subtitle}</div>
            </div>

            {/* Right: Sync pill + Mode Toggle + Quick Style Switcher */}
            <div className="tt-header-right">
              {isViewer && (
                <span
                  className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold"
                  style={{ backgroundColor: 'var(--tt-ok-soft)', color: 'var(--tt-ok)' }}
                >
                  <Eye size={11} />
                  <span>View</span>
                </span>
              )}

              <button
                type="button"
                onClick={onSync}
                aria-label="Sync now"
                title={syncLabel}
                className="tt-sync-pill"
              >
                {isSyncing ? (
                  <RefreshCw size={12} className="animate-spin" style={{ color: 'var(--tt-accent)' }} />
                ) : (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: dotColor }}
                  />
                )}
                <span className="tt-sync-pill-text">{syncLabel}</span>
              </button>

              <button
                type="button"
                onClick={cycleTheme}
                className="tt-icon-btn"
                title={modeLabel}
                aria-label={modeLabel}
              >
                <ModeIcon size={15} />
              </button>

              {renderStyleStudioTrigger()}
            </div>
          </div>
        </header>

        {/* Mobile sub-bar for Month picker or Settings Back button (keeps header clean & compact) */}
        {!hideMobileSubbar && (isSettingsSubpage || !isSettings) && (
          <div className="tt-mobile-subbar">
            {isSettingsSubpage ? (
              <button type="button" onClick={onBackSettings} className="tt-month-pill">
                <ChevronLeft size={15} />
                <span>{settingsPage?.startsWith('card:') ? 'Wallets' : 'Settings'}</span>
              </button>
            ) : (
              renderMonthDropdown(false)
            )}
            {isViewer && (
              <span
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold"
                style={{ backgroundColor: 'var(--tt-ok-soft)', color: 'var(--tt-ok)' }}
              >
                <Eye size={11} />
                <span>View only</span>
              </span>
            )}
          </div>
        )}
      </>
    );
  }

  // EXISTING STYLES HEADER (Obsidian / Kinetic / Editorial — 100% preserved)
  return (
    <div className="relative px-4 pt-2.5 pb-1.5 flex items-center justify-between gap-2 shrink-0 z-20">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={isSettingsSubpage ? 'settings-back' : isSettings ? 'settings-title' : 'month-picker'}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 4 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        >
          {isSettingsSubpage ? (
            <button
              type="button"
              onClick={onBackSettings}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[13px] font-semibold border active:scale-95 transition-transform"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <ChevronLeft size={15} />
              <span>{settingsPage?.startsWith('card:') ? 'Wallets' : 'Settings'}</span>
            </button>
          ) : isSettings ? (
            <h1
              className="font-display text-[20px] font-extrabold tracking-tight"
              style={{ color: 'var(--text-primary)' }}
            >
              Settings
            </h1>
          ) : (
            renderMonthDropdown(false)
          )}
        </motion.div>
      </AnimatePresence>

      <div className="flex items-center gap-1.5">
        {isViewer && (
          <span
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold"
            style={{ backgroundColor: 'rgba(16, 185, 129, 0.14)', color: 'var(--positive)' }}
          >
            <Eye size={11} />
            <span>View only</span>
          </span>
        )}
        <button
          type="button"
          onClick={onSync}
          aria-label="Sync now"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-semibold border active:scale-95 transition-transform"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          {isSyncing ? (
            <RefreshCw size={11} className="animate-spin" style={{ color: 'var(--accent)' }} />
          ) : (
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: dotColor }}
            />
          )}
          <span>{syncLabel}</span>
        </button>
      </div>
    </div>
  );
}
