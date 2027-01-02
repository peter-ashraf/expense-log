// node tests/installments.test.mjs: installment plan maths, statement cycles and generated entries (js/installments.js)
const m = await import(new URL('../js/installments.js', import.meta.url));
let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL:', msg); } else console.log('ok  :', msg); };
const sum = (a, f) => Math.round(a.reduce((s, x) => s + f(x), 0) * 100) / 100;

// 0%
let r = m.planMath({ principal: 12000, months: 12 });
ok(r.ok && r.monthly === 1000 && r.total === 12000 && r.interest === 0 && r.cost === 0, '0%: 12,000 over 12 months is 1,000 a month, no interest');
ok(r.schedule[11].balance === 0 && r.schedule[5].balance === 6000, '0%: balance after 6 is 6,000 and ends at 0');
r = m.planMath({ principal: 10000, months: 3 });
ok(r.schedule.map((x) => x.amount).join() === '3333.33,3333.33,3333.34' && r.total === 10000, '0%: cents rounding goes on the last installment');

// flat monthly rate (on the original principal)
r = m.planMath({ principal: 12000, months: 12, rateType: 'flat', rate: 1.5 });
ok(r.ok && r.monthly === 1180 && r.interest === 2160 && r.total === 14160, 'flat 1.5%/month: 1,180 a month, 2,160 interest');
ok(sum(r.schedule, (x) => x.principal) === 12000, 'flat: principal parts add up to the purchase');

// annual rate, reducing balance (amortized)
r = m.planMath({ principal: 12000, months: 12, rateType: 'annual', rate: 24 });
ok(r.ok && r.monthly === 1134.72, `amortized 24% APR: monthly ${r.monthly} = 1,134.72 (PMT)`);
ok(r.schedule[0].interest === 240 && r.schedule[11].balance === 0 && sum(r.schedule, (x) => x.principal) === 12000, 'amortized: first interest 240 (2% of 12,000), balance ends at 0');
ok(Math.abs(r.interest - 1616.5) < 0.1 && r.total === sum(r.schedule, (x) => x.amount), `amortized: total interest ${r.interest} ≈ 1,616.5`);
ok(r.schedule[1].interest < r.schedule[0].interest, 'amortized: interest falls as the balance falls');

// admin fee: amount or % of the purchase
r = m.planMath({ principal: 12000, months: 6, feeType: 'pct', fee: 2 });
ok(r.fee === 240 && r.cost === 240 && r.totalCost === 12240, 'fee 2% of 12,000 = 240, total cost of the plan 240');
r = m.planMath({ principal: 12000, months: 6, fee: 300, rateType: 'flat', rate: 1 });
ok(r.fee === 300 && r.interest === 720 && r.cost === 1020, 'fee 300 + flat 1% x 6 = 1,020 cost');

// bank-stated monthly amount
r = m.planMath({ principal: 12000, months: 12, monthly: 1100, rateType: 'annual', rate: 30 });
ok(r.ok && r.monthly === 1100 && r.total === 13200 && r.interest === 1200, 'override 1,100 x 12: interest derived as 1,200 (rate ignored)');
ok(sum(r.schedule, (x) => x.principal) === 12000 && r.schedule[11].balance === 0, 'override: principal still runs down to 0');
ok(!m.planMath({ principal: 12000, months: 12, monthly: 900 }).ok, 'override below the purchase is refused');
ok(!m.planMath({ principal: 0, months: 12 }).ok && !m.planMath({ principal: 100, months: 1 }).ok, 'bad principal / months refused');

// statement cycles
ok(m.cycleKeyOf('2026-12-20', 20) === '2026-12' && m.cycleKeyOf('2026-12-21', 20) === '2027-01', 'closing day 20: the 21st starts the next cycle');
ok(m.cycleKeyOf('2026-12-31', 0) === '2026-12', 'no closing day: calendar month');
let cr = m.cycleRange('2027-03', 30);
ok(cr.from === '2027-03-01' && cr.to === '2027-03-30', `closing day 30 after a short February: ${cr.from}..${cr.to}`);
cr = m.cycleRange('2027-02', 30);
ok(cr.from === '2027-01-31' && cr.to === '2027-02-28', `closing day 30 in February clamps to the 28th: ${cr.from}..${cr.to}`);
ok(m.addMonths('2026-12', 1) === '2027-01' && m.addMonths('2026-01', -1) === '2025-12' && m.monthsBetween('2026-11', '2027-02') === 3, 'month arithmetic');

