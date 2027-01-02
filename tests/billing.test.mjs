// node tests/billing.test.mjs (also discovered by node --test tests/*.test.mjs)
// Comprehensive Phase 1 billing engine + store.js + demoTransport + Api.gs VM + bridge/app integration tests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');

// Minimal browser globals for store.js / db.js / api.js (localStorage fallback).
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
  clear: () => { mem.clear(); },
  key: (i) => [...mem.keys()][i] || null,
  get length() { return mem.size; },
};
if (!globalThis.window) {
  globalThis.window = { addEventListener: () => {}, removeEventListener: () => {} };
}
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });

const billing = await import('../js/billing.js');
const inst = await import('../js/installments.js');
const util = await import('../js/util.js');
const store = await import('../js/store.js');
const api = await import('../js/api.js');
const { parseMessages, parseInstallmentSms } = await import('../js/quick.js');

let passed = 0;
let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log('ok  :', name);
  } catch (err) {
    failed++;
    console.log('FAIL:', name, '->', err && err.message ? err.message : err);
  }
}

function resetLocal({ online = true } = {}) {
  mem.clear();
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: online }, configurable: true });
}

function seedRemoteStore(serverObj) {
  mem.set('el_demo_server', JSON.stringify(serverObj));
}

function makeBaseServer(overrides = {}) {
  return {
    firstStart: 0,
    months: ['2026-10', '2026-11', '2026-12'],
    entries: [],
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 100000, dueDays: 28, balanceAnchor: null, balanceAnchorDate: '' },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    subscriptions: [],
    installments: [],
    cats: {
      Food: ['Groceries', 'Dining Out'],
      Bills: ['Mobile', 'Internet', 'Fees'],
      Shopping: ['Electronics', 'Clothes'],
      Installments: ['Installment', 'Fees & interest'],
    },
    prefs: {},
    billingStatements: [],
    billingLedgerMeta: [],
    ...overrides,
  };
}

// Helper to run apps-script/Api.gs inside an isolated in-memory Sheets mock.
function makeApiGsMock({ tz = 'Africa/Cairo' } = {}) {
  const src = fs.readFileSync(path.join(rootDir, 'apps-script', 'Api.gs'), 'utf8')
    .replace("var API_KEY = 'PASTE-YOUR-SECRET-KEY-HERE';", "var API_KEY = 'test-key';");
  const appendLog = [];
  const formatLog = [];
  class Range {
    constructor(sh, r, c, nr, nc) { this.sh = sh; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
    _each(fn) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) fn(this.r + i, this.c + j, i, j); }
    getValues() { const o = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh.get(this.r + i, this.c + j)); o.push(row); } return o; }
    getValue() { return this.sh.get(this.r, this.c); }
    setValues(v) { this._each((r, c, i, j) => this.sh.set(r, c, v[i][j])); return this; }
    setValue(v) { this._each((r, c) => this.sh.set(r, c, v)); return this; }
    setFormula(f) { this.sh.set(this.r, this.c, f); return this; }
    getFormula() { const v = this.sh.get(this.r, this.c); return typeof v === 'string' && v.charAt(0) === '=' ? v : ''; }
    setFormulas(v) { this._each((r, c, i, j) => this.sh.set(r, c, v[i][j])); return this; }
    clearContent() { this._each((r, c) => this.sh.set(r, c, '')); return this; }
    sort({ column }) {
      const rows = this.getValues();
      const val = (x) => (x[column - 1] instanceof Date ? x[column - 1].getTime() : x[column - 1]);
      rows.sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0));
      this.setValues(rows); return this;
    }
    setNumberFormat(fmt) { formatLog.push({ sheet: this.sh.name, r: this.r, c: this.c, nr: this.nr, nc: this.nc, fmt }); return this; }
    setFontWeight() { return this; }
  }
  class Sheet {
    constructor(ss, name) { this.ss = ss; this.name = name; this.cells = new Map(); this.maxRows = 100; this.maxCols = 26; this.hidden = new Set(); this.rules = []; this.hiddenSheet = false; }
    get(r, c) { const v = this.cells.get(r + ':' + c); return v === undefined ? '' : v; }
    set(r, c, v) { if (v === '' || v === null || v === undefined) this.cells.delete(r + ':' + c); else this.cells.set(r + ':' + c, v); }
    getName() { return this.name; }
    setName(n) { this.name = n; }
    getRange(a, b, c, d) {
      if (typeof a === 'string') {
        const m = /^([A-Z])(\d+)(?::([A-Z])(\d+))?$/.exec(a);
        const c1 = m[1].charCodeAt(0) - 64, r1 = +m[2];
        const c2 = m[3] ? m[3].charCodeAt(0) - 64 : c1, r2 = m[4] ? +m[4] : r1;
        return new Range(this, r1, c1, r2 - r1 + 1, c2 - c1 + 1);
      }
      return new Range(this, a, b, c || 1, d || 1);
    }
    getLastRow() { let m = 0; for (const k of this.cells.keys()) m = Math.max(m, +k.split(':')[0]); return m; }
    getLastColumn() { let m = 0; for (const k of this.cells.keys()) m = Math.max(m, +k.split(':')[1]); return m; }
    getMaxRows() { return this.maxRows; }
    getMaxColumns() { return this.maxCols; }
    insertColumnsAfter(a, n) { this.maxCols += n; }
    insertRowsAfter(a, n) { this.maxRows += n; }
    deleteRow(row) {
      const nc = new Map();
      for (const [k, v] of this.cells) { const [r, c] = k.split(':').map(Number); if (r < row) nc.set(k, v); else if (r > row) nc.set((r - 1) + ':' + c, v); }
      this.cells = nc;
    }
    copyTo(ss) { const s = new Sheet(ss, 'Copy of ' + this.name); s.cells = new Map(this.cells); s.rules = this.rules.slice(); s.hidden = new Set(this.hidden); ss.sheets.push(s); return s; }
    getConditionalFormatRules() { return this.rules; }
    setConditionalFormatRules(r) { this.rules = r; }
    isColumnHiddenByUser(c) { return this.hidden.has(c); }
    hideColumns(c) { this.hidden.add(c); }
    setFrozenRows() {}
    appendRow(arr) { appendLog.push(this.name); const r = this.getLastRow() + 1; arr.forEach((v, i) => this.set(r, i + 1, v)); }
    setColumnWidths() {}
    getIndex() { return this.ss.sheets.indexOf(this) + 1; }
    hideSheet() { this.hiddenSheet = true; }
    setColumnWidth() {}
  }
  const ss = {
    sheets: [], active: null,
    getSheets() { return this.sheets; },
    getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; },
    insertSheet(n) { const s = new Sheet(this, n); this.sheets.push(s); return s; },
    setActiveSheet(s) { this.active = s; },
    moveActiveSheet(pos) { const i = this.sheets.indexOf(this.active); this.sheets.splice(i, 1); this.sheets.splice(pos - 1, 0, this.active); },
    getNumSheets() { return this.sheets.length; },
    getSpreadsheetTimeZone() { return tz; },
  };
  const cat = ss.insertSheet('Categories');
  ['Categories', 'Food', 'Bills', 'Income'].forEach((v, i) => cat.set(1, i + 1, v));
  cat.set(2, 2, 'Groceries');
  cat.set(2, 3, 'Fees');
  cat.set(2, 4, 'Income');
  ss.insertSheet('Summary');
  const rule = { whenFormulaSatisfied() { return this; }, setBackground() { return this; }, setFontColor() { return this; }, setRanges() { return this; }, build() { return {}; } };
  let uuidN = 0;
  const g = {
    SpreadsheetApp: { getActive: () => ss, newConditionalFormatRule: () => Object.assign({}, rule), flush() {} },
    Utilities: {
      getUuid: () => 'uuid-' + (++uuidN),
      formatDate: (d, zone, f) => {
        const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: zone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' });
        const pts = fmt.formatToParts(d);
        const y = pts.find((p) => p.type === 'year').value;
        const m = pts.find((p) => p.type === 'month').value;
        const day = pts.find((p) => p.type === 'day').value;
        return f === 'yyyy-MM' ? `${y}-${m}` : `${y}-${m}-${day}`;
      },
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { createTextOutput: (s) => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 1 } },
    console,
    PropertiesService: (() => { const m = new Map(); return { getScriptProperties: () => ({ getProperty: (k) => (m.has(k) ? m.get(k) : null), setProperty: (k, v) => m.set(k, v) }) }; })(),
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => '' }) },
    ScriptApp: { getScriptId: () => 'S1', getOAuthToken: () => 't', getService: () => ({ getUrl: () => '' }) },
  };
  const api = new Function(...Object.keys(g), src + ';return {doPost, setPref_, saveBillingStatement_, saveBillingLedgerMeta_, saveBillingLedgerMetaBatch_}')(...Object.values(g));
  const call = (action, extra = {}, key = 'test-key') => JSON.parse(api.doPost({ postData: { contents: JSON.stringify({ key, action, ...extra }) } }).s);
  const callToken = (token, action = 'view') => JSON.parse(api.doPost({ postData: { contents: JSON.stringify({ token, action }) } }).s);
  return { ss, src, call, callToken, appendLog, formatLog };
}

// =========================================================================
// 1. Assignment boundaries, short-month clamping, transactionDate vs postingDate, effectivePayByDate
// =========================================================================
await check('1. statement assignment boundaries (8/9 cutoff, Jan rollover)', () => {
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB', cutoffDay: 8, dueDay: 5, dueMonthOffset: 1 });
  assert.equal(billing.statementFor('2026-12-08', card).key, '2026-12');
  assert.equal(billing.statementFor('2026-12-09', card).key, '2027-01');
  assert.equal(billing.statementFor('2027-01-08', card).key, '2027-01');
  assert.equal(billing.statementFor('2027-01-09', card).key, '2027-02');
  const dec = billing.statementPeriod('2026-12', card);
  assert.equal(dec.periodStart, '2026-11-09');
  assert.equal(dec.periodEnd, '2026-12-08');
  assert.equal(dec.dueDate, '2027-01-05');
});

await check('1b. short-month clamping (cutoffDay 31) and effectivePayByDate override', () => {
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB', cutoffDay: 31, dueDay: 31, dueMonthOffset: 1 });
  const feb = billing.statementPeriod('2026-02', card);
  assert.equal(feb.periodEnd, '2026-02-28');
  assert.equal(feb.dueDate, '2026-03-31');
  const febLeap = billing.statementPeriod('2028-02', card);
  assert.equal(febLeap.periodEnd, '2028-02-29');
  const ov = billing.statementFor('2026-12-05', billing.createCardConfig({ id: 'c1', cutoffDay: 8, dueDay: 5 }), { 'c1:2026-12': { effectivePayByDate: '2027-01-06' } });
  assert.equal(ov.dueDate, '2027-01-05');
  assert.equal(ov.effectivePayByDate, '2027-01-06');
});

await check('1c. transactionDate governs assignment over postingDate', () => {
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB', cutoffDay: 8, dueDay: 5 });
  const res = billing.computeCardBilling({
    card,
    transactions: [
      { id: 't1', txType: 'purchase', transactionDate: '2026-12-08', postingDate: '2026-12-10', amountPiasters: 10000 },
    ],
    asOfDate: '2026-12-20',
  });
  const dec = res.statements.find((s) => s.key === '2026-12');
  const jan = res.statements.find((s) => s.key === '2027-01');
  assert.equal(dec.purchases, 10000);
  assert.equal(jan.purchases, 0);
});

// =========================================================================
// 2. CIB Platinum Oct-26 / Nov-26 / Dec-26 fixtures (including ±0.01 min variance)
// =========================================================================
await check('2. CIB Platinum Oct-26, Nov-26, Dec-26 statement fixtures & ±0.01 min variance note', () => {
  const card = billing.createCardConfig({
    id: 'cib-plat',
    name: 'CIB Platinum',
    cutoffDay: 8,
    dueDay: 5,
    dueMonthOffset: 1,
    minPaymentPercent: 5,
    seedStatementKey: '2026-10',
    seedDate: '2026-10-08',
    seedDueDate: '2026-11-05',
    openingBalanceSeed: billing.toPiasters('7,864.68'),
    seedMinimumDue: billing.toPiasters('393.23'),
  });
  assert.equal(billing.floorToPiaster(billing.toPiasters('7,864.68'), 5), billing.toPiasters('393.23'));
  assert.equal(billing.floorToPiaster(billing.toPiasters('16,800.95'), 5), billing.toPiasters('840.04'));

  const res = billing.computeCardBilling({
    card,
    transactions: [
      { id: 'p-oct', txType: 'payment', effectiveDate: '2026-11-02', transactionDate: '2026-11-02', amountPiasters: billing.toPiasters('7,864.68') },
      { id: 'nov-spend', txType: 'purchase', transactionDate: '2026-10-20', amountPiasters: billing.toPiasters('16,800.95') },
      { id: 'p-dec', txType: 'payment', effectiveDate: '2026-12-03', transactionDate: '2026-12-03', amountPiasters: billing.toPiasters('27,895.00') },
      { id: 'dec-spend', txType: 'purchase', transactionDate: '2026-11-15', amountPiasters: billing.toPiasters('16,764.88') },
    ],
    asOfDate: '2026-12-20',
  });
  const oct = res.statements.find((s) => s.key === '2026-10');
  const nov = res.statements.find((s) => s.key === '2026-11');
  const dec = res.statements.find((s) => s.key === '2026-12');
  assert.equal(oct.status, 'paid');
  assert.equal(oct.minimumDue, 39323);
  assert.equal(nov.totalDue, 1680095);
  assert.equal(nov.minimumDue, 84004);
  assert.equal(nov.status, 'paid');
  assert.equal(dec.prepaymentsApplied, 2789500 - 1680095);
  assert.equal(dec.totalDue, 567083);
  const bankMin = billing.toPiasters('283.53');
  assert.ok(Math.abs(dec.minimumDue - bankMin) <= 1, `Dec-26 min within ±0.01 (calc=${billing.fromPiasters(dec.minimumDue)}, bank=${billing.fromPiasters(bankMin)})`);
  console.log(`      note: Dec-26 minimum variance calc=${billing.fromPiasters(dec.minimumDue)} vs bank=${billing.fromPiasters(bankMin)} (diff=${dec.minimumDue - bankMin} piaster)`);
  assert.equal(res.totalOwed, res.ledgerIdentityTotal);
});

// =========================================================================
// 3. Full payment by effectivePayByDate & late payment detection
// =========================================================================
await check('3. full payment on-time vs late against effectivePayByDate', () => {
  const card = billing.createCardConfig({ id: 'c1', cutoffDay: 8, dueDay: 5, seedStatementKey: '2026-11', seedDate: '2026-11-08', seedDueDate: '2026-12-05', openingBalanceSeed: 100000 });
  const base = billing.computeCardBilling({ card, transactions: [], asOfDate: '2026-12-06' });
  const simOnTime = billing.simulatePayment({ card, billing: base, preset: 'statementInFull', effectiveDate: '2026-12-06' });
  assert.equal(simOnTime.onTimeForAllClosed, false);
  const resWithExt = billing.computeCardBilling({
    card,
    statementMeta: { 'c1:2026-11': { effectivePayByDate: '2026-12-07' } },
    transactions: [{ id: 'p1', txType: 'payment', effectiveDate: '2026-12-06', amountPiasters: 100000 }],
    asOfDate: '2026-12-10',
  });
  const s = resWithExt.statements.find((x) => x.key === '2026-11');
  assert.equal(s.paidByDueDate, 100000);
  assert.equal(s.status, 'paid');
});

// =========================================================================
// 4. Overpayment/prepayment & negative credit balance carryover
// =========================================================================
await check('4. overpayment prepays open cycle without polluting closed paidAmount; credit balance minDue=0', () => {
  const card = billing.createCardConfig({
    id: 'c1',
    cutoffDay: 8,
    dueDay: 5,
    seedStatementKey: '2026-12',
    seedDate: '2026-12-08',
    seedDueDate: '2027-01-05',
    openingBalanceSeed: billing.toPiasters('5,670.83'),
  });
  const res = billing.computeCardBilling({
    card,
    transactions: [
      { id: 'cur', txType: 'purchase', transactionDate: '2026-12-12', amountPiasters: billing.toPiasters('22,029.17') },
      { id: 'pay', txType: 'payment', effectiveDate: '2026-12-20', amountPiasters: billing.toPiasters('15,000.00') },
    ],
    asOfDate: '2026-12-25',
  });
  const dec = res.statements.find((s) => s.key === '2026-12');
  const jan = res.statements.find((s) => s.key === '2027-01');
  assert.equal(dec.paidAmount, billing.toPiasters('5,670.83'));
  assert.equal(jan.prepaymentsApplied, billing.toPiasters('9,329.17'));
  assert.equal(res.totalOwed, billing.toPiasters('12,700.00'));
  assert.equal(res.totalOwed, res.ledgerIdentityTotal);

  const credit = billing.computeCardBilling({
    card,
    transactions: [{ id: 'bigpay', txType: 'payment', effectiveDate: '2026-12-20', amountPiasters: billing.toPiasters('10,000.00') }],
    asOfDate: '2026-12-25',
  });
  assert.ok(credit.totalOwed < 0);
  assert.equal(credit.currentStatement.minimumDue, 0);
  assert.equal(credit.currentStatement.status, 'credit');
});

// =========================================================================
// 5. Partial payment & carryover identities
// =========================================================================
await check('5. partial payment leaves statement partiallyPaid and preserves identities 1 & 2', () => {
  const card = billing.createCardConfig({ id: 'c1', cutoffDay: 8, dueDay: 5, seedStatementKey: '2026-11', seedDate: '2026-11-08', openingBalanceSeed: 200000 });
  const res = billing.computeCardBilling({
    card,
    transactions: [
      { id: 'pay1', txType: 'payment', effectiveDate: '2026-11-20', amountPiasters: 50000 },
      { id: 'tx1', txType: 'purchase', transactionDate: '2026-11-25', amountPiasters: 80000 },
    ],
    asOfDate: '2026-12-01',
  });
  assert.equal(res.closedStatements[0].status, 'partiallyPaid');
  assert.equal(res.closedStatements[0].paidAmount, 50000);
  assert.equal(res.totalOwed, 230000);
  assert.equal(res.totalOwed, res.ledgerIdentityTotal);
  assert.equal(res.totalOwed, res.closedUnpaidTotal + res.currentCycleNet);
});

// =========================================================================
// 6. Predicted recurring fee + prior-month dating (Jan->Dec rollover) + confirmPredictedFee templateId
// =========================================================================
await check('6. predicted fee display-only, Jan->Dec rollover, and confirmPredictedFee dedup via store.js', async () => {
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB Platinum', cutoffDay: 8, dueDay: 5 });
  const tpl = { id: 'tpl-sol', cardId: 'c1', name: 'Solidarity insurance', feeType: 'solidarityInsurance', amountPiasters: 2500, dayOfMonth: 15, enabled: true };
  const gen = billing.generatePredictedFees({ card, templates: [tpl], statementKey: '2027-01', existingEntries: [] });
  assert.equal(gen.length, 1);
  assert.equal(gen[0].transactionDate, '2026-12-15');
  assert.equal(gen[0].status, 'predicted');

  const computed = billing.computeCardBilling({ card, transactions: gen, asOfDate: '2026-12-20' });
  assert.equal(computed.totalOwed, 0);
  assert.equal(computed.currentStatement.fees, 0);
  assert.equal(computed.predictedFees.length, 1);

  resetLocal();
  seedRemoteStore(makeBaseServer({ prefs: { schemaVersion: 2, billingCards: [card], recurringFeeTemplates: [tpl] } }));
  await store.init();
  await store.connect({ demo: true });
  const before = store.getBillingSummary('c1', '2026-12-20');
  assert.equal(before.predictedFees.length, 1);
  assert.equal(before.totalOwed, 0);

  const feeEntryId = store.confirmPredictedFee(before.predictedFees[0]);
  assert.ok(feeEntryId);
  const after = store.getBillingSummary('c1', '2026-12-20');
  assert.equal(after.totalOwed, 2500);
  assert.equal(after.predictedFees.length, 0);
  assert.equal(store.getState().billing.ledgerMeta[feeEntryId].templateId, 'tpl-sol');
});

