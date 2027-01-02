// Credit-card installment plans: the plan maths, statement cycles and the monthly entries a plan generates.
// Pure functions (no store, no DOM) so tests/installments.test.mjs can run them in node.
//
// A plan converts one card Expense (the "original") into N monthly installments. The original stays in its month but
// counts as 0 in every total; each billed month gets one generated entry "<label> · k/N" (category Installments) on the
// card, with deterministic ids so two phones generating the same month never duplicate it:
//   inst-<planId>-<k>      the k-th installment (principal + interest)
//   inst-<planId>-fee      the one-time admin fee, in the first installment's month
//   inst-<planId>-payoff   early payoff: the remaining principal, dated the payoff day
// Plan fields (also the "Installments" sheet tab): id, entryId, label, account, principal, months,
// rateType ('' = 0% | 'flat' = % of the principal per month | 'annual' = APR, reducing balance), rate,
// feeType ('' = amount | 'pct' = % of the principal), fee, start ('YYYY-MM', the statement cycle of installment 1),
// monthly (the bank's stated monthly amount, 0 = work it out), closed ('YYYY-MM-DD' of an early payoff, '' = running),
// paidOff (installments billed before the payoff), settleFee (early settlement fee, % of the principal still owed at
// payoff; CIB charges 5%, "might vary in some campaigns"; blank = 5, 0 allowed), payDay (day of the month the plan's
// installments are billed on, 1-31; blank/0 = the card's closing day, or the 1st without one).
export const DEFAULT_SETTLE_FEE = 5;
export const settleFeePct = (p) => {
  const v = p && p.settleFee;
  if (v === '' || v === null || v === undefined || !Number.isFinite(Number(v))) return DEFAULT_SETTLE_FEE;
  return Math.min(100, Math.max(0, Number(v)));
};

export const TERMS = [3, 6, 9, 12, 18, 24, 36];
export const INST_CATEGORY = 'Installments';
export const INST_SUB = 'Installment';
export const FEE_SUB = 'Fees & interest';
export const DEFAULT_THRESHOLD = 5000;

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function addMonths(key, n) {
  const [y, m] = String(key).split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}
export const monthsBetween = (a, b) => {   // b - a in months
  const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number);
  return (yb - ya) * 12 + (mb - ma);
};
const validDay = (d) => { const n = Math.round(Number(d)); return n >= 1 && n <= 31 ? n : 0; };

// ---- statement cycles. No closing day: the calendar month. Closing day D: the cycle keyed M ends on day D of month M
// (or its last day when shorter) and starts the day after the previous cycle closed.
export function closeDate(key, closingDay) {
  const [y, m] = key.split('-').map(Number);
  const d = validDay(closingDay);
  return `${key}-${pad(d ? Math.min(d, dim(y, m)) : dim(y, m))}`;
}
export function cycleKeyOf(date, closingDay) {
  const key = String(date).slice(0, 7);
  if (!validDay(closingDay)) return key;
  return String(date) <= closeDate(key, closingDay) ? key : addMonths(key, 1);
}
function dayAfter(date) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
export function cycleRange(key, closingDay) {
  if (!validDay(closingDay)) return { from: `${key}-01`, to: closeDate(key, 0) };
  return { from: dayAfter(closeDate(addMonths(key, -1), closingDay)), to: closeDate(key, closingDay) };
}
// The day a cycle's installment entry is dated: the plan's payment day when it has one, else the statement's closing
// day, or the 1st of a calendar month. A payment day always lands inside the cycle: with closing day 20, payment day 25
// of the cycle keyed 2027-01 is 2026-12-25 (the cycle runs Dec 21 – Jan 20); a short month clamps to its last day.
export function billDate(key, closingDay, payDay) {
  const pd = validDay(payDay);
  if (!pd) return validDay(closingDay) ? closeDate(key, closingDay) : `${key}-01`;
  const on = (k) => { const [y, m] = k.split('-').map(Number); return `${k}-${pad(Math.min(pd, dim(y, m)))}`; };
  if (!validDay(closingDay)) return on(key);
  const d = on(key);
  return d <= closeDate(key, closingDay) ? d : on(addMonths(key, -1));
}
export function validateFirstBillDate(startKey, closingDay, payDay, purchaseDate) {
  const firstDate = billDate(startKey, closingDay, payDay);
  if (!purchaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate) || !firstDate) {
    return { ok: true, firstDate, purchaseDate: purchaseDate || '', suggestedStart: startKey, suggestedDate: firstDate };
  }
  if (firstDate >= purchaseDate) {
    return { ok: true, firstDate, purchaseDate, suggestedStart: startKey, suggestedDate: firstDate };
  }
  let suggestedStart = startKey;
  for (let i = 1; i <= 12; i++) {
    const cand = addMonths(startKey, i);
    if (billDate(cand, closingDay, payDay) >= purchaseDate) {
      suggestedStart = cand;
      break;
    }
  }
  return {
    ok: false,
    firstDate,
    purchaseDate,
    suggestedStart,
    suggestedDate: billDate(suggestedStart, closingDay, payDay),
  };
}
// The payment day a plan uses (what the convert sheet shows as its default too): its own, else the closing day, else 1.
export const planPayDay = (plan, closingDay) => validDay(plan && plan.payDay) || validDay(closingDay) || 1;