// plan status, generated entries, payoff
const plan = { id: 'p1', entryId: 'e1', label: 'Laptop Store', account: 'Credit Card', principal: 12000, months: 12, start: '2026-12', fee: 100 };
let st = m.planStatus(plan, '2027-02');
ok(st.paid === 3 && st.remaining === 9000 && st.endKey === '2027-11' && st.nextKey === '2027-03', 'status in Feb: 3/12 billed, 9,000 left, ends Nov 2027');
let ex = m.expectedEntries(plan, 0, '2027-02', '2027-02-10');
ok(ex.length === 4 && ex[0].id === 'inst-p1-1' && ex[2].description === 'Laptop Store · 3/12' && ex[2].date === '2027-02-01', 'three installment entries, dated the 1st, "label · k/N"');
ok(ex[3].id === 'inst-p1-fee' && ex[3].amount === 100 && ex[3].date === '2026-12-01' && ex[3].sub === m.FEE_SUB, 'admin fee is its own entry in the first month');
ok(m.expectedEntries(plan, 25, '2026-12', '2026-12-05')[0].date === '2026-12-25', 'with a closing day the installment is dated on it');
ok(m.expectedEntries(plan, 0, '2026-11', '2026-11-30').length === 0, 'nothing before the first month');
const closed = { ...plan, closed: '2027-02-10', paidOff: 3 };
st = m.planStatus(closed, '2027-06');
ok(st.done && st.remaining === 0 && st.paid === 3 && st.payoff === 9000, 'early payoff after 3: closes the plan, pays the 9,000 left');
ex = m.expectedEntries(closed, 0, '2027-06', '2027-06-01');
ok(ex.length === 6 && ex.some((x) => x.id === 'inst-p1-payoff' && x.amount === 9000 && x.date === '2027-02-10'), 'payoff entry for the remaining principal, no installments after it');
ok(ex.some((x) => x.id === 'inst-p1-settle' && x.amount === 450) && m.planStatus(closed, '2027-06').settleFee === 450, 'no settleFee stored: the default 5% applies (450 on 9,000)');
const closedFee = { ...closed, settleFee: 5 };
ex = m.expectedEntries(closedFee, 0, '2027-06', '2027-06-01');
const sf = ex.find((x) => x.id === 'inst-p1-settle');
ok(sf && sf.amount === 450 && sf.sub === m.FEE_SUB && sf.date === '2027-02-10' && sf.description === 'Laptop Store · early settlement fee', 'payoff makes a separate settlement fee entry (5% of 9,000 = 450, Fees & interest)');
ok(ex.find((x) => x.id === 'inst-p1-payoff').amount === 9000, 'the payoff entry stays the principal only');
ok(!m.expectedEntries({ ...closed, settleFee: 0 }, 0, '2027-06', '2027-06-01').some((x) => x.id === 'inst-p1-settle'), '0% settlement fee: no fee entry');
ok(m.planStatus({ ...plan, settleFee: 2.5 }, '2027-02').settleFee === 225, 'running plan: settlement fee if paid off now (2.5% of 9,000 = 225)');
ok(m.settleFeePct({}) === 5 && m.settleFeePct({ settleFee: '' }) === 5 && m.settleFeePct({ settleFee: 0 }) === 0 && m.settleFeePct({ settleFee: 150 }) === 100, 'settleFee: blank = 5, 0 allowed, capped at 100');
ok(m.planOfEntryId('inst-p1-settle') === 'p1', 'settlement fee entry belongs to its plan');
ok(m.unpaidPrincipal('credit card', [plan, closed], '2027-02') === 9000, 'unpaid principal per card (closed plans hold none)');
ok(m.planOfEntryId('inst-p1-3') === 'p1' && m.planOfEntryId('inst-a-b-fee') === 'a-b' && m.planOfEntryId('x') === '', 'plan id from a generated entry id');

