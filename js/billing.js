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

const PAYMENT_HINT_RE = /(?:^|[\s\-_/.,;:()#])(settlement|card\s*payment|payment\s*received|bill\s*payment|cc\s*payment|credit\s*card\s*payment|repayment|payment|settle|سداد|تسديد|دفعة|دفع)(?:$|[\s\-_/.,;:()#])/i;
const STRONG_PAYMENT_HINT_RE = /(settlement|card\s*payment|cc\s*payment|credit\s*card\s*payment|bill\s*payment|repayment|سداد|تسديد)/i;
const REFUND_HINT_RE = /(?:^|[\s\-_/.,;:()#])(refund|return(?:ed)?|reversal|reversed|cashback|cash\s*back|chargeback|rebate|استرداد|مرتجع|استرجاع|كاش\s*باك)(?:$|[\s\-_/.,;:()#])/i;

export function detectCreditHint(entry) {
  if (!entry) return null;
  const hay = [
    entry.description,
    entry.seller,
    entry.title,
    entry.note,
    entry.notes,
    entry.category,
    entry.sub,
    entry.subCategory,
  ].filter(Boolean).join(' ');
  if (!hay.trim()) return null;
  const isPay = PAYMENT_HINT_RE.test(hay);
  const isRef = REFUND_HINT_RE.test(hay);
  if (isPay && !isRef) return 'payment';
  if (isRef && !isPay) return 'refund';
  if (isPay && isRef) return STRONG_PAYMENT_HINT_RE.test(hay) ? 'payment' : 'refund';
  return null;
}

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
    entries: [],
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
  legacyAnchor = null,
}) {
  const cfg = normalizeCardConfig(card);
  const today = isValidIsoDate(asOfDate) ? asOfDate : cairoTodayStr(asOfDate);
  const metaMap = normalizeStatementMetaInput(statementMeta);

  const hasExplicitSeed = Boolean(cfg.seedStatementKey);
  const validLegacyAnchor = !hasExplicitSeed
    && legacyAnchor
    && isValidIsoDate(legacyAnchor.date)
    && Number.isFinite(Number(legacyAnchor.amountPiasters));
  const legacyAnchorDate = validLegacyAnchor ? legacyAnchor.date : null;
  const legacyAnchorPiasters = validLegacyAnchor
    ? (Math.round(Number(legacyAnchor.amountPiasters)) || 0)
    : 0;
  const legacyAnchorCycle = validLegacyAnchor ? statementFor(legacyAnchorDate, cfg, metaMap) : null;
  const legacyAnchorIsCutoff = Boolean(validLegacyAnchor && legacyAnchorDate === legacyAnchorCycle.periodEnd);
  const legacyAnchorIsMidCycle = Boolean(validLegacyAnchor && legacyAnchorDate < legacyAnchorCycle.periodEnd);

  // Explicit Stage B seed OR cutoff-day legacy balanceAnchor acts as a statement boundary.
  const hasSeed = hasExplicitSeed || legacyAnchorIsCutoff;
  const seedKey = hasExplicitSeed
    ? cfg.seedStatementKey
    : (legacyAnchorIsCutoff ? legacyAnchorCycle.key : null);
  const seedPeriod = hasSeed ? statementPeriod(seedKey, cfg) : null;
  const seedDate = hasExplicitSeed
    ? (cfg.seedDate || seedPeriod.periodEnd)
    : (legacyAnchorIsCutoff ? legacyAnchorDate : null);
  const customSeedDate = hasExplicitSeed && seedDate !== seedPeriod.periodEnd;
  const firstPostSeedKey = hasSeed ? addMonthsKey(seedKey, 1) : null;
  const anchorSource = hasExplicitSeed
    ? 'stageBSeed'
    : legacyAnchorIsCutoff
      ? 'legacyBalanceAnchor'
      : legacyAnchorIsMidCycle
        ? 'legacyBalanceAnchorMidCycle'
        : 'none';
  // Mid-cycle legacy balanceAnchor is a running-balance checkpoint on legacyAnchorDate,
  // NOT a statement cutoff that discards prior closed cycles. Only explicit Stage B seeds
  // or cutoff-day anchors exclude pre-boundary transactions.
  const boundaryDate = hasSeed ? seedDate : null;

  let openKey = statementFor(today, cfg, metaMap).key;
  if (hasSeed && openKey <= seedKey) openKey = firstPostSeedKey;

  const explicitSliceIds = new Set();
  const convertedSourceIds = new Set();
  const excludedHistoricalIds = new Set();
  const needsReviewIds = new Set();
  const predictedFees = [];
  const excludedEntries = [];
  const cutoffMismatches = [];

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
  let loggedNetUpToAnchor = 0;
  const postSeedCashAdvances = [];
  const postSeedPaymentEvents = [];
  const lockedPreSeedKeys = new Set();

  for (const [k] of metaMap.entries()) {
    const keyPart = k.includes(':') ? k.split(':').slice(1).join(':') : k;
    const cardPart = k.includes(':') ? k.split(':')[0] : cfg.id;
    if (cardPart === cfg.id && hasExplicitSeed && isValidStatementKey(keyPart) && keyPart < seedKey) {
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
    const desc = String(t.description || t.seller || t.sub || t.category || rawType || '').trim();

    if (isPredictedFee) {
      const feeKey = isValidStatementKey(t.statementKey) ? t.statementKey : statementFor(txDate, cfg, metaMap).key;
      const feeObj = { ...t, id, statementKey: feeKey, amountPiasters: Math.abs(rawAmt), status: 'predicted' };
      predictedFees.push(feeObj);
      if (!hasSeed || feeKey > seedKey) {
        ensureBucket(feeKey).predictedFees.push(feeObj);
      }
      continue;
    }

    if (rawType === 'payment' && !isNeedsReview) {
      const amt = Math.abs(rawAmt);
      if (amt <= 0) continue;
      if (boundaryDate && effDate <= boundaryDate) {
        if (id) excludedHistoricalIds.add(id);
        excludedEntries.push({
          id,
          date: effDate,
          description: desc || 'Card payment',
          txType: 'payment',
          amountPiasters: amt,
          statementKey: statementFor(effDate, cfg, metaMap).key,
          reason: hasExplicitSeed ? 'historical_pre_seed' : 'historical_pre_anchor',
        });
        continue;
      }
      const computedPayKey = statementFor(effDate, cfg, metaMap).key;
      let pKey = (t.manualStatementOverride && isValidStatementKey(t.statementKey))
        ? t.statementKey
        : computedPayKey;
      if (hasSeed && pKey <= seedKey) pKey = firstPostSeedKey;
      ensureBucket(pKey).payments.push({
        id,
        amount: amt,
        effectiveDate: effDate,
        transactionDate: txDate,
        description: desc || 'Card payment',
        statementKey: pKey,
        raw: t,
      });
      allPostSeedPayments += amt;
      if (legacyAnchorIsMidCycle && effDate <= legacyAnchorDate) {
        loggedNetUpToAnchor -= amt;
      }
      postSeedPaymentEvents.push({ id, amount: amt, effectiveDate: effDate });
      continue;
    }

    // Converted original purchase stays out of cycle totals.
    if (id && convertedSourceIds.has(id) && rawType !== 'installment' && !/^inst-/.test(id)) {
      excludedEntries.push({
        id,
        date: txDate,
        description: desc,
        txType: rawType,
        amountPiasters: Math.abs(rawAmt),
        statementKey: isValidStatementKey(t.statementKey) ? t.statementKey : statementFor(txDate, cfg, metaMap).key,
        reason: 'converted_epp_source',
      });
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

    const computedStmtKey = statementFor(txDate, cfg, metaMap).key;
    let stmtKey = isValidStatementKey(t.statementKey)
      ? t.statementKey
      : computedStmtKey;
    const manualOverride = Boolean(t.manualStatementOverride);

    if (hasSeed) {
      if (manualOverride && stmtKey > seedKey) {
        // Explicit user override into a post-seed cycle is honored.
      } else if (stmtKey < seedKey || txDate <= seedDate) {
        if (id) excludedHistoricalIds.add(id);
        if (hasExplicitSeed && stmtKey < seedKey) lockedPreSeedKeys.add(stmtKey);
        excludedEntries.push({
          id,
          date: txDate,
          description: desc,
          txType: effType,
          amountPiasters: amt,
          statementKey: stmtKey,
          reason: hasExplicitSeed ? 'historical_pre_seed' : 'historical_pre_anchor',
        });
        continue;
      } else if (stmtKey === seedKey && txDate > seedDate) {
        stmtKey = firstPostSeedKey;
      }
    }

    const statementKeyMismatch = stmtKey !== computedStmtKey && !(hasSeed && stmtKey === firstPostSeedKey && txDate > seedDate && computedStmtKey === seedKey);
    if (statementKeyMismatch) {
      cutoffMismatches.push({
        id,
        date: txDate,
        description: desc,
        txType: effType,
        amountPiasters: amt,
        stampedStatementKey: stmtKey,
        computedStatementKey: computedStmtKey,
        manualStatementOverride: manualOverride,
      });
    }

    const bucket = ensureBucket(stmtKey);
    let signedImpact = amt;
    if (effType === 'refund') {
      bucket.refunds += amt;
      allPostSeedRefunds += amt;
      signedImpact = -amt;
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
    if (legacyAnchorIsMidCycle && txDate <= legacyAnchorDate) {
      loggedNetUpToAnchor += signedImpact;
    }

    bucket.entries.push({
      id,
      date: isValidIsoDate(t.date) ? t.date : txDate,
      transactionDate: txDate,
      effectiveDate: effDate,
      description: desc || effType,
      txType: effType,
      feeType: String(t.feeType || ''),
      amountPiasters: amt,
      signedImpactPiasters: signedImpact,
      statementKey: stmtKey,
      computedStatementKey: computedStmtKey,
      statementKeyMismatch,
      manualStatementOverride: manualOverride,
      needsReview: flaggedReview,
      source: 'entry',
    });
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
    const planLabel = String(p.label || 'Installment plan').trim();
    const sliceAfterBoundary = (sk) => (hasSeed ? sk > seedKey : true);
    const pushSyntheticSlice = (sliceKey, sliceId, k, s) => {
      const bucket = ensureBucket(sliceKey);
      const syntheticDay = Number(p.payDay) >= 1 && Number(p.payDay) <= 31 ? Number(p.payDay) : cfg.cutoffDay;
      const syntheticDate = clampDayDate(sliceKey, syntheticDay);
      bucket.installments += s.amount;
      allPostSeedCharges += s.amount;
      if (legacyAnchorIsMidCycle && syntheticDate <= legacyAnchorDate) {
        loggedNetUpToAnchor += s.amount;
      }
      explicitSliceIds.add(sliceId);
      bucket.entries.push({
        id: sliceId,
        date: syntheticDate,
        transactionDate: syntheticDate,
        effectiveDate: syntheticDate,
        description: `${planLabel} · ${k}/${schedule.length} (scheduled EPP)`,
        txType: 'installment',
        feeType: '',
        amountPiasters: s.amount,
        signedImpactPiasters: s.amount,
        statementKey: sliceKey,
        computedStatementKey: sliceKey,
        statementKeyMismatch: false,
        manualStatementOverride: false,
        needsReview: false,
        source: 'syntheticEpp',
      });
    };
    for (let idx = 0; idx < schedule.length; idx++) {
      const k = idx + 1;
      const s = schedule[idx];
      const sliceKey = addMonthsKey(startKey, idx);
      const sliceId = `inst-${p.id}-${k}`;
      if (closed) {
        // Closed/early-settled plan contributes 0 to remainingEppBalance. Already-posted inst-* rows were counted above.
        if (paidOffCount !== null && k <= paidOffCount && sliceKey <= openKey && sliceAfterBoundary(sliceKey)) {
          if (!explicitSliceIds.has(sliceId) && s.amount > 0) {
            pushSyntheticSlice(sliceKey, sliceId, k, s);
          }
        }
        continue;
      }
      if (sliceKey > openKey) {
        remainingEppBalance += s.principal;
      } else if (sliceAfterBoundary(sliceKey)) {
        if (!explicitSliceIds.has(sliceId) && s.amount > 0) {
          pushSyntheticSlice(sliceKey, sliceId, k, s);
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

  // For a mid-cycle legacy balanceAnchor (A on anchorDate D), solve the exact pre-history
  // opening carry O0 = A - loggedNetUpToAnchor(<= D) and apply O0 to the earliest cycle
  // (minKey) so all closed statements prior to D remain intact while Total Owed(today)
  // equals A + net activity strictly after D and matches ledgerIdentityTotal exactly.
  const backSolvedOpeningCarry = legacyAnchorIsMidCycle
    ? (legacyAnchorPiasters - loggedNetUpToAnchor)
    : 0;
  const effectiveOpeningSeed = hasExplicitSeed
    ? cfg.openingBalanceSeed
    : legacyAnchorIsCutoff
      ? legacyAnchorPiasters
      : legacyAnchorIsMidCycle
        ? backSolvedOpeningCarry
        : 0;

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
      netTransactions: 0,
      predictedFees: [],
      paymentsApplied: 0,
      paymentsAppliedDetail: [],
      cyclePaymentsTotal: 0,
      cyclePayments: [],
      prepaymentsApplied: 0,
      creditCarryApplied: 0,
      anchorOpeningCarry: 0,
      unpaidPriorAfterCyclePayments: 0,
      calculatedTotalDue: 0,
      totalDue: 0,
      statementClosingBalance: 0,
      minimumDue: 0,
      paidAmount: 0,
      paidByDueDate: 0,
      entries: [],
      status: 'locked',
      isOpen: false,
      isSeed: false,
      isSeedStatement: false,
      isAnchorStatement: false,
      locked: true,
      unknown: true,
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
      const dueDate = (hasExplicitSeed && cfg.seedDueDate) ? cfg.seedDueDate : seedPeriod.dueDate;
      const effectivePayByDate = (ov && isValidIsoDate(ov.effectivePayByDate))
        ? ov.effectivePayByDate
        : ((hasExplicitSeed && cfg.seedEffectivePayByDate) ? cfg.seedEffectivePayByDate : dueDate);
      const bankTotalDue = (ov && ov.bankTotalDue !== undefined && ov.bankTotalDue !== null && ov.bankTotalDue !== '')
        ? Math.round(Number(ov.bankTotalDue))
        : null;
      const totalDue = bankTotalDue !== null ? bankTotalDue : effectiveOpeningSeed;
      const seedMin = (hasExplicitSeed && cfg.seedMinimumDue !== null)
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
        netTransactions: 0,
        predictedFees: [],
        paymentsApplied: 0,
        paymentsAppliedDetail: [],
        cyclePaymentsTotal: 0,
        cyclePayments: [],
        prepaymentsApplied: 0,
        creditCarryApplied: 0,
        anchorOpeningCarry: effectiveOpeningSeed,
        unpaidPriorAfterCyclePayments: 0,
        calculatedTotalDue: effectiveOpeningSeed,
        totalDue,
        statementClosingBalance: totalDue,
        minimumDue: totalDue <= 0 ? 0 : seedMin,
        paidAmount: 0,
        paidByDueDate: 0,
        entries: [],
        status: totalDue < 0 ? 'credit' : (totalDue === 0 ? 'paid' : 'closed'),
        isOpen: false,
        isSeed: hasExplicitSeed,
        isSeedStatement: hasExplicitSeed,
        isAnchorStatement: legacyAnchorIsCutoff,
        locked: hasExplicitSeed ? (ov && ov.locked === false ? false : true) : Boolean(ov && ov.locked),
        unknown: false,
        needsReconciliation: Boolean(ov && ov.needsReconciliation),
        bankTotalDue,
        unexplainedDifference: bankTotalDue !== null && Math.abs(bankTotalDue - effectiveOpeningSeed) > 1
          ? bankTotalDue - effectiveOpeningSeed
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
    const isBackSolvedOpeningStmt = Boolean(legacyAnchorIsMidCycle && k === minKey);
    const periodStart = (customSeedDate && k === firstPostSeedKey)
      ? shiftIsoDate(seedDate, 1)
      : basePeriod.periodStart;
    const effectivePayByDate = (ov && isValidIsoDate(ov.effectivePayByDate))
      ? ov.effectivePayByDate
      : basePeriod.dueDate;
    const bucket = buckets.get(k) || emptyCycleBucket(k);

    const unpaidBeforePayments = closedStatements.reduce((s, cs) => s + Math.max(0, cs.totalDue - cs.paidAmount), 0);
    const anchorOpeningCarry = isBackSolvedOpeningStmt ? backSolvedOpeningCarry : 0;
    const creditCarryApplied = creditCarry;
    const openingBalance = unpaidBeforePayments - creditCarryApplied + anchorOpeningCarry;

    // Sort payments in this cycle chronologically and allocate FIFO to oldest unpaid closed statement.
    const cyclePaymentsRaw = bucket.payments.slice().sort((a, b) => (a.effectiveDate < b.effectiveDate ? -1 : a.effectiveDate > b.effectiveDate ? 1 : 0));
    const cyclePayments = [];
    let cyclePaymentsTotal = 0;
    let prepaymentsApplied = 0;
    for (const p of cyclePaymentsRaw) {
      cyclePaymentsTotal += p.amount;
      let rem = p.amount;
      let appliedToPriorTotal = 0;
      const appliedToStatements = [];
      for (const cs of closedStatements) {
        if (rem <= 0) break;
        const unpaid = Math.max(0, cs.totalDue - cs.paidAmount);
        if (unpaid <= 0) continue;
        const take = Math.min(rem, unpaid);
        const onTime = p.effectiveDate <= cs.effectivePayByDate;
        cs.paidAmount += take;
        cs.paymentsApplied += take;
        if (onTime) cs.paidByDueDate += take;
        cs.paymentsAppliedDetail.push({
          id: p.id,
          effectiveDate: p.effectiveDate,
          amount: take,
          totalPaymentAmount: p.amount,
          description: p.description || 'Card payment',
          paymentCycleKey: k,
          onTime,
        });
        appliedToPriorTotal += take;
        appliedToStatements.push({ statementKey: cs.key, amount: take, onTime });
        rem -= take;
      }
      const appliedAsPrepayment = rem > 0 ? rem : 0;
      if (appliedAsPrepayment > 0) prepaymentsApplied += appliedAsPrepayment;
      cyclePayments.push({
        id: p.id,
        effectiveDate: p.effectiveDate,
        transactionDate: p.transactionDate || p.effectiveDate,
        amount: p.amount,
        description: p.description || 'Card payment',
        statementKey: k,
        appliedToStatements,
        appliedToPriorTotal,
        appliedAsPrepayment,
      });
    }

    const unpaidPriorAfterCyclePayments = closedStatements.reduce((s, cs) => s + Math.max(0, cs.totalDue - cs.paidAmount), 0);
    const grossCharges = bucket.purchases + bucket.cashAdvances + bucket.installments + bucket.fees + bucket.interest;
    const netTransactions = grossCharges - bucket.refunds;
    const calculatedTotalDue = anchorOpeningCarry + netTransactions - prepaymentsApplied - creditCarryApplied;
    creditCarry = 0;

    const bankTotalDue = (ov && ov.bankTotalDue !== undefined && ov.bankTotalDue !== null && ov.bankTotalDue !== '')
      ? Math.round(Number(ov.bankTotalDue))
      : null;
    const rawDiff = bankTotalDue !== null ? bankTotalDue - calculatedTotalDue : 0;
    const unexplainedDifference = bankTotalDue !== null && Math.abs(rawDiff) > 1 ? rawDiff : 0;
    const totalDue = bankTotalDue !== null ? bankTotalDue : calculatedTotalDue;
    const statementClosingBalance = unpaidPriorAfterCyclePayments + totalDue;

    const minimumDue = computeMinimumDue({
      totalDue,
      postedEppSlices: bucket.installments,
      unpaidCashAdvance: bucket.cashAdvances,
      minPaymentPercent: cfg.minPaymentPercent,
      cashAdvanceMinMode: cfg.cashAdvanceMinMode,
    });

    const isOpen = k >= openKey;
    const sortedEntries = bucket.entries.slice().sort((a, b) => {
      if (a.transactionDate !== b.transactionDate) return a.transactionDate < b.transactionDate ? -1 : 1;
      return String(a.id).localeCompare(String(b.id));
    });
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
      netTransactions,
      predictedFees: bucket.predictedFees,
      paymentsApplied: 0,
      paymentsAppliedDetail: [],
      cyclePaymentsTotal,
      cyclePayments,
      prepaymentsApplied,
      creditCarryApplied,
      anchorOpeningCarry,
      unpaidPriorAfterCyclePayments,
      calculatedTotalDue,
      totalDue,
      statementClosingBalance,
      minimumDue,
      paidAmount: 0,
      paidByDueDate: 0,
      entries: sortedEntries,
      status: isOpen ? (totalDue < 0 ? 'credit' : 'open') : (totalDue < 0 ? 'credit' : (totalDue === 0 ? 'paid' : 'closed')),
      isOpen,
      isSeed: false,
      isSeedStatement: false,
      isAnchorStatement: isBackSolvedOpeningStmt,
      locked: Boolean(ov && ov.locked),
      unknown: false,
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
  const ledgerIdentityTotal = effectiveOpeningSeed + allPostSeedCharges - allPostSeedRefunds - allPostSeedPayments;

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

  const summary = {
    card: cfg,
    asOfDate: today,
    openKey,
    anchorSource,
    anchorDate: hasSeed ? seedDate : (legacyAnchorIsMidCycle ? legacyAnchorDate : null),
    anchorAmountPiasters: hasExplicitSeed ? cfg.openingBalanceSeed : (validLegacyAnchor ? legacyAnchorPiasters : 0),
    anchorLoggedNetUpToDatePiasters: legacyAnchorIsMidCycle ? loggedNetUpToAnchor : null,
    anchorOpeningCarryPiasters: effectiveOpeningSeed,
    anchorOpeningCycleKey: hasSeed ? seedKey : (legacyAnchorIsMidCycle ? minKey : null),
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
    excludedEntries,
    cutoffMismatches,
    ledgerBreakdown: {
      openingBase: effectiveOpeningSeed,
      allCharges: allPostSeedCharges,
      allRefunds: allPostSeedRefunds,
      allPayments: allPostSeedPayments,
    },
    cashAdvanceLedger,
    cashAdvancePaidEvents,
    hasActiveCashAdvance,
    estimatedCashAdvanceInterestPiasters,
    allocationOrderUnverified: cfg.paymentAllocationOrder === 'cashAdvanceFirst',
    reminders,
  };

  summary.dueNextDiagnostic = buildDueNextDiagnostic(summary);
  return summary;
}

// ---- Due Next diagnostic & algebraic sum proof ---------------------------------------------------------

export function buildDueNextDiagnostic(summary) {
  if (!summary || !summary.card) return null;
  const closed = summary.closedStatements || [];
  const unpaidClosed = closed.filter((s) => Math.max(0, s.totalDue - s.paidAmount) > 0);
  const targetStatements = unpaidClosed.length
    ? unpaidClosed
    : (closed.length ? [closed[closed.length - 1]] : []);
  const targetKeys = new Set(targetStatements.map((s) => s.key));
  const firstTargetKey = targetStatements[0]?.key || '';

  const statements = targetStatements.map((s) => {
    const entries = (s.entries || []).slice();
    const entriesSignedSum = entries.reduce((acc, e) => acc + (Number(e.signedImpactPiasters) || 0), 0);
    const grossCharges = (s.purchases || 0) + (s.cashAdvances || 0) + (s.installments || 0) + (s.fees || 0) + (s.interest || 0);
    const netTransactions = grossCharges - (s.refunds || 0);
    const cyclePaymentsTotal = s.cyclePaymentsTotal || 0;
    const cyclePaymentsAppliedToPrior = (s.cyclePayments || []).reduce((acc, p) => acc + (p.appliedToPriorTotal || 0), 0);
    const prepaymentsApplied = s.prepaymentsApplied || 0;
    const creditCarryApplied = s.creditCarryApplied || 0;
    const anchorOpeningCarry = s.anchorOpeningCarry || 0;
    const calculatedTotalDue = s.calculatedTotalDue ?? s.totalDue;
    const totalDue = s.totalDue || 0;
    const paidAmount = s.paidAmount || 0;
    const remainingDue = Math.max(0, totalDue - paidAmount);
    const isStaticSeedStmt = Boolean(s.isSeed || (s.isAnchorStatement && entries.length === 0 && cyclePaymentsTotal === 0 && creditCarryApplied === 0));
    const formulaLeft = isStaticSeedStmt
      ? anchorOpeningCarry
      : (anchorOpeningCarry + netTransactions - prepaymentsApplied - creditCarryApplied);
    const bankStyleOpeningFormula = isStaticSeedStmt
      ? anchorOpeningCarry
      : ((s.openingBalance || 0) - cyclePaymentsTotal + netTransactions);
    const closingBalance = s.statementClosingBalance ?? ((s.unpaidPriorAfterCyclePayments || 0) + totalDue);

    return {
      key: s.key,
      periodStart: s.periodStart,
      periodEnd: s.periodEnd,
      dueDate: s.dueDate,
      effectivePayByDate: s.effectivePayByDate,
      status: s.status,
      isSeed: Boolean(s.isSeed || s.isSeedStatement),
      isAnchorStatement: Boolean(s.isAnchorStatement),
      locked: Boolean(s.locked),
      openingBalance: s.openingBalance || 0,
      anchorOpeningCarry,
      creditCarryApplied,
      purchases: s.purchases || 0,
      cashAdvances: s.cashAdvances || 0,
      installments: s.installments || 0,
      fees: s.fees || 0,
      interest: s.interest || 0,
      refunds: s.refunds || 0,
      grossCharges,
      netTransactions,
      cyclePaymentsTotal,
      cyclePayments: (s.cyclePayments || []).slice(),
      prepaymentsApplied,
      unpaidPriorAfterCyclePayments: s.unpaidPriorAfterCyclePayments || 0,
      calculatedTotalDue,
      bankTotalDue: s.bankTotalDue ?? null,
      unexplainedDifference: s.unexplainedDifference || 0,
      totalDue,
      statementClosingBalance: closingBalance,
      minimumDue: s.minimumDue || 0,
      paidAmount,
      remainingDue,
      paymentsAppliedDetail: (s.paymentsAppliedDetail || []).slice(),
      entries,
      sumProof: {
        entriesCount: entries.length,
        entriesSignedSum,
        entriesMatchNetTransactions: entriesSignedSum === netTransactions,
        cyclePaymentsAppliedToPrior,
        cyclePaymentsPrepayment: prepaymentsApplied,
        formulaLeft,
        formulaMatchesCalculatedTotalDue: formulaLeft === calculatedTotalDue,
        bankStyleOpeningFormula,
        bankStyleMatchesClosing: (s.bankTotalDue !== null && s.bankTotalDue !== undefined)
          ? true
          : (bankStyleOpeningFormula === closingBalance),
        remainingFormulaMatches: Math.max(0, totalDue - paidAmount) === remainingDue,
      },
    };
  });

  const priorStatements = closed
    .filter((s) => !targetKeys.has(s.key) && (!firstTargetKey || s.key < firstTargetKey))
    .map((s) => ({
      key: s.key,
      periodStart: s.periodStart,
      periodEnd: s.periodEnd,
      openingBalance: s.openingBalance || 0,
      netTransactions: s.netTransactions ?? ((s.purchases || 0) + (s.cashAdvances || 0) + (s.installments || 0) + (s.fees || 0) + (s.interest || 0) - (s.refunds || 0)),
      cyclePaymentsTotal: s.cyclePaymentsTotal || 0,
      totalDue: s.totalDue || 0,
      paidAmount: s.paidAmount || 0,
      unpaid: Math.max(0, (s.totalDue || 0) - (s.paidAmount || 0)),
      status: s.status,
      isSeed: Boolean(s.isSeed || s.isSeedStatement),
      isAnchorStatement: Boolean(s.isAnchorStatement),
      entriesCount: (s.entries || []).length,
    }));

  const cur = summary.currentStatement || null;
  const openRefunds = cur
    ? (cur.entries || []).filter((e) => e.txType === 'refund')
    : [];
  const openCycleSummary = cur
    ? {
        key: cur.key,
        periodStart: cur.periodStart,
        periodEnd: cur.periodEnd,
        purchases: cur.purchases || 0,
        installments: cur.installments || 0,
        fees: cur.fees || 0,
        refunds: cur.refunds || 0,
        net: cur.totalDue || 0,
        postCutoffRefunds: openRefunds,
        entriesCount: (cur.entries || []).length,
      }
    : null;

  const allEntriesCountedInDueNext = statements.flatMap((st) =>
    st.entries.map((e) => ({ ...e, cycleKey: st.key }))
  );
  const allNeedsReviewEntries = (summary.statements || []).flatMap((st) =>
    (st.entries || []).filter((e) => e.needsReview)
  );

  const totalDueNextStatementsDue = statements.reduce((acc, s) => acc + Math.max(0, s.totalDue), 0);
  const totalDueNextPaid = statements.reduce((acc, s) => acc + Math.max(0, s.paidAmount), 0);
  const totalDueNextRemaining = statements.reduce((acc, s) => acc + s.remainingDue, 0);

  return {
    cardId: summary.card.id,
    cardName: summary.card.name || summary.card.accountName,
    cutoffDay: summary.card.cutoffDay,
    dueDay: summary.card.dueDay,
    asOfDate: summary.asOfDate,
    openKey: summary.openKey,
    anchorSource: summary.anchorSource || 'none',
    anchorDate: summary.anchorDate || null,
    anchorAmountPiasters: summary.anchorAmountPiasters || 0,
    anchorLoggedNetUpToDatePiasters: summary.anchorLoggedNetUpToDatePiasters ?? null,
    anchorOpeningCarryPiasters: summary.anchorOpeningCarryPiasters ?? (summary.anchorAmountPiasters || 0),
    anchorOpeningCycleKey: summary.anchorOpeningCycleKey || null,
    statements,
    entries: allEntriesCountedInDueNext,
    priorStatements,
    openCycleSummary,
    cutoffMismatches: (summary.cutoffMismatches || []).slice(),
    needsReviewEntries: allNeedsReviewEntries,
    excludedEntries: (summary.excludedEntries || []).slice(),
    totalDueNextStatementsDue,
    totalDueNextPaid,
    totalDueNextRemaining,
    closedUnpaidTotal: summary.closedUnpaidTotal || 0,
    dueNextMatchesClosedUnpaid: totalDueNextRemaining === (summary.closedUnpaidTotal || 0),
    ledgerIdentity: {
      totalOwed: summary.totalOwed || 0,
      ledgerIdentityTotal: summary.ledgerIdentityTotal || 0,
      matches: (summary.totalOwed || 0) === (summary.ledgerIdentityTotal || 0),
      ...(summary.ledgerBreakdown || { openingBase: 0, allCharges: 0, allRefunds: 0, allPayments: 0 }),
    },
  };
}

export function formatDueNextDiagnosticLog(diag, currency = 'EGP') {
  if (!diag) return 'No billing diagnostic available.';
  const fmt = (p) => formatPiasters(p, currency);
  const lines = [];
  lines.push(`=== Billing Due Next Audit: ${diag.cardName} (as of ${diag.asOfDate}) ===`);
  lines.push(`Cutoff day: ${diag.cutoffDay} | Due day: ${diag.dueDay} | Open cycle: ${diag.openKey}`);
  lines.push(`Anchor: ${diag.anchorSource}${diag.anchorDate ? ` (${diag.anchorDate} = ${fmt(diag.anchorAmountPiasters)})` : ''}`);
  if (diag.anchorSource === 'legacyBalanceAnchorMidCycle' && diag.anchorLoggedNetUpToDatePiasters !== null && diag.anchorLoggedNetUpToDatePiasters !== undefined) {
    lines.push(`  Back-solved opening carry (into ${diag.anchorOpeningCycleKey}): ${fmt(diag.anchorAmountPiasters)} anchor - ${fmt(diag.anchorLoggedNetUpToDatePiasters)} logged <= ${diag.anchorDate} = ${fmt(diag.anchorOpeningCarryPiasters)}`);
  }
  lines.push(`Due Next Total: ${fmt(diag.totalDueNextStatementsDue)} | Paid: ${fmt(diag.totalDueNextPaid)} | Remaining: ${fmt(diag.totalDueNextRemaining)}`);
  lines.push(`Ledger Identity: Total Owed ${fmt(diag.ledgerIdentity.totalOwed)} vs Identity ${fmt(diag.ledgerIdentity.ledgerIdentityTotal)} [${diag.ledgerIdentity.matches ? 'OK' : 'DIFF'}]`);

  for (const st of diag.statements || []) {
    lines.push('');
    lines.push(`--- Statement ${st.key} (${st.periodStart} .. ${st.periodEnd}, due ${st.effectivePayByDate}) [${st.status}] ---`);
    lines.push(`  Opening balance : ${fmt(st.openingBalance)}`);
    lines.push(`  Cycle payments  : -${fmt(st.cyclePaymentsTotal)} (to prior: ${fmt(st.sumProof.cyclePaymentsAppliedToPrior)}, prepay: ${fmt(st.prepaymentsApplied)})`);
    lines.push(`  Gross charges   : +${fmt(st.grossCharges)} (Purchases ${fmt(st.purchases)}, EPP ${fmt(st.installments)}, Fees ${fmt(st.fees)}, Interest ${fmt(st.interest)}, CashAdv ${fmt(st.cashAdvances)})`);
    lines.push(`  Refunds/Credits : -${fmt(st.refunds)}`);
    lines.push(`  Net transactions: ${fmt(st.netTransactions)} (entries sum: ${fmt(st.sumProof.entriesSignedSum)} [${st.sumProof.entriesMatchNetTransactions ? 'OK' : 'MISMATCH'}])`);
    lines.push(`  Statement Total : ${fmt(st.totalDue)} (calc ${fmt(st.calculatedTotalDue)}, bank-style closing ${fmt(st.statementClosingBalance)})`);
    lines.push(`  Paid after close: -${fmt(st.paidAmount)} -> Remaining: ${fmt(st.remainingDue)} [${st.sumProof.remainingFormulaMatches ? 'OK' : 'MISMATCH'}]`);

    if (st.cyclePayments.length) {
      lines.push('  Payments received in cycle:');
      for (const p of st.cyclePayments) {
        lines.push(`    ${p.effectiveDate} | ${fmt(p.amount)} | key=${p.statementKey} | prior=${fmt(p.appliedToPriorTotal)} prepay=${fmt(p.appliedAsPrepayment)} | ${p.description}`);
      }
    }
    if (st.paymentsAppliedDetail.length) {
      lines.push('  Payments applied after close:');
      for (const p of st.paymentsAppliedDetail) {
        lines.push(`    ${p.effectiveDate} | -${fmt(p.amount)} | from cycle ${p.paymentCycleKey} | ${p.onTime ? 'on-time' : 'late'} | ${p.description}`);
      }
    }
    lines.push(`  Counted entries (${st.entries.length}):`);
    for (const e of st.entries) {
      const sign = e.signedImpactPiasters < 0 ? '-' : '+';
      const flags = [
        e.txType,
        `key=${e.statementKey}`,
        e.statementKeyMismatch ? `MISMATCH(expected ${e.computedStatementKey})` : '',
        e.manualStatementOverride ? 'manual' : '',
        e.needsReview ? 'needsReview' : '',
        e.source === 'syntheticEpp' ? 'syntheticEpp' : '',
      ].filter(Boolean).join(', ');
      lines.push(`    ${e.transactionDate} | ${sign}${fmt(Math.abs(e.signedImpactPiasters))} | [${flags}] | ${e.description}`);
    }
  }

  if (diag.cutoffMismatches.length) {
    lines.push('');
    lines.push(`! Cutoff mismatches (${diag.cutoffMismatches.length}):`);
    for (const m of diag.cutoffMismatches) {
      lines.push(`    ${m.date} | ${fmt(m.amountPiasters)} | stamped=${m.stampedStatementKey} vs computed=${m.computedStatementKey} | ${m.description}`);
    }
  }
  if (diag.openCycleSummary && diag.openCycleSummary.postCutoffRefunds.length) {
    lines.push('');
    lines.push(`Post-cutoff refunds in open cycle ${diag.openCycleSummary.key} (NOT netted against Due Next):`);
    for (const r of diag.openCycleSummary.postCutoffRefunds) {
      lines.push(`    ${r.transactionDate} | -${fmt(r.amountPiasters)} | key=${r.statementKey} | ${r.description}`);
    }
  }
  return lines.join('\n');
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

  const beforeCutoff = {
    label: `${calendarMonthKey}-01..${calendarMonthKey}-${pad2(clampedCutoff)}`,
    statementKey: calendarMonthKey,
    total: 0,
    gross: 0,
    refunds: 0,
    net: 0,
    count: 0,
    refundCount: 0,
  };
  const afterCutoff = {
    label: clampedCutoff < lastDay ? `${calendarMonthKey}-${pad2(clampedCutoff + 1)}..${calendarMonthKey}-${pad2(lastDay)}` : '',
    statementKey: addMonthsKey(calendarMonthKey, 1),
    total: 0,
    gross: 0,
    refunds: 0,
    net: 0,
    count: 0,
    refundCount: 0,
  };

  for (const t of transactions || []) {
    if (!t) continue;
    if (t.cardId && t.cardId !== cfg.id) continue;
    const rawType = String(t.txType || t.type || 'purchase');
    if (rawType === 'payment' || (rawType === 'fee' && t.status === 'predicted')) continue;
    if (t.converted || t.convertedToPlanId) continue;
    const d = isValidIsoDate(t.transactionDate) ? t.transactionDate : t.date;
    if (!isValidIsoDate(d) || d.slice(0, 7) !== calendarMonthKey) continue;
    const rawAmt = getTxAmountPiasters(t);
    const stKey = (t.manualStatementOverride && isValidStatementKey(t.statementKey))
      ? t.statementKey
      : statementFor(d, cfg, metaMap).key;
    const bucket = stKey === calendarMonthKey ? beforeCutoff : afterCutoff;
    if (rawType === 'refund') {
      bucket.refunds += Math.abs(rawAmt);
      bucket.refundCount++;
    } else {
      bucket.gross += Math.max(0, rawAmt);
      bucket.count++;
    }
  }

  beforeCutoff.total = beforeCutoff.gross;
  beforeCutoff.net = beforeCutoff.gross - beforeCutoff.refunds;
  afterCutoff.total = afterCutoff.gross;
  afterCutoff.net = afterCutoff.gross - afterCutoff.refunds;
  const calendarTotal = beforeCutoff.gross + afterCutoff.gross;
  const calendarRefunds = beforeCutoff.refunds + afterCutoff.refunds;
  const calendarNet = calendarTotal - calendarRefunds;

  return {
    cardId: cfg.id,
    calendarMonthKey,
    cutoffDay: clampedCutoff,
    calendarTotal,
    calendarRefunds,
    calendarNet,
    beforeCutoff,
    afterCutoff,
  };
}
