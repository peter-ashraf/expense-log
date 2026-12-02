// Where a swipe on a transaction row settles. `startState` is the row's state when the drag began:
// 'closed' | 'left' (Copy/Delete revealed) | 'right' (Installments revealed). `offset` is the row's x at
// release (negative = dragged left), `velocity` the release velocity in px/s.
// An action only opens from rest, past ~40% of its width or on a fast flick. A swipe from an open state
// goes back to closed and never opens the opposite side in the same gesture.
export const SWIPE_WIDTHS = { left: 132, right: 92 };
const OPEN_FRACTION = 0.4;
const FLICK = 300;

export function resolveSwipeSnap({ startState = 'closed', offset = 0, velocity = 0, widths = SWIPE_WIDTHS, canRight = true } = {}) {
  if (startState !== 'closed') {
    // Stay open only if still (nearly) at the open position and not flicked toward rest.
    const open = startState === 'left'
      ? offset < -widths.left * 0.6 && velocity <= FLICK
      : offset > widths.right * 0.6 && velocity >= -FLICK;
    return open ? startState : 'closed';
  }
  if (offset < -widths.left * OPEN_FRACTION || velocity < -FLICK) return 'left';
  if (canRight && (offset > widths.right * OPEN_FRACTION || velocity > FLICK)) return 'right';
  return 'closed';
}