// settle this statement
const entries = [
  { id: 'e1', date: '2026-12-02', amount: 12000, type: 'Expense', category: 'Shopping', account: 'Credit Card', converted: 'p1' },
  { id: 'a', date: '2026-12-05', amount: 500, type: 'Expense', category: 'Food', account: 'Credit Card' },
  { id: 'b', date: '2026-12-07', amount: 200, type: 'Income', category: 'Income', account: 'Credit Card', description: 'Refund - Jumia' },
  { id: 'c', date: '2026-12-08', amount: 999, type: 'Expense', category: 'Food', account: 'Cash' },
  { id: 'd', date: '2026-11-30', amount: 70, type: 'Expense', category: 'Food', account: 'Credit Card' },
];
let s = m.statementFor('Credit Card', 0, entries, [plan], '2026-12-10');
ok(s.key === '2026-12' && s.purchases === 500 && s.credits === 200 && s.installments === 1000 && s.fees === 100 && s.pending === 1100 && s.total === 1400, `statement: 500 + installment 1,000 + fee 100 − 200 = ${s.total}`);
entries.push({ id: 'inst-p1-1', date: '2026-12-01', amount: 1000, type: 'Expense', category: 'Installments', sub: 'Installment', account: 'Credit Card' });
s = m.statementFor('Credit Card', 0, entries, [plan], '2026-12-10');
ok(s.installments === 1000 && s.pending === 100 && s.total === 1400, 'a logged installment is not counted twice');
s = m.statementFor('Credit Card', 4, entries, [plan], '2026-12-10');
ok(s.key === '2027-01' && s.from === '2026-12-05' && s.to === '2027-01-04' && s.purchases === 500 && s.installments === 1000 && s.fees === 0 && s.total === 1300, 'closing day 4: Dec 5 .. Jan 4 cycle, January installment due in it');

// Every Income on a card credits it: payment wording = payment, anything else = refund in the cycle it is dated in
{
  const es = [
    { id: 'p1', date: '2026-12-03', amount: 300, type: 'Expense', category: 'Food', account: 'Credit Card' },
    { id: 'p2', date: '2026-12-04', amount: 700, type: 'Expense', category: 'Shopping', account: 'Credit Card' },
  ];
  const salary = { id: 's', date: '2026-12-01', amount: 24000, type: 'Income', category: 'Salary', account: 'Credit Card', description: 'Salary' };
  let t = m.statementFor('Credit Card', 0, [salary, ...es], [], '2026-12-10');
  ok(t.refunds === 24000 && t.payments === 0 && t.purchases === 1000, `plain income on a card counts as a refund (${t.refunds})`);
  t = m.statementFor('Credit Card', 0, [...es, { id: 'am', date: '2026-12-05', amount: 3895, type: 'Income', category: 'Income', sub: 'Income', description: 'Amazon Marketpl', account: 'Credit Card' }], [], '2026-12-10');
  ok(t.refunds === 3895 && t.payments === 0 && t.total === -2895, `merchant-named income is a refund in its cycle (${t.refunds}, total ${t.total})`);
  t = m.statementFor('Credit Card', 0, [...es, { id: 'r', date: '2026-12-05', amount: 150, type: 'Income', category: 'Refund', account: 'Credit Card' }, { id: 'cp', date: '2026-12-06', amount: 400, type: 'Income', category: 'Income', sub: 'Income', description: 'Card payment', account: 'Credit Card' }], [], '2026-12-10');
  ok(t.credits === 550 && t.total === 450, `a refund (category) and a card payment (description) still credit: ${t.credits}, total ${t.total}`);
  const conv = [...es, { id: 'tv', date: '2026-12-02', amount: 9000, type: 'Expense', category: 'Shopping', account: 'Credit Card' }];
  t = m.statementFor('Credit Card', 0, conv, [{ id: 'pz', entryId: 'tv', account: 'Other', principal: 9000, months: 6, start: '2027-01' }], '2026-12-10');
  ok(t.purchases === 1000 && t.total === 1000, `an original converted by a plan's entryId (no converted flag) is excluded (${t.purchases})`);
}

