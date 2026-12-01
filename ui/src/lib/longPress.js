// Long-press detection as a small framework-free controller (unit tested in tests/longpress.test.mjs).
// A press fires `onLongPress` after `delay` ms unless it is cancelled first: the pointer moves more
// than `tolerance` px (a scroll), a swipe starts, the pointer is released, or the browser cancels it.
// After a long-press fires, the click that follows the release is swallowed via consumeClick().
export const LONG_PRESS_MS = 450;
export const LONG_PRESS_TOLERANCE = 10;
const CLICK_WINDOW_MS = 700;

export function createLongPress({
  onLongPress,
  delay = LONG_PRESS_MS,
  tolerance = LONG_PRESS_TOLERANCE,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  now = () => Date.now(),
} = {}) {
  let timer = null;
  let x0 = 0;
  let y0 = 0;
  let firedAt = -Infinity;
  let armed = false;   // fired and still waiting for the trailing click

  const cancel = () => {
    if (timer !== null) { clearTimer(timer); timer = null; }
  };

  return {
    down(e) {
      cancel();
      if (e && e.button != null && e.button > 0) return;   // primary button / touch / pen only
      x0 = e?.clientX ?? 0;
      y0 = e?.clientY ?? 0;
      timer = setTimer(() => {
        timer = null;
        firedAt = now();
        armed = true;
        onLongPress?.();
      }, delay);
    },
    move(e) {
      if (timer === null) return;
      if (Math.hypot((e?.clientX ?? 0) - x0, (e?.clientY ?? 0) - y0) > tolerance) cancel();
    },
    up: cancel,
    cancel,          // pointercancel, drag/swipe start, unmount
    pending: () => timer !== null,
    // true once for the click that trails a fired long-press (and only shortly after it)
    consumeClick() {
      if (!armed) return false;
      armed = false;
      return now() - firedAt < CLICK_WINDOW_MS;
    },
  };
}
