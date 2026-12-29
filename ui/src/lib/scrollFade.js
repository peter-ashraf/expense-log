/**
 * Lightweight scroll-edge fade controller for `.scroll-fade-y` containers.
 * - Keeps the top edge 100% crisp at rest (scrollTop <= 2).
 * - Smoothly feathers the top edge once scrolled down, and the bottom edge while more content exists below.
 * - Zero React re-renders: mutates `data-fade-top` / `data-fade-bottom` only when values change.
 */
const THRESHOLD = 2;

export function updateScrollFade(el) {
  if (!el || el.nodeType !== 1) return;
  const maxScroll = el.scrollHeight - el.clientHeight;
  const hasOverflow = maxScroll > THRESHOLD;
  const topVal = hasOverflow && el.scrollTop > THRESHOLD ? '1' : '0';
  const botVal = hasOverflow && el.scrollTop < maxScroll - THRESHOLD ? '1' : '0';
  if (el.dataset.fadeTop !== topVal) el.dataset.fadeTop = topVal;
  if (el.dataset.fadeBottom !== botVal) el.dataset.fadeBottom = botVal;
}

export function refreshAllScrollFades() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('.scroll-fade-y').forEach(updateScrollFade);
}

export function initGlobalScrollFades() {
  if (typeof document === 'undefined') return () => {};

  let rafId = 0;
  const scheduleRefresh = () => {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      refreshAllScrollFades();
    });
  };

  const onScroll = (e) => {
    const target = e.target;
    if (target && target.nodeType === 1 && target.classList?.contains('scroll-fade-y')) {
      updateScrollFade(target);
    }
  };

  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', scheduleRefresh, { passive: true });

  let mo = null;
  if (typeof MutationObserver !== 'undefined') {
    mo = new MutationObserver(scheduleRefresh);
    mo.observe(document.body, { childList: true, subtree: true });
  }

  scheduleRefresh();

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    document.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', scheduleRefresh);
    if (mo) mo.disconnect();
  };
}
