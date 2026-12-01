// Privacy mask that never changes layout: the real content stays rendered (invisible, hidden from assistive tech)
// so the box keeps the exact size it has when shown; the masked dots are overlaid in the same grid cell.
export default function Priv({ on, mask = '••••', children }) {
  if (!on) return children;
  return (
    <span className="priv-wrap">
      <span className="priv-real" aria-hidden="true">
        {children}
      </span>
      <span className="priv-dots privacy-mask" role="img" aria-label="hidden">
        {mask}
      </span>
    </span>
  );
}
