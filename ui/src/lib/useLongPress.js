import { useEffect, useMemo, useRef } from 'react';
import { createLongPress } from './longPress';

// Pointer handlers that call `onLongPress` after a ~450ms hold. `enabled` false makes them inert.
// `cancel()` aborts a pending press (call it when a swipe/drag starts); `consumeClick()` tells a click
// handler to ignore the click that follows a long-press.
export function useLongPress(onLongPress, { enabled = true, delay, tolerance } = {}) {
  const cb = useRef(onLongPress);
  cb.current = onLongPress;
  const ctl = useMemo(
    () => createLongPress({ delay, tolerance, onLongPress: () => cb.current?.() }),
    [delay, tolerance],
  );
  useEffect(() => () => ctl.cancel(), [ctl]);
  useEffect(() => { if (!enabled) ctl.cancel(); }, [enabled, ctl]);
  const handlers = useMemo(() => ({
    onPointerDown: (e) => { if (enabled) ctl.down(e); },
    onPointerMove: (e) => ctl.move(e),
    onPointerUp: () => ctl.up(),
    onPointerLeave: () => ctl.cancel(),
    onPointerCancel: () => ctl.cancel(),
    onContextMenu: (e) => { if (enabled) e.preventDefault(); },
  }), [ctl, enabled]);
  return { handlers, cancel: ctl.cancel, consumeClick: ctl.consumeClick, pending: ctl.pending };
}
