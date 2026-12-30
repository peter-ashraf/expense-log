import { uid } from './util.js';
import * as billing from './billing.js';

export const PROD_ORIGIN = 'https://cc-expenses.pages.dev';

export function isPreviewIsolatedEnv() {
  if (typeof globalThis !== 'undefined' && globalThis.__EL_PREVIEW_ISOLATED__ === true) {
    return true;
  }
  if (typeof location === 'undefined' || !location.hostname) {
    return false;
  }
  return location.origin !== PROD_ORIGIN;
}

export function isPreviewTestSheetAllowed(cfg) {
  if (!cfg || cfg.demo) return true;
  return Boolean(cfg.previewTestSheet === true && typeof cfg.url === 'string' && cfg.url.trim());
}

// Transport layer: real Apps Script endpoint, local in-browser demo server, or preview blocker.
export function makeTransport(cfg) {
  if (isPreviewIsolatedEnv() && !isPreviewTestSheetAllowed(cfg)) {
    return {
      async call() {
        throw new Error('Preview mode — Demo / Isolated data only. Remote Google Sheet sync is blocked in preview builds.');
      },
    };
  }
  return cfg.demo ? demoTransport(cfg) : remoteTransport(cfg);
}

function remoteTransport(cfg) {
  return {
    async call(action, body = {}, opts = {}) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 120000);
      if (opts.signal) opts.signal.addEventListener('abort', () => ctl.abort(), { once: true });   // the caller gave up on it (see store.unstick)
      try {
        // text/plain keeps this a "simple" request: no CORS preflight (Apps Script can't answer one).
        const res = await fetch(cfg.url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ ...(cfg.viewer ? { token: cfg.token } : { key: cfg.key }), action, ...body }),   // a viewer never holds the key
          redirect: 'follow',
          signal: ctl.signal,
        });
        if (!res.ok) throw new Error('Server responded ' + res.status);
        const json = await res.json();
        if (!json.ok) throw new Error(json.error || 'Server error');
        return json;
      } catch (e) {
        if (e.name === 'AbortError') throw new Error('Request timed out');
        throw e;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

// ------------------------------------------------------------------ demo server
const DEMO_KEY = 'el_demo_server';
const CATS = {
  Food: ['Groceries', 'Dining Out', 'Coffee'],
  Transport: ['Fuel', 'Taxi', 'Public Transit'],
  Bills: ['Mobile', 'Internet', 'Electricity', 'Water', 'Landline', 'Fees'],
  Shopping: ['Clothes', 'Electronics', 'Household'],
  Entertainment: ['Streaming', 'Cinema', 'Games'],
  Health: ['Doctor Visits', 'Pharmacy', 'Insurance', 'Gym'],
  Education: ['Courses', 'Books', 'Tuition'],
  Travel: ['Flights', 'Hotels', 'Tours', 'Transport'],
  Subscriptions: ['Netflix', 'Spotify', 'Youtube Premium', 'Claude AI', 'Other Services'],
  Installments: ['Installment', 'Fees & interest'],
  Miscellaneous: ['Other'],
};

function seed() {
  const card1 = billing.createCardConfig({
    id: 'demo-card-1',
    name: 'Platinum Card',
    accountName: 'Platinum Card',
    cutoffDay: 8,
    dueDay: 5,
    dueMonthOffset: 1,
    creditLimit: 7500000,
    minPaymentPercent: 5,
    monthlyInterestRate: 3.99,
    cashAdvanceMinMode: 'percent',
    paymentAllocationOrder: 'cashAdvanceFirst',
  });
  const card2 = billing.createCardConfig({
    id: 'demo-card-2',
    name: 'Rewards Visa',
    accountName: 'Rewards Visa',
    cutoffDay: 20,
    dueDay: 15,
    dueMonthOffset: 1,
    creditLimit: 4000000,
    minPaymentPercent: 5,
    monthlyInterestRate: 3.5,
  });
  const tplSms = {
    id: 'demo-tpl-sms',
    cardId: 'demo-card-1',
    name: 'SMS Alert Fee',
    feeType: 'smsAlert',
    type: 'smsAlert',
    amountPiasters: 1500,
    dayOfMonth: 8,
    enabled: true,
    note: 'Monthly SMS notification fee',
  };

  const today = billing.cairoTodayStr();
  const clamp = (d, lo, hi) => (d < lo ? lo : d > hi ? hi : d);

  const openKey = billing.statementFor(today, card1).key;
  const prevKey = billing.addMonthsKey(openKey, -1);
  const olderKey = billing.addMonthsKey(openKey, -2);
  const olderP = billing.statementPeriod(olderKey, card1);
  const prevP = billing.statementPeriod(prevKey, card1);
  const openP = billing.statementPeriod(openKey, card1);

  const c2OpenKey = billing.statementFor(today, card2).key;
  const c2OpenP = billing.statementPeriod(c2OpenKey, card2);

  const entries = [];
  const billingLedgerMeta = [];
  const add = (id, date, description, amount, type, category, sub, account, meta = null, extra = {}) => {
    entries.push({ id, date, description, amount, type, category, sub, account, ...extra });
    if (meta) {
      billingLedgerMeta.push({
        entryId: id,
        cardId: meta.cardId,
        txType: meta.txType || 'purchase',
        status: meta.status || 'confirmed',
        statementKey: meta.statementKey,
        transactionDate: meta.transactionDate || date,
        postingDate: meta.postingDate || '',
        effectiveDate: meta.effectiveDate || (meta.txType === 'payment' ? date : ''),
        feeType: meta.feeType || '',
        linkedTxId: meta.linkedTxId || '',
        needsReview: Boolean(meta.needsReview),
        manualStatementOverride: Boolean(meta.manualStatementOverride),
        notes: meta.notes || '',
        templateId: meta.templateId || '',
      });
    }
  };

  // Older cycle (locked & paid in full)
  const olderD1 = billing.shiftIsoDate(olderP.periodStart, 3);
  const olderD2 = billing.shiftIsoDate(olderP.periodStart, 10);
  const olderPayDate = billing.shiftIsoDate(olderP.periodEnd, 5);
  add('demo-old-1', olderD1, 'Supermarket run', 1850, 'Expense', 'Food', 'Groceries', 'Platinum Card', { cardId: card1.id, txType: 'purchase', statementKey: olderKey });
  add('demo-old-2', olderD2, 'Home internet', 940, 'Expense', 'Bills', 'Internet', 'Platinum Card', { cardId: card1.id, txType: 'purchase', statementKey: olderKey });
  add('demo-old-pay', olderPayDate, 'Card payment', 2790, 'Income', 'Income', 'Income', 'Platinum Card', { cardId: card1.id, txType: 'payment', statementKey: prevKey, effectiveDate: olderPayDate });

  // Previous closed cycle (partially paid — drives Card 1 "Due Next")
  const prevD1 = billing.shiftIsoDate(prevP.periodStart, 2);
  const prevD2 = billing.shiftIsoDate(prevP.periodStart, 9);
  const prevD3 = billing.shiftIsoDate(prevP.periodStart, 16);
  const prevFeeD = prevP.periodEnd;
  const prevPayDate = clamp(billing.shiftIsoDate(prevP.periodEnd, 3), openP.periodStart, today);
  add('demo-prev-1', prevD1, 'Monthly groceries', 2400, 'Expense', 'Food', 'Groceries', 'Platinum Card', { cardId: card1.id, txType: 'purchase', statementKey: prevKey });
  add('demo-prev-2', prevD2, 'Utility bill', 1150, 'Expense', 'Bills', 'Electricity', 'Platinum Card', { cardId: card1.id, txType: 'purchase', statementKey: prevKey });
  add('demo-prev-3', prevD3, 'Weekend dining', 612.4, 'Expense', 'Food', 'Dining Out', 'Platinum Card', { cardId: card1.id, txType: 'purchase', statementKey: prevKey });
  add('demo-prev-fee', prevFeeD, 'Stamp Duty', 25, 'Expense', 'Bills', 'Fees', 'Platinum Card', { cardId: card1.id, txType: 'fee', feeType: 'stampDuty', statementKey: prevKey });
  add('demo-prev-pay', prevPayDate, 'Card payment', 1500, 'Income', 'Income', 'Income', 'Platinum Card', { cardId: card1.id, txType: 'payment', statementKey: openKey, effectiveDate: prevPayDate });

  // Current open cycle (purchases, refund, needsReview credit, converted purchase + slice 1/6)
  const openD1 = clamp(billing.shiftIsoDate(openP.periodStart, 1), openP.periodStart, today);
  const openD2 = clamp(billing.shiftIsoDate(openP.periodStart, 3), openP.periodStart, today);
  const openD3 = clamp(billing.shiftIsoDate(openP.periodStart, 5), openP.periodStart, today);
  const openD4 = clamp(billing.shiftIsoDate(openP.periodStart, 6), openP.periodStart, today);
  const openD5 = clamp(billing.shiftIsoDate(openP.periodStart, 8), openP.periodStart, today);
  add('demo-open-1', openD1, 'Fuel station', 890, 'Expense', 'Transport', 'Fuel', 'Platinum Card', { cardId: card1.id, txType: 'purchase', statementKey: openKey });
  add('demo-open-2', openD2, 'Dinner with friends', 435, 'Expense', 'Food', 'Dining Out', 'Platinum Card', { cardId: card1.id, txType: 'purchase', statementKey: openKey });
  add('demo-open-3', openD3, 'Gym membership', 310, 'Expense', 'Health', 'Gym', 'Platinum Card', { cardId: card1.id, txType: 'purchase', statementKey: openKey });
  add('demo-open-4', openD4, 'Netflix', 149.99, 'Expense', 'Subscriptions', 'Netflix', 'Platinum Card', { cardId: card1.id, txType: 'purchase', statementKey: openKey });
  add('demo-open-ref', openD3, 'Merchant refund', 420, 'Income', 'Income', 'Income', 'Platinum Card', { cardId: card1.id, txType: 'refund', statementKey: openKey });
  add('demo-open-rev', openD5, 'Bank credit adjustment', 350, 'Income', 'Income', 'Income', 'Platinum Card', { cardId: card1.id, txType: 'refund', needsReview: true, statementKey: openKey });
  add('demo-epp-orig', openD1, 'Wireless Monitor', 6000, 'Expense', 'Shopping', 'Electronics', 'Platinum Card', { cardId: card1.id, txType: 'purchase', statementKey: openKey }, { seller: 'Tech Store' });
  const slice1Date = clamp(openP.periodEnd, openP.periodStart, today);
  add('inst-demo-plan-1-1', slice1Date, 'Wireless Monitor · 1/6', 1000, 'Expense', 'Installments', 'Installment', 'Platinum Card', { cardId: card1.id, txType: 'installment', statementKey: openKey });

  // Rewards Visa open cycle
  const c2D1 = c2OpenP.periodStart;
  const c2D2 = clamp(billing.shiftIsoDate(c2OpenP.periodStart, 3), c2OpenP.periodStart, today);
  add('demo-c2-1', c2D1, 'Clothing store', 1250, 'Expense', 'Shopping', 'Clothes', 'Rewards Visa', { cardId: card2.id, txType: 'purchase', statementKey: c2OpenKey });
  add('demo-c2-2', c2D2, 'Coffee & snacks', 540, 'Expense', 'Food', 'Coffee', 'Rewards Visa', { cardId: card2.id, txType: 'purchase', statementKey: c2OpenKey });

  // Cash entries
  add('demo-cash-1', today, 'Taxi', 95, 'Expense', 'Transport', 'Taxi', 'Cash');
  add('demo-cash-2', billing.shiftIsoDate(today, -1), 'Street food', 60, 'Expense', 'Food', 'Dining Out', 'Cash');

  const billingStatements = [
    {
      cardId: card1.id,
      key: olderKey,
      effectivePayByDate: olderP.dueDate,
      bankTotalDue: 279000,
      locked: true,
      needsReconciliation: false,
      reconciledAt: olderP.dueDate,
      notes: 'Reconciled demo statement',
    },
    {
      cardId: card1.id,
      key: prevKey,
      // Intentionally 1 day before nominal due date so effective vs nominal pay-by displays clearly
      effectivePayByDate: billing.shiftIsoDate(prevP.dueDate, -1),
      bankTotalDue: null,
      locked: false,
      needsReconciliation: false,
      reconciledAt: '',
      notes: 'Pay-by shifted earlier due to weekend/holiday',
    },
  ];

  const installments = [
    {
      id: 'demo-plan-1',
      entryId: 'demo-epp-orig',
      label: 'Wireless Monitor',
      account: 'Platinum Card',
      principal: 6000,
      months: 6,
      rateType: '',
      rate: 0,
      feeType: '',
      fee: 0,
      start: openKey,
      monthly: 1000,
      closed: '',
      paidOff: 0,
      settleFee: 5,
      payDay: 8,
    },
  ];

  const accounts = [
    { name: 'Platinum Card', type: 'card', limit: 25000, archived: false, closingDay: 8, creditLimit: 75000, dueDays: 28, last4: '4029', balanceAnchor: null, balanceAnchorDate: '' },
    { name: 'Rewards Visa', type: 'card', limit: 15000, archived: false, closingDay: 20, creditLimit: 40000, dueDays: 26, last4: '8812', balanceAnchor: null, balanceAnchorDate: '' },
    { name: 'Cash', type: 'cash', limit: 2000, archived: false },
  ];

  const subscriptions = [
    { id: 'demo-sub-nf', name: 'Netflix', amount: 149.99, day: 6, category: 'Subscriptions', sub: 'Netflix', account: 'Platinum Card', logo: 'netflix', color: '#E50914', rating: '', paused: false, skipped: '' },
    { id: 'demo-sub-sp', name: 'Spotify', amount: 99, day: 14, category: 'Subscriptions', sub: '', account: 'Platinum Card', logo: 'spotify', color: '#1DB954', rating: '🔥', paused: false, skipped: '' },
    { id: 'demo-sub-gym', name: 'Gym', amount: 310, day: 11, category: 'Health', sub: 'Gym', account: 'Platinum Card', logo: '', color: '#F97316', rating: '', paused: false, skipped: '' },
  ];

  const months = [...new Set(entries.map((x) => x.date.slice(0, 7)))].sort();
  return {
    firstStart: 150000,
    months,
    entries,
    accounts,
    subscriptions,
    installments,
    cats: JSON.parse(JSON.stringify(CATS)),
    prefs: {
      schemaVersion: 2,
      billingCards: [card1, card2],
      recurringFeeTemplates: [tplSms],
    },
    billingStatements,
    billingLedgerMeta,
  };
}

function demoTransport(cfg = {}) {
  const load = () => {
    try { const s = JSON.parse(localStorage.getItem(DEMO_KEY)); if (s) return s; } catch (e) { /* fallthrough */ }
    const s = seed();
    localStorage.setItem(DEMO_KEY, JSON.stringify(s));
    return s;
  };
  const payload = (s) => ({
    ok: true,
    categories: { order: Object.keys(s.cats || CATS), map: s.cats || CATS },
    accounts: s.accounts || [{ name: 'Credit Card', type: 'card', limit: 0, archived: false }],
    subscriptions: s.subscriptions || [],
    installments: s.installments || [],
    prefs: s.prefs || {},
    schemaVersion: Number(s.prefs && s.prefs.schemaVersion) || 1,
    billingStatements: s.billingStatements || [],
    billingLedgerMeta: s.billingLedgerMeta || [],
    // like the real server, a blank account means the default (first) account
    entries: s.entries.map((x) => ({ ...x, account: x.account || (s.accounts || [{ name: 'Credit Card' }])[0].name })),
    firstStart: s.firstStart,
    months: s.months.slice().sort(),
    serverTime: Date.now(),
    scriptVersion: 1e9,   // the demo never needs a script update
  });
  const normalizeBankDue = (v) => {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new Error('bankTotalDue must be a finite integer or null.');
    return Math.round(n);
  };
  const upsertMeta = (s, item) => {
    if (!item || !item.entryId) throw new Error('entryId is required.');
    s.billingLedgerMeta = s.billingLedgerMeta || [];
    const entryId = String(item.entryId).trim();
    const row = {
      entryId,
      cardId: String(item.cardId || '').trim(),
      txType: String(item.txType || 'purchase').trim(),
      status: String(item.status || 'confirmed').trim(),
      statementKey: String(item.statementKey || '').trim(),
      transactionDate: String(item.transactionDate || '').trim(),
      postingDate: String(item.postingDate || '').trim(),
      effectiveDate: String(item.effectiveDate || '').trim(),
      feeType: String(item.feeType || '').trim(),
      linkedTxId: String(item.linkedTxId || '').trim(),
      needsReview: Boolean(item.needsReview),
      manualStatementOverride: Boolean(item.manualStatementOverride),
      notes: String(item.notes || ''),
      templateId: String(item.templateId || '').trim(),
    };
    const idx = s.billingLedgerMeta.findIndex((x) => String(x.entryId) === entryId);
    if (idx >= 0) s.billingLedgerMeta[idx] = row;
    else s.billingLedgerMeta.push(row);
  };
  return {
    async call(action, body = {}) {
      await new Promise((r) => setTimeout(r, 350));
      if (localStorage.getItem('el_demo_offline') === '1') throw new Error('Network request failed');
      const s = load();
      const applied = [];
      const rejected = [];
      // view-only links, like the real script: a token can only view
      if (cfg.viewer) {
        const vw = action === 'view' && (s.viewers || []).find((x) => x.token === cfg.token && !x.revoked);
        if (!vw) throw new Error('Unauthorized');
        vw.lastOpened = new Date().toISOString();
        localStorage.setItem(DEMO_KEY, JSON.stringify(s));
        return { ...payload(s), viewer: { name: vw.name, note: vw.note } };
      }
      if (action === 'view') throw new Error('Unauthorized');
      if (action === 'shareCreate') {
        const name = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
        if (!name) throw new Error('Name cannot be empty.');
        const vw = { token: uid() + uid(), name, note: String(body.note || '').replace(/\s+/g, ' ').trim().slice(0, 140), created: new Date().toISOString(), lastOpened: '', revoked: false };
        (s.viewers = s.viewers || []).push(vw);
        localStorage.setItem(DEMO_KEY, JSON.stringify(s));
        return { ok: true, token: vw.token, name: vw.name, note: vw.note };
      }
      if (action === 'shareList') return { ok: true, viewers: (s.viewers || []).filter((x) => !x.revoked).map(({ revoked, ...x }) => x) };
      if (action === 'shareRevoke') {
        const hit = (s.viewers || []).filter((x) => x.token === body.token && !x.revoked);
        hit.forEach((x) => { x.revoked = true; });
        localStorage.setItem(DEMO_KEY, JSON.stringify(s));
        return { ok: true, revoked: hit.length };
      }
      if (action === 'selfUpdate') return { ok: true, updated: false, version: 1e9 };
      if (action === 'push') {
        const sheetSchemaVersion = Number(s.prefs && s.prefs.schemaVersion) || 1;
        const rawClientVer = body.clientSchemaVersion;
        const clientVer = rawClientVer === undefined || rawClientVer === null || rawClientVer === '' ? 1 : Number(rawClientVer);
        if (!Number.isFinite(clientVer) || clientVer < sheetSchemaVersion) {
          throw new Error(`SCHEMA_VERSION_MISMATCH: sheet is v${sheetSchemaVersion}, client is v${clientVer}`);
        }
        if (!s.cats) s.cats = JSON.parse(JSON.stringify(CATS));
        for (const op of body.ops || []) {
          try {
            if (op.type === 'addCategory') {
              if (!op.name || !op.name.trim()) throw new Error('Name cannot be empty.');
              if (!Object.keys(s.cats).some((k) => k.toLowerCase() === op.name.toLowerCase())) s.cats[op.name] = [];
            } else if (op.type === 'addSub') {
              if (!s.cats[op.category]) throw new Error('Unknown category "' + op.category + '".');
              if (!s.cats[op.category].some((k) => k.toLowerCase() === op.name.toLowerCase())) s.cats[op.category].push(op.name);
            } else if (op.type === 'addAccount') {
              const nm = String(op.name || '').replace(/\s+/g, ' ').trim();
              if (!nm) throw new Error('Name cannot be empty.');
              if (!s.accounts) s.accounts = [{ name: 'Credit Card', type: 'card', limit: 0, archived: false }];
              if (!s.accounts.some((a) => a.name.toLowerCase() === nm.toLowerCase())) s.accounts.push({ name: nm, type: op.accType === 'cash' ? 'cash' : 'card', limit: Number(op.limit) > 0 ? Number(op.limit) : 0, archived: false });
            } else if (op.type === 'updateAccount') {
              const a = (s.accounts || []).find((x) => x.name.toLowerCase() === String(op.name).toLowerCase());
              if (!a) throw new Error('Unknown account "' + op.name + '".');
              if (op.limit !== undefined) a.limit = Number(op.limit) > 0 ? Number(op.limit) : 0;
              if (op.archived !== undefined) { if (a === s.accounts[0] && op.archived) throw new Error('The main account cannot be archived.'); a.archived = !!op.archived; }
              if (op.accType !== undefined) a.type = op.accType === 'cash' ? 'cash' : 'card';
              if (op.closingDay !== undefined) {
                const cd = Math.round(Number(op.closingDay) || 0);
                if (op.closingDay !== '' && op.closingDay !== 0 && op.closingDay !== null && !(cd >= 1 && cd <= 31)) throw new Error('Closing day must be 1 to 31.');
                a.closingDay = cd >= 1 && cd <= 31 ? cd : 0;
              }
              if (op.last4 !== undefined) {
                const l4 = String(op.last4 == null ? '' : op.last4).trim();
                if (l4 && !/^\d{4}$/.test(l4)) throw new Error('Card last 4 digits must be exactly 4 digits.');
                a.last4 = l4;
              }
              if (op.creditLimit !== undefined) {
                const cl = Number(op.creditLimit) || 0;
                if (cl < 0) throw new Error('Credit limit cannot be negative.');
                a.creditLimit = cl > 0 ? Math.round(cl * 100) / 100 : 0;
              }
              if (op.dueDays !== undefined) {
                const dd = Math.round(Number(op.dueDays) || 0);
                if (op.dueDays !== '' && op.dueDays !== 0 && op.dueDays !== null && !(dd >= 1 && dd <= 60)) throw new Error('Payment due must be 1 to 60 days after closing.');
                a.dueDays = dd >= 1 && dd <= 60 ? dd : 0;
              }
              if (op.balanceAnchor !== undefined || op.balanceAnchorDate !== undefined) {
                const ba = op.balanceAnchor, bd = String(op.balanceAnchorDate == null ? '' : op.balanceAnchorDate).trim();
                const clear = ba === '' || ba === null;
                if (!clear && !isFinite(Number(ba))) throw new Error('Bank outstanding must be a number.');
                if (!clear && !/^\d{4}-\d{2}-\d{2}$/.test(bd)) throw new Error('Bank outstanding needs an "as of" date (YYYY-MM-DD).');
                a.balanceAnchor = clear ? null : Math.round(Number(ba) * 100) / 100;
                a.balanceAnchorDate = clear ? '' : bd;
              }
            } else if (op.type === 'saveInstallment') {
              const d = op.data || {};
              if (!(Number(d.principal) > 0)) throw new Error('Amount must be greater than zero.');
              if (!(Number(d.months) >= 2 && Number(d.months) <= 120)) throw new Error('Months must be 2 to 120.');
              if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(d.start || ''))) throw new Error('First month must be YYYY-MM.');
              const pd = d.payDay === undefined || d.payDay === null || d.payDay === '' ? 0 : Math.round(Number(d.payDay));
              if (!(pd >= 0 && pd <= 31)) throw new Error('Payment day must be 1 to 31.');
              const accs = s.accounts || [{ name: 'Credit Card' }];
              const acc = d.account ? accs.find((a) => a.name.toLowerCase() === String(d.account).toLowerCase()) : accs[0];
              if (!acc) throw new Error('Unknown account "' + d.account + '".');
              const row = { id: op.id, ...d, account: acc.name, payDay: pd };
              s.installments = s.installments || [];
              const i = s.installments.findIndex((x) => x.id === op.id);
              if (i >= 0) s.installments[i] = row; else s.installments.push(row);
            } else if (op.type === 'deleteInstallment') {
              s.installments = (s.installments || []).filter((x) => x.id !== op.id);
            } else if (op.type === 'deleteAccount') {
              const accs = s.accounts || [];
              const i = accs.findIndex((x) => x.name.toLowerCase() === String(op.name).toLowerCase());
              if (i === 0) throw new Error('The main account cannot be removed.');
              if (i > 0) {
                const k = accs[i].name.toLowerCase();
                if (s.entries.some((e) => String(e.account || '').toLowerCase() === k) || (s.subscriptions || []).some((x) => String(x.account).toLowerCase() === k) || (s.installments || []).some((x) => String(x.account).toLowerCase() === k)) throw new Error('"' + op.name + '" still has entries. Move them to another account first.');
                accs.splice(i, 1);
              }
            } else if (op.type === 'saveSubscription') {
              const d = op.data || {};
              const nm = String(d.name || '').replace(/\s+/g, ' ').trim();
              if (!nm) throw new Error('Name cannot be empty.');
              if (!(Number(d.amount) > 0)) throw new Error('Amount must be greater than zero.');
              if (!(Number(d.day) >= 1 && Number(d.day) <= 31)) throw new Error('Renewal day must be 1 to 31.');
              const accs = s.accounts || [{ name: 'Credit Card' }];
              const acc = d.account ? accs.find((a) => a.name.toLowerCase() === String(d.account).toLowerCase()) : accs[0];
              if (!acc) throw new Error('Unknown account "' + d.account + '".');
              const row = { id: op.id, ...d, name: nm, amount: Number(d.amount), day: Math.round(Number(d.day)), account: acc.name, paused: !!d.paused };
              s.subscriptions = s.subscriptions || [];
              const i = s.subscriptions.findIndex((x) => x.id === op.id);
              if (i >= 0) s.subscriptions[i] = row; else s.subscriptions.push(row);
            } else if (op.type === 'setPref') {
              if (op.key === 'schemaVersion') {
                const sv = Math.round(Number(op.value));
                if (!Number.isFinite(sv) || sv < 1) throw new Error('schemaVersion must be a positive integer.');
                s.prefs = { ...(s.prefs || {}), schemaVersion: sv };
              } else if (op.key === 'billingCards' || op.key === 'recurringFeeTemplates') {
                if (!Array.isArray(op.value)) throw new Error(op.key + ' must be a list.');
                const json = JSON.stringify(op.value);
                if (json.length > 45000) throw new Error(op.key + ' exceeds safe cell size.');
                s.prefs = { ...(s.prefs || {}), [op.key]: JSON.parse(json) };
              } else if (op.key === 'ignoredSuggestions' || op.key === 'fuelVehicles') {
                if (!Array.isArray(op.value)) throw new Error('Unknown preference.');
                const list = [...new Set(op.value.map((x) => String(x).replace(/\s+/g, ' ').trim()).filter(Boolean))];
                s.prefs = { ...(s.prefs || {}), [op.key]: op.key === 'fuelVehicles' ? list.slice(0, 8) : list.slice(-200) };
              } else {
                throw new Error('Unknown preference.');
              }
            } else if (op.type === 'saveBillingStatement') {
              const d = op.data || {};
              const cardId = String(d.cardId || '').trim();
              const key = String(d.key || '').trim();
              if (!cardId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) throw new Error('Invalid billing statement cardId/key.');
              const row = {
                cardId,
                key,
                effectivePayByDate: String(d.effectivePayByDate || '').trim(),
                bankTotalDue: normalizeBankDue(d.bankTotalDue),
                locked: Boolean(d.locked),
                needsReconciliation: Boolean(d.needsReconciliation),
                reconciledAt: String(d.reconciledAt || '').trim(),
                notes: String(d.notes || ''),
              };
              s.billingStatements = s.billingStatements || [];
              const idx = s.billingStatements.findIndex((x) => x.cardId === cardId && x.key === key);
              if (idx >= 0) s.billingStatements[idx] = row; else s.billingStatements.push(row);
            } else if (op.type === 'deleteBillingStatement') {
              const cardId = String(op.cardId || (op.data && op.data.cardId) || '').trim();
              const key = String(op.key || (op.data && op.data.key) || '').trim();
              s.billingStatements = (s.billingStatements || []).filter((x) => !(x.cardId === cardId && x.key === key));
            } else if (op.type === 'saveBillingLedgerMeta') {
              upsertMeta(s, { entryId: op.id, ...(op.data || {}) });
            } else if (op.type === 'saveBillingLedgerMetaBatch') {
              const items = Array.isArray(op.items) ? op.items : [];
              if (items.length > 200) throw new Error('Batch exceeds 200 rows.');
              for (const item of items) upsertMeta(s, item);
            } else if (op.type === 'deleteBillingLedgerMeta') {
              const entryId = String(op.entryId || op.id || '').trim();
              s.billingLedgerMeta = (s.billingLedgerMeta || []).filter((x) => String(x.entryId) !== entryId);
            } else if (op.type === 'deleteSubscription') {
              s.subscriptions = (s.subscriptions || []).filter((x) => x.id !== op.id);
            } else if (op.type === 'delete') {
              s.entries = s.entries.filter((x) => x.id !== op.id);
            } else {
              const d = op.data;
              if (!(Number(d.amount) > 0)) throw new Error('Amount must be greater than zero.');
              const accs = s.accounts || [{ name: 'Credit Card' }];
              const acc = d.account ? accs.find((a) => a.name.toLowerCase() === String(d.account).toLowerCase()) : accs[0];
              if (!acc) throw new Error('Unknown account "' + d.account + '".');
              const row = { id: op.id, date: d.date, description: d.description || '', amount: Number(d.amount), type: d.type, category: d.category, sub: d.sub, account: acc.name, seller: d.seller || '', location: d.location || '' };
              const i = s.entries.findIndex((x) => x.id === op.id);
              if (i >= 0) s.entries[i] = row; else s.entries.push(row);
              const k = row.date.slice(0, 7);
              if (!s.months.includes(k)) s.months.push(k);
            }
            applied.push(op.opId);
          } catch (err) {
            rejected.push({ opId: op.opId, error: err.message });
          }
        }
        localStorage.setItem(DEMO_KEY, JSON.stringify(s));
      }
      return { ...payload(s), applied, rejected };
    },
  };
}
