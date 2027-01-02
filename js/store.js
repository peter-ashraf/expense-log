import * as db from './db.js';
import { makeTransport, PROD_ORIGIN, isPreviewIsolatedEnv, isPreviewTestSheetAllowed } from './api.js';
import * as vault from './vault.js';
import { uid, monthKeyOf, round2, todayStr, cairoTodayStr } from './util.js';
import * as inst from './installments.js';
import * as billing from './billing.js';
import { cleanVehicles, resolveVehicles } from './quick.js';

export const APP_SCHEMA_VERSION = 2;
export { PROD_ORIGIN, isPreviewIsolatedEnv };

const BILLING_OP_TYPES = new Set([
  'saveBillingStatement',
  'deleteBillingStatement',
  'saveBillingLedgerMeta',
  'saveBillingLedgerMetaBatch',
  'deleteBillingLedgerMeta',
]);
const BILLING_PREF_KEYS = new Set(['schemaVersion', 'billingCards', 'recurringFeeTemplates']);
const NON_ENTRY_OPS = new Set([
  'addCategory',
  'addSub',
  'addAccount',
  'updateAccount',
  'deleteAccount',
  'saveSubscription',
  'deleteSubscription',
  'setPref',
  'saveInstallment',
  'deleteInstallment',
  ...BILLING_OP_TYPES,
]);

export function isV20BillingOp(op) {
  if (!op) return false;
  if (BILLING_OP_TYPES.has(op.type)) return true;
  return op.type === 'setPref' && BILLING_PREF_KEYS.has(op.key);
}

const emptyBilling = () => ({ cards: [], feeTemplates: [], statements: {}, ledgerMeta: {} });
const EMPTY = () => ({ categories: { order: [], map: {} }, accounts: [], firstStart: 0, months: [], entries: [] });

// ---- state -----------------------------------------------------------------
// snap  : last known server state (authoritative once synced)
// queue : local changes not yet confirmed by the server (add / update / delete)
// view(): snap + queue applied on top, so the UI is always instant and offline-capable.
// Viewer mode (a view-only link): cfg = { viewer: true, url, token }, kept under its own keys ('viewer', 'vsnap',
// 'vlastSync', 'vbilling') so the owner's setup on the same phone is left as it is.
const S = {
  cfg: null,
  snap: EMPTY(),
  queue: [],
  settings: { currency: '', theme: 'system', glass: true, lock: { method: 'off', delay: 60 } },
  status: 'idle', // idle | syncing | synced | offline | error
  error: '',
  lastSync: 0,
  rejected: [],
  trash: [], // recently deleted entries, kept on this device so they can be restored
  schemaVersion: 1,
  remoteSchemaVersion: 1,
  scriptVersion: undefined,
  rolledBackToV1: false,
  readOnlySchema: false,
  billing: emptyBilling(),
  vbilling: null,
  lastReviewUndo: null,
};
const subs = new Set();
let transport = null;
let cache = null;
let syncing = false;
let syncStarted = 0;
let inflight = null;   // AbortController of the request sync() is waiting on
let timer = null;
let pendingTrailingSync = false;
let retries = 0;

export const getState = () => S;
export const onChange = (fn) => { subs.add(fn); return () => subs.delete(fn); };
function emit() { cache = null; subs.forEach((f) => f()); }

export const isViewer = () => !!(S.cfg && S.cfg.viewer);
export const isReadOnly = () => isViewer() || Boolean(S.readOnlySchema);
const k = (name) => (isViewer() ? 'v' + name : name);   // where this mode keeps its copy
const activeBilling = () => (isViewer() ? (S.vbilling || emptyBilling()) : S.billing);

export function checkSchemaGuard() {
  const localV = Number(S.schemaVersion) || 1;
  const remoteV = Number(S.remoteSchemaVersion) || 1;
  S.readOnlySchema = localV > APP_SCHEMA_VERSION || remoteV > APP_SCHEMA_VERSION || (Boolean(S.rolledBackToV1) && remoteV > localV);
  return S.readOnlySchema;
}

// Backstop for viewer / schema-read-only mode: every change to the data stops here, whatever the screen shows.
function guard() {
  if (isViewer()) throw new Error('View only');
  if (S.readOnlySchema) throw new Error('Read-only: schema version mismatch');
}

function schemaMetaSnapshot() {
  return {
    schemaVersion: Number(S.schemaVersion) || 1,
    remoteSchemaVersion: Number(S.remoteSchemaVersion) || 1,
    scriptVersion: typeof S.scriptVersion === 'number' && Number.isFinite(S.scriptVersion) ? S.scriptVersion : null,
    rolledBackToV1: Boolean(S.rolledBackToV1),
  };
}

async function persist() {
  if (isViewer()) {
    try { await Promise.all([db.set('vsnap', S.snap), db.set('vbilling', S.vbilling)]); return true; } catch (e) { return false; }
  }
  try {
    await Promise.all([
      db.set('snap', S.snap),
      db.set('queue', S.queue),
      db.set('billing', S.billing),
      db.set('schemaMeta', schemaMetaSnapshot()),
    ]);
    return true;
  } catch (e) { return false; }   // stuck storage: memory still has it, the next save retries
}

export async function init() {
  S.ownerCfg = (await db.get('cfg')) || null;
  const vcfg = (await db.get('viewer')) || null;
  S.cfg = vcfg || S.ownerCfg;
  S.snap = (await db.get(k('snap'))) || EMPTY();
  S.queue = vcfg ? [] : (await db.get('queue')) || [];
  S.status = 'idle';
  S.error = '';
  S.settings = Object.assign({ currency: '', theme: 'system', glass: true, lock: { method: 'off', delay: 60 } }, (await db.get('settings')) || {});
  S.lastSync = (await db.get(k('lastSync'))) || 0;
  const sm = (await db.get('schemaMeta')) || {};
  S.schemaVersion = Number(sm.schemaVersion) || Number(S.snap.schemaVersion) || 1;
  S.remoteSchemaVersion = Number(sm.remoteSchemaVersion) || Number(S.snap.schemaVersion) || 1;
  S.scriptVersion = typeof sm.scriptVersion === 'number' && Number.isFinite(sm.scriptVersion)
    ? sm.scriptVersion
    : (typeof S.snap.scriptVersion === 'number' && Number.isFinite(S.snap.scriptVersion) ? S.snap.scriptVersion : undefined);
  if (S.cfg && !S.cfg.demo && S.scriptVersion >= 1e9) S.scriptVersion = undefined;
  S.rolledBackToV1 = Boolean(sm.rolledBackToV1);
  if (vcfg) {
    S.vbilling = (await db.get('vbilling')) || rebuildBillingFromSnapAndQueue(S.snap, []);
    S.billing = emptyBilling();
  } else {
    S.billing = (await db.get('billing')) || rebuildBillingFromSnapAndQueue(S.snap, S.queue);
    S.vbilling = null;
  }
  checkSchemaGuard();
  const cutoff = Date.now() - 60 * 86400000;
  S.trash = ((await db.get('trash')) || []).filter((t) => t.deletedAt > cutoff);
  S.lastReviewUndo = null;
  transport = S.cfg ? makeTransport(S.cfg) : null;
  emit();
}

// Opens a view-only link. The owner's setup (if any) stays saved and comes back with leaveViewer().
export async function connectViewer(cfg) {
  if (isPreviewIsolatedEnv() && !isPreviewTestSheetAllowed(cfg)) {
    throw new Error('Preview mode — Demo / Isolated data only. Remote viewer links are blocked in preview builds.');
  }
  S.cfg = { viewer: true, ...cfg };
  S.snap = EMPTY();
  S.vbilling = emptyBilling();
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
  timer = null;
  pendingTrailingSync = false;
  S.vbilling = null;
  await Promise.all([db.set('viewer', null), db.set('vsnap', null), db.set('vbilling', null), db.set('vlastSync', 0)]);
  await init();
}

export async function connect(cfg) {
  if (isPreviewIsolatedEnv() && !isPreviewTestSheetAllowed(cfg)) {
    throw new Error('Preview mode — Demo / Isolated data only. Connecting to a live Google Sheet is blocked in preview builds.');
  }
  S.cfg = cfg;
  S.snap = EMPTY();
  S.queue = [];
  S.rejected = [];
  S.billing = emptyBilling();
  S.schemaVersion = 1;
  S.remoteSchemaVersion = 1;
  S.scriptVersion = undefined;
  S.rolledBackToV1 = false;
  S.readOnlySchema = false;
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
  const tasks = [
    db.set(isViewer() ? 'viewer' : 'cfg', S.cfg),
    persist(),
    db.set('settings', S.settings),
    db.set(k('lastSync'), S.lastSync),
    db.set('trash', S.trash),
  ];
  try {
    const bkp = await db.get('preMigrationBackup_v1');
    if (bkp) tasks.push(db.set('preMigrationBackup_v1', bkp));
  } catch (e) { /* ignore */ }
  await Promise.all(tasks);
}

export async function disconnect() {
  clearTimeout(timer);
  timer = null;
  pendingTrailingSync = false;
  await db.clearAll();
  vault.forget();
  S.cfg = null;
  S.ownerCfg = null;
  S.snap = EMPTY();
  S.queue = [];
  S.status = 'idle';
  S.error = '';
  S.lastSync = 0;
  S.billing = emptyBilling();
  S.vbilling = null;
  S.lastReviewUndo = null;
  S.schemaVersion = 1;
  S.remoteSchemaVersion = 1;
  S.scriptVersion = undefined;
  S.rolledBackToV1 = false;
  S.readOnlySchema = false;
  transport = null;
  emit();
}

export async function saveSettings(patch) {
  Object.assign(S.settings, patch);
  await db.set('settings', S.settings);
  emit();
}

// ---- billing state rebuild & helpers ----------------------------------------

function effectiveAccountName(accountName) {
  const accounts = mergedAccounts();
  if (accountName && String(accountName).trim()) {
    return resolveAccountName(accounts, accountName) || String(accountName).trim();
  }
  return (accounts[0] && accounts[0].name) || '';
}

function cardMatchesAccount(card, accountName) {
  if (!card || !accountName) return false;
  return String(card.accountName || card.name || '').toLowerCase() === String(accountName).toLowerCase();
}

function findCardForAccount(accountName, b = activeBilling()) {
  const resolved = effectiveAccountName(accountName);
  if (!resolved || !b || !Array.isArray(b.cards)) return null;
  return b.cards.find((c) => cardMatchesAccount(c, resolved)) || null;
}

function safeClone(val, fallback) {
  try { return val == null ? fallback : JSON.parse(JSON.stringify(val)); } catch (e) { return fallback; }
}

function rebuildBillingFromSnapAndQueue(snap, queue) {
  const prefs = (snap && snap.prefs && typeof snap.prefs === 'object') ? snap.prefs : {};
  const rawCards = Array.isArray(prefs.billingCards) ? prefs.billingCards : [];
  let cards = [];
  for (const c of rawCards) {
    try { cards.push(billing.normalizeCardConfig(c)); } catch (e) { /* skip invalid remote card */ }
  }
  let feeTemplates = Array.isArray(prefs.recurringFeeTemplates) ? safeClone(prefs.recurringFeeTemplates, []) : [];
  const statements = {};
  for (const st of (snap && Array.isArray(snap.billingStatements) ? snap.billingStatements : [])) {
    if (!st || !st.cardId || !st.key) continue;
    statements[`${st.cardId}:${st.key}`] = {
      cardId: String(st.cardId),
      key: String(st.key),
      effectivePayByDate: String(st.effectivePayByDate || ''),
      bankTotalDue: st.bankTotalDue === null || st.bankTotalDue === undefined || st.bankTotalDue === '' ? null : Math.round(Number(st.bankTotalDue)),
      locked: Boolean(st.locked),
      needsReconciliation: Boolean(st.needsReconciliation),
      reconciledAt: String(st.reconciledAt || ''),
      notes: String(st.notes || ''),
    };
  }
  const ledgerMeta = {};
  for (const m of (snap && Array.isArray(snap.billingLedgerMeta) ? snap.billingLedgerMeta : [])) {
    if (!m || !m.entryId) continue;
    ledgerMeta[String(m.entryId)] = normalizeMetaRow(m.entryId, m);
  }
  for (const o of (queue || [])) {
    if (!o) continue;
    if (o.type === 'setPref' && o.key === 'billingCards' && Array.isArray(o.value)) {
      cards = o.value.map((c) => {
        try { return billing.normalizeCardConfig(c); } catch (e) { return null; }
      }).filter(Boolean);
    } else if (o.type === 'setPref' && o.key === 'recurringFeeTemplates' && Array.isArray(o.value)) {
      feeTemplates = safeClone(o.value, []);
    } else if (o.type === 'saveBillingStatement' && o.data && o.data.cardId && o.data.key) {
      const d = o.data;
      statements[`${d.cardId}:${d.key}`] = {
        cardId: String(d.cardId),
        key: String(d.key),
        effectivePayByDate: String(d.effectivePayByDate || ''),
        bankTotalDue: d.bankTotalDue === null || d.bankTotalDue === undefined || d.bankTotalDue === '' ? null : Math.round(Number(d.bankTotalDue)),
        locked: Boolean(d.locked),
        needsReconciliation: Boolean(d.needsReconciliation),
        reconciledAt: String(d.reconciledAt || ''),
        notes: String(d.notes || ''),
      };
    } else if (o.type === 'deleteBillingStatement') {
      const cardId = o.cardId || (o.data && o.data.cardId);
      const key = o.key || (o.data && o.data.key);
      if (cardId && key) delete statements[`${cardId}:${key}`];
    } else if (o.type === 'saveBillingLedgerMeta' && o.id) {
      ledgerMeta[String(o.id)] = normalizeMetaRow(o.id, o.data || {});
    } else if (o.type === 'saveBillingLedgerMetaBatch' && Array.isArray(o.items)) {
      for (const item of o.items) {
        if (item && item.entryId) ledgerMeta[String(item.entryId)] = normalizeMetaRow(item.entryId, item);
      }
    } else if (o.type === 'deleteBillingLedgerMeta') {
      const eid = o.entryId || o.id;
      if (eid) delete ledgerMeta[String(eid)];
    }
  }
  return { cards, feeTemplates, statements, ledgerMeta };
}

function normalizeMetaRow(entryId, d) {
  return {
    entryId: String(entryId).trim(),
    cardId: String(d.cardId || '').trim(),
    txType: String(d.txType || 'purchase').trim(),
    status: String(d.status || 'confirmed').trim(),
    statementKey: String(d.statementKey || '').trim(),
    transactionDate: String(d.transactionDate || '').trim(),
    postingDate: String(d.postingDate || '').trim(),
    effectiveDate: String(d.effectiveDate || '').trim(),
    feeType: String(d.feeType || '').trim(),
    linkedTxId: String(d.linkedTxId || '').trim(),
    needsReview: Boolean(d.needsReview),
    manualStatementOverride: Boolean(d.manualStatementOverride),
    notes: String(d.notes || ''),
    templateId: String(d.templateId || '').trim(),
  };
}

function isStatementLocked(cardId, statementKey) {
  if (!cardId || !statementKey) return false;
  const ov = S.billing.statements[`${cardId}:${statementKey}`] || S.billing.statements[statementKey];
  const card = S.billing.cards.find((c) => c.id === cardId);
  return Boolean((ov && ov.locked) || (card && card.seedStatementKey && statementKey <= card.seedStatementKey));
}

function assertStatementUnlocked(cardId, statementKey) {
  if (isStatementLocked(cardId, statementKey)) {
    const card = S.billing.cards.find((c) => c.id === cardId);
    const err = new Error(`Statement ${statementKey} is locked and cannot be modified.`);
    err.code = 'STATEMENT_LOCKED';
    err.cardId = cardId;
    err.statementKey = statementKey;
    err.isSeed = Boolean(card && card.seedStatementKey && statementKey <= card.seedStatementKey);
    throw err;
  }
}

function resolveExistingEntryBilling(entry, meta) {
  const liveCard = entry ? findCardForAccount(entry.account, S.billing) : null;
  const card = liveCard || (!entry && meta ? S.billing.cards.find((c) => c.id === meta.cardId) : null) || null;
  if (!card) return { card: null, statementKey: '' };
  const staleMeta = Boolean(meta && meta.cardId && meta.cardId !== card.id);
  const statementKey = (!staleMeta && meta && billing.isValidStatementKey(meta.statementKey))
    ? meta.statementKey
    : (entry ? billing.statementFor(entry.date, card, S.billing.statements).key : '');
  return { card, statementKey };
}

function defaultTxTypeForEntry(entryId, data) {
  if (data && data.type === 'Income') return inst.isPayment(data) ? 'payment' : 'refund';
  const idStr = String(entryId || '');
  if (/-fee$|-settle$/.test(idStr)) return 'fee';
  if (inst.planOfEntryId(idStr)) return 'installment';
  return 'purchase';
}

