// node --test tests/instsms.test.mjs — CIB "installment approved" SMS: parsing, matching the logged purchase, the plan
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInstallmentSms, parseMessages } from '../js/quick.js';
import { matchInstallmentEntries, planFromInstallmentSms, planMath } from '../js/installments.js';

const SMS = 'لقد تم تقسيط مبلغ 15199.00 جم من ZANUSSI - OBOUR على بطاقتكم الائتمانية المنتهية بـ 4029 بقسط شهري 1266.58 جم على 12 شهر / أشهر على أن يتم سداد أول قسط يوم 15/01/2027.ولمزيد من المعلومات، يرجى الضغط على الرابط التالي https://cib.eg/qa6';
const want = { principal: 15199, merchant: 'ZANUSSI - OBOUR', last4: '4029', monthly: 1266.58, months: 12, firstDate: '2027-01-15', currency: 'EGP' };
const today = '2026-12-01';

test('parses the CIB Arabic sample', () => assert.deepEqual(parseInstallmentSms(SMS, today), want));

test('tolerates Arabic-Indic digits, diacritics, extra spaces and أشهر only', () => {
  const v = SMS.replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d))).replace('تقسيط', 'تَقْسِيط').replace(/ /g, '  ').replace('شهر / أشهر', 'أشهر');
  assert.deepEqual({ ...parseInstallmentSms(v, today), }, want);
});

test('parses an English variant', () => {
  const en = 'Your purchase of EGP 15,199.00 from ZANUSSI - OBOUR on your credit card ending with 4029 has been converted to installments: monthly installment of EGP 1,266.58 for 12 months. First installment on 15/01/2027.';
  assert.deepEqual(parseInstallmentSms(en, today), want);
});

test('a purchase SMS is not an installment approval', () => {
  assert.equal(parseInstallmentSms('Your credit card ending with 4029 was charged for EGP 15199.00 at ZANUSSI - OBOUR on 28/11/26 at 14:02', today), null);
});

test('parseMessages never makes it a ready / loggable expense', () => {
  const rows = parseMessages(SMS, { today, categories: { order: [], map: {} }, accounts: [{ name: 'Credit Card', type: 'card' }] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].type, 'Installment');
  assert.equal(rows[0].ready, false);
  assert.deepEqual(rows[0].installment, want);
});

const accounts = [{ name: 'Credit Card', type: 'card', closingDay: 0 }, { name: 'Cash', type: 'cash' }];
const E = (id, date, amount, seller, account = 'Credit Card', extra = {}) => ({ id, date, amount, seller, description: seller, account, type: 'Expense', ...extra });

test('matches the one logged card purchase', () => {
  const entries = [E('a', '2026-11-28', 15199, 'Zanussi - Obour'), E('b', '2026-11-28', 15199, 'Zanussi', 'Cash'), E('c', '2026-10-01', 15199, 'Zanussi'), E('d', '2026-11-29', 151.99, 'Zanussi')];
  const c = matchInstallmentEntries(want, entries, accounts, [], today);
  assert.deepEqual(c.map((e) => e.id), ['a']);
});

test('skips an already converted entry; prefers the seller match among several', () => {
  const entries = [E('a', '2026-11-28', 15199, 'Zanussi - Obour'), E('b', '2026-11-20', 15199.0, 'B.TECH'), E('x', '2026-11-25', 15199, 'Zanussi Obour')];
  assert.deepEqual(matchInstallmentEntries(want, entries, accounts, [{ id: 'p', entryId: 'x' }], today).map((e) => e.id), ['a']);
  assert.deepEqual(matchInstallmentEntries(want, entries, accounts, [], today).map((e) => e.id), ['a', 'x']);
  assert.deepEqual(matchInstallmentEntries({ ...want, merchant: 'Somewhere' }, entries, accounts, [], today).length, 3);
});

test('an account named with the last 4 digits wins', () => {
  const acc = [...accounts, { name: 'CIB 4029', type: 'card' }];
  const entries = [E('a', '2026-11-28', 15199, 'Zanussi', 'Credit Card'), E('b', '2026-11-28', 15199, 'Zanussi', 'CIB 4029')];
  assert.deepEqual(matchInstallmentEntries(want, entries, acc, [], today).map((e) => e.id), ['b']);
});

test('the last4 field routes to the right card; name fallback; no match keeps every card', () => {
  const acc = [{ name: 'Credit Card', type: 'card', last4: '1111' }, { name: 'Visa Gold', type: 'card', last4: '4029' }, { name: 'Cash', type: 'cash' }];
  const entries = [E('a', '2026-11-28', 15199, 'Zanussi', 'Credit Card'), E('b', '2026-11-28', 15199, 'Zanussi', 'Visa Gold')];
  assert.deepEqual(matchInstallmentEntries(want, entries, acc, [], today).map((e) => e.id), ['b']);
  assert.deepEqual(matchInstallmentEntries({ ...want, last4: '1111' }, entries, acc, [], today).map((e) => e.id), ['a']);
  assert.deepEqual(matchInstallmentEntries({ ...want, last4: '9999' }, entries, acc, [], today).map((e) => e.id).sort(), ['a', 'b']);
});

test('the plan: start = cycle of the first installment, pay day 15, monthly override', () => {
  const entry = E('a', '2026-11-28', 15199, 'Zanussi - Obour');
  const p = planFromInstallmentSms(want, entry, 0);
  assert.deepEqual(p, { entryId: 'a', label: 'ZANUSSI - OBOUR', account: 'Credit Card', principal: 15199, months: 12, monthly: 1266.58, start: '2027-01', payDay: 15 });
  assert.equal(planFromInstallmentSms(want, entry, 10).start, '2027-02');   // closing day 10: the 15th falls in February's cycle
  assert.equal(planMath(p).ok, true);
});