// =========================================================================
// 7. Reconciliation lock, unexplainedDifference, CRUD locks & atomic addMany
// =========================================================================
await check('7. reconciliation lock, unexplainedDifference, CRUD guards, atomic addMany, validateEppConversion', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5, seedStatementKey: '2026-10', seedDate: '2026-10-08', openingBalanceSeed: 100000 });
  seedRemoteStore(makeBaseServer({
    entries: [
      { id: 'tx-nov', date: '2026-11-01', description: 'Dinner', amount: 500, type: 'Expense', category: 'Food', sub: 'Dining Out', account: 'CIB Platinum' },
      { id: 'tx-dec', date: '2026-12-01', description: 'Coffee', amount: 100, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
  }));
  await store.init();
  await store.connect({ demo: true });
  store.reconcileStatement('c1', '2026-11', { bankTotalDue: 60000, lock: true });
  const sum = store.getBillingSummary('c1', '2026-12-20');
  const nov = sum.statements.find((s) => s.key === '2026-11');
  assert.equal(nov.totalDue, 60000);
  assert.equal(nov.unexplainedDifference, 10000);

  // Blocked add / edit / delete / restoreTrash / confirmReviewItem on locked statement
  assert.throws(() => store.addEntry({ date: '2026-11-02', description: 'Locked', amount: 10, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' }), /locked/i);
  assert.throws(() => store.updateEntry('tx-nov', { date: '2026-11-01', description: 'Edit', amount: 600, type: 'Expense', category: 'Food', sub: 'Dining Out', account: 'CIB Platinum' }), /locked/i);
  assert.throws(() => store.deleteEntry('tx-nov'), /locked/i);

  // Moving unlocked entry into locked cycle fails
  assert.throws(() => store.updateEntry('tx-dec', { date: '2026-11-03', description: 'Move in', amount: 100, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' }), /locked/i);

  // Atomic addMany leaves queue untouched if one entry hits locked statement
  const qLenBefore = store.getState().queue.length;
  assert.throws(() => store.addMany([
    { date: '2026-12-15', description: 'Valid', amount: 50, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
    { date: '2026-11-04', description: 'Bad', amount: 50, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
  ]), /locked/i);
  assert.equal(store.getState().queue.length, qLenBefore);

  // Reopen -> delete -> re-lock -> restoreTrash must fail without consuming trash
  store.reopenStatement('c1', '2026-11');
  const trashId = store.deleteEntry('tx-nov');
  store.reconcileStatement('c1', '2026-11', { bankTotalDue: 60000, lock: true });
  assert.throws(() => store.restoreTrash(trashId), /locked/i);
  assert.ok(store.getState().trash.some((t) => t.trashId === trashId));

  // confirmReviewItem blocked when locked
  store.reopenStatement('c1', '2026-11');
  const revId = store.addEntry({ date: '2026-11-02', description: 'Misc credit', amount: 200, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' }, { needsReview: true, txType: 'refund' });
  store.reconcileStatement('c1', '2026-11', { bankTotalDue: 60000, lock: true });
  assert.throws(() => store.confirmReviewItem(revId, { txType: 'payment' }), /locked/i);

  // validateEppConversion checks cardId:key and <= seedStatementKey
  const eppLocked = billing.validateEppConversion({ card, amountPiasters: 100000, months: 12, enrollmentStatementKey: '2026-11', statementMetaMap: store.getState().billing.statements });
  assert.equal(eppLocked.ok, false);
  const eppSeed = billing.validateEppConversion({ card, amountPiasters: 100000, months: 12, enrollmentStatementKey: '2026-10', statementMetaMap: {} });
  assert.equal(eppSeed.ok, false);
});

// =========================================================================
// 8. Calendar vs billing split across 1–8 Dec and 9–31 Dec
// =========================================================================
await check('8. calendar vs billing split (1–8 Dec vs 9–31 Dec)', () => {
  const card = billing.createCardConfig({ id: 'c1', cutoffDay: 8, dueDay: 5 });
  const split = billing.computeCalendarVsBillingSplit({
    card,
    calendarMonthKey: '2026-12',
    transactions: [
      { id: 'a', txType: 'purchase', transactionDate: '2026-12-03', amountPiasters: 10000 },
      { id: 'b', txType: 'purchase', transactionDate: '2026-12-15', amountPiasters: 25000 },
      { id: 'p', txType: 'payment', transactionDate: '2026-12-20', amountPiasters: 99999 },
    ],
  });
  assert.equal(split.calendarTotal, 35000);
  assert.equal(split.beforeCutoff.total, 10000);
  assert.equal(split.afterCutoff.total, 25000);
});

// =========================================================================
// 9. Custom seedDate (both directions + periodStart = seedDate + 1 + needsReconciliation), Stage A/B, batch
// =========================================================================
await check('9. custom seedDate scoping both directions, periodStart = seedDate + 1, seed needsReconciliation (RL2/RL3)', () => {
  const card = billing.createCardConfig({
    id: 'c1',
    cutoffDay: 8,
    dueDay: 5,
    seedStatementKey: '2026-11',
    seedDate: '2026-11-12',
    openingBalanceSeed: 50000,
  });
  const res = billing.computeCardBilling({
    card,
    statementMeta: { 'c1:2026-11': { needsReconciliation: true, locked: false } },
    transactions: [
      // Nominal stmtKey = 2026-12 (> seedKey), YET txDate <= seedDate -> MUST be excluded!
      { id: 'pre', txType: 'purchase', transactionDate: '2026-11-10', statementKey: '2026-12', amountPiasters: 9999 },
      { id: 'post', txType: 'purchase', transactionDate: '2026-11-14', amountPiasters: 15000 },
    ],
    asOfDate: '2026-11-20',
  });
  assert.ok(res.excludedHistoricalIds.includes('pre'));
  const seed = res.statements.find((s) => s.key === '2026-11');
  const next = res.statements.find((s) => s.key === '2026-12');
  assert.equal(seed.needsReconciliation, true);
  assert.equal(seed.totalDue, 50000);
  assert.equal(next.periodStart, '2026-11-13');
  assert.equal(next.purchases, 15000);

  // Reverse direction: seedDate < nominal periodEnd (2026-11-05 < 2026-11-08)
  const cardEarly = billing.createCardConfig({ id: 'c2', cutoffDay: 8, seedStatementKey: '2026-11', seedDate: '2026-11-05', openingBalanceSeed: 10000 });
  const r2 = billing.computeCardBilling({
    card: cardEarly,
    transactions: [{ id: 'after-seed', txType: 'purchase', transactionDate: '2026-11-07', statementKey: '2026-11', amountPiasters: 4000 }],
    asOfDate: '2026-11-20',
  });
  assert.equal(r2.statements.find((s) => s.key === '2026-12').purchases, 4000);
  assert.equal(r2.statements.find((s) => s.key === '2026-12').periodStart, '2026-11-06');
});

await check('9b. Stage A idempotency, card-only migration, needsReview refund, queue folding, batch, Stage B clears balanceAnchor', async () => {
  resetLocal();
  const entries = [
    { id: 'c-exp', date: '2026-12-01', description: 'Shop', amount: 300, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
    { id: 'c-amb', date: '2026-12-02', description: 'Amazon return', amount: 50, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    { id: 'cash-exp', date: '2026-12-02', description: 'Taxi', amount: 25, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Cash' },
  ];
  // Include >200 entries to verify 200-row batch chunking.
  for (let i = 0; i < 205; i++) {
    entries.push({ id: `bulk-${i}`, date: '2026-12-03', description: `B${i}`, amount: 1, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' });
  }
  seedRemoteStore(makeBaseServer({
    entries,
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 100000, balanceAnchor: 5000, balanceAnchorDate: '2026-11-08' },
      { name: 'Temp Card', type: 'card', limit: 0, archived: false },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  // Pending v1 deleteAccount op before Stage A
  store.deleteAccount('Temp Card', 'Cash');
  const m1 = await store.runStageAMigration();
  assert.equal(m1.cardsMigrated, 1, 'cash & deleted Temp Card skipped');
  assert.equal(m1.needsReviewCount, 1, 'ambiguous card Income flagged needsReview');
  const batches = store.getState().queue.filter((o) => o.type === 'saveBillingLedgerMetaBatch');
  assert.equal(batches.length, 2, '207 card entries chunked into 2 batches (<=200 each)');
  assert.ok(batches.every((b) => b.items.length <= 200));

  // Idempotent re-run creates 0 new meta items
  const m2 = await store.runStageAMigration();
  assert.equal(m2.metaCreated, 0);

  // Sync Stage A to demoTransport
  await store.sync();
  await store.sync();
  assert.equal(store.getState().remoteSchemaVersion, 2);

  // Stage B preview & confirmed apply clears balanceAnchor
  const cardId = store.getState().billing.cards[0].id;
  const prev = store.previewStageBSeedSetup({ cardId, seedStatementKey: '2026-11', seedDate: '2026-11-08', openingBalanceSeed: 100000 });
  assert.equal(prev.diff.balanceAnchorBefore, 5000);
  assert.equal(prev.diff.balanceAnchorAfter, null);
  assert.throws(() => store.applyStageBSeedSetup({ cardId, confirmed: false, seedStatementKey: '2026-11', seedDate: '2026-11-08', openingBalanceSeed: 100000 }), /confirmation/i);
  store.applyStageBSeedSetup({ cardId, confirmed: true, seedStatementKey: '2026-11', seedDate: '2026-11-08', openingBalanceSeed: 100000 });
  const acc = store.view().accounts.find((a) => a.name === 'CIB Platinum');
  assert.equal(acc.balanceAnchor, null);
  assert.equal(acc.balanceAnchorDate, '');
  await store.sync();
  const remoteAcc = JSON.parse(mem.get('el_demo_server')).accounts.find((a) => a.name === 'CIB Platinum');
  assert.equal(remoteAcc.balanceAnchor, null);
});

// =========================================================================
// 10. Multi-card, RM1 live e.account & deleteAccount, availableCredit, EPP, cash advance FIFO
// =========================================================================
await check('10. multi-card isolation, simulatePayment refuses all, RM1 live account beats stale meta.cardId & deleteAccount', async () => {
  assert.throws(() => billing.simulatePayment({ card: 'all', billing: null }), /single credit card/i);
  resetLocal();
  const cardA = billing.createCardConfig({ id: 'card-a', name: 'Card A Renamed', accountName: 'Card A', cutoffDay: 8, dueDay: 5, creditLimit: 500000 });
  const cardB = billing.createCardConfig({ id: 'card-b', name: 'Card B', accountName: 'Card B', cutoffDay: 20, dueDay: 15, creditLimit: 300000 });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'Card A', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 5000 },
      { name: 'Card B', type: 'card', limit: 0, archived: false, closingDay: 20, creditLimit: 3000 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'e-stale-cash', date: '2026-12-05', description: 'Now cash', amount: 200, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Cash' },
      { id: 'e-stale-b', date: '2026-12-25', description: 'Now B', amount: 300, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Card B' },
      { id: 'e-a', date: '2026-12-05', description: 'On A', amount: 150, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Card A' },
    ],
    prefs: { schemaVersion: 2, billingCards: [cardA, cardB] },
    billingLedgerMeta: [
      { entryId: 'e-stale-cash', cardId: 'card-a', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-05' },
      { entryId: 'e-stale-b', cardId: 'card-a', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-25' },
      { entryId: 'e-a', cardId: 'card-a', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-05' },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  const sumA = store.getBillingSummary('card-a', '2026-12-26');
  const sumB = store.getBillingSummary('card-b', '2026-12-26');
  assert.equal(sumA.totalOwed, 15000, 'stale meta pointing to card-a ignored for Cash & Card B entries');
  assert.equal(sumB.totalOwed, 30000);
  // Card B cutoff 20: 2026-12-25 belongs to 2027-01 (recomputed!)
  assert.equal(sumB.statements.find((s) => s.key === '2027-01').purchases, 30000);

  // deleteAccount Card B -> Card A reassigns e-stale-b & recomputes statementKey (2026-12-25 > cutoff 8 => 2027-01)
  store.deleteAccount('Card B', 'Card A');
  assert.ok(!store.getState().billing.cards.some((c) => c.id === 'card-b'));
  assert.equal(store.getState().billing.ledgerMeta['e-stale-b'].cardId, 'card-a');
  assert.equal(store.getState().billing.ledgerMeta['e-stale-b'].statementKey, '2027-01');

  // deleteAccount Card C -> Cash cleans card & meta
  store.addAccount('Card C', 'card', 0);
  const cardC = store.saveBillingCard({ id: 'card-c', name: 'Card C', accountName: 'Card C', cutoffDay: 8 });
  const ec = store.addEntry({ date: '2026-12-10', description: 'Temp', amount: 40, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Card C' });
  store.deleteAccount('Card C', 'Cash');
  assert.ok(!store.getState().billing.cards.some((c) => c.id === cardC.id));
  assert.equal(store.getState().billing.ledgerMeta[ec], undefined);
});

await check('10b. availableCredit clamped [0, limit], EPP terms (500/3-60/+1/5%/no 105% min double-count) & rate plan via buildBillingInputs', async () => {
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB Platinum', cutoffDay: 8, dueDay: 5, creditLimit: 100000 });
  const over = billing.computeCardBilling({ card, transactions: [{ id: 'x', txType: 'purchase', transactionDate: '2026-12-01', amountPiasters: 150000 }], asOfDate: '2026-12-10' });
  assert.equal(over.availableCredit, 0);
  const cred = billing.computeCardBilling({ card, transactions: [{ id: 'p', txType: 'payment', effectiveDate: '2026-12-01', amountPiasters: 50000 }], asOfDate: '2026-12-10' });
  assert.equal(cred.availableCredit, 100000);

  // Min due with EPP slice: 1000 revolving + 500 EPP = 1500 total -> 5% of 1000 (50) + 500 = 550 (NOT 5% of 1500 + 500!)
  assert.equal(billing.computeMinimumDue({ totalDue: 150000, postedEppSlices: 50000, minPaymentPercent: 5 }), 55000);
  const settle = billing.computeEarlySettlement({ remainingPrincipalPiasters: 100000, card });
  assert.equal(settle.feePiasters, 5000);
  assert.equal(settle.totalSettlementPiasters, 105000);

  // postedVsUnpostedSlices in installments.js
  const slices = inst.postedVsUnpostedSlices({ id: 'p1', principal: 12000, months: 6, start: '2026-11' }, '2026-12', 8);
  assert.equal(slices.posted.length, 2);
  assert.equal(slices.unposted.length, 4);
  assert.equal(slices.postedPrincipal + slices.unpostedPrincipal, 12000);

  // Rate-based plan (monthly: 0, rate: 24% annual) preserved through store.buildBillingInputs()
  resetLocal();
  seedRemoteStore(makeBaseServer({
    entries: [{ id: 'orig-1', date: '2026-11-15', description: 'Laptop', amount: 12000, type: 'Expense', category: 'Shopping', sub: 'Electronics', account: 'CIB Platinum' }],
    installments: [{ id: 'plan-rate', entryId: 'orig-1', label: 'Laptop', account: 'CIB Platinum', principal: 12000, months: 12, rateType: 'annual', rate: 24, feeType: '', fee: 0, start: '2026-12', monthly: 0, closed: '', paidOff: 0, settleFee: 5, payDay: 8 }],
    prefs: { schemaVersion: 2, billingCards: [billing.createCardConfig({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5 })] },
  }));
  await store.init();
  await store.connect({ demo: true });
  const inputs = store.buildBillingInputs('c1', '2026-12-08');
  assert.equal(inputs.installmentPlans[0].schedulePiasters[0].amount, 113472, '24% APR PMT 1134.72 preserved');
});

await check('10c. cash advance fee (4%/min 40), percent vs full min mode, card-wide FIFO payoff across 3+ cycles', () => {
  const card = billing.createCardConfig({ id: 'c1', cutoffDay: 8, dueDay: 5, monthlyInterestRate: 3.99, cashAdvanceFeePercent: 4, cashAdvanceFeeMin: 4000 });
  assert.equal(billing.computeCashAdvanceFee(50000, card), 4000, 'min EGP 40');
  assert.equal(billing.computeCashAdvanceFee(200000, card), 8000, '4% of EGP 2000');
  assert.equal(billing.computeMinimumDue({ totalDue: 100000, unpaidCashAdvance: 100000, minPaymentPercent: 5, cashAdvanceMinMode: 'percent' }), 5000);
  assert.equal(billing.computeMinimumDue({ totalDue: 100000, unpaidCashAdvance: 100000, minPaymentPercent: 5, cashAdvanceMinMode: 'full' }), 100000);

  const res = billing.computeCardBilling({
    card,
    transactions: [
      { id: 'ca1', txType: 'cashAdvance', transactionDate: '2026-10-01', amountPiasters: 100000 },
      { id: 'ca2', txType: 'cashAdvance', transactionDate: '2026-11-10', amountPiasters: 100000 },
      { id: 'pay1', txType: 'payment', effectiveDate: '2026-10-20', amountPiasters: 40000 },
      { id: 'pay2', txType: 'payment', effectiveDate: '2026-12-01', amountPiasters: 80000 },
      { id: 'pay3', txType: 'payment', effectiveDate: '2027-01-10', amountPiasters: 80000 },
    ],
    asOfDate: '2027-02-01',
  });
  assert.equal(res.hasActiveCashAdvance, false);
  assert.equal(res.allocationOrderUnverified, true);
  assert.equal(res.cashAdvanceLedger[0].paidOffDate, '2026-12-01');
  assert.equal(res.cashAdvanceLedger[1].paidOffDate, '2027-01-10');
  assert.ok(res.estimatedCashAdvanceInterestPiasters > 0);
  assert.equal(res.cashAdvancePaidEvents.length, 4, 'pay2 splits FIFO across ca1 (600) and ca2 (200)');
});

// =========================================================================
// 11. Refunds != payments
// =========================================================================
await check('11. refund reduces open cycle only, never closed paidAmount or minimumDue; simulator warns', () => {
  const card = billing.createCardConfig({
    id: 'c1',
    cutoffDay: 8,
    dueDay: 5,
    seedStatementKey: '2026-12',
    seedDate: '2026-12-08',
    openingBalanceSeed: billing.toPiasters('5,670.83'),
  });
  const res = billing.computeCardBilling({
    card,
    transactions: [
      { id: 'ref', txType: 'refund', transactionDate: '2026-12-12', amountPiasters: 100000 },
      { id: 'pay-net', txType: 'payment', effectiveDate: '2026-12-20', amountPiasters: billing.toPiasters('4,670.83') },
    ],
    asOfDate: '2026-12-25',
  });
  const dec = res.statements.find((s) => s.key === '2026-12');
  const jan = res.statements.find((s) => s.key === '2027-01');
  assert.equal(dec.paidAmount, billing.toPiasters('4,670.83'));
  assert.equal(dec.totalDue - dec.paidAmount, 100000, 'netting refund leaves 1,000 unpaid on closed statement');
  assert.equal(jan.refunds, 100000);
  assert.equal(res.totalOwed, billing.toPiasters('0'));

  const sim = billing.simulatePayment({ card, billing: res, customAmount: 100000, usingRefund: true, effectiveDate: '2026-12-25' });
  assert.ok(sim.warnings.some((w) => /refund/i.test(w)));
});

// =========================================================================
// 12. Sync, rollback, version guards & regressions (B1, B2a/b, RB1a/b, B3b, H4, H5, RM2, RM3, RL1-RL4, M3, M6, L1-L4, trailing sync)
// =========================================================================
await check('12. B1: inst-* entry counted 1x and txIdOf supports entryId-only objects', () => {
  const card = billing.createCardConfig({ id: 'c1', cutoffDay: 8 });
  const res = billing.computeCardBilling({
    card,
    transactions: [
      { entryId: 'orig-x', txType: 'purchase', transactionDate: '2026-11-10', amountPiasters: 60000 },
      { entryId: 'inst-px-1', txType: 'installment', transactionDate: '2026-12-08', amountPiasters: 10000 },
      { entryId: 'rev-1', txType: 'refund', needsReview: true, transactionDate: '2026-12-05', amountPiasters: 5000 },
    ],
    installmentPlans: [{ id: 'px', entryId: 'orig-x', cardId: 'c1', start: '2026-12', months: 6, principalPiasters: 60000 }],
    asOfDate: '2026-12-08',
  });
  assert.equal(res.statements.find((s) => s.key === '2026-12').installments, 10000, 'slice counted once, not twice');
  assert.ok(res.convertedSourceIds.includes('orig-x'));
  assert.ok(res.needsReviewIds.includes('rev-1'));
});

await check('12. B2a/B2b (AH1): offline rollback -> reload -> real store.sync() push mismatch & pull protection', async () => {
  resetLocal();
  seedRemoteStore(makeBaseServer({
    entries: [{ id: 'v1-e1', date: '2026-12-01', description: 'Original v1', amount: 100, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' }],
    prefs: { schemaVersion: 1 },
  }));
  await store.init();
  await store.connect({ demo: true });
  await store.runStageAMigration();
  await store.sync();
  await store.sync();
  assert.equal(store.getState().schemaVersion, 2);

  // Add a v2-only entry on remote after migration
  const remoteNow = JSON.parse(mem.get('el_demo_server'));
  remoteNow.entries.push({ id: 'v2-only', date: '2026-12-22', description: 'Remote v2 only', amount: 999, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' });
  remoteNow.prefs.schemaVersion = 2;
  mem.set('el_demo_server', JSON.stringify(remoteNow));

  // Roll back locally while remote is already v2
  await store.rollbackPreMigrationBackup();
  assert.equal(store.getState().rolledBackToV1, true);
  assert.equal(store.getState().readOnlySchema, true);
  assert.throws(() => store.addEntry({ date: '2026-12-20', description: 'Blocked', amount: 10, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' }), /Read-only/i);

  // Simulate offline rollback before discovering remote is v2, with a pending v1 queue op
  mem.set('el:schemaMeta', JSON.stringify({ schemaVersion: 1, remoteSchemaVersion: 1, scriptVersion: 20, rolledBackToV1: true }));
  mem.set('el:queue', JSON.stringify([{ type: 'add', id: 'v1-pending', opId: 'op-v1-pending', ts: Date.now(), data: { date: '2026-12-20', description: 'Offline v1', amount: 15, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Cash' } }]));
  await store.init();
  assert.equal(store.getState().rolledBackToV1, true);
  assert.equal(store.getState().readOnlySchema, false, 'before contacting remote, offline client only knows local remoteSchemaVersion=1');

  // Reconnect sync tries push with clientSchemaVersion=1 -> rejected by v2 remote, flips readOnlySchema=true
  await store.sync();
  assert.match(store.getState().error, /SCHEMA_VERSION_MISMATCH/);
  assert.equal(store.getState().remoteSchemaVersion, 2);
  assert.equal(store.getState().readOnlySchema, true);
  const remoteAfterPush = JSON.parse(mem.get('el_demo_server'));
  assert.ok(!remoteAfterPush.entries.some((e) => e.id === 'v1-pending'), 'v1 rollback push never overwrote remote v2');
  assert.ok(!store.getState().snap.entries.some((e) => e.id === 'v2-only'), 'local v1 snap preserved after mismatch');
  assert.equal(store.getState().billing.cards.length, 0, 'local v1 billing preserved after mismatch');

  // Subsequent sync runs pull -> AH1 guard MUST preserve restored v1 snap & billing
  await store.sync();
  assert.equal(store.getState().remoteSchemaVersion, 2);
  assert.equal(store.getState().readOnlySchema, true);
  assert.ok(!store.getState().snap.entries.some((e) => e.id === 'v2-only'), 'remote v2 pull did not overwrite restored v1 snap');
  assert.ok(store.getState().snap.entries.some((e) => e.id === 'v1-e1'));
  assert.equal(store.getState().billing.cards.length, 0, 'remote v2 pull did not overwrite restored v1 billing');

  // Reload from storage: stays rolled back & read-only with v1 snap intact
  await store.init();
  assert.equal(store.getState().rolledBackToV1, true);
  assert.equal(store.getState().readOnlySchema, true);
  assert.ok(!store.getState().snap.entries.some((e) => e.id === 'v2-only'));
});

await check('12. RB1a/RB1b: 2-device pull-then-write & offline-queue-then-sync advance to v2 without lockout', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8 });
  seedRemoteStore(makeBaseServer({ prefs: { schemaVersion: 2, billingCards: [card] } }));
  await store.init();
  // Device B starts fresh v1, connects (pulls v2 -> auto-advances to v2)
  await store.connect({ demo: true });
  assert.equal(store.getState().schemaVersion, 2);
  assert.equal(store.getState().readOnlySchema, false);
  const idA = store.addEntry({ date: '2026-12-10', description: 'DevB', amount: 50, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' });
  await store.sync();
  assert.ok(store.getState().billing.ledgerMeta[idA]);

  // RB1b: Device B queues offline card entry before discovering remote v2, then syncs -> advances & backfills meta
  resetLocal({ online: false });
  seedRemoteStore(makeBaseServer({ prefs: { schemaVersion: 2, billingCards: [card] } }));
  mem.set('el:cfg', JSON.stringify({ demo: true }));
  mem.set('el:snap', JSON.stringify({ categories: { order: ['Food'], map: { Food: ['Groceries'] } }, accounts: [{ name: 'CIB Platinum', type: 'card' }], months: ['2026-12'], entries: [], firstStart: 0 }));
  mem.set('el:schemaMeta', JSON.stringify({ schemaVersion: 1, remoteSchemaVersion: 1, rolledBackToV1: false }));
  await store.init();
  const offId = store.addEntry({ date: '2026-12-11', description: 'Offline card', amount: 75, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' });
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  await store.sync();
  assert.equal(store.getState().schemaVersion, 2);
  assert.equal(store.getState().readOnlySchema, false);
  assert.ok(store.getState().billing.ledgerMeta[offId], 'backfilled meta created after RB1b push');
  await store.sync(); // flushes backfilled saveBillingLedgerMeta
  const srv = JSON.parse(mem.get('el_demo_server'));
  assert.ok(srv.billingLedgerMeta.some((m) => m.entryId === offId));
});

await check('12. B3b: server-authoritative rebuild drops deleted remote billing items', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8 });
  seedRemoteStore(makeBaseServer({
    entries: [{ id: 'del-me', date: '2026-12-10', description: 'Gone', amount: 100, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' }],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: [{ entryId: 'del-me', cardId: 'c1', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-10' }],
  }));
  await store.init();
  await store.connect({ demo: true });
  assert.ok(store.getState().billing.ledgerMeta['del-me']);
  // Remote device deletes entry and meta
  const srv = JSON.parse(mem.get('el_demo_server'));
  srv.entries = [];
  srv.billingLedgerMeta = [];
  seedRemoteStore(srv);
  await store.sync();
  assert.equal(store.getState().billing.ledgerMeta['del-me'], undefined);
  assert.equal(store.getBillingSummary('c1', '2026-12-20').totalOwed, 0);
});

await check('12. H4: Api.gs v20 mock — writeTextRow_, zero appendRow in billing/prefs, col 14 TemplateID, ""->null, Date->yyyy-MM, schema guard, viewer RO', () => {
  const mk = makeApiGsMock({ tz: 'Africa/Cairo' });
  const r1 = mk.call('push', {
    clientSchemaVersion: 2,
    ops: [
      { opId: 'p1', type: 'setPref', id: 'pref-sv', key: 'schemaVersion', value: 2 },
      { opId: 's1', type: 'saveBillingStatement', id: 'c1:2026-12', data: { cardId: 'c1', key: '2026-12', effectivePayByDate: '2027-01-05', bankTotalDue: null, locked: false, needsReconciliation: false } },
      { opId: 'm1', type: 'saveBillingLedgerMetaBatch', id: 'b1', items: [{ entryId: 'e1', cardId: 'c1', txType: 'fee', status: 'confirmed', statementKey: '2026-12', transactionDate: '2026-12-01', templateId: 'tpl-1' }] },
      { opId: 'm2', type: 'saveBillingLedgerMetaBatch', id: 'b2', items: [{ entryId: 'e1', cardId: 'c1', txType: 'fee', status: 'confirmed', statementKey: '2026-12', transactionDate: '2026-12-01', templateId: 'tpl-1-upd' }] },
    ],
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.schemaVersion, 2);
  assert.equal(r1.billingStatements[0].bankTotalDue, null, '"" parses back as null, not 0');
  assert.equal(r1.billingLedgerMeta.length, 1, 'batch dedup by entryId');
  assert.equal(r1.billingLedgerMeta[0].templateId, 'tpl-1-upd', 'col 14 TemplateID persisted');
  assert.equal(mk.appendLog.length, 0, 'zero appendRow() calls in prefs/billing writers');

  // Inject Date object into Key & StatementKey to verify tz yyyy-MM formatting
  mk.ss.getSheetByName('BillingStatements').set(2, 2, new Date('2026-12-01T00:00:00+02:00'));
  mk.ss.getSheetByName('BillingLedgerMeta').set(2, 5, new Date('2027-01-01T00:00:00+02:00'));
  const pulled = mk.call('pull');
  assert.equal(pulled.billingStatements[0].key, '2026-12');
  assert.equal(pulled.billingLedgerMeta[0].statementKey, '2027-01');

  // Missing clientSchemaVersion defaults to 1 and is rejected against sheet v2
  const rej = mk.call('push', { ops: [] });
  assert.match(rej.error, /SCHEMA_VERSION_MISMATCH/);

  // Viewer token can read v2 snapshot but cannot push
  const vw = mk.call('shareCreate', { name: 'ReadOnly' });
  const vs = mk.callToken(vw.token, 'view');
  assert.equal(vs.schemaVersion, 2);
  assert.equal(vs.billingLedgerMeta[0].templateId, 'tpl-1-upd');
  assert.equal(mk.callToken(vw.token, 'push').ok, false);
});

await check('12. H5 & RM2: v19 live Sheet blocks Stage A & holds v20 ops without retry loop; pre-sync non-demo migration rejected', async () => {
  resetLocal();
  const realFetch = globalThis.fetch;
  let calls = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    return {
      ok: true,
      json: async () => ({
        ok: true,
        categories: { order: ['Food'], map: { Food: ['Groceries'] } },
        accounts: [{ name: 'CIB Platinum', type: 'card', limit: 0, archived: false }],
        subscriptions: [],
        installments: [],
        prefs: {},
        firstStart: 0,
        months: ['2026-12'],
        entries: [],
        scriptVersion: 19,
        applied: (body.ops || []).map((o) => o.opId),
        rejected: [],
      }),
    };
  };
  try {
    mem.set('el:cfg', JSON.stringify({ url: 'https://script.example/exec', key: 'k' }));
    await store.init();
    // RM2: pre-sync non-demo migration rejected
    await assert.rejects(() => store.runStageAMigration(), /Sync once before migrating/i);
    await store.sync();
    // H5: v19 blocks Stage A
    await assert.rejects(() => store.runStageAMigration(), /Update Google Sheet script to v20 first/i);
    // Normal v19 add op syncs, while held v20 billing op stays queued
    store.saveBillingCard({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8 });
    store.addEntry({ date: '2026-12-15', description: 'Live v19', amount: 20, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' });
    calls = [];
    await store.sync();
    assert.equal(calls.length, 1);
    assert.ok(calls[0].ops.every((o) => !store.isV20BillingOp(o)), 'v20 ops filtered out on v19');
    assert.ok(store.getState().queue.every((o) => store.isV20BillingOp(o)), 'only held v20 ops remain');
  } finally {
    globalThis.fetch = realFetch;
  }
});

await check('12. RM3, RL1-RL4, M3, M6, L1-L4: Cairo guard, dedup, manualOverride, SMS date, NaN, purity, RO inst, leaveViewer', async () => {
  // RM3
  const expectedToday = billing.cairoTodayStr();
  assert.equal(billing.cairoTodayStr('30/12/2026'), expectedToday);
  assert.equal(billing.cairoTodayStr(null), expectedToday);
  assert.equal(util.cairoTodayStr('30/12/2026'), expectedToday);
  assert.equal(util.cairoTodayStr(null), expectedToday);

  // RL1: short / 'other' dedup requires exact match
  assert.equal(billing.detectSubscriptionDuplicates([{ id: 't1', type: 'other' }], [{ id: 's1', name: 'Other Services' }]).length, 0);
  assert.equal(billing.detectSubscriptionDuplicates([{ id: 't2', type: 'other' }], [{ id: 's2', name: 'other' }]).length, 1);
  // L4: camelCase type humanized
  assert.equal(billing.detectSubscriptionDuplicates([{ id: 't3', type: 'solidarityInsurance' }], [{ id: 's3', name: 'Solidarity Insurance' }]).length, 1);

  // RL2: manualStatementOverride persisted when explicit statementKey passed
  resetLocal();
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8 });
  seedRemoteStore(makeBaseServer({ prefs: { schemaVersion: 2, billingCards: [card] } }));
  await store.init();
  await store.connect({ demo: true });
  const ovId = store.addEntry({ date: '2026-12-01', description: 'Manual', amount: 50, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' }, { statementKey: '2027-01' });
  assert.equal(store.getState().billing.ledgerMeta[ovId].manualStatementOverride, true);
  assert.equal(store.getState().billing.ledgerMeta[ovId].statementKey, '2027-01');
  // Non-date/non-account edit preserves manualStatementOverride
  store.updateEntry(ovId, { date: '2026-12-01', description: 'Manual edited', amount: 55, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' });
  assert.equal(store.getState().billing.ledgerMeta[ovId].manualStatementOverride, true);
  assert.equal(store.getState().billing.ledgerMeta[ovId].statementKey, '2027-01');

  // M3: dateless SMS uses cairoTodayStr(m.received)
  const receivedUtc = '2026-12-08T22:30:00Z'; // 2026-12-09 00:30 Africa/Cairo!
  const smsDay = util.cairoTodayStr(receivedUtc);
  assert.equal(smsDay, '2026-12-09');
  const parsed = parseMessages('Your credit card ending 1234 was charged EGP 100.00 at CAFE.', { today: smsDay, categories: { order: ['Food'], map: { Food: ['Dining Out'] } }, accounts: [{ name: 'CIB Platinum', type: 'card', last4: '1234' }], history: [] });
  assert.equal(parsed[0].date, '2026-12-09');
  assert.equal(billing.statementFor(parsed[0].date, card).key, '2027-01');
  assert.equal(parseInstallmentSms('no installment here', smsDay), null);

  // M6: createCardConfig rejects NaN/Infinity, keeps '' as null
  assert.throws(() => billing.createCardConfig({ creditLimit: NaN }), /creditLimit/i);
  assert.throws(() => billing.createCardConfig({ creditLimit: Infinity }), /creditLimit/i);
  assert.equal(billing.createCardConfig({ creditLimit: '' }).creditLimit, null);

  // L1: scalePercentToInt unexported; JSON serialization safe (no BigInt)
  assert.equal('scalePercentToInt' in billing, false);
  const fullJson = JSON.stringify(store.getBillingSummary('c1', '2026-12-20'));
  assert.ok(fullJson.length > 0);

  // L2: generateInstallmentEntries blocked under RO
  mem.set('el:schemaMeta', JSON.stringify({ schemaVersion: 1, remoteSchemaVersion: 99, rolledBackToV1: false }));
  await store.init();
  assert.equal(store.generateInstallmentEntries(), 0);

  // L3: leaveViewer clears vbilling
  mem.set('el:vbilling', JSON.stringify({ cards: [card], feeTemplates: [], statements: {}, ledgerMeta: {} }));
  await store.leaveViewer();
  assert.equal(mem.get('el:vbilling'), 'null');
});

await check('12. mid-flight sync() trailing-timer regression: edit queued during active sync is NOT swallowed', async () => {
  resetLocal();
  const realFetch = globalThis.fetch;
  let pushCount = 0;
  let releaseFirst;
  const firstStarted = new Promise((res) => {
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (body.action === 'push') {
        pushCount++;
        if (pushCount === 1) {
          res();
          await new Promise((r) => { releaseFirst = r; });
        }
      }
      return {
        ok: true,
        json: async () => ({
          ok: true,
          categories: { order: ['Food'], map: { Food: ['Groceries'] } },
          accounts: [{ name: 'Cash', type: 'cash', limit: 0, archived: false }],
          subscriptions: [],
          installments: [],
          prefs: {},
          schemaVersion: 1,
          firstStart: 0,
          months: ['2026-12'],
          entries: [],
          scriptVersion: 20,
          applied: (body.ops || []).map((o) => o.opId),
          rejected: [],
        }),
      };
    };
  });
  try {
    mem.set('el:cfg', JSON.stringify({ url: 'https://script.example/exec', key: 'k' }));
    await store.init();
    store.addEntry({ date: '2026-12-10', description: 'First', amount: 10, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Cash' });
    const p1 = store.sync();
    await firstStarted;
    // Queue second edit mid-flight and call sync() while active sync is still running.
    store.addEntry({ date: '2026-12-10', description: 'MidFlight', amount: 20, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Cash' });
    await store.sync(); // must NOT clear trailing timer!
    releaseFirst();
    await p1;
    // Wait for trailing sync (300ms) to flush second op.
    await new Promise((r) => setTimeout(r, 500));
    assert.ok(pushCount >= 2, `expected trailing follow-up sync, got pushCount=${pushCount}`);
    assert.equal(store.getState().queue.length, 0, 'mid-flight edit flushed');
  } finally {
    globalThis.fetch = realFetch;
  }
});

await check('12. AB1: scriptVersion persistence & fail-closed holdV20 on reload and unknown version', async () => {
  resetLocal();
  const realFetch = globalThis.fetch;
  let remoteScriptVer = 19;
  let calls = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    return {
      ok: true,
      json: async () => ({
        ok: true,
        categories: { order: ['Food'], map: { Food: ['Groceries'] } },
        accounts: [{ name: 'CIB Platinum', type: 'card', limit: 0, archived: false }],
        subscriptions: [],
        installments: [],
        prefs: {},
        schemaVersion: 1,
        firstStart: 0,
        months: ['2026-12'],
        entries: [],
        scriptVersion: remoteScriptVer,
        applied: (body.ops || []).map((o) => o.opId),
        rejected: [],
      }),
    };
  };
  try {
    mem.set('el:cfg', JSON.stringify({ url: 'https://script.example/exec', key: 'k' }));
    await store.init();
    await store.sync(); // learns scriptVersion: 19 and persists it
    assert.equal(store.getState().scriptVersion, 19);
    const savedMeta = JSON.parse(mem.get('el:schemaMeta'));
    assert.equal(savedMeta.scriptVersion, 19, 'scriptVersion persisted in schemaMeta');

    // Queue a v20 billing op on v19
    store.saveBillingCard({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8 });
    assert.equal(store.getState().queue.some((o) => store.isV20BillingOp(o)), true);

    // Reload: persisted scriptVersion=19 keeps v20 op held and blocks Stage A
    await store.init();
    assert.equal(store.getState().scriptVersion, 19);
    await assert.rejects(() => store.runStageAMigration(), /Update Google Sheet script to v20 first/i);
    calls = [];
    await store.sync();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].action, 'pull', 'held v20 ops are NOT pushed on reload against v19');
    assert.ok(store.getState().queue.some((o) => store.isV20BillingOp(o)));

    // Unknown scriptVersion (undefined in storage) also fails closed -> pulls first before pushing v20 op
    const smNoVer = JSON.parse(mem.get('el:schemaMeta'));
    delete smNoVer.scriptVersion;
    mem.set('el:schemaMeta', JSON.stringify(smNoVer));
    const snapObj = JSON.parse(mem.get('el:snap'));
    delete snapObj.scriptVersion;
    mem.set('el:snap', JSON.stringify(snapObj));
    await store.init();
    assert.equal(store.getState().scriptVersion, undefined);
    await assert.rejects(() => store.runStageAMigration(), /Update Google Sheet script to v20 first/i);
    calls = [];
    await store.sync();
    assert.equal(calls[0].action, 'pull', 'unknown scriptVersion pulls first instead of pushing v20 ops');
    assert.ok(store.getState().queue.some((o) => store.isV20BillingOp(o)), 'still held while remote reports v19');

    // Upgrade remote to v20 -> sync learns 20 and flushes held v20 op
    remoteScriptVer = 20;
    calls = [];
    await store.sync(); // pull learns scriptVersion: 20
    assert.equal(store.getState().scriptVersion, 20);
    await store.sync(); // flushes held v20 ops cleanly (and clears trailing timer)
    assert.ok(calls.some((c) => c.action === 'push' && c.ops.some((o) => store.isV20BillingOp(o))));
    assert.equal(store.getState().queue.length, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

await check('12. AB2: omitted/blank account on primary credit card enforces locks, preserves meta, and backfills RB1b', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
  }));
  await store.init();
  await store.connect({ demo: true });
  store.reconcileStatement('c1', '2026-11', { bankTotalDue: 10000, lock: true });

  // Blank/omitted account resolves to primary account (CIB Platinum) -> locked 2026-11 throws
  assert.throws(() => store.addEntry({ date: '2026-11-05', description: 'Blank acc', amount: 100, type: 'Expense', category: 'Food', sub: 'Groceries' }), /locked/i);
  assert.throws(() => store.addMany([
    { date: '2026-12-10', description: 'Open', amount: 20, type: 'Expense', category: 'Food', sub: 'Groceries' },
    { date: '2026-11-05', description: 'Locked', amount: 30, type: 'Expense', category: 'Food', sub: 'Groceries', account: '' },
  ]), /locked/i);

  // Add unlocked entry with explicit meta fields, then update omitting account -> preserves meta & never deletes meta
  const eid = store.addEntry(
    { date: '2026-12-01', description: 'Fee', amount: 25, type: 'Expense', category: 'Bills', sub: 'Fees', account: 'CIB Platinum' },
    { txType: 'fee', statementKey: '2027-01', manualStatementOverride: true, effectiveDate: '2026-12-02', templateId: 'tpl-abc' }
  );
  store.updateEntry(eid, { date: '2026-12-01', description: 'Fee updated', amount: 30, type: 'Expense', category: 'Bills', sub: 'Fees' });
  const m = store.getState().billing.ledgerMeta[eid];
  assert.ok(m, 'meta preserved when account omitted on update');
  assert.equal(m.txType, 'fee');
  assert.equal(m.manualStatementOverride, true);
  assert.equal(m.statementKey, '2027-01');
  assert.equal(m.effectiveDate, '2026-12-02');
  assert.equal(m.templateId, 'tpl-abc');
  assert.ok(!store.getState().queue.some((o) => o.type === 'deleteBillingLedgerMeta' && (o.entryId === eid || o.id === eid)));

  // RB1b backfill with omitted account on primary credit card
  resetLocal({ online: false });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
  }));
  mem.set('el:cfg', JSON.stringify({ demo: true }));
  mem.set('el:snap', JSON.stringify({ categories: { order: ['Food'], map: { Food: ['Groceries'] } }, accounts: [{ name: 'CIB Platinum', type: 'card' }, { name: 'Cash', type: 'cash' }], months: ['2026-12'], entries: [], firstStart: 0 }));
  mem.set('el:schemaMeta', JSON.stringify({ schemaVersion: 1, remoteSchemaVersion: 1, scriptVersion: 20, rolledBackToV1: false }));
  await store.init();
  const offBlankId = store.addEntry({ date: '2026-12-12', description: 'Offline omitted acc', amount: 60, type: 'Expense', category: 'Food', sub: 'Groceries' });
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  await store.sync();
  assert.ok(store.getState().billing.ledgerMeta[offBlankId], 'RB1b backfilled meta for omitted account on primary card');
  await store.sync();
  const srv = JSON.parse(mem.get('el_demo_server'));
  assert.ok(srv.billingLedgerMeta.some((x) => x.entryId === offBlankId));
});

await check('12. AH2: locked-statement bypasses closed (stale meta, deleteAccount, save/delete/generate installment)', async () => {
  resetLocal();
  const cardA = billing.createCardConfig({ id: 'card-a', name: 'Card A', accountName: 'Card A', cutoffDay: 8, dueDay: 5 });
  const cardB = billing.createCardConfig({ id: 'card-b', name: 'Card B', accountName: 'Card B', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'Card A', type: 'card', limit: 0, archived: false, closingDay: 8 },
      { name: 'Card B', type: 'card', limit: 0, archived: false, closingDay: 8 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'stale-lock', date: '2026-11-05', description: 'On locked B', amount: 100, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Card B' },
      { id: 'rev-lock', date: '2026-11-06', description: 'Review on locked B', amount: 50, type: 'Income', category: 'Income', sub: 'Income', account: 'Card B' },
      { id: 'src-a-open', date: '2026-12-10', description: 'Open on A', amount: 80, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Card A' },
      { id: 'src-a-nov', date: '2026-11-05', description: 'Nov on A', amount: 40, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Card A' },
    ],
    prefs: { schemaVersion: 2, billingCards: [cardA, cardB] },
    billingStatements: [
      { cardId: 'card-b', key: '2026-11', locked: true, bankTotalDue: 15000, effectivePayByDate: '2026-12-05' },
    ],
    billingLedgerMeta: [
      // Stale meta points to unlocked Card A (2026-12), while live e.account is Card B (2026-11 locked!)
      { entryId: 'stale-lock', cardId: 'card-a', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-11-05' },
      { entryId: 'rev-lock', cardId: 'card-a', txType: 'refund', needsReview: true, statementKey: '2026-12', transactionDate: '2026-11-06' },
      { entryId: 'src-a-open', cardId: 'card-a', txType: 'purchase', statementKey: '2027-01', transactionDate: '2026-12-10' },
      { entryId: 'src-a-nov', cardId: 'card-a', txType: 'purchase', statementKey: '2026-11', transactionDate: '2026-11-05' },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });

  // Stale meta cannot bypass live locked Card B on updateEntry, deleteEntry, or confirmReviewItem
  assert.throws(() => store.updateEntry('stale-lock', { date: '2026-11-05', description: 'Edit', amount: 120, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Card B' }), /locked/i);
  assert.throws(() => store.deleteEntry('stale-lock'), /locked/i);
  assert.throws(() => store.confirmReviewItem('rev-lock', { txType: 'payment' }), /locked/i);

  // deleteAccount Card A -> Card B aborts atomically when destCard 2026-11 is locked
  const qLenBefore = store.getState().queue.length;
  assert.throws(() => store.deleteAccount('Card A', 'Card B'), /locked/i);
  assert.equal(store.getState().queue.length, qLenBefore, 'no partial queue mutation on locked destCard');
  assert.ok(store.getState().billing.cards.some((c) => c.id === 'card-a'), 'Card A preserved');

  // deleteAccount Card B -> Cash aborts atomically when source Card B has locked entry (even if dropped!)
  assert.throws(() => store.deleteAccount('Card B', 'Cash', new Set(['stale-lock'])), /locked/i);
  assert.equal(store.getState().queue.length, qLenBefore, 'no partial queue mutation on locked source drop');

  // saveInstallment rejects locked original purchase / locked start cycle atomically
  assert.throws(() => store.saveInstallment({
    id: 'plan-locked', entryId: 'stale-lock', label: 'Locked orig', account: 'Card B',
    principal: 100, months: 6, start: '2026-12', monthly: 0,
  }), /locked/i);
  assert.throws(() => store.saveInstallment({
    id: 'plan-locked-start', entryId: '', label: 'Locked start', account: 'Card B',
    principal: 600, months: 6, start: '2026-11', monthly: 0,
  }), /locked/i);
  assert.equal(store.getState().queue.length, qLenBefore);

  // Unlocked installment: attach meta to generated entry, then deleteInstallment cleans up BillingLedgerMeta
  const planId = store.saveInstallment({
    id: 'plan-ok', entryId: 'src-a-open', label: 'Phone', account: 'Card A',
    principal: 600, months: 6, start: '2026-12', monthly: 0,
  });
  const genEntry = store.view().months.flatMap((mk) => store.view().by[mk].entries).find((e) => e.instPlan === planId);
  assert.ok(genEntry, 'installment entry generated on unlocked Card A');
  store.attachBillingMetaForEntry(genEntry.id, genEntry, { txType: 'installment' });
  assert.ok(store.getState().billing.ledgerMeta[genEntry.id]);
  store.deleteInstallment(planId);
  assert.equal(store.getState().billing.ledgerMeta[genEntry.id], undefined, 'meta removed on deleteInstallment');
  assert.ok(store.getState().queue.some((o) => o.type === 'deleteBillingLedgerMeta' && o.entryId === genEntry.id));

  // Locked installment cycle skipped by generateInstallmentEntries, then locked generated entry blocks deleteInstallment atomically
  const planSkipId = store.saveInstallment({
    id: 'plan-skip', entryId: '', label: 'Skip locked', account: 'Card A',
    principal: 600, months: 3, start: '2026-10', monthly: 0,
  }, { generate: false });
  store.reconcileStatement('card-a', '2026-10', { bankTotalDue: 0, lock: true });
  store.generateInstallmentEntries();
  const skipEntries = store.view().months.flatMap((mk) => store.view().by[mk].entries).filter((e) => e.instPlan === planSkipId);
  assert.ok(skipEntries.length > 0, 'unlocked 2026-11+ slices generated');
  assert.ok(skipEntries.every((e) => billing.statementFor(e.date, cardA).key !== '2026-10'), 'generateInstallmentEntries skipped locked 2026-10 cycle');
  // Now lock 2026-11 (which contains generated slice inst-plan-skip-2) and verify deleteInstallment throws without mutating queue
  store.reconcileStatement('card-a', '2026-11', { bankTotalDue: 24000, lock: true });
  const qLen2 = store.getState().queue.length;
  assert.throws(() => store.deleteInstallment(planSkipId), /locked/i);
  assert.equal(store.getState().queue.length, qLen2);
  await store.disconnect();
});

await check('12. AM1: classic UI readOnlySchema allows disconnect/su-now, guards veh-add/del, budgetInput, fuelInput', async () => {
  await store.disconnect();
  const appSrc = fs.readFileSync(path.join(rootDir, 'js', 'app.js'), 'utf8');
  const writeMatch = /const WRITE_ACTS = (\/.*\/);/.exec(appSrc);
  const viewerMatch = /const VIEWER_ONLY_ACTS = (\/.*\/);/.exec(appSrc);
  assert.ok(writeMatch && viewerMatch, 'WRITE_ACTS and VIEWER_ONLY_ACTS defined');
  const writeRe = new RegExp(writeMatch[1].slice(1, -1));
  const viewerRe = new RegExp(viewerMatch[1].slice(1, -1));
  assert.equal(writeRe.test('veh-add'), true);
  assert.equal(writeRe.test('veh-del'), true);
  assert.equal(writeRe.test('su-now'), false);
  assert.equal(writeRe.test('disconnect'), false);
  assert.equal(viewerRe.test('su-now'), true);
  assert.equal(viewerRe.test('disconnect'), true);
  assert.match(appSrc, /if \(\(store\.isReadOnly\(\) && WRITE_ACTS\.test\(act\)\) \|\| \(store\.isViewer\(\) && VIEWER_ONLY_ACTS\.test\(act\)\)\) return;/);
  assert.match(appSrc, /store\.isReadOnly\(\)[\s\S]*?e\.target\.id === 'budgetInput'[\s\S]*?e\.target\.id === 'fuelInput'/);

  // store.selfUpdate() succeeds under readOnlySchema but throws under viewer
  resetLocal();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, version: 20 }) });
  try {
    mem.set('el:cfg', JSON.stringify({ url: 'https://script.example/exec', key: 'k' }));
    mem.set('el:schemaMeta', JSON.stringify({ schemaVersion: 1, remoteSchemaVersion: 99, scriptVersion: 19, rolledBackToV1: false }));
    await store.init();
    assert.equal(store.getState().readOnlySchema, true);
    const upd = await store.selfUpdate();
    assert.equal(upd.version, 20);
    assert.equal(store.getState().scriptVersion, 20);

    // Viewer mode blocks selfUpdate
    mem.set('el:viewer', JSON.stringify({ viewer: true, url: 'https://script.example/exec', token: 'tok' }));
    await store.init();
    assert.equal(store.isViewer(), true);
    await assert.rejects(() => store.selfUpdate(), /View only/i);
  } finally {
    globalThis.fetch = realFetch;
    await store.disconnect();
  }
});

await check('12. AM2: Api.gs sanitizes free-text notes formula prefixes & expands maxCols in writeTextRow_/batch', () => {
  const mk = makeApiGsMock();
  // Test formula-prefix sanitization on notes without modifying numeric/date/key/JSON columns
  const res = mk.call('push', {
    clientSchemaVersion: 2,
    ops: [
      { opId: 'p1', id: 'pref-sv', type: 'setPref', key: 'schemaVersion', value: 2 },
      { opId: 'p2', id: 'pref-bc', type: 'setPref', key: 'billingCards', value: [{ id: 'c1', name: '+Card' }] },
      { opId: 's1', id: 'c1:2026-12', type: 'saveBillingStatement', data: { cardId: 'c1', key: '2026-12', effectivePayByDate: '2027-01-05', bankTotalDue: 12345, locked: true, notes: '=1+1' } },
      { opId: 'm1', type: 'saveBillingLedgerMeta', id: 'e1', data: { cardId: 'c1', txType: 'fee', status: 'confirmed', statementKey: '2026-12', transactionDate: '2026-12-08', notes: '+200 adjustment', templateId: 'tpl-1' } },
    ],
  });
  assert.equal(res.ok, true);
  assert.equal(res.rejected.length, 0, JSON.stringify(res.rejected));
  const stSheet = mk.ss.getSheetByName('BillingStatements');
  const metaSheet = mk.ss.getSheetByName('BillingLedgerMeta');
  const prefSheet = mk.ss.getSheetByName('Prefs');
  assert.equal(stSheet.get(2, 8), ' =1+1', 'statement note formula prefix sanitized');
  assert.equal(stSheet.get(2, 4), '12345', 'bankTotalDue untouched');
  assert.equal(stSheet.get(2, 2), '2026-12', 'statement key untouched');
  assert.equal(metaSheet.get(2, 13), ' +200 adjustment', 'meta note formula prefix sanitized');
  assert.equal(metaSheet.get(2, 6), '2026-12-08', 'transactionDate untouched');
  assert.match(String(prefSheet.get(3, 2)), /^\[\{/, 'JSON pref untouched');

  // Shrink maxCols to 5 and verify writeTextRow_ and saveBillingLedgerMetaBatch_ expand cleanly
  stSheet.maxCols = 5;
  metaSheet.maxCols = 5;
  const r2 = mk.call('push', {
    clientSchemaVersion: 2,
    ops: [
      { opId: 's2', id: 'c1:2027-01', type: 'saveBillingStatement', data: { cardId: 'c1', key: '2027-01', effectivePayByDate: '2027-02-05', bankTotalDue: 500, locked: false, notes: 'wide' } },
      { opId: 'm2', type: 'saveBillingLedgerMetaBatch', id: 'b1', items: [{ entryId: 'e-wide', cardId: 'c1', txType: 'purchase', status: 'confirmed', statementKey: '2027-01', transactionDate: '2026-12-10', notes: '@cmd', templateId: 't-w' }] },
    ],
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.rejected.length, 0, JSON.stringify(r2.rejected));
  assert.ok(stSheet.getMaxColumns() >= 8, 'BillingStatements expanded to fit 8 cols');
  assert.ok(metaSheet.getMaxColumns() >= 14, 'BillingLedgerMeta expanded to fit 14 cols');
  assert.equal(metaSheet.get(3, 13), ' @cmd', 'batch note sanitized');
  assert.equal(metaSheet.get(3, 14), 't-w', 'batch col 14 written after expand');
});

await check('12. AM3: simulatePayment sums multi-cycle closed minimums, returns 0 if closed paid, keeps cash-advance interest on totalOwed', () => {
  const card = billing.createCardConfig({ id: 'c1', cutoffDay: 8, dueDay: 5, monthlyInterestRate: 3.99 });
  // Case A: closed statements paid, open cycle has balance -> minDue=0, statementInFull=0
  const paidClosed = billing.computeCardBilling({
    card,
    transactions: [
      { id: 'oct', txType: 'purchase', transactionDate: '2026-10-05', amountPiasters: 10000 },
      { id: 'pay', txType: 'payment', transactionDate: '2026-10-20', effectiveDate: '2026-10-20', amountPiasters: 10000 },
      { id: 'open', txType: 'purchase', transactionDate: '2026-12-12', amountPiasters: 40000 },
    ],
    asOfDate: '2026-12-20',
  });
  assert.equal(billing.simulatePayment({ card, billing: paidClosed, preset: 'minimumDue', effectiveDate: '2026-12-20' }).paymentAmount, 0);
  assert.equal(billing.simulatePayment({ card, billing: paidClosed, preset: 'statementInFull', effectiveDate: '2026-12-20' }).paymentAmount, 0);

  // Case B: 2 unpaid closed statements -> sums unpaid minimums across both
  const multiClosed = billing.computeCardBilling({
    card,
    transactions: [
      { id: 'oct', txType: 'purchase', transactionDate: '2026-10-05', amountPiasters: 100000 }, // min 5000
      { id: 'nov', txType: 'purchase', transactionDate: '2026-11-05', amountPiasters: 200000 }, // min 10000
      { id: 'pp', txType: 'payment', transactionDate: '2026-10-25', effectiveDate: '2026-10-25', amountPiasters: 2000 }, // oct paid=2000 -> oct min rem=3000
    ],
    asOfDate: '2026-12-20',
  });
  const simMin = billing.simulatePayment({ card, billing: multiClosed, preset: 'minimumDue', effectiveDate: '2026-12-20' });
  assert.equal(simMin.paymentAmount, 13000, 'sums unpaid minimums across both closed statements (3000 + 10000)');

  // Case C: active cash advance paid in full (totalOwed) still displays accrued cash-advance interest
  const caBill = billing.computeCardBilling({
    card,
    transactions: [
      { id: 'ca1', txType: 'cashAdvance', transactionDate: '2026-12-01', amountPiasters: 100000 },
    ],
    asOfDate: '2026-12-21',
  });
  assert.equal(caBill.hasActiveCashAdvance, true);
  assert.ok(caBill.estimatedCashAdvanceInterestPiasters > 0);
  const simAll = billing.simulatePayment({ card, billing: caBill, preset: 'totalOwed', effectiveDate: '2026-12-21' });
  assert.equal(simAll.debtAfterPayment, 0);
  assert.equal(simAll.estimatedInterestPiasters, caBill.estimatedCashAdvanceInterestPiasters);
});

await check('12. AM4: Stage B stores bankTotalDue=null & needsReview payment counts provisionally as refund', async () => {
  // Part 1: Stage B stores bankTotalDue: null so later openingBalanceSeed edits keep identities aligned
  resetLocal();
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    entries: [{ id: 'post-seed', date: '2026-11-15', description: 'Coffee', amount: 100, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' }],
    prefs: { schemaVersion: 2, billingCards: [card] },
  }));
  await store.init();
  await store.connect({ demo: true });
  store.applyStageBSeedSetup({ cardId: 'c1', confirmed: true, seedStatementKey: '2026-11', seedDate: '2026-11-08', openingBalanceSeed: 50000 });
  assert.equal(store.getState().billing.statements['c1:2026-11'].bankTotalDue, null);
  const updatedCard = store.getState().billing.cards[0];
  store.saveBillingCard({ ...updatedCard, openingBalanceSeed: 60000 });
  const sum = store.getBillingSummary('c1', '2026-11-20');
  assert.equal(sum.totalOwed, 70000);
  assert.equal(sum.totalOwed, sum.ledgerIdentityTotal);

  // Part 2: { txType: 'payment', needsReview: true } counts provisionally as refund & lands in needsReviewIds
  const res = billing.computeCardBilling({
    card: billing.createCardConfig({ id: 'c2', cutoffDay: 8, dueDay: 5 }),
    transactions: [
      { id: 'c-nov', txType: 'purchase', transactionDate: '2026-11-05', amountPiasters: 100000 },
      { id: 'nr-pay', txType: 'payment', needsReview: true, transactionDate: '2026-12-10', amountPiasters: 50000 },
    ],
    asOfDate: '2026-12-20',
  });
  const nov = res.statements.find((s) => s.key === '2026-11');
  const jan = res.statements.find((s) => s.key === '2027-01');
  assert.equal(nov.paidAmount, 0, 'needsReview payment did NOT increment closed paidAmount');
  assert.equal(jan.refunds, 50000, 'needsReview payment counted provisionally as refund');
  assert.ok(res.needsReviewIds.includes('nr-pay'));
  await store.disconnect();
});

await check('12. AL1/AL2: toPiasters precision, extreme percent guard, and calendar split manualStatementOverride', () => {
  // AL1
  assert.equal(billing.toPiasters(1000000000.005), 100000000001);
  assert.equal(billing.toPiasters(1e-7), 0);
  assert.equal(billing.floorToPiaster(10000, '1e25'), 0);

  // AL2
  const card = billing.createCardConfig({ id: 'c1', cutoffDay: 8, dueDay: 5 });
  const split = billing.computeCalendarVsBillingSplit({
    card,
    calendarMonthKey: '2026-12',
    transactions: [
      { id: 'ov', txType: 'purchase', transactionDate: '2026-12-03', statementKey: '2027-01', manualStatementOverride: true, amountPiasters: 12000 },
      { id: 'norm', txType: 'purchase', transactionDate: '2026-12-03', amountPiasters: 5000 },
    ],
  });
  assert.equal(split.calendarTotal, 17000);
  assert.equal(split.beforeCutoff.total, 5000);
  assert.equal(split.afterCutoff.total, 12000);
  assert.equal(split.afterCutoff.count, 1);
});

await check('13. RAM1: updateEntry() linked-installment lock pre-check is atomic across queue, ledgerMeta, and plan', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const origId = store.addEntry({
      date: '2026-10-05',
      description: 'Phone',
      amount: 600,
      type: 'Expense',
      category: 'Shopping',
      sub: 'Electronics',
      account: 'CIB Platinum',
    });
    // Lock then reopen the original cycle so it is explicitly unlocked/reopened.
    store.reconcileStatement('c1', '2026-10', { bankTotalDue: 60000, lock: true });
    store.reopenStatement('c1', '2026-10');

    const planId = store.saveInstallment({
      id: 'plan-ram1',
      entryId: origId,
      label: 'Phone',
      account: 'CIB Platinum',
      principal: 600,
      months: 6,
      start: '2026-11',
      monthly: 0,
    });
    const slice1 = store.view().months.flatMap((mk) => store.view().by[mk].entries).find((e) => e.id === `inst-${planId}-1`);
    assert.ok(slice1, 'generated slice inst-plan-ram1-1 exists');
    assert.equal(slice1.date, '2026-11-08');

    // Lock the generated slice's cycle (2026-11) while original cycle (2026-10) stays reopened/unlocked.
    store.reconcileStatement('c1', '2026-11', { bankTotalDue: 10000, lock: true });

    const qBefore = JSON.parse(JSON.stringify(store.getState().queue));
    const metaBefore = JSON.parse(JSON.stringify(store.getState().billing.ledgerMeta));
    const origPayload = {
      date: '2026-10-05',
      description: 'Phone edited',
      amount: 1200,
      type: 'Expense',
      category: 'Shopping',
      sub: 'Electronics',
      account: 'CIB Platinum',
    };
    assert.throws(() => store.updateEntry(origId, origPayload), /locked/i);
    assert.deepEqual(store.getState().queue, qBefore, 'queue untouched after blocked linked-installment updateEntry');
    assert.deepEqual(store.getState().billing.ledgerMeta, metaBefore, 'ledgerMeta untouched after blocked linked-installment updateEntry');
    assert.equal(store.view().plans.find((p) => p.id === planId).principal, 600, 'plan principal unchanged');
    assert.equal(store.view().by['2026-10'].entries.find((e) => e.id === origId).amount, 600, 'original entry unchanged');

    // Reopening 2026-11 allows the update and updates original, plan, and slice atomically.
    store.reopenStatement('c1', '2026-11');
    store.updateEntry(origId, origPayload);
    assert.equal(store.view().by['2026-10'].entries.find((e) => e.id === origId).amount, 1200);
    assert.equal(store.view().plans.find((p) => p.id === planId).principal, 1200);
    assert.equal(store.view().months.flatMap((mk) => store.view().by[mk].entries).find((e) => e.id === `inst-${planId}-1`).amount, 200);
  } finally {
    await store.disconnect();
  }
});

await check('13. RAM2a: restoreTrash() strips stale cross-card meta without mutating trash and keeps item intact on lock error', async () => {
  resetLocal();
  const cardA = billing.createCardConfig({ id: 'card-a', name: 'Card A', accountName: 'Card A', cutoffDay: 8, dueDay: 5 });
  const cardB = billing.createCardConfig({ id: 'card-b', name: 'Card B', accountName: 'Card B', cutoffDay: 20, dueDay: 15 });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'Card A', type: 'card', limit: 0, archived: false, closingDay: 8 },
      { name: 'Card B', type: 'card', limit: 0, archived: false, closingDay: 20 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'b-stale', date: '2026-11-15', description: 'Card B entry', amount: 150, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Card B' },
    ],
    prefs: { schemaVersion: 2, billingCards: [cardA, cardB] },
    billingStatements: [
      { cardId: 'card-a', key: '2026-11', locked: true, bankTotalDue: 50000, effectivePayByDate: '2026-12-05' },
    ],
    billingLedgerMeta: [
      { entryId: 'b-stale', cardId: 'card-a', txType: 'purchase', statementKey: '2026-11', transactionDate: '2026-11-15', manualStatementOverride: true },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    // Part 1: stale card-a meta on unlocked Card B entry must not block restore or leak into restored meta / mutate t.meta.
    const trashId = store.deleteEntry('b-stale');
    const trashItemRef = store.getState().trash.find((t) => t.trashId === trashId);
    assert.ok(trashItemRef && trashItemRef.meta && trashItemRef.meta.cardId === 'card-a');
    const newId = store.restoreTrash(trashId);
    assert.ok(newId, 'restored cleanly onto unlocked Card B');
    const restoredMeta = store.getState().billing.ledgerMeta[newId];
    assert.equal(restoredMeta.cardId, 'card-b');
    assert.equal(restoredMeta.statementKey, '2026-11');
    assert.equal(restoredMeta.manualStatementOverride, false);
    assert.equal(trashItemRef.meta.cardId, 'card-a', 'original trash meta object was not mutated in place');

    // Part 2: restoring into a genuinely locked Card B cycle throws while leaving S.trash and S.queue intact.
    const lockId = store.addEntry({ date: '2026-12-10', description: 'Will lock', amount: 90, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Card B' });
    const lockedTrashId = store.deleteEntry(lockId);
    store.reconcileStatement('card-b', '2026-12', { bankTotalDue: 9000, lock: true });
    const trashBefore = JSON.parse(JSON.stringify(store.getState().trash));
    const qBefore = JSON.parse(JSON.stringify(store.getState().queue));
    assert.throws(() => store.restoreTrash(lockedTrashId), /locked/i);
    assert.deepEqual(JSON.parse(JSON.stringify(store.getState().trash)), trashBefore, 'locked trash item stays in S.trash');
    assert.deepEqual(JSON.parse(JSON.stringify(store.getState().queue)), qBefore, 'queue unchanged on locked restoreTrash');
  } finally {
    await store.disconnect();
  }
});

await check('13. RAM2b: deleteAccount() uses canonical transactionDate atomically and ignores foreign stale meta', async () => {
  resetLocal();
  const cardA = billing.createCardConfig({ id: 'card-a', name: 'Card A', accountName: 'Card A', cutoffDay: 20, dueDay: 15 });
  const cardB = billing.createCardConfig({ id: 'card-b', name: 'Card B', accountName: 'Card B', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'Card A', type: 'card', limit: 0, archived: false, closingDay: 20 },
      { name: 'Card B', type: 'card', limit: 0, archived: false, closingDay: 8 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'e-first', date: '2026-12-20', description: 'First in desc sort', amount: 100, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Card A' },
      { id: 'e-cross', date: '2026-12-10', description: 'TxDate crosses cutoff', amount: 200, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Card A' },
    ],
    prefs: { schemaVersion: 2, billingCards: [cardA, cardB] },
    billingStatements: [
      { cardId: 'card-b', key: '2026-12', locked: true, bankTotalDue: 10000, effectivePayByDate: '2027-01-05' },
    ],
    billingLedgerMeta: [
      { entryId: 'e-first', cardId: 'card-a', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-20' },
      // e.date (2026-12-10) lands in unlocked 2027-01 on Card B (cutoff 8), while transactionDate (2026-12-07) crosses into locked 2026-12.
      { entryId: 'e-cross', cardId: 'card-a', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-07' },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const qBefore = JSON.parse(JSON.stringify(store.getState().queue));
    const metaBefore = JSON.parse(JSON.stringify(store.getState().billing.ledgerMeta));
    assert.throws(() => store.deleteAccount('Card A', 'Card B'), /locked/i);
    assert.deepEqual(store.getState().queue, qBefore, 'no earlier entry enqueued when later entry txDate hits locked cycle');
    assert.deepEqual(store.getState().billing.ledgerMeta, metaBefore, 'ledgerMeta untouched after aborted deleteAccount');
    assert.ok(store.getState().billing.cards.some((c) => c.id === 'card-a'), 'Card A still exists');

    // Foreign stale meta (cardId !== delCard.id) is ignored; uses e.date (2026-12-10 -> 2027-01 unlocked on Card B).
    store.getState().billing.ledgerMeta['e-cross'].cardId = 'other-card';
    store.getState().billing.ledgerMeta['e-cross'].manualStatementOverride = true;
    const moved = store.deleteAccount('Card A', 'Card B');
    assert.equal(moved, 2);
    const movedMeta = store.getState().billing.ledgerMeta['e-cross'];
    assert.equal(movedMeta.cardId, 'card-b');
    assert.equal(movedMeta.statementKey, '2027-01');
    assert.equal(movedMeta.manualStatementOverride, false);
  } finally {
    await store.disconnect();
  }
});

await check('13. RAL1: unknown scriptVersion stays undefined, persists as null, fails closed, and resets on disconnect', async () => {
  resetLocal();
  const realFetch = globalThis.fetch;
  let remoteScriptVer = 19;
  let calls = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    return {
      ok: true,
      json: async () => ({
        ok: true,
        categories: { order: ['Food'], map: { Food: ['Groceries'] } },
        accounts: [{ name: 'CIB Platinum', type: 'card', limit: 0, archived: false }],
        subscriptions: [],
        installments: [],
        prefs: {},
        schemaVersion: 1,
        firstStart: 0,
        months: ['2026-12'],
        entries: [],
        scriptVersion: remoteScriptVer,
        applied: (body.ops || []).map((o) => o.opId),
        rejected: [],
      }),
    };
  };
  try {
    // Fresh init with nothing stored -> undefined
    await store.init();
    assert.equal(store.getState().scriptVersion, undefined);

    // Non-demo cfg + v20 op writes null in el:schemaMeta and stays undefined across reload
    mem.set('el:cfg', JSON.stringify({ url: 'https://script.example/exec', key: 'k' }));
    mem.set('el:lastSync', String(Date.now()));
    await store.init();
    assert.equal(store.getState().scriptVersion, undefined);
    store.saveBillingCard({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8 });
    await new Promise((r) => setTimeout(r, 10));
    const storedMeta = JSON.parse(mem.get('el:schemaMeta'));
    assert.equal(storedMeta.scriptVersion, null, 'unknown scriptVersion serialized as null in el:schemaMeta');

    await store.init();
    assert.equal(store.getState().scriptVersion, undefined, 'null in el:schemaMeta restores as undefined, not 0');
    await assert.rejects(() => store.runStageAMigration(), /Update Google Sheet script to v20 first/i);

    calls = [];
    await store.sync();
    assert.equal(calls[0].action, 'pull', 'unknown scriptVersion pulls first and holds v20 op');
    assert.equal(store.getState().scriptVersion, 19);
    assert.ok(store.getState().queue.some((o) => store.isV20BillingOp(o)));

    remoteScriptVer = 20;
    calls = [];
    await store.sync();
    assert.equal(store.getState().scriptVersion, 20);
    await store.sync();
    assert.ok(calls.some((c) => c.action === 'push' && c.ops.some((o) => store.isV20BillingOp(o))));
    assert.equal(store.getState().queue.length, 0);
    await store.runStageAMigration();

    await store.disconnect();
    assert.equal(store.getState().scriptVersion, undefined, 'disconnect resets scriptVersion to undefined');
  } finally {
    globalThis.fetch = realFetch;
    await store.disconnect();
  }
});

await check('13. RAL2: offline saveInstallment with blank account binds to primary card immediately', async () => {
  resetLocal({ online: false });
  const card = billing.createCardConfig({ id: 'c1', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5 });
  mem.set('el:cfg', JSON.stringify({ url: 'https://script.example/exec', key: 'k' }));
  mem.set('el:snap', JSON.stringify({
    categories: { order: ['Shopping', 'Installments'], map: { Shopping: ['Electronics'], Installments: ['Installment', 'Fees & interest'] } },
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 100000 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    subscriptions: [],
    installments: [],
    prefs: { schemaVersion: 2, billingCards: [card] },
    firstStart: 0,
    months: ['2026-11', '2026-12'],
    entries: [
      { id: 'orig-off', date: '2026-11-15', description: 'Offline Laptop', amount: 600, type: 'Expense', category: 'Shopping', sub: 'Electronics', account: 'CIB Platinum' },
    ],
  }));
  mem.set('el:schemaMeta', JSON.stringify({ schemaVersion: 2, remoteSchemaVersion: 2, scriptVersion: 20, rolledBackToV1: false }));
  await store.init();
  try {
    const pid = store.saveInstallment({
      entryId: 'orig-off',
      label: 'Offline Laptop',
      account: '',
      principal: 600,
      months: 6,
      start: '2026-12',
      monthly: 0,
    });
    const inputs = store.buildBillingInputs('c1', '2026-12-20');
    const planInInputs = inputs.installmentPlans.find((p) => p.id === pid);
    assert.ok(planInInputs, 'blank-account plan matched primary card in buildBillingInputs() without sync');
    assert.equal(planInInputs.cardId, 'c1');
    assert.equal(planInInputs.account, 'CIB Platinum');

    const slice1 = store.view().months.flatMap((mk) => store.view().by[mk].entries).find((e) => e.id === `inst-${pid}-1`);
    assert.ok(slice1, 'first slice generated offline');
    assert.equal(slice1.date, '2026-12-08', 'cardClosing resolved blank account to CIB Platinum closingDay 8');

    const summary = store.getBillingSummary('c1', '2026-12-20');
    assert.ok(summary.convertedSourceIds.includes('orig-off'));
    assert.equal(summary.statements.find((s) => s.key === '2026-12').installments, 10000);
    assert.ok(summary.remainingEppBalance > 0);
  } finally {
    await store.disconnect();
  }
});

await check('14. P2: store.billingView() returns unified per-card and combined totals excluding cash', async () => {
  resetLocal();
  const card1 = billing.createCardConfig({ id: 'c1', name: 'Platinum Card', accountName: 'Platinum Card', cutoffDay: 8, dueDay: 5, creditLimit: 5000000 });
  const card2 = billing.createCardConfig({ id: 'c2', name: 'Rewards Visa', accountName: 'Rewards Visa', cutoffDay: 20, dueDay: 15, creditLimit: 3000000 });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'Platinum Card', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 50000 },
      { name: 'Rewards Visa', type: 'card', limit: 0, archived: false, closingDay: 20, creditLimit: 30000 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'p1', date: '2026-12-05', description: 'Groceries', amount: 500, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Platinum Card' },
      { id: 'p2', date: '2026-12-15', description: 'Flight', amount: 1200, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Rewards Visa' },
      { id: 'c1-cash', date: '2026-12-15', description: 'Coffee cash', amount: 90, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Cash' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card1, card2] },
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const bv = store.billingView('2026-12-25');
    assert.equal(bv.active, true);
    assert.equal(bv.cards.length, 2);
    assert.equal(bv.summaries.length, 2);
    const s1 = store.getBillingSummary('c1', '2026-12-25');
    const s2 = store.getBillingSummary('c2', '2026-12-25');
    assert.equal(bv.byCardId.c1.totalOwed, s1.totalOwed);
    assert.equal(bv.byAccountName['rewards visa'].totalOwed, s2.totalOwed);
    assert.equal(bv.combined.totalOwed, s1.totalOwed + s2.totalOwed, 'combined excludes cash');
    assert.equal(bv.combined.totalOwed, 170000);
  } finally {
    await store.disconnect();
  }
});

await check('14. P2: STATEMENT_LOCKED error metadata and reopenStatement() seed boundary protection', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c1', name: 'Platinum Card', accountName: 'Platinum Card', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    accounts: [{ name: 'Platinum Card', type: 'card', limit: 0, archived: false, closingDay: 8 }],
    entries: [
      { id: 'e-nov', date: '2026-11-15', description: 'Dining', amount: 250, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Platinum Card' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    store.reconcileStatement('c1', '2026-12', { bankTotalDue: 25000, lock: true });
    let caught = null;
    try {
      store.addEntry({ date: '2026-11-20', description: 'Blocked add', amount: 50, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Platinum Card' });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught, 'addEntry into locked cycle threw');
    assert.equal(caught.code, 'STATEMENT_LOCKED');
    assert.equal(caught.cardId, 'c1');
    assert.equal(caught.statementKey, '2026-12');
    assert.equal(caught.isSeed, false);

    // Unlocking normal locked cycle marks needsReconciliation: true and allows retry.
    store.reopenStatement('c1', '2026-12');
    assert.equal(store.getState().billing.statements['c1:2026-12'].locked, false);
    assert.equal(store.getState().billing.statements['c1:2026-12'].needsReconciliation, true);
    const addedId = store.addEntry({ date: '2026-11-20', description: 'Allowed after reopen', amount: 50, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Platinum Card' });
    assert.ok(addedId);

    // Stage B seed boundary cannot be reopened via reopenStatement().
    store.applyStageBSeedSetup({ cardId: 'c1', confirmed: true, seedStatementKey: '2026-11', seedDate: '2026-11-08', openingBalanceSeed: 40000 });
    assert.throws(() => store.reopenStatement('c1', '2026-11'), /seed/i);
    assert.throws(() => store.reopenStatement('c1', '2026-10'), /seed/i);
  } finally {
    await store.disconnect();
  }
});

await check('14. P2: exportFullJsonSnapshot() serializes full v2 state and hasPreMigrationBackup() reports status', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c1', name: 'Platinum Card', accountName: 'Platinum Card', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    accounts: [{ name: 'Platinum Card', type: 'card', limit: 0, archived: false, closingDay: 8 }],
    entries: [{ id: 'e1', date: '2026-12-10', description: 'Test', amount: 100, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Platinum Card' }],
    prefs: { schemaVersion: 2, billingCards: [card] },
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const snapStr = store.exportFullJsonSnapshot();
    const parsed = JSON.parse(snapStr);
    assert.equal(parsed.format, 'expense-log-snapshot');
    assert.equal(parsed.schemaVersion, 2);
    assert.ok(parsed.billing && Array.isArray(parsed.billing.cards));
    assert.ok(Array.isArray(parsed.snap.accounts));
    assert.ok(Array.isArray(parsed.snap.months));
    assert.ok(Array.isArray(parsed.snap.installments));
    assert.equal(await store.hasPreMigrationBackup(), false);
  } finally {
    await store.disconnect();
  }
});

await check('14. P2: preview isolation blocks live sync/viewer transports and demoTransport seeds rich v2 fixture', async () => {
  resetLocal();
  globalThis.__EL_PREVIEW_ISOLATED__ = true;
  try {
    assert.equal(api.isPreviewIsolatedEnv(), true);
    await assert.rejects(
      () => api.makeTransport({ url: 'https://script.google.com/macros/s/abc/exec', key: 'k' }).call('pull'),
      /preview|isolated/i
    );
    await store.init();
    await assert.rejects(() => store.connect({ url: 'https://script.google.com/macros/s/abc/exec', key: 'k' }), /preview|isolated/i);
    await assert.rejects(() => store.connectViewer({ url: 'https://script.google.com/macros/s/abc/exec', token: 't' }), /preview|isolated/i);

    await store.connect({ demo: true });
    const bv = store.billingView();
    assert.equal(bv.active, true);
    assert.ok(bv.cards.length >= 2, 'demo seeds at least 2 credit cards');
    const hasUnpaidClosed = bv.summaries.some((s) => s.closedStatements.some((st) => st.totalDue > st.paidAmount));
    assert.equal(hasUnpaidClosed, true, 'demo seeds an unpaid closed statement');
    assert.ok(bv.feeTemplates.length >= 1, 'demo seeds recurring fee template(s)');
    const hasNeedsReview = Object.values(bv.ledgerMeta).some((m) => m && m.needsReview);
    assert.equal(hasNeedsReview, true, 'demo seeds at least one needsReview entry');
  } finally {
    delete globalThis.__EL_PREVIEW_ISOLATED__;
    await store.disconnect();
  }
});

await check('15. P2 polish: demo scriptVersion 1e9 sentinel clears on disconnect and cannot leak into non-demo init', async () => {
  resetLocal();
  await store.init();
  await store.connect({ demo: true });
  assert.equal(store.getState().scriptVersion, 1e9, 'demoTransport supplies 1e9 sentinel');
  await store.disconnect();
  assert.equal(store.getState().scriptVersion, undefined, 'disconnect resets scriptVersion to undefined');

  // Non-demo cfg with stale 1e9 sentinel in el:schemaMeta must fail closed as undefined
  mem.set('el:cfg', JSON.stringify({ url: 'https://script.example/exec', key: 'k' }));
  mem.set('el:schemaMeta', JSON.stringify({ schemaVersion: 1, remoteSchemaVersion: 1, scriptVersion: 1e9, rolledBackToV1: false }));
  await store.init();
  assert.equal(store.getState().scriptVersion, undefined, 'non-demo init rejects >= 1e9 demo sentinel');
  await store.disconnect();
});

await check('16. v3.31.1: cutoff 5->8 reassigns cycles, preserves manual/locked/seed boundaries & payments, chunks batches, enforces guards', async () => {
  resetLocal();
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'Test Card', type: 'card', limit: 0, archived: false, closingDay: 5, creditLimit: 50000, dueDays: 25 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'e-oct-2', date: '2026-10-02', description: 'Oct locked base', amount: 100, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Test Card' },
      { id: 'e-oct-7', date: '2026-10-07', description: 'Oct target locked', amount: 90, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Test Card' },
      { id: 'e-nov-7', date: '2026-11-07', description: 'Nov shift', amount: 310, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Test Card' },
      { id: 'e-dec-2', date: '2026-12-02', description: 'Dec base', amount: 500, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Test Card' },
      { id: 'e-dec-6-man', date: '2026-12-06', description: 'Dec manual', amount: 150, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Test Card' },
      { id: 'e-dec-7', date: '2026-12-07', description: 'Dec shift', amount: 420, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Test Card' },
      { id: 'e-dec-15', date: '2026-12-15', description: 'Dec open', amount: 600, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Test Card' },
      { id: 'e-pay', date: '2026-12-20', description: 'Card payment', amount: 200, type: 'Income', category: 'Income', sub: 'Income', account: 'Test Card' },
    ],
    prefs: { schemaVersion: 1 },
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    await store.runStageAMigration(); // inherits legacy closingDay=5
    const card = store.getState().billing.cards[0];
    assert.equal(card.cutoffDay, 5);
    assert.equal(store.getState().billing.ledgerMeta['e-dec-7'].statementKey, '2027-01');
    assert.equal(store.getState().billing.ledgerMeta['e-nov-7'].statementKey, '2026-12');
    assert.equal(store.getState().billing.ledgerMeta['e-oct-7'].statementKey, '2026-11');

    // Mark e-dec-6-man as manualStatementOverride: true in 2027-01
    store.getState().billing.ledgerMeta['e-dec-6-man'].manualStatementOverride = true;
    // Lock 2026-10 so e-oct-7 (2026-11 -> 2026-10) hits locked target boundary
    store.reconcileStatement(card.id, '2026-10', { bankTotalDue: 10000, lock: true });
    // Flush Stage A queue so we inspect strictly what preview/apply queues
    await store.sync();
    const qLenBefore = store.getState().queue.length;
    const dec7Before = store.getState().billing.ledgerMeta['e-dec-7'].statementKey;

    const preview = store.previewCardRulesChange(card.id, { cutoffDay: 8 }, '2026-12-30');
    assert.equal(store.getState().queue.length, qLenBefore, 'preview must not mutate queue');
    assert.equal(store.getState().billing.ledgerMeta['e-dec-7'].statementKey, dec7Before, 'preview must not mutate ledgerMeta');
    assert.equal(preview.movedCount, 2, 'only e-dec-7 and e-nov-7 move');
    assert.equal(preview.skippedManual, 1, 'manual override on 2026-12-06 counted & skipped');
    assert.equal(preview.skippedLocked, 1, 'locked target on e-oct-7 counted & skipped');
    assert.ok(preview.moves.some((m) => m.entryId === 'e-dec-7' && m.oldKey === '2027-01' && m.newKey === '2026-12'));
    assert.ok(preview.moves.some((m) => m.entryId === 'e-nov-7' && m.oldKey === '2026-12' && m.newKey === '2026-11'));
    assert.ok(!preview.moves.some((m) => m.entryId === 'e-pay'), 'payment is never reassigned');

    // Before: closed = oct(100) + nov(90) + dec(310+500) = 1000, paid 200 -> 800 Due Next; open = 150+420+600 = 1170
    assert.equal(preview.oldDueNext, 80000);
    assert.equal(preview.oldCurrentCycle, 117000);
    // After: closed = oct(100) + nov(90+310) + dec(500+420) = 1420, paid 200 -> 1220 Due Next; open = 150+600 = 750
    assert.equal(preview.newDueNext, 122000);
    assert.equal(preview.newCurrentCycle, 75000);
    assert.equal(preview.oldTotalOwed, preview.newTotalOwed, 'Total Owed conserved across cutoff shift');

    const res = store.applyCardRulesChange(card.id, { cutoffDay: 8 }, { asOfDate: '2026-12-30' });
    assert.equal(res.reassignedCount, 2);
    assert.equal(store.getState().billing.ledgerMeta['e-dec-7'].statementKey, '2026-12');
    assert.equal(store.getState().billing.ledgerMeta['e-nov-7'].statementKey, '2026-11');
    assert.equal(store.getState().billing.ledgerMeta['e-dec-6-man'].statementKey, '2027-01', 'manual override preserved');
    assert.equal(store.getState().billing.ledgerMeta['e-oct-7'].statementKey, '2026-11', 'locked-target row preserved');
    assert.equal(store.getState().billing.ledgerMeta['e-pay'].effectiveDate, '2026-12-20', 'payment effectiveDate preserved');

    const batchOps = store.getState().queue.filter((o) => o.type === 'saveBillingLedgerMetaBatch');
    assert.equal(batchOps.length, 1, 'uses saveBillingLedgerMetaBatch');
    assert.equal(store.isV20BillingOp(batchOps[0]), true, 'batch op marked as v20 billing op');
    assert.equal(batchOps[0].items.length, 2);

    await store.sync();
    const afterSum = store.getBillingSummary(card.id, '2026-12-30');
    assert.equal(afterSum.closedUnpaidTotal, 122000);
    assert.equal(afterSum.currentCycleNet, 75000);

    // Sub-check: locked source & custom seedDate skip cleanly
    store.getState().billing.cards[0].cutoffDay = 5;
    store.getState().billing.cards[0].seedStatementKey = '2026-08';
    store.getState().billing.cards[0].seedDate = '2026-09-10';
    store.addEntry(
      { date: '2026-09-07', description: 'Pre-seedDate', amount: 45, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Test Card' },
      { statementKey: '2026-10', manualStatementOverride: false, skipLockCheck: true }
    );
    const seedCheckEntry = store.view().by['2026-09'].entries.find((x) => x.description === 'Pre-seedDate');
    store.getState().billing.ledgerMeta[seedCheckEntry.id].manualStatementOverride = false;
    // Locked source: stamp e-lock-src as statementKey='2026-10' (locked) while date='2026-11-07' -> newKey='2026-11'
    store.addEntry(
      { date: '2026-11-07', description: 'Locked source', amount: 55, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Test Card' },
      { statementKey: '2026-11', manualStatementOverride: false }
    );
    const lockSrc = store.view().by['2026-11'].entries.find((x) => x.description === 'Locked source');
    store.getState().billing.ledgerMeta[lockSrc.id].statementKey = '2026-10';
    store.getState().billing.ledgerMeta[lockSrc.id].manualStatementOverride = false;
    const boundaryPrev = store.previewCardRulesChange(card.id, { cutoffDay: 8 }, '2026-12-30');
    assert.ok(!boundaryPrev.moves.some((m) => m.entryId === seedCheckEntry.id), 'txDate <= seedDate skipped');
    assert.ok(!boundaryPrev.moves.some((m) => m.entryId === lockSrc.id), 'locked source skipped');
    assert.ok(boundaryPrev.skippedLocked >= 2);
  } finally {
    await store.disconnect();
  }

  // Chunking (>200 moved rows -> multiple <=200 saveBillingLedgerMetaBatch ops)
  resetLocal();
  const manyEntries = [];
  const manyMeta = [];
  const bigCard = billing.createCardConfig({ id: 'big-c1', name: 'Big Card', accountName: 'Big Card', cutoffDay: 5, dueDay: 5 });
  for (let i = 0; i < 205; i++) {
    const id = `bulk-${i}`;
    manyEntries.push({ id, date: '2026-12-07', description: `Row ${i}`, amount: 10, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Big Card' });
    manyMeta.push({ entryId: id, cardId: 'big-c1', txType: 'purchase', status: 'confirmed', statementKey: '2027-01', transactionDate: '2026-12-07', manualStatementOverride: false });
  }
  seedRemoteStore(makeBaseServer({
    accounts: [{ name: 'Big Card', type: 'card', limit: 0, archived: false, closingDay: 5 }],
    entries: manyEntries,
    prefs: { schemaVersion: 2, billingCards: [bigCard] },
    billingLedgerMeta: manyMeta,
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const bulkRes = store.applyCardRulesChange('big-c1', { cutoffDay: 8 }, { asOfDate: '2026-12-30' });
    assert.equal(bulkRes.reassignedCount, 205);
    const bulkOps = store.getState().queue.filter((o) => o.type === 'saveBillingLedgerMetaBatch');
    assert.equal(bulkOps.length, 2, '205 moved rows chunked into 2 batch ops');
    assert.equal(bulkOps[0].items.length, 200);
    assert.equal(bulkOps[1].items.length, 5);
  } finally {
    await store.disconnect();
  }

  // Fail-closed guard: non-demo scriptVersion < 20 or undefined blocks applyCardRulesChange
  resetLocal();
  mem.set('el:cfg', JSON.stringify({ url: 'https://script.example/exec', key: 'k' }));
  mem.set('el:schemaMeta', JSON.stringify({ schemaVersion: 2, remoteSchemaVersion: 2, scriptVersion: 19, rolledBackToV1: false }));
  mem.set('el:billing', JSON.stringify({ cards: [bigCard], feeTemplates: [], statements: {}, ledgerMeta: {} }));
  await store.init();
  assert.throws(() => store.applyCardRulesChange('big-c1', { cutoffDay: 8 }), /Update Google Sheet script to v20 first/i);
  await store.disconnect();
});

await check('17. v3.31.1: already-on-8 mismatch detector finds rows stamped under 5 and repairs without changing cutoffDay', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-fix', name: 'CIB Card', accountName: 'CIB Card', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    accounts: [{ name: 'CIB Card', type: 'card', limit: 0, archived: false, closingDay: 8 }],
    entries: [
      { id: 'm-dec-7', date: '2026-12-07', description: 'Stale Dec 7', amount: 275, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Card' },
      { id: 'm-nov-7', date: '2026-11-07', description: 'Stale Nov 7', amount: 180, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Card' },
      { id: 'm-ok', date: '2026-12-12', description: 'Correct open', amount: 90, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Card' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: [
      { entryId: 'm-dec-7', cardId: 'c-fix', txType: 'purchase', statementKey: '2027-01', transactionDate: '2026-12-07' },
      { entryId: 'm-nov-7', cardId: 'c-fix', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-11-07' },
      { entryId: 'm-ok', cardId: 'c-fix', txType: 'purchase', statementKey: '2027-01', transactionDate: '2026-12-12' },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const det = store.detectCardCutoffMismatches('c-fix', '2026-12-30');
    assert.equal(det.movedCount, 2, 'detects exact 2 mismatched rows while card is already on cutoffDay 8');
    assert.equal(det.oldDueNext, 18000);
    assert.equal(det.newDueNext, 45500);
    assert.equal(det.oldCurrentCycle, 36500);
    assert.equal(det.newCurrentCycle, 9000);

    const repaired = store.applyCardRulesChange('c-fix', null, { reassignStatements: true, asOfDate: '2026-12-30' });
    assert.equal(repaired.card.cutoffDay, 8);
    assert.equal(repaired.reassignedCount, 2);
    assert.equal(store.getState().billing.ledgerMeta['m-dec-7'].statementKey, '2026-12');
    assert.equal(store.getState().billing.ledgerMeta['m-nov-7'].statementKey, '2026-11');
    assert.equal(store.detectCardCutoffMismatches('c-fix', '2026-12-30').movedCount, 0, 'mismatch cleared after repair');
  } finally {
    await store.disconnect();
  }
});

await check('18. v3.31.1: dueDay/dueMonthOffset change preserves custom effectivePayByDate overrides and updates defaults', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-due', name: 'Due Card', accountName: 'Due Card', cutoffDay: 8, dueDay: 5, dueMonthOffset: 1 });
  seedRemoteStore(makeBaseServer({
    accounts: [{ name: 'Due Card', type: 'card', limit: 0, archived: false, closingDay: 8 }],
    entries: [{ id: 'd-1', date: '2026-11-15', description: 'Test', amount: 250, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Due Card' }],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingStatements: [
      { cardId: 'c-due', key: '2026-11', effectivePayByDate: '2026-12-05', bankTotalDue: null, locked: false },
      { cardId: 'c-due', key: '2026-12', effectivePayByDate: '2027-01-03', bankTotalDue: null, locked: false },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const prev = store.previewCardRulesChange('c-due', { dueDay: 10, dueMonthOffset: 1 }, '2026-12-30');
    assert.equal(prev.dueDayChanged, true);
    assert.equal(prev.statementUpdates.length, 1, 'only default 2026-11 updates');
    assert.equal(prev.statementUpdates[0].key, '2026-11');
    assert.equal(prev.statementUpdates[0].newEffectivePayByDate, '2026-12-10');

    store.applyCardRulesChange('c-due', { dueDay: 10, dueMonthOffset: 1 }, { asOfDate: '2026-12-30' });
    assert.equal(store.getState().billing.statements['c-due:2026-11'].effectivePayByDate, '2026-12-10', 'default follows new dueDay');
    assert.equal(store.getState().billing.statements['c-due:2026-12'].effectivePayByDate, '2027-01-03', 'custom holiday override preserved');
    assert.equal(billing.statementPeriod('2027-01', store.getState().billing.cards[0]).dueDate, '2027-02-10', 'statements without override follow nominal 10th');
  } finally {
    await store.disconnect();
  }
});

await check('19. v3.31.1: previewStageAMigration surfaces legacy closingDay/dueDays and Stage A honors explicit cardOverrides', async () => {
  resetLocal();
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'Test Card', type: 'card', limit: 0, archived: false, closingDay: 5, dueDays: 25 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'sa-1', date: '2026-12-07', description: 'Dec 7 buy', amount: 120, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'Test Card' },
    ],
    prefs: { schemaVersion: 1 },
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const pv = store.previewStageAMigration();
    assert.equal(pv.hasLegacyCycleFields, true);
    assert.equal(pv.cards.length, 1);
    assert.equal(pv.cards[0].legacyClosingDay, 5);
    assert.equal(pv.cards[0].legacyDueDays, 25);

    await store.runStageAMigration({
      cardOverrides: { 'test card': { cutoffDay: 8, dueDay: 5, dueMonthOffset: 1 } },
    });
    assert.equal(store.getState().billing.cards[0].cutoffDay, 8);
    assert.equal(store.getState().billing.ledgerMeta['sa-1'].statementKey, '2026-12', 'stamped directly into 2026-12 under confirmed cutoff 8');
  } finally {
    await store.disconnect();
  }
});

await check('20. Dec-26 statement audit: opening 16,800.95 + net 16,764.88 - payments (3,895 + 24,000) = 5,670.83 closing, paid 2,000 -> 3,670.83 remaining + diagnostic proof', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-dec26', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5, dueMonthOffset: 1, creditLimit: 10000000 });
  // No manual Stage B seed: opening 16,800.95 carried automatically via legacy balanceAnchor at Nov 8 cutoff.
  const entries = [
    // Pre-anchor historical noise (must be ignored because balanceAnchorDate = 2026-11-08 already captures closing balance)
    { id: 'pre-hist', date: '2026-10-20', description: 'Old Oct spend', amount: 16021.52, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
    // Payments during Dec-26 cycle (Nov 9..Dec 8)
    { id: 'pay-nov12', date: '2026-11-12', description: 'Card payment', amount: 3895.00, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    { id: 'pay-dec01', date: '2026-12-01', description: 'Card payment', amount: 24000.00, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    // Earlier Dec-26 purchases (Nov 9..Dec 5)
    { id: 'buy-nov15', date: '2026-11-15', description: 'Supermarket & travel', amount: 10000.00, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
    { id: 'buy-nov28', date: '2026-11-28', description: 'Retail purchases', amount: 7077.52, type: 'Expense', category: 'Shopping', sub: 'Clothes', account: 'CIB Platinum' },
    // Fees totaling 52.86 (45.67 + 7.19)
    { id: 'fee-nov20', date: '2026-11-20', description: 'FX / SMS fees', amount: 45.67, type: 'Expense', category: 'Bills', sub: 'Fees', account: 'CIB Platinum' },
    // Credits / refunds in Dec-26 cycle: 1,519.99 + 2,999.99 + 141.30 = 4,661.28
    { id: 'ref-1519', date: '2026-11-18', description: 'Amazon refund', amount: 1519.99, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    { id: 'ref-2999', date: '2026-11-26', description: 'Merchant refund', amount: 2999.99, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    { id: 'ref-141', date: '2026-12-02', description: 'Credit adjustment', amount: 141.30, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    // 6-8 Dec items (cutoff 8 -> must ALL land in 2026-12, NOT 2027-01)
    { id: 'dec6-960', date: '2026-12-06', description: 'Dec 6 item A', amount: 960.00, type: 'Expense', category: 'Shopping', sub: 'Clothes', account: 'CIB Platinum' },
    { id: 'dec6-275', date: '2026-12-06', description: 'Dec 6 item B', amount: 275.00, type: 'Expense', category: 'Food', sub: 'Dining Out', account: 'CIB Platinum' },
    { id: 'dec7-213', date: '2026-12-07', description: 'Dec 7 item A', amount: 213.79, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
    { id: 'dec7-951', date: '2026-12-07', description: 'Dec 7 item B', amount: 951.00, type: 'Expense', category: 'Shopping', sub: 'Electronics', account: 'CIB Platinum' },
    { id: 'dec8-156', date: '2026-12-08', description: 'Dec 8 item A', amount: 156.00, type: 'Expense', category: 'Food', sub: 'Dining Out', account: 'CIB Platinum' },
    { id: 'dec8-239', date: '2026-12-08', description: 'Dec 8 item B', amount: 239.99, type: 'Expense', category: 'Bills', sub: 'Mobile', account: 'CIB Platinum' },
    { id: 'dec8-fee7', date: '2026-12-08', description: 'FX markup fee', amount: 7.19, type: 'Expense', category: 'Bills', sub: 'Fees', account: 'CIB Platinum' },
    // EPP installment slice billed on Dec 8 cutoff
    { id: 'inst-epp1-1', date: '2026-12-08', description: 'EPP Slice 1/6', amount: 1500.00, type: 'Expense', category: 'Installments', sub: 'Installment', account: 'CIB Platinum', instPlan: 'epp1', instIdx: 1 },
    // Post-cutoff payment (applied to Dec-26 closed Due Next)
    { id: 'pay-dec15', date: '2026-12-15', description: 'Partial payment', amount: 2000.00, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    // Post-cutoff refund (MUST land in 2027-01 open cycle, NOT reduce Dec-26 Due Next)
    { id: 'ref-post', date: '2026-12-12', description: 'Post-cutoff refund', amount: 500.00, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
  ];
  const meta = [
    { entryId: 'pre-hist', cardId: 'c-dec26', txType: 'purchase', statementKey: '2026-11', transactionDate: '2026-10-20' },
    { entryId: 'pay-nov12', cardId: 'c-dec26', txType: 'payment', statementKey: '2026-12', transactionDate: '2026-11-12', effectiveDate: '2026-11-12' },
    { entryId: 'pay-dec01', cardId: 'c-dec26', txType: 'payment', statementKey: '2026-12', transactionDate: '2026-12-01', effectiveDate: '2026-12-01' },
    { entryId: 'buy-nov15', cardId: 'c-dec26', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-11-15' },
    { entryId: 'buy-nov28', cardId: 'c-dec26', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-11-28' },
    { entryId: 'fee-nov20', cardId: 'c-dec26', txType: 'fee', statementKey: '2026-12', transactionDate: '2026-11-20' },
    { entryId: 'ref-1519', cardId: 'c-dec26', txType: 'refund', statementKey: '2026-12', transactionDate: '2026-11-18' },
    { entryId: 'ref-2999', cardId: 'c-dec26', txType: 'refund', statementKey: '2026-12', transactionDate: '2026-11-26' },
    { entryId: 'ref-141', cardId: 'c-dec26', txType: 'refund', statementKey: '2026-12', transactionDate: '2026-12-02' },
    { entryId: 'dec6-960', cardId: 'c-dec26', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-06' },
    { entryId: 'dec6-275', cardId: 'c-dec26', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-06' },
    { entryId: 'dec7-213', cardId: 'c-dec26', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-07' },
    { entryId: 'dec7-951', cardId: 'c-dec26', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-07' },
    { entryId: 'dec8-156', cardId: 'c-dec26', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-08' },
    { entryId: 'dec8-239', cardId: 'c-dec26', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-08' },
    { entryId: 'dec8-fee7', cardId: 'c-dec26', txType: 'fee', statementKey: '2026-12', transactionDate: '2026-12-08' },
    { entryId: 'inst-epp1-1', cardId: 'c-dec26', txType: 'installment', statementKey: '2026-12', transactionDate: '2026-12-08' },
    { entryId: 'pay-dec15', cardId: 'c-dec26', txType: 'payment', statementKey: '2027-01', transactionDate: '2026-12-15', effectiveDate: '2026-12-15' },
    { entryId: 'ref-post', cardId: 'c-dec26', txType: 'refund', statementKey: '2027-01', transactionDate: '2026-12-12' },
  ];
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 100000, dueDays: 28, balanceAnchor: 16800.95, balanceAnchorDate: '2026-11-08' },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries,
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: meta,
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const sum = store.getBillingSummary('c-dec26', '2026-12-30');
    const dec = sum.statements.find((s) => s.key === '2026-12');
    const jan = sum.statements.find((s) => s.key === '2027-01');
    assert.ok(dec && jan, 'both 2026-12 closed and 2027-01 open statements exist');
    assert.equal(dec.isOpen, false);
    assert.equal(jan.isOpen, true);
    assert.equal(dec.dueDate, '2027-01-05');
    assert.equal(dec.netTransactions, 1676488, 'net transactions = 16,764.88');
    assert.equal(dec.fees, 5286, 'fees = 52.86');
    assert.equal(dec.refunds, 466128, 'refunds = 4,661.28');
    assert.equal(dec.installments, 150000, 'EPP slice = 1,500.00');
    assert.equal(dec.cyclePaymentsTotal, 2789500, 'cycle payments = 3,895 + 24,000 = 27,895.00');
    assert.equal(dec.prepaymentsApplied, 1109405, 'prepayment over opening = 27,895 - 16,800.95 = 11,094.05');
    assert.equal(dec.totalDue, 567083, 'Dec-26 closing statement total = 5,670.83');
    assert.equal(dec.paidAmount, 200000, 'post-cutoff payment applied = 2,000.00');
    assert.equal(dec.totalDue - dec.paidAmount, 367083, 'Dec-26 remaining Due Next = 3,670.83');
    assert.equal(sum.closedUnpaidTotal, 367083);
    assert.equal(jan.refunds, 50000, 'post-cutoff refund stays in 2027-01 open cycle');
    assert.equal(sum.totalOwed, sum.ledgerIdentityTotal, 'ledger identity holds with legacy balanceAnchor');
    assert.equal(sum.totalOwed, 317083, 'totalOwed = 3,670.83 Due Next - 500.00 open refund = 3,170.83');

    // Verify Due Next Diagnostic view/log & sum proof
    const diag = sum.dueNextDiagnostic;
    assert.ok(diag, 'dueNextDiagnostic attached to summary');
    assert.equal(diag.anchorSource, 'legacyBalanceAnchor');
    assert.equal(diag.totalDueNextStatementsDue, 567083);
    assert.equal(diag.totalDueNextPaid, 200000);
    assert.equal(diag.totalDueNextRemaining, 367083);
    assert.equal(diag.dueNextMatchesClosedUnpaid, true);
    const stDiag = diag.statements.find((s) => s.key === '2026-12');
    assert.ok(stDiag, '2026-12 statement in diagnostic');
    assert.equal(stDiag.remainingDue, 367083);
    assert.equal(stDiag.sumProof.entriesMatchNetTransactions, true);
    assert.equal(stDiag.sumProof.formulaMatchesCalculatedTotalDue, true);
    assert.equal(stDiag.sumProof.bankStyleMatchesClosing, true);
    assert.equal(stDiag.sumProof.remainingFormulaMatches, true);
    assert.equal(diag.ledgerIdentity.matches, true);
    assert.equal(diag.openCycleSummary.postCutoffRefunds.length, 1);
    assert.equal(diag.openCycleSummary.postCutoffRefunds[0].amountPiasters, 50000);
    assert.equal(diag.entries.length, 14, 'all 14 Dec-26 non-payment entries listed (incl. 6-8 Dec, fees, refunds, EPP)');
    assert.equal(diag.excludedEntries.some((e) => e.id === 'pre-hist'), true, 'pre-anchor entry listed in excludedEntries');
    const logText = billing.formatDueNextDiagnosticLog(diag, 'EGP');
    assert.match(logText, /\[OK\]/);
    assert.match(logText, /2026-12-08.*FX markup fee/);
    assert.match(logText, /5,670\.83/);
  } finally {
    await store.disconnect();
  }
});

await check('21. Legacy mid-cycle balanceAnchor works automatically without Stage B seed, and Stage B overrides it cleanly', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-mid', name: 'CIB Mid', accountName: 'CIB Mid', cutoffDay: 8, dueDay: 5, dueMonthOffset: 1 });
  // Mid-cycle anchor on 2026-12-01 = 10,000.00 (balance after Nov 12 & Dec 1 payments + Nov 9..Dec 1 activity)
  // Post-anchor activity in Dec-26 (Dec 2..Dec 8): +2,000 purchase, -500 refund -> Dec-26 closing must be 11,500.00
  // Pre-anchor activity (Nov 15 +5,000, Nov 20 -3,000) is already baked into the Dec 1 anchor and must NOT double-count!
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Mid', type: 'card', limit: 0, archived: false, closingDay: 8, balanceAnchor: 10000, balanceAnchorDate: '2026-12-01' },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'pre-1', date: '2026-11-15', description: 'Before anchor', amount: 5000, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Mid' },
      { id: 'pre-pay', date: '2026-11-20', description: 'Before anchor pay', amount: 3000, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Mid' },
      { id: 'post-buy', date: '2026-12-06', description: 'After anchor buy', amount: 2000, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Mid' },
      { id: 'post-ref', date: '2026-12-07', description: 'After anchor ref', amount: 500, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Mid' },
      { id: 'jan-buy', date: '2026-12-15', description: 'Open cycle buy', amount: 1200, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Mid' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: [
      { entryId: 'pre-1', cardId: 'c-mid', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-11-15' },
      { entryId: 'pre-pay', cardId: 'c-mid', txType: 'payment', statementKey: '2026-12', transactionDate: '2026-11-20', effectiveDate: '2026-11-20' },
      { entryId: 'post-buy', cardId: 'c-mid', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-06' },
      { entryId: 'post-ref', cardId: 'c-mid', txType: 'refund', statementKey: '2026-12', transactionDate: '2026-12-07' },
      { entryId: 'jan-buy', cardId: 'c-mid', txType: 'purchase', statementKey: '2027-01', transactionDate: '2026-12-15' },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const sum = store.getBillingSummary('c-mid', '2026-12-30');
    const dec = sum.statements.find((s) => s.key === '2026-12');
    assert.equal(dec.totalDue, 1150000, 'mid-cycle anchor 10,000 + 2,000 - 500 = 11,500.00');
    assert.equal(sum.totalOwed, 1270000, '11,500 + 1,200 open = 12,700.00');
    assert.equal(sum.totalOwed, sum.ledgerIdentityTotal, 'ledger identity holds for mid-cycle legacy anchor');
    assert.equal(sum.dueNextDiagnostic.anchorSource, 'legacyBalanceAnchorMidCycle');
    assert.equal(sum.dueNextDiagnostic.statements[0].isAnchorStatement, true);
    assert.equal(sum.dueNextDiagnostic.statements[0].sumProof.formulaMatchesCalculatedTotalDue, true);
    assert.equal(sum.dueNextDiagnostic.statements[0].sumProof.bankStyleMatchesClosing, true);

    // Applying explicit Stage B seed supersedes legacy balanceAnchor cleanly
    store.applyStageBSeedSetup({ cardId: 'c-mid', confirmed: true, seedStatementKey: '2026-11', seedDate: '2026-11-08', openingBalanceSeed: 400000 });
    const afterSeed = store.getBillingSummary('c-mid', '2026-12-30');
    const decAfter = afterSeed.statements.find((s) => s.key === '2026-12');
    // Stage B: 4,000 opening - 3,000 payment (leaves 1,000 unpaid Nov) + (5,000 + 2,000 - 500) = 6,500 Dec cycle + 1,000 Nov unpaid = 7,500 closed total
    assert.equal(afterSeed.dueNextDiagnostic.anchorSource, 'stageBSeed');
    assert.equal(decAfter.totalDue, 650000);
    assert.equal(afterSeed.closedUnpaidTotal, 750000);
    assert.equal(afterSeed.totalOwed, afterSeed.ledgerIdentityTotal);
  } finally {
    await store.disconnect();
  }
});

await check('22. confirmReviewItem does NOT lock manualStatementOverride, so cutoff 5->8 reassigns confirmed credits into 2026-12', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-rev', name: 'CIB Rev', accountName: 'CIB Rev', cutoffDay: 5, dueDay: 5, dueMonthOffset: 1 });
  seedRemoteStore(makeBaseServer({
    accounts: [{ name: 'CIB Rev', type: 'card', limit: 0, archived: false, closingDay: 5 }],
    entries: [
      { id: 'cr-dec7', date: '2026-12-07', description: 'Refund on Dec 7', amount: 141.30, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Rev' },
      { id: 'buy-dec7', date: '2026-12-07', description: 'Buy on Dec 7', amount: 951.00, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Rev' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: [
      { entryId: 'cr-dec7', cardId: 'c-rev', txType: 'refund', needsReview: true, statementKey: '2027-01', transactionDate: '2026-12-07' },
      { entryId: 'buy-dec7', cardId: 'c-rev', txType: 'purchase', statementKey: '2027-01', transactionDate: '2026-12-07' },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    // Confirm review item as refund (without explicit statementKey override)
    store.confirmReviewItem('cr-dec7', { txType: 'refund' });
    const metaAfterConfirm = store.getState().billing.ledgerMeta['cr-dec7'];
    assert.equal(metaAfterConfirm.needsReview, false);
    assert.equal(metaAfterConfirm.manualStatementOverride, false, 'confirmReviewItem must NOT falsely lock manualStatementOverride');

    // Now change cutoff from 5 -> 8 with reassignStatements: true
    const res = store.applyCardRulesChange('c-rev', { cutoffDay: 8 }, { reassignStatements: true, asOfDate: '2026-12-30' });
    assert.equal(res.reassignedCount, 2, 'both buy-dec7 AND confirmed cr-dec7 move into 2026-12');
    assert.equal(store.getState().billing.ledgerMeta['cr-dec7'].statementKey, '2026-12');
    assert.equal(store.getState().billing.ledgerMeta['buy-dec7'].statementKey, '2026-12');
  } finally {
    await store.disconnect();
  }
});

await check('23. generateInstallmentEntries syncs ledgerMeta on cutoff change and statement isOpen/isSeed flags stay accurate', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-epp', name: 'CIB EPP', accountName: 'CIB EPP', cutoffDay: 5, dueDay: 5, dueMonthOffset: 1 });
  seedRemoteStore(makeBaseServer({
    accounts: [{ name: 'CIB EPP', type: 'card', limit: 0, archived: false, closingDay: 5 }],
    entries: [],
    prefs: { schemaVersion: 2, billingCards: [card] },
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const planId = store.saveInstallment({
      id: 'plan-sync',
      entryId: '',
      label: 'Laptop EPP',
      account: 'CIB EPP',
      principal: 3000,
      months: 3,
      start: '2026-12',
      monthly: 1000,
    });
    const sliceId = `inst-${planId}-1`;
    const sliceBefore = store.view().months.flatMap((mk) => store.view().by[mk].entries).find((e) => e.id === sliceId);
    assert.equal(sliceBefore.date, '2026-12-05');
    // Attach ledgerMeta for the generated slice (as Stage A / normal sync does)
    store.attachBillingMetaForEntry(sliceId, sliceBefore, { txType: 'installment' });
    assert.equal(store.getState().billing.ledgerMeta[sliceId].transactionDate, '2026-12-05');

    // Change cutoff from 5 -> 8 and regenerate installments
    store.applyCardRulesChange('c-epp', { cutoffDay: 8 }, { reassignStatements: true, asOfDate: '2026-12-30' });
    store.generateInstallmentEntries();
    const sliceAfter = store.view().months.flatMap((mk) => store.view().by[mk].entries).find((e) => e.id === sliceId);
    assert.equal(sliceAfter.date, '2026-12-08');
    assert.equal(store.getState().billing.ledgerMeta[sliceId].transactionDate, '2026-12-08', 'ledgerMeta.transactionDate synced with regenerated installment date');
    assert.equal(store.getState().billing.ledgerMeta[sliceId].statementKey, '2026-12');

    // Verify isOpen & isSeed flags on computed summary
    const sum = store.getBillingSummary('c-epp', '2026-12-30');
    const dec = sum.statements.find((s) => s.key === '2026-12');
    const jan = sum.statements.find((s) => s.key === '2027-01');
    assert.equal(dec.isOpen, false);
    assert.equal(jan.isOpen, true);
    assert.equal(dec.isSeed, false);
  } finally {
    await store.disconnect();
  }
});

await check('24. REGRESSION: mid-cycle balanceAnchor (16,891.40 @ 2026-12-23, AFTER Dec 8 cutoff) preserves closed 2026-12 Due Next = 3,670.83, separate Current Cycle, Total Owed = 33,701.58, Rem. Credit = 116,298.42', async () => {
  resetLocal();
  const card = billing.createCardConfig({
    id: 'c-real23',
    name: 'CIB Platinum',
    accountName: 'CIB Platinum',
    cutoffDay: 8,
    dueDay: 5,
    dueMonthOffset: 1,
    creditLimit: 15000000, // 150,000.00 EGP
  });
  const decEntries = [
    // Logged Nov-26 activity (short by +779.43 vs true bank opening 16,800.95)
    { id: 'r-nov-spend', date: '2026-10-25', description: 'Nov cycle logged spend', amount: 16021.52, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
    // Payments during Dec-26 cycle
    { id: 'r-pay-nov12', date: '2026-11-12', description: 'Card payment', amount: 3895.00, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    { id: 'r-pay-dec01', date: '2026-12-01', description: 'Card payment', amount: 24000.00, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    // Dec-26 charges, fees, EPP, refunds -> net 16,764.88
    { id: 'r-buy-nov15', date: '2026-11-15', description: 'Nov 15 retail', amount: 10000.00, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
    { id: 'r-buy-nov28', date: '2026-11-28', description: 'Nov 28 retail', amount: 7077.52, type: 'Expense', category: 'Shopping', sub: 'Clothes', account: 'CIB Platinum' },
    { id: 'r-fee-nov20', date: '2026-11-20', description: 'FX / SMS fees', amount: 45.67, type: 'Expense', category: 'Bills', sub: 'Fees', account: 'CIB Platinum' },
    { id: 'r-ref-1519', date: '2026-11-18', description: 'Refund A', amount: 1519.99, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    { id: 'r-ref-2999', date: '2026-11-26', description: 'Refund B', amount: 2999.99, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    { id: 'r-ref-141', date: '2026-12-02', description: 'Credit CR', amount: 141.30, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    { id: 'r-dec6-960', date: '2026-12-06', description: 'Dec 6 item A', amount: 960.00, type: 'Expense', category: 'Shopping', sub: 'Clothes', account: 'CIB Platinum' },
    { id: 'r-dec6-275', date: '2026-12-06', description: 'Dec 6 item B', amount: 275.00, type: 'Expense', category: 'Food', sub: 'Dining Out', account: 'CIB Platinum' },
    { id: 'r-dec7-213', date: '2026-12-07', description: 'Dec 7 item A', amount: 213.79, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
    { id: 'r-dec7-951', date: '2026-12-07', description: 'Dec 7 item B', amount: 951.00, type: 'Expense', category: 'Shopping', sub: 'Electronics', account: 'CIB Platinum' },
    { id: 'r-dec8-156', date: '2026-12-08', description: 'Dec 8 item A', amount: 156.00, type: 'Expense', category: 'Food', sub: 'Dining Out', account: 'CIB Platinum' },
    { id: 'r-dec8-239', date: '2026-12-08', description: 'Dec 8 item B', amount: 239.99, type: 'Expense', category: 'Bills', sub: 'Mobile', account: 'CIB Platinum' },
    { id: 'r-dec8-fee7', date: '2026-12-08', description: 'FX markup fee', amount: 7.19, type: 'Expense', category: 'Bills', sub: 'Fees', account: 'CIB Platinum' },
    { id: 'inst-repp-1', date: '2026-12-08', description: 'EPP Slice 1/6', amount: 1500.00, type: 'Expense', category: 'Installments', sub: 'Installment', account: 'CIB Platinum', instPlan: 'repp', instIdx: 1 },
    // Open cycle (2027-01: Dec 9..Jan 8) — payment & spend BEFORE anchorDate 2026-12-23
    { id: 'r-pay-dec15', date: '2026-12-15', description: 'Later Dec payment', amount: 2000.00, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    { id: 'r-open-pre23', date: '2026-12-18', description: 'Open cycle Dec 9-23 spend', amount: 13220.57, type: 'Expense', category: 'Shopping', sub: 'Electronics', account: 'CIB Platinum' },
    // Open cycle (2027-01) — spend AFTER anchorDate 2026-12-23
    { id: 'r-open-post23', date: '2026-12-27', description: 'Open cycle Dec 24-31 spend', amount: 16810.18, type: 'Expense', category: 'Shopping', sub: 'Electronics', account: 'CIB Platinum' },
  ];
  const decMeta = [
    { entryId: 'r-nov-spend', cardId: 'c-real23', txType: 'purchase', statementKey: '2026-11', transactionDate: '2026-10-25' },
    { entryId: 'r-pay-nov12', cardId: 'c-real23', txType: 'payment', statementKey: '2026-12', transactionDate: '2026-11-12', effectiveDate: '2026-11-12' },
    { entryId: 'r-pay-dec01', cardId: 'c-real23', txType: 'payment', statementKey: '2026-12', transactionDate: '2026-12-01', effectiveDate: '2026-12-01' },
    { entryId: 'r-buy-nov15', cardId: 'c-real23', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-11-15' },
    { entryId: 'r-buy-nov28', cardId: 'c-real23', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-11-28' },
    { entryId: 'r-fee-nov20', cardId: 'c-real23', txType: 'fee', statementKey: '2026-12', transactionDate: '2026-11-20' },
    { entryId: 'r-ref-1519', cardId: 'c-real23', txType: 'refund', statementKey: '2026-12', transactionDate: '2026-11-18' },
    { entryId: 'r-ref-2999', cardId: 'c-real23', txType: 'refund', statementKey: '2026-12', transactionDate: '2026-11-26' },
    { entryId: 'r-ref-141', cardId: 'c-real23', txType: 'refund', statementKey: '2026-12', transactionDate: '2026-12-02' },
    { entryId: 'r-dec6-960', cardId: 'c-real23', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-06' },
    { entryId: 'r-dec6-275', cardId: 'c-real23', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-06' },
    { entryId: 'r-dec7-213', cardId: 'c-real23', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-07' },
    { entryId: 'r-dec7-951', cardId: 'c-real23', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-07' },
    { entryId: 'r-dec8-156', cardId: 'c-real23', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-08' },
    { entryId: 'r-dec8-239', cardId: 'c-real23', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-12-08' },
    { entryId: 'r-dec8-fee7', cardId: 'c-real23', txType: 'fee', statementKey: '2026-12', transactionDate: '2026-12-08' },
    { entryId: 'inst-repp-1', cardId: 'c-real23', txType: 'installment', statementKey: '2026-12', transactionDate: '2026-12-08' },
    { entryId: 'r-pay-dec15', cardId: 'c-real23', txType: 'payment', statementKey: '2027-01', transactionDate: '2026-12-15', effectiveDate: '2026-12-15' },
    { entryId: 'r-open-pre23', cardId: 'c-real23', txType: 'purchase', statementKey: '2027-01', transactionDate: '2026-12-18' },
    { entryId: 'r-open-post23', cardId: 'c-real23', txType: 'purchase', statementKey: '2027-01', transactionDate: '2026-12-27' },
  ];

  // Case 24a: 2,000 payment BEFORE Dec 23 anchor (16,891.40 @ 2026-12-23)
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 150000, dueDays: 28, balanceAnchor: 16891.40, balanceAnchorDate: '2026-12-23' },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: decEntries,
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: decMeta,
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const sum = store.getBillingSummary('c-real23', '2026-12-31');
    const nov = sum.statements.find((s) => s.key === '2026-11');
    const dec = sum.statements.find((s) => s.key === '2026-12');
    const jan = sum.statements.find((s) => s.key === '2027-01');
    assert.ok(nov && dec && jan, '2026-11, 2026-12 closed, and 2027-01 open statements all preserved');
    assert.equal(sum.anchorSource, 'legacyBalanceAnchorMidCycle');
    assert.equal(sum.anchorDate, '2026-12-23');
    assert.equal(sum.anchorAmountPiasters, 1689140);
    assert.equal(sum.anchorLoggedNetUpToDatePiasters, 1611197);
    assert.equal(sum.anchorOpeningCarryPiasters, 77943, 'back-solved opening carry = +779.43');
    assert.equal(nov.totalDue, 1680095, 'Nov-26 closing = 16,021.52 + 779.43 = 16,800.95');
    assert.equal(nov.status, 'paid', 'Nov-26 fully cleared by Nov 12 + Dec 1 payments');
    assert.equal(dec.isOpen, false);
    assert.equal(dec.dueDate, '2027-01-05');
    assert.equal(dec.totalDue, 567083, 'Dec-26 statement closing = 5,670.83');
    assert.equal(dec.paidAmount, 200000, 'Dec-26 paid = 2,000.00');
    assert.equal(dec.totalDue - dec.paidAmount, 367083, 'Due Next remaining = 3,670.83');
    assert.equal(sum.closedUnpaidTotal, 367083, 'Due Next = 3,670.83');
    assert.equal(jan.isOpen, true);
    assert.equal(jan.dueDate, '2027-02-05');
    assert.equal(sum.currentCycleNet, 3003075, 'Current Cycle (9 Dec - 8 Jan) separate = 30,030.75');
    assert.equal(sum.totalOwed, 3370158, 'Total Owed = Due Next (3,670.83) + Current Cycle (30,030.75) = 33,701.58');
    assert.equal(sum.totalOwed, sum.closedUnpaidTotal + sum.currentCycleNet);
    assert.equal(sum.totalOwed, sum.ledgerIdentityTotal, 'ledger identity holds exactly');
    assert.equal(sum.availableCredit, 11629842, 'Rem. Credit = 150,000 - 33,701.58 = 116,298.42');
    const diag = sum.dueNextDiagnostic;
    assert.equal(diag.totalDueNextStatementsDue, 567083);
    assert.equal(diag.totalDueNextPaid, 200000);
    assert.equal(diag.totalDueNextRemaining, 367083);
    assert.equal(diag.dueNextMatchesClosedUnpaid, true);
    assert.equal(diag.ledgerIdentity.matches, true);
    assert.equal(diag.statements.length, 1, 'only 2026-12 is unpaid in Due Next');
    assert.equal(diag.statements[0].sumProof.entriesMatchNetTransactions, true);
    assert.equal(diag.statements[0].sumProof.formulaMatchesCalculatedTotalDue, true);
    assert.equal(diag.statements[0].sumProof.bankStyleMatchesClosing, true);
    assert.equal(diag.statements[0].sumProof.remainingFormulaMatches, true);
    const log = billing.formatDueNextDiagnosticLog(diag, 'EGP');
    assert.match(log, /Back-solved opening carry \(into 2026-11\): EGP 16,891\.40 anchor - EGP 16,111\.97 logged <= 2026-12-23 = EGP 779\.43/);
    assert.match(log, /Due Next Total: EGP 5,670\.83 \| Paid: EGP 2,000\.00 \| Remaining: EGP 3,670\.83/);
  } finally {
    await store.disconnect();
  }

  // Case 24b: 2,000 payment AFTER Dec 23 anchor (e.g. Dec 26) — anchor on Dec 23 still reflects full 5,670.83 Dec-26 + 11,220.57 open
  resetLocal();
  const entriesAfterPay = decEntries.map((e) =>
    e.id === 'r-pay-dec15' ? { ...e, date: '2026-12-26' }
      : e.id === 'r-open-pre23' ? { ...e, amount: 11220.57 }
      : e.id === 'r-open-post23' ? { ...e, amount: 18810.18 }
      : e
  );
  const metaAfterPay = decMeta.map((m) =>
    m.entryId === 'r-pay-dec15' ? { ...m, transactionDate: '2026-12-26', effectiveDate: '2026-12-26' } : m
  );
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 150000, dueDays: 28, balanceAnchor: 16891.40, balanceAnchorDate: '2026-12-23' },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: entriesAfterPay,
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: metaAfterPay,
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const sumB = store.getBillingSummary('c-real23', '2026-12-31');
    assert.equal(sumB.closedUnpaidTotal, 367083, 'Due Next = 3,670.83 even when 2,000 payment is after anchorDate');
    assert.equal(sumB.currentCycleNet, 3003075, 'Current Cycle = 11,220.57 + 18,810.18 = 30,030.75');
    assert.equal(sumB.totalOwed, 3370158, 'Total Owed = 16,891.40 - 2,000 + 18,810.18 = 33,701.58');
    assert.equal(sumB.totalOwed, sumB.ledgerIdentityTotal);
  } finally {
    await store.disconnect();
  }

  // Case 24c: No 2026-11 entries logged at all (ledger starts in 2026-12) -> back-solved opening carry = 16,800.95 into 2026-12
  resetLocal();
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 150000, dueDays: 28, balanceAnchor: 16891.40, balanceAnchorDate: '2026-12-23' },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: decEntries.filter((e) => e.id !== 'r-nov-spend'),
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: decMeta.filter((m) => m.entryId !== 'r-nov-spend'),
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const sumC = store.getBillingSummary('c-real23', '2026-12-31');
    const decC = sumC.statements.find((s) => s.key === '2026-12');
    assert.equal(sumC.anchorOpeningCycleKey, '2026-12');
    assert.equal(sumC.anchorOpeningCarryPiasters, 1680095, 'back-solved Dec-26 opening = 16,800.95');
    assert.equal(decC.totalDue, 567083, 'Dec-26 closing = 5,670.83');
    assert.equal(decC.paidAmount, 200000, 'Dec-26 paid = 2,000.00');
    assert.equal(sumC.closedUnpaidTotal, 367083, 'Due Next = 3,670.83');
    assert.equal(sumC.currentCycleNet, 3003075, 'Current Cycle = 30,030.75');
    assert.equal(sumC.totalOwed, 3370158, 'Total Owed = 33,701.58');
    assert.equal(sumC.totalOwed, sumC.ledgerIdentityTotal);
    assert.equal(sumC.availableCredit, 11629842, 'Rem. Credit = 116,298.42');
    assert.equal(sumC.dueNextDiagnostic.statements[0].sumProof.formulaMatchesCalculatedTotalDue, true);
    assert.equal(sumC.dueNextDiagnostic.statements[0].sumProof.bankStyleMatchesClosing, true);
  } finally {
    await store.disconnect();
  }
});

await check('25. needsReview resolution: reclassify payment (statementKey by effectiveDate), move to previous statement, edit date, preview Due Next delta, and sync Sheet', async () => {
  resetLocal();
  const card = billing.createCardConfig({
    id: 'c-revflow',
    name: 'CIB Platinum',
    accountName: 'CIB Platinum',
    cutoffDay: 8,
    dueDay: 5,
    dueMonthOffset: 1,
    creditLimit: 15000000,
  });
  // Reproduce the exact misclassified needsReview credits scenario:
  // - 2026-11-12 -3,895 logged as needsReview refund (actually card payment!)
  // - 2026-11-09 -138 logged as needsReview refund in 2026-12 (actually belongs to 2026-11, tx 8 Nov!)
  // - 1,519.99 / 2,999.99 / 141.30 logged as needsReview refunds in 2026-12
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 150000, dueDays: 28 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'nov-buy', date: '2026-10-20', description: 'Nov charges', amount: 16938.95, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
      { id: 'nov-ref-138', date: '2026-11-09', description: 'Merchant refund 138', amount: 138.00, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
      { id: 'pay-3895-wrong', date: '2026-11-12', description: 'Bank payment 3895', amount: 3895.00, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
      { id: 'pay-24000', date: '2026-12-01', description: 'Card payment 24000', amount: 24000.00, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
      { id: 'dec-charges', date: '2026-11-25', description: 'Dec cycle charges', amount: 21426.16, type: 'Expense', category: 'Shopping', sub: 'Electronics', account: 'CIB Platinum' },
      { id: 'ref-1519', date: '2026-11-18', description: 'Refund 1519.99', amount: 1519.99, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
      { id: 'ref-2999', date: '2026-11-26', description: 'Refund 2999.99', amount: 2999.99, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
      { id: 'ref-141', date: '2026-12-02', description: 'Refund 141.30', amount: 141.30, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
      { id: 'pay-2000', date: '2026-12-15', description: 'Post-cutoff payment', amount: 2000.00, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: [
      { entryId: 'nov-buy', cardId: 'c-revflow', txType: 'purchase', statementKey: '2026-11', transactionDate: '2026-10-20' },
      { entryId: 'nov-ref-138', cardId: 'c-revflow', txType: 'refund', needsReview: true, statementKey: '2026-12', transactionDate: '2026-11-09' },
      // Deliberately give pay-3895-wrong a stale wrong statementKey ('2026-11') AND txType 'refund' so reclassify must recompute statementKey='2026-12' by effectiveDate!
      { entryId: 'pay-3895-wrong', cardId: 'c-revflow', txType: 'refund', needsReview: true, statementKey: '2026-11', transactionDate: '2026-11-12' },
      { entryId: 'pay-24000', cardId: 'c-revflow', txType: 'payment', statementKey: '2026-12', transactionDate: '2026-12-01', effectiveDate: '2026-12-01' },
      { entryId: 'dec-charges', cardId: 'c-revflow', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-11-25' },
      { entryId: 'ref-1519', cardId: 'c-revflow', txType: 'refund', needsReview: true, statementKey: '2026-12', transactionDate: '2026-11-18' },
      { entryId: 'ref-2999', cardId: 'c-revflow', txType: 'refund', needsReview: true, statementKey: '2026-12', transactionDate: '2026-11-26' },
      { entryId: 'ref-141', cardId: 'c-revflow', txType: 'refund', needsReview: true, statementKey: '2026-12', transactionDate: '2026-12-02' },
      { entryId: 'pay-2000', cardId: 'c-revflow', txType: 'payment', statementKey: '2027-01', transactionDate: '2026-12-15', effectiveDate: '2026-12-15' },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const before = store.getBillingSummary('c-revflow', '2026-12-31');
    assert.equal(before.needsReviewIds.length, 5, 'all 5 items flagged needsReview');

    // Stage all 5 resolutions and preview BEFORE mutating anything:
    const staged = {
      'pay-3895-wrong': { txType: 'payment', effectiveDate: '2026-11-12' },
      'nov-ref-138': { txType: 'refund', moveToPreviousStatement: true },
      'ref-1519': { txType: 'refund' },
      'ref-2999': { txType: 'refund' },
      'ref-141': { txType: 'refund' },
    };
    const pv = store.previewReviewResolutions(staged, '2026-12-31');
    assert.equal(pv.count, 5);
    assert.equal(pv.lockedItems.length, 0);
    const pvPay = pv.items.find((i) => i.entryId === 'pay-3895-wrong');
    assert.equal(pvPay.nextTxType, 'payment');
    assert.equal(pvPay.nextStatementKey, '2026-12', 'reclassify payment recomputes statementKey by effectiveDate 2026-11-12 -> 2026-12');
    const pvMove = pv.items.find((i) => i.entryId === 'nov-ref-138');
    assert.equal(pvMove.nextStatementKey, '2026-11', 'moveToPreviousStatement shifts 2026-12 -> 2026-11');
    assert.equal(pv.combined.after.statementTotalDue, 567083, 'previewed Dec-26 statement total = 5,670.83');
    assert.equal(pv.combined.after.dueNext, 367083, 'previewed Due Next = 3,670.83');
    // Dry-run preview must NOT mutate state or queue
    assert.equal(store.getState().billing.ledgerMeta['pay-3895-wrong'].needsReview, true);
    assert.equal(store.getState().queue.length, 0);

    // Apply all staged resolutions and verify recalculation + Sheet sync queue
    const applied = store.applyReviewResolutions(staged);
    assert.equal(applied.appliedCount, 5);
    const mPay = store.getState().billing.ledgerMeta['pay-3895-wrong'];
    assert.equal(mPay.txType, 'payment');
    assert.equal(mPay.effectiveDate, '2026-11-12');
    assert.equal(mPay.statementKey, '2026-12');
    assert.equal(mPay.needsReview, false);
    const mMove = store.getState().billing.ledgerMeta['nov-ref-138'];
    assert.equal(mMove.statementKey, '2026-11');
    assert.equal(mMove.manualStatementOverride, true);
    assert.equal(mMove.needsReview, false);

    const after = store.getBillingSummary('c-revflow', '2026-12-31');
    assert.equal(after.needsReviewIds.length, 0, 'all needsReview flags cleared');
    assert.equal(after.statements.find((s) => s.key === '2026-12').totalDue, 567083);
    assert.equal(after.closedUnpaidTotal, 367083, 'Due Next matches preview exactly');
    assert.equal(after.closedUnpaidTotal, pv.combined.after.dueNext);
    assert.equal(after.totalOwed, after.ledgerIdentityTotal);

    // Sync to remote demo store and confirm Sheet persisted updated txType, statementKey, and needsReview=false
    await store.sync();
    const srv = JSON.parse(mem.get('el_demo_server'));
    const srvPay = srv.billingLedgerMeta.find((m) => m.entryId === 'pay-3895-wrong');
    const srvMove = srv.billingLedgerMeta.find((m) => m.entryId === 'nov-ref-138');
    assert.equal(srvPay.txType, 'payment');
    assert.equal(srvPay.statementKey, '2026-12');
    assert.equal(srvPay.needsReview, false);
    assert.equal(srvMove.statementKey, '2026-11');
    assert.equal(srvMove.needsReview, false);

    // Also test Edit Date action (2026-11-09 -> 2026-11-08 recalculates statementKey to 2026-11 and updates entry date)
    const editId = store.addEntry(
      { date: '2026-11-09', description: 'Late-posted credit', amount: 50, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
      { txType: 'refund', needsReview: true, statementKey: '2026-12', transactionDate: '2026-11-09' }
    );
    const pvDate = store.previewReviewResolution(editId, { txType: 'refund', transactionDate: '2026-11-08' }, '2026-12-31');
    assert.equal(pvDate.items[0].nextStatementKey, '2026-11');
    store.confirmReviewItem(editId, { txType: 'refund', transactionDate: '2026-11-08' });
    const editedMeta = store.getState().billing.ledgerMeta[editId];
    assert.equal(editedMeta.transactionDate, '2026-11-08');
    assert.equal(editedMeta.statementKey, '2026-11');
    assert.equal(editedMeta.needsReview, false);
    const editedEntry = store.view().by['2026-11'].entries.find((e) => e.id === editId);
    assert.equal(editedEntry.date, '2026-11-08', 'entry date updated on Edit Date resolution');
  } finally {
    await store.disconnect();
  }
});

await check('26. Missing-entry / duplicate-charge check: two identical same-day WE 136.80 charges are NEVER auto-deduped in store, billing, or SMS routing', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-we', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8, last4: '4029' },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    // 1. Store & billing keep BOTH identical WE 136.80 charges on the same day
    const id1 = store.addEntry({ date: '2026-12-03', description: 'WE', seller: 'WE', amount: 136.80, type: 'Expense', category: 'Bills', sub: 'Mobile', account: 'CIB Platinum' });
    const id2 = store.addEntry({ date: '2026-12-03', description: 'WE', seller: 'WE', amount: 136.80, type: 'Expense', category: 'Bills', sub: 'Mobile', account: 'CIB Platinum' });
    assert.notEqual(id1, id2);
    const sum = store.getBillingSummary('c-we', '2026-12-31');
    const dec = sum.statements.find((s) => s.key === '2026-12');
    assert.equal(dec.purchases, 27360, 'both WE 136.80 charges counted (136.80 x 2 = 273.60)');
    assert.equal(dec.entries.length, 2);

    // 2. detectSameDayDuplicateCharges surfaces the pair so user can confirm both are kept
    const dups = store.detectSameDayDuplicateCharges('c-we');
    assert.equal(dups.length, 1);
    assert.equal(dups[0].amountPiasters, 13680);
    assert.equal(dups[0].entries.length, 2);

    // 3. SMS inbox router NEVER silently drops a second WE 136.80 charge on the same day
    const { shouldRouteSmsToReview } = await import('../js/quick.js');
    const smsText = 'Your credit card ending with#4029 was charged for EGP 136.80 at WE on 03/12/26 at 10:20.';
    const hist = [{ date: '2026-12-03', description: 'WE', seller: 'WE', amount: 136.80, type: 'Expense', category: 'Bills', sub: 'Mobile', account: 'CIB Platinum' }];
    const parsed = parseMessages(smsText, {
      today: '2026-12-03',
      categories: { order: ['Bills'], map: { Bills: ['Mobile', 'Internet'] } },
      accounts: [{ name: 'CIB Platinum', type: 'card', last4: '4029' }],
      history: hist,
    });
    assert.equal(parsed[0].dup, true, 'parseMessages flags matching day/amount');
    assert.equal(shouldRouteSmsToReview(parsed), true, 'duplicate-looking Expense SMS routes to user review instead of silent auto-dedup');

    // Whereas an already-logged refund request followed by credited SMS (Income dup) still avoids double-logging
    const refundHist = [{ date: '2026-12-01', description: 'Jumia Mall', seller: 'Jumia Mall', amount: 686.25, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' }];
    const refSms = parseMessages('Your credit card ending with#4029 was credited with EGP 686.25 from JUMIA MALL on 04/12/26 at 12:00. Available limit is 1.', {
      today: '2026-12-04',
      categories: { order: ['Bills'], map: { Bills: ['Mobile'] } },
      accounts: [{ name: 'CIB Platinum', type: 'card', last4: '4029' }],
      history: refundHist,
    });
    assert.equal(refSms[0].dup, true);
    assert.equal(shouldRouteSmsToReview(refSms), false, 'duplicate refund-credited SMS stays silently deduped');
  } finally {
    await store.disconnect();
  }
});

await check('27. BUG 1: refund -> payment -> refund round-trip via store.updateEntry() updates Due Next, FIFO, effectiveDate, and syncs', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-rt', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'p-oct', date: '2026-10-05', description: 'Closed purchase', amount: 5000, type: 'Expense', category: 'Shopping', sub: 'Other', account: 'CIB Platinum' },
      { id: 'cr-1', date: '2026-10-12', description: 'Settlement transfer', amount: 3895, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: [
      { entryId: 'p-oct', cardId: 'c-rt', txType: 'purchase', statementKey: '2026-10', transactionDate: '2026-10-05' },
      { entryId: 'cr-1', cardId: 'c-rt', txType: 'refund', statementKey: '2026-11', transactionDate: '2026-10-12', needsReview: false },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const before = store.getBillingSummary('c-rt', '2026-10-20');
    assert.equal(before.closedUnpaidTotal, 500000, 'as refund, closed 2026-10 due remains 5000.00');
    assert.equal(before.currentCycleNet, -389500, 'refund only lowers open cycle 2026-11');

    // Reclassify refund -> payment via updateEntry
    const entry = store.view().by['2026-10'].entries.find((e) => e.id === 'cr-1');
    store.updateEntry('cr-1', { ...entry }, {
      txType: 'payment',
      statementKey: '2026-11',
      manualStatementOverride: false,
      transactionDate: '2026-10-12',
      effectiveDate: '2026-10-12',
      needsReview: false,
    });
    const afterPay = store.getBillingSummary('c-rt', '2026-10-20');
    assert.equal(afterPay.closedUnpaidTotal, 110500, 'as payment, 3895 allocates FIFO to 2026-10 (5000 - 3895 = 1105)');
    assert.equal(afterPay.currentCycleNet, 0, 'open cycle no longer carries refund');
    assert.equal(store.getState().billing.ledgerMeta['cr-1'].effectiveDate, '2026-10-12');
    const qMeta = store.getState().queue.filter((o) => o.type === 'saveBillingLedgerMeta' && o.id === 'cr-1');
    assert.ok(qMeta.length >= 1, 'saveBillingLedgerMeta queued for Sheet sync');
    assert.equal(qMeta[qMeta.length - 1].data.txType, 'payment');

    await store.sync();
    // Re-init from persisted storage to prove reload persistence
    await store.init();
    const afterSync = store.getBillingSummary('c-rt', '2026-10-20');
    assert.equal(afterSync.closedUnpaidTotal, 110500, 'payment persisted across sync + reload');
    assert.equal(store.getState().billing.ledgerMeta['cr-1'].txType, 'payment');

    // Flip payment -> refund via updateEntry (without explicit effectiveDate: must clear it)
    const entry2 = store.view().by['2026-10'].entries.find((e) => e.id === 'cr-1');
    store.updateEntry('cr-1', { ...entry2 }, {
      txType: 'refund',
      statementKey: '2026-11',
      manualStatementOverride: false,
      needsReview: false,
    });
    const afterBack = store.getBillingSummary('c-rt', '2026-10-20');
    assert.equal(afterBack.closedUnpaidTotal, 500000, 'switching back to refund restores 5000.00 closed due');
    assert.equal(store.getState().billing.ledgerMeta['cr-1'].effectiveDate, '', 'effectiveDate cleared when moving payment -> refund');
  } finally {
    await store.disconnect();
  }
});

await check('28. BUG 1: manualStatementOverride honored on payments/refunds, moveToNextStatement, and preview amount', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-mv', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'buy-1', date: '2026-10-05', description: 'Laptop', amount: 2000, type: 'Expense', category: 'Shopping', sub: 'Tech', account: 'CIB Platinum' },
      { id: 'ref-1', date: '2026-10-12', description: 'Merchant refund', amount: 500, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
      { id: 'pay-1', date: '2026-10-15', description: 'Card payment', amount: 400, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: [
      { entryId: 'buy-1', cardId: 'c-mv', txType: 'purchase', statementKey: '2026-10', transactionDate: '2026-10-05' },
      { entryId: 'ref-1', cardId: 'c-mv', txType: 'refund', statementKey: '2026-11', transactionDate: '2026-10-12', needsReview: false },
      { entryId: 'pay-1', cardId: 'c-mv', txType: 'payment', statementKey: '2026-11', transactionDate: '2026-10-15', effectiveDate: '2026-10-15', needsReview: false },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    // Move refund to next statement (2026-12)
    store.confirmReviewItem('ref-1', { txType: 'refund', moveToNextStatement: true });
    assert.equal(store.getState().billing.ledgerMeta['ref-1'].statementKey, '2026-12');
    assert.equal(store.getState().billing.ledgerMeta['ref-1'].manualStatementOverride, true);

    // Explicitly clearing manualStatementOverride in updateEntry without statementKey recomputes from date
    const refEntry = store.view().by['2026-10'].entries.find((e) => e.id === 'ref-1');
    store.updateEntry('ref-1', { ...refEntry }, { txType: 'refund', manualStatementOverride: false });
    assert.equal(store.getState().billing.ledgerMeta['ref-1'].statementKey, '2026-11');
    assert.equal(store.getState().billing.ledgerMeta['ref-1'].manualStatementOverride, false);

    // Payment manualStatementOverride honored in computeCardBilling
    store.confirmReviewItem('pay-1', { txType: 'payment', statementKey: '2026-12', manualStatementOverride: true });
    assert.equal(store.getState().billing.ledgerMeta['pay-1'].statementKey, '2026-12');
    assert.equal(store.getState().billing.ledgerMeta['pay-1'].manualStatementOverride, true);
    const sum = store.getBillingSummary('c-mv', '2026-12-20');
    const decStmt = sum.statements.find((s) => s.key === '2026-12');
    assert.ok(decStmt && decStmt.cyclePaymentsTotal === 40000, 'payment placed in manually overridden 2026-12 cycle');

    // Preview supports optional edited amount
    const prev = store.previewReviewResolution('ref-1', {
      txType: 'payment',
      statementKey: '2026-11',
      manualStatementOverride: false,
      amount: 1000,
      needsReview: false,
    }, '2026-10-20');
    assert.equal(prev.items[0].amountPiasters, 100000);
    assert.equal(prev.combined.delta.dueNext, -100000, 'preview uses edited 1000 amount when simulating payment');
  } finally {
    await store.disconnect();
  }
});

await check('29. BUG 1: applyReviewResolutions + undoReviewBatch restores txType/statement/needsReview/date, survives sync, and checks locks', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-un', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'b-1', date: '2026-10-04', description: 'Grocery', amount: 4000, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
      { id: 'u-1', date: '2026-10-14', description: 'Settlement', amount: 1500, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
      { id: 'u-2', date: '2026-10-16', description: 'Amazon return', amount: 300, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: [
      { entryId: 'b-1', cardId: 'c-un', txType: 'purchase', statementKey: '2026-10', transactionDate: '2026-10-04' },
      { entryId: 'u-1', cardId: 'c-un', txType: 'refund', statementKey: '2026-11', transactionDate: '2026-10-14', needsReview: true },
      // u-2 intentionally has no ledgerMeta initially
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const startDue = store.getBillingSummary('c-un', '2026-10-20').closedUnpaidTotal;
    assert.equal(startDue, 400000);

    const applied = store.applyReviewResolutions({
      'u-1': { txType: 'payment', effectiveDate: '2026-10-14' },
      'u-2': { txType: 'refund', transactionDate: '2026-10-06', updateEntryDate: true },
    });
    assert.equal(applied.appliedCount, 2);
    assert.ok(applied.undoBatch && applied.undoBatch.id);
    assert.equal(store.billingView().lastReviewUndo.id, applied.undoBatch.id);
    assert.equal(store.getBillingSummary('c-un', '2026-10-20').closedUnpaidTotal, 220000, '4000 - 1500 payment - 300 refund moved to 2026-10');

    // Apply & Sync immediately calls store.sync(): lastReviewUndo MUST survive sync()
    await store.sync();
    assert.ok(store.billingView().lastReviewUndo, 'lastReviewUndo survives sync()');

    // Lock target statement -> undoReviewBatch must fail atomically without mutating state
    store.reconcileStatement('c-un', '2026-10', { bankTotalDue: 370000, lock: true });
    assert.throws(() => store.undoReviewBatch(applied.undoBatch.id), /locked/i);
    assert.equal(store.getState().billing.ledgerMeta['u-1'].txType, 'payment', 'u-1 unchanged after blocked undo');

    // Reopen (clearing synthetic bankTotalDue from lock test) and undo cleanly
    store.reopenStatement('c-un', '2026-10');
    store.saveStatementMeta('c-un', '2026-10', { locked: false, bankTotalDue: null });
    const undone = store.undoReviewBatch(applied.undoBatch.id);
    assert.equal(undone.restored, true);
    assert.equal(undone.restoredCount, 2);
    assert.equal(store.billingView().lastReviewUndo, null);
    assert.equal(store.getState().billing.ledgerMeta['u-1'].txType, 'refund');
    assert.equal(store.getState().billing.ledgerMeta['u-1'].needsReview, true);
    assert.equal(store.getState().billing.ledgerMeta['u-2'], undefined, 'u-2 un-meta state restored');
    assert.equal(store.view().by['2026-10'].entries.find((e) => e.id === 'u-2').date, '2026-10-16', 'u-2 date restored');
    assert.equal(store.getBillingSummary('c-un', '2026-10-20').closedUnpaidTotal, 400000, 'Due Next restored');
    await store.sync();
    assert.equal(store.getBillingSummary('c-un', '2026-10-20').closedUnpaidTotal, 400000, 'restoration synced cleanly');
  } finally {
    await store.disconnect();
  }
});

await check('30. BUG 1 guardrail: billing.detectCreditHint() distinguishes payments vs refunds and ignores Apple Pay', () => {
  assert.equal(billing.detectCreditHint({ description: 'Settlement' }), 'payment');
  assert.equal(billing.detectCreditHint({ description: 'Card payment · CIB' }), 'payment');
  assert.equal(billing.detectCreditHint({ description: 'سداد بطاقة الائتمان' }), 'payment');
  assert.equal(billing.detectCreditHint({ description: 'Merchant refund' }), 'refund');
  assert.equal(billing.detectCreditHint({ description: 'Cashback bonus' }), 'refund');
  assert.equal(billing.detectCreditHint({ description: 'استرداد مبلغ' }), 'refund');
  assert.equal(billing.detectCreditHint({ description: 'Apple Pay Coffee' }), null);
  assert.equal(billing.detectCreditHint({ description: 'Refund Apple Pay' }), 'refund');
});

await check('31. BUG 3: FEE_TYPES object shape + EntrySheet avoids raw object children + ErrorBoundary wired', () => {
  assert.ok(Array.isArray(billing.FEE_TYPES) && billing.FEE_TYPES.length > 0);
  const ids = billing.FEE_TYPES.map((ft) => {
    assert.equal(typeof ft, 'object');
    assert.equal(typeof ft.id, 'string');
    assert.equal(typeof ft.label, 'string');
    return ft.id;
  });
  assert.equal(ids.filter((id) => id === 'interest').length, 1, 'interest appears exactly once in FEE_TYPES');
  const entrySrc = fs.readFileSync(path.join(rootDir, 'ui/src/components/EntrySheet.jsx'), 'utf8');
  assert.ok(!entrySrc.includes('[...billing.FEE_TYPES, \'interest\']'), 'crashy raw FEE_TYPES map removed');
  assert.ok(entrySrc.includes('ErrorBoundary'), 'EntrySheet wraps billing tab body in ErrorBoundary');
  const mainSrc = fs.readFileSync(path.join(rootDir, 'ui/src/main.jsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(rootDir, 'ui/src/App.jsx'), 'utf8');
  assert.ok(mainSrc.includes('ErrorBoundary'), 'main.jsx wraps App in ErrorBoundary');
  assert.ok(appSrc.includes('ErrorBoundary'), 'App.jsx wraps tab views in ErrorBoundary');
  const ebSrc = fs.readFileSync(path.join(rootDir, 'ui/src/components/ErrorBoundary.jsx'), 'utf8');
  assert.ok(ebSrc.includes('getDerivedStateFromError'), 'ErrorBoundary implements getDerivedStateFromError');
});

await check('32. BUG 4: FX fee 27.86 dated 2026-12-08 with blank category/sub updates Dec statement fees & Due Next +27.86 exactly, Api.gs v20 accepts it, and category totals ignore non-purchases', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-fx', name: 'Platinum Card', accountName: 'Platinum Card', cutoffDay: 8, dueDay: 5, dueMonthOffset: 1 });
  seedRemoteStore(makeBaseServer({
    months: ['2026-11', '2026-12', '2027-01'],
    accounts: [
      { name: 'Platinum Card', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 100000, dueDays: 28, balanceAnchor: null, balanceAnchorDate: '' },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'fx-base-1', date: '2026-11-20', description: 'Utility bill', amount: 1150, type: 'Expense', category: 'Bills', sub: 'Internet', account: 'Platinum Card' },
      { id: 'fx-legacy-fee', date: '2026-12-05', description: 'Stamp Duty', amount: 25, type: 'Expense', category: 'Bills', sub: 'Fees', account: 'Platinum Card' },
      { id: 'fx-pay-1', date: '2026-12-12', description: 'Card payment', amount: 500, type: 'Income', category: 'Income', sub: 'Income', account: 'Platinum Card' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: [
      { entryId: 'fx-base-1', cardId: 'c-fx', txType: 'purchase', statementKey: '2026-12', transactionDate: '2026-11-20' },
      { entryId: 'fx-legacy-fee', cardId: 'c-fx', txType: 'fee', feeType: 'stampDuty', statementKey: '2026-12', transactionDate: '2026-12-05' },
      { entryId: 'fx-pay-1', cardId: 'c-fx', txType: 'payment', statementKey: '2027-01', transactionDate: '2026-12-12', effectiveDate: '2026-12-12' },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const before = store.getBillingSummary('c-fx', '2027-01-01');
    const decBefore = before.statements.find((s) => s.key === '2026-12');
    assert.ok(decBefore, '2026-12 statement exists');
    assert.equal(decBefore.fees, 2500);
    assert.equal(before.closedUnpaidTotal, 115000 + 2500 - 50000);

    // Purchase category total excludes legacy Bills/Fees fee row.
    const catTotalsOf = (entries, meta) => {
      const m = {};
      for (const e of entries) {
        const mt = meta?.[e.id]?.txType;
        if (e.type !== 'Expense' || !e.category || ['fee', 'interest', 'cashAdvance'].includes(mt)) continue;
        m[e.category] = (m[e.category] || 0) + e.amount;
      }
      return m;
    };
    const beforeCats = catTotalsOf(
      store.view().months.flatMap((mk) => store.view().by[mk].entries),
      store.getState().billing.ledgerMeta
    );
    assert.equal(beforeCats.Bills, 1150, 'legacy Bills/Fees row excluded from Bills category total');

    const feeId = store.addEntry(
      {
        date: '2026-12-08',
        description: 'FX fee',
        amount: 27.86,
        type: 'Expense',
        category: '',
        sub: '',
        account: 'Platinum Card',
      },
      {
        cardId: 'c-fx',
        txType: 'fee',
        feeType: 'fxFee',
        transactionDate: '2026-12-08',
      }
    );
    await store.sync();

    const after = store.getBillingSummary('c-fx', '2027-01-01');
    const decAfter = after.statements.find((s) => s.key === '2026-12');
    assert.equal(decAfter.fees - decBefore.fees, 2786, 'FX fee lands in 2026-12 statement fees');
    assert.equal(after.closedUnpaidTotal - before.closedUnpaidTotal, 2786, 'Due Next increases by +27.86 exactly');
    const savedEntry = store.view().by['2026-12'].entries.find((e) => e.id === feeId);
    assert.equal(savedEntry.category, '');
    assert.equal(savedEntry.sub, '');
    assert.equal(store.getState().billing.ledgerMeta[feeId].txType, 'fee');
    assert.equal(store.getState().billing.ledgerMeta[feeId].feeType, 'fxFee');
    assert.equal(store.getState().billing.ledgerMeta[feeId].statementKey, '2026-12');

    const afterCats = catTotalsOf(
      store.view().months.flatMap((mk) => store.view().by[mk].entries),
      store.getState().billing.ledgerMeta
    );
    assert.deepEqual(afterCats, beforeCats, 'category totals unchanged after adding FX fee');

    // Confirm Api.gs v20 validate_() accepts blank category/sub on Expense rows.
    const mk = makeApiGsMock();
    const pushRes = mk.call('push', {
      clientSchemaVersion: 2,
      ops: [{
        type: 'add',
        id: 'gs-fx-fee',
        opId: 'op-gs-fx',
        ts: Date.now(),
        data: { date: '2026-12-08', description: 'FX fee', amount: 27.86, type: 'Expense', category: '', sub: '', account: '' },
      }],
    });
    assert.equal(pushRes.ok, true);
    assert.equal((pushRes.rejected || []).length, 0, `Api.gs v20 should not reject blank-category fee: ${JSON.stringify(pushRes.rejected)}`);
    const out = mk.call('pull', {});
    assert.equal(out.ok, true);
    const gsFee = (out.entries || []).find((e) => e.id === 'gs-fx-fee');
    assert.ok(gsFee, `Api.gs v20 accepted FX fee with blank category/sub (got ${(out.entries || []).length} entries, months=${JSON.stringify(out.months)})`);
    assert.equal(gsFee.category, '');
    assert.equal(gsFee.sub, '');
  } finally {
    await store.disconnect();
  }
});

await check('33. BUG 4: confirmPredictedFee defaults to blank category/sub and preserves templateId dedup', async () => {
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-pf', name: 'Platinum Card', accountName: 'Platinum Card', cutoffDay: 8, dueDay: 5 });
  const tpl = { id: 'tpl-pf', cardId: 'c-pf', name: 'FX markup', feeType: 'fxFee', amountPiasters: 1500, dayOfMonth: 8, enabled: true };
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'Platinum Card', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 100000, dueDays: 28, balanceAnchor: null, balanceAnchorDate: '' },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    prefs: { schemaVersion: 2, billingCards: [card], recurringFeeTemplates: [tpl] },
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    const before = store.getBillingSummary('c-pf', '2026-12-20');
    assert.equal(before.predictedFees.length, 1);
    const pf = before.predictedFees[0];
    const pfMonth = String(pf.transactionDate || pf.date).slice(0, 7);
    const id = store.confirmPredictedFee(pf);
    const entry = store.view().by[pfMonth].entries.find((e) => e.id === id);
    assert.ok(entry, 'confirmed fee entry saved in expected month');
    assert.equal(entry.category, '');
    assert.equal(entry.sub, '');
    assert.equal(store.getState().billing.ledgerMeta[id].templateId, 'tpl-pf');
    assert.equal(store.getBillingSummary('c-pf', '2026-12-20').predictedFees.length, 0);
    assert.equal(store.getBillingSummary('c-pf', '2026-12-20').totalOwed, 1500);
  } finally {
    await store.disconnect();
  }
});

await check('34. BUG 4 & BUG 5 UI contracts: categories hidden for non-purchases, date preserved through Continue, non-purchases excluded everywhere', () => {
  const entry = fs.readFileSync(path.join(rootDir, 'ui/src/components/EntrySheet.jsx'), 'utf8');
  const forms = fs.readFileSync(path.join(rootDir, 'ui/src/components/RedesignEntryForms.jsx'), 'utf8');
  const useBill = fs.readFileSync(path.join(rootDir, 'ui/src/hooks/useBilling.js'), 'utf8');
  const home = fs.readFileSync(path.join(rootDir, 'ui/src/components/HomeView.jsx'), 'utf8');
  const rHome = fs.readFileSync(path.join(rootDir, 'ui/src/components/RedesignHomeView.jsx'), 'utf8');
  const ins = fs.readFileSync(path.join(rootDir, 'ui/src/components/InsightsView.jsx'), 'utf8');
  const rIns = fs.readFileSync(path.join(rootDir, 'ui/src/components/RedesignInsightsView.jsx'), 'utf8');
  const flip = fs.readFileSync(path.join(rootDir, 'ui/src/components/HeroFlipModal.jsx'), 'utf8');
  const act = fs.readFileSync(path.join(rootDir, 'ui/src/components/ActivityView.jsx'), 'utf8');
  const rAct = fs.readFileSync(path.join(rootDir, 'ui/src/components/RedesignActivityView.jsx'), 'utf8');
  const row = fs.readFileSync(path.join(rootDir, 'ui/src/components/SwipeableTxRow.jsx'), 'utf8');
  const bAct = fs.readFileSync(path.join(rootDir, 'ui/src/components/billing/BillingActivitySection.jsx'), 'utf8');
  const stmtSheet = fs.readFileSync(path.join(rootDir, 'ui/src/components/billing/StatementDetailSheet.jsx'), 'utf8');

  // BUG 4 EntrySheet + RedesignEntryForms contracts
  assert.ok(entry.includes('showCategories={isPurchaseEntry}'));
  assert.ok(entry.includes('hideMerchantAndLocation={isFeeEntry}'));
  assert.ok(entry.includes('requiresCategory={isPurchaseEntry}'));
  assert.ok(entry.includes('edit-fee-type-panel'));
  assert.ok(!entry.includes("/bill|fee|bank|finance/i.test(c)"), 'auto-Bills category fallback removed');
  assert.ok(forms.includes('showCategories = true'));
  assert.ok(forms.includes('hideMerchantAndLocation = false'));
  assert.ok(forms.includes('requiresCategory = txType === \'expense\''));
  assert.equal((forms.match(/data-testid="entry-category-section"/g) || []).length, 4, 'all 4 redesign themes guard entry-category-section');
  assert.equal((forms.match(/data-testid="details-date-btn"/g) || []).length, 4, 'all 4 redesign themes wire details-date-btn');

  // BUG 5 date preservation contracts
  assert.ok(entry.includes('initSigRef'));
  assert.ok(entry.includes('calendarReturnMode'));
  assert.ok(entry.includes('data-testid="keypad-date-bar"'));
  assert.ok(entry.includes('onChangeDate='));
  assert.ok(entry.includes('setMode(calendarReturnMode)'));

  // Non-purchase exclusion contracts across views
  assert.ok(useBill.includes('export function getFeeTypeLabel'));
  assert.ok(useBill.includes('if (tx.isFeeOrInterest) continue;'));
  assert.ok(home.includes('tx.isNonPurchase'));
  assert.ok(rHome.includes('tx.isNonPurchase'));
  assert.ok(ins.includes('filterPurchaseScoped'));
  assert.ok(rIns.includes('filterPurchaseScoped'));
  assert.ok(flip.includes('!tx.isNonPurchase && Boolean(tx.category)'));
  assert.ok(act.includes('if (billingCtx?.billingActive && tx.isFeeOrInterest) return false;'));
  assert.ok(rAct.includes('if (billingCtx?.billingActive && tx.isFeeOrInterest) return false;'));
  assert.ok(row.includes('!isIncome && !tx.isNonPurchase && !tx.category'));
  assert.ok(bAct.includes('data-testid={`edit-fee-${tx.id}`}'));
  assert.ok(stmtSheet.includes("category: unexplainedDiff > 0 ? '' : 'Income'"));
});

await check('35. QA #2/#4/#8: anchor diff, Stage B today preview, JSON backup round-trip, and calendar split gross/refunds', async () => {
  // 1) computeCalendarVsBillingSplit when refunds exceed purchases before cutoff
  const splitCard = billing.createCardConfig({ id: 'c-sp', cutoffDay: 8, dueDay: 5 });
  const split = billing.computeCalendarVsBillingSplit({
    card: splitCard,
    calendarMonthKey: '2026-12',
    transactions: [
      { id: 'p1', txType: 'purchase', transactionDate: '2026-12-02', amountPiasters: 10000 },
      { id: 'r1', txType: 'refund', transactionDate: '2026-12-05', amountPiasters: 25000 },
      { id: 'p2', txType: 'purchase', transactionDate: '2026-12-15', amountPiasters: 40000 },
    ],
  });
  assert.equal(split.beforeCutoff.gross, 10000);
  assert.equal(split.beforeCutoff.total, 10000);
  assert.equal(split.beforeCutoff.refunds, 25000);
  assert.equal(split.beforeCutoff.net, -15000);
  assert.equal(split.beforeCutoff.count, 1);
  assert.equal(split.beforeCutoff.refundCount, 1);
  assert.equal(split.afterCutoff.gross, 40000);
  assert.equal(split.afterCutoff.total, 40000);
  assert.equal(split.calendarTotal, 50000);
  assert.equal(split.calendarRefunds, 25000);
  assert.equal(split.calendarNet, 25000);

  // 2) previewCardRulesChange with nextLegacyAnchor + previewStageBSeedSetup as-of-today + JSON backup round-trip
  resetLocal();
  const card = billing.createCardConfig({ id: 'c-qa', name: 'CIB Platinum', accountName: 'CIB Platinum', cutoffDay: 8, dueDay: 5 });
  seedRemoteStore(makeBaseServer({
    months: ['2026-11', '2026-12'],
    accounts: [
      { name: 'CIB Platinum', type: 'card', limit: 0, archived: false, closingDay: 8, balanceAnchor: 1200, balanceAnchorDate: '2026-11-10' },
      { name: 'Cash', type: 'cash', limit: 500, archived: false },
    ],
    entries: [
      { id: 'e-nov-1', date: '2026-11-05', description: 'Closed Purchase', amount: 1000, type: 'Expense', category: 'Food', sub: 'Groceries', account: 'CIB Platinum' },
      { id: 'e-nov-pay', date: '2026-11-25', description: 'Payment', amount: 1200, type: 'Income', category: 'Income', sub: 'Income', account: 'CIB Platinum' },
      { id: 'e-dec-1', date: '2026-12-03', description: 'Dec Purchase', amount: 450, type: 'Expense', category: 'Food', sub: 'Dining Out', account: 'CIB Platinum' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingLedgerMeta: [
      { entryId: 'e-nov-1', cardId: 'c-qa', txType: 'purchase', status: 'confirmed', statementKey: '2026-11', transactionDate: '2026-11-05', effectiveDate: '', needsReview: false, manualStatementOverride: false, notes: '' },
      { entryId: 'e-nov-pay', cardId: 'c-qa', txType: 'payment', status: 'confirmed', statementKey: '2026-12', transactionDate: '2026-11-25', effectiveDate: '2026-11-25', needsReview: false, manualStatementOverride: false, notes: '' },
      { entryId: 'e-dec-1', cardId: 'c-qa', txType: 'purchase', status: 'confirmed', statementKey: '2026-12', transactionDate: '2026-12-03', effectiveDate: '', needsReview: false, manualStatementOverride: false, notes: '' },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  await store.sync();
  try {
    const rulesPrev = store.previewCardRulesChange('c-qa', null, '2026-12-20', {
      nextLegacyAnchor: { amountPiasters: 300000, date: '2026-11-10' },
    });
    assert.equal(rulesPrev.anchorChanged, true);
    assert.equal(rulesPrev.hasImpact, true);
    assert.ok(rulesPrev.affectedStatements.length > 0, 'anchor change lists affected statements');
    assert.equal(rulesPrev.rewritesHistoricalStatements, true);
    assert.equal(rulesPrev.rewritesPaidStatements, true);

    const stageBPrev = store.previewStageBSeedSetup({
      cardId: 'c-qa',
      seedStatementKey: '2026-11',
      seedDate: '2026-11-08',
      seedDueDate: '2026-12-05',
      openingBalanceSeed: 200000,
      asOfDate: '2026-12-20',
    });
    assert.equal(stageBPrev.diff.asOfDate, '2026-12-20');
    assert.equal(stageBPrev.diff.hadLegacyAnchor, true);
    assert.equal(typeof stageBPrev.diff.dueNextBefore, 'number');
    assert.equal(typeof stageBPrev.diff.dueNextAfter, 'number');
    assert.equal(typeof stageBPrev.diff.currentCycleBefore, 'number');
    assert.equal(typeof stageBPrev.diff.currentCycleAfter, 'number');
    assert.equal(stageBPrev.diff.totalOwedDelta, stageBPrev.diff.totalOwedAfter - stageBPrev.diff.totalOwedBefore);

    // JSON backup round-trip through store.js + demoTransport
    const snapshotJson = store.exportFullJsonSnapshot();
    const addedId = store.addEntry({
      date: '2026-12-18',
      description: 'Temp Mutated Entry',
      amount: 777,
      type: 'Expense',
      category: 'Food',
      sub: 'Coffee',
      account: 'Cash',
    });
    store.deleteEntry('e-dec-1');
    await store.sync();
    const mutatedView = store.view();
    assert.ok(mutatedView.by['2026-12'].entries.some((e) => e.id === addedId));
    assert.ok(!mutatedView.by['2026-12'].entries.some((e) => e.id === 'e-dec-1'));

    const restorePreview = store.previewJsonSnapshotRestore(snapshotJson);
    assert.ok(restorePreview && restorePreview.counts);
    assert.equal(restorePreview.counts.entriesAdded, 1);
    assert.equal(restorePreview.counts.entriesRemoved, 1);
    await store.applyJsonSnapshotRestore(snapshotJson, { confirmed: true });
    await store.sync();

    const restoredView = store.view();
    assert.ok(!restoredView.by['2026-12'].entries.some((e) => e.id === addedId), 'mutated entry removed after restore');
    assert.ok(restoredView.by['2026-12'].entries.some((e) => e.id === 'e-dec-1'), 'deleted entry restored after restore');
    const restoredBv = store.billingView();
    assert.equal(restoredBv.cards.length, 1);
    assert.equal(restoredBv.ledgerMeta['e-dec-1']?.txType, 'purchase');
  } finally {
    await store.disconnect();
  }
});

await check('Round 2: Stage B preserves existing pay-by override and saveInstallment rejects payDay before purchase date', async () => {
  resetLocal();
  const card = billing.createCardConfig({
    id: 'c-r2',
    name: 'Platinum Card',
    accountName: 'Platinum Card',
    cutoffDay: 8,
    dueDay: 5,
    dueMonthOffset: 1,
    creditLimit: 15000000,
  });
  seedRemoteStore(makeBaseServer({
    accounts: [
      { name: 'Platinum Card', type: 'card', limit: 0, archived: false, closingDay: 8, creditLimit: 150000, dueDays: 28 },
      { name: 'Cash', type: 'cash', limit: 0, archived: false },
    ],
    entries: [
      { id: 'r2-buy', date: '2026-12-20', description: 'Laptop', amount: 1200, type: 'Expense', category: 'Shopping', sub: 'Electronics', account: 'Platinum Card' },
    ],
    prefs: { schemaVersion: 2, billingCards: [card] },
    billingStatements: [
      { key: '2026-12', cardId: 'c-r2', effectivePayByDate: '2027-01-04', bankTotalDue: null, locked: false, needsReconciliation: false },
    ],
    billingLedgerMeta: [
      { entryId: 'r2-buy', cardId: 'c-r2', txType: 'purchase', statementKey: '2027-01', transactionDate: '2026-12-20' },
    ],
  }));
  await store.init();
  await store.connect({ demo: true });
  try {
    // Stage B preview & apply preserve saved effectivePayByDate override (2027-01-04) vs nominal due (2027-01-05)
    const prev = store.previewStageBSeedSetup({
      cardId: 'c-r2',
      seedStatementKey: '2026-12',
      seedDate: '2026-12-08',
      seedDueDate: '2027-01-05',
      seedEffectivePayByDate: null,
      openingBalanceSeed: 500000,
      asOfDate: '2026-12-31',
    });
    assert.equal(prev.diff.seedDueDate, '2027-01-05');
    assert.equal(prev.diff.seedEffectivePayByDate, '2027-01-04');
    const prevDec = prev.after.statements.find((s) => s.key === '2026-12');
    assert.equal(prevDec.dueDate, '2027-01-05');
    assert.equal(prevDec.effectivePayByDate, '2027-01-04');

    store.applyStageBSeedSetup({
      cardId: 'c-r2',
      confirmed: true,
      seedStatementKey: '2026-12',
      seedDate: '2026-12-08',
      seedDueDate: '2027-01-05',
      seedEffectivePayByDate: null,
      openingBalanceSeed: 500000,
    });
    const afterSum = store.getBillingSummary('c-r2', '2026-12-31');
    const afterDec = afterSum.statements.find((s) => s.key === '2026-12');
    assert.equal(afterDec.dueDate, '2027-01-05');
    assert.equal(afterDec.effectivePayByDate, '2027-01-04');

    // saveInstallment rejects explicit payDay placing first installment before purchase date (2026-12-15 < 2026-12-20)
    assert.throws(() => store.saveInstallment({
      id: 'r2-bad-plan',
      entryId: 'r2-buy',
      label: 'Laptop',
      account: 'Platinum Card',
      principal: 1200,
      months: 6,
      start: '2027-01',
      payDay: 15,
    }), /cannot be before purchase date/i);

    // Accepting suggestedStart 2027-02 (first bill 2027-01-15 >= 2026-12-20) succeeds
    const okId = store.saveInstallment({
      id: 'r2-ok-plan',
      entryId: 'r2-buy',
      label: 'Laptop',
      account: 'Platinum Card',
      principal: 1200,
      months: 6,
      start: '2027-02',
      payDay: 15,
    });
    assert.equal(okId, 'r2-ok-plan');
  } finally {
    await store.disconnect();
  }
});

console.log(`\nBilling tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