export function attachBillingMetaForEntry(entryId, data, opts = {}) {
  const card = opts.cardId
    ? S.billing.cards.find((c) => c.id === opts.cardId)
    : findCardForAccount(data && data.account, S.billing);
  if (!card) return null;

  const rawDate = opts.transactionDate || (data && data.date);
  const txDate = billing.isValidIsoDate(rawDate) ? rawDate : billing.cairoTodayStr(rawDate);
  const txType = opts.txType || defaultTxTypeForEntry(entryId, data);
  const hasExplicitKey = Boolean(opts.statementKey && billing.isValidStatementKey(opts.statementKey));
  const explicitOverride = opts.manualStatementOverride === false
    ? false
    : Boolean(opts.manualStatementOverride || hasExplicitKey);
  const statementKey = hasExplicitKey
    ? opts.statementKey
    : billing.statementFor(txDate, card, S.billing.statements).key;

  if (!opts.skipLockCheck) assertStatementUnlocked(card.id, statementKey);

  const meta = normalizeMetaRow(entryId, {
    entryId,
    cardId: card.id,
    txType,
    status: opts.status || 'confirmed',
    statementKey,
    transactionDate: txDate,
    postingDate: opts.postingDate || '',
    effectiveDate: opts.effectiveDate || (txType === 'payment' ? txDate : ''),
    feeType: opts.feeType || '',
    linkedTxId: opts.linkedTxId || '',
    needsReview: Boolean(opts.needsReview),
    manualStatementOverride: explicitOverride,
    notes: opts.notes || '',
    templateId: opts.templateId || '',
  });
  if (!opts.dryRun) {
    S.billing.ledgerMeta[entryId] = meta;
    if (!opts.skipEnqueue) {
      enqueue({ type: 'saveBillingLedgerMeta', id: entryId, data: meta });
    }
  }
  return meta;
}

// ---- mutations --------------------------------------------------------------
export function addEntry(data, billingOpts = {}) {
  guard();
  const id = uid();
  const cleaned = clean(data);
  const meta = S.billing.cards.length
    ? attachBillingMetaForEntry(id, cleaned, { ...billingOpts, skipEnqueue: true, dryRun: true })
    : null;
  if (meta) S.billing.ledgerMeta[id] = meta;
  enqueue({ type: 'add', id, data: cleaned });
  if (meta) enqueue({ type: 'saveBillingLedgerMeta', id, data: meta });
  return id;
}

export function updateEntry(id, data, billingOpts = {}) {
  guard();
  const v = view();
  const old = findEntry(v, id);
  const oldMeta = S.billing.ledgerMeta[id] || null;
  const cleaned = clean(data);
  const { card: oldCard, statementKey: oldKey } = resolveExistingEntryBilling(old, oldMeta);
  if (oldCard && oldKey) assertStatementUnlocked(oldCard.id, oldKey);
  const newCard = findCardForAccount(cleaned.account, S.billing);
  let nextMeta = null;
  if (newCard) {
    const dateChanged = Boolean(old && old.date !== cleaned.date);
    const accChanged = Boolean(old && effectiveAccountName(old.account).toLowerCase() !== effectiveAccountName(cleaned.account).toLowerCase());
    const preserveManual = !dateChanged && !accChanged && Boolean(oldMeta && oldMeta.manualStatementOverride) && !billingOpts.statementKey && billingOpts.manualStatementOverride !== false;
    const nextTxType = billingOpts.txType || (oldMeta && oldMeta.txType) || defaultTxTypeForEntry(id, cleaned);
    const txTypeChanged = Boolean(oldMeta && oldMeta.txType !== nextTxType);
    const effDatePatch = billingOpts.effectiveDate !== undefined
      ? { effectiveDate: billingOpts.effectiveDate }
      : (nextTxType === 'payment'
        ? ((dateChanged || txTypeChanged || !(oldMeta && oldMeta.effectiveDate)) ? { effectiveDate: cleaned.date } : {})
        : (oldMeta && oldMeta.txType === 'payment' ? { effectiveDate: '' } : {}));
    const mergedOpts = {
      ...(oldMeta ? {
        txType: oldMeta.txType,
        status: oldMeta.status,
        postingDate: oldMeta.postingDate,
        effectiveDate: oldMeta.effectiveDate,
        feeType: oldMeta.feeType,
        linkedTxId: oldMeta.linkedTxId,
        needsReview: oldMeta.needsReview,
        notes: oldMeta.notes,
        templateId: oldMeta.templateId,
      } : {}),
      ...billingOpts,
      cardId: newCard.id,
      ...(preserveManual ? { statementKey: oldMeta.statementKey, manualStatementOverride: true } : {}),
      ...((dateChanged || accChanged) && !billingOpts.statementKey ? { manualStatementOverride: false } : {}),
      ...effDatePatch,
      skipLockCheck: false,
      skipEnqueue: true,
      dryRun: true,
    };
    nextMeta = attachBillingMetaForEntry(id, cleaned, mergedOpts);
  }

  // Atomic lock pre-check for any linked installment plan before mutating queue or ledgerMeta.
  const plan = v.plans.find((p) => p.entryId === id);
  let linkedPlanPatch = null;
  if (plan && cleaned.type === 'Expense' && cleaned.amount > 0) {
    const newPrincipal = round2(cleaned.amount);
    const amountChanged = newPrincipal !== round2(plan.principal);
    const nextAcc = cleaned.account || plan.account;
    const accountChanged = String(nextAcc).toLowerCase() !== String(plan.account).toLowerCase();
    if (amountChanged || accountChanged) {
      linkedPlanPatch = {
        ...plan,
        principal: newPrincipal,
        account: nextAcc,
        monthly: amountChanged ? 0 : plan.monthly,
      };
      prepareInstallmentSave(linkedPlanPatch, { generate: true }, v);
    }
  }

  enqueue({ type: 'update', id, data: cleaned });
  if (oldMeta && !newCard) {
    delete S.billing.ledgerMeta[id];
    enqueue({ type: 'deleteBillingLedgerMeta', id, entryId: id });
  } else if (nextMeta) {
    S.billing.ledgerMeta[id] = nextMeta;
    enqueue({ type: 'saveBillingLedgerMeta', id, data: nextMeta });
  }

  // Keep any linked installment plan's principal & account in sync with the edited original purchase.
  if (linkedPlanPatch) saveInstallment(linkedPlanPatch);
}

export function deleteEntry(id) {
  guard();
  const v = view();
  const e = findEntry(v, id);
  const meta = S.billing.ledgerMeta[id] || null;
  const { card, statementKey: stmtKey } = resolveExistingEntryBilling(e, meta);
  if (card && stmtKey) assertStatementUnlocked(card.id, stmtKey);
  let trashId = null;
  if (e) {
    trashId = uid();
    S.trash.unshift({
      trashId,
      deletedAt: Date.now(),
      data: { date: e.date, description: e.description, amount: e.amount, type: e.type, category: e.category, sub: e.sub, account: e.account, seller: e.seller, location: e.location },
      ...(meta ? { meta: safeClone(meta, null) } : {}),
    });
    S.trash = S.trash.slice(0, 100);
    db.set('trash', S.trash);
  }
  enqueue({ type: 'delete', id });
  if (meta) {
    delete S.billing.ledgerMeta[id];
    enqueue({ type: 'deleteBillingLedgerMeta', id, entryId: id });
  }
  return trashId;
}

// Put a deleted entry back (as a fresh entry with the same details).
export function restoreTrash(trashId) {
  guard();
  const i = S.trash.findIndex((t) => t.trashId === trashId);
  if (i < 0) return null;
  const t = S.trash[i];
  const restoreMeta = t.meta ? { ...t.meta } : {};
  const card = findCardForAccount(effectiveAccountName(t.data && t.data.account), S.billing);
  if (!card || restoreMeta.cardId !== card.id) {
    delete restoreMeta.cardId;
    delete restoreMeta.statementKey;
    delete restoreMeta.manualStatementOverride;
  }
  const id = addEntry(t.data, restoreMeta);
  S.trash.splice(i, 1);
  db.set('trash', S.trash);
  persist();
  emit();
  return id;
}

export function clearTrash() {
  guard();
  S.trash = [];
  db.set('trash', S.trash);
  emit();
}

