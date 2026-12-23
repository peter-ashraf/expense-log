// Shared pieces for the subscription cards (3D Flip and Pass Deck): the logo, the status badge, the edit form with its
// icon chooser, the action row of an opened card, and the in-app "Cancel subscription" sheet.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, Upload, Globe, X, Pause, Play, Ban, Undo2 } from 'lucide-react';
import { BUNDLED_LOGOS, brandOf, cleanDomain, resolveLogo, util } from '../lib/bridge';
import { useIsRedesign } from '../lib/styles';
import RedesignSelect from './RedesignSelect';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

export function fmtDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const thisYear = new Date().getFullYear();
  return `${d} ${MONTHS[m - 1]}${y !== thisYear ? ` ${y}` : ''}`;
}

const maskStyle = (slug) => ({
  backgroundColor: 'currentColor',
  WebkitMask: `url('icons/brands/${slug}.svg') center / contain no-repeat`,
  mask: `url('icons/brands/${slug}.svg') center / contain no-repeat`,
});

// The mark itself. `look` comes from resolveLogo (mapSubToUi puts it on every sub); a website icon or uploaded image that
// fails to load falls back to the first letter.
export function SubLogo({ sub, size = 32, inner = 18, radius = 10 }) {
  const look = sub.look || resolveLogo(sub);
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [look.src]);
  const letter = (sub.name || '').trim().charAt(0).toUpperCase() || '+';
  return (
    <span
      className="bg-white/95 flex items-center justify-center shrink-0 shadow-sm overflow-hidden"
      style={{ width: size, height: size, borderRadius: radius, color: look.color || '#4F46E5' }}
    >
      {look.kind === 'slug' ? (
        <span aria-hidden="true" className="block" style={{ width: inner, height: inner, ...maskStyle(look.slug) }} />
      ) : (look.kind === 'img' || look.kind === 'fav') && !broken ? (
        <img
          src={look.src}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setBroken(true)}
          style={{ width: inner + 4, height: inner + 4, objectFit: 'contain', borderRadius: 4 }}
        />
      ) : (
        <span className="font-black leading-none" style={{ fontSize: Math.round(size * 0.44) }}>
          {letter}
        </span>
      )}
    </span>
  );
}

// Text, never colour alone: "✓ Paid", "Skipped", "in 3 days", "2 days late", "Ends 31 Dec", "Paused", "Ended"
export function subStatus(sub) {
  if (sub.ended) return { text: 'Ended', tone: 'ends' };
  if (sub.paused) return { text: 'Paused', tone: '' };
  if (sub.ends) return { text: `Ends ${fmtDate(sub.ends)}`, tone: 'ends' };
  if (sub.paidThisMonth) return { text: '✓ Paid', tone: 'ok' };
  if (sub.skippedThisMonth) return { text: 'Skipped', tone: '' };
  if (sub.overdue) return { text: `${-sub.daysLeft} day${sub.daysLeft === -1 ? '' : 's'} late`, tone: 'late' };
  if (sub.daysLeft === 0) return { text: 'Today', tone: '' };
  return { text: `in ${sub.daysLeft} day${sub.daysLeft === 1 ? '' : 's'}`, tone: '' };
}

export function StatusBadge({ sub }) {
  const st = subStatus(sub);
  return (
    <span className="sub-badge" data-tone={st.tone || undefined} aria-label={`Status: ${st.text}`}>
      {st.text}
    </span>
  );
}

// the "Next" field on a card: a friendly date, and for a late one the date it was due
export function nextField(sub) {
  if (sub.ended) return { label: 'Ended', value: fmtDate(sub.ends) };
  if (sub.noMoreRenewals) return { label: 'Ends', value: fmtDate(sub.ends) };
  if (sub.overdue) return { label: 'Was due', value: fmtDate(sub.thisDate) };
  return { label: 'Next', value: fmtDate(sub.nextDate) || '—' };
}

export function renewLine(sub) {
  if (sub.ended) return `Ended ${fmtDate(sub.ends)}`;
  const cyc = sub.yearly ? 'yearly' : `day ${sub.day}`;
  if (sub.noMoreRenewals) return `Cancelled · stays until ${fmtDate(sub.ends)}`;
  if (sub.overdue) return `Was due ${fmtDate(sub.thisDate)} · ${cyc}`;
  return `Renews ${fmtDate(sub.nextDate)} · ${cyc}`;
}

