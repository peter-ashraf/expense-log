import * as db from './db.js';
import { makeTransport } from './api.js';
import * as vault from './vault.js';
import { uid, monthKeyOf, round2, todayStr } from './util.js';
import * as inst from './installments.js';
import { cleanVehicles, resolveVehicles } from './quick.js';

// ---- state -----------------------------------------------------------------
// snap  : last known server state (authoritative once synced)
// queue : local changes not yet confirmed by the server (add / update / delete)
// view(): snap + queue applied on top, so the UI is always instant and offline-capable.
// Viewer mode (a view-only link): cfg = { viewer: true, url, token }, kept under its own keys ('viewer', 'vsnap',
// 'vlastSync') so the owner's setup on the same phone is left as it is. It only ever reads ('view'); nothing is queued.
const S = {
  cfg: null,
  snap: { categories: { order: [], map: {} }, accounts: [], firstStart: 0, months: [], entries: [] },
  queue: [],
  settings: { currency: '', theme: 'system', glass: true, lock: { method: 'off', delay: 60 } },
  status: 'idle', // idle | syncing | synced | offline | error
  error: '',
  lastSync: 0,
  rejected: [],
  trash: [], // recently deleted entries, kept on this device so they can be restored
};
const subs = new Set();
let transport = null;
let cache = null;
let syncing = false;
let syncStarted = 0;
let inflight = null;   // AbortController of the request sync() is waiting on
let timer = null;
let retries = 0;

export const getState = () => S;
export const onChange = (fn) => { subs.add(fn); return () => subs.delete(fn); };
function emit() { cache = null; subs.forEach((f) => f()); }

export const isViewer = () => !!(S.cfg && S.cfg.viewer);
const k = (name) => (isViewer() ? 'v' + name : name);   // where this mode keeps its copy
// Backstop for viewer mode: every change to the data stops here, whatever the screen shows.
function guard() { if (isViewer()) throw new Error('View only'); }

async function persist() {
  if (isViewer()) { try { await db.set('vsnap', S.snap); return true; } catch (e) { return false; } }
  try { await Promise.all([db.set('snap', S.snap), db.set('queue', S.queue)]); return true; } catch (e) { return false; }   // stuck storage: memory still has it, the next save retries
}

const EMPTY = () => ({ categories: { order: [], map: {} }, accounts: [], firstStart: 0, months: [], entries: [] });

export async function init() {
  S.ownerCfg = (await db.get('cfg')) || null;
  const vcfg = (await db.get('viewer')) || null;
  S.cfg = vcfg || S.ownerCfg;
  S.snap = (await db.get(k('snap'))) || EMPTY();
  S.queue = vcfg ? [] : (await db.get('queue')) || [];
  S.status = 'idle';
  S.error = '';
  S.settings = Object.assign(S.settings, (await db.get('settings')) || {});
  S.lastSync = (await db.get(k('lastSync'))) || 0;
  const cutoff = Date.now() - 60 * 86400000;
  S.trash = ((await db.get('trash')) || []).filter((t) => t.deletedAt > cutoff);
  transport = S.cfg ? makeTransport(S.cfg) : null;
  emit();
}

// Opens a view-only link. The owner's setup (if any) stays saved and comes back with leaveViewer().
export async function connectViewer(cfg) {
  S.cfg = { viewer: true, ...cfg };
  S.snap = EMPTY();
  S.queue = [];
  S.rejected = [];
  S.lastSync = 0;
  await db.set('viewer', S.cfg);
  await persist();
  transport = makeTransport(S.cfg);
  emit();
  await sync();
  if (S.status === 'error') {
    const msg = S.error;
    await leaveViewer();
    throw new Error(msg);
  }
}

// Forgets the view-only link and its copy; back to the owner's setup, or to the start screen.
export async function leaveViewer() {
  clearTimeout(timer);
  await Promise.all([db.set('viewer', null), db.set('vsnap', null), db.set('vlastSync', 0)]);
  await init();
}

export async function connect(cfg) {
  S.cfg = cfg;
  S.snap = { categories: { order: [], map: {} }, accounts: [], firstStart: 0, months: [], entries: [] };
  S.queue = [];
  S.rejected = [];
  await db.set('cfg', cfg);
  await persist();
  transport = makeTransport(cfg);
  emit();
  await sync();
  if (S.status === 'error') {
    const msg = S.error;
    await disconnect();
    throw new Error(msg);
  }
}

// Rewrites everything saved on this phone from memory (used when encryption is switched on or off).
export async function persistEverything() {
  await Promise.all([db.set(isViewer() ? 'viewer' : 'cfg', S.cfg), persist(), db.set('settings', S.settings), db.set(k('lastSync'), S.lastSync), db.set('trash', S.trash)]);
}

