// Pure credit-card billing cycle, statement, payment allocation, fee, cash-advance, and EPP domain engine.
// Strict constraints: zero imports, zero external globals, zero mutable module-level state.
// All monetary values are integer piasters (minor units). Dates are timezone-free YYYY-MM-DD strings.

// ---- Money & precision helpers -------------------------------------------------------------------------

export function toPiasters(amount) {
  if (amount == null || amount === '') return 0;
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount) || amount === 0) return 0;
    const neg = amount < 0;
    const abs = Math.abs(amount);
    const rawNum = abs.toString();
    const s = /e/i.test(rawNum) ? abs.toFixed(8) : rawNum;
    const out = parseUnsignedDecimalToPiasters(s);
    const res = neg ? -out : out;
    return res === 0 ? 0 : res;
  }
  const raw = String(amount).replace(/[,\s_]/g, '').trim();
  if (!raw) return 0;
  if (!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(raw)) {
    const n = Number(raw);
    return Number.isFinite(n) ? toPiasters(n) : 0;
  }
  if (/e/i.test(raw)) {
    const n = Number(raw);
    return Number.isFinite(n) ? toPiasters(n) : 0;
  }
  const neg = raw.startsWith('-');
  const unsigned = raw.replace(/^[-+]/, '');
  const out = parseUnsignedDecimalToPiasters(unsigned);
  const res = neg ? -out : out;
  return res === 0 ? 0 : res;
}

function parseUnsignedDecimalToPiasters(s) {
  const parts = s.split('.');
  const whole = (parts[0] || '0').replace(/^0+(?=\d)/, '') || '0';
  const frac = parts[1] || '';
  const f1 = frac[0] || '0';
  const f2 = frac[1] || '0';
  const f3 = frac[2] || '0';
  let p = Number(whole) * 100 + Number(f1) * 10 + Number(f2);
  if (Number(f3) >= 5) p += 1;
  return Number.isSafeInteger(p) ? p : Math.round(p);
}

export function fromPiasters(piasters) {
  const n = Math.round(Number(piasters) || 0);
  if (!Number.isFinite(n) || n === 0) return 0;
  const out = Number((n / 100).toFixed(2));
  return out === 0 ? 0 : out;
}

export function formatPiasters(piasters, currency = '') {
  const n = Math.round(Number(piasters) || 0);
  const neg = n < 0;
  const abs = Math.abs(n);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = String(abs % 100).padStart(2, '0');
  const body = `${neg && abs > 0 ? '-' : ''}${whole}.${frac}`;
  return currency ? `${currency} ${body}` : body;
}

// Internal/unexported exact rational representation of percent / 100 using BigInt.
function scalePercentToInt(pct) {
  const n = Number(pct);
  if (!Number.isFinite(n) || n <= 0) return { num: 0n, den: 100n };
  const s = n.toString();
  let dec;
  if (/e/i.test(s)) {
    dec = n.toFixed(10).replace(/0+$/, '').replace(/\.$/, '');
    if (/e/i.test(dec)) return { num: 0n, den: 100n };
  } else {
    dec = s;
  }
  const neg = dec.startsWith('-');
  if (neg) return { num: 0n, den: 100n };
  const dot = dec.indexOf('.');
  if (dot < 0) return { num: BigInt(dec), den: 100n };
  const scale = dec.length - dot - 1;
  const digits = dec.slice(0, dot) + dec.slice(dot + 1);
  return { num: BigInt(digits || '0'), den: 100n * (10n ** BigInt(scale)) };
}

export function floorToPiaster(amountPiasters, percent) {
  const amt = Math.trunc(Number(amountPiasters) || 0);
  const pct = Number(percent);
  if (!Number.isFinite(amt) || amt <= 0 || !Number.isFinite(pct) || pct <= 0) return 0;
  const { num, den } = scalePercentToInt(pct);
  if (num <= 0n) return 0;
  return Number((BigInt(amt) * num) / den);
}

function roundHalfUpPercentPiasters(amountPiasters, percent) {
  const amt = Math.trunc(Number(amountPiasters) || 0);
  const pct = Number(percent);
  if (!Number.isFinite(amt) || amt <= 0 || !Number.isFinite(pct) || pct <= 0) return 0;
  const { num, den } = scalePercentToInt(pct);
  if (num <= 0n) return 0;
  return Number(((BigInt(amt) * num * 2n) + den) / (den * 2n));
}

function roundHalfUpRatio(amountPiasters, num, den) {
  const amt = Math.trunc(Number(amountPiasters) || 0);
  if (!Number.isFinite(amt) || amt <= 0 || num <= 0n || den <= 0n) return 0;
  return Number(((BigInt(amt) * num * 2n) + den) / (den * 2n));
}

// ---- Cairo & ISO date helpers --------------------------------------------------------------------------

const pad2 = (n) => String(n).padStart(2, '0');

export function cairoTodayStr(input) {
  let d;
  if (input == null || input === '') {
    d = new Date();
  } else {
    d = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(d.getTime())) d = new Date();
  }
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const pts = fmt.formatToParts(d);
  const y = pts.find((p) => p.type === 'year').value;
  const m = pts.find((p) => p.type === 'month').value;
  const day = pts.find((p) => p.type === 'day').value;
  return `${y}-${m}-${day}`;
}

export function isValidIsoDate(s) {
  if (typeof s !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = +m[1];
  const mo = +m[2];
  const d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function isValidStatementKey(k) {
  return typeof k === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(k);
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
}

export function addMonthsKey(key, delta) {
  if (!isValidStatementKey(key)) throw new Error(`Invalid statement key: ${key}`);
  const [y, m] = key.split('-').map(Number);
  const total = y * 12 + (m - 1) + Math.trunc(Number(delta) || 0);
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  return `${ny}-${pad2(nm)}`;
}

export function monthsDiff(fromKey, toKey) {
  const [y1, m1] = String(fromKey).split('-').map(Number);
  const [y2, m2] = String(toKey).split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

export function clampDayDate(key, day) {
  const [y, m] = key.split('-').map(Number);
  const d = Math.min(Math.max(1, Math.trunc(Number(day) || 1)), daysInMonth(y, m));
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

export function shiftIsoDate(dateStr, days) {
  if (!isValidIsoDate(dateStr)) throw new Error(`Invalid ISO date: ${dateStr}`);
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Math.trunc(Number(days) || 0)));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function daysBetweenIso(a, b) {
  if (!isValidIsoDate(a) || !isValidIsoDate(b)) return 0;
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, dbDay] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, dbDay) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

// ---- Multi-card configuration --------------------------------------------------------------------------

export const DEFAULT_CARD_CONFIG = Object.freeze({
  creditLimit: null,
  deductUnpostedEppFromLimit: true,
  cutoffDay: 8,
  dueDay: 5,
  dueMonthOffset: 1,
  minPaymentPercent: 5,
  cashAdvanceMinMode: 'percent',
  paymentAllocationOrder: 'cashAdvanceFirst',
  monthlyInterestRate: 3.99,
  cashAdvanceFeePercent: 4,
  cashAdvanceFeeMin: 4000,
  eppMinAmount: 50000,
  eppMinMonths: 3,
  eppMaxMonths: 60,
  eppFirstInstallmentOffsetMonths: 1,
  eppEarlySettlementFeePercent: 5,
  seedStatementKey: null,
  seedDate: null,
  seedDueDate: null,
  seedEffectivePayByDate: null,
  seedMinimumDue: null,
  openingBalanceSeed: 0,
});

export const VALID_CASH_ADVANCE_MIN_MODES = Object.freeze(['percent', 'full']);
export const VALID_ALLOCATION_ORDERS = Object.freeze(['cashAdvanceFirst', 'lowestRateFirst', 'proportional']);
export const TX_TYPES = Object.freeze(['purchase', 'refund', 'fee', 'interest', 'payment', 'installment', 'cashAdvance']);

export const FEE_TYPES = Object.freeze([
  { id: 'interest', label: 'Interest charged' },
  { id: 'latePayment', label: 'Late payment fee' },
  { id: 'overLimit', label: 'Over-limit fee' },
  { id: 'annualFee', label: 'Annual / renewal fee' },
  { id: 'fxFee', label: 'FX fee' },
  { id: 'solidarityInsurance', label: 'Solidarity insurance' },
  { id: 'stampDuty', label: 'Stamp duty' },
  { id: 'statementFee', label: 'Statement / SMS fee' },
  { id: 'cashAdvanceFee', label: 'Cash-advance fee' },
  { id: 'eppFee', label: 'EPP fee / interest' },
  { id: 'eppEarlySettlementFee', label: 'EPP early-settlement fee' },
  { id: 'other', label: 'Other fee' },
]);

function optionalNonNegInt(val, field) {
  if (val === '' || val === null || val === undefined) return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${field} must be a non-negative finite number.`);
  const out = Math.round(n);
  return out === 0 ? 0 : out;
}

function requiredFiniteNumber(val, field, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new Error(`${field} must be a number between ${min} and ${max}.`);
  }
  return n === 0 ? 0 : n;
}

function requiredIntInRange(val, field, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${field} must be an integer between ${min} and ${max}.`);
  }
  return n;
}