// available credit (bank credit limit, apart from the monthly budget)
ok(m.availableCredit(0, 1400, 9000) === null && m.availableCredit('', 1400, 9000) === null, 'no credit limit: nothing to show');
ok(m.availableCredit(150000, 1400, 11000) === 137600, 'available credit = 150,000 − 1,400 statement − 11,000 held');
ok(m.availableCredit(150000, -8333.62, 11000) === 147333.62, 'a card in credit adds to it');
ok(m.availableCredit(150000, -311.09, 0) === 150311.09, 'credit balance adds to available credit');
ok(m.availableCredit(10000, 2000, 11000) === -3000, 'over the limit goes negative');


// card credit on the home screen: limit − statement − the FULL unpaid principal (15,199 converted, nothing billed yet)
{
  const card = { name: 'Visa', closingDay: 0, creditLimit: 50000 };
  const big = { id: 'pb', entryId: 'tv', account: 'Visa', principal: 15199, months: 12, start: '2027-01' };
  const es = [
    { id: 'tv', date: '2026-12-03', amount: 15199, type: 'Expense', category: 'Shopping', account: 'Visa', converted: 'pb' },
    { id: 'f', date: '2026-12-04', amount: 800, type: 'Expense', category: 'Food', account: 'Visa' },
  ];
  let c = m.cardCredit(card, es, [big], '2026-12-10');
  ok(c.held === 15199 && c.statement.total === 800 && c.available === 34001, `converted 15,199 starting next month holds all of it: available ${c.available} = 50,000 − 800 − 15,199`);
  // January: installment 1 billed (in the statement) and the held principal drops by its principal part: no double count
  es.push({ id: 'inst-pb-1', date: '2027-01-01', amount: 1266.58, type: 'Expense', category: 'Installments', sub: 'Installment', account: 'Visa' });
  c = m.cardCredit(card, es, [big], '2027-01-10');
  ok(c.statement.total === 1266.58 && c.held === 13932.42 && c.statement.prevDue === 800 && c.available === r2(50000 - 800 - 15199), `Jan: statement 1,266.58 + held 13,932.42 = the 15,199 once, December's 800 still unpaid (available ${c.available})`);
  ok(m.cardCredit({ name: 'Visa' }, es, [big], '2027-01-10').available === null, 'no credit limit: available is null');
}
function r2(n) { return Math.round(n * 100) / 100; }

// payment day
ok(m.billDate('2027-01', 0, 15) === '2027-01-15' && m.billDate('2027-02', 0, 31) === '2027-02-28', 'payDay without closing day: that day of the month, clamped');
ok(m.billDate('2027-01', 20, 10) === '2027-01-10' && m.billDate('2027-01', 20, 25) === '2026-12-25', 'payDay with closing day 20 stays inside the Dec 21 – Jan 20 cycle');
ok(m.billDate('2027-01', 20, 0) === '2027-01-20' && m.billDate('2027-01', 0, '') === '2027-01-01', 'no payDay: closing day, or the 1st (unchanged)');
ok(m.planPayDay({}, 20) === 20 && m.planPayDay({}, 0) === 1 && m.planPayDay({ payDay: 7 }, 20) === 7, 'default payment day: the closing day, else the 1st');
{
  const pp = { id: 'pp', account: 'Visa', principal: 1200, months: 3, start: '2026-11', payDay: 12, fee: 30 };
  const ex = m.expectedEntries(pp, 0, '2026-12', '2026-12-15');
  ok(ex.find((x) => x.id === 'inst-pp-1').date === '2026-11-12' && ex.find((x) => x.id === 'inst-pp-2').date === '2026-12-12' && ex.find((x) => x.id === 'inst-pp-fee').date === '2026-11-12', 'a plan with payDay 12 dates its entries and fee on the 12th');
}