// ---- the maths. Every amount is rounded to cents; the last installment takes the rounding so the parts add up.
export function planMath(p) {
  const P = r2(p.principal);
  const n = Math.round(Number(p.months));
  const rate = Number(p.rate) || 0;
  const type = p.rateType === 'flat' || p.rateType === 'annual' ? p.rateType : '';
  const override = r2(p.monthly);
  if (!(P > 0)) return { ok: false, error: 'The purchase amount must be more than zero.' };
  if (!(n >= 2 && n <= 120)) return { ok: false, error: 'Months must be 2 to 120.' };
  if (rate < 0 || rate > 100) return { ok: false, error: 'The rate must be 0 to 100%.' };
  const fee = p.feeType === 'pct' ? r2((P * (Number(p.fee) || 0)) / 100) : r2(p.fee);
  if (fee < 0) return { ok: false, error: 'The fee cannot be negative.' };
  const evenPrin = r2(P / n);
  const prinOf = (k) => (k === n ? r2(P - evenPrin * (n - 1)) : evenPrin);
  const schedule = [];
  let bal = P;
  if (override > 0) {
    // a bank rounds its monthly amount, so it may fall short by up to a cent a month: the last one takes the rest
    if (r2(override * n) < r2(P - n * 0.01)) return { ok: false, error: 'The monthly amount × months is less than the purchase.' };
    for (let k = 1; k <= n; k++) {
      const pr = prinOf(k);
      bal = r2(bal - pr);
      const amt = k === n ? Math.max(override, pr) : override;
      schedule.push({ n: k, amount: amt, principal: pr, interest: r2(amt - pr), balance: bal });
    }
  } else if (type === 'annual' && rate > 0) {
    const i = rate / 1200;
    const pay = r2((P * i) / (1 - Math.pow(1 + i, -n)));
    for (let k = 1; k <= n; k++) {
      const int = r2(bal * i);
      const pr = k === n ? bal : r2(pay - int);
      bal = r2(bal - pr);
      schedule.push({ n: k, amount: k === n ? r2(pr + int) : pay, principal: pr, interest: int, balance: bal });
    }
  } else {
    const int = type === 'flat' ? r2((P * rate) / 100) : 0;
    for (let k = 1; k <= n; k++) {
      const pr = prinOf(k);
      bal = r2(bal - pr);
      schedule.push({ n: k, amount: r2(pr + int), principal: pr, interest: int, balance: bal });
    }
  }
  const total = r2(schedule.reduce((s, x) => s + x.amount, 0));
  const interest = r2(total - P);
  return { ok: true, principal: P, months: n, monthly: schedule[0].amount, schedule, total, interest, fee, cost: r2(interest + fee), totalCost: r2(total + fee) };
}