// ---- uploaded icon: square-crop, 128 px PNG (smaller if needed to stay under ~20 KB)
async function imageToDataUrl(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('That file is not an image'));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    for (const px of [128, 96, 72, 56]) {
      const c = document.createElement('canvas');
      c.width = px;
      c.height = px;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, sx, sy, side, side, 0, 0, px, px);
      let out = c.toDataURL('image/png');
      if (out.length > 20000) out = c.toDataURL('image/webp', 0.85);
      if (!/^data:image\/webp/.test(out) && out.length > 20000) out = c.toDataURL('image/jpeg', 0.85);
      if (out.length <= 20000) return out;
    }
    throw new Error('That image is too detailed; try a simpler one');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const LOGO_NAMES = { chessdotcom: 'chess.com', googledrive: 'google one / drive', googlegemini: 'gemini', openai: 'chatgpt openai', primevideo: 'prime video amazon', hbomax: 'hbo max', x: 'x twitter' };

// Choose an icon: Auto (from the name), a bundled logo, a website icon (only fetched once the person applies a website),
// or an uploaded image. `value` is what goes into the Logo column.
export function IconChooser({ name, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const known = brandOf(name).domain;
  const [domain, setDomain] = useState(/^fav:/.test(value || '') ? value.slice(4) : '');
  const [err, setErr] = useState('');
  const fileRef = useRef(null);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return BUNDLED_LOGOS.filter((s) => !t || s.includes(t) || (LOGO_NAMES[s] || '').includes(t));
  }, [q]);
  const current = resolveLogo({ name, logo: value });
  const label = !value ? 'Auto' : /^fav:/.test(value) ? `Website · ${value.slice(4)}` : /^data:/.test(value) ? 'Uploaded image' : value;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <SubLogo sub={{ name, look: current }} size={30} inner={16} radius={9} />
        <div className="flex-1 min-w-0 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
          Icon: <b style={{ color: 'var(--text-primary)' }}>{label}</b>
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="px-2.5 py-1 rounded-full text-[11px] font-bold border"
          style={{ backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
        >
          {open ? 'Done' : 'Choose icon'}
        </button>
      </div>
      {open && (
        <div className="p-2.5 rounded-xl border space-y-2" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-pill)' }}>
          <label className="flex items-center gap-1.5 px-2 rounded-lg border" style={{ borderColor: 'var(--border-strong)' }}>
            <Search size={13} aria-hidden="true" style={{ color: 'var(--text-muted)' }} />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search logos"
              aria-label="Search bundled logos"
              className="flex-1 min-w-0 py-1.5 bg-transparent text-[16px] outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </label>
          <div className="grid grid-cols-7 gap-1.5 max-h-[118px] overflow-y-auto no-scrollbar" role="listbox" aria-label="Bundled logos">
            <button
              type="button"
              role="option"
              aria-selected={!value}
              onClick={() => onChange('')}
              className="h-9 rounded-lg border text-[10px] font-bold"
              style={{ borderColor: !value ? 'var(--accent)' : 'var(--border-subtle)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-card)' }}
            >
              Auto
            </button>
            {list.map((slug) => (
              <button
                key={slug}
                type="button"
                role="option"
                aria-selected={value === slug}
                aria-label={LOGO_NAMES[slug] || slug}
                title={LOGO_NAMES[slug] || slug}
                onClick={() => onChange(slug)}
                className="h-9 rounded-lg border flex items-center justify-center"
                style={{ borderColor: value === slug ? 'var(--accent)' : 'var(--border-subtle)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-card)' }}
              >
                <span aria-hidden="true" className="block w-[18px] h-[18px]" style={maskStyle(slug)} />
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <Globe size={14} aria-hidden="true" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              inputMode="url"
              autoCapitalize="off"
              spellCheck="false"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder={known || 'website, e.g. shahid.net'}
              aria-label="Website for the icon"
              className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border bg-transparent text-[16px] outline-none"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            />
            <button
              type="button"
              onClick={() => {
                const d = cleanDomain(domain || known);
                if (!d) return setErr('Type a website like example.com');
                setErr('');
                setDomain(d);
                onChange(`fav:${d}`);
              }}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              Use website icon
            </button>
          </div>
          <p className="text-[10px] leading-snug" style={{ color: 'var(--text-muted)' }}>
            Website icons come from google.com/s2/favicons and are only loaded after you tap “Use website icon”.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-card)' }}
            >
              <Upload size={12} aria-hidden="true" /> Upload image
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label="Upload an icon image"
              onChange={async (e) => {
                const f = e.target.files && e.target.files[0];
                e.target.value = '';
                if (!f) return;
                try {
                  onChange(await imageToDataUrl(f));
                  setErr('');
                } catch (x) {
                  setErr(x.message || 'Could not read that image');
                }
              }}
            />
            {err && <span role="alert" className="text-[11px] text-rose-500">{err}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

const fieldCls = 'w-full px-3 py-2 rounded-xl border bg-transparent text-[16px] outline-none';
const fieldStyle = { borderColor: 'var(--border-strong)', color: 'var(--text-primary)' };
const lblCls = 'block text-[10px] font-bold uppercase tracking-wider mb-1';
const lblStyle = { color: 'var(--text-secondary)' };

// Add / edit form. `initial` is a raw (store) subscription or a preset; onSave gets the whole record for saveSubscription.
export function SubForm({ initial = {}, accounts = [], categories, currency = 'EGP', title, onSave, onCancel, saveLabel = 'Save', yearlySupported = true, formId, compact = false }) {
  const isRedesign = useIsRedesign();
  const cats = (categories?.order || []).filter((c) => c !== 'Income');
  const initYearly = /^yearly-/.test(initial.cycle || '');
  const [name, setName] = useState(initial.name || '');
  const [amount, setAmount] = useState(initial.amount ? String(initial.amount) : '');
  const [day, setDay] = useState(String(initial.day || Math.min(28, Number(util.todayStr().slice(8, 10)) || 1)));
  const [yearly, setYearly] = useState(initYearly);
  const [month, setMonth] = useState(initYearly ? Number(initial.cycle.slice(7)) : Number(util.todayStr().slice(5, 7)));
  const [category, setCategory] = useState(initial.category || (cats.includes('Subscriptions') ? 'Subscriptions' : cats[0] || ''));
  const [account, setAccount] = useState(initial.account || accounts[0]?.name || '');
  const [logo, setLogo] = useState(initial.logo && initial.logo === brandOf(initial.name).logo ? '' : initial.logo || '');
  const [err, setErr] = useState('');
  const nameRef = useRef(null);
  useEffect(() => {
    if (!initial.id) nameRef.current?.focus({ preventScroll: true });
  }, []);

  const submit = (e) => {
    e.preventDefault();
    const n = name.replace(/\s+/g, ' ').trim();
    const amt = Math.round(parseFloat(String(amount).replace(/,/g, '')) * 100) / 100;
    const d = parseInt(day, 10);
    if (!n) return setErr('Give it a name');
    if (!(amt > 0)) return setErr(`Enter the amount a ${yearly ? 'year' : 'month'}`);
    if (!(d >= 1 && d <= 31)) return setErr('Renewal day must be 1 to 31');
    setErr('');
    const sameName = initial.name && initial.name.trim().toLowerCase() === n.toLowerCase();
    onSave({
      ...initial,
      name: n,
      amount: amt,
      day: d,
      category,
      sub: sameName ? initial.sub || '' : '',
      account: account || accounts[0]?.name || '',
      logo,
      // a colour the person never picked follows the brand
      color: sameName && initial.color ? initial.color : brandOf(n).color,
      cycle: yearly ? `yearly-${pad(month)}` : '',
    });
  };

  return (
    <form id={formId} onSubmit={submit} className={compact ? 'space-y-2' : 'space-y-2.5'} aria-label={title || `Edit ${initial.name || 'subscription'}`}>
      {title && <div className="text-[13px] font-bold" style={{ color: 'var(--text-primary)' }}>{title}</div>}
      <label className="block">
        <span className={lblCls} style={lblStyle}>Name</span>
        <input ref={nameRef} type="text" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Netflix" autoComplete="off" className={fieldCls} style={fieldStyle} />
      </label>
      {yearlySupported && (
        <div role="radiogroup" aria-label="Billing cycle" className="grid grid-cols-2 gap-1 p-1 rounded-xl border" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-pill)' }}>
          {[['Monthly', false], ['Yearly', true]].map(([l, v]) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={yearly === v}
              onClick={() => setYearly(v)}
              className="py-1.5 rounded-lg text-[12px] font-bold"
              style={{ backgroundColor: yearly === v ? 'var(--accent)' : 'transparent', color: yearly === v ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
            >
              {l}
            </button>
          ))}
        </div>
      )}
      <div className={`grid gap-2 ${yearly ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <label className="block">
          <span className={lblCls} style={lblStyle}>{yearly ? 'Amount a year' : 'Amount a month'}</span>
          <input type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={`0.00 ${currency}`} autoComplete="off" className={fieldCls} style={fieldStyle} />
        </label>
        {yearly && (
          <div className="block">
            <span className={lblCls} style={lblStyle}>Renews in</span>
            {isRedesign ? (
              <RedesignSelect
                value={String(month)}
                onChange={(e) => setMonth(Number(e.target.value))}
                ariaLabel="Renewal month"
                options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))}
              />
            ) : (
              <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className={fieldCls} style={fieldStyle}>
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1} style={{ color: '#000' }}>{m}</option>
                ))}
              </select>
            )}
          </div>
        )}
        <label className="block">
          <span className={lblCls} style={lblStyle}>Renewal day</span>
          <input type="number" inputMode="numeric" min="1" max="31" step="1" value={day} onChange={(e) => setDay(e.target.value)} placeholder="1–31" className={fieldCls} style={fieldStyle} />
        </label>
      </div>
      <div className="block">
        <span className={lblCls} style={lblStyle}>Category</span>
        {isRedesign ? (
          <RedesignSelect
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            ariaLabel="Subscription category"
            options={cats.map((c) => ({ value: c, label: c }))}
          />
        ) : (
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={fieldCls} style={fieldStyle}>
            {cats.map((c) => (
              <option key={c} value={c} style={{ color: '#000' }}>{c}</option>
            ))}
          </select>
        )}
      </div>
      <div>
        <span className={lblCls} style={lblStyle} id="sub-acc-lbl">Paid from</span>
        <div className="flex gap-1.5 flex-wrap" role="radiogroup" aria-labelledby="sub-acc-lbl">
          {accounts.map((a) => (
            <button
              key={a.name}
              type="button"
              role="radio"
              aria-checked={account === a.name}
              onClick={() => setAccount(a.name)}
              className="px-2.5 py-1 rounded-full text-[11px] font-semibold border"
              style={{
                backgroundColor: account === a.name ? 'var(--accent)' : 'var(--bg-pill)',
                borderColor: account === a.name ? 'var(--accent)' : 'var(--border-subtle)',
                color: account === a.name ? 'var(--accent-fg)' : 'var(--text-secondary)',
              }}
            >
              {a.name}
            </button>
          ))}
        </div>
      </div>
      <IconChooser name={name} value={logo} onChange={setLogo} />
      {err && <div role="alert" className="text-[12px] font-semibold text-rose-500">{err}</div>}
      {!compact && (
      <div className="grid grid-cols-2 gap-2 pt-0.5">
        <button type="button" onClick={onCancel} className="py-2.5 rounded-xl text-[13px] font-bold border" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)', backgroundColor: 'var(--bg-pill)' }}>
          Cancel
        </button>
        <button type="submit" className="py-2.5 rounded-xl text-[13px] font-bold" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}>
          {saveLabel}
        </button>
      </div>
      )}
    </form>
  );
}

// Pause / Resume, Cancel subscription (or Undo cancel) for an opened card. `dark` = on the dark card back.
export function SubActionRow({ sub, onPause, onRequestCancel, onUndoCancel, dark = false }) {
  const base = 'flex-1 py-2 rounded-xl text-[12px] font-bold border flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform';
  const st = dark
    ? { backgroundColor: 'rgba(255,255,255,0.08)', borderColor: 'rgba(255,255,255,0.18)', color: '#fff' }
    : { backgroundColor: 'var(--bg-pill)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' };
  return (
    <div className="flex gap-2">
      {onPause && (
        <button type="button" onClick={() => onPause(sub)} className={base} style={st}>
          {sub.paused ? <Play size={12} aria-hidden="true" /> : <Pause size={12} aria-hidden="true" />}
          <span>{sub.paused ? 'Resume' : 'Pause'}</span>
        </button>
      )}
      {sub.ends && onUndoCancel ? (
        <button type="button" onClick={() => onUndoCancel(sub)} className={base} style={st}>
          <Undo2 size={12} aria-hidden="true" />
          <span>Undo cancel</span>
        </button>
      ) : (
        onRequestCancel && (
          <button type="button" onClick={() => onRequestCancel(sub)} className={base} style={{ ...st, color: dark ? '#FDA4AF' : '#E11D48' }}>
            <Ban size={12} aria-hidden="true" />
            <span>Cancel subscription</span>
          </button>
        )
      )}
    </div>
  );
}

// The last day a cancelled-at-end-of-period subscription stays: the day before its next renewal. A renewal that is
// already due (late, not logged yet) counts as the current period, so it stays until the day before the one after it.
function addPeriod(iso, yearly, day) {
  const [y, m] = iso.split('-').map(Number);
  const ny = yearly ? y + 1 : m === 12 ? y + 1 : y;
  const nm = yearly ? m : m === 12 ? 1 : m + 1;
  const last = new Date(ny, nm, 0).getDate();
  return `${ny}-${pad(nm)}-${pad(Math.min(day || Number(iso.slice(8, 10)), last))}`;
}
export function endOfPeriod(sub, today = util.todayStr()) {
  let next = sub.nextDate || sub.thisDate || today;
  if (sub.overdue || next < today) next = addPeriod(sub.thisDate || next, sub.yearly, sub.day);
  const d = new Date(next + 'T12:00:00');
  d.setDate(d.getDate() - 1);
  const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return iso < today ? today : iso;
}

export function CancelSheet({ sub, canEndOfPeriod = true, onEndOfPeriod, onDeleteNow, onClose }) {
  const firstRef = useRef(null);
  useEffect(() => {
    if (!sub) return;
    firstRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sub]);
  if (!sub) return null;
  const host = document.getElementById('phone-shell') || document.body;
  const until = endOfPeriod(sub);
  return createPortal(
    <div className="tt-modal-overlay fixed sm:absolute inset-0 z-[80] flex items-end justify-center" role="dialog" aria-modal="true" aria-labelledby="cancel-sheet-title">
      <div className="absolute inset-0 bg-black/55" onClick={onClose} />
      <div className="tt-modal-sheet tt-modal-sheet--compact relative w-full max-w-[460px] m-3 p-4 rounded-[24px] border space-y-2.5 shadow-2xl" style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 id="cancel-sheet-title" className="text-[15px] font-extrabold">Cancel {sub.name}?</h3>
            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>Nothing is charged or cancelled with the provider; this only changes your tracker.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: 'var(--bg-pill)', color: 'var(--text-secondary)' }}>
            <X size={15} />
          </button>
        </div>
        {canEndOfPeriod && (
          <button
            ref={firstRef}
            type="button"
            onClick={() => onEndOfPeriod(sub, until)}
            className="w-full p-3 rounded-2xl text-left border-2"
            style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--accent-soft)' }}
          >
            <div className="text-[13px] font-extrabold">Cancel at end of period</div>
            <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>Stays until {fmtDate(until)}, then moves to Ended. No more renewals after that.</div>
          </button>
        )}
        <button
          ref={canEndOfPeriod ? undefined : firstRef}
          type="button"
          onClick={() => onDeleteNow(sub)}
          className="w-full p-3 rounded-2xl text-left border"
          style={{ borderColor: 'var(--border-strong)', backgroundColor: 'var(--bg-pill)' }}
        >
          <div className="text-[13px] font-extrabold text-rose-500">Delete now</div>
          <div className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>Removes it at once (you can undo for a few seconds). Logged payments stay.</div>
        </button>
        {!canEndOfPeriod && (
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Cancel at end of period needs script v12: update it in Settings › About.</p>
        )}
        <button type="button" onClick={onClose} className="w-full py-2.5 rounded-xl text-[13px] font-bold" style={{ color: 'var(--text-secondary)' }}>
          Keep it
        </button>
      </div>
    </div>,
    host
  );
}

// a small round icon button for the card header (label = accessible name and tooltip)
export function HeaderIcon({ label, onClick, children, tone, light = false, primary = false, type = 'button', form }) {
  const style = light
    ? primary
      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--accent)' }
      : { backgroundColor: 'var(--bg-pill)', color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }
    : { backgroundColor: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.15)', color: tone === 'danger' ? '#FDA4AF' : 'rgba(255,255,255,0.9)' };
  return (
    <button
      type={type}
      form={form}
      onClick={onClick}
      aria-label={label}
      title={label}
      className="w-7 h-7 rounded-full flex items-center justify-center border active:scale-90 transition-transform"
      style={style}
    >
      {children}
    </button>
  );
}