export async function disconnect() {
  await db.clearAll();
  vault.forget();
  S.cfg = null;
  S.ownerCfg = null;
  S.snap = { categories: { order: [], map: {} }, accounts: [], firstStart: 0, months: [], entries: [] };
  S.queue = [];
  S.status = 'idle';
  S.error = '';
  S.lastSync = 0;
  transport = null;
  emit();
}

export async function saveSettings(patch) {
  Object.assign(S.settings, patch);
  await db.set('settings', S.settings);
  emit();
}

// ---- mutations --------------------------------------------------------------
export function addEntry(data) {
  guard();
  const id = uid();
  enqueue({ type: 'add', id, data: clean(data) });
  return id;
}
export function updateEntry(id, data) {
  guard();
  const cleaned = clean(data);
  enqueue({ type: 'update', id, data: cleaned });
  // Keep any linked installment plan's principal & account in sync with the edited original purchase.
  const plan = view().plans.find((p) => p.entryId === id);
  if (plan && cleaned.type === 'Expense' && cleaned.amount > 0) {
    const newPrincipal = round2(cleaned.amount);
    const amountChanged = newPrincipal !== round2(plan.principal);
    const nextAcc = cleaned.account || plan.account;
    const accountChanged = String(nextAcc).toLowerCase() !== String(plan.account).toLowerCase();
    if (amountChanged || accountChanged) {
      saveInstallment({
        ...plan,
        principal: newPrincipal,
        account: nextAcc,
        monthly: amountChanged ? 0 : plan.monthly,
      });
    }
  }
}
export function deleteEntry(id) {
  guard();
  const v = view();
  let e = null;
  for (const k of v.months) {
    const f = v.by[k].entries.find((x) => x.id === id);
    if (f) { e = f; break; }
  }
  let trashId = null;
  if (e) {
    trashId = uid();
    S.trash.unshift({ trashId, deletedAt: Date.now(), data: { date: e.date, description: e.description, amount: e.amount, type: e.type, category: e.category, sub: e.sub, account: e.account, seller: e.seller, location: e.location } });
    S.trash = S.trash.slice(0, 100);
    db.set('trash', S.trash);
  }
  enqueue({ type: 'delete', id });
  return trashId;
}

// Put a deleted entry back (as a fresh entry with the same details).
export function restoreTrash(trashId) {
  guard();
  const i = S.trash.findIndex((t) => t.trashId === trashId);
  if (i < 0) return null;
  const [t] = S.trash.splice(i, 1);
  db.set('trash', S.trash);
  return addEntry(t.data);
}

export function clearTrash() {
  guard();
  S.trash = [];
  db.set('trash', S.trash);
  emit();
}

// Many adds at once (used by Excel import): one save, one redraw, one sync.
export function addMany(list) {
  guard();
  for (const d of list) S.queue.push({ type: 'add', id: uid(), opId: uid(), ts: Date.now(), data: clean(d) });
  persist();
  emit();
  scheduleSync();
  return list.length;
}

const clean = (d) => ({
  date: d.date,
  description: (d.description || '').trim(),
  amount: round2(d.amount),
  type: d.type,
  category: d.category,
  sub: d.sub,
  ...(d.account ? { account: d.account } : {}),
  ...(d.seller ? { seller: String(d.seller).trim() } : {}),
  ...(d.location ? { location: String(d.location).trim() } : {}),
});

function enqueue(op) {
  guard();
  op.opId = uid();
  op.ts = Date.now();
  if (op.type === 'setPref') {   // only the latest value per key matters
    S.queue = S.queue.filter((o) => !(o.type === 'setPref' && o.key === op.key));
    S.queue.push(op);
    persist(); emit(); scheduleSync();
    return;
  }
  if (op.type === 'saveInstallment' || op.type === 'deleteInstallment') {
    // like subscriptions: only the latest pending change per plan matters
    const known = (S.snap.installments || []).some((x) => x.id === op.id);
    S.queue = S.queue.filter((o) => !((o.type === 'saveInstallment' || o.type === 'deleteInstallment') && o.id === op.id));
    if (op.type === 'saveInstallment' || known) S.queue.push(op);
    persist(); emit(); scheduleSync();
    return;
  }
  if (op.type === 'saveSubscription' || op.type === 'deleteSubscription') {
    // only the latest pending change per subscription matters; a never-uploaded one that is deleted just disappears
    const known = (S.snap.subscriptions || []).some((x) => x.id === op.id);
    S.queue = S.queue.filter((o) => !((o.type === 'saveSubscription' || o.type === 'deleteSubscription') && o.id === op.id));
    if (op.type === 'saveSubscription' || known) S.queue.push(op);
    persist(); emit(); scheduleSync();
    return;
  }
  const i = S.queue.findIndex((o) => o.id === op.id && o.type !== 'delete');
  if (op.type === 'update') {
    if (i >= 0) S.queue[i].data = op.data; // fold into pending add/update
    else S.queue.push(op);
  } else if (op.type === 'delete') {
    if (i >= 0) {
      const wasAdd = S.queue[i].type === 'add';
      S.queue = S.queue.filter((o) => o.id !== op.id);
      if (!wasAdd) S.queue.push(op);
    } else if (!S.queue.some((o) => o.id === op.id && o.type === 'delete')) {
      S.queue.push(op);
    }
  } else {
    S.queue.push(op);
  }
  persist();
  emit();
  scheduleSync();
}

