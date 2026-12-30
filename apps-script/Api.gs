/**
 * Expense Log API (container-bound Apps Script) — JSON over POST, used by the offline-first PWA.
 *
 * Actions:  pull  -> full snapshot
 *           push  -> apply queued ops [{opId, type: add|update|delete, id, data}] idempotently, then snapshot
 *           smsAdd / smsList / smsDone -> bank SMS inbox filled by the iPhone Shortcut ("SMS Inbox" tab)
 *           shareCreate / shareList / shareRevoke -> view-only links (hidden "Viewers" tab)
 *           view  -> snapshot for a viewer token (the only action a token can ever do; tokens are never the key)
 *
 * Sheet layout is unchanged (Summary / Categories / one tab per month). Each month tab gets a hidden
 * column G "ID" so edits, deletes and retried uploads can never duplicate or misplace a row, and a hidden
 * column H "Account" (blank = the default account), and a column I "Seller" (the shop from a bank SMS, kept apart
 * from the note in B), and a hidden column J "Location" (where it was bought: "place|lat,lon"). Spending accounts and their monthly limits live on a
 * separate "Accounts" tab, recurring subscriptions on a "Subscriptions" tab, credit-card installment plans on an
 * "Installments" tab. Nothing that existed before is moved, renamed or removed.
 */

var API_KEY = 'PASTE-YOUR-SECRET-KEY-HERE';   // only needed the first time: it is then kept in Script Properties

// Bumped with every change to this file. The app compares it and asks the script to update itself (selfUpdate_).
var SCRIPT_VERSION = 20;
var UPDATE_URL = 'https://cc-expenses.pages.dev/apps-script/Api.gs';

var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
var HEADERS = ['Date', 'Description', 'Amount', 'Type', 'Category', 'Sub-Category', 'ID', 'Account', 'Seller', 'Location'];
var ACCOUNTS_SHEET = 'Accounts';
var DEFAULT_ACCOUNT = 'Credit Card';
var SUBS_SHEET = 'Subscriptions';
var PREFS_SHEET = 'Prefs';   // hidden, Key | Value (JSON); synced app preferences such as ignoredSuggestions
var PREF_KEYS = { ignoredSuggestions: true, fuelVehicles: true, schemaVersion: true, billingCards: true, recurringFeeTemplates: true };
var BILLING_STMTS_SHEET = 'BillingStatements';
var BILLING_STMTS_HEADERS = ['CardID', 'Key', 'EffectivePayByDate', 'BankTotalDue', 'Locked', 'NeedsReconciliation', 'ReconciledAt', 'Notes'];
var BILLING_META_SHEET = 'BillingLedgerMeta';
var BILLING_META_HEADERS = ['EntryID', 'CardID', 'TxType', 'Status', 'StatementKey', 'TransactionDate', 'PostingDate', 'EffectiveDate', 'FeeType', 'LinkedTxID', 'NeedsReview', 'ManualOverride', 'Notes', 'TemplateID'];
var BILLING_META_BATCH_MAX = 200;
var SUBS_HEADERS = ['ID', 'Name', 'Amount', 'Day', 'Category', 'Sub-Category', 'Account', 'Logo', 'Color', 'Rating', 'Paused', 'Skipped', 'Ends', 'Cycle'];
var INST_SHEET = 'Installments';
var INST_HEADERS = ['ID', 'Entry ID', 'Label', 'Account', 'Principal', 'Months', 'Rate Type', 'Rate', 'Fee Type', 'Fee', 'Start', 'Monthly', 'Closed', 'Paid Off', 'Settle Fee %', 'Pay Day'];
var BALANCE_LABELS = ['Starting Balance', 'Total Spent', 'Available Balance'];
var HEADER_ROW = 4;
var FIRST_ROW = 5;
var NCOLS = 10;         // A:F data + G id + H account + I seller + J location
var ID_COL = 7;
var ACC_COL = 8;
var SELLER_COL = 9;
var LOC_COL = 10;

// ------------------------------------------------------------------ HTTP entry points

function doGet() {
  return json_({ ok: true, service: 'Expense Log API' });
}

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    var key = apiKey_();
    if (!key) throw new Error('API key is not set on the server.');
    if (req.key !== key) {
      // a viewer token: read-only, one action, and never a way round the key
      if (req.key || typeof req.token !== 'string' || !req.token || req.action !== 'view') throw new Error('Unauthorized');
      out = withLock_(function () { return view_(req.token); });
      return json_(out);
    }
    out = withLock_(function () {
      if (req.action === 'push') return push_(req.ops || [], req.clientSchemaVersion);
      if (req.action === 'pull') return snapshot_();
      if (req.action === 'selfUpdate') return selfUpdate_(req.url);
      if (req.action === 'smsAdd') return smsAdd_(req.sms, req);
      if (req.action === 'smsList') return smsList_();
      if (req.action === 'smsDone') return smsDone_(req.ids || []);
      if (req.action === 'shareCreate') return shareCreate_(req.name, req.note);
      if (req.action === 'shareList') return shareList_();
      if (req.action === 'shareRevoke') return shareRevoke_(req.token);
      throw new Error('Unknown action');
    });
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return json_(out);
}

// ------------------------------------------------------------------ view-only links
// Each link carries a random token kept on a hidden "Viewers" tab. A token can only read (view_); the owner revokes it here.
var VIEWERS_SHEET = 'Viewers';
var VIEWERS_HEADERS = ['Token', 'Name', 'Note', 'Created', 'LastOpened', 'Revoked'];

function viewersSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(VIEWERS_SHEET);
  if (!sh) {
    sh = ss.insertSheet(VIEWERS_SHEET);
    sh.getRange(1, 1, 1, VIEWERS_HEADERS.length).setValues([VIEWERS_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.hideSheet();
  }
  return sh;
}

function viewerRows_() {
  var sh = viewersSheet_();
  var n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, VIEWERS_HEADERS.length).getValues() : [];
}

function iso_(v) { return v instanceof Date ? v.toISOString() : String(v || ''); }

function shareCreate_(name, note) {
  name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  note = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!name) throw new Error('Name cannot be empty.');
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  viewersSheet_().appendRow([token, name, note, new Date(), '', '']);
  return { ok: true, token: token, name: name, note: note };
}

function shareList_() {
  var out = [];
  viewerRows_().forEach(function (r) {
    if (r[0] && !r[5]) out.push({ token: String(r[0]), name: String(r[1]), note: String(r[2]), created: iso_(r[3]), lastOpened: iso_(r[4]) });
  });
  return { ok: true, viewers: out };
}

function shareRevoke_(token) {
  token = String(token || '');
  var n = 0;
  if (token) viewerRows_().forEach(function (r, i) {
    if (String(r[0]) === token && !r[5]) { viewersSheet_().getRange(i + 2, 6).setValue(new Date()); n++; }
  });
  return { ok: true, revoked: n };
}

function view_(token) {
  var rows = viewerRows_();
  for (var i = 0; i < rows.length; i++) {
    if (rows[i][0] && String(rows[i][0]) === token && !rows[i][5]) {
      viewersSheet_().getRange(i + 2, 5).setValue(new Date());
      var snap = snapshot_();
      snap.viewer = { name: String(rows[i][1]), note: String(rows[i][2]) };
      return snap;
    }
  }
  throw new Error('Unauthorized');
}

// ------------------------------------------------------------------ bank SMS inbox
// The iPhone Shortcut posts each bank SMS here as it arrives; the app reads the new ones, logs them and marks them done.
var SMS_SHEET = 'SMS Inbox';
var SMS_HEADERS = ['ID', 'Received', 'Text', 'Status', 'Location'];

function smsSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SMS_SHEET);
  if (!sh) {
    sh = ss.insertSheet(SMS_SHEET);
    sh.getRange(1, 1, 1, SMS_HEADERS.length).setValues([SMS_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setColumnWidth(3, 520);
  }
  return sh;
}

function smsAdd_(text, req) {
  text = String(text || '').trim();
  if (!text) throw new Error('No SMS text');
  if (text.length > 2000) text = text.slice(0, 2000);
  var id = Utilities.getUuid();
  var loc = locationFromRequest_(req || {});
  var sh = smsSheet_();
  if (loc && !sh.getRange(1, 5).getValue()) sh.getRange(1, 5).setValue(SMS_HEADERS[4]).setFontWeight('bold');   // inboxes made before locations
  sh.appendRow(loc ? [id, new Date(), text, 'new', loc] : [id, new Date(), text, 'new']);
  return { ok: true, id: id, location: loc };
}

// ------------------------------------------------------------------ locations ("place|lat,lon", either half may be missing)

function locNum_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : NaN;
  var s = String(v === undefined || v === null ? '' : v).trim();
  if (!s) return NaN;
  if (s.indexOf('.') < 0 && (s.match(/,/g) || []).length === 1) s = s.replace(',', '.');   // "30,0444" from a comma-decimal phone
  return /^[-+]?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

function makeLoc_(place, lat, lon) {
  place = String(place === undefined || place === null ? '' : place).replace(/[|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  lat = locNum_(lat); lon = locNum_(lon);
  var coords = isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)
    ? (Math.round(lat * 1e6) / 1e6) + ',' + (Math.round(lon * 1e6) / 1e6) : '';
  if (!place && !coords) return '';
  return coords ? place + '|' + coords : place;
}

/** A stored or sent location string: "place|lat,lon", "lat,lon", "lat lon" or just a place name. */
function cleanLocation_(v) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'object') return locationFromRequest_(v);
  var s = String(v).trim();
  if (!s) return '';
  var bar = s.lastIndexOf('|');
  if (bar >= 0) {
    var c = s.slice(bar + 1).split(',');
    return makeLoc_(s.slice(0, bar), c[0], c[1]);
  }
  var m = /^\s*([-+]?\d+(?:\.\d+)?)\s*[,; ]\s*([-+]?\d+(?:\.\d+)?)\s*$/.exec(s);
  if (m) return makeLoc_('', m[1], m[2]);
  return makeLoc_(s, '', '');
}

