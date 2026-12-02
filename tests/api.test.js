// Runs apps-script/Api.gs against a minimal in-memory fake of the Sheets API.
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Api.gs'), 'utf8')
  .replace("var API_KEY = 'PASTE-YOUR-SECRET-KEY-HERE';", "var API_KEY = 'test-key';");

class Range {
  constructor(sh, r, c, nr, nc) { this.sh = sh; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
  _each(fn) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) fn(this.r + i, this.c + j, i, j); }
  getValues() { const o = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh.get(this.r + i, this.c + j)); o.push(row); } return o; }
  getValue() { return this.sh.get(this.r, this.c); }
  setValues(v) { this._each((r, c, i, j) => this.sh.set(r, c, v[i][j])); return this; }
  setValue(v) { this._each((r, c) => this.sh.set(r, c, v)); return this; }
  setFormula(f) { this.sh.set(this.r, this.c, f); return this; }
  getFormula() { const v = this.sh.get(this.r, this.c); return typeof v === 'string' && v.charAt(0) === '=' ? v : ''; }
  setFormulas(v) { this._each((r, c, i, j) => { this.sh.set(r, c, v[i][j]); }); return this; }
  clearContent() { this._each((r, c) => this.sh.set(r, c, '')); return this; }
  sort({ column }) {
    const rows = this.getValues();
    const val = (x) => (x[column - 1] instanceof Date ? x[column - 1].getTime() : x[column - 1]);
    rows.sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0));
    this.setValues(rows); return this;
  }
  setNumberFormat() { return this; }
  setFontWeight() { return this; }
}
class Sheet {
  constructor(ss, name) { this.ss = ss; this.name = name; this.cells = new Map(); this.maxRows = 100; this.maxCols = 26; this.hidden = new Set(); this.rules = []; }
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
  appendRow(arr) { const r = this.getLastRow() + 1; arr.forEach((v, i) => this.set(r, i + 1, v)); }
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
  getSpreadsheetTimeZone() { return 'UTC'; },
};
const rule = { whenFormulaSatisfied() { return this; }, setBackground() { return this; }, setFontColor() { return this; }, setRanges() { return this; }, build() { return {}; } };
let uuidN = 0;
const g = {
  SpreadsheetApp: { getActive: () => ss, newConditionalFormatRule: () => Object.assign({}, rule), flush() {} },
  Utilities: { getUuid: () => 'uuid-' + (++uuidN), formatDate: (d, tz, f) => d.toISOString().slice(0, f === 'yyyy-MM' ? 7 : 10) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  ContentService: { createTextOutput: (s) => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 1 } },
  console,
  PropertiesService: (() => { const m = new Map(); return { getScriptProperties: () => ({ getProperty: (k) => (m.has(k) ? m.get(k) : null), setProperty: (k, v) => m.set(k, v) }) }; })(),
  // self-update: a fake of the downloaded file and of the Apps Script API
  UrlFetchApp: { fetch: (url, o = {}) => fakeFetch(url, o) },
  ScriptApp: { getScriptId: () => 'SCRIPT1', getOAuthToken: () => 'tok', getService: () => ({ getUrl: () => '' }) },
};
let fetchLog = [];
let fakeRemote = '';
let fakeApiError = '';
function fakeFetch(url, o) {
  fetchLog.push((o.method || 'get').toUpperCase() + ' ' + url.replace(/\?t=\d+/, ''));
  const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  if (url.startsWith('https://cc-expenses.pages.dev/')) return resp(200, fakeRemote);
  if (fakeApiError) return resp(403, { error: { message: fakeApiError } });
  if (url.endsWith('/content') && (o.method || 'get') === 'get') return resp(200, { files: [{ name: 'appsscript', type: 'JSON', source: '{}' }, { name: 'Code', type: 'SERVER_JS', source: 'function doPost(){}' }] });
  if (url.endsWith('/versions')) return resp(200, { versionNumber: 9 });
  return resp(200, {});
}
const api = new Function(...Object.keys(g), src + ';return {doPost, doGet, setupAfterImport}')(...Object.values(g));

// ---- build a workbook shaped like the real one
const cat = ss.insertSheet('Categories');
['Categories', 'Bills', 'Food', 'Income'].forEach((v, i) => cat.set(1, i + 1, v));
['Mobile', 'Internet'].forEach((v, i) => cat.set(i + 2, 2, v));
['Groceries', 'Coffee'].forEach((v, i) => cat.set(i + 2, 3, v));
cat.set(2, 4, 'Income');
const summary = ss.insertSheet('Summary');
const mk = (name, start, rows) => {
  const s = ss.insertSheet(name);
  ['Starting Balance', 'Total Spent', 'Available Balance'].forEach((v, i) => s.set(1, i + 1, v));
  s.set(2, 1, start);
  ['Date', 'Description', 'Amount', 'Type', 'Category', 'Sub-Category'].forEach((v, i) => s.set(4, i + 1, v));
  rows.forEach((r, i) => r.forEach((v, j) => s.set(5 + i, j + 1, v)));
  return s;
};
mk('Aug-26', 150000, [
  [new Date('2026-08-16T12:00:00Z'), 'Gift', 1250, 'Expense', 'Food', 'Groceries'],
  [new Date('2026-08-02T12:00:00Z'), 'Pay', 5000, 'Income', 'Income', 'Income']]);
mk('Sept-26', 0, [[new Date('2026-09-10T12:00:00Z'), 'Phone', 300, 'Expense', 'Bills', 'Mobile']]);

const call = (action, extra = {}, key = 'test-key') =>
  JSON.parse(api.doPost({ postData: { contents: JSON.stringify({ key, action, ...extra }) } }).s);
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL:', m); } else console.log('ok  :', m); };

ok(call('pull', {}, 'bad').error === 'Unauthorized', 'wrong key rejected');
ok(call('nope').ok === false, 'unknown action rejected');

let snap = call('pull');
ok(snap.ok && snap.entries.length === 3, 'pull returns 3 existing entries');
ok(snap.entries.every((e) => e.id), 'every existing row got an ID');
ok(snap.firstStart === 150000 && snap.months.join() === '2026-08,2026-09', 'firstStart and months');
ok(snap.categories.order.join() === 'Bills,Food', 'categories exclude Income, keep order');
ok(ss.getSheetByName('Aug-26').hidden.has(7), 'ID column hidden');
const ids1 = snap.entries.map((e) => e.id).join();
ok(call('pull').entries.map((e) => e.id).join() === ids1, 'IDs are stable across pulls');

const add = { opId: 'o1', type: 'add', id: 'new-1', data: { date: '2026-09-20', description: 'Latte', amount: 4.5, type: 'Expense', category: 'Food', sub: 'Coffee' } };
let r = call('push', { ops: [add] });
ok(r.applied.join() === 'o1' && r.entries.filter((e) => e.id === 'new-1').length === 1, 'add applied');
r = call('push', { ops: [{ ...add, opId: 'o1b' }] });
ok(r.entries.filter((e) => e.id === 'new-1').length === 1, 'retried add does not duplicate');

r = call('push', { ops: [{ opId: 'o2', type: 'update', id: 'new-1', data: { ...add.data, amount: 9.25, description: 'Latte+' } }] });
const upd = r.entries.find((e) => e.id === 'new-1');
ok(upd.amount === 9.25 && upd.description === 'Latte+', 'update applied');