// ---- categories ----------------------------------------------------------------
// Server list + categories / sub-categories added on this device that have not synced yet.
function mergedCategories() {
  const order = S.snap.categories.order.slice();
  const map = {};
  for (const k of Object.keys(S.snap.categories.map)) map[k] = S.snap.categories.map[k].slice();
  const has = (list, n) => list.some((x) => x.toLowerCase() === n.toLowerCase());
  for (const o of S.queue) {
    if (o.type === 'addCategory' && !has(order, o.name)) { order.push(o.name); map[o.name] = []; }
    else if (o.type === 'addSub' && map[o.category] && !has(map[o.category], o.name)) map[o.category].push(o.name);
  }
  return { order, map };
}

// Returns an error message, or '' when the name is fine.
export function nameError(name, existing, reserved = []) {
  const n = String(name || '').replace(/\s+/g, ' ').trim();
  if (!n) return 'Type a name first.';
  if (n.length > 30) return 'Keep it under 30 characters.';
  if (reserved.some((r) => r.toLowerCase() === n.toLowerCase())) return `"${n}" is reserved.`;
  if (existing.some((x) => x.toLowerCase() === n.toLowerCase())) return `"${n}" already exists.`;
  return '';
}

export function addCategory(name) {
  guard();
  const n = String(name).replace(/\s+/g, ' ').trim();
  enqueue({ type: 'addCategory', id: uid(), name: n });
  return n;
}

export function addSub(category, name) {
  guard();
  const n = String(name).replace(/\s+/g, ' ').trim();
  enqueue({ type: 'addSub', id: uid(), category, name: n });
  return n;
}

// ---- accounts ------------------------------------------------------------------
// Server list (the first one is the default) + accounts added or changed on this device that have not synced yet.
// An older server that knows nothing about accounts just gives us the single default one.
const DEFAULT_ACCOUNT = { name: 'Credit Card', type: 'card', limit: 0, archived: false, closingDay: 0, creditLimit: 0, dueDays: 0, balanceAnchor: null, balanceAnchorDate: '' };

function mergedAccounts() {
  const list = (S.snap.accounts && S.snap.accounts.length ? S.snap.accounts : [DEFAULT_ACCOUNT]).map((a) => ({ ...a, closingDay: cleanDay(a.closingDay), creditLimit: Number(a.creditLimit) > 0 ? Number(a.creditLimit) : 0, dueDays: cleanDue(a.dueDays), last4: clean4(a.last4), ...cleanAnchor(a.balanceAnchor, a.balanceAnchorDate) }));
  for (const o of S.queue) {
    if (o.type === 'addAccount') {
      if (!list.some((a) => a.name.toLowerCase() === o.name.toLowerCase())) list.push({ name: o.name, type: o.accType === 'cash' ? 'cash' : 'card', limit: Number(o.limit) > 0 ? Number(o.limit) : 0, archived: false, closingDay: 0, creditLimit: 0, dueDays: 0, last4: '', balanceAnchor: null, balanceAnchorDate: '' });
    } else if (o.type === 'updateAccount') {
      const a = list.find((x) => x.name.toLowerCase() === o.name.toLowerCase());
      if (!a) continue;
      if (o.limit !== undefined) a.limit = Number(o.limit) > 0 ? Number(o.limit) : 0;
      if (o.archived !== undefined) a.archived = !!o.archived;
      if (o.accType !== undefined) a.type = o.accType === 'cash' ? 'cash' : 'card';
      if (o.closingDay !== undefined) a.closingDay = cleanDay(o.closingDay);
      if (o.creditLimit !== undefined) a.creditLimit = Number(o.creditLimit) > 0 ? round2(o.creditLimit) : 0;
      if (o.last4 !== undefined) a.last4 = clean4(o.last4);
      if (o.dueDays !== undefined) a.dueDays = cleanDue(o.dueDays);
      if (o.balanceAnchor !== undefined || o.balanceAnchorDate !== undefined) Object.assign(a, cleanAnchor(o.balanceAnchor, o.balanceAnchorDate));
    } else if (o.type === 'deleteAccount') {
      const i = list.findIndex((x) => x.name.toLowerCase() === o.name.toLowerCase());
      if (i > 0) list.splice(i, 1);
    }
  }
  return list;
}