// editing a plan removes the entries it no longer makes
{
  const ed = { id: 'q', account: 'Visa', principal: 12000, months: 12, start: '2026-12', fee: 120 };
  const made = m.expectedEntries(ed, 0, '2026-12', '2026-12-10').map((x) => ({ id: x.id, date: x.date }));
  ok(made.map((x) => x.id).join() === 'inst-q-1,inst-q-fee', 'Dec start: 1/12 and the fee logged');
  ok(m.staleEntryIds(ed, 0, '2026-12', '2026-12-10', made).length === 0, 'nothing stale while the plan is unchanged');
  const moved = { ...ed, start: '2027-01' };
  ok(m.staleEntryIds(moved, 0, '2026-12', '2026-12-10', made).sort().join() === 'inst-q-1,inst-q-fee', 'start moved Dec -> Jan: the Dec 1/12 and fee are removed');
  ok(m.staleEntryIds({ ...ed, fee: 0 }, 0, '2026-12', '2026-12-10', made).join() === 'inst-q-fee', 'fee removed: only the fee entry goes');
  const many = Array.from({ length: 6 }, (_, i) => ({ id: `inst-q-${i + 1}` }));
  ok(m.staleEntryIds({ ...ed, start: '2026-07', months: 4 }, 0, '2026-12', '2026-12-10', many).join() === 'inst-q-5,inst-q-6', 'fewer months: entries past the new end go');
  // closing day 20 on Dec 25: cycle 2027-01 billed Jan 20 is expected but not logged yet (next month) and must stay
  const cd = { id: 'z', account: 'Visa', principal: 1200, months: 3, start: '2027-01' };
  const ex = m.expectedEntries(cd, 20, m.cycleKeyOf('2026-12-25', 20), '2026-12-25');
  ok(ex.some((x) => x.id === 'inst-z-1' && x.date === '2027-01-20'), 'closing day 20: Jan cycle entry expected, dated next month');
  ok(m.staleEntryIds(cd, 20, '2027-01', '2026-12-25', [{ id: 'inst-z-1' }]).length === 0, 'an entry for a future month that is only skipped is never deleted');
  ok(m.staleEntryIds({ ...cd, months: 1 }, 20, '2027-01', '2026-12-25', [{ id: 'inst-z-1' }, { id: 'inst-other-1' }]).length === 0, 'a plan whose maths fail removes nothing; other plans\' entries are ignored');
}

// running balance vs. budget: a converted purchase takes its FULL amount off the running balance in its month; the
// plan's entries only take interest / fees there; the budget ("spent") counts the billed installments only
{
  const plan = { id: 'p1', entryId: 'e1', account: 'Card', principal: 20000, months: 10, rateType: 'flat', rate: 1, fee: 100, start: '2026-12' };
  const plans = [plan];
  const t = m.monthTotals([
    { id: 'e1', type: 'Expense', amount: 20000, converted: 'p1' },
    { id: 'inst-p1-1', type: 'Expense', amount: 2200 },
    { id: 'inst-p1-fee', type: 'Expense', amount: 100 },
    { id: 'x', type: 'Expense', amount: 50 },
    { id: 'i', type: 'Income', amount: 1000 },
  ], plans);
  ok(t.spent === 2350, 'budget counts the installment + fee + other spending, not the converted purchase');
  ok(t.income === 1000, 'income unchanged');
  ok(t.outflow === 20350, 'running balance: full purchase + interest + fee + other, principal not twice');
  const jan = m.monthTotals([{ id: 'inst-p1-2', type: 'Expense', amount: 2200 }], plans);
  ok(jan.spent === 2200 && jan.outflow === 200, 'later months: budget the installment, balance only its interest');
  const byId = new Map([['p1', plan]]);
  ok(m.principalOfEntry({ id: 'inst-p1-payoff', type: 'Expense', amount: 16000 }, byId) === 16000, 'early payoff is all principal');
  ok(m.principalOfEntry({ id: 'inst-p1-settle', type: 'Expense', amount: 800 }, byId) === 0, 'settlement fee counts in full');
  ok(m.monthTotals([{ id: 'inst-zz-1', type: 'Expense', amount: 500 }], plans).outflow === 500, 'an entry whose plan is gone counts in full');
  let out = 20000 + 100;
  for (let k = 1; k <= 10; k++) out += m.monthTotals([{ id: `inst-p1-${k}`, type: 'Expense', amount: 2200 }], plans).outflow;
  ok(out === 22100, 'over the whole plan the balance drops by principal + interest + fee exactly once');
  const unconverted = m.monthTotals([{ id: 'e1', type: 'Expense', amount: 20000 }], []);
  ok(unconverted.spent === 20000 && unconverted.outflow === 20000, 'no plan: spent = outflow');
}

