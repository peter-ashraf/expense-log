import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const HomeIcon = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path className="ic-roof" d="M3 10.5L12 3l9 7.5" />
    <path d="M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5" />
    <path className="ic-door" d="M10 21v-6a2 2 0 0 1 4 0v6" />
  </svg>
);

const ActivityIcon = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <line className="ic-line ic-line-1" x1="7" y1="9.2" x2="17" y2="9.2" />
    <line className="ic-line ic-line-2" x1="7" y1="13" x2="17" y2="13" />
    <line className="ic-line ic-line-3" x1="7" y1="16.8" x2="13.5" y2="16.8" />
  </svg>
);

const InsightsIcon = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />
    <path className="ic-pie-slice" d="M22 12A10 10 0 0 0 12 2v10z" />
  </svg>
);

const SettingsIcon = () => (
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <g className="ic-gear">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.42 1.09H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </g>
  </svg>
);

const PlusIcon = () => (
  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path className="ic-plus" d="M12 5v14M5 12h14" />
  </svg>
);

/**
 * Floating bottom-center pill navbar mirrored from TimeTrackerApp-V0.2 RedesignBottomNav.jsx:
 * - Mobile: active tab expands its label smoothly; inactive tabs show icons only
 * - Desktop (>= 769px): ALWAYS displays icons + text for ALL tabs
 * - 720ms Material click ripple, 560ms sliding pill, 640ms icon spring-pop, 740ms semantic SVG icon animations
 */
export default function RedesignBottomNav({
  activeTab,
  onSelectTab,
  onOpenAdd,
  concept,
  hidden = false,
  isViewer = false,
}) {
  const dockRef = useRef(null);
  const pillRef = useRef(null);
  const btnRefs = useRef({});
  const animTimerRef = useRef(null);
  const settleTimerRef = useRef(null);
  const rippleIdRef = useRef(0);
  const rippleTimersRef = useRef([]);
  const [animatingTab, setAnimatingTab] = useState(null);
  const [ripples, setRipples] = useState([]);
  const [addRipple, setAddRipple] = useState(null);

  const items = [
    { id: 'home', label: 'Home', Icon: HomeIcon },
    { id: 'activity', label: 'Activity', Icon: ActivityIcon },
    { id: 'insights', label: 'Insights', Icon: InsightsIcon },
    { id: 'settings', label: 'Settings', Icon: SettingsIcon },
  ];

  const syncPill = useCallback((animate = true) => {
    const pill = pillRef.current;
    const btn = btnRefs.current[activeTab];
    if (!pill || !btn) return;
    const left = btn.offsetLeft;
    const width = btn.offsetWidth;
    if (width <= 0) return;

    if (!animate) {
      pill.style.transition = 'none';
      pill.style.width = `${width}px`;
      pill.style.transform = `translate3d(${left}px, 0, 0)`;
      void pill.offsetWidth;
      pill.style.transition = '';
    } else {
      pill.style.width = `${width}px`;
      pill.style.transform = `translate3d(${left}px, 0, 0)`;
    }
  }, [activeTab]);

  // Smoothly track expanding active label width so the pill stays locked onto the button.
  useLayoutEffect(() => {
    syncPill(true);
    let rafId = null;
    const startedAt = performance.now();
    const tick = (now) => {
      syncPill(true);
      if (now - startedAt < 600) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => syncPill(false), 620);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      clearTimeout(settleTimerRef.current);
    };
  }, [activeTab, concept, syncPill]);

  useEffect(() => {
    const dock = dockRef.current;
    if (!dock) return undefined;
    const onResize = () => syncPill(false);
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onResize);
      ro.observe(dock);
    }
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', onResize);
      clearTimeout(animTimerRef.current);
      rippleTimersRef.current.forEach((t) => clearTimeout(t));
      rippleTimersRef.current = [];
    };
  }, [syncPill]);

  const spawnRipple = (tabId, event) => {
    const btn = event?.currentTarget;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 1.9;
    const isKeyboard = !event.clientX && !event.clientY;
    const x = isKeyboard ? rect.width / 2 : event.clientX - rect.left;
    const y = isKeyboard ? rect.height / 2 : event.clientY - rect.top;
    const rippleId = ++rippleIdRef.current;
    setRipples((prev) => [...prev, { id: rippleId, tabId, x, y, size }]);
    const t = setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== rippleId));
    }, 780);
    rippleTimersRef.current.push(t);
  };

  const handleSelect = (id, event) => {
    spawnRipple(id, event);
    event?.currentTarget?.blur?.();
    setAnimatingTab(null);
    requestAnimationFrame(() => setAnimatingTab(id));
    clearTimeout(animTimerRef.current);
    animTimerRef.current = setTimeout(() => setAnimatingTab(null), 820);
    onSelectTab(id);
  };

  const handleAddClick = (event) => {
    const btn = event?.currentTarget;
    if (btn) {
      const rect = btn.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 1.9;
      const isKeyboard = !event.clientX && !event.clientY;
      const x = isKeyboard ? rect.width / 2 : event.clientX - rect.left;
      const y = isKeyboard ? rect.height / 2 : event.clientY - rect.top;
      const id = ++rippleIdRef.current;
      setAddRipple({ id, x, y, size });
      const t = setTimeout(() => {
        setAddRipple((cur) => (cur && cur.id === id ? null : cur));
      }, 780);
      rippleTimersRef.current.push(t);
    }
    btn?.blur?.();
    onOpenAdd?.();
  };

  return (
    <div
      data-bottom-nav="true"
      className={`tt-mob-dock-wrap ${hidden ? 'is-hidden' : ''}`}
      style={{ paddingBottom: 'max(12px, var(--safe-b, env(safe-area-inset-bottom)))' }}
    >
      <div className="tt-dock-row">
        <nav
          ref={dockRef}
          id="mobile-dock"
          className="tt-mobile-dock"
          aria-label="Primary navigation"
        >
          <span ref={pillRef} className="nav-sliding-pill" aria-hidden="true" />
          {items.map(({ id, label, Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                ref={(el) => { btnRefs.current[id] = el; }}
                type="button"
                className={`mob-nav-btn ${isActive ? 'active' : ''} ${animatingTab === id ? 'is-animating' : ''}`}
                aria-label={label}
                aria-current={isActive ? 'page' : undefined}
                onClick={(e) => handleSelect(id, e)}
              >
                {ripples
                  .filter((r) => r.tabId === id)
                  .map((r) => (
                    <span
                      key={r.id}
                      className="tt-nav-ripple"
                      style={{
                        left: r.x - r.size / 2,
                        top: r.y - r.size / 2,
                        width: r.size,
                        height: r.size,
                      }}
                      aria-hidden="true"
                    />
                  ))}
                <Icon />
                <span className="mob-nav-label">{label}</span>
              </button>
            );
          })}
        </nav>

        {!isViewer && (
          <button
            type="button"
            className="tt-dock-add-btn"
            onClick={handleAddClick}
            aria-label="Add transaction"
            title="Add transaction"
          >
            {addRipple && (
              <span
                key={addRipple.id}
                className="tt-nav-ripple"
                style={{
                  left: addRipple.x - addRipple.size / 2,
                  top: addRipple.y - addRipple.size / 2,
                  width: addRipple.size,
                  height: addRipple.size,
                }}
                aria-hidden="true"
              />
            )}
            <PlusIcon />
          </button>
        )}
      </div>
    </div>
  );
}