const clean4 = (v) => { const t = String(v == null ? '' : v).replace(/\D/g, ''); return t.length === 4 ? t : ''; };
// The bank's outstanding amount as of a date (negative = in credit); both or neither.
const cleanAnchor = (v, d) => {
  const ok = v !== '' && v !== null && v !== undefined && isFinite(Number(v)) && /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  return ok ? { balanceAnchor: round2(Number(v)), balanceAnchorDate: String(d) } : { balanceAnchor: null, balanceAnchorDate: '' };
};
const cleanDue = (d) => { const n = Math.round(Number(d)); return n >= 1 && n <= 60 ? n : 0; };   // 0 = the default (25 days)
const cleanDay = (d) => { const n = Math.round(Number(d)); return n >= 1 && n <= 31 ? n : 0; };

function resolveAccountName(list, name) {
  if (!name) return '';
  const a = list.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
  return a ? a.name : '';
}

export function addAccount(name, accType = 'card', limit = 0) {
  guard();
  const n = String(name).replace(/\s+/g, ' ').trim();
  enqueue({ type: 'addAccount', id: uid(), name: n, accType, limit: Number(limit) > 0 ? round2(limit) : 0 });
  return n;
}

export function updateAccount(name, patch) {
  guard();
  enqueue({ type: 'updateAccount', id: uid(), name, ...patch });
}

// Remove an account for good: entries in `dropIds` are deleted, the rest (and its subscriptions) move to `moveTo` first (in queue order, so the server
// sees them moved before the account goes). Returns how many entries were moved.
export function deleteAccount(name, moveTo, dropIds = new Set()) {
  guard();
  const v = view();
  const key = name.toLowerCase();
  let moved = 0;
  const own = [];
  for (const k of v.months) for (const e of v.by[k].entries) if (String(e.account).toLowerCase() === key) own.push(e);
  for (const e of own) {
    if (dropIds.has(e.id)) { deleteEntry(e.id); continue; }    // goes to Recently deleted, can be restored
    enqueue({ type: 'update', id: e.id, data: clean({ date: e.date, description: e.description, amount: e.amount, type: e.type, category: e.category, sub: e.sub, account: moveTo, seller: e.seller, location: e.location }) });
    moved++;
  }
  for (const x of v.subs) if (String(x.account).toLowerCase() === key) saveSubscription({ ...x, account: moveTo });
  for (const x of v.plans) if (String(x.account).toLowerCase() === key) saveInstallment({ ...x, account: moveTo }, { generate: false });
  enqueue({ type: 'deleteAccount', id: uid(), name });
  return moved;
}

// ---- subscriptions -----------------------------------------------------------
// Server list + changes made on this device that have not synced yet. An older server script sends no list at all.
function mergedSubs() {
  const list = (S.snap.subscriptions || []).map((x) => ({ ...x }));
  for (const o of S.queue) {
    if (o.type === 'saveSubscription') {
      const i = list.findIndex((x) => x.id === o.id);
      const v = { id: o.id, ...o.data, amount: Number(o.data.amount), day: Number(o.data.day) };
      if (i >= 0) list[i] = v; else list.push(v);
    } else if (o.type === 'deleteSubscription') {
      const i = list.findIndex((x) => x.id === o.id);
      if (i >= 0) list.splice(i, 1);
    }
  }
  return list;
}

export function saveSubscription(sub) {
  guard();
  const id = sub.id || uid();
  const data = {
    name: String(sub.name || '').replace(/\s+/g, ' ').trim(), amount: round2(sub.amount), day: Math.round(Number(sub.day)),
    category: sub.category || '', sub: sub.sub || '', account: sub.account || '', logo: sub.logo || '', color: sub.color || '',
    rating: sub.rating || '', paused: !!sub.paused, skipped: sub.skipped || '',
    // script v12+: "Ends" (YYYY-MM-DD, cancelled at the end of the period) and "Cycle" ('' monthly, 'yearly-MM'). An older
    // script just ignores them, so they then live only until the next sync.
    ends: /^\d{4}-\d{2}-\d{2}$/.test(String(sub.ends || '')) ? sub.ends : '',
    cycle: /^yearly-(0[1-9]|1[0-2])$/.test(String(sub.cycle || '')) ? sub.cycle : '',
  };
  enqueue({ type: 'saveSubscription', id, data });
  return id;
}