function optionalIsoDate(val, field) {
  if (val === '' || val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!isValidIsoDate(s)) throw new Error(`${field} must be YYYY-MM-DD.`);
  return s;
}

function optionalStatementKey(val, field) {
  if (val === '' || val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!isValidStatementKey(s)) throw new Error(`${field} must be YYYY-MM.`);
  return s;
}

function makeCardId(seedText) {
  const slug = String(seedText || 'card')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20) || 'card';
  const rand = (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function')
    ? globalThis.crypto.randomUUID().slice(0, 8)
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return `card-${slug}-${rand}`;
}

export function createCardConfig(input = {}) {
  const name = String(input.name ?? input.accountName ?? 'Credit Card').trim() || 'Credit Card';
  const accountName = String(input.accountName ?? name).trim() || name;
  const id = input.id != null && String(input.id).trim() !== '' ? String(input.id).trim() : makeCardId(accountName);

  const cutoffDay = input.cutoffDay === undefined ? DEFAULT_CARD_CONFIG.cutoffDay : requiredIntInRange(input.cutoffDay, 'cutoffDay', 1, 31);
  const dueDay = input.dueDay === undefined ? DEFAULT_CARD_CONFIG.dueDay : requiredIntInRange(input.dueDay, 'dueDay', 1, 31);
  const dueMonthOffset = input.dueMonthOffset === undefined ? DEFAULT_CARD_CONFIG.dueMonthOffset : requiredIntInRange(input.dueMonthOffset, 'dueMonthOffset', 0, 3);
  const minPaymentPercent = input.minPaymentPercent === undefined ? DEFAULT_CARD_CONFIG.minPaymentPercent : requiredFiniteNumber(input.minPaymentPercent, 'minPaymentPercent', 0, 100);
  const monthlyInterestRate = input.monthlyInterestRate === undefined ? DEFAULT_CARD_CONFIG.monthlyInterestRate : requiredFiniteNumber(input.monthlyInterestRate, 'monthlyInterestRate', 0, 100);
  const cashAdvanceFeePercent = input.cashAdvanceFeePercent === undefined ? DEFAULT_CARD_CONFIG.cashAdvanceFeePercent : requiredFiniteNumber(input.cashAdvanceFeePercent, 'cashAdvanceFeePercent', 0, 100);
  const cashAdvanceFeeMin = input.cashAdvanceFeeMin === undefined ? DEFAULT_CARD_CONFIG.cashAdvanceFeeMin : (optionalNonNegInt(input.cashAdvanceFeeMin, 'cashAdvanceFeeMin') ?? 0);
  const eppMinAmount = input.eppMinAmount === undefined ? DEFAULT_CARD_CONFIG.eppMinAmount : (optionalNonNegInt(input.eppMinAmount, 'eppMinAmount') ?? 0);
  const eppMinMonths = input.eppMinMonths === undefined ? DEFAULT_CARD_CONFIG.eppMinMonths : requiredIntInRange(input.eppMinMonths, 'eppMinMonths', 1, 120);
  const eppMaxMonths = input.eppMaxMonths === undefined ? DEFAULT_CARD_CONFIG.eppMaxMonths : requiredIntInRange(input.eppMaxMonths, 'eppMaxMonths', 1, 120);
  if (eppMaxMonths < eppMinMonths) throw new Error('eppMaxMonths must be >= eppMinMonths.');
  const eppFirstInstallmentOffsetMonths = input.eppFirstInstallmentOffsetMonths === undefined
    ? DEFAULT_CARD_CONFIG.eppFirstInstallmentOffsetMonths
    : requiredIntInRange(input.eppFirstInstallmentOffsetMonths, 'eppFirstInstallmentOffsetMonths', 0, 12);
  const eppEarlySettlementFeePercent = input.eppEarlySettlementFeePercent === undefined
    ? DEFAULT_CARD_CONFIG.eppEarlySettlementFeePercent
    : requiredFiniteNumber(input.eppEarlySettlementFeePercent, 'eppEarlySettlementFeePercent', 0, 100);

  const cashAdvanceMinMode = input.cashAdvanceMinMode === undefined ? DEFAULT_CARD_CONFIG.cashAdvanceMinMode : String(input.cashAdvanceMinMode);
  if (!VALID_CASH_ADVANCE_MIN_MODES.includes(cashAdvanceMinMode)) {
    throw new Error(`cashAdvanceMinMode must be one of: ${VALID_CASH_ADVANCE_MIN_MODES.join(', ')}`);
  }
  const paymentAllocationOrder = input.paymentAllocationOrder === undefined ? DEFAULT_CARD_CONFIG.paymentAllocationOrder : String(input.paymentAllocationOrder);
  if (!VALID_ALLOCATION_ORDERS.includes(paymentAllocationOrder)) {
    throw new Error(`paymentAllocationOrder must be one of: ${VALID_ALLOCATION_ORDERS.join(', ')}`);
  }

  let openingBalanceSeed = 0;
  if (input.openingBalanceSeed !== undefined && input.openingBalanceSeed !== '' && input.openingBalanceSeed !== null) {
    const ob = Number(input.openingBalanceSeed);
    if (!Number.isFinite(ob)) throw new Error('openingBalanceSeed must be a finite integer.');
    openingBalanceSeed = Math.round(ob) === 0 ? 0 : Math.round(ob);
  }

  return {
    id,
    name,
    accountName,
    creditLimit: input.creditLimit === undefined ? DEFAULT_CARD_CONFIG.creditLimit : optionalNonNegInt(input.creditLimit, 'creditLimit'),
    deductUnpostedEppFromLimit: input.deductUnpostedEppFromLimit === undefined ? DEFAULT_CARD_CONFIG.deductUnpostedEppFromLimit : Boolean(input.deductUnpostedEppFromLimit),
    cutoffDay,
    dueDay,
    dueMonthOffset,
    minPaymentPercent,
    cashAdvanceMinMode,
    paymentAllocationOrder,
    monthlyInterestRate,
    cashAdvanceFeePercent,
    cashAdvanceFeeMin,
    eppMinAmount,
    eppMinMonths,
    eppMaxMonths,
    eppFirstInstallmentOffsetMonths,
    eppEarlySettlementFeePercent,
    seedStatementKey: optionalStatementKey(input.seedStatementKey, 'seedStatementKey'),
    seedDate: optionalIsoDate(input.seedDate, 'seedDate'),
    seedDueDate: optionalIsoDate(input.seedDueDate, 'seedDueDate'),
    seedEffectivePayByDate: optionalIsoDate(input.seedEffectivePayByDate, 'seedEffectivePayByDate'),
    seedMinimumDue: input.seedMinimumDue === undefined ? null : optionalNonNegInt(input.seedMinimumDue, 'seedMinimumDue'),
    openingBalanceSeed,
  };
}