// last statement vs. the open cycle: a payment after a statement closes pays THAT statement
{
  const card = { name: 'CIB', closingDay: 5, creditLimit: 150000 };
  const es = [
    { id: 'o1', date: '2026-10-20', amount: 24000, type: 'Expense', category: 'Shopping', account: 'CIB' },
    { id: 'pay', date: '2026-12-01', amount: 24000, type: 'Income', category: 'Income', description: 'Card payment', account: 'CIB' },
    { id: 'n1', date: '2026-11-10', amount: 19793.91, type: 'Expense', category: 'Food', account: 'CIB' },
    { id: 'n2', date: '2026-11-20', amount: 3895, type: 'Expense', category: 'Shopping', account: 'CIB' },
    { id: 'rf', date: '2026-11-25', amount: 3895, type: 'Income', category: 'Income', description: 'Refund - Amazon', account: 'CIB' },
  ];
  let c = m.cardCredit(card, es, [], '2026-12-02');
  let t = c.statement;
  ok(t.prevFrom === '2026-10-06' && t.prevTo === '2026-11-05' && t.dueDate === '2026-11-30' && t.from === '2026-11-06', `last statement Oct 6 – Nov 5, due Nov 30 (${t.prevFrom}..${t.prevTo}, ${t.dueDate})`);
  ok(t.prevCharges === 24000 && t.prevPaid === 24000 && t.prevDue === 0, `the 24,000 payment settles the last statement (due ${t.prevDue})`);
  ok(t.purchases === 23688.91 && t.refunds === 3895 && t.payments === 0 && t.total === 19793.91, `this cycle: 23,688.91 − 3,895 refund = ${t.total}`);
  ok(c.available === 130206.09, `available 150,000 − 19,793.91 = ${c.available}`);
  // nothing paid yet: the last statement is owed and takes the limit too
  c = m.cardCredit(card, es.filter((e) => e.id !== 'pay'), [], '2026-12-02');
  ok(c.statement.prevDue === 24000 && c.statement.overdue && c.statement.owedNow === 43793.91 && c.available === 106206.09, `unpaid last statement: due 24,000 (overdue), available ${c.available}`);
  // a partial payment, then a later one in the open cycle: oldest balance first, the rest counts against this cycle
  const part = [...es.filter((e) => e.id !== 'pay'),
    { id: 'p1', date: '2026-11-25', amount: 20000, type: 'Income', category: 'Income', description: 'Card payment', account: 'CIB' },
    { id: 'p2', date: '2026-12-03', amount: 10000, type: 'Income', category: 'Income', description: 'Card payment', account: 'CIB' }];
  t = m.statementFor('CIB', 5, part, [], '2026-12-04');
  ok(t.prevPaid === 24000 && t.prevDue === 0 && t.payments === 6000 && t.total === 13793.91, `20,000 + 4,000 settle the statement, 6,000 counts against this cycle (${t.total})`);
  // a payment after the due window, with the statement already settled, counts against the open cycle in full
  t = m.statementFor('CIB', 5, [...es, { id: 'p3', date: '2026-12-03', amount: 5000, type: 'Income', category: 'Income', description: 'Card payment', account: 'CIB' }], [], '2026-12-04');
  ok(t.prevDue === 0 && t.payments === 5000 && t.total === 14793.91, `a later payment lowers this cycle (${t.total})`);
  // overpaying the last statement carries the excess as credit
  t = m.statementFor('CIB', 5, es.map((e) => (e.id === 'pay' ? { ...e, amount: 50000 } : e)), [], '2026-12-02');
  ok(t.prevDue === 0 && t.payments === 26000 && t.total === -6206.09, `overpaid by 26,000: this cycle in credit ${t.total}`);
  // a payment dated inside the last statement's cycle paid the one before it: ignored
  t = m.statementFor('CIB', 5, [...es.filter((e) => e.id !== 'pay'), { id: 'old', date: '2026-10-10', amount: 9000, type: 'Income', category: 'Income', description: 'Card payment', account: 'CIB' }], [], '2026-12-02');
  ok(t.prevDue === 24000 && t.payments === 0, 'a payment inside the last cycle does not pay it');
  // dueDays from the account
  t = m.cardCredit({ ...card, dueDays: 20 }, es, [], '2026-12-02').statement;
  ok(t.dueDate === '2026-11-25' && t.dueDays === 20, `dueDays 20: due ${t.dueDate}`);
}