// Many adds at once (used by Excel/SMS import): atomic lock pre-check, one save, one redraw, one sync.
export function addMany(list) {
  guard();
  const prepared = [];
  for (const d of list) {
    const id = uid();
    const cleaned = clean(d);
    const meta = S.billing.cards.length
      ? attachBillingMetaForEntry(id, cleaned, { ...(d.billingOpts || {}), skipEnqueue: true, dryRun: true })
      : null;
    prepared.push({ id, cleaned, meta });
  }
  for (const item of prepared) {
    S.queue.push({ type: 'add', id: item.id, opId: uid(), ts: Date.now(), data: item.cleaned });
    if (item.meta) {
      S.billing.ledgerMeta[item.id] = item.meta;
      S.queue.push({ type: 'saveBillingLedgerMeta', id: item.id, opId: uid(), ts: Date.now(), data: item.meta });
    }
  }
  persist();
  emit();
  scheduleSync();
  return prepared.length;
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
  if (op.type === 'saveBillingStatement' || op.type === 'deleteBillingStatement') {
    const cardId = op.cardId || (op.data && op.data.cardId);
    const key = op.key || (op.data && op.data.key);
    S.queue = S.queue.filter((o) => {
      if (o.type !== 'saveBillingStatement' && o.type !== 'deleteBillingStatement') return true;
      const oc = o.cardId || (o.data && o.data.cardId);
      const ok = o.key || (o.data && o.data.key);
      return !(oc === cardId && ok === key);
    });
    S.queue.push(op);
    persist(); emit(); scheduleSync();
    return;
  }
  if (op.type === 'saveBillingLedgerMeta' || op.type === 'deleteBillingLedgerMeta') {
    const eid = String(op.entryId || op.id || '');
    S.queue = S.queue.filter((o) => {
      if (o.type !== 'saveBillingLedgerMeta' && o.type !== 'deleteBillingLedgerMeta') return true;
      return String(o.entryId || o.id || '') !== eid;
    });
    S.queue.push(op);
    persist(); emit(); scheduleSync();
    return;
  }
  if (op.type === 'saveBillingLedgerMetaBatch') {
    S.queue.push(op);
    persist(); emit(); scheduleSync();
    return;
  }
  if (op.type === 'saveInstallment' || op.type === 'deleteInstallment') {
    const known = (S.snap.installments || []).some((x) => x.id === op.id);
    S.queue = S.queue.filter((o) => !((o.type === 'saveInstallment' || o.type === 'deleteInstallment') && o.id === op.id));
    if (op.type === 'saveInstallment' || known) S.queue.push(op);
    persist(); emit(); scheduleSync();
    return;
  }
  if (op.type === 'saveSubscription' || op.type === 'deleteSubscription') {
    const known = (S.snap.subscriptions || []).some((x) => x.id === op.id);
    S.queue = S.queue.filter((o) => !((o.type === 'saveSubscription' || o.type === 'deleteSubscription') && o.id === op.id));
    if (op.type === 'saveSubscription' || known) S.queue.push(op);
    persist(); emit(); scheduleSync();
    return;
  }
  const i = S.queue.findIndex((o) => o.id === op.id && !NON_ENTRY_OPS.has(o.type) && o.type !== 'delete');
  if (op.type === 'update') {
    if (i >= 0) S.queue[i].data = op.data; // fold into pending add/update
    else S.queue.push(op);
  } else if (op.type === 'delete') {
    if (i >= 0) {
      const wasAdd = S.queue[i].type === 'add';
      S.queue = S.queue.filter((o) => !(o.id === op.id && !NON_ENTRY_OPS.has(o.type)));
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
function mergedCategories() {
  const order = S.snap.categories.order.slice();
  const map = {};
  for (const key of Object.keys(S.snap.categories.map)) map[key] = S.snap.categories.map[key].slice();
  const has = (list, n) => list.some((x) => x.toLowerCase() === n.toLowerCase());
  for (const o of S.queue) {
    if (o.type === 'addCategory' && !has(order, o.name)) { order.push(o.name); map[o.name] = []; }
    else if (o.type === 'addSub' && map[o.category] && !has(map[o.category], o.name)) map[o.category].push(o.name);
  }
  return { order, map };
}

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
const cleanAnchor = (v, d) => {
  const ok = v !== '' && v !== null && v !== undefined && isFinite(Number(v)) && /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  return ok ? { balanceAnchor: round2(Number(v)), balanceAnchorDate: String(d) } : { balanceAnchor: null, balanceAnchorDate: '' };
};
const cleanDue = (d) => { const n = Math.round(Number(d)); return n >= 1 && n <= 60 ? n : 0; };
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

export function deleteAccount(name, moveTo, dropIds = new Set()) {
  guard();
  const v = view();
  const key = name.toLowerCase();
  const delCard = findCardForAccount(name, S.billing);
  const destCard = moveTo ? findCardForAccount(moveTo, S.billing) : null;
  let moved = 0;
  const own = [];
  for (const mk of v.months) for (const e of v.by[mk].entries) if (String(e.account).toLowerCase() === key) own.push(e);

  // Atomic lock pre-check across all source entries, target entries, and moved plans before mutating state/queue.
  const ownPlan = own.map((e) => {
    const rawMeta = S.billing.ledgerMeta[e.id] || null;
    const prevMeta = (delCard && rawMeta && rawMeta.cardId === delCard.id) ? rawMeta : null;
    const rawTxDate = (prevMeta && billing.isValidIsoDate(prevMeta.transactionDate)) ? prevMeta.transactionDate : e.date;
    const txDate = billing.isValidIsoDate(rawTxDate) ? rawTxDate : billing.cairoTodayStr(rawTxDate);
    return { e, rawMeta, prevMeta, txDate };
  });
  for (const { e, rawMeta, txDate } of ownPlan) {
    if (delCard) {
      const { statementKey: srcKey } = resolveExistingEntryBilling(e, rawMeta);
      if (srcKey) assertStatementUnlocked(delCard.id, srcKey);
    }
    if (!dropIds.has(e.id) && destCard) {
      const destKey = billing.statementFor(txDate, destCard, S.billing.statements).key;
      assertStatementUnlocked(destCard.id, destKey);
    }
  }
  if (destCard) {
    for (const p of v.plans) {
      if (String(p.account).toLowerCase() === key && p.start) {
        assertStatementUnlocked(destCard.id, p.start);
      }
    }
  }

  for (const { e, prevMeta, txDate } of ownPlan) {
    if (dropIds.has(e.id)) { deleteEntry(e.id); continue; }
    enqueue({ type: 'update', id: e.id, data: clean({ date: e.date, description: e.description, amount: e.amount, type: e.type, category: e.category, sub: e.sub, account: moveTo, seller: e.seller, location: e.location }) });
    if (destCard) {
      const nextOpts = prevMeta ? { ...prevMeta } : {};
      if (!delCard || delCard.id !== destCard.id) {
        delete nextOpts.cardId;
        delete nextOpts.statementKey;
        delete nextOpts.manualStatementOverride;
      }
      attachBillingMetaForEntry(e.id, { ...e, account: moveTo }, {
        ...nextOpts,
        cardId: destCard.id,
        transactionDate: txDate,
        manualStatementOverride: false,
        skipLockCheck: false,
      });
    } else if (delCard && S.billing.ledgerMeta[e.id]) {
      delete S.billing.ledgerMeta[e.id];
      enqueue({ type: 'deleteBillingLedgerMeta', id: e.id, entryId: e.id });
    }
    moved++;
  }
  if (delCard) {
    S.billing.cards = S.billing.cards.filter((c) => c.id !== delCard.id);
    for (const [eid, m] of Object.entries(S.billing.ledgerMeta)) {
      if (m && m.cardId === delCard.id) {
        delete S.billing.ledgerMeta[eid];
        enqueue({ type: 'deleteBillingLedgerMeta', id: eid, entryId: eid });
      }
    }
    enqueue({ type: 'setPref', id: 'pref-billingCards', key: 'billingCards', value: safeClone(S.billing.cards, []) });
  }
  for (const x of v.subs) if (String(x.account).toLowerCase() === key) saveSubscription({ ...x, account: moveTo });
  for (const x of v.plans) if (String(x.account).toLowerCase() === key) saveInstallment({ ...x, account: moveTo }, { generate: false });
  enqueue({ type: 'deleteAccount', id: uid(), name });
  return moved;
}

// ---- subscriptions -----------------------------------------------------------
function mergedSubs() {
  const list = (S.snap.subscriptions || []).map((x) => ({ ...x }));
  for (const o of S.queue) {
    if (o.type === 'saveSubscription') {
      const i = list.findIndex((x) => x.id === o.id);
      const val = { id: o.id, ...o.data, amount: Number(o.data.amount), day: Number(o.data.day) };
      if (i >= 0) list[i] = val; else list.push(val);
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
    ends: /^\d{4}-\d{2}-\d{2}$/.test(String(sub.ends || '')) ? sub.ends : '',
    cycle: /^yearly-(0[1-9]|1[0-2])$/.test(String(sub.cycle || '')) ? sub.cycle : '',
  };
  enqueue({ type: 'saveSubscription', id, data });
  return id;
}

// ---- synced preferences (script v12 "Prefs" tab) ------------------------------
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
  if (!prefsSynced() || isReadOnly()) return saveSettings({ ignoredSuggestions: v });
  guard();
  enqueue({ type: 'setPref', id: 'pref-ignoredSuggestions', key: 'ignoredSuggestions', value: v });
  if (S.settings.ignoredSuggestions && S.settings.ignoredSuggestions.length) saveSettings({ ignoredSuggestions: [] });
}
const VEHICLES_SYNC_V = 15;
const canSyncVehicles = () => prefsSynced() && !isReadOnly() && Number(S.scriptVersion) >= VEHICLES_SYNC_V;
export function fuelVehicles() {
  const synced = prefsSynced() ? getPref('fuelVehicles') : undefined;
  const stored = Array.isArray(synced) ? synced : S.settings && S.settings.fuelVehicles;
  if (Array.isArray(stored)) return cleanVehicles(stored);
  const v = view();
  return resolveVehicles(undefined, S.settings && S.settings.fuelCutoff, v.months.flatMap((mk) => v.by[mk].entries));
}
export function setFuelVehicles(list) {
  const v = cleanVehicles(list);
  if (canSyncVehicles()) { guard(); enqueue({ type: 'setPref', id: 'pref-fuelVehicles', key: 'fuelVehicles', value: v }); }
  return saveSettings({ fuelVehicles: v });
}
function migrateLocalPrefs() {
  const local = (S.settings && S.settings.ignoredSuggestions) || [];
  if (!local.length || isReadOnly() || !(S.snap && S.snap.prefs)) return;
  setIgnoredSuggestions(ignoredSuggestions());
}

export function deleteSubscription(id) {
  guard();
  enqueue({ type: 'deleteSubscription', id });
}

// ---- installment plans --------------------------------------------------------
function mergedPlans() {
  const list = (S.snap.installments || []).map((x) => ({ ...x }));
  for (const o of S.queue) {
    if (o.type === 'saveInstallment') {
      const i = list.findIndex((x) => x.id === o.id);
      const val = { id: o.id, ...o.data };
      if (i >= 0) list[i] = val; else list.push(val);
    } else if (o.type === 'deleteInstallment') {
      const i = list.findIndex((x) => x.id === o.id);
      if (i >= 0) list.splice(i, 1);
    }
  }
  return list;
}

const findEntry = (v, id) => { for (const mk of v.months) { const e = v.by[mk].entries.find((x) => x.id === id); if (e) return e; } return null; };
const cardClosing = (v, name) => {
  const resolved = effectiveAccountName(name);
  const bCard = findCardForAccount(resolved, activeBilling());
  if (bCard && bCard.cutoffDay >= 1 && bCard.cutoffDay <= 31) return bCard.cutoffDay;
  const a = v.accounts.find((x) => x.name.toLowerCase() === resolved.toLowerCase());
  return a ? a.closingDay || 0 : 0;
};
export const planNowKey = (plan, v = view()) => inst.cycleKeyOf(todayStr(), cardClosing(v, plan.account));

function prepareInstallmentSave(plan, { generate = true } = {}, v = view()) {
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
    payDay: Math.round(Number(plan.payDay)) >= 1 && Math.round(Number(plan.payDay)) <= 31 ? Math.round(Number(plan.payDay)) : 0,
  };
  const m = inst.planMath(data);
  if (!m.ok) throw new Error(m.error);

  // Atomic lock pre-check before creating categories, enqueuing saveInstallment, or mutating generated entries.
  const prevPlan = plan.id ? v.plans.find((x) => x.id === plan.id) : null;
  const newCard = findCardForAccount(data.account, S.billing);
  if (data.entryId && (!prevPlan || prevPlan.entryId !== data.entryId)) {
    const orig = findEntry(v, data.entryId);
    if (orig) {
      const { card: origCard, statementKey: origKey } = resolveExistingEntryBilling(orig, S.billing.ledgerMeta[orig.id] || null);
      if (origCard && origKey) assertStatementUnlocked(origCard.id, origKey);
    }
  }
  if (newCard && (!prevPlan || prevPlan.start !== data.start || effectiveAccountName(prevPlan.account).toLowerCase() !== effectiveAccountName(data.account).toLowerCase())) {
    assertStatementUnlocked(newCard.id, data.start);
  }
  if (generate) {
    const fullPlan = { id, ...data };
    const cd = cardClosing(v, data.account);
    const today = todayStr();
    const thisMonth = monthKeyOf(today);
    const nowKey = inst.cycleKeyOf(today, cd);
    const expected = inst.expectedEntries(fullPlan, cd, nowKey, today);
    const own = [];
    for (const mk of v.months) for (const e of v.by[mk].entries) if (e.instPlan === id) own.push(e);
    for (const sid of inst.staleEntryIds(fullPlan, cd, nowKey, today, own)) {
      const se = own.find((e) => e.id === sid);
      const { card: sc, statementKey: sk } = resolveExistingEntryBilling(se, S.billing.ledgerMeta[sid] || null);
      if (sc && sk) assertStatementUnlocked(sc.id, sk);
    }
    for (const x of expected) {
      if (monthKeyOf(x.date) > thisMonth) continue;
      const have = findEntry(v, x.id);
      const targetKey = newCard ? billing.statementFor(x.date, newCard, S.billing.statements).key : '';
      if (!have) {
        if (newCard && targetKey) assertStatementUnlocked(newCard.id, targetKey);
        continue;
      }
      if (have.amount !== x.amount || have.date !== x.date || have.description !== x.description || effectiveAccountName(have.account).toLowerCase() !== effectiveAccountName(x.account).toLowerCase()) {
        const { card: oc, statementKey: ok } = resolveExistingEntryBilling(have, S.billing.ledgerMeta[have.id] || null);
        if (oc && ok) assertStatementUnlocked(oc.id, ok);
        if (newCard && targetKey) assertStatementUnlocked(newCard.id, targetKey);
      }
    }
  }
  if (data.payDay > 0 && !data.closed && data.entryId) {
    const orig = findEntry(v, data.entryId);
    if (orig && orig.date) {
      const cd = cardClosing(v, data.account);
      const check = inst.validateFirstBillDate(data.start, cd, data.payDay, orig.date);
      if (!check.ok) {
        throw new Error(`First installment (${check.firstDate}) cannot be before purchase date (${orig.date}). Move start to ${check.suggestedStart} or pick a later payment day.`);
      }
    }
  }
  return { id, data };
}

export function saveInstallment(plan, { generate = true } = {}) {
  guard();
  const { id, data } = prepareInstallmentSave(plan, { generate });
  const cats = mergedCategories();
  if (!cats.map[inst.INST_CATEGORY]) addCategory(inst.INST_CATEGORY);
  const subsNow = mergedCategories().map[inst.INST_CATEGORY] || [];
  for (const sname of [inst.INST_SUB, inst.FEE_SUB]) if (!subsNow.some((x) => x.toLowerCase() === sname.toLowerCase())) addSub(inst.INST_CATEGORY, sname);
  enqueue({ type: 'saveInstallment', id, data });
  if (generate) generateInstallmentEntries();
  return id;
}

export function deleteInstallment(id) {
  guard();
  const v = view();
  const plan = v.plans.find((x) => x.id === id);
  const own = [];
  for (const mk of v.months) for (const e of v.by[mk].entries) if (e.instPlan === id) own.push(e);

  // Atomic lock pre-check on original purchase and all generated entries before deleting anything.
  if (plan && plan.entryId) {
    const orig = findEntry(v, plan.entryId);
    if (orig) {
      const { card: origCard, statementKey: origKey } = resolveExistingEntryBilling(orig, S.billing.ledgerMeta[orig.id] || null);
      if (origCard && origKey) assertStatementUnlocked(origCard.id, origKey);
    }
  }
  for (const e of own) {
    const { card, statementKey } = resolveExistingEntryBilling(e, S.billing.ledgerMeta[e.id] || null);
    if (card && statementKey) assertStatementUnlocked(card.id, statementKey);
  }

  for (const e of own) {
    enqueue({ type: 'delete', id: e.id });
    if (S.billing.ledgerMeta[e.id]) {
      delete S.billing.ledgerMeta[e.id];
      enqueue({ type: 'deleteBillingLedgerMeta', id: e.id, entryId: e.id });
    }
  }
  enqueue({ type: 'deleteInstallment', id });
}

export function payoffInstallment(id, patch = {}) {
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

export function generateInstallmentEntries() {
  if (isReadOnly() || !S.cfg) return 0;
  const v = view();
  if (!v.installmentsSupported || !v.plans.length) return 0;
  const today = todayStr();
  const thisMonth = monthKeyOf(today);
  let n = 0;
  for (const p of v.plans) {
    const cd = cardClosing(v, p.account);
    const nowKey = inst.cycleKeyOf(today, cd);
    const expected = inst.expectedEntries(p, cd, nowKey, today);
    const own = [];
    for (const mk of v.months) for (const e of v.by[mk].entries) if (e.instPlan === p.id) own.push(e);
    for (const id of inst.staleEntryIds(p, cd, nowKey, today, own)) {
      const se = own.find((e) => e.id === id);
      const { card, statementKey } = resolveExistingEntryBilling(se, S.billing.ledgerMeta[id] || null);
      if (card && statementKey && isStatementLocked(card.id, statementKey)) continue;
      enqueue({ type: 'delete', id });
      if (S.billing.ledgerMeta[id]) {
        delete S.billing.ledgerMeta[id];
        enqueue({ type: 'deleteBillingLedgerMeta', id, entryId: id });
      }
      n++;
    }
    for (const x of expected) {
      if (monthKeyOf(x.date) > thisMonth) continue;
      const { id, ...data } = x;
      const have = findEntry(v, id);
      const newCard = findCardForAccount(data.account, S.billing);
      const newKey = newCard ? billing.statementFor(data.date, newCard, S.billing.statements).key : '';
      if (!have) {
        if (newCard && newKey && isStatementLocked(newCard.id, newKey)) continue;
        S.queue.push({ type: 'add', id, opId: uid(), ts: Date.now(), data: clean(data) });
        n++;
        continue;
      }
      if (have.amount !== data.amount || have.date !== data.date || have.description !== data.description || effectiveAccountName(have.account).toLowerCase() !== effectiveAccountName(data.account).toLowerCase()) {
        const prevMeta = S.billing.ledgerMeta[id] || null;
        const { card: oc, statementKey: ok } = resolveExistingEntryBilling(have, prevMeta);
        if ((oc && ok && isStatementLocked(oc.id, ok)) || (newCard && newKey && isStatementLocked(newCard.id, newKey))) continue;
        enqueue({ type: 'update', id, data: clean({ ...data, location: have.location, seller: have.seller }) });
        if (newCard && prevMeta && !prevMeta.manualStatementOverride && (prevMeta.transactionDate !== data.date || prevMeta.statementKey !== newKey || prevMeta.cardId !== newCard.id)) {
          attachBillingMetaForEntry(id, data, {
            ...prevMeta,
            cardId: newCard.id,
            transactionDate: data.date,
            statementKey: newKey,
            manualStatementOverride: false,
            skipLockCheck: true,
          });
        }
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
    if (NON_ENTRY_OPS.has(o.type)) continue;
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
    const e = { ...e0, account: resolveAccountName(accounts, e0.account) || defAcc };
    const cv = e.type === 'Expense' && convertedBy.get(id);
    if (cv) e.converted = cv;
    const pl = inst.planOfEntryId(id);
    if (pl) e.instPlan = pl;
    map.set(id, e);
  }
  const by = {};
  const keys = new Set(S.snap.months);
  for (const e of map.values()) {
    const mk = monthKeyOf(e.date);
    keys.add(mk);
    (by[mk] = by[mk] || { key: mk, entries: [] }).entries.push(e);
  }
  const sorted = [...keys].sort();
  const serverFirst = [...S.snap.months].sort()[0];
  const months = {};
  let prev = null;
  const bLedgerMeta = (activeBilling() && activeBilling().ledgerMeta) || {};
  sorted.forEach((mk) => {
    const m = by[mk] || { key: mk, entries: [] };
    m.entries.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const t = inst.monthTotals(m.entries, plansById, { accounts, ledgerMeta: bLedgerMeta });
    m.spent = t.spent;
    m.income = t.income;
    m.realIncome = t.realIncome;
    m.cardPayments = t.cardPayments;
    m.refunds = t.refunds;
    m.outflow = t.outflow;
    m.start = prev === null ? (serverFirst && mk >= serverFirst ? S.snap.firstStart : 0) : prev;
    m.available = round2(m.start - m.outflow + m.income);
    prev = m.available;
    months[mk] = m;
  });
  cache = {
    months: sorted,
    by: months,
    categories: mergedCategories(),
    accounts,
    pending,
    accountsSupported: S.snap.accounts.length > 0 || !S.lastSync,
    subs: mergedSubs(),
    subsSupported: Array.isArray(S.snap.subscriptions) || !S.lastSync,
    plans,
    installmentsSupported: Array.isArray(S.snap.installments) || !S.lastSync,
    schemaVersion: S.schemaVersion,
    readOnlySchema: S.readOnlySchema,
  };
  return cache;
}

// ---- billing inputs, summaries, management & migration -----------------------

export function buildBillingInputs(cardIdOrObj, asOfDate = null) {
  const b = activeBilling();
  const cards = b.cards || [];
  const cardById = new Map(cards.map((c) => [c.id, c]));
  const cardByAccName = new Map(cards.map((c) => [String(c.accountName || c.name || '').toLowerCase(), c]));
  let card = null;
  if (typeof cardIdOrObj === 'string') {
    card = cardById.get(cardIdOrObj) || cardByAccName.get(cardIdOrObj.toLowerCase()) || null;
  } else if (cardIdOrObj && typeof cardIdOrObj === 'object') {
    card = cardById.get(cardIdOrObj.id) || cardByAccName.get(String(cardIdOrObj.accountName || cardIdOrObj.name || '').toLowerCase()) || null;
  } else {
    card = cards[0] || null;
  }
  if (!card) return null;

  const v = view();
  const today = billing.isValidIsoDate(asOfDate) ? asOfDate : billing.cairoTodayStr(asOfDate);
  const installmentPlans = [];
  for (const p of (v.plans || [])) {
    const resolvedAcc = effectiveAccountName(p.account);
    const pCard = cardByAccName.get(resolvedAcc.toLowerCase());
    if (!pCard || pCard.id !== card.id) continue;
    const pm = inst.planMath(p);
    const schedulePiasters = pm.ok
      ? pm.schedule.map((s) => ({
          n: s.n,
          amount: billing.toPiasters(s.amount),
          principal: billing.toPiasters(s.principal),
          interest: billing.toPiasters(s.interest),
          balance: billing.toPiasters(s.balance),
        }))
      : [];
    installmentPlans.push({
      ...p,
      account: resolvedAcc,
      cardId: card.id,
      principalPiasters: billing.toPiasters(p.principal),
      monthlyPiasters: billing.toPiasters(p.monthly || 0),
      schedulePiasters,
    });
  }

  const transactions = [];
  const liveIds = new Set();
  for (const mk of v.months) {
    for (const e of v.by[mk].entries) {
      liveIds.add(e.id);
      // RM1: resolve card from live e.account first; ignore stale meta.cardId if moved off-card.
      const resolvedCard = cardByAccName.get(String(e.account || '').toLowerCase()) || null;
      if (!resolvedCard || resolvedCard.id !== card.id) continue;
      const meta = b.ledgerMeta[e.id] || null;
      const movedCard = Boolean(meta && meta.cardId && meta.cardId !== resolvedCard.id);
      const txDate = (meta && !movedCard && billing.isValidIsoDate(meta.transactionDate)) ? meta.transactionDate : e.date;
      const txType = (meta && meta.txType) ? meta.txType : defaultTxTypeForEntry(e.id, e);
      const statementKey = (meta && !movedCard && billing.isValidStatementKey(meta.statementKey))
        ? meta.statementKey
        : billing.statementFor(txDate, card, b.statements).key;
      const amountPiasters = billing.toPiasters(e.amount);
      transactions.push({
        id: e.id,
        entryId: e.id,
        cardId: card.id,
        txType,
        status: (meta && meta.status) || 'confirmed',
        statementKey,
        transactionDate: txDate,
        date: e.date,
        postingDate: (meta && meta.postingDate) || '',
        effectiveDate: (meta && meta.effectiveDate) || (txType === 'payment' ? txDate : ''),
        feeType: (meta && meta.feeType) || '',
        linkedTxId: (meta && meta.linkedTxId) || '',
        needsReview: Boolean(meta && meta.needsReview),
        manualStatementOverride: Boolean(meta && !movedCard && meta.manualStatementOverride),
        notes: (meta && meta.notes) || '',
        templateId: (meta && meta.templateId) || '',
        description: e.description || '',
        amount: e.amount,
        amountPiasters,
        type: e.type,
        category: e.category,
        sub: e.sub,
        account: e.account,
        converted: Boolean(e.converted),
        convertedToPlanId: e.converted || '',
      });
    }
  }

  // Generate display-only predicted fees for the current open cycle (never mutates stored entries).
  const openKey = billing.statementFor(today, card, b.statements).key;
  const effectiveOpenKey = card.seedStatementKey && openKey <= card.seedStatementKey
    ? billing.addMonthsKey(card.seedStatementKey, 1)
    : openKey;
  const templates = (b.feeTemplates || []).filter((t) => !t.cardId || t.cardId === card.id);
  const predicted = billing.generatePredictedFees({
    card,
    templates,
    statementKey: effectiveOpenKey,
    existingEntries: transactions,
  });
  for (const pf of predicted) {
    if (!liveIds.has(pf.id)) transactions.push(pf);
  }

  const linkedAcc = (v.accounts || []).find((a) => cardMatchesAccount(card, a.name)) || null;
  const legacyAnchor = !card.seedStatementKey
    && linkedAcc
    && linkedAcc.balanceAnchor !== null
    && linkedAcc.balanceAnchor !== undefined
    && linkedAcc.balanceAnchor !== ''
    && billing.isValidIsoDate(linkedAcc.balanceAnchorDate)
    ? { amountPiasters: billing.toPiasters(linkedAcc.balanceAnchor), date: linkedAcc.balanceAnchorDate }
    : null;

  return {
    card,
    transactions,
    installmentPlans,
    statementMeta: b.statements,
    asOfDate: today,
    legacyAnchor,
  };
}

export function getBillingSummary(cardIdOrObj, asOfDate = null) {
  const inputs = buildBillingInputs(cardIdOrObj, asOfDate);
  if (!inputs) return null;
  return billing.computeCardBilling(inputs);
}

export function getAllCardsBilling(asOfDate = null) {
  const b = activeBilling();
  return (b.cards || []).map((c) => getBillingSummary(c.id, asOfDate)).filter(Boolean);
}

export function billingView(asOfDate = null) {
  const b = activeBilling();
  const cards = b.cards || [];
  const summaries = [];
  const byCardId = {};
  const byAccountName = {};
  let totalOwed = 0;
  let closedUnpaidTotal = 0;
  let currentCycleNet = 0;
  let remainingEppBalance = 0;
  let availableCreditSum = 0;
  let hasAvailableCredit = false;
  let creditLimitSum = 0;
  let hasActiveCashAdvance = false;
  let estimatedCashAdvanceInterestPiasters = 0;
  let needsReviewCount = 0;
  const reminders = [];

  for (const c of cards) {
    const sum = getBillingSummary(c.id, asOfDate);
    if (!sum) continue;
    summaries.push(sum);
    byCardId[c.id] = sum;
    byAccountName[String(c.accountName || c.name || '').toLowerCase()] = sum;
    totalOwed += sum.totalOwed;
    closedUnpaidTotal += sum.closedUnpaidTotal;
    currentCycleNet += sum.currentCycleNet;
    remainingEppBalance += sum.remainingEppBalance;
    if (c.creditLimit > 0 && sum.availableCredit !== null) {
      hasAvailableCredit = true;
      availableCreditSum += sum.availableCredit;
      creditLimitSum += c.creditLimit;
    }
    if (sum.hasActiveCashAdvance) hasActiveCashAdvance = true;
    estimatedCashAdvanceInterestPiasters += sum.estimatedCashAdvanceInterestPiasters || 0;
    needsReviewCount += (sum.needsReviewIds || []).length;
    reminders.push(...(sum.reminders || []));
  }

  return {
    active: (Number(S.schemaVersion) >= 2 || Number(S.remoteSchemaVersion) >= 2) && cards.length > 0,
    schemaVersion: Number(S.schemaVersion) || 1,
    remoteSchemaVersion: Number(S.remoteSchemaVersion) || 1,
    cards,
    summaries,
    byCardId,
    byAccountName,
    feeTemplates: b.feeTemplates || [],
    statements: b.statements || {},
    ledgerMeta: b.ledgerMeta || {},
    lastReviewUndo: isViewer() ? null : (S.lastReviewUndo || null),
    combined: {
      totalOwed,
      closedUnpaidTotal,
      currentCycleNet,
      remainingEppBalance,
      availableCredit: hasAvailableCredit ? availableCreditSum : null,
      creditLimit: hasAvailableCredit ? creditLimitSum : null,
      hasActiveCashAdvance,
      estimatedCashAdvanceInterestPiasters,
      needsReviewCount,
      reminders,
    },
  };
}

export function saveBillingCard(cardInput) {
  guard();
  const existing = cardInput && cardInput.id
    ? S.billing.cards.find((c) => c.id === cardInput.id)
    : null;
  const card = existing ? billing.updateCardConfig(existing, cardInput) : billing.createCardConfig(cardInput);
  const idx = S.billing.cards.findIndex((c) => c.id === card.id);
  if (idx >= 0) S.billing.cards[idx] = card;
  else S.billing.cards.push(card);
  enqueue({ type: 'setPref', id: 'pref-billingCards', key: 'billingCards', value: safeClone(S.billing.cards, []) });
  return card;
}

function primaryDueDateOf(sum) {
  if (!sum) return '';
  const closed = sum.closedStatements || [];
  const firstUnpaid = closed.find((s) => Math.max(0, s.totalDue - s.paidAmount) > 0);
  if (firstUnpaid) return firstUnpaid.effectivePayByDate || firstUnpaid.dueDate || '';
  const lastClosed = closed[closed.length - 1];
  if (lastClosed) return lastClosed.effectivePayByDate || lastClosed.dueDate || '';
  const cur = sum.currentStatement;
  return (cur && (cur.effectivePayByDate || cur.dueDate)) || '';
}

export function previewCardRulesChange(cardId, nextRules = null, asOfDate = null, opts = {}) {
  const b = activeBilling();
  const cards = b.cards || [];
  const card = cards.find((c) => c.id === cardId);
  if (!card) throw new Error(`Card ${cardId} not found.`);
  const patchedCard = nextRules ? billing.updateCardConfig(card, nextRules) : billing.normalizeCardConfig(card);
  const today = billing.isValidIsoDate(asOfDate) ? asOfDate : billing.cairoTodayStr(asOfDate);
  const dueDayChanged = patchedCard.dueDay !== card.dueDay || patchedCard.dueMonthOffset !== card.dueMonthOffset;
  const cutoffChanged = patchedCard.cutoffDay !== card.cutoffDay;

  const isKeyLockedOrSeeded = (key) => {
    if (!key) return false;
    const ov = b.statements[`${card.id}:${key}`] || b.statements[key];
    return Boolean((ov && ov.locked) || (card.seedStatementKey && key <= card.seedStatementKey));
  };

  const beforeInputs = buildBillingInputs(card.id, today);
  const before = billing.computeCardBilling(beforeInputs);
  const oldLegacyAnchor = beforeInputs.legacyAnchor || null;
  let afterLegacyAnchor = oldLegacyAnchor;
  if (opts && Object.prototype.hasOwnProperty.call(opts, 'nextLegacyAnchor')) {
    const rawAnc = opts.nextLegacyAnchor;
    if (
      rawAnc &&
      typeof rawAnc === 'object' &&
      rawAnc.amountPiasters !== null &&
      rawAnc.amountPiasters !== undefined &&
      Number.isFinite(Number(rawAnc.amountPiasters)) &&
      billing.isValidIsoDate(rawAnc.date)
    ) {
      afterLegacyAnchor = {
        amountPiasters: Math.round(Number(rawAnc.amountPiasters)),
        date: rawAnc.date,
      };
    } else {
      afterLegacyAnchor = null;
    }
  }
  const anchorChanged =
    (oldLegacyAnchor ? oldLegacyAnchor.amountPiasters : null) !== (afterLegacyAnchor ? afterLegacyAnchor.amountPiasters : null) ||
    (oldLegacyAnchor ? oldLegacyAnchor.date : '') !== (afterLegacyAnchor ? afterLegacyAnchor.date : '');

  const cardByAccName = new Map(cards.map((c) => [String(c.accountName || c.name || '').toLowerCase(), c]));
  const v = view();

  const moves = [];
  let skippedManual = 0;
  let skippedLocked = 0;

  for (const mk of v.months) {
    for (const e of v.by[mk].entries) {
      const resolvedCard = cardByAccName.get(String(e.account || '').toLowerCase()) || null;
      if (!resolvedCard || resolvedCard.id !== card.id) continue;
      const meta = b.ledgerMeta[e.id];
      if (!meta || (meta.cardId && meta.cardId !== card.id)) continue;
      const txType = meta.txType || defaultTxTypeForEntry(e.id, e);
      if (txType === 'payment' && !meta.needsReview) continue;

      const rawTx = billing.isValidIsoDate(meta.transactionDate) ? meta.transactionDate : e.date;
      const txDate = billing.isValidIsoDate(rawTx) ? rawTx : billing.cairoTodayStr(rawTx);
      const oldKey = billing.isValidStatementKey(meta.statementKey)
        ? meta.statementKey
        : billing.statementFor(txDate, card, b.statements).key;
      const newKey = billing.statementFor(txDate, patchedCard, b.statements).key;
      if (newKey === oldKey) continue;

      if (meta.manualStatementOverride === true) {
        skippedManual++;
        continue;
      }
      if (
        isKeyLockedOrSeeded(oldKey) ||
        isKeyLockedOrSeeded(newKey) ||
        Boolean(card.seedDate && txDate <= card.seedDate)
      ) {
        skippedLocked++;
        continue;
      }

      moves.push({
        entryId: e.id,
        oldKey,
        newKey,
        txDate,
        description: e.description || '',
        txType,
        amountPiasters: billing.toPiasters(e.amount),
        nextMeta: normalizeMetaRow(e.id, {
          ...meta,
          cardId: card.id,
          statementKey: newKey,
          transactionDate: txDate,
        }),
      });
    }
  }

  const groupMap = new Map();
  for (const m of moves) {
    const gKey = `${m.oldKey}->${m.newKey}`;
    if (!groupMap.has(gKey)) {
      groupMap.set(gKey, {
        fromKey: m.oldKey,
        toKey: m.newKey,
        count: 0,
        amountPiasters: 0,
        entries: [],
      });
    }
    const g = groupMap.get(gKey);
    g.count++;
    g.amountPiasters += m.amountPiasters;
    g.entries.push(m);
  }
  const groupedMoves = [...groupMap.values()].sort((a, b2) => {
    if (b2.fromKey !== a.fromKey) return b2.fromKey.localeCompare(a.fromKey);
    return b2.toKey.localeCompare(a.toKey);
  });

  const afterStatements = { ...b.statements };
  const statementUpdates = [];
  if (dueDayChanged) {
    for (const st of Object.values(b.statements)) {
      if (!st || st.cardId !== card.id || !st.key || st.key === card.seedStatementKey) continue;
      if (!billing.isValidIsoDate(st.effectivePayByDate)) continue;
      const oldNom = billing.statementPeriod(st.key, card).dueDate;
      const newNom = billing.statementPeriod(st.key, patchedCard).dueDate;
      if (st.effectivePayByDate === oldNom && newNom !== oldNom) {
        const nextStmt = { ...st, effectivePayByDate: newNom };
        afterStatements[`${card.id}:${st.key}`] = nextStmt;
        statementUpdates.push({
          cardId: card.id,
          key: st.key,
          oldEffectivePayByDate: st.effectivePayByDate,
          newEffectivePayByDate: newNom,
          nextStmt,
        });
      }
    }
  }

  const movedMetaById = new Map(moves.map((m) => [m.entryId, m.nextMeta]));
  const liveIds = new Set();
  const afterTransactions = beforeInputs.transactions
    .filter((t) => !(t.txType === 'fee' && t.status === 'predicted'))
    .map((t) => {
      liveIds.add(t.id);
      if (movedMetaById.has(t.id)) {
        return { ...t, statementKey: movedMetaById.get(t.id).statementKey };
      }
      const meta = b.ledgerMeta[t.id];
      if (!meta || (meta.cardId && meta.cardId !== card.id)) {
        return { ...t, statementKey: billing.statementFor(t.transactionDate || t.date, patchedCard, afterStatements).key };
      }
      return t;
    });

  const openKeyAfter = billing.statementFor(today, patchedCard, afterStatements).key;
  const effectiveOpenKeyAfter = patchedCard.seedStatementKey && openKeyAfter <= patchedCard.seedStatementKey
    ? billing.addMonthsKey(patchedCard.seedStatementKey, 1)
    : openKeyAfter;
  const templates = (b.feeTemplates || []).filter((t) => !t.cardId || t.cardId === patchedCard.id);
  const predictedAfter = billing.generatePredictedFees({
    card: patchedCard,
    templates,
    statementKey: effectiveOpenKeyAfter,
    existingEntries: afterTransactions,
  });
  for (const pf of predictedAfter) {
    if (!liveIds.has(pf.id)) afterTransactions.push(pf);
  }

  const after = billing.computeCardBilling({
    card: patchedCard,
    transactions: afterTransactions,
    installmentPlans: beforeInputs.installmentPlans,
    statementMeta: afterStatements,
    asOfDate: today,
    legacyAnchor: afterLegacyAnchor,
  });

  const beforeStmtMap = new Map((before.statements || []).map((s) => [s.key, s]));
  const afterStmtMap = new Map((after.statements || []).map((s) => [s.key, s]));
  const allStmtKeys = [...new Set([...beforeStmtMap.keys(), ...afterStmtMap.keys()])].sort((a, b2) => b2.localeCompare(a));
  const affectedStatements = [];
  for (const key of allStmtKeys) {
    const bStmt = beforeStmtMap.get(key) || null;
    const aStmt = afterStmtMap.get(key) || null;
    const oldTotalDue = bStmt ? (bStmt.totalDue || 0) : 0;
    const newTotalDue = aStmt ? (aStmt.totalDue || 0) : 0;
    const oldPaid = bStmt ? (bStmt.paidAmount || 0) : 0;
    const newPaid = aStmt ? (aStmt.paidAmount || 0) : 0;
    const oldUnpaid = bStmt ? Math.max(0, oldTotalDue - oldPaid) : 0;
    const newUnpaid = aStmt ? Math.max(0, newTotalDue - newPaid) : 0;
    if (oldTotalDue !== newTotalDue || oldUnpaid !== newUnpaid || oldPaid !== newPaid) {
      const wasClosed = Boolean(bStmt && !bStmt.isOpen);
      const wasPaid = Boolean(bStmt && !bStmt.isOpen && oldUnpaid <= 0);
      affectedStatements.push({
        key,
        wasClosed,
        wasPaid,
        isOpen: Boolean(aStmt ? aStmt.isOpen : bStmt?.isOpen),
        oldTotalDue,
        newTotalDue,
        deltaTotalDue: newTotalDue - oldTotalDue,
        oldUnpaid,
        newUnpaid,
      });
    }
  }
  const rewritesHistoricalStatements = affectedStatements.some((s) => s.wasClosed);
  const rewritesPaidStatements = affectedStatements.some((s) => s.wasPaid);

  return {
    cardId: card.id,
    movedCount: moves.length,
    skippedManual,
    skippedLocked,
    groupedMoves,
    moves,
    statementUpdates,
    oldDueNext: before.closedUnpaidTotal,
    newDueNext: after.closedUnpaidTotal,
    oldCurrentCycle: before.currentCycleNet,
    newCurrentCycle: after.currentCycleNet,
    oldTotalOwed: before.totalOwed,
    newTotalOwed: after.totalOwed,
    oldDueDate: primaryDueDateOf(before),
    newDueDate: primaryDueDateOf(after),
    dueDayChanged,
    cutoffChanged,
    anchorChanged,
    oldLegacyAnchor,
    newLegacyAnchor: afterLegacyAnchor,
    affectedStatements,
    rewritesHistoricalStatements,
    rewritesPaidStatements,
    before,
    after,
    hasImpact:
      moves.length > 0 ||
      dueDayChanged ||
      anchorChanged ||
      affectedStatements.length > 0 ||
      before.closedUnpaidTotal !== after.closedUnpaidTotal ||
      before.currentCycleNet !== after.currentCycleNet ||
      before.totalOwed !== after.totalOwed,
  };
}

export function detectCardCutoffMismatches(cardId, asOfDate = null) {
  return previewCardRulesChange(cardId, null, asOfDate);
}

export function applyCardRulesChange(cardId, nextRules = null, { reassignStatements = true, asOfDate = null } = {}) {
  guard();
  if (!(S.cfg && S.cfg.demo) && !(Number(S.scriptVersion) >= 20)) {
    const err = new Error('Update Google Sheet script to v20 first');
    err.code = 'SCRIPT_UPDATE_REQUIRED';
    throw err;
  }
  const idx = S.billing.cards.findIndex((c) => c.id === cardId);
  if (idx < 0) throw new Error(`Card ${cardId} not found.`);
  const preview = previewCardRulesChange(cardId, nextRules, asOfDate);
  const existing = S.billing.cards[idx];
  const updatedCard = nextRules ? billing.updateCardConfig(existing, nextRules) : billing.normalizeCardConfig(existing);

  S.billing.cards[idx] = updatedCard;
  enqueue({ type: 'setPref', id: 'pref-billingCards', key: 'billingCards', value: safeClone(S.billing.cards, []) });

  for (const su of preview.statementUpdates) {
    const mapKey = `${su.cardId}:${su.key}`;
    S.billing.statements[mapKey] = su.nextStmt;
    enqueue({ type: 'saveBillingStatement', id: mapKey, cardId: su.cardId, key: su.key, data: su.nextStmt });
  }

  let reassignedCount = 0;
  if (reassignStatements && preview.moves.length) {
    const batchRows = preview.moves.map((m) => m.nextMeta);
    for (const row of batchRows) {
      S.billing.ledgerMeta[row.entryId] = row;
    }
    for (let i = 0; i < batchRows.length; i += 200) {
      enqueue({
        type: 'saveBillingLedgerMetaBatch',
        id: `batch-rules-${cardId}-${i}-${uid()}`,
        items: batchRows.slice(i, i + 200),
      });
    }
    reassignedCount = batchRows.length;
  }

  return { card: updatedCard, preview, reassignedCount };
}

export function saveRecurringFeeTemplate(tpl) {
  guard();
  const id = (tpl && tpl.id) ? String(tpl.id) : uid();
  const row = {
    id,
    cardId: String((tpl && tpl.cardId) || ''),
    name: String((tpl && tpl.name) || '').trim(),
    feeType: String((tpl && (tpl.feeType || tpl.type)) || 'other'),
    type: String((tpl && (tpl.feeType || tpl.type)) || 'other'),
    amountPiasters: tpl && tpl.amountPiasters !== undefined ? Math.round(Number(tpl.amountPiasters) || 0) : billing.toPiasters(tpl ? tpl.amount : 0),
    dayOfMonth: Math.min(31, Math.max(1, Math.round(Number(tpl && tpl.dayOfMonth) || 8))),
    enabled: tpl ? tpl.enabled !== false : true,
    note: String((tpl && tpl.note) || ''),
  };
  const idx = S.billing.feeTemplates.findIndex((x) => x.id === id);
  if (idx >= 0) S.billing.feeTemplates[idx] = row;
  else S.billing.feeTemplates.push(row);
  enqueue({ type: 'setPref', id: 'pref-recurringFeeTemplates', key: 'recurringFeeTemplates', value: safeClone(S.billing.feeTemplates, []) });
  return row;
}

export function deleteRecurringFeeTemplate(id) {
  guard();
  S.billing.feeTemplates = S.billing.feeTemplates.filter((x) => x.id !== id);
  enqueue({ type: 'setPref', id: 'pref-recurringFeeTemplates', key: 'recurringFeeTemplates', value: safeClone(S.billing.feeTemplates, []) });
}

export function saveStatementMeta(cardId, key, patch = {}) {
  guard();
  if (!cardId || !billing.isValidStatementKey(key)) throw new Error('Invalid cardId or statement key.');
  const mapKey = `${cardId}:${key}`;
  const prev = S.billing.statements[mapKey] || {
    cardId,
    key,
    effectivePayByDate: '',
    bankTotalDue: null,
    locked: false,
    needsReconciliation: false,
    reconciledAt: '',
    notes: '',
  };
  const next = {
    ...prev,
    ...patch,
    cardId,
    key,
    bankTotalDue: patch.bankTotalDue === undefined
      ? prev.bankTotalDue
      : (patch.bankTotalDue === null || patch.bankTotalDue === '' ? null : Math.round(Number(patch.bankTotalDue))),
  };
  S.billing.statements[mapKey] = next;
  enqueue({ type: 'saveBillingStatement', id: mapKey, cardId, key, data: next });
  return next;
}

export function reconcileStatement(cardId, key, { bankTotalDue, effectivePayByDate, lock = true, notes = '' } = {}) {
  return saveStatementMeta(cardId, key, {
    bankTotalDue: bankTotalDue === '' || bankTotalDue === undefined ? null : bankTotalDue,
    ...(effectivePayByDate !== undefined ? { effectivePayByDate } : {}),
    locked: Boolean(lock),
    needsReconciliation: false,
    reconciledAt: billing.cairoTodayStr(),
    ...(notes !== undefined ? { notes } : {}),
  });
}

export function reopenStatement(cardId, key) {
  guard();
  const card = S.billing.cards.find((c) => c.id === cardId);
  if (card && card.seedStatementKey && key <= card.seedStatementKey) {
    throw new Error('Seed statement cannot be reopened directly; adjust Stage B seed setup in Settings.');
  }
  return saveStatementMeta(cardId, key, { locked: false, needsReconciliation: true });
}

function resolveReviewPatch(e, oldMeta, card, resolution = {}) {
  const res = resolution || {};
  const oldTxType = (oldMeta && oldMeta.txType) || (e.type === 'Income' ? 'refund' : 'purchase');
  const txType = res.txType || oldTxType;
  const oldTxDate = (oldMeta && billing.isValidIsoDate(oldMeta.transactionDate))
    ? oldMeta.transactionDate
    : e.date;
  const explicitTxDate = billing.isValidIsoDate(res.transactionDate) ? res.transactionDate : '';
  const nextTxDate = explicitTxDate || oldTxDate;
  const explicitEffDate = billing.isValidIsoDate(res.effectiveDate) ? res.effectiveDate : '';
  const nextEffDate = txType === 'payment'
    ? (explicitEffDate || explicitTxDate || (oldMeta && billing.isValidIsoDate(oldMeta.effectiveDate) ? oldMeta.effectiveDate : nextTxDate))
    : (explicitEffDate || '');
  const dateForStatement = txType === 'payment' ? nextEffDate : nextTxDate;
  const computedKey = billing.statementFor(dateForStatement, card, S.billing.statements).key;
  const oldKey = (oldMeta && billing.isValidStatementKey(oldMeta.statementKey))
    ? oldMeta.statementKey
    : billing.statementFor(oldTxDate, card, S.billing.statements).key;
  const explicitKey = (res.statementKey && billing.isValidStatementKey(res.statementKey))
    ? res.statementKey
    : '';

  let stmtKey;
  let keepManual;
  if (res.moveToPreviousStatement) {
    stmtKey = billing.addMonthsKey(oldKey || computedKey, -1);
    keepManual = true;
  } else if (res.moveToNextStatement) {
    stmtKey = billing.addMonthsKey(oldKey || computedKey, 1);
    keepManual = true;
  } else if (explicitKey) {
    stmtKey = explicitKey;
    keepManual = res.manualStatementOverride === false
      ? false
      : Boolean(res.manualStatementOverride === true || explicitKey !== computedKey);
  } else if (txType === 'payment') {
    // Reclassifying as payment always aligns statementKey with effectiveDate unless explicitly overridden.
    stmtKey = computedKey;
    keepManual = false;
  } else if (explicitTxDate) {
    // Editing transaction date recomputes statementKey from the edited date.
    stmtKey = computedKey;
    keepManual = false;
  } else if (res.manualStatementOverride === false) {
    stmtKey = computedKey;
    keepManual = false;
  } else {
    stmtKey = oldKey || computedKey;
    keepManual = Boolean(oldMeta && oldMeta.manualStatementOverride === true);
  }

  const hasExplicitAmount = res.amount !== undefined && res.amount !== null && res.amount !== ''
    && Number.isFinite(Number(res.amount)) && Number(res.amount) >= 0;
  const nextAmountPiasters = hasExplicitAmount ? billing.toPiasters(res.amount) : null;
  const nextNeedsReview = typeof res.needsReview === 'boolean' ? res.needsReview : false;

  return {
    oldKey,
    oldTxType,
    oldTxDate,
    txType,
    nextTxDate,
    nextEffDate,
    nextAmountPiasters,
    stmtKey,
    computedKey,
    manualStatementOverride: keepManual,
    needsReview: nextNeedsReview,
    updateEntryDate: Boolean(explicitTxDate && explicitTxDate !== e.date && res.updateEntryDate !== false),
  };
}

export function confirmReviewItem(entryId, resolution = {}) {
  guard();
  const v = view();
  const e = findEntry(v, entryId);
  if (!e) throw new Error(`Entry ${entryId} not found.`);
  const oldMeta = S.billing.ledgerMeta[entryId] || null;
  const { card } = resolveExistingEntryBilling(e, oldMeta);
  if (!card) throw new Error('Entry does not belong to a billing card.');
  const patch = resolveReviewPatch(e, oldMeta, card, resolution);
  assertStatementUnlocked(card.id, patch.stmtKey);
  if (patch.oldKey && patch.oldKey !== patch.stmtKey) {
    assertStatementUnlocked(card.id, patch.oldKey);
  }
  const metaOpts = {
    ...(oldMeta || {}),
    cardId: card.id,
    txType: patch.txType,
    statementKey: patch.stmtKey,
    transactionDate: patch.nextTxDate,
    effectiveDate: patch.nextEffDate,
    manualStatementOverride: patch.manualStatementOverride,
    needsReview: patch.needsReview,
    skipLockCheck: true,
  };
  if (patch.updateEntryDate) {
    updateEntry(entryId, { ...e, date: patch.nextTxDate }, {
      txType: patch.txType,
      statementKey: patch.stmtKey,
      transactionDate: patch.nextTxDate,
      effectiveDate: patch.nextEffDate,
      manualStatementOverride: patch.manualStatementOverride,
      needsReview: patch.needsReview,
    });
    return S.billing.ledgerMeta[entryId];
  }
  return attachBillingMetaForEntry(entryId, e, metaOpts);
}

export function previewReviewResolutions(resolutionsById = {}, asOfDate = null) {
  const b = activeBilling();
  const v = view();
  const today = billing.isValidIsoDate(asOfDate) ? asOfDate : billing.cairoTodayStr();
  const pairs = Object.entries(resolutionsById || {}).filter(([, r]) => r && typeof r === 'object');
  const byCard = new Map();
  const items = [];
  const lockedItems = [];

  for (const [entryId, resolution] of pairs) {
    const e = findEntry(v, entryId);
    if (!e) continue;
    const oldMeta = b.ledgerMeta[entryId] || null;
    const { card } = resolveExistingEntryBilling(e, oldMeta);
    if (!card) continue;
    const patch = resolveReviewPatch(e, oldMeta, card, resolution);
    const checkLockedKey = (k) => {
      if (!k) return null;
      if (card.seedStatementKey && k <= card.seedStatementKey) return { key: k, isSeed: true };
      const st = b.statements[`${card.id}:${k}`];
      if (st && st.locked) return { key: k, isSeed: false };
      return null;
    };
    const lockHit = checkLockedKey(patch.stmtKey) || (patch.oldKey !== patch.stmtKey ? checkLockedKey(patch.oldKey) : null);
    if (lockHit) {
      lockedItems.push({ entryId, cardId: card.id, cardName: card.name || card.accountName, statementKey: lockHit.key, isSeed: lockHit.isSeed });
    }
    const itemInfo = {
      entryId,
      cardId: card.id,
      cardName: card.name || card.accountName,
      description: e.description || e.seller || '',
      amountPiasters: patch.nextAmountPiasters !== null ? patch.nextAmountPiasters : billing.toPiasters(e.amount),
      oldTxType: patch.oldTxType,
      nextTxType: patch.txType,
      oldStatementKey: patch.oldKey,
      nextStatementKey: patch.stmtKey,
      oldDate: patch.oldTxDate,
      nextDate: patch.nextTxDate,
      effectiveDate: patch.nextEffDate,
      manualStatementOverride: patch.manualStatementOverride,
      lockedKey: lockHit ? lockHit.key : null,
      isSeedLocked: Boolean(lockHit && lockHit.isSeed),
    };
    items.push(itemInfo);
    if (!byCard.has(card.id)) byCard.set(card.id, { card, patches: new Map() });
    byCard.get(card.id).patches.set(entryId, patch);
  }

  const cardsOut = [];
  let beforeDueNext = 0;
  let afterDueNext = 0;
  let beforeStmtTotal = 0;
  let afterStmtTotal = 0;
  let beforeOpen = 0;
  let afterOpen = 0;
  let beforeTotalOwed = 0;
  let afterTotalOwed = 0;

  for (const { card, patches } of byCard.values()) {
    const beforeInputs = buildBillingInputs(card, today, b);
    const beforeSum = billing.computeCardBilling({
      card,
      transactions: beforeInputs.transactions,
      installmentPlans: beforeInputs.installmentPlans,
      statementMeta: beforeInputs.statementMeta,
      asOfDate: today,
      legacyAnchor: beforeInputs.legacyAnchor,
    });
    const afterTxs = beforeInputs.transactions.map((t) => {
      const p = patches.get(t.id);
      if (!p) return t;
      return {
        ...t,
        ...(p.nextAmountPiasters !== null ? {
          amountPiasters: p.nextAmountPiasters,
          amount: billing.fromPiasters(p.nextAmountPiasters),
        } : {}),
        date: p.updateEntryDate ? p.nextTxDate : t.date,
        transactionDate: p.nextTxDate,
        effectiveDate: p.nextEffDate || p.nextTxDate,
        txType: p.txType,
        statementKey: p.stmtKey,
        manualStatementOverride: p.manualStatementOverride,
        needsReview: p.needsReview,
      };
    });
    const afterSum = billing.computeCardBilling({
      card,
      transactions: afterTxs,
      installmentPlans: beforeInputs.installmentPlans,
      statementMeta: beforeInputs.statementMeta,
      asOfDate: today,
      legacyAnchor: beforeInputs.legacyAnchor,
    });

    const bStmtTot = beforeSum.dueNextDiagnostic ? beforeSum.dueNextDiagnostic.totalDueNextStatementsDue : 0;
    const aStmtTot = afterSum.dueNextDiagnostic ? afterSum.dueNextDiagnostic.totalDueNextStatementsDue : 0;
    const bPaid = beforeSum.dueNextDiagnostic ? beforeSum.dueNextDiagnostic.totalDueNextPaid : 0;
    const aPaid = afterSum.dueNextDiagnostic ? afterSum.dueNextDiagnostic.totalDueNextPaid : 0;

    beforeDueNext += beforeSum.closedUnpaidTotal;
    afterDueNext += afterSum.closedUnpaidTotal;
    beforeStmtTotal += bStmtTot;
    afterStmtTotal += aStmtTot;
    beforeOpen += beforeSum.currentCycleNet;
    afterOpen += afterSum.currentCycleNet;
    beforeTotalOwed += beforeSum.totalOwed;
    afterTotalOwed += afterSum.totalOwed;

    cardsOut.push({
      cardId: card.id,
      cardName: card.name || card.accountName,
      before: {
        dueNext: beforeSum.closedUnpaidTotal,
        statementTotalDue: bStmtTot,
        paidAmount: bPaid,
        currentCycleNet: beforeSum.currentCycleNet,
        totalOwed: beforeSum.totalOwed,
        availableCredit: beforeSum.availableCredit,
      },
      after: {
        dueNext: afterSum.closedUnpaidTotal,
        statementTotalDue: aStmtTot,
        paidAmount: aPaid,
        currentCycleNet: afterSum.currentCycleNet,
        totalOwed: afterSum.totalOwed,
        availableCredit: afterSum.availableCredit,
      },
      delta: {
        dueNext: afterSum.closedUnpaidTotal - beforeSum.closedUnpaidTotal,
        statementTotalDue: aStmtTot - bStmtTot,
        paidAmount: aPaid - bPaid,
        currentCycleNet: afterSum.currentCycleNet - beforeSum.currentCycleNet,
        totalOwed: afterSum.totalOwed - beforeSum.totalOwed,
      },
    });
  }

  return {
    asOfDate: today,
    count: items.length,
    items,
    lockedItems,
    cards: cardsOut,
    combined: {
      before: {
        dueNext: beforeDueNext,
        statementTotalDue: beforeStmtTotal,
        currentCycleNet: beforeOpen,
        totalOwed: beforeTotalOwed,
      },
      after: {
        dueNext: afterDueNext,
        statementTotalDue: afterStmtTotal,
        currentCycleNet: afterOpen,
        totalOwed: afterTotalOwed,
      },
      delta: {
        dueNext: afterDueNext - beforeDueNext,
        statementTotalDue: afterStmtTotal - beforeStmtTotal,
        currentCycleNet: afterOpen - beforeOpen,
        totalOwed: afterTotalOwed - beforeTotalOwed,
      },
    },
  };
}

export function previewReviewResolution(entryId, resolution = {}, asOfDate = null) {
  return previewReviewResolutions({ [entryId]: resolution }, asOfDate);
}

export function applyReviewResolutions(resolutionsById = {}) {
  guard();
  const v = view();
  const pairs = Object.entries(resolutionsById || {}).filter(([, r]) => r && typeof r === 'object');
  if (!pairs.length) return { appliedCount: 0, results: [], undoBatch: null };

  // Atomic lock pre-check across all staged items before mutating anything.
  const undoItems = [];
  for (const [entryId, resolution] of pairs) {
    const e = findEntry(v, entryId);
    if (!e) throw new Error(`Entry ${entryId} not found.`);
    const oldMeta = S.billing.ledgerMeta[entryId] || null;
    const { card, statementKey: resolvedOldKey } = resolveExistingEntryBilling(e, oldMeta);
    if (!card) throw new Error('Entry does not belong to a billing card.');
    const patch = resolveReviewPatch(e, oldMeta, card, resolution);
    assertStatementUnlocked(card.id, patch.stmtKey);
    if (patch.oldKey && patch.oldKey !== patch.stmtKey) {
      assertStatementUnlocked(card.id, patch.oldKey);
    }
    undoItems.push({
      entryId,
      cardId: card.id,
      hadMeta: Boolean(oldMeta),
      oldMeta: oldMeta ? { ...oldMeta } : null,
      oldDate: e.date,
      oldStatementKey: patch.oldKey || resolvedOldKey || '',
      appliedStatementKey: patch.stmtKey,
      oldTxType: patch.oldTxType,
      appliedTxType: patch.txType,
      description: e.description || e.seller || '',
      amountPiasters: billing.toPiasters(e.amount),
    });
  }

  const results = [];
  for (const [entryId, resolution] of pairs) {
    results.push(confirmReviewItem(entryId, resolution));
  }
  const undoBatch = {
    id: uid(),
    appliedAt: Date.now(),
    count: undoItems.length,
    items: undoItems,
  };
  S.lastReviewUndo = undoBatch;
  emit();
  return { appliedCount: results.length, results, undoBatch };
}

export function clearLastReviewUndo() {
  if (!S.lastReviewUndo) return;
  S.lastReviewUndo = null;
  emit();
}

export function undoReviewBatch(batchId = null) {
  guard();
  const batch = S.lastReviewUndo;
  if (!batch || !Array.isArray(batch.items) || !batch.items.length) {
    return { restored: false, restoredCount: 0 };
  }
  if (batchId && batch.id !== batchId) {
    return { restored: false, restoredCount: 0 };
  }
  const v = view();
  // Atomic pre-check across every entry and both old/current statement keys before mutating.
  const plan = [];
  for (const item of batch.items) {
    const e = findEntry(v, item.entryId);
    if (!e) throw new Error(`Cannot undo: entry ${item.entryId} is no longer available.`);
    const curMeta = S.billing.ledgerMeta[item.entryId] || null;
    const { card, statementKey: curKey } = resolveExistingEntryBilling(e, curMeta);
    const targetCardId = (card && card.id) || (item.oldMeta && item.oldMeta.cardId) || item.cardId;
    if (targetCardId && curKey) assertStatementUnlocked(targetCardId, curKey);
    if (targetCardId && item.oldStatementKey && item.oldStatementKey !== curKey) {
      assertStatementUnlocked(targetCardId, item.oldStatementKey);
    }
    plan.push({ item, e });
  }

  for (const { item, e } of plan) {
    if (item.oldDate && e.date !== item.oldDate) {
      enqueue({ type: 'update', id: item.entryId, data: clean({ ...e, date: item.oldDate }) });
    }
    if (item.hadMeta && item.oldMeta) {
      const restored = { ...item.oldMeta };
      S.billing.ledgerMeta[item.entryId] = restored;
      enqueue({ type: 'saveBillingLedgerMeta', id: item.entryId, data: restored });
    } else {
      delete S.billing.ledgerMeta[item.entryId];
      enqueue({ type: 'deleteBillingLedgerMeta', id: item.entryId, entryId: item.entryId });
    }
  }
  S.lastReviewUndo = null;
  emit();
  return { restored: true, restoredCount: plan.length, batchId: batch.id };
}

export function detectSameDayDuplicateCharges(cardId = null) {
  const b = activeBilling();
  const v = view();
  const targetCards = cardId
    ? b.cards.filter((c) => c.id === cardId)
    : b.cards;
  const groups = new Map();
  for (const mk of v.months) {
    for (const e of v.by[mk].entries || []) {
      if (e.type !== 'Expense' || e.converted) continue;
      const card = findCardForAccount(e.account, b);
      if (!card) continue;
      if (cardId && card.id !== cardId) continue;
      if (!targetCards.some((c) => c.id === card.id)) continue;
      const meta = b.ledgerMeta[e.id] || null;
      const txDate = (meta && billing.isValidIsoDate(meta.transactionDate)) ? meta.transactionDate : e.date;
      const amtP = billing.toPiasters(e.amount);
      if (amtP <= 0) continue;
      const stmtKey = (meta && billing.isValidStatementKey(meta.statementKey))
        ? meta.statementKey
        : billing.statementFor(txDate, card, b.statements).key;
      const key = `${card.id}|${txDate}|${amtP}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          cardId: card.id,
          cardName: card.name || card.accountName,
          date: txDate,
          amountPiasters: amtP,
          entries: [],
        });
      }
      groups.get(key).entries.push({
        id: e.id,
        date: txDate,
        description: e.description || e.seller || e.sub || e.category || 'Charge',
        seller: e.seller || '',
        category: e.category || '',
        sub: e.sub || '',
        statementKey: stmtKey,
        amountPiasters: amtP,
      });
    }
  }
  return [...groups.values()]
    .filter((g) => g.entries.length >= 2)
    .sort((a, b2) => (b2.date !== a.date ? b2.date.localeCompare(a.date) : b2.amountPiasters - a.amountPiasters));
}

export function confirmPredictedFee(predFee, opts = {}) {
  guard();
  const card = (predFee.cardId && S.billing.cards.find((c) => c.id === predFee.cardId))
    || (opts.account ? findCardForAccount(opts.account, S.billing) : null);
  if (!card) throw new Error('Card not found for predicted fee.');
  const account = card.accountName || card.name;
  const stmtKey = predFee.statementKey || billing.statementFor(predFee.transactionDate || predFee.date, card, S.billing.statements).key;
  assertStatementUnlocked(card.id, stmtKey);
  const amount = billing.fromPiasters(predFee.amountPiasters !== undefined ? predFee.amountPiasters : billing.toPiasters(predFee.amount));
  const category = opts.category || '';
  const sub = opts.sub || '';
  return addEntry(
    {
      date: opts.date || predFee.transactionDate || predFee.date || billing.cairoTodayStr(),
      description: opts.description || predFee.description || predFee.feeType || 'Bank fee',
      amount,
      type: 'Expense',
      category,
      sub,
      account,
    },
    {
      cardId: card.id,
      txType: predFee.feeType === 'interest' ? 'interest' : 'fee',
      feeType: predFee.feeType || 'other',
      status: 'confirmed',
      statementKey: stmtKey,
      templateId: predFee.templateId || '',
      manualStatementOverride: true,
    }
  );
}

// ---- two-stage migration & rollback ------------------------------------------

export async function createPreMigrationBackup() {
  const backup = {
    schemaVersion: 1,
    backedUpAt: new Date().toISOString(),
    snap: safeClone(S.snap, EMPTY()),
    queue: safeClone(S.queue, []),
    settings: safeClone(S.settings, {}),
  };
  await db.set('preMigrationBackup_v1', backup);
  return backup;
}

export async function hasPreMigrationBackup() {
  return Boolean(await db.get('preMigrationBackup_v1'));
}

export async function exportPreMigrationBackup() {
  const bkp = await db.get('preMigrationBackup_v1');
  if (!bkp) return null;
  return JSON.stringify(bkp, null, 2);
}

export function exportFullJsonSnapshot() {
  return JSON.stringify({
    format: 'expense-log-snapshot',
    exportedAt: new Date().toISOString(),
    schemaVersion: Number(S.schemaVersion) || 1,
    remoteSchemaVersion: Number(S.remoteSchemaVersion) || 1,
    scriptVersion: typeof S.scriptVersion === 'number' && Number.isFinite(S.scriptVersion) ? S.scriptVersion : null,
    snap: safeClone(S.snap, EMPTY()),
    queue: safeClone(S.queue, []),
    billing: safeClone(activeBilling(), emptyBilling()),
    settings: safeClone(S.settings, {}),
    trash: safeClone(S.trash, []),
  }, null, 2);
}

function foldSnapshotBundle(raw) {
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : safeClone(raw, null);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid JSON backup file.');
  }
  if (parsed.format !== 'expense-log-snapshot') {
    throw new Error('Unrecognized backup format. Expected an Expense Log JSON snapshot.');
  }
  if (!parsed.snap || typeof parsed.snap !== 'object') {
    throw new Error('Backup file is missing snapshot data.');
  }
  if (!Array.isArray(parsed.snap.entries) || !Array.isArray(parsed.snap.accounts) || !parsed.snap.categories || typeof parsed.snap.categories !== 'object') {
    throw new Error('Backup file is missing entries, accounts, or categories.');
  }

  const queue = Array.isArray(parsed.queue) ? parsed.queue : [];
  const snap = safeClone(parsed.snap, EMPTY());

  // Fold entries
  const entryMap = new Map();
  for (const e of snap.entries) {
    if (e && e.id) entryMap.set(String(e.id), { ...e, id: String(e.id), amount: Number(e.amount) });
  }
  // Fold categories
  const catOrder = Array.isArray(snap.categories.order) ? snap.categories.order.slice() : Object.keys(snap.categories.map || {});
  const catMap = {};
  for (const c of catOrder) {
    catMap[c] = Array.isArray(snap.categories.map?.[c]) ? snap.categories.map[c].slice() : [];
  }
  const hasLower = (list, n) => list.some((x) => String(x).toLowerCase() === String(n).toLowerCase());
  // Fold accounts
  const accList = snap.accounts.map((a) => ({
    ...a,
    closingDay: cleanDay(a.closingDay),
    creditLimit: Number(a.creditLimit) > 0 ? round2(a.creditLimit) : 0,
    dueDays: cleanDue(a.dueDays),
    last4: clean4(a.last4),
    ...cleanAnchor(a.balanceAnchor, a.balanceAnchorDate),
  }));
  // Fold subscriptions
  const subList = Array.isArray(snap.subscriptions) ? snap.subscriptions.map((x) => ({ ...x })) : [];
  // Fold installments
  const planList = Array.isArray(snap.installments) ? snap.installments.map((x) => ({ ...x })) : [];

  for (const o of queue) {
    if (!o || !o.type) continue;
    if (o.type === 'addCategory' && o.name && !hasLower(catOrder, o.name)) {
      catOrder.push(o.name);
      catMap[o.name] = [];
    } else if (o.type === 'addSub' && o.category && o.name && catMap[o.category] && !hasLower(catMap[o.category], o.name)) {
      catMap[o.category].push(o.name);
    } else if (o.type === 'addAccount' && o.name) {
      if (!accList.some((a) => a.name.toLowerCase() === String(o.name).toLowerCase())) {
        accList.push({
          name: String(o.name),
          type: o.accType === 'cash' ? 'cash' : 'card',
          limit: Number(o.limit) > 0 ? round2(o.limit) : 0,
          archived: false,
          closingDay: 0,
          creditLimit: 0,
          dueDays: 0,
          last4: '',
          balanceAnchor: null,
          balanceAnchorDate: '',
        });
      }
    } else if (o.type === 'updateAccount' && o.name) {
      const a = accList.find((x) => x.name.toLowerCase() === String(o.name).toLowerCase());
      if (!a) continue;
      if (o.limit !== undefined) a.limit = Number(o.limit) > 0 ? round2(o.limit) : 0;
      if (o.archived !== undefined) a.archived = !!o.archived;
      if (o.accType !== undefined) a.type = o.accType === 'cash' ? 'cash' : 'card';
      if (o.closingDay !== undefined) a.closingDay = cleanDay(o.closingDay);
      if (o.creditLimit !== undefined) a.creditLimit = Number(o.creditLimit) > 0 ? round2(o.creditLimit) : 0;
      if (o.last4 !== undefined) a.last4 = clean4(o.last4);
      if (o.dueDays !== undefined) a.dueDays = cleanDue(o.dueDays);
      if (o.balanceAnchor !== undefined || o.balanceAnchorDate !== undefined) Object.assign(a, cleanAnchor(o.balanceAnchor, o.balanceAnchorDate));
    } else if (o.type === 'deleteAccount' && o.name) {
      const i = accList.findIndex((x) => x.name.toLowerCase() === String(o.name).toLowerCase());
      if (i > 0) accList.splice(i, 1);
    } else if (o.type === 'saveSubscription' && o.id) {
      const i = subList.findIndex((x) => x.id === o.id);
      const val = { id: o.id, ...(o.data || {}) };
      if (i >= 0) subList[i] = val; else subList.push(val);
    } else if (o.type === 'deleteSubscription' && o.id) {
      const i = subList.findIndex((x) => x.id === o.id);
      if (i >= 0) subList.splice(i, 1);
    } else if (o.type === 'saveInstallment' && o.id) {
      const i = planList.findIndex((x) => x.id === o.id);
      const val = { id: o.id, ...(o.data || {}) };
      if (i >= 0) planList[i] = val; else planList.push(val);
    } else if (o.type === 'deleteInstallment' && o.id) {
      const i = planList.findIndex((x) => x.id === o.id);
      if (i >= 0) planList.splice(i, 1);
    } else if (!NON_ENTRY_OPS.has(o.type) && o.id) {
      if (o.type === 'delete') entryMap.delete(String(o.id));
      else if (o.data) entryMap.set(String(o.id), { ...o.data, id: String(o.id), amount: Number(o.data.amount) });
    }
  }

  // Normalize billing from explicit bundle.billing when present, else rebuild from snap + queue
  const rebuiltBilling = rebuildBillingFromSnapAndQueue(snap, queue);
  let targetBilling = rebuiltBilling;
  if (parsed.billing && typeof parsed.billing === 'object') {
    const rb = parsed.billing;
    const cards = Array.isArray(rb.cards)
      ? rb.cards.map((c) => {
          try { return billing.normalizeCardConfig(c); } catch { return null; }
        }).filter(Boolean)
      : rebuiltBilling.cards;
    const feeTemplates = Array.isArray(rb.feeTemplates) ? safeClone(rb.feeTemplates, []) : rebuiltBilling.feeTemplates;
    const statements = {};
    if (rb.statements && typeof rb.statements === 'object' && !Array.isArray(rb.statements)) {
      for (const [key, st] of Object.entries(rb.statements)) {
        if (!st || !st.cardId || !st.key) continue;
        statements[key] = {
          cardId: String(st.cardId),
          key: String(st.key),
          effectivePayByDate: String(st.effectivePayByDate || ''),
          bankTotalDue: st.bankTotalDue === null || st.bankTotalDue === undefined || st.bankTotalDue === '' ? null : Math.round(Number(st.bankTotalDue)),
          locked: Boolean(st.locked),
          needsReconciliation: Boolean(st.needsReconciliation),
          reconciledAt: String(st.reconciledAt || ''),
          notes: String(st.notes || ''),
        };
      }
    } else {
      Object.assign(statements, rebuiltBilling.statements);
    }
    const ledgerMeta = {};
    if (rb.ledgerMeta && typeof rb.ledgerMeta === 'object' && !Array.isArray(rb.ledgerMeta)) {
      for (const [eid, m] of Object.entries(rb.ledgerMeta)) {
        if (!m) continue;
        ledgerMeta[String(eid)] = normalizeMetaRow(eid, m);
      }
    } else {
      Object.assign(ledgerMeta, rebuiltBilling.ledgerMeta);
    }
    targetBilling = { cards, feeTemplates, statements, ledgerMeta };
  }

  return {
    exportedAt: String(parsed.exportedAt || ''),
    schemaVersion: Number(parsed.schemaVersion) || (targetBilling.cards.length ? APP_SCHEMA_VERSION : 1),
    settings: parsed.settings && typeof parsed.settings === 'object' ? safeClone(parsed.settings, {}) : {},
    trash: Array.isArray(parsed.trash) ? safeClone(parsed.trash, []) : [],
    entries: [...entryMap.values()],
    categories: { order: catOrder, map: catMap },
    accounts: accList,
    subscriptions: subList,
    installments: planList,
    billing: targetBilling,
  };
}

function entriesEqual(a, b) {
  return (
    String(a.date || '') === String(b.date || '') &&
    String(a.description || '') === String(b.description || '') &&
    round2(a.amount) === round2(b.amount) &&
    String(a.type || '') === String(b.type || '') &&
    String(a.category || '') === String(b.category || '') &&
    String(a.sub || '') === String(b.sub || '') &&
    String(a.account || '') === String(b.account || '') &&
    String(a.seller || '') === String(b.seller || '') &&
    String(a.location || '') === String(b.location || '')
  );
}

export function previewJsonSnapshotRestore(raw) {
  const target = foldSnapshotBundle(raw);
  const v = view();
  const curBilling = activeBilling();

  const curEntries = new Map();
  for (const mk of v.months) {
    for (const e of v.by[mk].entries) curEntries.set(String(e.id), e);
  }
  const targetEntries = new Map(target.entries.map((e) => [String(e.id), e]));

  let entriesAdded = 0;
  let entriesChanged = 0;
  let entriesRemoved = 0;
  let earliest = '';
  let latest = '';

  for (const [id, te] of targetEntries) {
    if (te.date) {
      if (!earliest || te.date < earliest) earliest = te.date;
      if (!latest || te.date > latest) latest = te.date;
    }
    const ce = curEntries.get(id);
    if (!ce) entriesAdded++;
    else if (!entriesEqual(ce, te)) entriesChanged++;
  }
  for (const id of curEntries.keys()) {
    if (!targetEntries.has(id)) entriesRemoved++;
  }

  const warnings = [];
  if (target.entries.length < curEntries.size) {
    warnings.push(`This backup has ${curEntries.size - target.entries.length} fewer entries than your current ledger.`);
  }
  if (target.schemaVersion !== (Number(S.schemaVersion) || 1)) {
    warnings.push(`Schema version differs: backup v${target.schemaVersion} vs current v${Number(S.schemaVersion) || 1}.`);
  }
  if (S.queue.length > 0) {
    warnings.push(`${S.queue.length} unsynced local ${S.queue.length === 1 ? 'change' : 'changes'} will be replaced by this restore.`);
  }

  return {
    exportedAt: target.exportedAt,
    backupSchemaVersion: target.schemaVersion,
    currentSchemaVersion: Number(S.schemaVersion) || 1,
    counts: {
      entriesBefore: curEntries.size,
      entriesAfter: target.entries.length,
      entriesAdded,
      entriesChanged,
      entriesRemoved,
      accountsBefore: v.accounts.length,
      accountsAfter: target.accounts.length,
      cardsBefore: (curBilling.cards || []).length,
      cardsAfter: (target.billing.cards || []).length,
      statementsBefore: Object.keys(curBilling.statements || {}).length,
      statementsAfter: Object.keys(target.billing.statements || {}).length,
      subsBefore: (v.subs || []).length,
      subsAfter: target.subscriptions.length,
      plansBefore: (v.plans || []).length,
      plansAfter: target.installments.length,
      feeTemplatesBefore: (curBilling.feeTemplates || []).length,
      feeTemplatesAfter: (target.billing.feeTemplates || []).length,
    },
    dateRange: { earliest, latest },
    warnings,
    parsed: target,
  };
}

export async function applyJsonSnapshotRestore(parsedOrRaw, { confirmed = false } = {}) {
  guard();
  if (confirmed !== true) {
    throw new Error('Explicit confirmation required to restore JSON backup.');
  }
  const target = parsedOrRaw && parsedOrRaw.billing && Array.isArray(parsedOrRaw.entries)
    ? parsedOrRaw
    : foldSnapshotBundle(parsedOrRaw);

  const v = view();
  const curBilling = activeBilling();
  const preview = previewJsonSnapshotRestore({
    format: 'expense-log-snapshot',
    exportedAt: target.exportedAt,
    schemaVersion: target.schemaVersion,
    snap: {
      entries: target.entries,
      accounts: target.accounts,
      categories: target.categories,
      subscriptions: target.subscriptions,
      installments: target.installments,
      prefs: {},
      billingStatements: Object.values(target.billing.statements || {}),
      billingLedgerMeta: Object.values(target.billing.ledgerMeta || {}),
    },
    queue: [],
    billing: target.billing,
    settings: target.settings,
    trash: target.trash,
  });

  // Safety backup before mutating state
  await db.set('preRestoreBackup', JSON.parse(exportFullJsonSnapshot()));

  const ops = [];
  const pushOp = (op) => ops.push({ ...op, opId: uid(), ts: Date.now() });

  // 1. Categories & sub-categories (append missing)
  const curCats = new Map((v.categories.order || []).map((c) => [c.toLowerCase(), c]));
  for (const cat of target.categories.order || []) {
    if (!curCats.has(cat.toLowerCase())) {
      pushOp({ type: 'addCategory', id: uid(), name: cat });
      curCats.set(cat.toLowerCase(), cat);
    }
    const existingSubs = new Set(((v.categories.map && v.categories.map[cat]) || []).map((s) => s.toLowerCase()));
    for (const sub of (target.categories.map && target.categories.map[cat]) || []) {
      if (!existingSubs.has(sub.toLowerCase())) {
        pushOp({ type: 'addSub', id: uid(), category: cat, name: sub });
        existingSubs.add(sub.toLowerCase());
      }
    }
  }

  // 2. Accounts: add new & update existing before entry ops
  const curAccs = new Map((v.accounts || []).map((a) => [a.name.toLowerCase(), a]));
  const targetAccNames = new Set((target.accounts || []).map((a) => a.name.toLowerCase()));
  for (const ta of target.accounts || []) {
    const ca = curAccs.get(ta.name.toLowerCase());
    if (!ca) {
      pushOp({ type: 'addAccount', id: uid(), name: ta.name, accType: ta.type === 'cash' ? 'cash' : 'card', limit: Number(ta.limit) > 0 ? round2(ta.limit) : 0 });
      pushOp({
        type: 'updateAccount',
        id: uid(),
        name: ta.name,
        accType: ta.type === 'cash' ? 'cash' : 'card',
        limit: Number(ta.limit) > 0 ? round2(ta.limit) : 0,
        archived: Boolean(ta.archived),
        closingDay: cleanDay(ta.closingDay),
        creditLimit: Number(ta.creditLimit) > 0 ? round2(ta.creditLimit) : 0,
        dueDays: cleanDue(ta.dueDays),
        last4: clean4(ta.last4),
        balanceAnchor: ta.balanceAnchorDate && ta.balanceAnchor !== null ? round2(ta.balanceAnchor) : '',
        balanceAnchorDate: ta.balanceAnchorDate || '',
      });
    } else {
      const patch = {};
      if (Boolean(ta.archived) !== Boolean(ca.archived)) patch.archived = Boolean(ta.archived);
      if ((ta.type === 'cash' ? 'cash' : 'card') !== (ca.type === 'cash' ? 'cash' : 'card')) patch.accType = ta.type === 'cash' ? 'cash' : 'card';
      if ((Number(ta.limit) > 0 ? round2(ta.limit) : 0) !== (Number(ca.limit) > 0 ? round2(ca.limit) : 0)) patch.limit = Number(ta.limit) > 0 ? round2(ta.limit) : 0;
      if (cleanDay(ta.closingDay) !== cleanDay(ca.closingDay)) patch.closingDay = cleanDay(ta.closingDay);
      if ((Number(ta.creditLimit) > 0 ? round2(ta.creditLimit) : 0) !== (Number(ca.creditLimit) > 0 ? round2(ca.creditLimit) : 0)) patch.creditLimit = Number(ta.creditLimit) > 0 ? round2(ta.creditLimit) : 0;
      if (cleanDue(ta.dueDays) !== cleanDue(ca.dueDays)) patch.dueDays = cleanDue(ta.dueDays);
      if (clean4(ta.last4) !== clean4(ca.last4)) patch.last4 = clean4(ta.last4);
      const tAnc = ta.balanceAnchorDate && ta.balanceAnchor !== null ? round2(ta.balanceAnchor) : null;
      const cAnc = ca.balanceAnchorDate && ca.balanceAnchor !== null ? round2(ca.balanceAnchor) : null;
      if (tAnc !== cAnc || String(ta.balanceAnchorDate || '') !== String(ca.balanceAnchorDate || '')) {
        patch.balanceAnchor = tAnc === null ? '' : tAnc;
        patch.balanceAnchorDate = tAnc === null ? '' : String(ta.balanceAnchorDate || '');
      }
      if (Object.keys(patch).length > 0) {
        pushOp({ type: 'updateAccount', id: uid(), name: ca.name, ...patch });
      }
    }
  }

  // 3. Entries (add/update preserving exact ids, then delete removed)
  const curEntries = new Map();
  for (const mk of v.months) {
    for (const e of v.by[mk].entries) curEntries.set(String(e.id), e);
  }
  const targetEntries = new Map(target.entries.map((e) => [String(e.id), e]));
  for (const [id, te] of targetEntries) {
    const ce = curEntries.get(id);
    if (!ce) {
      pushOp({ type: 'add', id, data: clean(te) });
    } else if (!entriesEqual(ce, te)) {
      pushOp({ type: 'update', id, data: clean(te) });
    }
  }
  for (const id of curEntries.keys()) {
    if (!targetEntries.has(id)) pushOp({ type: 'delete', id });
  }

  // 4. Subscriptions
  const curSubs = new Map((v.subs || []).map((x) => [String(x.id), x]));
  const targetSubs = new Map((target.subscriptions || []).map((x) => [String(x.id), x]));
  for (const [id, ts] of targetSubs) {
    const cs = curSubs.get(id);
    if (!cs || JSON.stringify(cs) !== JSON.stringify(ts)) {
      const { id: _ignore, ...data } = ts;
      pushOp({ type: 'saveSubscription', id, data });
    }
  }
  for (const id of curSubs.keys()) {
    if (!targetSubs.has(id)) pushOp({ type: 'deleteSubscription', id });
  }

  // 5. Installments
  const curPlans = new Map((v.plans || []).map((x) => [String(x.id), x]));
  const targetPlans = new Map((target.installments || []).map((x) => [String(x.id), x]));
  for (const [id, tp] of targetPlans) {
    const cp = curPlans.get(id);
    if (!cp || JSON.stringify(cp) !== JSON.stringify(tp)) {
      const { id: _ignore, ...data } = tp;
      pushOp({ type: 'saveInstallment', id, data });
    }
  }
  for (const id of curPlans.keys()) {
    if (!targetPlans.has(id)) pushOp({ type: 'deleteInstallment', id });
  }

  // 6. Delete removed non-main accounts AFTER entries/subs/installments moved off them
  const mainAccName = v.accounts[0]?.name ? v.accounts[0].name.toLowerCase() : '';
  for (const ca of v.accounts || []) {
    const lower = ca.name.toLowerCase();
    if (lower !== mainAccName && !targetAccNames.has(lower)) {
      pushOp({ type: 'deleteAccount', id: uid(), name: ca.name });
    }
  }

  // 7. Billing prefs, statements & ledgerMeta (chunked <= 200)
  pushOp({ type: 'setPref', id: 'pref-billingCards', key: 'billingCards', value: safeClone(target.billing.cards, []) });
  pushOp({ type: 'setPref', id: 'pref-recurringFeeTemplates', key: 'recurringFeeTemplates', value: safeClone(target.billing.feeTemplates, []) });
  pushOp({ type: 'setPref', id: 'pref-schemaVersion', key: 'schemaVersion', value: target.schemaVersion });

  const curStmts = curBilling.statements || {};
  const tgtStmts = target.billing.statements || {};
  for (const [sk, ts] of Object.entries(tgtStmts)) {
    if (!curStmts[sk] || JSON.stringify(curStmts[sk]) !== JSON.stringify(ts)) {
      pushOp({ type: 'saveBillingStatement', id: `${ts.cardId}:${ts.key}`, cardId: ts.cardId, key: ts.key, data: safeClone(ts, {}) });
    }
  }
  for (const [sk, cs] of Object.entries(curStmts)) {
    if (!tgtStmts[sk]) {
      pushOp({ type: 'deleteBillingStatement', id: sk, cardId: cs.cardId, key: cs.key });
    }
  }

  const curMeta = curBilling.ledgerMeta || {};
  const tgtMeta = target.billing.ledgerMeta || {};
  const metaToSave = [];
  for (const [eid, tm] of Object.entries(tgtMeta)) {
    if (!curMeta[eid] || JSON.stringify(curMeta[eid]) !== JSON.stringify(tm)) {
      metaToSave.push(safeClone(tm, {}));
    }
  }
  for (let i = 0; i < metaToSave.length; i += 200) {
    pushOp({ type: 'saveBillingLedgerMetaBatch', id: `batch-restore-${i}`, items: metaToSave.slice(i, i + 200) });
  }
  for (const eid of Object.keys(curMeta)) {
    if (!tgtMeta[eid]) {
      pushOp({ type: 'deleteBillingLedgerMeta', id: eid, entryId: eid });
    }
  }

  S.queue = ops;
  S.billing = safeClone(target.billing, emptyBilling());
  S.schemaVersion = target.schemaVersion;
  S.rolledBackToV1 = false;
  S.settings = Object.assign({ currency: '', theme: 'system', glass: true, lock: { method: 'off', delay: 60 } }, S.settings, target.settings);
  S.trash = safeClone(target.trash, []);
  checkSchemaGuard();
  await persist();
  await db.set('settings', S.settings);
  await db.set('trash', S.trash);
  emit();
  scheduleSync(200);
  return { restored: true, counts: preview.counts, queuedOps: ops.length };
}

export function previewStageAMigration() {
  const v = view();
  const cardAccounts = v.accounts.filter((a) => a.type !== 'cash');
  const existingByAcc = new Map(S.billing.cards.map((c) => [String(c.accountName || c.name || '').toLowerCase(), c]));
  const cards = cardAccounts.map((a) => {
    const key = String(a.name || '').toLowerCase();
    const existing = existingByAcc.get(key) || null;
    const legacyClosingDay = a.closingDay >= 1 && a.closingDay <= 31 ? a.closingDay : null;
    const legacyDueDays = a.dueDays >= 1 && a.dueDays <= 60 ? a.dueDays : null;
    let entryCount = 0;
    for (const mk of v.months) {
      for (const e of v.by[mk].entries) {
        if (String(e.account || '').toLowerCase() === key) entryCount++;
      }
    }
    return {
      accountName: a.name,
      existingCardId: existing ? existing.id : null,
      legacyClosingDay,
      legacyDueDays,
      cutoffDay: existing ? existing.cutoffDay : (legacyClosingDay || billing.DEFAULT_CARD_CONFIG.cutoffDay),
      dueDay: existing ? existing.dueDay : billing.DEFAULT_CARD_CONFIG.dueDay,
      dueMonthOffset: existing ? existing.dueMonthOffset : billing.DEFAULT_CARD_CONFIG.dueMonthOffset,
      creditLimit: existing && existing.creditLimit != null
        ? existing.creditLimit
        : (Number(a.creditLimit) > 0 ? billing.toPiasters(a.creditLimit) : null),
      entryCount,
    };
  });
  return {
    cards,
    hasLegacyCycleFields: cards.some((c) => c.legacyClosingDay !== null || c.legacyDueDays !== null),
    totalEntriesToStamp: cards.reduce((s, c) => s + c.entryCount, 0),
  };
}

export async function runStageAMigration(opts = {}) {
  guard();
  if (isPreviewIsolatedEnv() && !(S.cfg && (S.cfg.demo || S.cfg.previewTestSheet))) {
    const err = new Error('Preview mode — Demo / Isolated data only. Migration is blocked for non-demo sheets in preview builds.');
    err.code = 'PREVIEW_BLOCKED';
    throw err;
  }
  if (S.cfg && !S.cfg.demo && !S.lastSync) {
    const err = new Error('Sync once before migrating to schema v2.');
    err.code = 'SYNC_REQUIRED';
    throw err;
  }
  if (!(S.cfg && S.cfg.demo) && !(Number(S.scriptVersion) >= 20)) {
    const err = new Error('Update Google Sheet script to v20 first');
    err.code = 'SCRIPT_UPDATE_REQUIRED';
    throw err;
  }

  const existingBkp = await db.get('preMigrationBackup_v1');
  if (!existingBkp) await createPreMigrationBackup();

  // Fold pending v1 queue ops (incl. deleteAccount, saveInstallment, deleteInstallment) through view().
  const v = view();
  const cardOverrides = (opts && opts.cardOverrides && typeof opts.cardOverrides === 'object') ? opts.cardOverrides : {};
  const cardAccounts = v.accounts.filter((a) => a.type !== 'cash');
  const nextCards = S.billing.cards.slice();
  const cardByAcc = new Map(nextCards.map((c) => [String(c.accountName || c.name || '').toLowerCase(), c]));
  const closingSyncs = [];

  for (const a of cardAccounts) {
    const key = String(a.name || '').toLowerCase();
    if (!cardByAcc.has(key)) {
      const ov = cardOverrides[key] || cardOverrides[a.name] || null;
      const defaultCutoff = a.closingDay >= 1 && a.closingDay <= 31 ? a.closingDay : billing.DEFAULT_CARD_CONFIG.cutoffDay;
      const cutoffDay = ov && Number.isInteger(Number(ov.cutoffDay)) && Number(ov.cutoffDay) >= 1 && Number(ov.cutoffDay) <= 31
        ? Number(ov.cutoffDay)
        : defaultCutoff;
      const dueDay = ov && Number.isInteger(Number(ov.dueDay)) && Number(ov.dueDay) >= 1 && Number(ov.dueDay) <= 31
        ? Number(ov.dueDay)
        : billing.DEFAULT_CARD_CONFIG.dueDay;
      const dueMonthOffset = ov && Number.isInteger(Number(ov.dueMonthOffset)) && Number(ov.dueMonthOffset) >= 0 && Number(ov.dueMonthOffset) <= 3
        ? Number(ov.dueMonthOffset)
        : billing.DEFAULT_CARD_CONFIG.dueMonthOffset;
      const created = billing.createCardConfig({
        name: a.name,
        accountName: a.name,
        cutoffDay,
        dueDay,
        dueMonthOffset,
        creditLimit: Number(a.creditLimit) > 0 ? billing.toPiasters(a.creditLimit) : null,
      });
      nextCards.push(created);
      cardByAcc.set(key, created);
      if (ov && cutoffDay !== (a.closingDay || 0)) {
        closingSyncs.push({ name: a.name, closingDay: cutoffDay });
      }
    }
  }

  const metaItems = [];
  const nextMetaMap = { ...S.billing.ledgerMeta };
  for (const mk of v.months) {
    for (const e of v.by[mk].entries) {
      const card = cardByAcc.get(String(e.account || '').toLowerCase());
      if (!card) continue;
      if (nextMetaMap[e.id] && nextMetaMap[e.id].cardId === card.id) continue;
      const isNegativeExp = e.type === 'Expense' && Number(e.amount) < 0;
      const isAmbiguousInc = e.type === 'Income' && !inst.isPayment(e);
      const needsReview = isNegativeExp || isAmbiguousInc;
      const txType = needsReview
        ? 'refund'
        : defaultTxTypeForEntry(e.id, e);
      const statementKey = billing.statementFor(e.date, card, S.billing.statements).key;
      const meta = normalizeMetaRow(e.id, {
        entryId: e.id,
        cardId: card.id,
        txType,
        status: 'confirmed',
        statementKey,
        transactionDate: e.date,
        effectiveDate: txType === 'payment' ? e.date : '',
        needsReview,
        manualStatementOverride: false,
      });
      nextMetaMap[e.id] = meta;
      metaItems.push(meta);
    }
  }

  S.billing.cards = nextCards;
  S.billing.ledgerMeta = nextMetaMap;
  S.schemaVersion = APP_SCHEMA_VERSION;
  S.rolledBackToV1 = false;
  checkSchemaGuard();

  enqueue({ type: 'setPref', id: 'pref-billingCards', key: 'billingCards', value: safeClone(nextCards, []) });
  for (let i = 0; i < metaItems.length; i += 200) {
    enqueue({ type: 'saveBillingLedgerMetaBatch', id: `batch-stageA-${i}`, items: metaItems.slice(i, i + 200) });
  }
  enqueue({ type: 'setPref', id: 'pref-schemaVersion', key: 'schemaVersion', value: APP_SCHEMA_VERSION });
  for (const syncItem of closingSyncs) {
    updateAccount(syncItem.name, { closingDay: syncItem.closingDay });
  }
  await persist();
  return {
    cardsMigrated: nextCards.length,
    metaCreated: metaItems.length,
    needsReviewCount: metaItems.filter((m) => m.needsReview).length,
    schemaVersion: S.schemaVersion,
  };
}

export function previewStageBSeedSetup({
  cardId,
  seedStatementKey,
  seedDate,
  seedDueDate,
  seedEffectivePayByDate,
  seedMinimumDue = null,
  openingBalanceSeed,
  asOfDate = null,
}) {
  const card = S.billing.cards.find((c) => c.id === cardId);
  if (!card) throw new Error(`Card ${cardId} not found.`);
  const v = view();
  const acc = v.accounts.find((a) => cardMatchesAccount(card, a.name));
  const evalDate = billing.isValidIsoDate(asOfDate) ? asOfDate : billing.cairoTodayStr();
  const before = getBillingSummary(card.id, evalDate);
  const existingMeta = S.billing.statements[`${card.id}:${seedStatementKey}`] || S.billing.statements[seedStatementKey] || null;
  const resolvedEffPayBy = billing.isValidIsoDate(seedEffectivePayByDate)
    ? seedEffectivePayByDate
    : (billing.isValidIsoDate(existingMeta?.effectivePayByDate) ? existingMeta.effectivePayByDate : null);
  const patchedCard = billing.updateCardConfig(card, {
    seedStatementKey,
    seedDate: seedDate || null,
    seedDueDate: seedDueDate || null,
    seedEffectivePayByDate: resolvedEffPayBy,
    seedMinimumDue,
    openingBalanceSeed,
  });
  const seedPeriod = billing.statementPeriod(patchedCard.seedStatementKey, patchedCard);
  const nominalDue = patchedCard.seedDueDate || seedPeriod.dueDate;
  const effDue = resolvedEffPayBy || nominalDue;
  const inputs = buildBillingInputs(card.id, evalDate);
  const after = billing.computeCardBilling({
    ...inputs,
    card: patchedCard,
    asOfDate: evalDate,
    legacyAnchor: null,
    statementMeta: {
      ...(inputs.statementMeta || {}),
      [`${card.id}:${patchedCard.seedStatementKey}`]: {
        ...(existingMeta || {}),
        key: patchedCard.seedStatementKey,
        cardId: card.id,
        effectivePayByDate: effDue,
        locked: true,
      },
    },
  });
  const hadLegacyAnchor = Boolean(
    acc && acc.balanceAnchorDate && acc.balanceAnchor !== null && acc.balanceAnchor !== ''
  );
  return {
    cardId,
    before,
    after,
    diff: {
      asOfDate: evalDate,
      openingBalanceSeedBefore: card.openingBalanceSeed,
      openingBalanceSeedAfter: patchedCard.openingBalanceSeed,
      balanceAnchorBefore: acc ? acc.balanceAnchor : null,
      balanceAnchorDateBefore: acc ? acc.balanceAnchorDate : '',
      balanceAnchorAfter: null,
      hadLegacyAnchor,
      dueNextBefore: before.closedUnpaidTotal,
      dueNextAfter: after.closedUnpaidTotal,
      currentCycleBefore: before.currentCycleNet,
      currentCycleAfter: after.currentCycleNet,
      totalOwedBefore: before.totalOwed,
      totalOwedAfter: after.totalOwed,
      totalOwedDelta: after.totalOwed - before.totalOwed,
      seedStatementKey: patchedCard.seedStatementKey,
      seedDate: patchedCard.seedDate,
      seedDueDate: nominalDue,
      seedEffectivePayByDate: effDue,
      excludedHistoricalCount: after.excludedHistoricalIds.length,
    },
  };
}

export function applyStageBSeedSetup({
  cardId,
  confirmed,
  seedStatementKey,
  seedDate,
  seedDueDate,
  seedEffectivePayByDate,
  seedMinimumDue = null,
  openingBalanceSeed,
  needsReconciliation = false,
}) {
  guard();
  if (confirmed !== true) throw new Error('Explicit confirmation required to apply Stage B seed statement.');
  const card = S.billing.cards.find((c) => c.id === cardId);
  if (!card) throw new Error(`Card ${cardId} not found.`);
  const existingMeta = S.billing.statements[`${card.id}:${seedStatementKey}`] || S.billing.statements[seedStatementKey] || null;
  const resolvedEffPayBy = billing.isValidIsoDate(seedEffectivePayByDate)
    ? seedEffectivePayByDate
    : (billing.isValidIsoDate(existingMeta?.effectivePayByDate) ? existingMeta.effectivePayByDate : null);
  const updated = billing.updateCardConfig(card, {
    seedStatementKey,
    seedDate: seedDate || null,
    seedDueDate: seedDueDate || null,
    seedEffectivePayByDate: resolvedEffPayBy,
    seedMinimumDue,
    openingBalanceSeed,
  });
  const idx = S.billing.cards.findIndex((c) => c.id === cardId);
  S.billing.cards[idx] = updated;
  enqueue({ type: 'setPref', id: 'pref-billingCards', key: 'billingCards', value: safeClone(S.billing.cards, []) });
  saveStatementMeta(cardId, updated.seedStatementKey, {
    effectivePayByDate: updated.seedEffectivePayByDate || updated.seedDueDate || billing.statementPeriod(updated.seedStatementKey, updated).dueDate,
    bankTotalDue: null,
    locked: true,
    needsReconciliation: Boolean(needsReconciliation),
    reconciledAt: billing.cairoTodayStr(),
  });
  // Clear legacy balanceAnchor/balanceAnchorDate both locally and in the queued updateAccount op.
  const accName = updated.accountName || updated.name;
  const snapAcc = (S.snap.accounts || []).find((a) => String(a.name).toLowerCase() === accName.toLowerCase());
  if (snapAcc) { snapAcc.balanceAnchor = null; snapAcc.balanceAnchorDate = ''; }
  updateAccount(accName, { balanceAnchor: null, balanceAnchorDate: '' });
  return updated;
}

export async function rollbackPreMigrationBackup() {
  const bkp = await db.get('preMigrationBackup_v1');
  if (!bkp) throw new Error('No pre-migration v1 backup found.');
  S.snap = safeClone(bkp.snap, EMPTY());
  S.queue = safeClone(bkp.queue, []);
  S.settings = Object.assign({ currency: '', theme: 'system', glass: true, lock: { method: 'off', delay: 60 } }, safeClone(bkp.settings, {}));
  S.billing = emptyBilling();
  S.schemaVersion = 1;
  S.rolledBackToV1 = true;
  checkSchemaGuard();
  await persist();
  await db.set('settings', S.settings);
  emit();
  return { restored: true, schemaVersion: S.schemaVersion, readOnlySchema: S.readOnlySchema };
}

// ---- the Google Sheet's script updating itself ---------------------------------
export async function selfUpdate() {
  if (isViewer()) throw new Error('View only');
  if (!transport) throw new Error('Not connected');
  const r = await transport.call('selfUpdate', { url: S.cfg && S.cfg.url });
  if (r.version) S.scriptVersion = Number(r.version) || S.scriptVersion;
  await persist();
  emit();
  return r;
}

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
  if (syncing) pendingTrailingSync = true;
  clearTimeout(timer);
  timer = setTimeout(() => sync(), ms);
}

export function unstick(ms = 15000) {
  if (!syncing || Date.now() - syncStarted < ms) return false;
  if (inflight) inflight.abort();
  inflight = null;
  syncing = false;
  return true;
}

let preCheck = null;
export function markChecking() {
  if (!transport || syncing || S.status === 'syncing') return;
  preCheck = S.status;
  S.status = 'syncing';
  emit();
}
export function endChecking() {
  if (preCheck !== null && !syncing && S.status === 'syncing') { S.status = preCheck; emit(); }
  preCheck = null;
}

export async function sync() {
  unstick(150000);   // watchdog: never stay "Syncing…" forever
  if (!transport) return;
  if (syncing) {
    // Do NOT clear timer while a sync is already running; mark trailing sync so edits enqueued mid-flight still run.
    pendingTrailingSync = true;
    return;
  }
  if (!navigator.onLine && !(S.cfg && S.cfg.demo)) {
    S.status = 'offline';
    emit();
    return;
  }
  clearTimeout(timer);
  timer = null;
  pendingTrailingSync = false;
  preCheck = null;
  syncing = true;
  syncStarted = Date.now();
  const ctl = new AbortController();
  inflight = ctl;
  S.status = 'syncing';
  try {
    emit();
    const holdV20 = !isViewer() && !(S.cfg && S.cfg.demo) && !(Number(S.scriptVersion) >= 20);
    const canPush = !isViewer() && !S.readOnlySchema;
    const eligible = canPush ? S.queue.filter((o) => !(holdV20 && isV20BillingOp(o))) : [];
    const ops = eligible.slice(0, 20);
    const pushedEntryOps = ops.filter((o) => o.type === 'add' || o.type === 'update');
    const clientSchemaVersion = S.rolledBackToV1 ? (Number(S.schemaVersion) || 1) : APP_SCHEMA_VERSION;
    const r = isViewer()
      ? await transport.call('view', {}, { signal: ctl.signal })
      : ops.length
        ? await transport.call('push', { ops, clientSchemaVersion }, { signal: ctl.signal })
        : await transport.call('pull', {}, { signal: ctl.signal });
    if (inflight !== ctl) return;   // dropped by unstick(): a newer sync owns the state now
    const done = new Set([...(r.applied || []), ...(r.rejected || []).map((x) => x.opId)]);
    if (r.rejected && r.rejected.length) S.rejected = r.rejected;
    S.queue = S.queue.filter((o) => !done.has(o.opId));
    S.scriptLoader = !!r.loader;
    S.scriptVersion = Number(r.scriptVersion) || 0;
    const remoteV = Number(r.schemaVersion) || Number(r.prefs && r.prefs.schemaVersion) || 1;
    S.remoteSchemaVersion = remoteV;
    checkSchemaGuard();
    // AH1: keep restored v1 S.snap/S.billing untouched when rolled back against a remote v2+ sheet.
    if (!isViewer() && S.rolledBackToV1 && remoteV > (Number(S.schemaVersion) || 1)) {
      S.status = 'synced';
      S.error = '';
      retries = 0;
      return;
    }
    S.snap = {
      categories: r.categories,
      accounts: r.accounts || [],
      subscriptions: r.subscriptions,
      ...(Array.isArray(r.installments) ? { installments: r.installments } : {}),
      ...(r.prefs && typeof r.prefs === 'object' ? { prefs: r.prefs } : {}),
      schemaVersion: remoteV,
      scriptVersion: S.scriptVersion,
      ...(Array.isArray(r.billingStatements) ? { billingStatements: r.billingStatements } : {}),
      ...(Array.isArray(r.billingLedgerMeta) ? { billingLedgerMeta: r.billingLedgerMeta } : {}),
      firstStart: r.firstStart,
      months: r.months,
      entries: r.entries,
      ...(r.viewer ? { viewer: r.viewer } : {}),
    };
    if (isViewer()) {
      S.vbilling = rebuildBillingFromSnapAndQueue(S.snap, []);
    } else {
      S.billing = rebuildBillingFromSnapAndQueue(S.snap, S.queue);
      // RB1: auto-advance non-rolled-back v2 clients when remote schema advances to <= APP_SCHEMA_VERSION.
      if (!S.rolledBackToV1 && remoteV > (Number(S.schemaVersion) || 1) && remoteV <= APP_SCHEMA_VERSION) {
        S.schemaVersion = remoteV;
        checkSchemaGuard();
        const appliedSet = new Set(r.applied || []);
        const backfillTargets = [
          ...pushedEntryOps.filter((o) => appliedSet.has(o.opId)),
          ...S.queue.filter((o) => o.type === 'add' || o.type === 'update'),
        ];
        const queuedMetaIds = new Set(
          S.queue.filter((o) => o.type === 'saveBillingLedgerMeta').map((o) => String(o.id))
        );
        for (const eo of backfillTargets) {
          if (!eo || !eo.id || !eo.data) continue;
          if (S.billing.ledgerMeta[eo.id] || queuedMetaIds.has(String(eo.id))) continue;
          const meta = attachBillingMetaForEntry(eo.id, eo.data, { skipLockCheck: true, skipEnqueue: true });
          if (meta) {
            queuedMetaIds.add(String(eo.id));
            S.queue.push({ type: 'saveBillingLedgerMeta', id: eo.id, opId: uid(), ts: Date.now(), data: meta });
          }
        }
      }
    }
    S.lastSync = Date.now();
    retries = 0;
    S.status = 'synced';
    S.error = '';
    db.set(k('lastSync'), S.lastSync).catch(() => {});
    if (!isReadOnly()) {
      try { migrateLocalPrefs(); } catch (e) { /* ignore */ }
      try { generateInstallmentEntries(); } catch (e) { /* ignore */ }
    }
  } catch (e) {
    if (inflight !== ctl) return;
    const msg = (e && e.message) || String(e);
    if (/SCHEMA_VERSION_MISMATCH/i.test(msg)) {
      const m = /sheet is v(\d+)/i.exec(msg);
      if (m) S.remoteSchemaVersion = Number(m[1]);
      checkSchemaGuard();
      S.status = 'error';
      S.error = msg;
      // Do NOT retry-loop on schema mismatch.
    } else {
      const network = !navigator.onLine || e instanceof TypeError || /load failed|failed to fetch|network|timed out|abort/i.test(msg);
      if (network) {
        S.status = navigator.onLine ? 'retrying' : 'offline';
        S.error = "Couldn't reach the server. Trying again automatically…";
        retries++;
        if (navigator.onLine && !S.readOnlySchema) scheduleSync(Math.min(60000, 2500 * Math.pow(2, retries - 1)));
      } else {
        S.status = 'error';
        S.error = isViewer() && /unauthorized/i.test(msg) ? 'This view-only link was turned off by its owner.' : msg;
        retries++;
        if (!S.readOnlySchema) scheduleSync(Math.min(120000, 15000 * retries));
      }
      if (S.cfg && S.cfg.demo && localStorage.getItem('el_demo_offline') === '1') S.status = 'offline';
    }
  } finally {
    if (inflight !== ctl) return;   // eslint-disable-line no-unsafe-finally
    inflight = null;
    syncing = false;
    try { await persist(); } catch (e) { /* storage stuck: the data is still in memory and saves next time */ }
    emit();
    const holdV20Now = !isViewer() && !(S.cfg && S.cfg.demo) && !(Number(S.scriptVersion) >= 20);
    const hasEligible = !isViewer() && !S.readOnlySchema && S.queue.some((o) => !(holdV20Now && isV20BillingOp(o)));
    if (S.status === 'synced' && (hasEligible || pendingTrailingSync)) scheduleSync(300);
  }
}

export function takeRejected() {
  const r = S.rejected;
  S.rejected = [];
  return r;
}

export function exportCsv() {
  const v = view();
  const withAcc = v.accounts.length > 1;
  const withLoc = v.months.some((mk) => v.by[mk].entries.some((e) => e.location));
  const rows = [['Date', 'Description', 'Amount', 'Type', 'Category', 'Sub-Category'].concat(withAcc ? ['Account'] : [], withLoc ? ['Location'] : [])];
  v.months.slice().reverse().forEach((mk) => v.by[mk].entries.forEach((e) => rows.push([e.date, e.description, e.amount, e.type, e.category, e.sub].concat(withAcc ? [e.account] : [], withLoc ? [e.location || ''] : []))));
  return rows;
}
