// Copy-total helpers for the Activity selection bar (unit tested in tests/copytotal.test.mjs).
const round2 = (n) => { const r = Math.round((Number(n) || 0) * 100) / 100; return r === 0 ? 0 : r; };

// 1234.5 -> "1234.5", -1234.56 -> "-1234.56": a plain number with no grouping or currency.
export const plainTotal = (n) => String(round2(n));

// 1234.5 -> "1,234.5 EGP" (same grouping as the bar shows, without the leading plus)
export const formatTotal = (n, currency = '') =>
  `${round2(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}${currency ? ` ${currency}` : ''}`;

export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through to the textarea route */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}
