import { useEffect, useMemo, useState } from 'react';
import * as store from '../../../js/store.js';
import * as util from '../../../js/util.js';
import * as vault from '../../../js/vault.js';
import { promptUnlock } from '../../../js/vaultui.js';
import * as lk from '../../../js/lockui.js';
import { hardReload } from '../../../js/refresh.js';
import { parseMessages, shouldRouteSmsToReview, suggestNote, suggestVehicles, FUEL_BIG_FILL, parseInstallmentSms, accountForLast4 } from '../../../js/quick.js';
import { computeInsights, computeAllTime, computeStreak, weeklySeries, topMerchants } from '../../../js/insights.js';
import { buildWorkbook, parseWorkbook } from '../../../js/xlsx.js';
import { readCsvEntries, decodeText } from '../../../js/csv.js';
import * as inst from '../../../js/installments.js';
import * as billing from '../../../js/billing.js';
import { brandOf, stateOf as subStateOf, resolveLogo, costs as subCosts, cycleOf, spotCandidates, BUNDLED_LOGOS, cleanDomain, faviconUrl, normName, entryMatchesSub } from '../../../js/subs.js';

export const APP_VERSION = '3.31.3';
export const SCRIPT_LATEST = 20;
let smsCheckRef = null;
export const checkSms = (force = false) => (smsCheckRef ? smsCheckRef(force) : undefined);

const SMS_SEEN = 'el_sms_seen';
const smsSeen = () => {
  try { return new Set(JSON.parse(localStorage.getItem(SMS_SEEN) || '[]')); } catch { return new Set(); }
};
const smsRemember = (ids) => {
  try {
    const all = [...smsSeen(), ...ids].slice(-300);
    localStorage.setItem(SMS_SEEN, JSON.stringify(all));
  } catch { /* ignore */ }
};

export function markSmsDone(ids) {
  const cleanIds = (ids || []).filter(Boolean);
  if (!cleanIds.length) return;
  smsRemember(cleanIds);
  store.smsDone(cleanIds).catch(() => {});
}
/** Sync button: sync, then force an SMS inbox check. */
export const syncNow = () => Promise.resolve(store.sync()).finally(() => checkSms(true));
export const VLINK_KEY = 'el_vlink';
export const isPreviewIsolatedEnv = () => store.isPreviewIsolatedEnv();
export const PROD_ORIGIN = store.PROD_ORIGIN;
export { parseInstallmentSms, accountForLast4, inst, billing, store, util, vault, lk, hardReload, parseMessages, suggestNote, suggestVehicles, FUEL_BIG_FILL, computeInsights, computeAllTime, computeStreak, weeklySeries, topMerchants, buildWorkbook, parseWorkbook, readCsvEntries, decodeText, brandOf, subStateOf, resolveLogo, subCosts, cycleOf, spotCandidates, BUNDLED_LOGOS, cleanDomain, faviconUrl, normName, entryMatchesSub };

const STYLE_BG = {
  obsidian: { light: '#F3F5FA', dark: '#06070C' },
  kinetic: { light: '#F7F8FC', dark: '#090B10' },
  editorial: { light: '#FAF8F4', dark: '#111215' },
  daybreak: { light: '#F2F3F7', dark: '#000000' },
  atelier: { light: '#F6F2EB', dark: '#151210' },
  sage: { light: '#F3F5F2', dark: '#0F1412' },
  slate: { light: '#F5F6FA', dark: '#101218' },
};

const RATING_EMOJI_TO_ID = { '🔥': 'love', '😐': 'meh', '💤': 'sleep', love: 'love', meh: 'meh', sleep: 'sleep' };
const RATING_ID_TO_EMOJI = { love: '🔥', meh: '😐', sleep: '💤' };

export function toUiRating(r) {
  return RATING_EMOJI_TO_ID[r] || '';
}

export function toStoreRating(r) {
  return RATING_ID_TO_EMOJI[r] || '';
}

export function viewLinkUrl(cfg, token) {
  const base = location.origin + location.pathname;
  const u = cfg && cfg.demo ? 'demo' : (cfg && cfg.url) || '';
  return `${base}#v=${encodeURIComponent(u)}&t=${encodeURIComponent(token)}`;
}