/** Location fields from the iPhone Shortcut: lat/lon (or latitude/longitude/lng), place (or address/name/street), or one "location". */
function locationFromRequest_(req) {
  var pick = function (keys) {
    for (var i = 0; i < keys.length; i++) { var v = req[keys[i]]; if (v !== undefined && v !== null && String(v).trim() !== '') return v; }
    return '';
  };
  var lat = pick(['lat', 'latitude']), lon = pick(['lon', 'lng', 'long', 'longitude']);
  var place = pick(['place', 'address', 'name', 'street']);
  if (typeof place === 'object') place = '';
  var loc = makeLoc_(place, lat, lon);
  var whole = req.location;
  if (whole !== undefined && whole !== null && whole !== '' && whole !== req) {
    var w = cleanLocation_(whole);
    if (!loc) return w;
    if (loc.indexOf('|') < 0 && w.indexOf('|') >= 0) return makeLoc_(loc, w.split('|')[1].split(',')[0], w.split('|')[1].split(',')[1]);   // place + "lat,lon"
  }
  return loc;
}

function smsList_() {
  var sh = smsSheet_();
  var n = sh.getLastRow() - 1;
  var out = [];
  if (n > 0) sh.getRange(2, 1, n, 5).getValues().forEach(function (r) {
    if (!r[0] || r[3] !== 'new') return;
    var m = { id: String(r[0]), received: r[1] instanceof Date ? r[1].toISOString() : String(r[1]), text: String(r[2]) };
    var loc = cleanLocation_(r[4]);
    if (loc) {
      var bar = loc.lastIndexOf('|'), place = bar >= 0 ? loc.slice(0, bar) : (/^[-\d.]+,[-\d.]+$/.test(loc) ? '' : loc);
      var c = bar >= 0 ? loc.slice(bar + 1).split(',') : (place ? [] : loc.split(','));
      m.location = loc;
      m.place = place;
      if (c.length === 2) { m.lat = Number(c[0]); m.lon = Number(c[1]); }
    }
    out.push(m);
  });
  return { ok: true, sms: out.slice(-50) };
}

function smsDone_(ids) {
  var sh = smsSheet_();
  var n = sh.getLastRow() - 1;
  if (n <= 0 || !ids.length) return { ok: true, done: 0 };
  var want = {};
  ids.forEach(function (i) { want[String(i)] = true; });
  var col = sh.getRange(2, 1, n, 1).getValues();
  var done = 0;
  col.forEach(function (r, i) { if (want[String(r[0])]) { sh.getRange(i + 2, 4).setValue('logged'); done++; } });
  return { ok: true, done: done };
}

// The key lives in Script Properties, so a self-update (which replaces this file) can never lose it. The first time,
// it is copied there from the API_KEY line above.
function apiKey_() {
  var props = PropertiesService.getScriptProperties();
  var stored = props.getProperty('API_KEY');
  var inCode = API_KEY && API_KEY !== 'PASTE-YOUR-SECRET-KEY-HERE' ? API_KEY : '';
  if (inCode && stored !== inCode) { props.setProperty('API_KEY', inCode); return inCode; }
  return stored || '';
}

// Replaces this file with the newest published version and points the same web-app address at it.
// Needs the Apps Script API switched on (script.google.com/home/usersettings) and the scopes in appsscript.json.
function selfUpdate_(appUrl) {
  if (!PropertiesService.getScriptProperties().getProperty('API_KEY')) throw new Error('The key is not saved yet. Sync once, then try again.');
  var res = UrlFetchApp.fetch(UPDATE_URL + '?t=' + Date.now(), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Could not download the new script (' + res.getResponseCode() + ').');
  var src = res.getContentText();
  var m = /var SCRIPT_VERSION = (\d+);/.exec(src);
  if (!m || src.indexOf('function doPost') < 0) throw new Error('The downloaded script does not look right. Nothing was changed.');
  var newVer = +m[1];
  if (newVer <= SCRIPT_VERSION) return { ok: true, updated: false, version: SCRIPT_VERSION };

  var dep = /\/macros\/s\/([^/]+)\/exec/.exec(String(appUrl || '')) || /\/macros\/s\/([^/]+)\/exec/.exec(ScriptApp.getService().getUrl() || '');
  if (!dep) throw new Error('Could not tell which deployment to update.');
  var base = 'https://script.googleapis.com/v1/projects/' + ScriptApp.getScriptId();
  var call = function (method, path, body) {
    var r = UrlFetchApp.fetch(base + path, { method: method, contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, payload: body ? JSON.stringify(body) : undefined });
    var j = JSON.parse(r.getContentText() || '{}');
    if (r.getResponseCode() >= 300) {
      var msg = (j.error && j.error.message) || ('HTTP ' + r.getResponseCode());
      if (/has not been used in project|is disabled/i.test(msg)) msg = 'Google blocks self-update on default Sheet Cloud projects (even with script.google.com/home/usersettings on). Paste Loader.gs once (see /setup#upgrade) so updates run automatically.';
      else if (/not enabled|usersettings/i.test(msg)) msg = 'Turn on the Apps Script API at script.google.com/home/usersettings, then try again.';
      else if (/insufficient|scope/i.test(msg)) msg = 'The script needs the update permissions: paste the newest appsscript.json and approve once.';
      throw new Error(msg);
    }
    return j;
  };
  var content = call('get', '/content');
  var files = content.files || [];
  var target = files.filter(function (f) { return f.type === 'SERVER_JS' && String(f.source).indexOf('function doPost') >= 0; })[0];
  if (!target) throw new Error('Could not find the script file to update.');
  target.source = src;                                           // other files (appsscript.json, extras) stay as they are
  call('put', '/content', { files: files });
  var ver = call('post', '/versions', { description: 'Expense Log v' + newVer });
  call('put', '/deployments/' + dep[1], { deploymentConfig: { scriptId: ScriptApp.getScriptId(), versionNumber: ver.versionNumber, manifestFileName: 'appsscript', description: 'Expense Log v' + newVer } });
  return { ok: true, updated: true, version: newVer };
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// ------------------------------------------------------------------ snapshot / push

function snapshot_() {
  var cats = readCategories_();
  var sheets = listMonthSheets_();
  var entries = [];
  var firstStart = 0;
  sheets.forEach(function (m, i) {
    ensureIds_(m.sheet);
    entries = entries.concat(readEntries_(m.sheet));
    if (i === 0) firstStart = Number(m.sheet.getRange('A2').getValue()) || 0;
  });
  var prefs = readPrefs_();
  return {
    ok: true,
    categories: { order: cats.order, map: cats.map },
    accounts: readAccounts_(),
    subscriptions: readSubs_(),
    installments: readInstallments_(),
    prefs: prefs,
    schemaVersion: Number(prefs.schemaVersion) || 1,
    billingStatements: readBillingStatements_(),
    billingLedgerMeta: readBillingLedgerMeta_(),
    firstStart: firstStart,
    months: sheets.map(function (m) { return m.key; }),
    entries: entries,
    serverTime: Date.now(),
    scriptVersion: SCRIPT_VERSION,
    loader: typeof LOADED_BY_LOADER !== 'undefined'   // run through Loader.gs: always the newest, no self-update needed
  };
}

function push_(ops, clientSchemaVersion) {
  var sheetSchemaVersion = Number(readPrefs_().schemaVersion) || 1;
  var clientVer = (clientSchemaVersion === undefined || clientSchemaVersion === null || clientSchemaVersion === '') ? 1 : Number(clientSchemaVersion);
  if (!isFinite(clientVer) || clientVer < sheetSchemaVersion) {
    throw new Error('SCHEMA_VERSION_MISMATCH: sheet is v' + sheetSchemaVersion + ', client is v' + clientVer);
  }
  var applied = [];
  var rejected = [];
  ops.forEach(function (op) {
    try {
      applyOp_(op);
      applied.push(op.opId);
    } catch (err) {
      rejected.push({ opId: op.opId, error: String(err && err.message || err) });
    }
  });
  SpreadsheetApp.flush();
  var snap = snapshot_();
  snap.applied = applied;
  snap.rejected = rejected;
  return snap;
}

function applyOp_(op) {
  if (!op || (!op.id && op.type !== 'saveBillingLedgerMetaBatch' && op.type !== 'deleteBillingStatement')) throw new Error('Bad operation.');
  if (op.type === 'addCategory') return addCategory_(op.name);
  if (op.type === 'addSub') return addSub_(op.category, op.name);
  if (op.type === 'addAccount') return addAccount_(op);
  if (op.type === 'updateAccount') return updateAccount_(op);
  if (op.type === 'deleteAccount') return deleteAccount_(op);
  if (op.type === 'saveSubscription') return saveSub_(op);
  if (op.type === 'deleteSubscription') return deleteSub_(op);
  if (op.type === 'setPref') return setPref_(op);
  if (op.type === 'saveInstallment') return saveInstallment_(op);
  if (op.type === 'deleteInstallment') return deleteInstallment_(op);
  if (op.type === 'saveBillingStatement') return saveBillingStatement_(op);
  if (op.type === 'deleteBillingStatement') return deleteBillingStatement_(op);
  if (op.type === 'saveBillingLedgerMeta') return saveBillingLedgerMeta_(op);
  if (op.type === 'saveBillingLedgerMetaBatch') return saveBillingLedgerMetaBatch_(op);
  if (op.type === 'deleteBillingLedgerMeta') return deleteBillingLedgerMeta_(op);
  var loc = findById_(op.id);
  if (op.type === 'delete') {
    if (loc) loc.sheet.deleteRow(loc.row);
    return;
  }
  if (op.type !== 'add' && op.type !== 'update') throw new Error('Unknown operation type.');
  var v = validate_(op.data || {});
  var targetKey = monthKey_(v.year, v.month0);
  if (loc && loc.key === targetKey) {            // update in place (also covers a retried add)
    writeRow_(loc.sheet, loc.row, v, op.id);
    sortSheet_(loc.sheet);
    return;
  }
  // New entry, or the date moved to another month: write the new row first, then remove the old one,
  // so a failure part-way can never lose the entry.
  var ws = getOrCreateMonthSheet_(v.year, v.month0);
  writeRow_(ws, lastDataRow_(ws) + 1, v, op.id);
  if (loc) loc.sheet.deleteRow(loc.row);
  sortSheet_(ws);
  if (loc && readInstallments_().some(function (p) { return p.entryId === String(op.id); })) excludeConverted_(ws);   // a converted purchase moved month
}

// ------------------------------------------------------------------ month sheets

function monthSheetName_(year, month0) {
  return MONTHS[month0] + '-' + String(year).slice(-2);
}

function parseSheetName_(name) {
  var parts = String(name).split('-');
  if (parts.length !== 2) return null;
  var m = parts[0].trim().toLowerCase();
  var y = parts[1].trim();
  if (!/^\d{2}$/.test(y)) return null;
  var idx = -1;
  for (var i = 0; i < 12; i++) if (MONTHS[i].toLowerCase() === m) idx = i;
  if (idx < 0 && (m === 'sep' || m === 'sept')) idx = 8;
  if (idx < 0) return null;
  return { year: 2000 + parseInt(y, 10), month0: idx };
}

function monthKey_(year, month0) {
  return year + '-' + ('0' + (month0 + 1)).slice(-2);
}

function listMonthSheets_() {
  var out = [];
  SpreadsheetApp.getActive().getSheets().forEach(function (sh) {
    var p = parseSheetName_(sh.getName());
    if (p) out.push({ sheet: sh, year: p.year, month0: p.month0, key: monthKey_(p.year, p.month0) });
  });
  out.sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });
  return out;
}