// ---- where a plan stands in a given cycle (`nowKey`: the card's current statement cycle)
export function planStatus(plan, nowKey) {
  const m = planMath(plan);
  if (!m.ok) return { ok: false, error: m.error, paid: 0, months: Number(plan.months) || 0, remaining: 0, monthly: 0, endKey: plan.start, done: true };
  const n = m.months;
  const endKey = addMonths(plan.start, n - 1);
  const closed = /^\d{4}-\d{2}-\d{2}$/.test(String(plan.closed || ''));
  const billed = Math.max(0, Math.min(n, monthsBetween(plan.start, nowKey) + 1));
  const paid = closed ? Math.min(n, Math.max(0, Math.round(Number(plan.paidOff) || 0))) : billed;
  const remaining = closed ? 0 : paid ? m.schedule[paid - 1].balance : m.principal;
  const nextKey = !closed && paid < n ? addMonths(plan.start, paid) : '';
  const payoff = closed ? r2(m.schedule[paid - 1] ? m.schedule[paid - 1].balance : m.principal) : 0;
  // what an early payoff costs now (or cost, once closed): the principal still owed + the settlement fee on it
  const owed = closed ? payoff : remaining;
  const settleFee = r2((owed * settleFeePct(plan)) / 100);
  return { ok: true, math: m, paid, months: n, remaining, monthly: m.monthly, endKey, nextKey, closed, done: closed || paid >= n, payoff, settleFee };
}

// Splits a plan's schedule into posted slices (k <= paid) and unposted slices (k > paid when not closed).
export function postedVsUnpostedSlices(plan, nowKey, closingDay = 0) {
  const st = planStatus(plan, nowKey);
  if (!st.ok) {
    return { ok: false, error: st.error, posted: [], unposted: [], postedPrincipal: 0, unpostedPrincipal: 0, postedTotal: 0, unpostedTotal: 0 };
  }
  const posted = [];
  const unposted = [];
  for (let k = 1; k <= st.months; k++) {
    const x = st.math.schedule[k - 1];
    const statementKey = addMonths(plan.start, k - 1);
    const slice = {
      id: `inst-${plan.id}-${k}`,
      n: k,
      statementKey,
      date: billDate(statementKey, closingDay, plan.payDay),
      amount: x.amount,
      principal: x.principal,
      interest: x.interest,
      balance: x.balance,
    };
    if (k <= st.paid) posted.push(slice);
    else if (!st.closed) unposted.push(slice);
  }
  const sum = (list, f) => r2(list.reduce((s, item) => s + f(item), 0));
  return {
    ok: true,
    closed: st.closed,
    paid: st.paid,
    months: st.months,
    posted,
    unposted,
    postedPrincipal: sum(posted, (x) => x.principal),
    unpostedPrincipal: sum(unposted, (x) => x.principal),
    postedTotal: sum(posted, (x) => x.amount),
    unpostedTotal: sum(unposted, (x) => x.amount),
  };
}

// The entries a plan should have produced by cycle `nowKey` (what the store makes sure exist, by id).
export function expectedEntries(plan, closingDay, nowKey, today) {
  const st = planStatus(plan, nowKey);
  if (!st.ok) return [];
  const label = String(plan.label || 'Installment plan').trim();
  const base = { type: 'Expense', category: INST_CATEGORY, account: plan.account || '' };
  const out = [];
  for (let k = 1; k <= st.paid; k++) {
    const x = st.math.schedule[k - 1];
    out.push({ ...base, id: `inst-${plan.id}-${k}`, date: billDate(addMonths(plan.start, k - 1), closingDay, plan.payDay), description: `${label} · ${k}/${st.months}`, amount: x.amount, sub: INST_SUB });
  }
  if (st.math.fee > 0 && (st.paid >= 1 || st.closed)) {
    out.push({ ...base, id: `inst-${plan.id}-fee`, date: billDate(plan.start, closingDay, plan.payDay), description: `${label} · admin fee`, amount: st.math.fee, sub: FEE_SUB });
  }
  if (st.closed && st.payoff > 0) {
    out.push({ ...base, id: `inst-${plan.id}-payoff`, date: plan.closed || today, description: `${label} · early payoff`, amount: st.payoff, sub: INST_SUB });
    if (st.settleFee > 0) out.push({ ...base, id: `inst-${plan.id}-settle`, date: plan.closed || today, description: `${label} · early settlement fee`, amount: st.settleFee, sub: FEE_SUB });
  }
  return out;
}
// Entries a plan made earlier that it no longer makes (the plan was edited: start moved later, fewer months, fee taken
// off...): their ids, to delete. Only ids missing from the FULL expected list count, so an entry the plan still makes
// (even one dated next month, which the store does not log yet) is never removed. A plan whose maths fail removes nothing.
export function staleEntryIds(plan, closingDay, nowKey, today, entries) {
  if (!planStatus(plan, nowKey).ok) return [];
  const want = new Set(expectedEntries(plan, closingDay, nowKey, today).map((x) => x.id));
  return entries.filter((e) => planOfEntryId(e.id) === String(plan.id) && !want.has(e.id)).map((e) => e.id);
}
export const planOfEntryId = (id) => { const m = /^inst-(.+)-(\d+|fee|payoff|settle)$/.exec(String(id || '')); return m ? m[1] : ''; };