// ---- synced preferences (script v12 "Prefs" tab) ------------------------------
// Once the server has sent a prefs object (script v12+, and the demo) they sync; an older script has no Prefs tab, so they stay on this device.
export const prefsSynced = () => !!(S.snap && S.snap.prefs && typeof S.snap.prefs === 'object');
export function getPref(key) {
  for (let i = S.queue.length - 1; i >= 0; i--) if (S.queue[i].type === 'setPref' && S.queue[i].key === key) return S.queue[i].value;
  const p = S.snap && S.snap.prefs;
  return p && p[key] !== undefined ? p[key] : undefined;
}
export function ignoredSuggestions() {
  const local = (S.settings && S.settings.ignoredSuggestions) || [];
  if (!prefsSynced()) return local;
  const synced = getPref('ignoredSuggestions');
  return [...new Set([...(Array.isArray(synced) ? synced : []), ...local])];
}
export function setIgnoredSuggestions(list) {
  const v = [...new Set(list.map(String))].slice(-200);
  if (!prefsSynced() || isViewer()) return saveSettings({ ignoredSuggestions: v });
  guard();
  enqueue({ type: 'setPref', id: 'pref-ignoredSuggestions', key: 'ignoredSuggestions', value: v });
  if (S.settings.ignoredSuggestions && S.settings.ignoredSuggestions.length) saveSettings({ ignoredSuggestions: [] });
}
// Vehicles for the fuel cutoff (script v15 pref "fuelVehicles"; an older script keeps them on this device only).
// Nothing saved yet: whoever had the old Haval / Verna setup (a cutoff, or notes like "Fuel - Haval") keeps it, everyone else has none.
const VEHICLES_SYNC_V = 15;
const canSyncVehicles = () => prefsSynced() && !isViewer() && Number(S.scriptVersion) >= VEHICLES_SYNC_V;
export function fuelVehicles() {
  const synced = prefsSynced() ? getPref('fuelVehicles') : undefined;
  const stored = Array.isArray(synced) ? synced : S.settings && S.settings.fuelVehicles;
  if (Array.isArray(stored)) return cleanVehicles(stored);
  const v = view();
  return resolveVehicles(undefined, S.settings && S.settings.fuelCutoff, v.months.flatMap((k) => v.by[k].entries));
}
export function setFuelVehicles(list) {
  const v = cleanVehicles(list);
  if (canSyncVehicles()) { guard(); enqueue({ type: 'setPref', id: 'pref-fuelVehicles', key: 'fuelVehicles', value: v }); }
  return saveSettings({ fuelVehicles: v });
}
// keys hidden on this device before the sheet could hold them: union them up once the script supports it
function migrateLocalPrefs() {
  const local = (S.settings && S.settings.ignoredSuggestions) || [];
  if (!local.length || isViewer() || !(S.snap && S.snap.prefs)) return;
  setIgnoredSuggestions(ignoredSuggestions());
}

export function deleteSubscription(id) {
  guard();
  enqueue({ type: 'deleteSubscription', id });
}

// ---- installment plans (script v13 "Installments" tab; see js/installments.js) -------------
// Server list + changes made on this device that have not synced yet. An older script sends no list: the feature hides.
function mergedPlans() {
  const list = (S.snap.installments || []).map((x) => ({ ...x }));
  for (const o of S.queue) {
    if (o.type === 'saveInstallment') {
      const i = list.findIndex((x) => x.id === o.id);
      const v = { id: o.id, ...o.data };
      if (i >= 0) list[i] = v; else list.push(v);
    } else if (o.type === 'deleteInstallment') {
      const i = list.findIndex((x) => x.id === o.id);
      if (i >= 0) list.splice(i, 1);
    }
  }
  return list;
}

const findEntry = (v, id) => { for (const k of v.months) { const e = v.by[k].entries.find((x) => x.id === id); if (e) return e; } return null; };
const cardClosing = (v, name) => { const a = v.accounts.find((x) => x.name.toLowerCase() === String(name || '').toLowerCase()); return a ? a.closingDay || 0 : 0; };
export const planNowKey = (plan, v = view()) => inst.cycleKeyOf(todayStr(), cardClosing(v, plan.account));