function findMonthSheet_(year, month0) {
  var key = monthKey_(year, month0);
  var all = listMonthSheets_();
  for (var i = 0; i < all.length; i++) if (all[i].key === key) return all[i].sheet;
  return null;
}

function getOrCreateMonthSheet_(year, month0) {
  var existing = findMonthSheet_(year, month0);
  if (existing) return existing;

  var ss = SpreadsheetApp.getActive();
  var key = monthKey_(year, month0);
  var name = monthSheetName_(year, month0);
  var all = listMonthSheets_();
  var prev = null, next = null;
  all.forEach(function (m) {
    if (m.key < key) prev = m;
    if (m.key > key && !next) next = m;
  });

  var ws;
  if (prev) {
    ws = prev.sheet.copyTo(ss);
    ws.setName(name);
    var rows = ws.getMaxRows();
    if (rows >= FIRST_ROW) ws.getRange(FIRST_ROW, 1, rows - FIRST_ROW + 1, ws.getMaxColumns()).clearContent();
  } else {
    ws = ss.insertSheet(name);
    ws.getRange(1, 1, 1, 3).setValues([BALANCE_LABELS]).setFontWeight('bold');
    ws.setFrozenRows(HEADER_ROW);
    ws.setColumnWidths(1, 6, 140);
  }
  prepareHeaders_(ws);

  ss.setActiveSheet(ws);
  if (next) ss.moveActiveSheet(next.sheet.getIndex());
  else ss.moveActiveSheet(ss.getNumSheets());

  if (prev) ws.getRange('A2').setFormula("='" + prev.sheet.getName().replace(/'/g, "''") + "'!C2");
  else ws.getRange('A2').setValue(0);
  writeBalanceFormulas_(ws);
  applyColorRules_(ws);

  if (next) next.sheet.getRange('A2').setFormula("='" + name + "'!C2");   // re-link the following month

  rebuildSummary_();
  return ws;
}

function prepareHeaders_(ws) {
  if (ws.getMaxColumns() < NCOLS) ws.insertColumnsAfter(ws.getMaxColumns(), NCOLS - ws.getMaxColumns());
  ws.getRange(HEADER_ROW, 1, 1, NCOLS).setValues([HEADERS]);
  ws.getRange(HEADER_ROW, 1, 1, 6).setFontWeight('bold');
  hideHelperColumns_(ws);
}

function hideHelperColumns_(ws) {
  [ID_COL, ACC_COL, LOC_COL].forEach(function (c) {
    try { if (!ws.isColumnHiddenByUser(c)) ws.hideColumns(c); } catch (e) { /* ignore */ }
  });
}

function writeBalanceFormulas_(ws) {
  ws.getRange('B2').setFormula('=SUMIFS(C' + FIRST_ROW + ':C,D' + FIRST_ROW + ':D,"Expense")');
  ws.getRange('C2').setFormula('=A2-B2+SUMIFS(C' + FIRST_ROW + ':C,D' + FIRST_ROW + ':D,"Income")');
  ws.getRange('A2:C2').setNumberFormat('#,##0.00');
}

function applyColorRules_(ws) {
  try {
    if (ws.getConditionalFormatRules().length) return;     // keep colours that came with the sheet
    var rng = ws.getRange(FIRST_ROW, 1, Math.max(ws.getMaxRows() - FIRST_ROW + 1, 1), 6);
    var income = SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=$D' + FIRST_ROW + '="Income"')
      .setBackground('#DCFCE7').setFontColor('#16A34A').setRanges([rng]).build();
    var expense = SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=$D' + FIRST_ROW + '="Expense"')
      .setBackground('#FEE2E2').setFontColor('#DC2626').setRanges([rng]).build();
    ws.setConditionalFormatRules([income, expense]);
  } catch (e) {
    console.log('Colour rules skipped for ' + ws.getName() + ': ' + e.message);
  }
}

function rebuildSummary_() {
  var sh = SpreadsheetApp.getActive().getSheetByName('Summary');
  if (!sh) return;
  var months = listMonthSheets_();
  var old = sh.getMaxRows() - 3;
  if (old > 0) sh.getRange(4, 1, old, 4).clearContent();
  if (!months.length) return;
  var rows = months.map(function (m) {
    var q = "'" + m.sheet.getName().replace(/'/g, "''") + "'!";
    return [new Date(m.year, m.month0, 1, 12), '=' + q + 'A2', '=' + q + 'B2', '=' + q + 'C2'];
  });
  sh.getRange(4, 2, rows.length, 3).setFormulas(rows.map(function (r) { return [r[1], r[2], r[3]]; }));
  sh.getRange(4, 1, rows.length, 1).setValues(rows.map(function (r) { return [r[0]]; })).setNumberFormat('mmm yyyy');
  sh.getRange(4, 2, rows.length, 3).setNumberFormat('#,##0.00');
}

/**
 * For a brand-new, empty Google Sheet: run once from the editor (pick "setupNewSheet", press Run).
 * Creates Categories (a starter list you can edit), Summary, Accounts and this month's tab, exactly as the app
 * expects. Does nothing to a sheet that already has month tabs.
 */
function setupNewSheet() {
  var ss = SpreadsheetApp.getActive();
  if (listMonthSheets_().length) return 'This sheet already has month tabs. Nothing was changed.';
  var starter = [
    ['Food', ['Groceries', 'Dining Out', 'Coffee']], ['Transport', ['Fuel', 'Taxi', 'Public Transit']],
    ['Bills', ['Mobile', 'Internet', 'Electricity', 'Water']], ['Shopping', ['Clothes', 'Electronics', 'Household']],
    ['Entertainment', ['Cinema', 'Games', 'Outings']], ['Health', ['Doctor Visits', 'Pharmacy', 'Gym']],
    ['Education', ['Courses', 'Books']], ['Travel', ['Flights', 'Hotels', 'Transport']],
    ['Subscriptions', ['Netflix', 'Spotify', 'Other Services']], ['Miscellaneous', ['Other']]];
  if (!ss.getSheetByName('Categories')) {
    var cs = ss.insertSheet('Categories');
    var head = ['Categories'].concat(starter.map(function (c) { return c[0]; })).concat(['Income']);
    cs.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    starter.forEach(function (c, i) {
      cs.getRange(i + 2, 1).setValue(c[0]);                                       // the category list in column A
      c[1].forEach(function (sub, r) { cs.getRange(r + 2, i + 2).setValue(sub); });
    });
    cs.getRange(2, head.length).setValue('Income');
    cs.setFrozenRows(1);
  }
  if (!ss.getSheetByName('Summary')) {
    var sm = ss.insertSheet('Summary');
    sm.getRange(1, 1).setValue('Expense Log').setFontWeight('bold');
    sm.getRange(3, 1, 1, 4).setValues([['Month', 'Starting Balance', 'Total Spent', 'Available Balance']]).setFontWeight('bold');
  }
  ensureAccountsSheet_();
  _catsCache = null;
  var now = new Date();
  getOrCreateMonthSheet_(now.getFullYear(), now.getMonth());
  ss.getSheets().forEach(function (sh) {                                          // drop the empty default tab
    if (/^(Sheet|Feuille|Hoja|ورقة)\s?1$/i.test(sh.getName()) && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });
  SpreadsheetApp.flush();
  return 'Ready. Type your starting balance in cell A2 of the month tab if you like, then deploy as a web app.';
}

/** Run once from the editor after pasting this file: normalises headers, IDs, formulas and the summary. */
function setupAfterImport() {
  var all = listMonthSheets_();
  all.forEach(function (m, i) {
    var ws = m.sheet;
    if (!ws.getRange('A1').getValue()) ws.getRange(1, 1, 1, 3).setValues([BALANCE_LABELS]);
    prepareHeaders_(ws);
    ensureIds_(ws);
    if (i > 0) ws.getRange('A2').setFormula("='" + all[i - 1].sheet.getName().replace(/'/g, "''") + "'!C2");
    writeBalanceFormulas_(ws);
    applyColorRules_(ws);
  });
  rebuildSummary_();
  SpreadsheetApp.flush();
  return 'Set up ' + all.length + ' month sheets.';
}

// ------------------------------------------------------------------ rows

var _catsCache = null;   // one Categories read per request

function readCategories_() {
  if (_catsCache) return _catsCache;
  var sh = SpreadsheetApp.getActive().getSheetByName('Categories');
  var lastCol = sh.getLastColumn();
  var lastRow = sh.getLastRow();
  var vals = sh.getRange(1, 1, lastRow, lastCol).getValues();
  var cats = {}, order = [];
  for (var c = 1; c < lastCol; c++) {
    var name = String(vals[0][c]).trim();
    if (!name || name.toLowerCase() === 'categories' || name === 'Income') continue;
    var subs = [];
    for (var r = 1; r < lastRow; r++) {
      var v = String(vals[r][c]).trim();
      if (v) subs.push(v);
    }
    cats[name] = subs;
    order.push(name);
  }
  _catsCache = { map: cats, order: order };
  return _catsCache;
}

// ---- adding categories / sub-categories (written into the Categories sheet, same layout as the Excel file)

function cleanName_(n) {
  n = String(n || '').replace(/\s+/g, ' ').trim();
  if (!n) throw new Error('Name cannot be empty.');
  if (n.length > 30) throw new Error('Name is too long (30 characters max).');
  return n;
}

function copyFormat_(from, to) {
  try { from.copyTo(to, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false); } catch (e) { /* cosmetic only */ }
}

function lastFilledRow_(sh, col) {
  var n = sh.getLastRow();
  if (n < 1) return 0;
  var vals = sh.getRange(1, col, n, 1).getValues();
  for (var i = vals.length - 1; i >= 0; i--) if (String(vals[i][0]).trim() !== '') return i + 1;
  return 0;
}

function addCategory_(name) {
  name = cleanName_(name);
  var low = name.toLowerCase();
  if (low === 'income' || low === 'categories') throw new Error('"' + name + '" is reserved.');
  var cats = readCategories_();
  for (var i = 0; i < cats.order.length; i++) if (cats.order[i].toLowerCase() === low) return;   // already there (retry-safe)
  var sh = SpreadsheetApp.getActive().getSheetByName('Categories');
  var lastCol = sh.getLastColumn();
  var col = lastCol + 1;                                   // new column after the last one (Income stays in place)
  sh.getRange(1, col).setValue(name);
  copyFormat_(sh.getRange(1, lastCol), sh.getRange(1, col));
  var listRow = lastFilledRow_(sh, 1) + 1;                 // also list it in column A, like the Excel CategoryList
  sh.getRange(listRow, 1).setValue(name);
  if (listRow > 2) copyFormat_(sh.getRange(listRow - 1, 1), sh.getRange(listRow, 1));
  _catsCache = null;
}

function addSub_(category, name) {
  name = cleanName_(name);
  var cats = readCategories_();
  if (!cats.map[category]) throw new Error('Unknown category "' + category + '".');
  var low = name.toLowerCase();
  var subs = cats.map[category];
  for (var i = 0; i < subs.length; i++) if (subs[i].toLowerCase() === low) return;   // already there (retry-safe)
  var sh = SpreadsheetApp.getActive().getSheetByName('Categories');
  var lastCol = sh.getLastColumn();
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var col = -1;
  for (var c = 1; c < head.length; c++) if (String(head[c]).trim() === category) { col = c + 1; break; }
  if (col < 0) throw new Error('Unknown category "' + category + '".');
  var row = lastFilledRow_(sh, col) + 1;
  sh.getRange(row, col).setValue(name);
  if (row > 2) copyFormat_(sh.getRange(row - 1, col), sh.getRange(row, col));
  _catsCache = null;
}

function fmtDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  return String(v);
}

function dataValues_(ws) {
  var n = ws.getLastRow() - FIRST_ROW + 1;
  if (n < 1) return [];
  if (ws.getMaxColumns() < NCOLS) prepareHeaders_(ws);
  return ws.getRange(FIRST_ROW, 1, n, NCOLS).getValues();
}

function isDataRow_(v) { return v[0] !== '' || v[2] !== ''; }

/** Gives every existing row a stable ID (rows that predate this app, or were typed by hand). */
function ensureIds_(ws) {
  var vals = dataValues_(ws);
  var changed = false;
  var ids = vals.map(function (v) {
    if (isDataRow_(v) && !v[ID_COL - 1]) { changed = true; return [Utilities.getUuid()]; }
    return [v[ID_COL - 1]];
  });
  if (changed) ws.getRange(FIRST_ROW, ID_COL, ids.length, 1).setValues(ids);
  hideHelperColumns_(ws);
}

function readEntries_(ws) {
  var vals = dataValues_(ws);
  var out = [];
  vals.forEach(function (v) {
    if (!isDataRow_(v)) return;
    out.push({ id: String(v[6]), date: fmtDate_(v[0]), description: String(v[1]), amount: Number(v[2]) || 0,
               type: String(v[3]), category: String(v[4]), sub: String(v[5]), account: String(v[7] || '') || defaultAccount_(),
               seller: String(v[8] || ''), location: String(v[9] || '') });
  });
  return out;
}

function lastDataRow_(ws) {
  var vals = dataValues_(ws);
  for (var i = vals.length - 1; i >= 0; i--) if (isDataRow_(vals[i])) return FIRST_ROW + i;
  return FIRST_ROW - 1;
}

function findById_(id) {
  var all = listMonthSheets_();
  for (var s = 0; s < all.length; s++) {
    var vals = dataValues_(all[s].sheet);
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][ID_COL - 1]) === String(id)) return { sheet: all[s].sheet, key: all[s].key, row: FIRST_ROW + i };
    }
  }
  return null;
}

function sortSheet_(ws) {
  var last = lastDataRow_(ws);
  if (last > FIRST_ROW) ws.getRange(FIRST_ROW, 1, last - FIRST_ROW + 1, NCOLS).sort({ column: 1, ascending: true });
}

var _accHeaderDone = {};   // sheets whose "Account" header was checked during this request

function writeRow_(ws, row, v, id) {
  ws.getRange(row, 1, 1, NCOLS).setValues([[v.date, v.description, v.amount, v.type, v.category, v.sub, id, v.account, v.seller, v.location]]);
  ws.getRange(row, 1).setNumberFormat('dd-mmm-yy');
  var name = ws.getName();
  if (!_accHeaderDone[name]) {                     // sheets created before accounts existed get their header once
    _accHeaderDone[name] = true;
    if (!ws.getRange(HEADER_ROW, ACC_COL).getValue()) ws.getRange(HEADER_ROW, ACC_COL).setValue(HEADERS[ACC_COL - 1]);
    if (!ws.getRange(HEADER_ROW, SELLER_COL).getValue()) ws.getRange(HEADER_ROW, SELLER_COL).setValue(HEADERS[SELLER_COL - 1]);
    if (!ws.getRange(HEADER_ROW, LOC_COL).getValue()) ws.getRange(HEADER_ROW, LOC_COL).setValue(HEADERS[LOC_COL - 1]);
    hideHelperColumns_(ws);
  }
}

function validate_(t) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(t.date || ''));
  if (!m) throw new Error('Invalid date.');
  var y = +m[1], mo = +m[2], d = +m[3];
  var dt = new Date(y, mo - 1, d, 12);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) throw new Error('That date does not exist.');
  var amount = Number(t.amount);
  if (!isFinite(amount) || amount <= 0) throw new Error('Amount must be greater than zero.');
  amount = Math.round(amount * 100) / 100;
  if (t.type !== 'Expense' && t.type !== 'Income') throw new Error('Invalid type.');
  var category = 'Income', sub = 'Income';
  if (t.type === 'Expense') {
    var cats = readCategories_().map;
    category = String(t.category || '');
    sub = String(t.sub || '');
    if (category !== '' || sub !== '') {
      if (!cats[category]) throw new Error('Unknown category "' + category + '".');
      // older rows sometimes repeat the category as the sub-category; keep accepting those
      if (cats[category].indexOf(sub) < 0 && sub !== category) throw new Error('Unknown sub-category "' + sub + '".');
    }
  }
  var account = resolveAccount_(t.account);
  return { year: y, month0: mo - 1, date: dt, description: String(t.description || '').trim().slice(0, 200),
           amount: amount, type: t.type, category: category, sub: sub, account: account,
           seller: String(t.seller || '').trim().slice(0, 120), location: cleanLocation_(t.location) };
}