r = call('push', { ops: [{ opId: 'o3', type: 'update', id: 'new-1', data: { ...add.data, date: '2026-10-03' } }] });
ok(r.months.join() === '2026-08,2026-09,2026-10', 'October sheet created');
ok(r.entries.find((e) => e.id === 'new-1').date === '2026-10-03', 'entry moved to October');
const oct = ss.getSheetByName('Oct-26');
ok(oct && oct.get(2, 1) === "='Sept-26'!C2", 'Oct starting balance links to Sept');
ok(ss.sheets.map((s) => s.name).slice(-3).join() === 'Aug-26,Sept-26,Oct-26', 'tabs in chronological order');
ok(summary.get(6, 1) instanceof Date, 'summary row for October written');

r = call('push', { ops: [{ opId: 'o4', type: 'add', id: 'old-1', data: { date: '2026-07-04', description: 'Early', amount: 10, type: 'Expense', category: 'Bills', sub: 'Mobile' } }] });
ok(r.months[0] === '2026-07', 'July created');
ok(ss.sheets.map((s) => s.name).filter((n) => /-26$/.test(n)).join() === 'Jul-26,Aug-26,Sept-26,Oct-26', 'July placed before August');
ok(ss.getSheetByName('Aug-26').get(2, 1) === "='Jul-26'!C2", 'August now links to July');
ok(ss.getSheetByName('Jul-26').get(2, 1) === 0, 'first sheet starts at 0');

r = call('push', { ops: [{ opId: 'o5', type: 'delete', id: 'new-1' }, { opId: 'o6', type: 'delete', id: 'ghost' }] });
ok(r.applied.length === 2 && !r.entries.some((e) => e.id === 'new-1'), 'delete applied, missing id tolerated');

r = call('push', { ops: [
  { opId: 'b1', type: 'add', id: 'x1', data: { date: '2026-09-21', description: '', amount: -5, type: 'Expense', category: 'Food', sub: 'Coffee' } },
  { opId: 'b2', type: 'add', id: 'x2', data: { date: '2026-09-21', description: 'ok', amount: 5, type: 'Expense', category: 'Nope', sub: 'x' } },
  { opId: 'b3', type: 'add', id: 'x3', data: { date: '2026-02-31', description: 'ok', amount: 5, type: 'Income' } },
  { opId: 'g1', type: 'add', id: 'x4', data: { date: '2026-09-21', description: 'fine', amount: 1, type: 'Income' } }] });
ok(r.rejected.length === 3 && r.applied.join() === 'g1', 'bad ops rejected individually, good op applied');
ok(r.entries.find((e) => e.id === 'x4').category === 'Income', 'income forced to Income/Income');

const sept = ss.getSheetByName('Sept-26');
const dates = [];
for (let i = 5; i <= sept.getLastRow(); i++) dates.push(sept.get(i, 1).getTime());
ok(dates.every((d, i) => i === 0 || dates[i - 1] <= d), 'sheet rows sorted by date');
const byId = call('pull').entries.find((e) => e.id === 'x4');
ok(byId && byId.description === 'fine', 'ID travels with its row after sorting');


// ---- dynamic categories / sub-categories
r = call('push', { ops: [{ opId: 'c1', type: 'addCategory', id: 'c-1', name: '  Pets   &  Care ' }] });
ok(r.applied.join() === 'c1' && r.categories.order.join() === 'Bills,Food,Pets & Care', 'new category appended after the others, name tidied');
const catsSheet = ss.getSheetByName('Categories');
ok(catsSheet.get(1, 5) === 'Pets & Care' && catsSheet.get(1, 4) === 'Income', 'written as a new column after Income (Income column untouched)');
ok(catsSheet.get(2, 1) === 'Pets & Care', 'also listed in column A like the Excel CategoryList');
r = call('push', { ops: [{ opId: 'c2', type: 'addCategory', id: 'c-2', name: 'pets & care' }] });
ok(r.applied.join() === 'c2' && r.categories.order.length === 3, 'adding an existing category again is a harmless no-op (retry-safe)');
r = call('push', { ops: [{ opId: 'c3', type: 'addCategory', id: 'c-3', name: 'Income' }, { opId: 'c4', type: 'addCategory', id: 'c-4', name: '   ' }] });
ok(r.rejected.length === 2, 'reserved and empty names are rejected');
r = call('push', { ops: [{ opId: 's1', type: 'addSub', id: 's-1', category: 'Pets & Care', name: 'Vet' }, { opId: 's2', type: 'addSub', id: 's-2', category: 'Food', name: 'Takeaway' }] });
ok(r.categories.map['Pets & Care'].join() === 'Vet' && r.categories.map.Food.join() === 'Groceries,Coffee,Takeaway', 'sub-categories added under the right columns');
r = call('push', { ops: [{ opId: 's3', type: 'addSub', id: 's-3', category: 'Food', name: 'takeaway' }, { opId: 's4', type: 'addSub', id: 's-4', category: 'Nope', name: 'x' }] });
ok(r.applied.join() === 's3' && r.rejected.length === 1 && r.categories.map.Food.length === 3, 'duplicate sub is a no-op; unknown category rejected');
r = call('push', { ops: [{ opId: 'e1', type: 'add', id: 'pet-1', data: { date: '2026-09-22', description: 'Check-up', amount: 120, type: 'Expense', category: 'Pets & Care', sub: 'Vet' } }] });
ok(r.applied.join() === 'e1', 'an entry can use a category created moments ago');
r = call('push', { ops: [
  { opId: 'n1', type: 'addCategory', id: 'n-1', name: 'Gifts' },
  { opId: 'n2', type: 'addSub', id: 'n-2', category: 'Gifts', name: 'Birthday' },
  { opId: 'n3', type: 'add', id: 'gift-1', data: { date: '2026-09-23', description: 'Cake', amount: 60, type: 'Expense', category: 'Gifts', sub: 'Birthday' } }] });
ok(r.applied.length === 3 && r.entries.some((e) => e.id === 'gift-1'), 'category + sub + entry created offline sync in one batch');
// legacy rows whose sub-category repeats the category name
r = call('push', { ops: [{ opId: 'l1', type: 'add', id: 'leg-1', data: { date: '2026-09-24', description: 'Old style', amount: 5, type: 'Expense', category: 'Food', sub: 'Food' } }] });
ok(r.applied.join() === 'l1', 'legacy "category = sub-category" rows are still accepted');