// ---- "Settle this statement": card charges in the cycle + installments / fees due in it that are not logged yet
// − refunds and payments credited in it. `entries`: every entry of the app (converted originals carry `converted`).
// The app has no transfer type: a card payment or a refund is an `Income` entry, exactly like salary, and new entries
// default to the first account (the card). So on a card account EVERY Income entry credits the statement, as one of:
//   PAYMENT: the category / sub / description says (credit) card / statement / bill payment, or سداد (the bank SMS
//     logger writes "Card payment"). Payments settle the last closed statement first.
//   REFUND: any other Income on the card (a merchant refund such as "Amazon Marketpl", "Refund", plain income...). It
//     lowers the cycle it is dated in.
// A converted original (`converted`, or the entryId of a plan, as monthTotals does) is skipped.
const PAYMENT_RE = /(?:card|credit card|statement|bill)\s+payment|سداد|\bsettlement\b|تسوية/i;
export const isCardCredit = (e) => e.type === 'Income';
export const DEFAULT_DUE_DAYS = 25;
export const dueDaysOf = (account) => { const n = Math.round(Number(account && account.dueDays)); return n >= 1 && n <= 60 ? n : DEFAULT_DUE_DAYS; };
// A card credit that pays a statement (payment wording in category / sub / description); every other card Income is a refund.
export const isPayment = (e) => isCardCredit(e) && [e.category, e.sub, e.description].some((t) => PAYMENT_RE.test(String(t || '')));
const REFUND_RE = /\b(refund|cashback|reversal|chargeback|return(?:ed)?|adjustment)\b|credit\s*memo|استرداد|مرتجع/i;
// A card credit that gives money back for a purchase (it lowers the cycle it is dated in): any Income that is not a payment.
export const isRefund = (e) => isCardCredit(e) && !isPayment(e);
// Classifies an Income entry as 'cardPayment', 'refund', 'realIncome', or null (non-income / converted).
export function classifyInflow(e, { accountType = '', meta = null } = {}) {
  if (!e || e.type !== 'Income' || e.converted) return null;
  if (meta && meta.txType === 'payment') return 'cardPayment';
  if (meta && meta.txType === 'refund') return 'refund';
  const text = [e.category, e.sub, e.description, e.seller];
  if (text.some((t) => PAYMENT_RE.test(String(t || '')))) return 'cardPayment';
  if (text.some((t) => REFUND_RE.test(String(t || '')))) return 'refund';
  if (accountType === 'card') return 'refund';
  return 'realIncome';
}
function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