// ------------------------------------------------------------------ accounts (credit card, cash, ...)
// "Accounts" tab: Account | Type | Monthly Limit | Archived | Closing Day | Credit Limit | Card Last 4.  The first row is the default account, which
// is what every older row (blank Account cell) belongs to. "Closing Day" (script v13, 1-31, blank = calendar month) is the
// card's statement closing day; "Credit Limit" (script v13, blank = not set) is the bank's credit limit, apart from the
// monthly budget in "Monthly Limit". "Card Last 4" (script v16, exactly 4 digits, stored as text) routes bank SMS to the card. "Payment Due Days" (script v17, 1-60, blank = 25) is how many days after the closing day
// the statement is due. An older tab gets each header cell the first time a value is set.

var _accCache = null;

function readAccounts_() {
  if (_accCache) return _accCache;
  var sh = SpreadsheetApp.getActive().getSheetByName(ACCOUNTS_SHEET);
  var out = [];
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(10, sh.getMaxColumns())).getValues().forEach(function (r) {
      var name = String(r[0]).trim();
      if (!name) return;
      var cd = Math.round(Number(r[4]) || 0);
      out.push({ name: name, type: String(r[1]).trim().toLowerCase() === 'cash' ? 'cash' : 'card',
                 limit: Number(r[2]) > 0 ? Number(r[2]) : 0, archived: String(r[3]).trim().toLowerCase() === 'yes',
                 closingDay: cd >= 1 && cd <= 31 ? cd : 0, creditLimit: Number(r[5]) > 0 ? Number(r[5]) : 0,
                 last4: /^\d{4}$/.test(String(r[6]).trim()) ? String(r[6]).trim() : '',
                 dueDays: (function (d) { return d >= 1 && d <= 60 ? d : 0; })(Math.round(Number(r[7]) || 0)),
                 balanceAnchor: r[8] === '' || r[8] === null || r[8] === undefined || isNaN(Number(r[8])) ? null : Math.round(Number(r[8]) * 100) / 100,
                 balanceAnchorDate: (function (v) { var t = v instanceof Date ? fmtDate_(v) : String(v || '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : ''; })(r[9]) });
    });
  }
  if (!out.length) out.push({ name: DEFAULT_ACCOUNT, type: 'card', limit: 0, archived: false });
  _accCache = out;
  return out;
}

function defaultAccount_() { return readAccounts_()[0].name; }

function resolveAccount_(name) {
  name = String(name || '').trim();
  if (!name) return defaultAccount_();
  var list = readAccounts_();
  for (var i = 0; i < list.length; i++) if (list[i].name.toLowerCase() === name.toLowerCase()) return list[i].name;
  throw new Error('Unknown account "' + name + '".');
}

function ensureAccountsSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(ACCOUNTS_SHEET);
  if (sh) return sh;
  sh = ss.insertSheet(ACCOUNTS_SHEET);
  sh.getRange(1, 1, 1, 4).setValues([['Account', 'Type', 'Monthly Limit', 'Archived']]).setFontWeight('bold');
  sh.getRange(2, 1, 1, 4).setValues([[DEFAULT_ACCOUNT, 'card', '', '']]);
  sh.setColumnWidths(1, 4, 140);
  sh.setFrozenRows(1);
  _accCache = null;
  return sh;
}

function addAccount_(op) {
  var name = cleanName_(op.name);
  var list = readAccounts_();
  for (var i = 0; i < list.length; i++) if (list[i].name.toLowerCase() === name.toLowerCase()) return;   // retry-safe
  var sh = ensureAccountsSheet_();
  var limit = Number(op.limit) > 0 ? Math.round(Number(op.limit) * 100) / 100 : '';
  sh.appendRow([name, op.accType === 'cash' ? 'cash' : 'card', limit, '']);
  _accCache = null;
}

function updateAccount_(op) {
  var sh = ensureAccountsSheet_();
  var last = sh.getLastRow();
  var names = sh.getRange(2, 1, Math.max(last - 1, 1), 1).getValues();
  for (var i = 0; i < names.length; i++) {
    if (String(names[i][0]).trim().toLowerCase() !== String(op.name || '').trim().toLowerCase()) continue;
    var row = i + 2;
    if (op.limit !== undefined) sh.getRange(row, 3).setValue(Number(op.limit) > 0 ? Math.round(Number(op.limit) * 100) / 100 : '');
    if (op.archived !== undefined) {
      if (row === 2 && op.archived) throw new Error('The main account cannot be archived.');
      sh.getRange(row, 4).setValue(op.archived ? 'yes' : '');
    }
    if (op.accType !== undefined) sh.getRange(row, 2).setValue(op.accType === 'cash' ? 'cash' : 'card');
    if (op.closingDay !== undefined) {
      var cd = Math.round(Number(op.closingDay) || 0);
      if (op.closingDay !== '' && op.closingDay !== 0 && op.closingDay !== null && !(cd >= 1 && cd <= 31)) throw new Error('Closing day must be 1 to 31.');
      if (!String(sh.getRange(1, 5).getValue() || '').trim()) sh.getRange(1, 5).setValue('Closing Day').setFontWeight('bold');
      sh.getRange(row, 5).setValue(cd >= 1 && cd <= 31 ? cd : '');
    }
    if (op.last4 !== undefined) {
      var l4 = String(op.last4 == null ? '' : op.last4).trim();
      if (l4 && !/^\d{4}$/.test(l4)) throw new Error('Card last 4 digits must be exactly 4 digits.');
      if (!String(sh.getRange(1, 7).getValue() || '').trim()) sh.getRange(1, 7).setValue('Card Last 4').setFontWeight('bold');
      sh.getRange(row, 7).setNumberFormat('@').setValue(l4);
    }
    if (op.creditLimit !== undefined) {
      var cl = Number(op.creditLimit) || 0;
      if (cl < 0) throw new Error('Credit limit cannot be negative.');
      if (!String(sh.getRange(1, 5).getValue() || '').trim()) sh.getRange(1, 5).setValue('Closing Day').setFontWeight('bold');
      if (!String(sh.getRange(1, 6).getValue() || '').trim()) sh.getRange(1, 6).setValue('Credit Limit').setFontWeight('bold');
      sh.getRange(row, 6).setValue(cl > 0 ? Math.round(cl * 100) / 100 : '');
    }
    if (op.dueDays !== undefined) {
      var dd = Math.round(Number(op.dueDays) || 0);
      if (op.dueDays !== '' && op.dueDays !== 0 && op.dueDays !== null && !(dd >= 1 && dd <= 60)) throw new Error('Payment due must be 1 to 60 days after closing.');
      if (!String(sh.getRange(1, 8).getValue() || '').trim()) sh.getRange(1, 8).setValue('Payment Due Days').setFontWeight('bold');
      sh.getRange(row, 8).setValue(dd >= 1 && dd <= 60 ? dd : '');
    }
    if (op.balanceAnchor !== undefined || op.balanceAnchorDate !== undefined) {
      var ba = op.balanceAnchor, bd = String(op.balanceAnchorDate == null ? '' : op.balanceAnchorDate).trim();
      var clear = ba === '' || ba === null;
      if (!clear && !isFinite(Number(ba))) throw new Error('Bank outstanding must be a number.');
      if (!clear && !/^\d{4}-\d{2}-\d{2}$/.test(bd)) throw new Error('Bank outstanding needs an "as of" date (YYYY-MM-DD).');
      if (!String(sh.getRange(1, 9).getValue() || '').trim()) sh.getRange(1, 9).setValue('Bank Outstanding').setFontWeight('bold');
      if (!String(sh.getRange(1, 10).getValue() || '').trim()) sh.getRange(1, 10).setValue('Outstanding As Of').setFontWeight('bold');
      sh.getRange(row, 9).setValue(clear ? '' : Math.round(Number(ba) * 100) / 100);
      sh.getRange(row, 10).setNumberFormat('@').setValue(clear ? '' : bd);
    }
    _accCache = null;
    return;
  }
  throw new Error('Unknown account "' + op.name + '".');
}

// Removes an account for good. The app first moves its entries and subscriptions to another account; as a safety
// net this refuses while anything still points at it, and the main (first) account can never be removed.
function deleteAccount_(op) {
  var sh = SpreadsheetApp.getActive().getSheetByName(ACCOUNTS_SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  var key = String(op.name || '').trim().toLowerCase();
  var names = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < names.length; i++) {
    if (String(names[i][0]).trim().toLowerCase() !== key) continue;
    if (i === 0) throw new Error('The main account cannot be removed.');
    var used = listMonthSheets_().some(function (m) {
      return readEntries_(m.sheet).some(function (e) { return String(e.account).toLowerCase() === key; });
    }) || readSubs_().some(function (x) { return String(x.account).toLowerCase() === key; })
      || readInstallments_().some(function (x) { return String(x.account).toLowerCase() === key; });
    if (used) throw new Error('"' + op.name + '" still has entries. Move them to another account first.');
    sh.deleteRow(i + 2);
    _accCache = null;
    return;
  }
}

// ------------------------------------------------------------------ subscriptions (Netflix, Spotify, ...)
// "Subscriptions" tab, one row each: ID | Name | Amount | Day | Category | Sub-Category | Account | Logo | Color |
// Rating | Paused | Skipped | Ends | Cycle. Nothing is ever charged automatically: the app only logs a normal entry when asked.
// "Skipped" holds the month (YYYY-MM) that was skipped, if any. Script v12 adds "Ends" (YYYY-MM-DD: cancelled, no
// renewal after that day) and "Cycle" (blank = monthly, "yearly-MM" = the amount is per year, renewing in month MM).
// An older tab just gets the two header cells added on the next save; its rows are left as they are.

function readSubs_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(SUBS_SHEET);
  var out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  var nc = Math.min(SUBS_HEADERS.length, sh.getMaxColumns());   // an older 12-column tab reads fine too
  sh.getRange(2, 1, sh.getLastRow() - 1, nc).getValues().forEach(function (r) {
    var id = String(r[0]).trim(), name = String(r[1]).trim();
    if (!id || !name) return;
    var sk = r[11] instanceof Date ? Utilities.formatDate(r[11], SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM') : String(r[11] || '').trim();
    var ends = r[12] instanceof Date ? Utilities.formatDate(r[12], SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd') : String(r[12] || '').trim();
    var cycle = String(r[13] || '').trim().toLowerCase();
    out.push({ id: id, name: name, amount: Number(r[2]) || 0, day: Math.min(31, Math.max(1, Math.round(Number(r[3]) || 1))),
               category: String(r[4] || ''), sub: String(r[5] || ''), account: String(r[6] || ''), logo: String(r[7] || ''),
               color: String(r[8] || ''), rating: String(r[9] || ''), paused: String(r[10]).trim().toLowerCase() === 'yes', skipped: sk,
               ends: /^\d{4}-\d{2}-\d{2}$/.test(ends) ? ends : '', cycle: /^yearly-(0[1-9]|1[0-2])$/.test(cycle) ? cycle : '' });
  });
  return out;
}

function ensureSubsSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SUBS_SHEET);
  if (sh) { migrateSubsHeaders_(sh); return sh; }
  sh = ss.insertSheet(SUBS_SHEET);
  sh.getRange(1, 1, 1, SUBS_HEADERS.length).setValues([SUBS_HEADERS]).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.getRange(1, 12, sh.getMaxRows(), 3).setNumberFormat('@');   // keep "2026-10" / "2026-12-31" as text, not dates
  return sh;
}

// A tab made by an older script has 12 columns: add the missing header cells only (data rows are not touched).
function migrateSubsHeaders_(sh) {
  if (sh.getMaxColumns() < SUBS_HEADERS.length) sh.insertColumnsAfter(sh.getMaxColumns(), SUBS_HEADERS.length - sh.getMaxColumns());
  var head = sh.getRange(1, 1, 1, SUBS_HEADERS.length).getValues()[0];
  for (var c = 12; c < SUBS_HEADERS.length; c++) {
    if (String(head[c] || '').trim()) continue;
    sh.getRange(1, c + 1).setValue(SUBS_HEADERS[c]).setFontWeight('bold');
    sh.getRange(1, c + 1, sh.getMaxRows(), 1).setNumberFormat('@');
  }
}

function saveSub_(op) {
  var d = op.data || {};
  var name = String(d.name || '').replace(/\s+/g, ' ').trim();
  if (!name) throw new Error('Name cannot be empty.');
  if (name.length > 40) throw new Error('Name is too long (40 characters max).');
  var amount = Math.round(Number(d.amount) * 100) / 100;
  if (!(amount > 0)) throw new Error('Amount must be greater than zero.');
  var day = Math.round(Number(d.day));
  if (!(day >= 1 && day <= 31)) throw new Error('Renewal day must be 1 to 31.');
  var account = resolveAccount_(d.account);
  var logo = String(d.logo || '');
  if (logo.length > 30000) throw new Error('The icon image is too large.');
  var ends = d.ends === undefined || d.ends === null ? null : String(d.ends).trim();
  if (ends && !/^\d{4}-\d{2}-\d{2}$/.test(ends)) throw new Error('End date must be YYYY-MM-DD.');
  var cycle = d.cycle === undefined || d.cycle === null ? null : String(d.cycle).trim().toLowerCase();
  if (cycle === 'monthly') cycle = '';
  if (cycle && !/^yearly-(0[1-9]|1[0-2])$/.test(cycle)) throw new Error('Billing cycle must be monthly or yearly-MM.');
  var row = [op.id, name, amount, day, String(d.category || ''), String(d.sub || ''), account, logo,
             String(d.color || ''), String(d.rating || ''), d.paused ? 'yes' : '', String(d.skipped || ''), ends || '', cycle || ''];
  var sh = ensureSubsSheet_();
  var last = sh.getLastRow();
  if (last >= 2) {
    var ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(op.id)) {
      // an older app sends no ends / cycle: keep what the row already has
      var old = sh.getRange(i + 2, 13, 1, 2).getValues()[0];
      if (ends === null) row[12] = old[0] instanceof Date ? Utilities.formatDate(old[0], SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd') : String(old[0] || '');
      if (cycle === null) row[13] = String(old[1] || '');
      sh.getRange(i + 2, 1, 1, row.length).setValues([row]);
      return;
    }
  }
  sh.appendRow(row);
}

function deleteSub_(op) {
  var sh = SpreadsheetApp.getActive().getSheetByName(SUBS_SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === String(op.id)) sh.deleteRow(i + 2);
}

// ------------------------------------------------------------------ installment plans (script v13)
// "Installments" tab, made on the first save, one row per plan: ID | Entry ID | Label | Account | Principal | Months |
// Rate Type | Rate | Fee Type | Fee | Start | Monthly | Closed | Paid Off | Settle Fee %.  "Entry ID" is the original purchase (it stays
// on its month tab and the app counts it as 0); the app logs one normal entry per month (category Installments) with
// ids inst-<plan>-<n>, inst-<plan>-fee and inst-<plan>-payoff. Rate Type: blank = 0%, "flat" = % of the purchase per
// month, "annual" = yearly rate on the reducing balance. Fee Type: blank = amount, "pct" = % of the purchase.
// Monthly = the bank's stated monthly amount (blank = worked out). Closed = early payoff day, Paid Off = installments
// billed before it. Settle Fee % = early settlement fee on the principal still owed at payoff (blank = 5, 0 allowed).
// Pay Day (v14) = day of the month the installments are billed on (blank = the card's closing day, or the 1st).
// Start and Closed are written as text; a cell Sheets turned into a date anyway is read in the spreadsheet's own time
// zone (reading it as UTC moved 2027-01-01 00:00 Cairo time back to 2026-12).
// So the month tab's "Total Spent" matches the app, its B2 formula leaves out rows whose ID is on
// this tab (see excludeConverted_).

function readInstallments_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(INST_SHEET);
  var out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  var nc = Math.min(INST_HEADERS.length, sh.getMaxColumns());
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone() || Session.getScriptTimeZone();
  sh.getRange(2, 1, sh.getLastRow() - 1, nc).getValues().forEach(function (r) {
    var sf = r[14] === '' || r[14] === undefined || r[14] === null || !isFinite(Number(r[14])) ? 5 : Math.min(100, Math.max(0, Number(r[14])));
    var id = String(r[0]).trim();
    if (!id) return;
    var start = r[10] instanceof Date ? Utilities.formatDate(r[10], tz, 'yyyy-MM') : String(r[10] || '').trim();
    var closed = r[12] instanceof Date ? Utilities.formatDate(r[12], tz, 'yyyy-MM-dd') : String(r[12] || '').trim();
    var pd = Math.round(Number(r[15]) || 0);
    var rt = String(r[6] || '').trim().toLowerCase();
    out.push({ id: id, entryId: String(r[1] || '').trim(), label: String(r[2] || ''), account: String(r[3] || ''),
               principal: Number(r[4]) || 0, months: Math.round(Number(r[5]) || 0), rateType: rt === 'flat' || rt === 'annual' ? rt : '',
               rate: Number(r[7]) || 0, feeType: String(r[8] || '').trim().toLowerCase() === 'pct' ? 'pct' : '', fee: Number(r[9]) || 0,
               start: /^\d{4}-\d{2}$/.test(start) ? start : '', monthly: Number(r[11]) || 0,
               closed: /^\d{4}-\d{2}-\d{2}$/.test(closed) ? closed : '', paidOff: Math.round(Number(r[13]) || 0), settleFee: sf,
               payDay: pd >= 1 && pd <= 31 ? pd : 0 });
  });
  return out;
}

function ensureInstallmentsSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(INST_SHEET);
  if (sh) {   // a tab made before the Settle Fee % / Pay Day columns: add their header cells only
    if (sh.getMaxColumns() < INST_HEADERS.length) sh.insertColumnsAfter(sh.getMaxColumns(), INST_HEADERS.length - sh.getMaxColumns());
    for (var c = 15; c <= INST_HEADERS.length; c++) {
      if (!String(sh.getRange(1, c).getValue() || '').trim()) sh.getRange(1, c).setValue(INST_HEADERS[c - 1]).setFontWeight('bold');
    }
    return sh;
  }
  sh = ss.insertSheet(INST_SHEET);
  sh.getRange(1, 1, 1, INST_HEADERS.length).setValues([INST_HEADERS]).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.getRange(1, 2, sh.getMaxRows(), 1).setNumberFormat('@');    // entry ids stay text
  sh.getRange(1, 11, sh.getMaxRows(), 1).setNumberFormat('@');   // "2026-12" stays text, not a date
  sh.getRange(1, 13, sh.getMaxRows(), 1).setNumberFormat('@');
  return sh;
}

function saveInstallment_(op) {
  var d = op.data || {};
  var principal = Math.round(Number(d.principal) * 100) / 100;
  if (!(principal > 0)) throw new Error('Amount must be greater than zero.');
  var months = Math.round(Number(d.months));
  if (!(months >= 2 && months <= 120)) throw new Error('Months must be 2 to 120.');
  var rateType = String(d.rateType || '').trim().toLowerCase();
  if (rateType && rateType !== 'flat' && rateType !== 'annual') throw new Error('Interest type must be blank, flat or annual.');
  var rate = Number(d.rate) || 0;
  if (rate < 0 || rate > 100) throw new Error('Rate must be 0 to 100.');
  var feeType = String(d.feeType || '').trim().toLowerCase() === 'pct' ? 'pct' : '';
  var fee = Number(d.fee) || 0;
  if (fee < 0) throw new Error('Fee cannot be negative.');
  var start = String(d.start || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start)) throw new Error('First month must be YYYY-MM.');
  var closed = String(d.closed || '').trim();
  if (closed && !/^\d{4}-\d{2}-\d{2}$/.test(closed)) throw new Error('Payoff date must be YYYY-MM-DD.');
  var settleFee = d.settleFee === undefined || d.settleFee === null || d.settleFee === '' ? 5 : Number(d.settleFee);
  if (!isFinite(settleFee) || settleFee < 0 || settleFee > 100) throw new Error('Early settlement fee must be 0 to 100%.');
  var monthly = Math.round((Number(d.monthly) || 0) * 100) / 100;
  if (monthly < 0) throw new Error('Monthly amount cannot be negative.');
  var payDay = d.payDay === undefined || d.payDay === null || d.payDay === '' ? 0 : Math.round(Number(d.payDay));
  if (!isFinite(payDay) || payDay < 0 || payDay > 31) throw new Error('Payment day must be 1 to 31.');
  var account = resolveAccount_(d.account);
  var entryId = String(d.entryId || '').trim();
  var row = [op.id, entryId, String(d.label || '').replace(/\s+/g, ' ').trim().slice(0, 60), account, principal, months,
             rateType, rate || '', feeType, fee || '', start, monthly || '', closed, closed ? Math.max(0, Math.round(Number(d.paidOff) || 0)) : '', settleFee, payDay || ''];
  var sh = ensureInstallmentsSheet_();
  var last = sh.getLastRow();
  var done = false;
  if (last >= 2) {
    var ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(op.id)) { writeInstRow_(sh, i + 2, row); done = true; break; }
  }
  if (!done) writeInstRow_(sh, sh.getLastRow() + 1, row);
  if (entryId) { var loc = findById_(entryId); if (loc) excludeConverted_(loc.sheet); }
}