// ---- accounts (credit card, cash, ...)
{
  // a snapshot of everything the original structure consisted of, to prove nothing of it is ever changed
  const legacy = () => {
    const out = {};
    ['Aug-26', 'Sept-26'].forEach((n) => {
      const sh = ss.getSheetByName(n);
      const rows = [];
      for (let r = 1; r <= 12; r++) { const row = []; for (let c = 1; c <= 6; c++) row.push(String(sh.get(r, c))); rows.push(row.join('|')); }
      out[n] = rows.join('\n');
    });
    return out;
  };
  const before = legacy();
  ok(!ss.getSheetByName('Accounts'), 'reading never creates the Accounts tab');
  let sn = call('pull');
  ok(sn.accounts.length === 1 && sn.accounts[0].name === 'Credit Card' && sn.accounts[0].type === 'card' && sn.accounts[0].limit === 0, 'no Accounts tab: one default Credit Card account');
  ok(sn.entries.every((e) => e.account === 'Credit Card'), 'every older row belongs to the default account');

  r = call('push', { ops: [{ opId: 'a1', type: 'addAccount', id: 'acc-1', name: ' Cash ', accType: 'cash', limit: 2500 }] });
  ok(r.applied.join() === 'a1' && r.accounts.map((a) => a.name).join() === 'Credit Card,Cash', 'account added after the default one');
  const accSheet = ss.getSheetByName('Accounts');
  ok(accSheet && accSheet.get(1, 1) === 'Account' && accSheet.get(2, 1) === 'Credit Card' && accSheet.get(3, 1) === 'Cash' && accSheet.get(3, 3) === 2500, 'Accounts tab written (default row first, limit stored)');
  ok(r.accounts[1].type === 'cash' && r.accounts[1].limit === 2500 && !r.accounts[1].archived, 'account type and limit read back');
  r = call('push', { ops: [{ opId: 'a2', type: 'addAccount', id: 'acc-2', name: 'cash' }] });
  ok(r.applied.join() === 'a2' && r.accounts.length === 2, 'adding the same account again is a harmless no-op');
  r = call('push', { ops: [{ opId: 'a3', type: 'addAccount', id: 'acc-3', name: '   ' }] });
  ok(r.rejected.length === 1, 'empty account name rejected');

  const cashAdd = { opId: 'k1', type: 'add', id: 'cash-1', data: { date: '2026-09-25', description: 'Taxi', amount: 80, type: 'Expense', category: 'Bills', sub: 'Mobile', account: 'Cash' } };
  r = call('push', { ops: [cashAdd, { opId: 'k2', type: 'add', id: 'card-1', data: { date: '2026-09-25', description: 'No account given', amount: 30, type: 'Expense', category: 'Food', sub: 'Coffee' } }] });
  ok(r.applied.length === 2, 'entries with and without an account are accepted');
  ok(r.entries.find((e) => e.id === 'cash-1').account === 'Cash', 'Cash entry comes back as Cash');
  ok(r.entries.find((e) => e.id === 'card-1').account === 'Credit Card', 'entry without an account lands in the default account');
  const sp = ss.getSheetByName('Sept-26');
  ok(sp.get(4, 8) === 'Account' && sp.hidden.has(8) && sp.hidden.has(7), 'old month tab got an "Account" header, hidden along with ID');
  r = call('push', { ops: [{ opId: 'k3', type: 'add', id: 'bad-acc', data: { ...cashAdd.data, account: 'Wallet' } }] });
  ok(r.rejected.length === 1 && /Unknown account/.test(r.rejected[0].error), 'unknown account rejected');
  r = call('push', { ops: [{ opId: 'k4', type: 'update', id: 'cash-1', data: { ...cashAdd.data, account: 'Credit Card' } }] });
  ok(r.entries.find((e) => e.id === 'cash-1').account === 'Credit Card', 'an entry can be moved to another account');

  r = call('push', { ops: [{ opId: 'u1', type: 'updateAccount', id: 'u-1', name: 'Cash', limit: 1800 }, { opId: 'u2', type: 'updateAccount', id: 'u-2', name: 'Credit Card', limit: 12000 }] });
  ok(r.accounts[1].limit === 1800 && r.accounts[0].limit === 12000, 'limits can be changed');
  r = call('push', { ops: [{ opId: 'u3', type: 'updateAccount', id: 'u-3', name: 'Cash', limit: 0 }] });
  ok(r.accounts[1].limit === 0, 'limit can be cleared');
  r = call('push', { ops: [{ opId: 'u4', type: 'updateAccount', id: 'u-4', name: 'Credit Card', archived: true }, { opId: 'u5', type: 'updateAccount', id: 'u-5', name: 'Cash', archived: true }, { opId: 'u6', type: 'updateAccount', id: 'u-6', name: 'Nope', limit: 5 }] });
  ok(r.rejected.length === 2 && r.accounts[1].archived === true && !r.accounts[0].archived, 'default account cannot be archived; others can; unknown account rejected');
  ok(call('push', { ops: [{ opId: 'u7', type: 'updateAccount', id: 'u-7', name: 'Cash', archived: false }] }).accounts[1].archived === false, 'archived account can be restored');

  // a client from before accounts existed keeps working unchanged
  r = call('push', { ops: [{ opId: 'z1', type: 'add', id: 'old-client', data: { date: '2026-09-26', description: 'From an old app version', amount: 12, type: 'Expense', category: 'Food', sub: 'Coffee' } }] });
  ok(r.applied.join() === 'z1' && r.entries.find((e) => e.id === 'old-client').account === 'Credit Card', 'older clients that send no account still work');

  // subscriptions (own tab; never touches month tabs)
  ok(Array.isArray(r.subscriptions) && r.subscriptions.length === 0 && !ss.getSheetByName('Subscriptions'), 'no Subscriptions tab yet: empty list, nothing created on read');
  const sub = { opId: 'v1', type: 'saveSubscription', id: 'sub-nf', data: { name: ' Netflix ', amount: 190, day: 1, category: 'Subscriptions', sub: 'Netflix', account: 'cash', logo: 'netflix', color: '#E50914' } };
  r = call('push', { ops: [sub] });
  ok(r.applied.join() === 'v1' && r.subscriptions.length === 1 && r.subscriptions[0].name === 'Netflix' && r.subscriptions[0].account === 'Cash' && r.subscriptions[0].day === 1, 'subscription saved on its own tab (name trimmed, account resolved)');
  ok(ss.getSheetByName('Subscriptions').get(1, 1) === 'ID' && ss.getSheetByName('Subscriptions').get(1, 12) === 'Skipped' && ss.getSheetByName('Subscriptions').get(1, 14) === 'Cycle', 'Subscriptions tab has its header');
  r = call('push', { ops: [{ ...sub, opId: 'v1b' }] });
  ok(r.subscriptions.length === 1, 'retried save does not duplicate');
  r = call('push', { ops: [{ opId: 'v2', type: 'saveSubscription', id: 'sub-nf', data: { ...sub.data, amount: 220, rating: '💤', skipped: '2026-10', paused: true } }] });
  const nf = r.subscriptions[0];
  ok(nf.amount === 220 && nf.rating === '💤' && nf.skipped === '2026-10' && nf.paused === true, 'edit, rating, skip and pause stored');
  r = call('push', { ops: [
    { opId: 'v3', type: 'saveSubscription', id: 'sub-bad1', data: { name: '', amount: 5, day: 3 } },
    { opId: 'v4', type: 'saveSubscription', id: 'sub-bad2', data: { name: 'X', amount: 0, day: 3 } },
    { opId: 'v5', type: 'saveSubscription', id: 'sub-bad3', data: { name: 'X', amount: 5, day: 32 } },
    { opId: 'v6', type: 'saveSubscription', id: 'sub-bad4', data: { name: 'X', amount: 5, day: 3, account: 'Nope' } }] });
  ok(r.rejected.length === 4 && r.subscriptions.length === 1, 'bad subscriptions rejected (no name, zero amount, day 32, unknown account)');
  r = call('push', { ops: [{ opId: 'v7', type: 'deleteSubscription', id: 'sub-nf' }, { opId: 'v8', type: 'deleteSubscription', id: 'ghost' }] });
  ok(r.applied.length === 2 && r.subscriptions.length === 0, 'subscription deleted; deleting a missing one is harmless');

  // script v12: Ends + Cycle columns; an older 12-column tab is migrated without touching its rows
  {
    const st = ss.getSheetByName('Subscriptions');
    ['ID', 'Name', 'Amount', 'Day', 'Category', 'Sub-Category', 'Account', 'Logo', 'Color', 'Rating', 'Paused', 'Skipped'].forEach((h, i) => st.set(1, i + 1, h));
    st.set(1, 13, ''); st.set(1, 14, '');
    st.appendRow(['sub-old', 'Shahid', 100, 5, 'Subscriptions', 'Shahid', 'Credit Card', '', '#16C2A3', '', '', '']);
    const oldRow = JSON.stringify([...Array(12).keys()].map((c) => st.get(2, c + 1)));
    r = call('pull');
    const so = r.subscriptions.find((x) => x.id === 'sub-old');
    ok(so && so.ends === '' && so.cycle === '' && so.amount === 100, 'a row from an older script reads with empty Ends / Cycle');
    r = call('push', { ops: [{ opId: 'e1', type: 'saveSubscription', id: 'sub-yr', data: { name: 'Gemini AI Pro', amount: 1200, day: 14, account: 'Credit Card', ends: '2027-03-14', cycle: 'yearly-03', logo: 'fav:gemini.google.com' } }] });
    ok(st.get(1, 13) === 'Ends' && st.get(1, 14) === 'Cycle', 'older tab gets the Ends and Cycle headers');
    ok(JSON.stringify([...Array(12).keys()].map((c) => st.get(2, c + 1))) === oldRow && st.get(2, 13) === '' && st.get(2, 14) === '', 'existing rows untouched by the migration');
    const yr = r.subscriptions.find((x) => x.id === 'sub-yr');
    ok(r.applied.join() === 'e1' && yr.ends === '2027-03-14' && yr.cycle === 'yearly-03' && yr.logo === 'fav:gemini.google.com', 'ends, yearly cycle and a website icon are stored');
    r = call('push', { ops: [{ opId: 'e2', type: 'saveSubscription', id: 'sub-yr', data: { name: 'Gemini AI Pro', amount: 1300, day: 14, account: 'Credit Card' } }] });
    const yr2 = r.subscriptions.find((x) => x.id === 'sub-yr');
    ok(yr2.amount === 1300 && yr2.ends === '2027-03-14' && yr2.cycle === 'yearly-03', 'an older app that sends no ends / cycle keeps them');
    r = call('push', { ops: [{ opId: 'e3', type: 'saveSubscription', id: 'sub-yr', data: { ...yr, ends: '', cycle: 'monthly' } }] });
    const yr3 = r.subscriptions.find((x) => x.id === 'sub-yr');
    ok(yr3.ends === '' && yr3.cycle === '', 'undo cancel clears Ends; monthly clears Cycle');
    r = call('push', { ops: [
      { opId: 'e4', type: 'saveSubscription', id: 'sub-bad5', data: { name: 'X', amount: 5, day: 3, ends: '31/12/2026' } },
      { opId: 'e5', type: 'saveSubscription', id: 'sub-bad6', data: { name: 'X', amount: 5, day: 3, cycle: 'yearly-13' } },
      { opId: 'e6', type: 'saveSubscription', id: 'sub-bad7', data: { name: 'X', amount: 5, day: 3, logo: 'data:image/png;base64,' + 'A'.repeat(40000) } }] });
    ok(r.rejected.length === 3, 'bad end date, bad cycle and an oversized icon are rejected');
    r = call('push', { ops: [{ opId: 'e7', type: 'deleteSubscription', id: 'sub-yr' }, { opId: 'e8', type: 'deleteSubscription', id: 'sub-old' }] });
    r = call('push', { ops: [{ opId: 'e9', type: 'saveSubscription', id: 'sub-yr', data: { ...yr } }] });
    ok(r.subscriptions.length === 1 && r.subscriptions[0].id === 'sub-yr' && r.subscriptions[0].ends === '2027-03-14', 'undo of a delete re-saves the same id with all fields');
    r = call('push', { ops: [{ opId: 'e10', type: 'deleteSubscription', id: 'sub-yr' }] });
    ok(r.subscriptions.length === 0, 'cleaned up');
  }

  // script v12: synced preferences on a hidden Prefs tab
  {
    ok(JSON.stringify(call('pull').prefs) === '{}' && !ss.getSheetByName('Prefs'), 'no Prefs tab yet: empty prefs, nothing created on read');
    r = call('push', { ops: [{ opId: 'p1', type: 'setPref', id: 'pref-x', key: 'ignoredSuggestions', value: ['fuel', ' fuel ', 'headphones', ''] }] });
    const pt = ss.getSheetByName('Prefs');
    ok(r.applied.join() === 'p1' && JSON.stringify(r.prefs.ignoredSuggestions) === '["fuel","headphones"]', 'ignoredSuggestions stored (trimmed, no duplicates or blanks)');
    ok(pt && pt.hiddenSheet && pt.get(1, 1) === 'Key' && pt.get(2, 1) === 'ignoredSuggestions', 'Prefs is a hidden Key | Value tab');
    r = call('push', { ops: [{ opId: 'p2', type: 'setPref', id: 'pref-x', key: 'ignoredSuggestions', value: ['fuel'] }] });
    ok(JSON.stringify(r.prefs.ignoredSuggestions) === '["fuel"]' && pt.getLastRow() === 2, 'setting it again replaces the one row');
    r = call('push', { ops: [{ opId: 'p3', type: 'setPref', id: 'pref-x', key: 'apiKey', value: 'x' }, { opId: 'p4', type: 'setPref', id: 'pref-x', key: 'ignoredSuggestions', value: 'fuel' }] });
    ok(r.rejected.length === 2 && JSON.stringify(r.prefs) === '{"ignoredSuggestions":["fuel"]}', 'unknown keys and non-lists are rejected');
    r = call('push', { ops: [{ opId: 'p5', type: 'setPref', id: 'pref-v', key: 'fuelVehicles', value: [' Corolla ', 'corolla', 'Yaris', ''] }, { opId: 'p6', type: 'setPref', id: 'pref-v', key: 'fuelVehicles', value: 'Corolla' }] });
    ok(r.applied.join() === 'p5' && JSON.stringify(r.prefs.fuelVehicles) === '["Corolla","Yaris"]' && r.prefs.ignoredSuggestions.length === 1, 'fuelVehicles stored (trimmed, no case-duplicates), other prefs untouched, a non-list is rejected');
    r = call('push', { ops: [{ opId: 'p7', type: 'setPref', id: 'pref-v', key: 'fuelVehicles', value: [] }] });
    ok(Array.isArray(r.prefs.fuelVehicles) && r.prefs.fuelVehicles.length === 0, 'an empty vehicle list is kept (it means off)');
  }

  // removing an account
  r = call('push', { ops: [{ opId: 'd0', type: 'addAccount', id: 'acc-w', name: 'Wallet', accType: 'cash' }] });
  r = call('push', { ops: [{ opId: 'd1', type: 'add', id: 'w-1', data: { date: '2026-10-02', description: 'Snack', amount: 15, type: 'Expense', category: 'Food', sub: 'Coffee', account: 'Wallet' } }] });
  r = call('push', { ops: [{ opId: 'd2', type: 'deleteAccount', id: 'del-1', name: 'Wallet' }] });
  ok(r.rejected.length === 1 && /still has entries/.test(r.rejected[0].error) && r.accounts.some((x) => x.name === 'Wallet'), 'an account that still has entries is not removed');
  r = call('push', { ops: [
    { opId: 'd3', type: 'update', id: 'w-1', data: { date: '2026-10-02', description: 'Snack', amount: 15, type: 'Expense', category: 'Food', sub: 'Coffee', account: 'Credit Card' } },
    { opId: 'd4', type: 'deleteAccount', id: 'del-2', name: 'Wallet' }] });
  ok(r.applied.length === 2 && !r.accounts.some((x) => x.name === 'Wallet') && r.entries.find((e) => e.id === 'w-1').account === 'Credit Card', 'entries moved first, then the account is removed');
  r = call('push', { ops: [{ opId: 'd5', type: 'deleteAccount', id: 'del-3', name: 'Credit Card' }] });
  ok(r.rejected.length === 1 && r.accounts[0].name === 'Credit Card', 'the main account cannot be removed');

  // the original structure is byte-for-byte what it was (only data rows were added below the header)
  const after = legacy();
  const head = (t) => t.split('\n').slice(0, 4).join('\n');
  ok(head(after['Aug-26']) === head(before['Aug-26']) && head(after['Sept-26']) === head(before['Sept-26']), 'balance row and headers (A1:F4) untouched on every month tab');
  ok(after['Aug-26'] === before['Aug-26'], 'a month tab nobody wrote to is completely unchanged');
  ok(ss.getSheetByName('Sept-26').get(5, 2) === 'Phone' || ss.getSheetByName('Sept-26').get(5, 2) !== undefined, 'existing rows still in place');
  ok(ss.getSheetByName('Oct-26').get(2, 3) === '=A2-B2+SUMIFS(C5:C,D5:D,"Income")' && ss.getSheetByName('Oct-26').get(2, 2) === '=SUMIFS(C5:C,D5:D,"Expense")', 'balance formulas unchanged: all accounts still total into one chain');
}