// Saves (adds or edits) a plan and makes the entries it owes. Returns the plan id.
export function saveInstallment(plan, { generate = true } = {}) {
  guard();
  const id = plan.id || uid();
  const data = {
    entryId: String(plan.entryId || ''), label: String(plan.label || '').replace(/\s+/g, ' ').trim().slice(0, 60),
    account: plan.account || '', principal: round2(plan.principal), months: Math.round(Number(plan.months)),
    rateType: plan.rateType === 'flat' || plan.rateType === 'annual' ? plan.rateType : '', rate: Math.max(0, Number(plan.rate) || 0),
    feeType: plan.feeType === 'pct' ? 'pct' : '', fee: Math.max(0, Number(plan.fee) || 0),
    start: /^\d{4}-\d{2}$/.test(String(plan.start || '')) ? plan.start : monthKeyOf(todayStr()),
    monthly: round2(plan.monthly) > 0 ? round2(plan.monthly) : 0,
    closed: /^\d{4}-\d{2}-\d{2}$/.test(String(plan.closed || '')) ? plan.closed : '', paidOff: Math.max(0, Math.round(Number(plan.paidOff) || 0)),
    settleFee: inst.settleFeePct(plan),
    payDay: Math.round(Number(plan.payDay)) >= 1 && Math.round(Number(plan.payDay)) <= 31 ? Math.round(Number(plan.payDay)) : 0,   // 0 = the card's closing day / the 1st
  };
  const m = inst.planMath(data);
  if (!m.ok) throw new Error(m.error);
  // the generated entries need the Installments category on the sheet; queue it first (same push, applied in order)
  const cats = mergedCategories();
  if (!cats.map[inst.INST_CATEGORY]) addCategory(inst.INST_CATEGORY);
  const subsNow = mergedCategories().map[inst.INST_CATEGORY] || [];
  for (const sname of [inst.INST_SUB, inst.FEE_SUB]) if (!subsNow.some((x) => x.toLowerCase() === sname.toLowerCase())) addSub(inst.INST_CATEGORY, sname);
  enqueue({ type: 'saveInstallment', id, data });
  if (generate) generateInstallmentEntries();
  return id;
}

// Delete a plan: the original purchase counts again and the entries the plan made are removed.
export function deleteInstallment(id) {
  guard();
  const v = view();
  const own = [];
  for (const k of v.months) for (const e of v.by[k].entries) if (e.instPlan === id) own.push(e.id);
  for (const eid of own) enqueue({ type: 'delete', id: eid });
  enqueue({ type: 'deleteInstallment', id });
}

// Early payoff: one final entry for the principal still owed (dated today) plus the early settlement fee entry
// (settleFee % of it, sub "Fees & interest"), and the plan closes. Returns { principal, fee }.
export function payoffInstallment(id, patch = {}) {   // patch: e.g. { settleFee } typed in the plan sheet
  guard();
  const v = view();
  const p0 = v.plans.find((x) => x.id === id);
  const p = p0 && { ...p0, ...patch };
  if (!p) return { principal: 0, fee: 0 };
  const st = inst.planStatus(p, planNowKey(p, v));
  if (!st.ok || st.done) return { principal: 0, fee: 0 };
  saveInstallment({ ...p, closed: todayStr(), paidOff: st.paid });
  return { principal: st.remaining, fee: st.settleFee };
}

// Makes sure every plan has the entries it owes up to this calendar month (deterministic ids, so it is safe to run on
// every phone and every sync), with the right amounts; a plan edited after the fact updates its entries.
export function generateInstallmentEntries() {
  if (isViewer() || !S.cfg) return 0;
  const v = view();
  if (!v.installmentsSupported || !v.plans.length) return 0;
  const today = todayStr();
  const thisMonth = monthKeyOf(today);
  let n = 0;
  for (const p of v.plans) {
    const cd = cardClosing(v, p.account);
    const nowKey = inst.cycleKeyOf(today, cd);
    const expected = inst.expectedEntries(p, cd, nowKey, today);
    // a plan edited after the fact (start moved later, fewer months, fee removed...): the entries it no longer makes go.
    // Only ids missing from the full expected list: an entry it still makes but dated next month is kept as it is.
    const own = [];
    for (const k of v.months) for (const e of v.by[k].entries) if (e.instPlan === p.id) own.push(e);
    for (const id of inst.staleEntryIds(p, cd, nowKey, today, own)) { enqueue({ type: 'delete', id }); n++; }
    for (const x of expected) {
      if (monthKeyOf(x.date) > thisMonth) continue;   // a cycle that closes next month: its entry comes then (the statement already counts it)
      const { id, ...data } = x;
      const have = findEntry(v, id);
      if (!have) { S.queue.push({ type: 'add', id, opId: uid(), ts: Date.now(), data: clean(data) }); n++; continue; }
      if (have.amount !== data.amount || have.date !== data.date || have.description !== data.description || String(have.account).toLowerCase() !== String(data.account).toLowerCase()) {
        enqueue({ type: 'update', id, data: clean({ ...data, location: have.location, seller: have.seller }) });
      }
    }
  }
  if (n) { persist(); emit(); scheduleSync(); }
  return n;
}