// running card balance (cardBalance / cardCredit)
{
  const card = { name: 'CIB', type: 'card', closingDay: 25, creditLimit: 150000 };
  const buy = (id, date, amount) => ({ id, date, amount, type: 'Expense', account: 'CIB', category: 'Shopping' });
  const inc = (id, date, amount, description = '') => ({ id, date, amount, type: 'Income', account: 'CIB', category: 'Income', description });
  const anc = { ...card, balanceAnchor: -980.01, balanceAnchorDate: '2026-12-01' };
  let es = [buy('old', '2026-11-20', 5000), buy('p1', '2026-12-02', 3282.17)];
  let c = m.cardCredit(anc, es, [], '2026-12-02');
  ok(c.balance === 2302.16 && c.available === 147697.84 && c.held === 0, `anchor -980.01 + 3,282.17 = ${c.balance}, available ${c.available}`);
  ok(m.cardBalance(anc, [...es, buy('fut', '2026-12-05', 100)], [], '2026-12-02').balance === 2302.16, 'future-dated charges are not in the balance');
  c = m.cardCredit(card, es, [], '2026-12-02');
  ok(c.balance === 8282.17 && c.available === 141717.83, `no anchor: all history summed (${c.balance})`);
  es = [buy('a', '2025-01-10', 1000), inc('r', '2025-02-01', 300, 'Amazon refund'), inc('p', '2026-11-30', 500, 'Card payment'), inc('x', '2026-12-01', 400)];
  ok(m.cardBalance(card, es, [], '2026-12-02').balance === -200, 'every Income lowers the balance (payments and refunds alike)');
  ok(m.cardBalance({ ...card, closingDay: 0 }, [{ ...buy('o', '2026-11-01', 999), account: 'Other' }], [], '2026-12-02').balance === 0, 'other accounts ignored');
}

// amount due = min(prevDue, max(0, running balance))
{
  const card = { name: 'CIB', type: 'card', closingDay: 5, creditLimit: 150000 };
  const es = [{ id: 'a', date: '2026-10-20', amount: 10000, type: 'Expense', account: 'CIB', category: 'Shopping' }];
  let c = m.cardCredit(card, es, [], '2026-12-02');
  ok(c.statement.prevDue === 10000 && c.due === 10000, `balance covers it: due ${c.due}`);
  c = m.cardCredit({ ...card, balanceAnchor: 4000, balanceAnchorDate: '2026-12-01' }, es, [], '2026-12-02');
  ok(c.due === 4000, `balance 4,000 < prevDue: due ${c.due}`);
  c = m.cardCredit({ ...card, balanceAnchor: -500, balanceAnchorDate: '2026-12-01' }, es, [], '2026-12-02');
  ok(c.due === 0 && !c.overdue, `balance <= 0: nothing due (${c.due})`);
}

// Fix Round 2: validateFirstBillDate & classifyInflow refinements
{
  const bad = m.validateFirstBillDate('2027-01', 8, 15, '2026-12-20');
  ok(!bad.ok && bad.firstDate === '2026-12-15' && bad.suggestedStart === '2027-02' && bad.suggestedDate === '2027-01-15', `validateFirstBillDate catches payDay before purchase: ${bad.firstDate} < 2026-12-20 -> ${bad.suggestedStart} (${bad.suggestedDate})`);
  const good = m.validateFirstBillDate('2027-01', 8, 8, '2026-12-20');
  ok(good.ok && good.firstDate === '2027-01-08', 'validateFirstBillDate accepts firstDate >= purchaseDate');
  ok(m.classifyInflow({ type: 'Income', description: 'Bank settlement', category: 'Income' }, { accountType: 'cash' }) === 'cardPayment', 'classifyInflow treats settlement as cardPayment');
  ok(m.classifyInflow({ type: 'Income', description: 'Credit adjustment', category: 'Income' }, { accountType: 'cash' }) === 'refund', 'classifyInflow treats adjustment as refund');
  ok(m.classifyInflow({ type: 'Income', description: 'Salary', category: 'Salary' }, { accountType: 'cash' }) === 'realIncome', 'classifyInflow keeps Salary as realIncome');
}

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