// The card as a bank runs it ("up to 55 days interest-free"): each cycle closes on the closing day into a statement
// that is due `dueDays` later (default 25). Two cycles matter:
//   last statement (prevFrom..prevTo): its charges − its refunds, paid by card payments dated AFTER it closed
//     (a payment dated inside that cycle paid the statement before it, so it is ignored). Payments go to the oldest
//     balance first, as banks apply them, so a payment after the due date still settles it first. prevDue = what is
//     still unpaid; anything paid beyond it carries to the open cycle as `payments`.
//   open cycle (from..to): charges − refunds dated in it − payments beyond the last statement − `carried` (a last
//     statement that ended in credit). `total` is what the next statement will be so far (negative = in credit).
// Statements before the last one are taken as settled.
export function statementFor(accountName, closingDay, entries, plans, today, dueDays) {
  const key = cycleKeyOf(today, closingDay);
  const prevKey = addMonths(key, -1);
  const { from, to } = cycleRange(key, closingDay);
  const { from: prevFrom, to: prevTo } = cycleRange(prevKey, closingDay);
  const dd = (() => { const n = Math.round(Number(dueDays)); return n >= 1 && n <= 60 ? n : DEFAULT_DUE_DAYS; })();
  const dueDate = addDays(prevTo, dd);
  const acc = String(accountName).toLowerCase();
  const cyc = () => ({ purchases: 0, installments: 0, fees: 0, refunds: 0 });
  const open = cyc(), prev = cyc();
  let paidAfter = 0, pending = 0;
  const have = new Set();
  const planned = new Set((plans || []).map((p) => String(p.entryId)));
  for (const e of entries) {
    if (String(e.account).toLowerCase() !== acc) continue;
    have.add(e.id);
    if (e.date < prevFrom || e.date > to || e.converted || planned.has(String(e.id))) continue;
    const c = e.date >= from ? open : prev;
    if (e.type === 'Income') {
      if (!isCardCredit(e)) continue;
      if (isRefund(e)) c.refunds += e.amount;
      else if (c === open) paidAfter += e.amount;   // a payment inside the last statement's cycle paid an older one
    } else if (e.category === INST_CATEGORY && e.sub === FEE_SUB) c.fees += e.amount;
    else if (e.category === INST_CATEGORY || planOfEntryId(e.id)) c.installments += e.amount;
    else c.purchases += e.amount;
  }
  for (const p of plans || []) {
    if (String(p.account).toLowerCase() !== acc) continue;
    for (const x of expectedEntries(p, closingDay, key, today)) {
      if (have.has(x.id)) continue;
      const k = cycleKeyOf(x.date, closingDay);
      const c = k === key ? open : k === prevKey ? prev : null;
      if (!c) continue;
      if (x.sub === FEE_SUB) c.fees += x.amount; else c.installments += x.amount;
      if (c === open) pending += x.amount;
    }
  }
  const prevCharges = r2(prev.purchases + prev.installments + prev.fees);
  const prevNet = r2(prevCharges - prev.refunds);
  const prevPaid = r2(Math.min(paidAfter, Math.max(0, prevNet)));
  const prevDue = r2(Math.max(0, prevNet - prevPaid));
  const payments = r2(paidAfter - prevPaid);
  const carried = r2(Math.max(0, -prevNet));
  const refunds = r2(open.refunds);
  const total = r2(open.purchases + open.installments + open.fees - refunds - payments - carried);
  return {
    key, from, to, purchases: r2(open.purchases), installments: r2(open.installments), fees: r2(open.fees),
    refunds, payments, carried, credits: r2(refunds + payments + carried), pending: r2(pending), total,
    prevKey, prevFrom, prevTo, dueDays: dd, dueDate, prevCharges, prevRefunds: r2(prev.refunds), prevPaid, prevDue,
    overdue: prevDue > 0 && String(today) > dueDate, owedNow: r2(prevDue + Math.max(0, total)),
  };
}

// What the card owes right now, as the bank keeps it: a running balance over all time, not per cycle.
//   balance = anchor (the bank's "outstanding" on anchorDate; negative = in credit; 0 without one)
//           + card charges dated after anchorDate (all history without an anchor) and on or before today
//             (expenses on the account, converted originals excluded, plan installment / fee entries included)
//           + plan installments / fees due by the open cycle that are not logged yet
//           − every Income on the account in the same range (payments and refunds alike, no classification needed).
export function cardBalance(account, entries, plans, today) {
  const acc = String(account && account.name).toLowerCase();
  const cd = (account && account.closingDay) || 0;
  const anchorDate = /^\d{4}-\d{2}-\d{2}$/.test(String((account && account.balanceAnchorDate) || '')) ? account.balanceAnchorDate : '';
  const anchor = anchorDate ? Number(account.balanceAnchor) || 0 : 0;
  const after = (d) => (!anchorDate || d > anchorDate) && d <= today;
  const planned = new Set((plans || []).map((p) => String(p.entryId)));
  const have = new Set();
  let bal = anchor, pending = 0;
  for (const e of entries || []) {
    if (String(e.account).toLowerCase() !== acc) continue;
    have.add(e.id);
    if (!after(String(e.date))) continue;
    const a = Number(e.amount) || 0;
    if (e.type === 'Income') { if (!e.converted) bal -= a; continue; }
    if (e.converted || planned.has(String(e.id))) continue;
    bal += a;
  }
  const key = cycleKeyOf(today, cd);
  for (const p of plans || []) {
    if (String(p.account).toLowerCase() !== acc) continue;
    for (const x of expectedEntries(p, cd, key, today)) {
      if (have.has(x.id) || cycleKeyOf(x.date, cd) > key) continue;
      if (anchorDate && x.date <= anchorDate) continue;
      bal += x.amount; pending += x.amount;
    }
  }
  return { balance: r2(bal), anchor: r2(anchor), anchorDate, pending: r2(pending) };
}