export function normalizeCardConfig(card) {
  return createCardConfig(card || {});
}

export function updateCardConfig(existing, patch = {}) {
  const base = normalizeCardConfig(existing);
  const next = { ...base, ...patch, id: base.id };
  if (patch.name !== undefined && patch.accountName === undefined && !base.accountName) {
    next.accountName = base.name;
  }
  return createCardConfig(next);
}

// ---- Statement periods & assignment --------------------------------------------------------------------

function resolveStatementOverride(statementMetaMap, cardId, key) {
  if (!statementMetaMap) return null;
  if (statementMetaMap instanceof Map) {
    return statementMetaMap.get(`${cardId}:${key}`) || statementMetaMap.get(key) || null;
  }
  if (typeof statementMetaMap === 'object') {
    return statementMetaMap[`${cardId}:${key}`] || statementMetaMap[key] || null;
  }
  return null;
}

export function statementPeriod(statementKey, card) {
  const cfg = normalizeCardConfig(card);
  if (!isValidStatementKey(statementKey)) throw new Error(`Invalid statement key: ${statementKey}`);
  const prevEnd = clampDayDate(addMonthsKey(statementKey, -1), cfg.cutoffDay);
  const periodStart = shiftIsoDate(prevEnd, 1);
  const periodEnd = clampDayDate(statementKey, cfg.cutoffDay);
  const dueKey = addMonthsKey(statementKey, cfg.dueMonthOffset);
  const dueDate = clampDayDate(dueKey, cfg.dueDay);
  return { key: statementKey, periodStart, periodEnd, dueDate };
}

export function statementFor(dateStr, card, statementMetaMap = null) {
  const cfg = normalizeCardConfig(card);
  const safeDate = isValidIsoDate(dateStr) ? dateStr : cairoTodayStr(dateStr);
  const monthKey = safeDate.slice(0, 7);
  const day = Number(safeDate.slice(8, 10));
  const clampedCutoff = Number(clampDayDate(monthKey, cfg.cutoffDay).slice(8, 10));
  const key = day <= clampedCutoff ? monthKey : addMonthsKey(monthKey, 1);
  const period = statementPeriod(key, cfg);
  const ov = resolveStatementOverride(statementMetaMap, cfg.id, key);
  const effectivePayByDate = (ov && isValidIsoDate(ov.effectivePayByDate)) ? ov.effectivePayByDate : period.dueDate;
  return {
    ...period,
    cardId: cfg.id,
    effectivePayByDate,
  };
}

// ---- Minimum due ---------------------------------------------------------------------------------------

export function computeMinimumDue({
  totalDue,
  postedEppSlices = 0,
  unpaidCashAdvance = 0,
  minPaymentPercent = DEFAULT_CARD_CONFIG.minPaymentPercent,
  cashAdvanceMinMode = DEFAULT_CARD_CONFIG.cashAdvanceMinMode,
}) {
  const total = Math.trunc(Number(totalDue) || 0);
  if (total <= 0) return 0;
  const epp = Math.max(0, Math.trunc(Number(postedEppSlices) || 0));
  const ca = Math.max(0, Math.trunc(Number(unpaidCashAdvance) || 0));
  let min;
  if (cashAdvanceMinMode === 'full') {
    const base = Math.max(0, total - epp - ca);
    min = floorToPiaster(base, minPaymentPercent) + epp + ca;
  } else {
    const base = Math.max(0, total - epp);
    min = floorToPiaster(base, minPaymentPercent) + epp;
  }
  return Math.min(total, Math.max(0, min));
}

// ---- Internal helpers for ledger engine ----------------------------------------------------------------

function txIdOf(t) {
  const raw = t && t.id !== undefined && t.id !== null ? t.id : (t && t.entryId !== undefined && t.entryId !== null ? t.entryId : '');
  return String(raw).trim();
}

function getTxAmountPiasters(t) {
  if (t && t.amountPiasters !== undefined && t.amountPiasters !== null && Number.isFinite(Number(t.amountPiasters))) {
    const n = Math.round(Number(t.amountPiasters));
    return n === 0 ? 0 : n;
  }
  return toPiasters(t ? t.amount : 0);
}

function computePlanSchedulePiasters(plan) {
  if (Array.isArray(plan.schedulePiasters) && plan.schedulePiasters.length) {
    return plan.schedulePiasters.map((x, idx) => ({
      n: x.n || idx + 1,
      amount: Math.max(0, Math.round(Number(x.amount) || 0)),
      principal: Math.max(0, Math.round(Number(x.principal) || 0)),
      interest: Math.max(0, Math.round(Number(x.interest) || 0)),
      balance: Math.max(0, Math.round(Number(x.balance) || 0)),
    }));
  }
  const P = plan.principalPiasters !== undefined ? Math.round(Number(plan.principalPiasters) || 0) : toPiasters(plan.principal);
  const n = Math.round(Number(plan.months) || 0);
  if (P <= 0 || n < 1) return [];
  const rate = Number(plan.rate) || 0;
  const rateType = plan.rateType === 'flat' || plan.rateType === 'annual' ? plan.rateType : '';
  const override = plan.monthlyPiasters !== undefined
    ? Math.round(Number(plan.monthlyPiasters) || 0)
    : toPiasters(plan.monthly || 0);
  const evenPrin = Math.round(P / n);
  const prinOf = (k) => (k === n ? P - evenPrin * (n - 1) : evenPrin);
  const schedule = [];
  let bal = P;
  if (override > 0) {
    for (let k = 1; k <= n; k++) {
      const pr = Math.max(0, prinOf(k));
      bal = Math.max(0, bal - pr);
      const amt = k === n ? Math.max(override, pr) : override;
      schedule.push({ n: k, amount: amt, principal: pr, interest: Math.max(0, amt - pr), balance: bal });
    }
  } else if (rateType === 'annual' && rate > 0) {
    const i = rate / 1200;
    const pay = Math.round((P * i) / (1 - Math.pow(1 + i, -n)));
    for (let k = 1; k <= n; k++) {
      const intr = Math.round(bal * i);
      const pr = k === n ? bal : Math.max(0, pay - intr);
      bal = Math.max(0, bal - pr);
      schedule.push({ n: k, amount: k === n ? pr + intr : pay, principal: pr, interest: intr, balance: bal });
    }
  } else {
    const intr = rateType === 'flat' && rate > 0 ? roundHalfUpPercentPiasters(P, rate) : 0;
    for (let k = 1; k <= n; k++) {
      const pr = Math.max(0, prinOf(k));
      bal = Math.max(0, bal - pr);
      schedule.push({ n: k, amount: pr + intr, principal: pr, interest: intr, balance: bal });
    }
  }
  return schedule;
}

function emptyCycleBucket(key) {
  return {
    key,
    purchases: 0,
    cashAdvances: 0,
    installments: 0,
    refunds: 0,
    fees: 0,
    interest: 0,
    predictedFees: [],
    payments: [],
    cashAdvanceRows: [],
  };
}