export function parseViewLink(str) {
  try {
    const raw = String(str || '').trim();
    if (!raw) return null;
    const h = raw.includes('#') ? raw.split('#').slice(1).join('#') : raw;
    const p = new URLSearchParams(h);
    const v = p.get('v');
    const t = p.get('t');
    if (!v || !t) return null;
    return v === 'demo' ? { demo: true, token: t } : { url: v, token: t };
  } catch {
    return null;
  }
}

export function hexMixColor(concept, resolvedTheme, p = 0) {
  const s = STYLE_BG[concept] ? concept : 'obsidian';
  const base = STYLE_BG[s][resolvedTheme === 'light' ? 'light' : 'dark'].replace('#', '');
  if (p <= 0.001) return '#' + base;
  const k = 1 - 0.42 * p;
  return (
    '#' +
    [0, 2, 4]
      .map((i) => Math.round(parseInt(base.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0'))
      .join('')
  );
}

// Restores <meta name="theme-color"> plus html/body background and forces iOS Safari
// to re-sample the status bar after a modal/sheet backdrop closes.
export function syncStatusBarTheme(concept, resolvedTheme, dimmed = false, forceRefresh = false) {
  if (typeof document === 'undefined') return '';
  const hex = hexMixColor(concept, resolvedTheme, dimmed ? 1 : 0);
  const html = document.documentElement;
  html.classList.toggle('has-modal-open', Boolean(dimmed));
  html.style.backgroundColor = hex;
  if (document.body) document.body.style.backgroundColor = hex;
  const existing = document.querySelector('meta[name="theme-color"]');
  if (forceRefresh && !dimmed && document.head) {
    // Re-inserting <meta name="theme-color"> forces WebKit/iOS Safari to discard any
    // dark grey status-bar tint sampled from a closed fixed modal backdrop.
    if (existing) existing.remove();
    const fresh = document.createElement('meta');
    fresh.setAttribute('name', 'theme-color');
    fresh.setAttribute('content', hex);
    document.head.appendChild(fresh);
  } else if (existing) {
    existing.setAttribute('content', hex);
  }
  return hex;
}

// iOS home-indicator double-inset compensation (ported identically from js/app.js)
let lastFitInfo = '';
export function getFitInfo() {
  return lastFitInfo;
}

export function fitApp() {
  const root = document.documentElement;
  const standalone = window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;width:0;visibility:hidden;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px) 0';
  document.body.appendChild(probe);
  const inset = probe.offsetHeight;
  probe.style.padding = 'env(safe-area-inset-top,0px) 0 0 0';
  const insetTop = probe.offsetHeight;
  probe.remove();
  const gap = standalone && window.innerHeight > window.innerWidth
    ? Math.max(screen.width, screen.height) - window.innerHeight
    : 0;
  const shortUnderBar = gap > 8 && insetTop >= gap - 8;
  root.style.setProperty('--safe-b', shortUnderBar ? '0px' : 'env(safe-area-inset-bottom, 0px)');
  const vv = window.visualViewport ? Math.round(window.visualViewport.height) : '-';
  lastFitInfo = `inner ${window.innerWidth}×${window.innerHeight} · visual ${vv} · screen ${screen.width}×${screen.height} · insets ${insetTop}+${inset - insetTop} · gap ${gap}${shortUnderBar ? ' (compensated)' : ''} · ${standalone ? 'app' : 'browser'}`;
}

// iOS 9-second storage hang rescue + lock screen wiring
let booted = false;
function bootRescue(why) {
  if (booted) return;
  const root = document.documentElement;
  root.classList.add('locked');
  ['#lockBio', '#lockPin', '#lockPass'].forEach((s) => {
    const el = document.querySelector(s);
    if (el) el.hidden = true;
  });
  const lt = document.querySelector('#lockTitle');
  const ls = document.querySelector('#lockSub');
  if (lt) lt.textContent = 'Still opening…';
  if (ls) ls.textContent = (why ? 'This phone’s storage didn’t respond. ' : 'This is taking longer than usual. ') + 'Tap anywhere to reload.';
  const lock = document.querySelector('#lock');
  if (!lock || lock.dataset.rescue) return;
  lock.dataset.rescue = '1';
  lock.addEventListener('click', (e) => {
    if (booted) return;
    if (e.target.closest('#lockReset')) {
      if (confirm('Still stuck after reloading?\n\nThis clears the app’s copy on this phone and starts fresh. Your Google Sheet is untouched; anything not yet uploaded from this phone is lost.')) {
        try { ['el_lock', 'el_vault'].forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
        try { indexedDB.deleteDatabase('expenselog'); indexedDB.deleteDatabase('expenselog-keys'); } catch { /* ignore */ }
        setTimeout(() => location.reload(), 600);
      }
      return;
    }
    location.reload();
  });
}

// iOS WebSpeech warm-hold helper
let micStream = null;
let micTimer = null;
export async function holdMic() {
  clearTimeout(micTimer);
  if (micStream && micStream.active) return;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    micStream = null;
  }
}
export function releaseMic() {
  clearTimeout(micTimer);
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
}
export function scheduleMicRelease() {
  clearTimeout(micTimer);
  if (micStream) micTimer = setTimeout(releaseMic, 15000);
}

// Account helpers matching js/app.js
export function cashFlow(v, accName) {
  let spent = 0;
  let income = 0;
  for (const k of v.months) {
    for (const e of v.by[k].entries) {
      if (e.account === accName && !e.converted) {
        if (e.type === 'Expense') spent += e.amount;
        else if (e.type === 'Income') income += e.amount;
      }
    }
  }
  return { spent, income };
}

export function cashLeft(v, a) {
  if (!a || !(a.limit > 0)) return null;
  const f = cashFlow(v, a.name);
  return Math.round((a.limit - f.spent + f.income) * 100) / 100;
}

export function cashStartFor(v, a, nowAmt) {
  const f = cashFlow(v, a.name);
  return Math.max(0.01, Math.round((nowAmt + f.spent - f.income) * 100) / 100);
}

export function scopedMonth(v, monthKey, accountFilter) {
  const m = v.by[monthKey] || { key: monthKey, entries: [], spent: 0, income: 0, realIncome: 0, cardPayments: 0, refunds: 0, start: 0, available: 0 };
  if (!accountFilter || accountFilter === 'all') return m;
  const entries = m.entries.filter((e) => e.account === accountFilter);
  const ledgerMeta = store.billingView()?.ledgerMeta || {};
  const t = inst.monthTotals(entries, v.plans || [], { accounts: v.accounts || [], ledgerMeta });
  return {
    key: m.key,
    entries,
    spent: t.spent,
    income: t.income,
    realIncome: t.realIncome,
    cardPayments: t.cardPayments,
    refunds: t.refunds,
    outflow: t.outflow,
    start: 0,
    available: Math.round((t.income - t.outflow) * 100) / 100,
    scoped: true,
  };
}

export function budgetForAccount(v, settings, accountFilter) {
  const live = (v.accounts || []).filter((a) => !a.archived);
  if (accountFilter && accountFilter !== 'all') {
    const a = live.find((x) => x.name === accountFilter);
    return a && a.type !== 'cash' ? Number(a.limit) || 0 : 0;
  }
  const own = Number(settings.budget) || 0;
  if (own > 0) return own;
  const cards = live.filter((a) => a.type !== 'cash');
  return cards.length && cards.every((a) => a.limit > 0)
    ? cards.reduce((n, a) => n + Number(a.limit), 0)
    : 0;
}

const CARD_PALETTE = ['#6366F1', '#3B82F6', '#8B5CF6', '#EC4899', '#0EA5E9'];
const CASH_PALETTE = ['#10B981', '#14B8A6', '#22C55E'];

export function mapAccountUi(a, idx, v, monthKey) {
  const isCash = a.type === 'cash';
  const bv = !isCash ? store.billingView() : null;
  const bSum = bv && bv.active ? bv.byAccountName[String(a.name || '').toLowerCase()] : null;
  const credit = isCash || bSum ? null : inst.cardCredit(a, v.months.flatMap((k) => v.by[k].entries), v.plans || [], util.todayStr());
  const color = isCash ? CASH_PALETTE[idx % CASH_PALETTE.length] : CARD_PALETTE[idx % CARD_PALETTE.length];
  const m = v.by[monthKey];
  let balance = 0;
  if (isCash) {
    const left = cashLeft(v, a);
    if (left !== null) balance = left;
    else if (m) {
      for (const e of m.entries) {
        if (e.account === a.name && !e.converted) balance += e.type === 'Income' ? e.amount : -e.amount;
      }
    }
  } else if (m) {
    for (const e of m.entries) {
      if (e.account === a.name && !e.converted) balance += e.type === 'Income' ? e.amount : -e.amount;
    }
  }
  const cardBalance = bSum ? billing.fromPiasters(bSum.totalOwed) : credit ? credit.balance : 0;
  const cardToPay = bSum ? Math.max(0, billing.fromPiasters(bSum.totalOwed)) : credit ? Math.max(0, credit.balance) : 0;
  const cardDue = bSum ? Math.max(0, billing.fromPiasters(bSum.closedUnpaidTotal)) : credit ? credit.due : 0;
  const cardOverdue = bSum ? (bSum.reminders || []).some((r) => r.kind === 'paymentOverdue') : credit ? credit.overdue : false;
  const planHeld = bSum ? billing.fromPiasters(bSum.remainingEppBalance) : credit ? credit.held : 0;
  const creditAvail = bSum
    ? (bSum.availableCredit !== null && bSum.availableCredit !== undefined ? billing.fromPiasters(bSum.availableCredit) : null)
    : credit ? credit.available : null;
  return {
    ...a,
    id: a.name,
    short: a.name,
    color,
    kineticKey: isCash ? 'cash' : 'card',
    balance: Math.round(balance * 100) / 100,
    // installment principal not billed yet: it holds part of the card's limit
    planHeld,
    // credit limit − this statement − unposted EPP (clamped in v2 billingView; null: no credit limit set)
    creditAvail,
    cardBalance,
    cardToPay,
    cardDue,
    cardOverdue,
    billingCardId: bSum?.card?.id || null,
  };
}

export function mapEntryToUi(e, pendingSet, opts = {}) {
  const loc = util.parseLoc(e.location);
  const isInc = e.type === 'Income';
  const title = e.description || (isInc ? 'Income' : e.sub || e.category);
  const accounts = opts && Array.isArray(opts.accounts) ? opts.accounts : null;
  const accObj = accounts ? accounts.find((a) => String(a.name || '').toLowerCase() === String(e.account || '').toLowerCase()) : null;
  const ledgerMeta = (opts && opts.ledgerMeta) || null;
  const inflowKind = isInc ? inst.classifyInflow(e, { accountType: accObj?.type || '', meta: ledgerMeta?.[e.id] || null }) : null;
  return {
    ...e,
    raw: e,
    // converted to an installment plan: still listed with its full amount (origAmount, shown with an "Installments"
    // badge) but `amount` is 0 so it adds nothing to any total; the monthly installment entries count instead
    amount: e.converted ? 0 : e.amount,
    origAmount: e.amount,
    type: isInc ? 'income' : 'expense',
    rawType: e.type,
    inflowKind,
    title,
    subCategory: e.sub,
    note: e.description,
    place: loc?.place || '',
    lat: loc?.lat,
    lon: loc?.lon,
    locationRaw: e.location || '',
    mapHref: util.mapUrl(e.location),
    pending: pendingSet ? pendingSet.has(e.id) : false,
  };
}

export function mapSubToUi(s, v) {
  const st = subStateOf(s);
  // resolved on every render: an explicit stored choice wins, otherwise the name's brand (so new bundled logos apply)
  const look = resolveLogo(s);
  const cyc = cycleOf(s);
  return {
    ...s,
    raw: s,
    daysLeft: st.until,
    nextDate: st.next,
    thisDate: st.thisDate,
    paidThisMonth: st.paid,
    skippedThisMonth: st.skipped,
    overdue: st.overdue,
    ends: st.ends,
    ended: st.ended,
    noMoreRenewals: st.noMore,
    canLog: st.canLog,
    yearly: cyc.yearly,
    renewMonth: cyc.month,
    costs: subCosts(s),
    color: look.color || '#6366F1',
    look,
    logo: look.kind === 'slug' ? look.slug : '',
    storedLogo: s.logo || '',
    rating: toUiRating(s.rating),
    subCategory: s.sub || s.category,
  };
}

// The scripts before v12 have no Ends / Cycle columns; the demo and a never-synced setup are treated as new.
export function subsV12(st = store.getState()) {
  const v = Number(st.scriptVersion);
  return !(v > 0 && v < 12) || Boolean(st.cfg && st.cfg.demo);
}

// Installment plans need script v13 (the Installments tab); the demo and a never-synced setup are treated as new.
export function installmentsOn(st = store.getState(), v = store.view()) {
  const ver = Number(st.scriptVersion);
  return Boolean(v.installmentsSupported) && (!(ver > 0 && ver < 13) || Boolean(st.cfg && st.cfg.demo));
}
export const instThreshold = (settings) => {
  const n = Number(settings && settings.instThreshold);
  return n > 0 ? n : inst.DEFAULT_THRESHOLD;
};
// A plan as the screens show it: maths, where it stands in the card's current cycle, and its original purchase.
export function mapPlanUi(p, v) {
  const acc = (v.accounts || []).find((a) => a.name.toLowerCase() === String(p.account).toLowerCase());
  const cd = acc ? acc.closingDay || 0 : 0;
  const nowKey = inst.cycleKeyOf(util.todayStr(), cd);
  const st = inst.planStatus(p, nowKey);
  let orig = null;
  for (const k of v.months) { orig = v.by[k].entries.find((e) => e.id === p.entryId); if (orig) break; }
  return { ...p, st, nowKey, closingDay: cd, orig };
}

// Runtime bootstrap (call once on app mount)
let runtimeStarted = false;
let storeHydrated = false;
const hydrationSubs = new Set();
// A bank "installment approved" SMS: the matching logged card expense(s) for it (see inst.matchInstallmentEntries).
export function installmentCandidates(info, smsDate = util.todayStr()) {
  const v = store.view();
  const entries = v.months.flatMap((k) => v.by[k].entries);
  return inst.matchInstallmentEntries(info, entries, v.accounts, v.plans, smsDate);
}
// Converts `entry` into the plan the SMS describes. Returns the plan id (undo: store.deleteInstallment(id)).
export function convertFromInstallmentSms(info, entry) {
  const v = store.view();
  const acc = v.accounts.find((a) => a.name.toLowerCase() === String(entry.account || '').toLowerCase());
  return store.saveInstallment(inst.planFromInstallmentSms(info, entry, acc ? acc.closingDay || 0 : 0));
}

export function initAppRuntime({ onSmsReview, onToast, onOpenUrlConnect, onInstallmentConverted } = {}) {
  if (runtimeStarted) return () => {};
  runtimeStarted = true;

  fitApp();
  const setVvh = () => {
    const vv = window.visualViewport;
    const h = vv ? Math.round(vv.height) : window.innerHeight;
    const top = vv ? Math.round(vv.offsetTop) : 0;
    document.documentElement.style.setProperty('--vvh', `${h}px`);
    document.documentElement.style.setProperty('--vv-top', `${top}px`);
  };
  setVvh();
  const onResize = () => { fitApp(); setVvh(); };
  const onOrient = () => setTimeout(() => { fitApp(); setVvh(); }, 250);
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onOrient);
  window.visualViewport?.addEventListener('resize', setVvh);
  window.visualViewport?.addEventListener('scroll', setVvh);

  let rescueTimer = setTimeout(() => bootRescue(false), 9000);

  const AUTO_PULL_MS = 30 * 60 * 1000;
  const needsSync = () => {
    const st = store.getState();
    return !!(st.queue.length || Date.now() - (st.lastSync || 0) > AUTO_PULL_MS);
  };
  const autoSync = () => {
    const st = store.getState();
    if (st.queue.length || Date.now() - (st.lastSync || 0) > AUTO_PULL_MS) store.sync();
  };

  // SMS inbox check
  let smsBusy = false;
  let smsLast = 0;
  let smsWaitUnlock = false;

  const checkSmsInbox = async (force = false) => {
    const st = store.getState();
    if (!st.cfg || st.cfg.demo || store.isReadOnly() || smsBusy || document.hidden || !(st.scriptVersion >= 7)) return;
    if (lk.isLocked()) {
      smsWaitUnlock = true; // not now, and the throttle stays unused: re-run right after unlock
      return;
    }
    if (!force && Date.now() - smsLast < 20000) return;
    smsBusy = true;
    smsLast = Date.now();
    try {
      const seen = smsSeen();
      const list = (await store.smsList()).filter((m) => !seen.has(m.id));
      if (!list.length) return;
      const v = store.view();
      const ctx = {
        today: util.cairoTodayStr(),
        categories: v.categories,
        accounts: v.accounts,
        history: v.months.flatMap((k) => v.by[k].entries),
        fuelCutoff: st.settings.fuelCutoff,
        fuelVehicles: store.fuelVehicles(),
      };
      const done = [];
      const logged = [];
      const review = [];
      const defAcc = (v.accounts[0] || {}).name || '';
      const toData = (r) => ({
        date: r.date,
        description: r.description || r.seller || '',
        seller: r.seller || '',
        amount: r.amount,
        type: r.type,
        category: r.type === 'Income' ? 'Income' : r.category,
        sub: r.type === 'Income' ? 'Income' : r.sub,
        account: r.account || defAcc,
        location: (r.source === 'sms' || util.isNonPhysicalOrOnlineEntry(r)) ? '' : (r.location || ''),
      });
      const instMsgs = [];
      for (const m of list) {
        const msgToday = util.cairoTodayStr(m.received);
        const msgCtx = { ...ctx, today: msgToday };
        const info = parseInstallmentSms(m.text, msgToday);
        if (info) { instMsgs.push({ m, info, msgToday }); continue; }   // converts a logged entry; handled after this batch is logged
        const rows = parseMessages(m.text, msgCtx).filter((r) => r.source === 'sms');
        if (shouldRouteSmsToReview(rows)) {
          review.push(m);
          continue;
        }
        const fresh = rows.filter((r) => !r.dup);
        if (fresh.length) {
          logged.push(...fresh);
          ctx.history = ctx.history.concat(fresh.map((r) => toData(r)));
        }
        done.push(m.id);
      }
      if (!lk.isLocked()) {
        if (logged.length) {
          store.addMany(logged.map((r) => toData(r)));
          util.haptic(14);
          onToast?.(
            logged.length === 1
              ? `Logged ${logged[0].currency} ${Number(logged[0].amount).toFixed(2)} · ${logged[0].description}`
              : `${logged.length} bank SMS logged`,
            'success'
          );
        }
        // installment approvals: exactly one matching card expense converts at once (toast with Undo); several go to
        // the quick-add sheet to pick from; none stays in the inbox for 3 days (the purchase SMS may still be on its
        // way), then goes to the sheet too, where it can be logged and converted in one go
        for (const { m, info, msgToday } of instMsgs) {
          const smsDate = msgToday || ctx.today;
          const cands = installmentCandidates(info, smsDate);
          if (cands.length === 1) {
            try {
              const id = convertFromInstallmentSms(info, cands[0]);
              done.push(m.id);
              util.haptic(14);
              if (onInstallmentConverted) onInstallmentConverted({ id, info, entry: cands[0] });
              else onToast?.(`Converted ${info.merchant} to ${info.months} installments`, 'success');
            } catch { review.push(m); done.push(m.id); }
          } else if (cands.length > 1 || (Date.now() - Date.parse(m.received || 0) > 3 * 86400000)) {
            review.push(m); done.push(m.id);
          }
        }
        smsRemember(done);
        store.smsDone(done).catch(() => {});
        if (review.length) {
          onSmsReview?.(review);
        }
      }
    } catch { /* ignore */ } finally {
      smsBusy = false;
    }
  };

  // A change the sheet refused is dropped from the queue and the next snapshot puts the old value back (e.g. an edited
  // installment plan snapping back to its old start month): say so instead of failing silently, like js/app.js does.
  const offRejected = store.onChange(() => {
    const st = store.getState();
    if (!st.rejected || !st.rejected.length) return;
    const rej = store.takeRejected();
    const what = rej.length > 1 ? `${rej.length} changes were rejected by the sheet` : 'A change was rejected by the sheet';
    onToast?.(`${what}: ${rej[0].error || 'unknown error'}`, 'error');
  });

  smsCheckRef = checkSmsInbox;
  window.addEventListener('online', autoSync);
  const onVis = () => {
    lk.onVisibility();
    if (document.hidden) releaseMic();
    if (document.visibilityState === 'visible') {
      setTimeout(() => checkSmsInbox(true), 1500);
      const dropped = store.unstick();
      if (dropped || needsSync()) store.markChecking(); // show "Syncing…" now, not a stale "Synced"
      setTimeout(() => { (dropped ? () => store.sync() : autoSync)(); store.endChecking(); }, 700);
    }
  };
  document.addEventListener('visibilitychange', onVis);
  const iv = setInterval(() => {
    if (document.visibilityState === 'visible') autoSync();
  }, 60000);

  (async function boot() {
    try {
      let vaultOpened = false;
      let keyLost = false;
      if (vault.isEnabled() && vault.mode() === 'device') {
        try {
          await vault.openDevice();
        } catch (e) {
          if (e && e.message === 'STORAGE_TIMEOUT') throw e;
          keyLost = true;
          await store.disconnect();
        }
      } else if (vault.isEnabled()) {
        vaultOpened = await vault.takeStash();
        if (!vaultOpened) {
          booted = true;
          clearTimeout(rescueTimer);
          await promptUnlock({
            onForgot: async () => {
              try { localStorage.removeItem('el_lock'); } catch { /* ignore */ }
              await store.disconnect();
              location.reload();
            },
          });
          vaultOpened = true;
          booted = false;
          rescueTimer = setTimeout(() => bootRescue(false), 9000);
        }
      }

      await store.init();
      booted = true;
      clearTimeout(rescueTimer);

      const st = store.getState();
      // First-run defaults (Dark Obsidian)
      const patch = {};
      if (!st.settings.style) patch.style = 'obsidian';
      if (!localStorage.getItem('el_theme_set') && (!st.settings.theme || st.settings.theme === 'system')) {
        patch.theme = 'dark';
        try { localStorage.setItem('el_theme_set', '1'); } catch { /* ignore */ }
      }
      if (Object.keys(patch).length) {
        await store.saveSettings(patch);
      }
      storeHydrated = true;
      hydrationSubs.forEach((fn) => fn());

      if (keyLost) {
        setTimeout(() => onToast?.('Encrypted copy could not be opened, so it was cleared. Reconnect to reload from your sheet.', 'error'), 800);
      }

      const lockCfg = () => store.getState().settings.lock || { method: 'off', delay: 60 };
      lk.initLock({
        skipInitial: vaultOpened,
        vaultOn: () => vault.isEnabled() && vault.mode() === 'passphrase',
        relock: () => location.reload(),
        getLock: lockCfg,
        setLock: (p) => store.saveSettings({ lock: { ...lockCfg(), ...p } }),
        haptic: util.haptic,
        onUnlock: () => {
          if (smsWaitUnlock) {
            smsWaitUnlock = false;
            checkSmsInbox(true);
          }
        },
        onReset: async () => {
          try { localStorage.removeItem('el_lock'); } catch { /* ignore */ }
          await store.disconnect();
          location.reload();
        },
      });

      // check the inbox after every successful sync (boot's first sync, manual Sync, autoSync), like the classic UI
      store.onChange(() => {
        if (store.getState().status === 'synced') setTimeout(() => checkSmsInbox(), 0);
      });
      if (store.getState().status === 'synced') setTimeout(() => checkSmsInbox(), 0);

      if (/[?&]r=\d+/.test(location.search)) {
        history.replaceState(null, '', location.pathname + location.hash);
      }

      if (location.hash.length > 1) {
        const p = new URLSearchParams(location.hash.slice(1));
        const url = p.get('u');
        const key = p.get('k');
        const vUrl = p.get('v');
        const tok = p.get('t');
        history.replaceState(null, '', location.pathname + location.search);

        const cur = store.getState().cfg;
        if (
          vUrl &&
          tok &&
          !(cur && cur.viewer && cur.token === tok) &&
          (!cur || cur.viewer || confirm('Open this view-only link?\n\nYour own sheet stays saved (nothing uploads while viewing) and comes back when you leave view-only mode in Settings.'))
        ) {
          if (store.isPreviewIsolatedEnv() && vUrl !== 'demo') {
            onToast?.('Preview mode — Demo / Isolated data only', 'error');
          } else {
            try {
              const vc = vUrl === 'demo' ? { demo: true, token: tok } : { url: vUrl, token: tok };
              await store.connectViewer(vc);
              try { localStorage.setItem(VLINK_KEY, viewLinkUrl(vc, tok)); } catch { /* ignore */ }
              onToast?.('Opened view-only', 'success');
            } catch (e) {
              onToast?.(e.message || 'Could not open the link', 'error');
            }
          }
        }
        if (url && key && !store.getState().cfg) {
          if (store.isPreviewIsolatedEnv()) {
            onToast?.('Preview mode — Demo / Isolated data only. Live Sheet links are blocked.', 'error');
          } else {
            onOpenUrlConnect?.({ url, key });
            try {
              await store.connect({ url, key });
              onToast?.('Connected to Google Sheet', 'success');
            } catch (e) {
              onToast?.(e.message || 'Could not connect', 'error');
            }
          }
        }
      }

      if (!store.getState().cfg) {
        let kept = '';
        try { kept = localStorage.getItem(VLINK_KEY) || ''; } catch { /* ignore */ }
        if (kept && parseViewLink(kept)) {
          const cfg = parseViewLink(kept);
          if (!store.isPreviewIsolatedEnv() || cfg.demo) {
            try {
              await store.connectViewer(cfg);
              onToast?.('Opened view-only', 'success');
            } catch { /* user can reconnect manually */ }
          }
        }
      }

      store.sync();
      const isLocalPreview =
        location.hostname === '127.0.0.1' || location.hostname === 'localhost' || store.isPreviewIsolatedEnv();
      if ('serviceWorker' in navigator) {
        if (isLocalPreview) {
          navigator.serviceWorker
            .getRegistrations()
            .then((rs) => Promise.all(rs.map((r) => r.unregister())))
            .catch(() => {});
          if (typeof caches !== 'undefined') {
            caches
              .keys()
              .then((keys) =>
                Promise.all(
                  keys.filter((k) => k.startsWith('expense-log')).map((k) => caches.delete(k))
                )
              )
              .catch(() => {});
          }
        } else {
          const had = !!navigator.serviceWorker.controller;
          let reloaded = false;
          navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (had && !reloaded) {
              reloaded = true;
              vault.stashForReload();
              location.reload();
            }
          });
          navigator.serviceWorker.register('sw.js').catch(() => {});
        }
      }
    } catch (e) {
      console.error(e);
      bootRescue(true);
    }
  })();

  return () => {
    clearTimeout(rescueTimer);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('orientationchange', onOrient);
    window.visualViewport?.removeEventListener('resize', setVvh);
    window.visualViewport?.removeEventListener('scroll', setVvh);
    window.removeEventListener('online', autoSync);
    document.removeEventListener('visibilitychange', onVis);
    clearInterval(iv);
    offRejected();
  };
}

export function useExpenseStore() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    const unsub = store.onChange(bump);
    hydrationSubs.add(bump);
    return () => {
      unsub();
      hydrationSubs.delete(bump);
    };
  }, []);

  return useMemo(() => {
    const st = store.getState();
    const v = store.view();
    return {
      tick,
      state: st,
      view: v,
      settings: st.settings || {},
      isConnected: Boolean(st.cfg),
      isDemo: Boolean(st.cfg && st.cfg.demo),
      isViewer: store.isViewer(),
      isReadOnly: store.isReadOnly(),
      isHydrated: storeHydrated,
      currency: (st.settings && st.settings.currency) || 'EGP',
    };
  }, [tick]);
}