// One plan row. Entry ID, Start and Closed are forced to plain text first, so "2027-01" is never turned into a date
// (a row past the tab's first formatting, or a column someone reformatted, would otherwise coerce it).
function writeInstRow_(sh, r, row) {
  if (r > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), r - sh.getMaxRows());
  sh.getRange(r, 2).setNumberFormat('@');
  sh.getRange(r, 11).setNumberFormat('@');
  sh.getRange(r, 13).setNumberFormat('@');
  sh.getRange(r, 1, 1, row.length).setValues([row]);
}

function deleteInstallment_(op) {
  var sh = SpreadsheetApp.getActive().getSheetByName(INST_SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === String(op.id)) sh.deleteRow(i + 2);
}

// A month tab holding a converted purchase: its "Total Spent" (B2) leaves out Expense rows whose ID is on the
// Installments tab, so the sheet agrees with the app (the monthly installment rows count instead). The formula keeps
// whatever was there and only subtracts; it is added once per tab, and removing a plan needs no change (its ID is gone).
function convertedTerm_() {
  return "SUMPRODUCT((D" + FIRST_ROW + ":D=\"Expense\")*(G" + FIRST_ROW + ":G<>\"\")*ISNUMBER(MATCH(G" + FIRST_ROW + ":G," + INST_SHEET + "!$B$2:$B,0)),C" + FIRST_ROW + ":C)";
}
function excludeConverted_(ws) {
  var cell = ws.getRange('B2');
  var f = String(cell.getFormula() || '');
  if (!f || f.charAt(0) !== '=' || f.indexOf(INST_SHEET + '!') >= 0) return;   // a typed number, or already done
  cell.setFormula('=(' + f.slice(1) + ')-' + convertedTerm_());
}

