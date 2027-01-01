// node tests/subs.test.mjs: suggestion rules in js/subs.js (no browser needed)
globalThis.document = { baseURI: 'http://x/' };
const m = await import(new URL('../js/subs.js', import.meta.url));
const E = (date, description, amount, category, sub = '') => ({ type: 'Expense', date, description, amount, category, sub });
const months = ['2026-09', '2026-10', '2026-11'];
const by = {}; months.forEach((k) => { by[k] = { entries: [
  E(k + '-06', 'Netflix Sub.', 149.99, 'Subscriptions', 'Netflix'), E(k + '-18', 'Fuel', 310, 'Transport', 'Fuel'), E(k + '-14', 'Headphones', 899, 'Shopping', 'Electronics'),
  E(k + '-08', 'Dinner with friends', 435, 'Food', 'Dining Out'), E(k + '-05', 'Metro card', 180, 'Transport', 'Public Transit'), E(k + '-02', 'Rent', 4200, 'Bills', 'Internet'),
  E(k + '-09', 'Anghami Plus', 59.99, 'Subscriptions', 'Other Services'), E(k + '-12', 'Home internet', 450, 'Bills', 'Internet')] }; });
by['2026-10'].entries.push(E('2026-10-20', 'ChatGPT', 20, 'Miscellaneous'));
by['2026-11'].entries.push(E('2026-11-20', 'ChatGPT', 20, 'Miscellaneous'));
// 1-month entries and aggregator duplicate of an active sub must NOT be suggested
by['2026-11'].entries.push(E('2026-11-05', 'WE', 250, 'Bills', 'Mobile'));
by['2026-11'].entries.push(E('2026-11-11', 'One-off chair', 1200, 'Shopping', 'Household'));
by['2026-10'].entries.push(E('2026-10-15', 'Apple.com Bill', 119.99, 'Subscriptions', 'Other Services'));
by['2026-11'].entries.push(E('2026-11-16', 'Apple.com Bill', 119.99, 'Subscriptions', 'Other Services'));
const v = { months, by, subs: [{ name: 'Netflix', amount: 149.99, day: 6 }, { name: 'YouTube', amount: 120, day: 15 }] };
const r = m.spotCandidates(v).list.map((g) => g.name);
console.log(r);
const ok = (c, msg) => { console.log(c ? 'ok  ' : 'FAIL', msg); if (!c) process.exitCode = 1; };
ok(!r.includes('Netflix Sub.'), 'Netflix Sub. matches the Netflix subscription');
ok(!r.some((n) => /Fuel|Headphones|Dinner|Metro|Rent/.test(n)), 'everyday / rent purchases are not suggested');
ok(r.includes('Anghami Plus') && r.includes('ChatGPT'), 'Subscriptions category and a 2-month known brand are suggested');
ok(!r.includes('WE') && !r.includes('One-off chair'), '1-month WE and 1-month one-off purchases are not suggested');
ok(!r.includes('Apple.com Bill'), 'aggregator entry duplicating active YouTube sub (±10% amt, ±5d) is not suggested');
ok(r.includes('Home internet'), 'a steady monthly bill (same amount, same day, 3 months) is suggested');
ok(m.spotCandidates(v, ['anghami']).hidden.length === 1, 'ignored keys go to hidden');