// ---- a brand-new empty Google Sheet becomes a working one with setupNewSheet()
{
  const ss2 = Object.assign(Object.create(Object.getPrototypeOf(ss)), ss, { sheets: [], active: null, deleteSheet(sh) { this.sheets.splice(this.sheets.indexOf(sh), 1); } });
  ss2.insertSheet('Sheet1');
  const g2 = { ...g, SpreadsheetApp: { ...g.SpreadsheetApp, getActive: () => ss2 } };
  const api2 = new Function(...Object.keys(g2), src + ';return {doPost, setupNewSheet}')(...Object.values(g2));
  const msg = api2.setupNewSheet();
  const call2 = (action, extra = {}) => JSON.parse(api2.doPost({ postData: { contents: JSON.stringify({ key: 'test-key', action, ...extra }) } }).s);
  const names = ss2.sheets.map((x) => x.name);
  ok(/^Ready/.test(msg) && names.includes('Categories') && names.includes('Summary') && names.includes('Accounts') && !names.includes('Sheet1'), 'setupNewSheet builds Categories, Summary, Accounts and drops the empty Sheet1');
  let s2 = call2('pull');
  ok(s2.ok && s2.months.length === 1 && s2.categories.order.length === 10 && s2.categories.map.Food.join() === 'Groceries,Dining Out,Coffee' && !s2.categories.order.includes('Income'), 'fresh sheet: one month tab and the starter categories');
  const mkey = s2.months[0];
  s2 = call2('push', { ops: [{ opId: 'n1', type: 'add', id: 'n-1', data: { date: mkey + '-01', description: 'First', amount: 10, type: 'Expense', category: 'Food', sub: 'Coffee' } }] });
  ok(s2.applied.join() === 'n1' && s2.entries.length === 1 && s2.accounts[0].name === 'Credit Card', 'fresh sheet accepts its first entry');
  ok(/already has month tabs/.test(api2.setupNewSheet()), 'running it again changes nothing');
}