// ------------------------------------------------------------------ synced preferences (script v12)
// Hidden "Prefs" tab, Key | Value (JSON). Only known keys are accepted; "ignoredSuggestions" is a list of short strings.
function readPrefs_() {
  var out = {};
  var sh = SpreadsheetApp.getActive().getSheetByName(PREFS_SHEET);
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) {
    var k = String(r[0] || '').trim();
    if (!PREF_KEYS[k]) return;
    try { out[k] = JSON.parse(String(r[1] || 'null')); } catch (e) { /* a hand-edited cell: ignore it */ }
  });
  return out;
}

function writeTextRow_(sh, r, row) {
  if (r > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), r - sh.getMaxRows());
  var textRow = row.map(function (v) { return v === null || v === undefined ? '' : String(v); });
  if (textRow.length > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), textRow.length - sh.getMaxColumns());
  var rng = sh.getRange(r, 1, 1, textRow.length);
  rng.setNumberFormat('@');
  rng.setValues([textRow]);
}

function setPref_(op) {
  var key = String(op.key || '').trim();
  if (!PREF_KEYS[key]) throw new Error('Unknown preference "' + key + '".');
  var v = op.value;
  if (key === 'ignoredSuggestions') {
    if (!Array.isArray(v)) throw new Error('ignoredSuggestions must be a list.');
    var seen = {};
    v = v.map(function (x) { return String(x).trim().slice(0, 80); }).filter(function (x) { if (!x || seen[x]) return false; seen[x] = true; return true; }).slice(-200);
  } else if (key === 'fuelVehicles') {
    if (!Array.isArray(v)) throw new Error('fuelVehicles must be a list.');
    var seenV = {};
    v = v.map(function (x) { return String(x).replace(/\s+/g, ' ').trim().slice(0, 30); }).filter(function (x) { var l = x.toLowerCase(); if (!x || seenV[l]) return false; seenV[l] = true; return true; }).slice(0, 8);
  } else if (key === 'schemaVersion') {
    var sv = Math.round(Number(v));
    if (!isFinite(sv) || sv < 1) throw new Error('schemaVersion must be a positive integer.');
    v = sv;
  } else if (key === 'billingCards' || key === 'recurringFeeTemplates') {
    if (!Array.isArray(v)) throw new Error(key + ' must be a list.');
  }
  var json = JSON.stringify(v);
  if ((key === 'billingCards' || key === 'recurringFeeTemplates') && json.length > 45000) {
    throw new Error(key + ' exceeds safe cell size.');
  }
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(PREFS_SHEET);
  if (!sh) {
    sh = ss.insertSheet(PREFS_SHEET);
    sh.getRange(1, 1, 1, 2).setValues([['Key', 'Value']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), 2).setNumberFormat('@');
    sh.hideSheet();
  }
  var last = sh.getLastRow();
  if (last >= 2) {
    var keys = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) if (String(keys[i][0]).trim() === key) { writeTextRow_(sh, i + 2, [key, json]); return; }
  }
  writeTextRow_(sh, Math.max(2, last + 1), [key, json]);
}