// ---- derived view -----------------------------------------------------------
export function view() {
  if (cache) return cache;
  const map = new Map(S.snap.entries.map((e) => [e.id, e]));
  const pending = new Set();
  for (const o of S.queue) {
    if (o.type === 'addCategory' || o.type === 'addSub' || o.type === 'addAccount' || o.type === 'updateAccount' || o.type === 'deleteAccount' || o.type === 'saveSubscription' || o.type === 'deleteSubscription' || o.type === 'setPref' || o.type === 'saveInstallment' || o.type === 'deleteInstallment') continue;
    pending.add(o.id);
    if (o.type === 'delete') map.delete(o.id);
    else map.set(o.id, { id: o.id, ...o.data, amount: Number(o.data.amount) });
  }
  const accounts = mergedAccounts();
  const defAcc = accounts[0].name;
  const plans = mergedPlans();
  const convertedBy = new Map(plans.map((p) => [p.entryId, p.id]));
  const plansById = new Map(plans.map((p) => [String(p.id), p]));
  for (const [id, e0] of map) {
    const e = { ...e0, account: resolveAccountName(accounts, e0.account) || defAcc };   // a copy: the flags below never reach the snapshot
    const cv = e.type === 'Expense' && convertedBy.get(id);
    if (cv) e.converted = cv;            // turned into an installment plan: still listed; out of the budget, in full in the running balance
    const pl = inst.planOfEntryId(id);
    if (pl) e.instPlan = pl;             // generated by a plan
    map.set(id, e);
  }
  const by = {};
  const keys = new Set(S.snap.months);
  for (const e of map.values()) {
    const k = monthKeyOf(e.date);
    keys.add(k);
    (by[k] = by[k] || { key: k, entries: [] }).entries.push(e);
  }
  const sorted = [...keys].sort();
  const serverFirst = [...S.snap.months].sort()[0];
  const months = {};
  let prev = null;
  sorted.forEach((k) => {
    const m = by[k] || { key: k, entries: [] };
    m.entries.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    // spent: the budget (converted originals out, billed installments in). outflow: what the running balance takes
    // (converted originals in FULL in their month, plan entries only beyond their principal). See inst.monthTotals.
    const t = inst.monthTotals(m.entries, plansById);
    m.spent = t.spent;
    m.income = t.income;
    m.outflow = t.outflow;
    m.start = prev === null ? (serverFirst && k >= serverFirst ? S.snap.firstStart : 0) : prev;
    m.available = round2(m.start - m.outflow + m.income);
    prev = m.available;
    months[k] = m;
  });
  cache = { months: sorted, by: months, categories: mergedCategories(), accounts, pending, accountsSupported: S.snap.accounts.length > 0 || !S.lastSync, subs: mergedSubs(), subsSupported: Array.isArray(S.snap.subscriptions) || !S.lastSync,
    plans, installmentsSupported: Array.isArray(S.snap.installments) || !S.lastSync };
  return cache;
}

// ---- the Google Sheet's script updating itself ---------------------------------
export async function selfUpdate() {
  guard();
  if (!transport) throw new Error('Not connected');
  const r = await transport.call('selfUpdate', { url: S.cfg && S.cfg.url });
  if (r.version) S.scriptVersion = r.version;
  emit();
  return r;
}

// Bank SMS waiting in the sheet's inbox (sent there by the iPhone Shortcut).
export async function smsList() {
  guard();
  if (!transport) throw new Error('Not connected');
  return (await transport.call('smsList')).sms || [];
}
export async function smsDone(ids) {
  guard();
  if (!transport || !ids.length) return;
  await transport.call('smsDone', { ids });
}

// ---- view-only links (owner only) ---------------------------------------------
export async function shareCreate(name, note) {
  guard();
  if (!transport) throw new Error('Not connected');
  return transport.call('shareCreate', { name, note });
}
export async function shareList() {
  guard();
  if (!transport) throw new Error('Not connected');
  return (await transport.call('shareList')).viewers || [];
}
export async function shareRevoke(token) {
  guard();
  if (!transport) throw new Error('Not connected');
  await transport.call('shareRevoke', { token });
}

// ---- sync -------------------------------------------------------------------
export function scheduleSync(ms = 500) {
  clearTimeout(timer);
  timer = setTimeout(() => sync(), ms);
}

// A request that has been out for a while is dropped so a fresh one can go. iOS freezes the app in the background, and a
// request sent before that usually never answers; its own time limit only counts while the app is open, so it can sit
// on "Syncing…" for ages. Called when the app comes back to the screen, and by sync() itself as a watchdog.
export function unstick(ms = 15000) {
  if (!syncing || Date.now() - syncStarted < ms) return false;
  if (inflight) inflight.abort();
  inflight = null;
  syncing = false;
  return true;
}