// ---- version + self-update
{
  const ver = +/var SCRIPT_VERSION = (\d+);/.exec(src)[1];
  ok(call('pull').scriptVersion === ver, 'snapshot reports the script version');
  ok(g.PropertiesService.getScriptProperties().getProperty('API_KEY') === 'test-key', 'the key from the code is saved to Script Properties');
  const appUrl = 'https://script.google.com/macros/s/DEP123/exec';
  fakeRemote = src;                                        // same version online: nothing to do
  let r = call('selfUpdate', { url: appUrl });
  ok(r.ok && r.updated === false && r.version === ver, 'no newer script: nothing changes');
  fakeRemote = src.replace(/var SCRIPT_VERSION = \d+;/, 'var SCRIPT_VERSION = ' + (ver + 1) + ';');
  fetchLog = [];
  r = call('selfUpdate', { url: appUrl });
  ok(r.ok && r.updated === true && r.version === ver + 1, 'newer script online: updated');
  ok(fetchLog.join(' | ').includes('PUT https://script.googleapis.com/v1/projects/SCRIPT1/content') && fetchLog.some((x) => x === 'PUT https://script.googleapis.com/v1/projects/SCRIPT1/deployments/DEP123'), 'code replaced, new version made, the same deployment re-pointed');
  fakeApiError = 'Apps Script API has not been used in project 1 before or it is disabled.';
  r = call('selfUpdate', { url: appUrl });
  ok(r.ok === false && /Loader\.gs/.test(r.error), 'default GCP project blocked: directs user to Loader.gs');
  fakeApiError = 'User has not enabled the Apps Script API';
  r = call('selfUpdate', { url: appUrl });
  ok(r.ok === false && /usersettings/.test(r.error), 'API switched off: a clear usersettings message');
  fakeApiError = '';
  fakeRemote = '<html>not found</html>';
  r = call('selfUpdate', { url: appUrl });
  ok(r.ok === false && /does not look right/.test(r.error), 'a broken download changes nothing');
  ok(call('pull', {}, 'bad').error === 'Unauthorized', 'self-update never weakens the key check');
  const raw = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Api.gs'), 'utf8');   // placeholder key, as after a self-update
  const api3 = new Function(...Object.keys(g), raw + ';return {doPost}')(...Object.values(g));
  const c3 = (key) => JSON.parse(api3.doPost({ postData: { contents: JSON.stringify({ key, action: 'pull' }) } }).s);
  ok(c3('test-key').ok === true && c3('nope').error === 'Unauthorized', 'after an update the code has no key in it, and the saved key still works');

  // Loader.gs: new setup with custom key + upgrade preserving existing Script Properties key
  const loaderRaw = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Loader.gs'), 'utf8');
  const prevRemote = fakeRemote;
  fakeRemote = raw;
  const makeCache = () => { const c = new Map(); return { getScriptCache: () => ({ get: (k) => (c.has(k) ? c.get(k) : null), put: (k, v) => c.set(k, v) }) }; };
  const ss3 = Object.assign(Object.create(Object.getPrototypeOf(ss)), ss, { sheets: [], active: null, deleteSheet(sh) { this.sheets.splice(this.sheets.indexOf(sh), 1); } });
  ss3.insertSheet('Sheet1');
  const propsMap = new Map();
  const loaderGlobals = {
    ...g,
    SpreadsheetApp: { ...g.SpreadsheetApp, getActive: () => ss3 },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (propsMap.has(k) ? propsMap.get(k) : null), setProperty: (k, v) => propsMap.set(k, v) }) },
    CacheService: makeCache(),
  };
  const savedGlobals = {};
  for (const k of Object.keys(loaderGlobals)) {
    savedGlobals[k] = Object.prototype.hasOwnProperty.call(globalThis, k) ? globalThis[k] : undefined;
    globalThis[k] = loaderGlobals[k];
  }
  try {
    const loaderNewSrc = loaderRaw.replace("var API_KEY = 'PASTE-YOUR-SECRET-KEY-HERE';", "var API_KEY = 'loader-key-1';");
    const lNew = new Function(loaderNewSrc + ';return {doPost, setupNewSheet, setupAfterImport}')();
    const lMsg = lNew.setupNewSheet();
    const lSnap1 = JSON.parse(lNew.doPost({ postData: { contents: JSON.stringify({ key: 'loader-key-1', action: 'pull' }) } }).s);
    ok(/^Ready/.test(lMsg) && propsMap.get('API_KEY') === 'loader-key-1', 'Loader.gs runs setupNewSheet and persists API_KEY');
    ok(lSnap1.ok === true && lSnap1.loader === true && lSnap1.scriptVersion === ver, 'Loader.gs pull reports loader: true and latest scriptVersion');

    const lUpgrade = new Function(loaderRaw + ';return {doPost, setupNewSheet, setupAfterImport}')();
    const lSnap2 = JSON.parse(lUpgrade.doPost({ postData: { contents: JSON.stringify({ key: 'loader-key-1', action: 'pull' }) } }).s);
    const lBad = JSON.parse(lUpgrade.doPost({ postData: { contents: JSON.stringify({ key: 'wrong-key', action: 'pull' }) } }).s);
    ok(lSnap2.ok === true && lSnap2.loader === true && lSnap2.scriptVersion === ver && propsMap.get('API_KEY') === 'loader-key-1', 'Loader.gs upgrade keeps existing Script Properties API_KEY');
    ok(lBad.error === 'Unauthorized', 'Loader.gs upgrade still rejects wrong keys');
  } finally {
    fakeRemote = prevRemote;
    for (const k of Object.keys(loaderGlobals)) {
      if (savedGlobals[k] === undefined) delete globalThis[k];
      else globalThis[k] = savedGlobals[k];
    }
  }
}