function normalizeStatementMetaInput(statementMeta) {
  const map = new Map();
  if (!statementMeta) return map;
  if (statementMeta instanceof Map) {
    for (const [k, v] of statementMeta.entries()) if (v) map.set(k, v);
    return map;
  }
  if (Array.isArray(statementMeta)) {
    for (const item of statementMeta) {
      if (!item || !item.key) continue;
      const k = item.cardId ? `${item.cardId}:${item.key}` : item.key;
      map.set(k, item);
    }
    return map;
  }
  if (typeof statementMeta === 'object') {
    for (const [k, v] of Object.entries(statementMeta)) if (v) map.set(k, v);
  }
  return map;
}

// ---- Core card billing computation ---------------------------------------------------------------------

export function computeCardBilling({
  card,
  transactions = [],
  installmentPlans = [],
  statementMeta = null,
  asOfDate = null,
}) {
  const cfg = normalizeCardConfig(card);
  const today = isValidIsoDate(asOfDate) ? asOfDate : cairoTodayStr(asOfDate);
  const metaMap = normalizeStatementMetaInput(statementMeta);

  const hasSeed = Boolean(cfg.seedStatementKey);
  const seedKey = hasSeed ? cfg.seedStatementKey : null;
  const seedPeriod = hasSeed ? statementPeriod(seedKey, cfg) : null;
  const seedDate = hasSeed ? (cfg.seedDate || seedPeriod.periodEnd) : null;
  const customSeedDate = hasSeed && seedDate !== seedPeriod.periodEnd;
  const firstPostSeedKey = hasSeed ? addMonthsKey(seedKey, 1) : null;

  let openKey = statementFor(today, cfg, metaMap).key;
  if (hasSeed && openKey <= seedKey) openKey = firstPostSeedKey;

  const explicitSliceIds = new Set();
  const convertedSourceIds = new Set();
  const excludedHistoricalIds = new Set();
  const needsReviewIds = new Set();
  const predictedFees = [];

  for (const p of installmentPlans || []) {
    if (!p) continue;
    if (p.cardId && p.cardId !== cfg.id) continue;
    const eid = p.entryId != null ? String(p.entryId).trim() : '';
    if (eid) convertedSourceIds.add(eid);
  }

  const cardTx = [];
  for (const t of transactions || []) {
    if (!t) continue;
    if (t.cardId && t.cardId !== cfg.id) continue;
    cardTx.push(t);
    const id = txIdOf(t);
    if (id && /^inst-.+-\d+$/.test(id)) explicitSliceIds.add(id);
    if (t.converted && id) convertedSourceIds.add(id);
    if (t.convertedToPlanId && id) convertedSourceIds.add(id);
  }

  const buckets = new Map();
  const ensureBucket = (key) => {
    if (!buckets.has(key)) buckets.set(key, emptyCycleBucket(key));
    return buckets.get(key);
  };

  let allPostSeedCharges = 0;
  let allPostSeedRefunds = 0;
  let allPostSeedPayments = 0;
  const postSeedCashAdvances = [];
  const postSeedPaymentEvents = [];
  const lockedPreSeedKeys = new Set();

  for (const [k, ov] of metaMap.entries()) {
    const keyPart = k.includes(':') ? k.split(':').slice(1).join(':') : k;
    const cardPart = k.includes(':') ? k.split(':')[0] : cfg.id;
    if (cardPart === cfg.id && hasSeed && isValidStatementKey(keyPart) && keyPart < seedKey) {
      lockedPreSeedKeys.add(keyPart);
    }
  }

  for (const t of cardTx) {
    const id = txIdOf(t);
    const rawType = String(t.txType || t.type || 'purchase');
    const isNeedsReview = Boolean(t.needsReview);
    const isPredictedFee = rawType === 'fee' && t.status === 'predicted';
    const rawAmt = getTxAmountPiasters(t);
    const txDate = isValidIsoDate(t.transactionDate)
      ? t.transactionDate
      : (isValidIsoDate(t.date) ? t.date : today);
    const effDate = isValidIsoDate(t.effectiveDate) ? t.effectiveDate : txDate;

    if (isPredictedFee) {
      const feeKey = isValidStatementKey(t.statementKey) ? t.statementKey : statementFor(txDate, cfg, metaMap).key;
      const feeObj = { ...t, id, statementKey: feeKey, amountPiasters: Math.abs(rawAmt), status: 'predicted' };
      predictedFees.push(feeObj);
      if (!hasSeed || feeKey > seedKey) ensureBucket(feeKey).predictedFees.push(feeObj);
      continue;
    }

    if (rawType === 'payment' && !isNeedsReview) {
      const amt = Math.abs(rawAmt);
      if (amt <= 0) continue;
      if (hasSeed && effDate <= seedDate) {
        if (id) excludedHistoricalIds.add(id);
        continue;
      }
      let pKey = statementFor(effDate, cfg, metaMap).key;
      if (hasSeed && pKey <= seedKey) pKey = firstPostSeedKey;
      ensureBucket(pKey).payments.push({ id, amount: amt, effectiveDate: effDate, raw: t });
      allPostSeedPayments += amt;
      postSeedPaymentEvents.push({ id, amount: amt, effectiveDate: effDate });
      continue;
    }

    // Converted original purchase stays out of cycle totals.
    if (id && convertedSourceIds.has(id) && rawType !== 'installment' && !/^inst-/.test(id)) {
      continue;
    }

    // Normalize negative non-payment entries as provisional refunds needing review.
    let effType = rawType;
    let amt = rawAmt;
    let flaggedReview = isNeedsReview;
    if (amt < 0 && effType !== 'refund') {
      effType = 'refund';
      amt = Math.abs(amt);
      flaggedReview = true;
    } else {
      amt = Math.abs(amt);
    }
    if (flaggedReview && id) needsReviewIds.add(id);
    if (amt <= 0) continue;

    // Provisional needsReview rows behave as refunds (balance credit, never payment).
    if (flaggedReview && effType !== 'purchase' && effType !== 'fee' && effType !== 'interest' && effType !== 'installment' && effType !== 'cashAdvance') {
      effType = 'refund';
    }

    let stmtKey = isValidStatementKey(t.statementKey)
      ? t.statementKey
      : statementFor(txDate, cfg, metaMap).key;
    const manualOverride = Boolean(t.manualStatementOverride);

    if (hasSeed) {
      if (manualOverride && stmtKey > seedKey) {
        // Explicit user override into a post-seed cycle is honored.
      } else if (stmtKey < seedKey || txDate <= seedDate) {
        if (id) excludedHistoricalIds.add(id);
        if (stmtKey < seedKey) lockedPreSeedKeys.add(stmtKey);
        continue;
      } else if (stmtKey === seedKey && txDate > seedDate) {
        stmtKey = firstPostSeedKey;
      }
    }

    const bucket = ensureBucket(stmtKey);
    if (effType === 'refund') {
      bucket.refunds += amt;
      allPostSeedRefunds += amt;
    } else if (effType === 'cashAdvance') {
      bucket.cashAdvances += amt;
      allPostSeedCharges += amt;
      const caRow = { id, statementKey: stmtKey, transactionDate: txDate, amount: amt, remaining: amt, paidOffDate: null };
      bucket.cashAdvanceRows.push(caRow);
      postSeedCashAdvances.push(caRow);
    } else if (effType === 'installment') {
      bucket.installments += amt;
      allPostSeedCharges += amt;
    } else if (effType === 'fee') {
      bucket.fees += amt;
      allPostSeedCharges += amt;
    } else if (effType === 'interest') {
      bucket.interest += amt;
      allPostSeedCharges += amt;
    } else {
      bucket.purchases += amt;
      allPostSeedCharges += amt;
    }
  }

  // Installment plans: posted slices (not already present as explicit inst-* tx) & unposted remainingEppBalance.
  let remainingEppBalance = 0;
  for (const p of installmentPlans || []) {
    if (!p) continue;
    if (p.cardId && p.cardId !== cfg.id) continue;
    const startKey = isValidStatementKey(p.start) ? p.start : null;
    if (!startKey) continue;
    const schedule = computePlanSchedulePiasters(p);
    const closed = isValidIsoDate(p.closed);
    const paidOffCount = closed ? Math.max(0, Math.min(schedule.length, Math.round(Number(p.paidOff) || 0))) : null;
    for (let idx = 0; idx < schedule.length; idx++) {
      const k = idx + 1;
      const s = schedule[idx];
      const sliceKey = addMonthsKey(startKey, idx);
      const sliceId = `inst-${p.id}-${k}`;
      if (closed) {
        // Closed/early-settled plan contributes 0 to remainingEppBalance. Already-posted inst-* rows were counted above.
        if (paidOffCount !== null && k <= paidOffCount && sliceKey <= openKey && (!hasSeed || sliceKey > seedKey)) {
          if (!explicitSliceIds.has(sliceId) && s.amount > 0) {
            ensureBucket(sliceKey).installments += s.amount;
            allPostSeedCharges += s.amount;
            explicitSliceIds.add(sliceId);
          }
        }
        continue;
      }
      if (sliceKey > openKey) {
        remainingEppBalance += s.principal;
      } else if (!hasSeed || sliceKey > seedKey) {
        if (!explicitSliceIds.has(sliceId) && s.amount > 0) {
          ensureBucket(sliceKey).installments += s.amount;
          allPostSeedCharges += s.amount;
          explicitSliceIds.add(sliceId);
        }
      }
    }
  }

  // Determine chronological range of cycles.
  let minKey = hasSeed ? seedKey : openKey;
  let maxKey = openKey;
  for (const k of buckets.keys()) {
    if (hasSeed && k <= seedKey) continue;
    if (k < minKey) minKey = k;
    if (k > maxKey) maxKey = k;
  }

  const keys = [];
  let cursor = minKey;
  while (cursor <= maxKey) {
    keys.push(cursor);
    cursor = addMonthsKey(cursor, 1);
  }

  const lockedStatements = [];
  for (const pk of [...lockedPreSeedKeys].sort()) {
    const period = statementPeriod(pk, cfg);
    const ov = resolveStatementOverride(metaMap, cfg.id, pk);
    lockedStatements.push({
      key: pk,
      cardId: cfg.id,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      dueDate: period.dueDate,
      effectivePayByDate: (ov && isValidIsoDate(ov.effectivePayByDate)) ? ov.effectivePayByDate : period.dueDate,
      openingBalance: 0,
      purchases: 0,
      cashAdvances: 0,
      installments: 0,
      refunds: 0,
      fees: 0,
      interest: 0,
      predictedFees: [],
      paymentsApplied: 0,
      prepaymentsApplied: 0,
      calculatedTotalDue: 0,
      totalDue: 0,
      minimumDue: 0,
      paidAmount: 0,
      paidByDueDate: 0,
      status: 'locked',
      locked: true,
      unknown: true,
      isSeedStatement: false,
      needsReconciliation: false,
      bankTotalDue: null,
      unexplainedDifference: 0,
      reconciledAt: null,
      notes: (ov && ov.notes) || '',
    });
  }

  const statements = [];
  const closedStatements = [];
  let creditCarry = 0;

  for (const k of keys) {
    const ov = resolveStatementOverride(metaMap, cfg.id, k);
    if (hasSeed && k === seedKey) {
      const dueDate = cfg.seedDueDate || seedPeriod.dueDate;
      const effectivePayByDate = (ov && isValidIsoDate(ov.effectivePayByDate))
        ? ov.effectivePayByDate
        : (cfg.seedEffectivePayByDate || dueDate);
      const bankTotalDue = (ov && ov.bankTotalDue !== undefined && ov.bankTotalDue !== null && ov.bankTotalDue !== '')
        ? Math.round(Number(ov.bankTotalDue))
        : null;
      const totalDue = bankTotalDue !== null ? bankTotalDue : cfg.openingBalanceSeed;
      const seedMin = cfg.seedMinimumDue !== null
        ? cfg.seedMinimumDue
        : computeMinimumDue({
            totalDue,
            postedEppSlices: 0,
            unpaidCashAdvance: 0,
            minPaymentPercent: cfg.minPaymentPercent,
            cashAdvanceMinMode: cfg.cashAdvanceMinMode,
          });
      const stmt = {
        key: k,
        cardId: cfg.id,
        periodStart: seedPeriod.periodStart,
        periodEnd: seedDate,
        dueDate,
        effectivePayByDate,
        openingBalance: 0,
        purchases: 0,
        cashAdvances: 0,
        installments: 0,
        refunds: 0,
        fees: 0,
        interest: 0,
        predictedFees: [],
        paymentsApplied: 0,
        prepaymentsApplied: 0,
        calculatedTotalDue: cfg.openingBalanceSeed,
        totalDue,
        minimumDue: totalDue <= 0 ? 0 : seedMin,
        paidAmount: 0,
        paidByDueDate: 0,
        status: totalDue < 0 ? 'credit' : (totalDue === 0 ? 'paid' : 'closed'),
        locked: ov && ov.locked === false ? false : true,
        unknown: false,
        isSeedStatement: true,
        needsReconciliation: Boolean(ov && ov.needsReconciliation),
        bankTotalDue,
        unexplainedDifference: bankTotalDue !== null && Math.abs(bankTotalDue - cfg.openingBalanceSeed) > 1
          ? bankTotalDue - cfg.openingBalanceSeed
          : 0,
        reconciledAt: (ov && ov.reconciledAt) || null,
        notes: (ov && ov.notes) || '',
      };
      if (totalDue < 0) creditCarry += -totalDue;
      statements.push(stmt);
      closedStatements.push(stmt);
      continue;
    }

    const basePeriod = statementPeriod(k, cfg);
    const periodStart = (customSeedDate && k === firstPostSeedKey)
      ? shiftIsoDate(seedDate, 1)
      : basePeriod.periodStart;
    const effectivePayByDate = (ov && isValidIsoDate(ov.effectivePayByDate))
      ? ov.effectivePayByDate
      : basePeriod.dueDate;
    const bucket = buckets.get(k) || emptyCycleBucket(k);

    const unpaidBeforePayments = closedStatements.reduce((s, cs) => s + Math.max(0, cs.totalDue - cs.paidAmount), 0);
    const openingBalance = unpaidBeforePayments - creditCarry;

    // Sort payments in this cycle chronologically and allocate FIFO to oldest unpaid closed statement.
    const cyclePayments = bucket.payments.slice().sort((a, b) => (a.effectiveDate < b.effectiveDate ? -1 : a.effectiveDate > b.effectiveDate ? 1 : 0));
    let prepaymentsApplied = 0;
    for (const p of cyclePayments) {
      let rem = p.amount;
      for (const cs of closedStatements) {
        if (rem <= 0) break;
        const unpaid = Math.max(0, cs.totalDue - cs.paidAmount);
        if (unpaid <= 0) continue;
        const take = Math.min(rem, unpaid);
        cs.paidAmount += take;
        cs.paymentsApplied += take;
        if (p.effectiveDate <= cs.effectivePayByDate) cs.paidByDueDate += take;
        rem -= take;
      }
      if (rem > 0) prepaymentsApplied += rem;
    }

    const grossCharges = bucket.purchases + bucket.cashAdvances + bucket.installments + bucket.fees + bucket.interest;
    const calculatedTotalDue = grossCharges - bucket.refunds - prepaymentsApplied - creditCarry;
    creditCarry = 0;

    const bankTotalDue = (ov && ov.bankTotalDue !== undefined && ov.bankTotalDue !== null && ov.bankTotalDue !== '')
      ? Math.round(Number(ov.bankTotalDue))
      : null;
    const rawDiff = bankTotalDue !== null ? bankTotalDue - calculatedTotalDue : 0;
    const unexplainedDifference = bankTotalDue !== null && Math.abs(rawDiff) > 1 ? rawDiff : 0;
    const totalDue = bankTotalDue !== null ? bankTotalDue : calculatedTotalDue;

    const minimumDue = computeMinimumDue({
      totalDue,
      postedEppSlices: bucket.installments,
      unpaidCashAdvance: bucket.cashAdvances,
      minPaymentPercent: cfg.minPaymentPercent,
      cashAdvanceMinMode: cfg.cashAdvanceMinMode,
    });

    const isOpen = k >= openKey;
    const stmt = {
      key: k,
      cardId: cfg.id,
      periodStart,
      periodEnd: basePeriod.periodEnd,
      dueDate: basePeriod.dueDate,
      effectivePayByDate,
      openingBalance,
      purchases: bucket.purchases,
      cashAdvances: bucket.cashAdvances,
      installments: bucket.installments,
      refunds: bucket.refunds,
      fees: bucket.fees,
      interest: bucket.interest,
      predictedFees: bucket.predictedFees,
      paymentsApplied: 0,
      prepaymentsApplied,
      calculatedTotalDue,
      totalDue,
      minimumDue,
      paidAmount: 0,
      paidByDueDate: 0,
      status: isOpen ? (totalDue < 0 ? 'credit' : 'open') : (totalDue < 0 ? 'credit' : (totalDue === 0 ? 'paid' : 'closed')),
      locked: Boolean(ov && ov.locked),
      unknown: false,
      isSeedStatement: false,
      needsReconciliation: Boolean(ov && ov.needsReconciliation),
      bankTotalDue,
      unexplainedDifference,
      reconciledAt: (ov && ov.reconciledAt) || null,
      notes: (ov && ov.notes) || '',
    };

    statements.push(stmt);
    if (!isOpen) {
      if (totalDue < 0) creditCarry = -totalDue;
      closedStatements.push(stmt);
    }
  }

  // Finalize statuses on all closed statements after all FIFO payments have been applied.
  for (const cs of closedStatements) {
    if (cs.totalDue < 0) {
      cs.status = 'credit';
      continue;
    }
    const unpaid = Math.max(0, cs.totalDue - cs.paidAmount);
    if (unpaid <= 0) cs.status = 'paid';
    else if (today > cs.effectivePayByDate) cs.status = 'overdue';
    else if (cs.paidAmount > 0) cs.status = 'partiallyPaid';
    else cs.status = 'closed';
  }

  const allStatements = [...lockedStatements, ...statements];
  const currentStatement = statements.find((s) => s.key === openKey) || statements[statements.length - 1] || null;
  const closedUnpaidTotal = closedStatements.reduce((s, cs) => s + Math.max(0, cs.totalDue - cs.paidAmount), 0);
  const currentCycleNet = currentStatement ? currentStatement.totalDue : 0;
  const totalOwed = closedUnpaidTotal + currentCycleNet;
  const ledgerIdentityTotal = (hasSeed ? cfg.openingBalanceSeed : 0) + allPostSeedCharges - allPostSeedRefunds - allPostSeedPayments;

  const availableCredit = cfg.creditLimit === null
    ? null
    : Math.max(
        0,
        Math.min(
          cfg.creditLimit,
          cfg.creditLimit - Math.max(0, totalOwed) - (cfg.deductUnpostedEppFromLimit ? remainingEppBalance : 0)
        )
      );

  // Card-wide FIFO cash-advance payoff tracking across all post-seed advances and payments.
  const sortedAdvances = postSeedCashAdvances.slice().sort((a, b) => (a.transactionDate < b.transactionDate ? -1 : a.transactionDate > b.transactionDate ? 1 : 0));
  const sortedPayments = postSeedPaymentEvents.slice().sort((a, b) => (a.effectiveDate < b.effectiveDate ? -1 : a.effectiveDate > b.effectiveDate ? 1 : 0));
  const cashAdvancePaidEvents = [];
  let estimatedCashAdvanceInterestPiasters = 0;

  // Build interest tranches chronologically so rolled-over advances stop accruing cleanly upon payoff.
  const rateNumDen = scalePercentToInt(cfg.monthlyInterestRate);
  const dailyDen = rateNumDen.den * 30n;
  for (const adv of sortedAdvances) {
    adv.remaining = adv.amount;
    adv.lastAccrualDate = adv.transactionDate;
    adv.estimatedInterest = 0;
  }

  for (const p of sortedPayments) {
    let rem = p.amount;
    for (const adv of sortedAdvances) {
      if (rem <= 0) break;
      if (adv.remaining <= 0) continue;
      if (p.effectiveDate < adv.transactionDate) continue;
      const days = Math.max(0, daysBetweenIso(adv.lastAccrualDate, p.effectiveDate));
      if (days > 0) {
        const accrued = roundHalfUpRatio(adv.remaining, rateNumDen.num * BigInt(days), dailyDen);
        adv.estimatedInterest += accrued;
        adv.lastAccrualDate = p.effectiveDate;
      }
      const take = Math.min(rem, adv.remaining);
      adv.remaining -= take;
      rem -= take;
      cashAdvancePaidEvents.push({
        advanceId: adv.id,
        paymentId: p.id,
        date: p.effectiveDate,
        amount: take,
        remainingAfter: adv.remaining,
      });
      if (adv.remaining === 0) adv.paidOffDate = p.effectiveDate;
    }
  }

  let hasActiveCashAdvance = false;
  const cashAdvanceLedger = sortedAdvances.map((adv) => {
    if (adv.remaining > 0) {
      hasActiveCashAdvance = true;
      const days = Math.max(0, daysBetweenIso(adv.lastAccrualDate, today));
      if (days > 0) {
        adv.estimatedInterest += roundHalfUpRatio(adv.remaining, rateNumDen.num * BigInt(days), dailyDen);
        adv.lastAccrualDate = today;
      }
    }
    estimatedCashAdvanceInterestPiasters += adv.estimatedInterest;
    return {
      id: adv.id,
      statementKey: adv.statementKey,
      transactionDate: adv.transactionDate,
      amount: adv.amount,
      remaining: adv.remaining,
      paidOffDate: adv.paidOffDate,
      estimatedInterest: adv.estimatedInterest,
    };
  });

  // Reminder metadata
  const reminders = [];
  for (const cs of closedStatements) {
    const unpaid = Math.max(0, cs.totalDue - cs.paidAmount);
    if (unpaid <= 0) continue;
    const daysUntilDue = daysBetweenIso(today, cs.effectivePayByDate);
    if (daysUntilDue < 0) {
      reminders.push({
        kind: 'paymentOverdue',
        cardId: cfg.id,
        statementKey: cs.key,
        dueDate: cs.effectivePayByDate,
        daysUntilDue,
        amountPiasters: unpaid,
        minimumDuePiasters: Math.max(0, cs.minimumDue - cs.paidAmount),
      });
    } else if (daysUntilDue <= 3) {
      reminders.push({
        kind: 'paymentDueSoon',
        cardId: cfg.id,
        statementKey: cs.key,
        dueDate: cs.effectivePayByDate,
        daysUntilDue,
        amountPiasters: unpaid,
        minimumDuePiasters: Math.max(0, cs.minimumDue - cs.paidAmount),
      });
    }
  }
  if (currentStatement && today === currentStatement.periodEnd && currentStatement.totalDue > 0) {
    reminders.push({
      kind: 'statementClosingToday',
      cardId: cfg.id,
      statementKey: currentStatement.key,
      periodEnd: currentStatement.periodEnd,
      amountPiasters: currentStatement.totalDue,
    });
  }

  return {
    card: cfg,
    asOfDate: today,
    openKey,
    statements: allStatements,
    closedStatements,
    currentStatement,
    totalOwed,
    ledgerIdentityTotal,
    currentCycleNet,
    closedUnpaidTotal,
    remainingEppBalance,
    availableCredit,
    predictedFees,
    explicitSliceIds: [...explicitSliceIds],
    convertedSourceIds: [...convertedSourceIds],
    excludedHistoricalIds: [...excludedHistoricalIds],
    needsReviewIds: [...needsReviewIds],
    cashAdvanceLedger,
    cashAdvancePaidEvents,
    hasActiveCashAdvance,
    estimatedCashAdvanceInterestPiasters,
    allocationOrderUnverified: cfg.paymentAllocationOrder === 'cashAdvanceFirst',
    reminders,
  };
}