// "Available credit" on a card with a credit limit: the limit − the running balance (in credit, i.e. negative,
// ADDS to it) − installment principal not billed yet.
export function availableCredit(creditLimit, balance, held) {
  const lim = Number(creditLimit) || 0;
  if (!(lim > 0)) return null;
  return r2(lim - (Number(balance) || 0) - (Number(held) || 0));
}

// Principal still owed on a card's running plans after what is billed so far: it holds part of the card's limit.
export function unpaidPrincipal(accountName, plans, nowKey) {
  const acc = String(accountName).toLowerCase();
  return r2(plans.filter((p) => String(p.account).toLowerCase() === acc).reduce((s, p) => s + planStatus(p, nowKey).remaining, 0));
}

// A card's credit picture for the home screen and the statement card: the cycle view (statement, for "this cycle so
// far" and the last statement / due date), the running balance, the installment principal still held and what is
// left of the credit limit (null without one).
export function cardCredit(account, entries, plans, today) {
  const cd = (account && account.closingDay) || 0;
  const statement = statementFor(account.name, cd, entries, plans, today, account && account.dueDays);
  const balance = cardBalance(account, entries, plans, today).balance;
  const held = unpaidPrincipal(account.name, plans, statement.key);
  // the bank owes nothing on a statement while the running balance is ≤ 0: due = min(prevDue, max(0, balance))
  const due = r2(Math.min(statement.prevDue, Math.max(0, balance)));
  return { statement, balance, held, due, overdue: due > 0 && statement.overdue, available: availableCredit(account.creditLimit, balance, held) };
}

// ---- running balance vs. budget. A converted purchase is money that left the card in its month, so the running
// "Available" balance (carried month to month) takes the FULL original amount when it is bought. The plan's generated
// entries then must not take that principal again: each counts only what goes beyond principal (interest inside an
// installment, the admin fee, the early settlement fee). The budget ("spent") is the other way round: it counts the
// installments billed that month and never the converted original.
//   spent   = Σ expenses, converted originals excluded               (budget meter, "Spent")
//   outflow = spent + converted originals − principal inside plan entries   (running balance / carry-forward)
// Principal inside a plan entry: inst-<p>-k → schedule[k-1].principal, inst-<p>-payoff → its whole amount (it is the
// principal still owed), -fee / -settle → 0. An entry whose plan is gone counts in full (its original counts in full
// again too, so nothing is lost or doubled). Never more than the entry's own amount.
export function principalOfEntry(e, plansById) {
  const m = /^inst-(.+)-(\d+|fee|payoff|settle)$/.exec(String((e && e.id) || ''));
  if (!m || e.type === 'Income') return 0;
  const p = plansById.get(m[1]);
  if (!p) return 0;
  const amt = Number(e.amount) || 0;
  if (m[2] === 'payoff') return amt;
  if (m[2] === 'fee' || m[2] === 'settle') return 0;
  const pm = planMath(p);
  const x = pm.ok && pm.schedule[Number(m[2]) - 1];
  return x ? Math.max(0, Math.min(amt, x.principal)) : 0;
}
export function monthTotals(entries, plans, opts = null) {
  const byId = plans instanceof Map ? plans : new Map((plans || []).map((p) => [String(p.id), p]));
  const converted = new Set([...byId.values()].map((p) => String(p.entryId)));
  const typeByAcc = new Map();
  if (opts && Array.isArray(opts.accounts)) {
    for (const a of opts.accounts) {
      if (a && a.name) typeByAcc.set(String(a.name).toLowerCase(), a.type || '');
    }
  }
  const ledgerMeta = (opts && opts.ledgerMeta) || {};
  let spent = 0, income = 0, outflow = 0, realIncome = 0, cardPayments = 0, refunds = 0;
  for (const e of entries) {
    const a = Number(e.amount) || 0;
    if (e.type === 'Income') {
      if (!e.converted) {
        income += a;
        const kind = classifyInflow(e, {
          accountType: typeByAcc.get(String(e.account || '').toLowerCase()) || '',
          meta: ledgerMeta[e.id] || null,
        });
        if (kind === 'cardPayment') cardPayments += a;
        else if (kind === 'refund') refunds += a;
        else realIncome += a;
      }
      continue;
    }
    if (e.converted || converted.has(String(e.id))) { outflow += a; continue; }
    spent += a;
    outflow += a - principalOfEntry(e, byId);
  }
  return {
    spent: r2(spent),
    income: r2(income),
    outflow: r2(outflow),
    realIncome: r2(realIncome),
    cardPayments: r2(cardPayments),
    refunds: r2(refunds),
  };
}