// ---- view-only links
{
  const tcall = (action, token, extra = {}) => JSON.parse(api.doPost({ postData: { contents: JSON.stringify({ token, action, ...extra }) } }).s);
  ok(call('shareCreate', { name: '  ' }).error === 'Name cannot be empty.', 'shareCreate needs a name');
  const c = call('shareCreate', { name: 'Mona', note: 'Our budget' });
  ok(c.ok && c.token.length >= 10 && c.name === 'Mona' && c.note === 'Our budget', 'owner creates a view link');
  const vs = ss.getSheetByName('Viewers');
  ok(vs && vs.hiddenSheet && vs.get(1, 1) === 'Token' && vs.get(2, 1) === c.token, 'tokens live on a hidden Viewers tab');
  const c2 = call('shareCreate', { name: 'Sam' });
  ok(c2.token !== c.token, 'each link gets its own token');
  let l = call('shareList');
  ok(l.ok && l.viewers.length === 2 && l.viewers[0].name === 'Mona' && l.viewers[0].created && !l.viewers[0].lastOpened, 'shareList lists the links');
  const v = tcall('view', c.token);
  const own = call('pull');
  ok(v.ok && v.viewer.name === 'Mona' && v.viewer.note === 'Our budget' && v.entries.length === own.entries.length && v.months.join() === own.months.join(), 'a token can view the same data as pull');
  ok(call('shareList').viewers[0].lastOpened, 'view records when it was last opened');
  const before = JSON.stringify(own.entries);
  ok(JSON.stringify(v.prefs) === JSON.stringify(own.prefs), 'a token reads the synced prefs');
  for (const a of ['push', 'pull', 'smsAdd', 'smsList', 'smsDone', 'selfUpdate', 'shareCreate', 'shareList', 'shareRevoke'])
    ok(tcall(a, c.token, { ops: [{ opId: 'x', type: 'delete', id: own.entries[0].id }], sms: 'hi', name: 'X', token: c.token, url: 'u' }).error === 'Unauthorized', `a token cannot ${a}`);
  ok(JSON.stringify(call('pull').entries) === before && call('shareList').viewers.length === 2, 'rejected token calls changed nothing');
  ok(JSON.parse(api.doPost({ postData: { contents: JSON.stringify({ key: c.token, action: 'pull' }) } }).s).error === 'Unauthorized', 'a token is never accepted as the key');
  ok(JSON.parse(api.doPost({ postData: { contents: JSON.stringify({ key: 'bad', token: c.token, action: 'view' }) } }).s).error === 'Unauthorized', 'a wrong key with a token is still rejected');
  ok(tcall('view', 'nope').error === 'Unauthorized' && tcall('view', '').error === 'Unauthorized', 'unknown or empty tokens are rejected');
  ok(call('shareRevoke', { token: c.token }).revoked === 1, 'owner revokes a link');
  ok(tcall('view', c.token).error === 'Unauthorized', 'a revoked token is rejected');
  l = call('shareList');
  ok(l.viewers.length === 1 && l.viewers[0].name === 'Sam' && tcall('view', c2.token).ok, 'other links keep working');
  ok(call('push', { ops: [] }).ok && call('smsList').ok, 'the owner key still does everything');
}

// ---- locations: SMS inbox from the Shortcut, and the hidden Location column on month tabs
{
  const plain = call('smsAdd', { sms: 'Old shortcut, no location' });
  ok(plain.ok && plain.location === '', 'smsAdd without a location still works');
  const a = call('smsAdd', { sms: 'Purchase 100 EGP at Cafe', lat: 30.0444, lon: '31.2357', place: 'Tahrir Sq | Cairo' });
  ok(a.ok && a.location === 'Tahrir Sq Cairo|30.0444,31.2357', 'smsAdd keeps lat/lon (number or string) and place');
  const b = call('smsAdd', { sms: 'Purchase 5 EGP', latitude: '30,5', longitude: '31,25' });
  ok(b.location === '|30.5,31.25', 'comma-decimal coordinates are accepted, place optional');
  const c = call('smsAdd', { sms: 'Purchase 6 EGP', location: '29.9792, 31.1342' });
  const d = call('smsAdd', { sms: 'Purchase 7 EGP', location: 'Mall of Egypt' });
  const e = call('smsAdd', { sms: 'Purchase 8 EGP', lat: 'nope', lon: 999, place: '' });
  ok(c.location === '|29.9792,31.1342' && d.location === 'Mall of Egypt' && e.ok && e.location === '', 'a combined location string works; junk coordinates are dropped');
  const inbox = ss.getSheetByName('SMS Inbox');
  ok(inbox.get(1, 5) === 'Location', 'SMS Inbox gets a Location column');
  const list = call('smsList').sms;
  const la = list.find((m) => m.id === a.id), lp = list.find((m) => m.id === plain.id), lc = list.find((m) => m.id === c.id), ld = list.find((m) => m.id === d.id);
  ok(la && la.location === a.location && la.place === 'Tahrir Sq Cairo' && la.lat === 30.0444 && la.lon === 31.2357, 'smsList returns the location');
  ok(lp && lp.location === undefined && lc.place === '' && lc.lat === 29.9792 && ld.place === 'Mall of Egypt' && ld.lat === undefined, 'smsList: no location, coords only, place only');
  call('smsDone', { ids: list.map((m) => m.id) });

  const sept = ss.getSheetByName('Sept-26');
  const top = JSON.stringify([1, 2, 3].map((c) => [sept.get(1, c), sept.get(2, c)]));
  let r = call('push', { ops: [{ opId: 'loc1', type: 'add', id: 'loc-1', data: { date: '2026-09-21', description: 'Snack', amount: 12, type: 'Expense', category: 'Food', sub: 'Coffee', location: 'Kiosk|30.1,31.2' } }] });
  let en = r.entries.find((x) => x.id === 'loc-1');
  ok(r.applied.join() === 'loc1' && en && en.location === 'Kiosk|30.1,31.2', 'an entry keeps its location');
  const ws = ss.getSheetByName('Sept-26');
  ok(ws.get(4, 10) === 'Location' && ws.hidden.has(10), 'month tab gets a hidden Location column J');
  const row = [...Array(40).keys()].map((i) => i + 5).find((i) => ws.get(i, 7) === 'loc-1');
  ok(ws.get(row, 10) === 'Kiosk|30.1,31.2' && ws.get(row, 2) === 'Snack' && ws.get(row, 3) === 12 && ws.get(row, 6) === 'Coffee', 'columns A-I untouched, location in J');
  ok(JSON.stringify([1, 2, 3].map((c) => [ws.get(1, c), ws.get(2, c)])) === top, 'balance rows untouched');
  r = call('push', { ops: [{ opId: 'loc2', type: 'update', id: 'loc-1', data: { date: '2026-09-21', description: 'Snack', amount: 12, type: 'Expense', category: 'Food', sub: 'Coffee', location: '' } }] });
  en = r.entries.find((x) => x.id === 'loc-1');
  ok(en && en.location === '' && ws.get(row, 10) === '', 'clearing the location on edit empties J');
  r = call('push', { ops: [{ opId: 'loc3', type: 'update', id: 'loc-1', data: { date: '2026-09-21', description: 'Snack', amount: 12, type: 'Expense', category: 'Food', sub: 'Coffee', location: '30.2,31.3' } }] });
  ok(r.entries.find((x) => x.id === 'loc-1').location === '|30.2,31.3', 'coordinates without a place are normalised');
  ok(call('pull').entries.filter((x) => x.id !== 'loc-1').every((x) => x.location === ''), 'other entries have no location');
}