// Reopening the app: show "Syncing…" right away instead of a stale "Synced" while the wake-up delay runs.
let preCheck = null;
export function markChecking() {
  if (!transport || syncing || S.status === 'syncing') return;
  preCheck = S.status;
  S.status = 'syncing';
  emit();
}
// If no sync actually started, put the previous status back.
export function endChecking() {
  if (preCheck !== null && !syncing && S.status === 'syncing') { S.status = preCheck; emit(); }
  preCheck = null;
}

export async function sync() {
  unstick(150000);   // watchdog: never stay "Syncing…" forever
  if (!transport || syncing) return;
  if (!navigator.onLine && !(S.cfg && S.cfg.demo)) {
    S.status = 'offline';
    emit();
    return;
  }
  preCheck = null;
  syncing = true;
  syncStarted = Date.now();
  const ctl = new AbortController();
  inflight = ctl;
  S.status = 'syncing';
  try {
    emit();
    const ops = isViewer() ? [] : S.queue.slice(0, 20); // big batches go up in slices so each request stays quick
    const r = isViewer() ? await transport.call('view', {}, { signal: ctl.signal }) : ops.length ? await transport.call('push', { ops }, { signal: ctl.signal }) : await transport.call('pull', {}, { signal: ctl.signal });
    if (inflight !== ctl) return;   // dropped by unstick(): a newer sync owns the state now
    const done = new Set([...(r.applied || []), ...(r.rejected || []).map((x) => x.opId)]);
    if (r.rejected && r.rejected.length) S.rejected = r.rejected;
    S.queue = S.queue.filter((o) => !done.has(o.opId));
    S.scriptLoader = !!r.loader;
    S.scriptVersion = Number(r.scriptVersion) || 0;   // 0 = an older script that cannot update itself yet
    S.snap = { categories: r.categories, accounts: r.accounts || [], subscriptions: r.subscriptions, ...(Array.isArray(r.installments) ? { installments: r.installments } : {}), ...(r.prefs && typeof r.prefs === 'object' ? { prefs: r.prefs } : {}), firstStart: r.firstStart, months: r.months, entries: r.entries, ...(r.viewer ? { viewer: r.viewer } : {}) };
    S.lastSync = Date.now();
    retries = 0;
    S.status = 'synced';
    S.error = '';
    db.set(k('lastSync'), S.lastSync).catch(() => {});
    try { migrateLocalPrefs(); } catch (e) { /* view only */ }
    try { generateInstallmentEntries(); } catch (e) { /* view only / nothing to do */ }
  } catch (e) {
    if (inflight !== ctl) return;
    const msg = (e && e.message) || String(e);
    // "Load failed" / "Failed to fetch": the request never completed (phone radio asleep, tunnel, dropped signal...).
    const network = !navigator.onLine || e instanceof TypeError || /load failed|failed to fetch|network|timed out|abort/i.test(msg);
    if (network) {
      S.status = navigator.onLine ? 'retrying' : 'offline';
      S.error = "Couldn't reach the server. Trying again automatically…";
      retries++;
      if (navigator.onLine) scheduleSync(Math.min(60000, 2500 * Math.pow(2, retries - 1)));
    } else {
      S.status = 'error';
      S.error = isViewer() && /unauthorized/i.test(msg) ? 'This view-only link was turned off by its owner.' : msg;
      retries++;
      scheduleSync(Math.min(120000, 15000 * retries));
    }
    if (S.cfg && S.cfg.demo && localStorage.getItem('el_demo_offline') === '1') S.status = 'offline';
  } finally {
    if (inflight !== ctl) return;   // eslint-disable-line no-unsafe-finally
    inflight = null;
    syncing = false;
    try { await persist(); } catch (e) { /* storage stuck: the data is still in memory and saves next time */ }
    emit();
    if (S.queue.length && S.status === 'synced') scheduleSync(300);
  }
}

export function takeRejected() {
  const r = S.rejected;
  S.rejected = [];
  return r;
}

export function exportCsv() {
  const v = view();
  const withAcc = v.accounts.length > 1;   // one account: same columns as ever
  const withLoc = v.months.some((k) => v.by[k].entries.some((e) => e.location));   // no locations: same columns as ever
  const rows = [['Date', 'Description', 'Amount', 'Type', 'Category', 'Sub-Category'].concat(withAcc ? ['Account'] : [], withLoc ? ['Location'] : [])];
  v.months.slice().reverse().forEach((k) => v.by[k].entries.forEach((e) => rows.push([e.date, e.description, e.amount, e.type, e.category, e.sub].concat(withAcc ? [e.account] : [], withLoc ? [e.location || ''] : []))));
  return rows;
}