// ---- a bank's "installment approved" SMS (parseInstallmentSms in quick.js) arrives after the purchase was logged.
// Which logged card expense does it convert? Same amount (±0.01), a card account (the one whose Card last 4 digits, else whose name, carries the
// digits when any does), dated in the 30 days up to the SMS, not already converted; a seller / note matching the shop
// narrows several candidates down. Returns the candidates, best first.
const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !/^\d+$/.test(w));
export function merchantMatches(a, b) {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return false;
  const ja = x.join(' '), jb = y.join(' ');
  return ja.includes(jb) || jb.includes(ja) || x.some((w) => y.some((v) => w === v || (w.length >= 4 && v.length >= 4 && (w.startsWith(v) || v.startsWith(w)))));
}
const dayNum = (d) => Date.parse(String(d).slice(0, 10) + 'T00:00:00Z') / 86400000;
export function matchInstallmentEntries(info, entries, accounts, plans, smsDate) {
  const live = (accounts || []).filter((a) => !a.archived);
  const cards = live.filter((a) => a.type === 'card');
  const exact = info.last4 ? cards.filter((a) => String(a.last4 || '') === info.last4) : [];
  const byName = info.last4 && !exact.length ? cards.filter((a) => String(a.name || '').includes(info.last4)) : [];
  const allowed = new Set((exact.length ? exact : byName.length ? byName : cards).map((a) => String(a.name).toLowerCase()));
  const used = new Set((plans || []).map((p) => String(p.entryId || '')).filter(Boolean));
  const end = dayNum(smsDate);
  const cands = (entries || []).filter((e) => {
    if (!e || e.type !== 'Expense' || used.has(String(e.id)) || e.instPlan || planOfEntryId(e.id)) return false;
    if (Math.abs((Number(e.amount) || 0) - info.principal) > 0.011) return false;
    if (allowed.size && !allowed.has(String(e.account || '').toLowerCase())) return false;
    const gap = end - dayNum(e.date);
    return gap >= -1 && gap <= 30;
  });
  const named = cands.filter((e) => merchantMatches(info.merchant, e.seller) || merchantMatches(info.merchant, e.description));
  const pool = named.length ? named : cands;
  return pool.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

// The plan an installment SMS describes, converting `entry`. The first installment date picks the statement cycle the
// plan starts in (the card's closing day when it has one) and its day of the month is the payment day.
export function planFromInstallmentSms(info, entry, closingDay) {
  const first = info.firstDate || '';
  const start = first ? cycleKeyOf(first, closingDay) : addMonths(String(entry.date).slice(0, 7), 1);
  return {
    entryId: String(entry.id), label: info.merchant || entry.seller || entry.description || 'Installment plan', account: entry.account,
    principal: info.principal, months: info.months, monthly: info.monthly || 0, start,
    payDay: first ? Number(first.slice(8, 10)) : 0,
  };
}
