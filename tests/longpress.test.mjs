// Long-press controller used by the Activity rows (ui/src/lib/longPress.js), driven by a fake clock.
import { createLongPress } from '../ui/src/lib/longPress.js';
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL:', m); } else console.log('ok  :', m); };

function rig() {
  let t = 0; let id = 0; const timers = new Map(); let fired = 0;
  const lp = createLongPress({
    onLongPress: () => { fired++; },
    setTimer: (fn, ms) => { timers.set(++id, { fn, at: t + ms }); return id; },
    clearTimer: (i) => timers.delete(i),
    now: () => t,
  });
  const advance = (ms) => {
    t += ms;
    for (const [i, x] of [...timers]) if (x.at <= t) { timers.delete(i); x.fn(); }
  };
  return { lp, advance, fired: () => fired };
}
const at = (x, y, extra = {}) => ({ clientX: x, clientY: y, button: 0, ...extra });

{ const r = rig(); r.lp.down(at(5, 5)); r.advance(449); ok(r.fired() === 0, 'does not fire before 450ms');
  r.advance(1); ok(r.fired() === 1, 'fires after 450ms hold'); }
{ const r = rig(); r.lp.down(at(5, 5)); r.advance(200); r.lp.move(at(8, 9)); r.advance(300);
  ok(r.fired() === 1, 'small jitter (<=10px) does not cancel'); }
{ const r = rig(); r.lp.down(at(5, 5)); r.lp.move(at(5, 20)); r.advance(1000);
  ok(r.fired() === 0, 'moving more than 10px (scroll) cancels'); }
{ const r = rig(); r.lp.down(at(5, 5)); r.advance(100); r.lp.cancel(); r.advance(1000);
  ok(r.fired() === 0, 'cancel() (swipe start / pointercancel) prevents firing'); }
{ const r = rig(); r.lp.down(at(5, 5)); r.advance(100); r.lp.up(); r.advance(1000);
  ok(r.fired() === 0, 'releasing before the delay is a tap, not a long-press'); }
{ const r = rig(); r.lp.down(at(5, 5, { button: 2 })); r.advance(1000);
  ok(r.fired() === 0, 'right button never starts a long-press'); }
{ const r = rig(); r.lp.down(at(5, 5)); r.advance(450); r.lp.up(); r.advance(50);
  ok(r.lp.consumeClick() === true, 'the click after a long-press is suppressed');
  ok(r.lp.consumeClick() === false, 'only that one click is suppressed'); }
{ const r = rig(); r.lp.down(at(5, 5)); r.advance(450); r.advance(2000);
  ok(r.lp.consumeClick() === false, 'a stale long-press does not swallow a later click'); }
{ const r = rig(); r.lp.down(at(5, 5)); r.advance(100); r.lp.up();
  ok(r.lp.consumeClick() === false, 'a plain tap is not suppressed'); }
{ const r = rig(); r.lp.down(at(5, 5)); r.advance(300); r.lp.down(at(50, 50)); r.advance(300);
  ok(r.fired() === 0, 'a new press restarts the timer'); r.advance(150); ok(r.fired() === 1, '...and fires 450ms after the new press'); }
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
