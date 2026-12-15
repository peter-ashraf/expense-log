const EASE_OUT = 'cubic-bezier(.16, 1, .3, 1)';
const EASE_MAGIC = 'cubic-bezier(.3, .7, .25, 1)';

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Flies a temporary pill from `fromEl` to `toEl` in a smooth arc without affecting layout.
 */
export function magicMovePill(fromEl, toEl, label) {
  if (!fromEl || !toEl || reducedMotion() || typeof fromEl.animate !== 'function') {
    return Promise.resolve();
  }
  const a = fromEl.getBoundingClientRect();
  const b = toEl.getBoundingClientRect();
  if (!a.width && !b.width) return Promise.resolve();

  const pill = document.createElement('div');
  pill.textContent = label;
  pill.style.cssText = [
    'position:fixed',
    'z-index:9999',
    'pointer-events:none',
    'margin:0',
    `left:${a.left}px`,
    `top:${a.top}px`,
    'padding:4px 10px',
    'border-radius:9999px',
    'font-size:11px',
    'font-weight:700',
    'white-space:nowrap',
    'background:var(--accent)',
    'color:var(--accent-fg, #fff)',
    'box-shadow:0 6px 18px rgba(0,0,0,0.28)',
  ].join(';');
  document.body.appendChild(pill);

  const dx = b.left - a.left;
  const dy = b.top - a.top;
  return pill
    .animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        {
          transform: `translate(${dx * 0.55}px, ${dy * 0.8 - 22}px) scale(.94) rotate(-6deg)`,
          opacity: 1,
          offset: 0.55,
        },
        { transform: `translate(${dx}px, ${dy}px) scale(.82) rotate(0deg)`, opacity: 0 },
      ],
      { duration: 520, easing: EASE_MAGIC, fill: 'forwards' }
    )
    .finished.catch(() => {})
    .finally(() => pill.remove());
}

/**
 * Bursts tiny accent dots around `el` on landing.
 */
export function sparkleBurst(el, count = 9) {
  if (!el || reducedMotion() || typeof el.animate !== 'function') return;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return;

  for (let i = 0; i < count; i++) {
    const dot = document.createElement('div');
    dot.style.cssText = [
      'position:fixed',
      'width:5px',
      'height:5px',
      'border-radius:9999px',
      'background:var(--accent)',
      'pointer-events:none',
      'z-index:9999',
      `left:${r.left + Math.random() * r.width}px`,
      `top:${r.top + Math.random() * r.height}px`,
    ].join(';');
    document.body.appendChild(dot);
    const ang = Math.random() * Math.PI * 2;
    const dist = 12 + Math.random() * 22;
    dot
      .animate(
        [
          { transform: 'translate(0, 0) scale(1)', opacity: 1 },
          {
            transform: `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist - 6}px) scale(.2)`,
            opacity: 0,
          },
        ],
        { duration: 480 + Math.random() * 200, easing: EASE_OUT }
      )
      .finished.catch(() => {})
      .finally(() => dot.remove());
  }
}

/**
 * Restarts the spring pop animation on `el`.
 */
export function popElement(el) {
  if (!el || reducedMotion()) return;
  el.classList.remove('anim-pop-badge');
  void el.offsetWidth;
  el.classList.add('anim-pop-badge');
}