// ------------------------------------------------------------------ billing statements & ledger meta (script v20)

function fmtSheetMonth_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM');
  return String(v || '').trim();
}

function fmtSheetDay_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  return String(v || '').trim();
}

function sanitizeNoteText_(v) {
  var s = String(v === null || v === undefined ? '' : v);
  return /^[=+\-@\t\r]/.test(s) ? ' ' + s : s;
}

function parseBoolText_(v) {
  var s = String(v || '').trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === '1';
}

function parseOptionalIntText_(v) {
  var s = String(v === null || v === undefined ? '' : v).trim();
  if (s === '') return null;
  var n = Number(s);
  return isFinite(n) ? Math.round(n) : null;
}

function ensureBillingStatementsSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(BILLING_STMTS_SHEET);
  if (!sh) {
    sh = ss.insertSheet(BILLING_STMTS_SHEET);
    sh.getRange(1, 1, 1, BILLING_STMTS_HEADERS.length).setValues([BILLING_STMTS_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), BILLING_STMTS_HEADERS.length).setNumberFormat('@');
    sh.hideSheet();
  }
  return sh;
}

function readBillingStatements_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(BILLING_STMTS_SHEET);
  var out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone() || 'UTC';
  var nc = Math.min(BILLING_STMTS_HEADERS.length, sh.getMaxColumns());
  sh.getRange(2, 1, sh.getLastRow() - 1, nc).getValues().forEach(function (r) {
    var cardId = String(r[0] || '').trim();
    var key = fmtSheetMonth_(r[1], tz);
    if (!cardId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) return;
    out.push({
      cardId: cardId,
      key: key,
      effectivePayByDate: fmtSheetDay_(r[2], tz),
      bankTotalDue: parseOptionalIntText_(r[3]),
      locked: parseBoolText_(r[4]),
      needsReconciliation: parseBoolText_(r[5]),
      reconciledAt: String(r[6] || '').trim(),
      notes: String(r[7] || '')
    });
  });
  return out;
}

function saveBillingStatement_(op) {
  var d = op.data || {};
  var cardId = String(d.cardId || '').trim();
  var key = String(d.key || '').trim();
  if (!cardId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) throw new Error('Invalid billing statement cardId/key.');
  var bankDue = '';
  if (d.bankTotalDue !== null && d.bankTotalDue !== undefined && d.bankTotalDue !== '') {
    var n = Number(d.bankTotalDue);
    if (!isFinite(n)) throw new Error('bankTotalDue must be a finite integer or null.');
    bankDue = String(Math.round(n));
  }
  var row = [
    cardId,
    key,
    String(d.effectivePayByDate || '').trim(),
    bankDue,
    d.locked ? 'true' : 'false',
    d.needsReconciliation ? 'true' : 'false',
    String(d.reconciledAt || '').trim(),
    sanitizeNoteText_(d.notes)
  ];
  var sh = ensureBillingStatementsSheet_();
  var last = sh.getLastRow();
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone() || 'UTC';
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, 2).getValues();
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][0] || '').trim() === cardId && fmtSheetMonth_(vals[i][1], tz) === key) {
        writeTextRow_(sh, i + 2, row);
        return;
      }
    }
  }
  writeTextRow_(sh, Math.max(2, last + 1), row);
}

function deleteBillingStatement_(op) {
  var sh = SpreadsheetApp.getActive().getSheetByName(BILLING_STMTS_SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  var cardId = String(op.cardId || (op.data && op.data.cardId) || '').trim();
  var key = String(op.key || (op.data && op.data.key) || '').trim();
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone() || 'UTC';
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0] || '').trim() === cardId && fmtSheetMonth_(vals[i][1], tz) === key) {
      sh.deleteRow(i + 2);
    }
  }
}

function ensureBillingMetaSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(BILLING_META_SHEET);
  if (sh) {
    if (sh.getMaxColumns() < BILLING_META_HEADERS.length) {
      sh.insertColumnsAfter(sh.getMaxColumns(), BILLING_META_HEADERS.length - sh.getMaxColumns());
    }
    var head = sh.getRange(1, 1, 1, BILLING_META_HEADERS.length).getValues()[0];
    for (var c = 13; c < BILLING_META_HEADERS.length; c++) {
      if (!String(head[c] || '').trim()) {
        sh.getRange(1, c + 1).setValue(BILLING_META_HEADERS[c]).setFontWeight('bold');
        sh.getRange(1, c + 1, sh.getMaxRows(), 1).setNumberFormat('@');
      }
    }
    return sh;
  }
  sh = ss.insertSheet(BILLING_META_SHEET);
  sh.getRange(1, 1, 1, BILLING_META_HEADERS.length).setValues([BILLING_META_HEADERS]).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.getRange(1, 1, sh.getMaxRows(), BILLING_META_HEADERS.length).setNumberFormat('@');
  sh.hideSheet();
  return sh;
}

function readBillingLedgerMeta_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(BILLING_META_SHEET);
  var out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone() || 'UTC';
  var nc = Math.min(BILLING_META_HEADERS.length, sh.getMaxColumns());
  sh.getRange(2, 1, sh.getLastRow() - 1, nc).getValues().forEach(function (r) {
    var entryId = String(r[0] || '').trim();
    if (!entryId) return;
    out.push({
      entryId: entryId,
      cardId: String(r[1] || '').trim(),
      txType: String(r[2] || 'purchase').trim(),
      status: String(r[3] || 'confirmed').trim(),
      statementKey: fmtSheetMonth_(r[4], tz),
      transactionDate: fmtSheetDay_(r[5], tz),
      postingDate: fmtSheetDay_(r[6], tz),
      effectiveDate: fmtSheetDay_(r[7], tz),
      feeType: String(r[8] || '').trim(),
      linkedTxId: String(r[9] || '').trim(),
      needsReview: parseBoolText_(r[10]),
      manualStatementOverride: parseBoolText_(r[11]),
      notes: String(r[12] || ''),
      templateId: String(r[13] || '').trim()
    });
  });
  return out;
}

function billingMetaRow_(entryId, d) {
  return [
    String(entryId || '').trim(),
    String(d.cardId || '').trim(),
    String(d.txType || 'purchase').trim(),
    String(d.status || 'confirmed').trim(),
    String(d.statementKey || '').trim(),
    String(d.transactionDate || '').trim(),
    String(d.postingDate || '').trim(),
    String(d.effectiveDate || '').trim(),
    String(d.feeType || '').trim(),
    String(d.linkedTxId || '').trim(),
    d.needsReview ? 'true' : 'false',
    d.manualStatementOverride ? 'true' : 'false',
    sanitizeNoteText_(d.notes),
    String(d.templateId || '').trim()
  ];
}

function saveBillingLedgerMeta_(op) {
  var d = op.data || {};
  var entryId = String(op.id || d.entryId || '').trim();
  if (!entryId) throw new Error('entryId is required.');
  var row = billingMetaRow_(entryId, d);
  var sh = ensureBillingMetaSheet_();
  var last = sh.getLastRow();
  if (last >= 2) {
    var ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || '').trim() === entryId) {
        writeTextRow_(sh, i + 2, row);
        return;
      }
    }
  }
  writeTextRow_(sh, Math.max(2, last + 1), row);
}

function saveBillingLedgerMetaBatch_(op) {
  var items = Array.isArray(op.items) ? op.items : [];
  if (items.length > BILLING_META_BATCH_MAX) throw new Error('Batch exceeds ' + BILLING_META_BATCH_MAX + ' rows.');
  if (!items.length) return;
  var sh = ensureBillingMetaSheet_();
  var last = sh.getLastRow();
  var rowById = {};
  if (last >= 2) {
    var ids = sh.getRange(2, 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      var idVal = String(ids[i][0] || '').trim();
      if (idVal) rowById[idVal] = i + 2;
    }
  }
  var newRows = [];
  var newIndexById = {};
  items.forEach(function (item) {
    var entryId = String((item && item.entryId) || '').trim();
    if (!entryId) throw new Error('entryId is required.');
    var row = billingMetaRow_(entryId, item);
    if (rowById[entryId]) {
      writeTextRow_(sh, rowById[entryId], row);
    } else if (newIndexById[entryId] !== undefined) {
      newRows[newIndexById[entryId]] = row;
    } else {
      newIndexById[entryId] = newRows.length;
      newRows.push(row);
    }
  });
  if (newRows.length) {
    var startRow = Math.max(2, last + 1);
    var endRow = startRow + newRows.length - 1;
    if (endRow > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), endRow - sh.getMaxRows());
    if (BILLING_META_HEADERS.length > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), BILLING_META_HEADERS.length - sh.getMaxColumns());
    var rng = sh.getRange(startRow, 1, newRows.length, BILLING_META_HEADERS.length);
    rng.setNumberFormat('@');
    rng.setValues(newRows);
  }
}

function deleteBillingLedgerMeta_(op) {
  var sh = SpreadsheetApp.getActive().getSheetByName(BILLING_META_SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  var entryId = String(op.entryId || op.id || '').trim();
  if (!entryId) return;
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0] || '').trim() === entryId) sh.deleteRow(i + 2);
  }
}