// ---- Payment simulator ---------------------------------------------------------------------------------

export function simulatePayment({
  card,
  billing,
  preset = 'custom',
  customAmount = 0,
  effectiveDate = null,
  usingRefund = false,
}) {
  if (!card || card === 'all' || (typeof card === 'object' && (card.id === 'all' || card.name === 'all'))) {
    throw new Error('Select a single credit card to simulate a payment (cannot simulate "all").');
  }
  const cfg = normalizeCardConfig(card);
  const effDate = isValidIsoDate(effectiveDate) ? effectiveDate : cairoTodayStr(effectiveDate);
  const closedUnpaid = (billing && billing.closedStatements || [])
    .map((s) => ({ ...s, unpaid: Math.max(0, s.totalDue - s.paidAmount) }))
    .filter((s) => s.unpaid > 0);
  const targetStmt = closedUnpaid[0] || null;
  const closedTotalUnpaid = closedUnpaid.reduce((s, x) => s + x.unpaid, 0);
  const targetMinUnpaid = closedUnpaid.reduce((sum, s) => sum + Math.max(0, Math.min(s.unpaid, s.minimumDue - s.paidAmount)), 0);
  const totalOwed = billing ? billing.totalOwed : 0;

  let amount = 0;
  if (preset === 'minimumDue') amount = targetMinUnpaid;
  else if (preset === 'statementInFull') amount = closedTotalUnpaid;
  else if (preset === 'totalOwed') amount = Math.max(0, totalOwed);
  else amount = Math.max(0, Math.round(Number(customAmount) || 0));

  const warnings = [];
  if (usingRefund) {
    warnings.push('Refunds reduce your open cycle balance only — they do not count as a payment toward closed statement dues, minimum due, or interest-free avoidance.');
  }

  let rem = amount;
  const appliedToStatements = [];
  let onTimeForAllClosed = true;
  for (const s of closedUnpaid) {
    if (rem <= 0) break;
    const take = Math.min(rem, s.unpaid);
    const onTime = effDate <= s.effectivePayByDate;
    if (!onTime || take < s.unpaid) onTimeForAllClosed = false;
    appliedToStatements.push({ statementKey: s.key, applied: take, remaining: s.unpaid - take, onTime, effectivePayByDate: s.effectivePayByDate });
    rem -= take;
  }
  const stillUnpaidClosed = closedTotalUnpaid - (amount - rem);
  if (stillUnpaidClosed > 0) onTimeForAllClosed = false;

  const prepaymentToCurrentCycle = Math.max(0, rem);
  const debtAfterPayment = totalOwed - amount;
  const isCreditBalance = debtAfterPayment < 0;
  const isOverpayment = prepaymentToCurrentCycle > 0;

  // Estimated monthly interest if revolving balance remains unpaid after due date, plus accrued cash-advance interest.
  const hasCashAdv = Boolean(billing && billing.hasActiveCashAdvance);
  const revolvingInterestPiasters = onTimeForAllClosed
    ? 0
    : roundHalfUpPercentPiasters(Math.max(0, stillUnpaidClosed > 0 ? stillUnpaidClosed : debtAfterPayment), cfg.monthlyInterestRate);
  const cashAdvanceInterestPiasters = hasCashAdv
    ? Math.max(0, Math.round(Number(billing.estimatedCashAdvanceInterestPiasters) || 0))
    : 0;
  const estimatedInterestPiasters = revolvingInterestPiasters + cashAdvanceInterestPiasters;

  const tone = stillUnpaidClosed > 0 && targetStmt && effDate > targetStmt.effectivePayByDate
    ? 'warning'
    : 'neutral';

  return {
    cardId: cfg.id,
    preset,
    effectiveDate: effDate,
    paymentAmount: amount,
    appliedToStatements,
    prepaymentToCurrentCycle,
    stillUnpaidClosed: Math.max(0, stillUnpaidClosed),
    debtAfterPayment,
    isOverpayment,
    isCreditBalance,
    onTimeForAllClosed,
    estimatedInterestPiasters,
    interestLabel: 'Estimated',
    isEstimated: true,
    tone,
    allocationOrder: cfg.paymentAllocationOrder,
    allocationOrderUnverified: cfg.paymentAllocationOrder === 'cashAdvanceFirst',
    warnings,
  };
}

