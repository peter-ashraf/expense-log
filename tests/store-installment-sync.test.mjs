import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
  clear: () => { mem.clear(); },
};
globalThis.window = {
  addEventListener: () => {},
  removeEventListener: () => {},
};
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });

const store = await import('../js/store.js');
const { todayStr, monthKeyOf } = await import('../js/util.js');

const today = todayStr();
const thisMonth = monthKeyOf(today);

// Seed local storage with a connected config and snapshot containing 1 card account, 1 converted purchase, and 1 installment plan.
mem.set('el:cfg', JSON.stringify({ url: 'https://example.com/exec', key: 'k' }));
mem.set('el:snap', JSON.stringify({
  categories: { order: ['Shopping', 'Installments'], map: { Shopping: ['Electronics'], Installments: ['Installment', 'Fees & interest'] } },
  accounts: [{ name: 'CIB', type: 'card', closingDay: 25, creditLimit: 100000 }],
  firstStart: 0,
  months: [thisMonth],
  installmentsSupported: true,
  installments: [
    {
      id: 'plan-1',
      entryId: 'tx-1',
      label: 'Laptop',
      account: 'CIB',
      principal: 12000,
      months: 12,
      rateType: '',
      rate: 0,
      feeType: '',
      fee: 0,
      start: thisMonth,
      monthly: 1000,
      closed: '',
      paidOff: 0,
      settleFee: 5,
      payDay: 25,
    },
  ],
  entries: [
    {
      id: 'tx-1',
      date: today,
      description: 'Laptop',
      amount: 12000,
      type: 'Expense',
      category: 'Shopping',
      sub: 'Electronics',
      account: 'CIB',
      seller: 'Apple',
    },
    {
      id: 'inst-plan-1-1',
      date: `${thisMonth}-25`,
      description: 'Laptop · 1/12',
      amount: 1000,
      type: 'Expense',
      category: 'Installments',
      sub: 'Installment',
      account: 'CIB',
    },
  ],
}));

await store.init();

// Edit the original purchase amount from 12,000 -> 15,000
store.updateEntry('tx-1', {
  date: today,
  description: 'Laptop',
  amount: 15000,
  type: 'Expense',
  category: 'Shopping',
  sub: 'Electronics',
  account: 'CIB',
  seller: 'Apple',
});

const v = store.view();
const updatedTx = v.by[thisMonth].entries.find((e) => e.id === 'tx-1');
const updatedPlan = v.plans.find((p) => p.id === 'plan-1');
const updatedInst = v.by[thisMonth].entries.find((e) => e.id === 'inst-plan-1-1');
const q = store.getState().queue;

assert.equal(updatedTx.amount, 15000, 'original entry keeps new amount');
assert.equal(updatedTx.converted, 'plan-1', 'original entry stays linked to plan-1');
assert.equal(updatedPlan.principal, 15000, 'linked installment plan principal updated to 15000');
assert.equal(updatedPlan.monthly, 0, 'stale bank monthly override cleared on principal change');
assert.equal(updatedInst.amount, 1250, 'generated monthly installment recalculated to 1250 (15000 / 12)');
assert.ok(q.some((o) => o.type === 'saveInstallment' && o.id === 'plan-1' && o.data.principal === 15000), 'saveInstallment op queued for sheet sync');
assert.ok(q.some((o) => o.type === 'update' && o.id === 'inst-plan-1-1' && o.data.amount === 1250), 'installment entry update queued for sheet sync');

console.log('all passed');