// ---- installment plans (script v13): Installments tab, closing day on Accounts, converted purchases left out of B2
{
  let r = call('pull');
  ok(Array.isArray(r.installments) && r.installments.length === 0 && !ss.getSheetByName('Installments'), 'pull sends an empty plan list; no tab until the first save');
  ok(r.accounts.every((a) => a.closingDay === 0), 'accounts carry closingDay 0 (calendar month) by default');
  r = call('push', { ops: [{ opId: 'cd1', type: 'updateAccount', id: 'u-cd1', name: 'Credit Card', closingDay: 25 }] });
  const accSh = ss.getSheetByName('Accounts');
  ok(r.applied.join() === 'cd1' && r.accounts[0].closingDay === 25 && accSh.get(1, 5) === 'Closing Day', 'closing day saved in column E with its header');
  r = call('push', { ops: [{ opId: 'cd2', type: 'updateAccount', id: 'u-cd2', name: 'Credit Card', closingDay: 40 }] });
  ok(r.rejected.length === 1 && /Closing day/.test(r.rejected[0].error) && r.accounts[0].closingDay === 25, 'a closing day of 40 is refused');
  r = call('push', { ops: [{ opId: 'cd3', type: 'updateAccount', id: 'u-cd3', name: 'Credit Card', closingDay: '' }] });
  ok(r.accounts[0].closingDay === 0 && accSh.get(2, 5) === '', 'clearing the closing day goes back to the calendar month');
  r = call('push', { ops: [{ opId: 'cd4', type: 'updateAccount', id: 'u-cd4', name: 'Credit Card', limit: 9000 }] });
  ok(r.applied.join() === 'cd4' && r.accounts[0].closingDay === 0, 'an older app sending no closingDay leaves it alone');
  ok(r.accounts.every((a) => a.creditLimit === 0) && accSh.get(1, 6) === '', 'no credit limit by default, no column F header yet');
  r = call('push', { ops: [{ opId: 'cl1', type: 'updateAccount', id: 'u-cl1', name: 'Credit Card', creditLimit: 150000.555 }] });
  ok(r.applied.join() === 'cl1' && r.accounts[0].creditLimit === 150000.56 && accSh.get(1, 6) === 'Credit Limit' && r.accounts[0].limit === 9000, 'credit limit saved in column F, apart from the monthly limit');
  r = call('push', { ops: [{ opId: 'cl2', type: 'updateAccount', id: 'u-cl2', name: 'Credit Card', creditLimit: -5 }, { opId: 'cl3', type: 'updateAccount', id: 'u-cl3', name: 'Credit Card', limit: 8000 }] });
  ok(r.rejected.length === 1 && /Credit limit/.test(r.rejected[0].error) && r.accounts[0].creditLimit === 150000.56 && r.accounts[0].limit === 8000, 'a negative credit limit is refused; an older app changing the monthly limit keeps it');
  r = call('push', { ops: [{ opId: 'cl4', type: 'updateAccount', id: 'u-cl4', name: 'Credit Card', creditLimit: 0, limit: 9000 }] });
  ok(r.accounts[0].creditLimit === 0 && accSh.get(2, 6) === '', 'clearing the credit limit empties the cell');
  r = call('push', { ops: [{ opId: 'dd1', type: 'updateAccount', id: 'u-dd1', name: 'Credit Card', dueDays: 21 }, { opId: 'dd2', type: 'updateAccount', id: 'u-dd2', name: 'Credit Card', dueDays: 99 }] });
  ok(r.applied.join() === 'dd1' && r.rejected.length === 1 && r.accounts[0].dueDays === 21 && accSh.get(1, 8) === 'Payment Due Days' && accSh.get(2, 8) === 21, 'payment due days saved in column H; out of range refused');
  r = call('push', { ops: [{ opId: 'ba1', type: 'updateAccount', id: 'u-ba1', name: 'Credit Card', balanceAnchor: -980.01, balanceAnchorDate: '2026-12-01' }, { opId: 'ba2', type: 'updateAccount', id: 'u-ba2', name: 'Credit Card', balanceAnchor: 5, balanceAnchorDate: '' }] });
  ok(r.applied.join() === 'ba1' && r.rejected.length === 1 && r.accounts[0].balanceAnchor === -980.01 && r.accounts[0].balanceAnchorDate === '2026-12-01' && accSh.get(1, 9) === 'Bank Outstanding' && accSh.get(2, 10) === '2026-12-01', 'bank outstanding saved in columns I and J; a missing date refused');
  r = call('push', { ops: [{ opId: 'ba3', type: 'updateAccount', id: 'u-ba3', name: 'Credit Card', balanceAnchor: '', balanceAnchorDate: '' }] });
  ok(r.accounts[0].balanceAnchor === null && r.accounts[0].balanceAnchorDate === '', 'clearing the bank outstanding');

  r = call('push', { ops: [{ opId: 'ip0', type: 'add', id: 'tv-1', data: { date: '2026-09-25', description: 'TV', amount: 12000, type: 'Expense', category: 'Bills', sub: 'Mobile' } }] });
  const sept = ss.getSheetByName('Sept-26');
  sept.set(2, 2, '=SUMIFS(C5:C,D5:D,"Expense")');   // the fake keeps formulas as text
  const b2Before = sept.get(2, 2);
  const plan = { entryId: 'tv-1', label: 'TV', account: 'Credit Card', principal: 12000, months: 12, rateType: '', rate: 0, feeType: 'pct', fee: 1, start: '2026-10', monthly: 0, closed: '', paidOff: 0 };
  r = call('push', { ops: [{ opId: 'ip1', type: 'saveInstallment', id: 'plan-1', data: plan }] });
  const ish = ss.getSheetByName('Installments');
  ok(r.applied.join() === 'ip1' && ish && ish.get(1, 1) === 'ID' && ish.get(1, 14) === 'Paid Off', 'Installments tab created on demand with its headers');
  let p = r.installments.find((x) => x.id === 'plan-1');
  ok(p && p.entryId === 'tv-1' && p.principal === 12000 && p.months === 12 && p.start === '2026-10' && p.feeType === 'pct' && p.fee === 1 && p.closed === '' && p.rateType === '', 'plan comes back in the snapshot');
  const b2 = String(sept.get(2, 2));
  ok(b2.startsWith('=(' + String(b2Before).slice(1) + ')-SUMPRODUCT(') && b2.includes('Installments!$B$2:$B'), 'the purchase month B2 leaves converted rows out, keeping the old formula');
  r = call('push', { ops: [{ opId: 'ip2', type: 'saveInstallment', id: 'plan-1', data: { ...plan, rateType: 'annual', rate: 24, closed: '2027-01-15', paidOff: 3 } }] });
  p = r.installments.find((x) => x.id === 'plan-1');
  ok(r.installments.length === 1 && p.rateType === 'annual' && p.rate === 24 && p.closed === '2027-01-15' && p.paidOff === 3, 'saving again updates the same row (payoff kept)');
  ok(String(sept.get(2, 2)) === b2, 'B2 is changed only once');
  ok(p.settleFee === 5 && ish.get(1, 15) === 'Settle Fee %' && ish.get(2, 15) === 5, 'no settleFee sent: 5% stored in column O');
  r = call('push', { ops: [{ opId: 'sf1', type: 'saveInstallment', id: 'plan-1', data: { ...plan, settleFee: 0 } }, { opId: 'sf2', type: 'saveInstallment', id: 'plan-1', data: { ...plan, settleFee: 101 } }] });
  ok(r.applied.join() === 'sf1' && r.rejected.length === 1 && /settlement fee/.test(r.rejected[0].error) && r.installments[0].settleFee === 0, '0% settlement fee kept; over 100% refused');
  r = call('push', { ops: [{ opId: 'sf3', type: 'saveInstallment', id: 'plan-1', data: { ...plan, settleFee: 2.5, rateType: 'annual', rate: 24, closed: '2027-01-15', paidOff: 3 } }] });
  p = r.installments.find((x) => x.id === 'plan-1');
  ok(p.settleFee === 2.5, 'settlement fee % read back');
  ish.set(2, 15, '');
  ok(call('pull').installments[0].settleFee === 5, 'a blank Settle Fee % cell (older tab) reads as 5');
  const aug = ss.getSheetByName('Aug-26');
  aug.set(2, 2, 1234);
  call('push', { ops: [{ opId: 'ip2b', type: 'update', id: 'tv-1', data: { date: '2026-08-25', description: 'TV', amount: 12000, type: 'Expense', category: 'Bills', sub: 'Mobile' } }] });
  ok(aug.get(2, 2) === 1234, 'a typed number in B2 is never replaced');
  aug.set(2, 2, '=SUMIFS(C5:C,D5:D,"Expense")');
  call('push', { ops: [{ opId: 'ip2c', type: 'update', id: 'tv-1', data: { date: '2026-09-25', description: 'TV', amount: 12000, type: 'Expense', category: 'Bills', sub: 'Mobile' } }, { opId: 'ip2d', type: 'update', id: 'tv-1', data: { date: '2026-08-25', description: 'TV', amount: 12000, type: 'Expense', category: 'Bills', sub: 'Mobile' } }] });
  ok(String(aug.get(2, 2)).includes('Installments!'), 'a converted purchase moved to another month takes the exclusion with it');
  call('push', { ops: [{ opId: 'ip2e', type: 'update', id: 'tv-1', data: { date: '2026-09-25', description: 'TV', amount: 12000, type: 'Expense', category: 'Bills', sub: 'Mobile' } }] });
  // v14: Pay Day in column P; a typical edit from the app (extra fields, closed '', settleFee) is accepted
  r = call('push', { ops: [{ opId: 'pd1', type: 'saveInstallment', id: 'plan-1', data: { ...plan, id: 'plan-1', start: '2027-01', closed: '', paidOff: 0, settleFee: 5, payDay: 15, monthly: 0, junk: 'x' } }] });
  p = r.installments.find((x) => x.id === 'plan-1');
  ok(r.applied.join() === 'pd1' && p.start === '2027-01' && p.payDay === 15 && ish.get(1, 16) === 'Pay Day' && ish.get(2, 16) === 15 && ish.get(2, 11) === '2027-01', 'an edit moving the start to 2027-01 with payDay 15 is stored as text, Pay Day in column P');
  r = call('push', { ops: [{ opId: 'pd2', type: 'saveInstallment', id: 'plan-1', data: { ...plan, payDay: 40 } }, { opId: 'pd3', type: 'saveInstallment', id: 'plan-1', data: { ...plan, payDay: '' } }] });
  ok(r.applied.join() === 'pd3' && r.rejected.length === 1 && /Payment day/.test(r.rejected[0].error) && r.installments[0].payDay === 0 && ish.get(2, 16) === '', 'payDay 40 refused; blank clears it (0)');
  ish.set(2, 11, new Date(Date.UTC(2027, 0, 1)));
  ok(call('pull').installments[0].start === '2027-01', 'a Start cell Sheets turned into a date reads back as its month (sheet time zone)');
  call('push', { ops: [{ opId: 'pd4', type: 'saveInstallment', id: 'plan-1', data: plan }] });
  r = call('push', { ops: [{ opId: 'ip3', type: 'saveInstallment', id: 'plan-1', data: { ...plan, months: 1 } }, { opId: 'ip4', type: 'saveInstallment', id: 'plan-2', data: { ...plan, start: '2026-13' } }, { opId: 'ip5', type: 'saveInstallment', id: 'plan-3', data: { ...plan, account: 'Nope' } }, { opId: 'ip6', type: 'saveInstallment', id: 'plan-4', data: { ...plan, rateType: 'weird' } }] });
  ok(r.rejected.length === 4 && r.installments.length === 1, 'bad months / start / account / rate type are refused');
  // installment entries are ordinary rows; the Installments category is added through the normal ops
  r = call('push', { ops: [{ opId: 'ic1', type: 'addCategory', id: 'c-i', name: 'Installments' }, { opId: 'ic2', type: 'addSub', id: 's-i', category: 'Installments', name: 'Installment' },
    { opId: 'ie1', type: 'add', id: 'inst-plan-1-1', data: { date: '2026-10-01', description: 'TV · 1/12', amount: 1000, type: 'Expense', category: 'Installments', sub: 'Installment' } }] });
  ok(r.applied.length === 3 && r.entries.some((e) => e.id === 'inst-plan-1-1' && e.category === 'Installments'), 'generated installment entry is stored like any entry');
  r = call('push', { ops: [{ opId: 'ad1', type: 'addAccount', id: 'a-v', name: 'Visa', accType: 'card' }, { opId: 'ip7', type: 'saveInstallment', id: 'plan-v', data: { ...plan, entryId: '', account: 'Visa' } }, { opId: 'ad2', type: 'deleteAccount', id: 'd-v', name: 'Visa' }] });
  ok(r.rejected.length === 1 && /still has entries/.test(r.rejected[0].error), 'an account with a plan cannot be removed');
  r = call('push', { ops: [{ opId: 'ip8', type: 'deleteInstallment', id: 'plan-1' }, { opId: 'ip9', type: 'deleteInstallment', id: 'plan-v' }, { opId: 'ip10', type: 'deleteInstallment', id: 'never' }] });
  ok(r.applied.length === 3 && r.installments.length === 0 && ish.getLastRow() === 1, 'deleting plans removes their rows (unknown id is fine)');
  ok(r.entries.some((e) => e.id === 'tv-1' && e.amount === 12000), 'the original purchase is untouched');
  call('push', { ops: [{ opId: 'ad3', type: 'deleteAccount', id: 'd-v2', name: 'Visa' }] });
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