// ---- Fees, templates & subscription dedup --------------------------------------------------------------

function humanizeCamel(s) {
  return String(s || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function generatePredictedFees({ card, templates = [], statementKey, existingEntries = [] }) {
  const cfg = normalizeCardConfig(card);
  if (!isValidStatementKey(statementKey)) return [];
  const existingKeys = new Set();
  const existingTypeKeys = new Set();
  for (const e of existingEntries || []) {
    if (!e) continue;
    if (e.cardId && e.cardId !== cfg.id) continue;
    const rawType = String(e.txType || e.type || '');
    if (rawType !== 'fee' && rawType !== 'interest') continue;
    const sk = isValidStatementKey(e.statementKey)
      ? e.statementKey
      : statementFor(e.transactionDate || e.date, cfg).key;
    const ft = String(e.feeType || 'other');
    if (e.templateId) existingKeys.add(`${e.templateId}|${ft}|${sk}`);
    else existingTypeKeys.add(`${ft}|${sk}`);
  }

  const out = [];
  for (const tpl of templates || []) {
    if (!tpl || tpl.enabled === false) continue;
    if (tpl.cardId && tpl.cardId !== cfg.id) continue;
    const feeType = String(tpl.feeType || tpl.type || 'other');
    const dedupExact = `${tpl.id || ''}|${feeType}|${statementKey}`;
    const dedupFallback = `${feeType}|${statementKey}`;
    if ((tpl.id && existingKeys.has(dedupExact)) || existingTypeKeys.has(dedupFallback)) continue;

    const dayOfMonth = Math.min(31, Math.max(1, Math.round(Number(tpl.dayOfMonth) || cfg.cutoffDay)));
    // Day after cutoff falls inside the prior calendar month of this cycle (handles Jan -> prior Dec rollover).
    const dateKey = dayOfMonth > cfg.cutoffDay ? addMonthsKey(statementKey, -1) : statementKey;
    const transactionDate = clampDayDate(dateKey, dayOfMonth);
    const amountPiasters = tpl.amountPiasters !== undefined ? Math.round(Number(tpl.amountPiasters) || 0) : toPiasters(tpl.amount || 0);
    if (amountPiasters <= 0) continue;

    out.push({
      id: `pred-fee-${tpl.id || feeType}-${statementKey}`,
      templateId: tpl.id || '',
      cardId: cfg.id,
      txType: 'fee',
      feeType,
      status: 'predicted',
      statementKey,
      transactionDate,
      date: transactionDate,
      amountPiasters,
      description: tpl.name || tpl.note || feeType,
    });
  }
  return out;
}

export function detectSubscriptionDuplicates(templates = [], subscriptions = []) {
  const hits = [];
  for (const tpl of templates || []) {
    if (!tpl) continue;
    const rawTplName = String(tpl.name || tpl.note || '').trim();
    const tplName = rawTplName ? rawTplName.toLowerCase() : humanizeCamel(tpl.feeType || tpl.type || '');
    if (!tplName) continue;
    const requireExact = !rawTplName && (tplName === 'other' || tplName.length < 4);
    for (const sub of subscriptions || []) {
      if (!sub || !sub.name) continue;
      const subName = String(sub.name).trim().toLowerCase();
      if (!subName) continue;
      const matched = requireExact
        ? tplName === subName
        : (tplName === subName || tplName.includes(subName) || subName.includes(tplName));
      if (matched) {
        hits.push({
          templateId: tpl.id || '',
          templateName: rawTplName || tpl.feeType || tpl.type || '',
          subscriptionId: sub.id || '',
          subscriptionName: sub.name,
        });
      }
    }
  }
  return hits;
}

// ---- EPP / installments & cash advance helpers ---------------------------------------------------------

export function validateEppConversion({
  card,
  amountPiasters,
  months,
  enrollmentStatementKey,
  statementMetaMap = null,
}) {
  const cfg = normalizeCardConfig(card);
  const amt = Math.round(Number(amountPiasters) || 0);
  const n = Math.round(Number(months) || 0);
  const errors = [];
  const warnings = [];

  if (amt <= 0) errors.push('Amount must be greater than zero.');
  else if (amt < cfg.eppMinAmount) {
    warnings.push(`Amount is below minimum EPP threshold (${formatPiasters(cfg.eppMinAmount, 'EGP')}).`);
  }
  if (!Number.isFinite(n) || n < cfg.eppMinMonths || n > cfg.eppMaxMonths) {
    errors.push(`Tenor must be between ${cfg.eppMinMonths} and ${cfg.eppMaxMonths} months.`);
  }
  if (!isValidStatementKey(enrollmentStatementKey)) {
    errors.push('Invalid enrollment statement key.');
  } else {
    const ov = resolveStatementOverride(statementMetaMap, cfg.id, enrollmentStatementKey);
    const isLocked = Boolean(ov && ov.locked) || Boolean(cfg.seedStatementKey && enrollmentStatementKey <= cfg.seedStatementKey);
    if (isLocked) errors.push(`Statement ${enrollmentStatementKey} is locked and cannot accept new EPP enrollments.`);
  }

  const firstSliceStatementKey = isValidStatementKey(enrollmentStatementKey)
    ? addMonthsKey(enrollmentStatementKey, cfg.eppFirstInstallmentOffsetMonths)
    : null;

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    firstSliceStatementKey,
  };
}

export function computeEarlySettlement({ remainingPrincipalPiasters, feePercent, card }) {
  const cfg = card ? normalizeCardConfig(card) : DEFAULT_CARD_CONFIG;
  const principal = Math.max(0, Math.round(Number(remainingPrincipalPiasters) || 0));
  const pct = feePercent === undefined || feePercent === null || feePercent === ''
    ? cfg.eppEarlySettlementFeePercent
    : requiredFiniteNumber(feePercent, 'feePercent', 0, 100);
  const feePiasters = roundHalfUpPercentPiasters(principal, pct);
  return {
    remainingPrincipalPiasters: principal,
    feePercent: pct,
    feePiasters,
    totalSettlementPiasters: principal + feePiasters,
  };
}

export function computeCashAdvanceFee(amountPiasters, card) {
  const cfg = card ? normalizeCardConfig(card) : DEFAULT_CARD_CONFIG;
  const amt = Math.max(0, Math.round(Number(amountPiasters) || 0));
  if (amt <= 0) return 0;
  const pctFee = roundHalfUpPercentPiasters(amt, cfg.cashAdvanceFeePercent);
  return Math.max(cfg.cashAdvanceFeeMin, pctFee);
}

export function computeCashAdvanceDailyInterest(principalPiasters, days, card) {
  const cfg = card ? normalizeCardConfig(card) : DEFAULT_CARD_CONFIG;
  const amt = Math.max(0, Math.round(Number(principalPiasters) || 0));
  const d = Math.max(0, Math.trunc(Number(days) || 0));
  if (amt <= 0 || d <= 0) return 0;
  const { num, den } = scalePercentToInt(cfg.monthlyInterestRate);
  return roundHalfUpRatio(amt, num * BigInt(d), den * 30n);
}

// ---- Calendar vs. billing cycle split ------------------------------------------------------------------

export function computeCalendarVsBillingSplit({ card, transactions = [], calendarMonthKey, statementMeta = null }) {
  const cfg = normalizeCardConfig(card);
  if (!isValidStatementKey(calendarMonthKey)) throw new Error(`Invalid calendar month key: ${calendarMonthKey}`);
  const metaMap = normalizeStatementMetaInput(statementMeta);
  const lastDay = daysInMonth(Number(calendarMonthKey.slice(0, 4)), Number(calendarMonthKey.slice(5, 7)));
  const clampedCutoff = Math.min(cfg.cutoffDay, lastDay);

  const beforeCutoff = { label: `${calendarMonthKey}-01..${calendarMonthKey}-${pad2(clampedCutoff)}`, statementKey: calendarMonthKey, total: 0, count: 0 };
  const afterCutoff = { label: clampedCutoff < lastDay ? `${calendarMonthKey}-${pad2(clampedCutoff + 1)}..${calendarMonthKey}-${pad2(lastDay)}` : '', statementKey: addMonthsKey(calendarMonthKey, 1), total: 0, count: 0 };
  let calendarTotal = 0;

  for (const t of transactions || []) {
    if (!t) continue;
    if (t.cardId && t.cardId !== cfg.id) continue;
    const rawType = String(t.txType || t.type || 'purchase');
    if (rawType === 'payment' || (rawType === 'fee' && t.status === 'predicted')) continue;
    if (t.converted || t.convertedToPlanId) continue;
    const d = isValidIsoDate(t.transactionDate) ? t.transactionDate : t.date;
    if (!isValidIsoDate(d) || d.slice(0, 7) !== calendarMonthKey) continue;
    const rawAmt = getTxAmountPiasters(t);
    const signed = rawType === 'refund' ? -Math.abs(rawAmt) : rawAmt;
    calendarTotal += signed;
    const stKey = (t.manualStatementOverride && isValidStatementKey(t.statementKey))
      ? t.statementKey
      : statementFor(d, cfg, metaMap).key;
    if (stKey === calendarMonthKey) {
      beforeCutoff.total += signed;
      beforeCutoff.count++;
    } else {
      afterCutoff.total += signed;
      afterCutoff.count++;
    }
  }

  return {
    cardId: cfg.id,
    calendarMonthKey,
    cutoffDay: clampedCutoff,
    calendarTotal,
    beforeCutoff,
    afterCutoff,
  };
}
