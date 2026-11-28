const test = require('node:test');
const assert = require('node:assert/strict');
const JB = Object.assign(require('../engine.js'), require('../engine-banking.js'));

const job = (o) => ({ id: 'j', name: 'Job', client: '', price: 0, start: '2026-01-01', end: '', done: false, notes: '', ...o });
const cost = (o) => ({ id: 'c', kind: 'expense', date: '2026-03-01', desc: 'x', who: '', amount: 10000, category: 'Materials', assign: 'auto', splits: [], cleared: false, photos: [], ...o });
const pay = (o) => ({ id: 'p', jobId: 'a', date: '2026-02-10', amount: 100000, note: '', cleared: false, ...o });
const books = (o) => ({ ...JB.emptyState(), ...o });

test('a receipt split between jobs charges each job its share and keeps the total', () => {
  const jobs = [job({ id: 'a' }), job({ id: 'b' })];
  const c = cost({ amount: 10000, assign: 'split', splits: [{ target: 'a', cents: 6000 }, { target: 'b', cents: 3000 }, { target: 'general', cents: 1000 }] });
  const r = JB.resolveCost(c, jobs);
  assert.deepEqual(r.parts, [{ jobId: 'a', cents: 6000 }, { jobId: 'b', cents: 3000 }]);
  assert.equal(r.general, 1000);
  assert.equal(r.how, 'splitpick');
});

test('a split to a deleted job falls back to general so no money is lost', () => {
  const r = JB.resolveCost(cost({ splits: [{ target: 'a', cents: 4000 }, { target: 'gone', cents: 6000 }] }), [job({ id: 'a' })]);
  assert.equal(r.parts[0].cents, 4000);
  assert.equal(r.general, 6000);
});

test('splits that do not add up are dropped when loading', () => {
  assert.deepEqual(JB.cleanSplits(10000, [{ target: 'a', cents: 4000 }, { target: 'b', cents: 5000 }]), []);
  assert.equal(JB.cleanSplits(10000, [{ target: 'a', cents: 4000 }, { target: 'b', cents: 6000 }]).length, 2);
  assert.deepEqual(JB.cleanSplits(10000, [{ target: 'a', cents: 10000 }]), []);
});

test('an OFX bank file becomes signed transactions', () => {
  const ofx = `OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260305120000[0:GMT]<TRNAMT>-45.20<FITID>A1<NAME>SHELL OIL &amp; GAS<MEMO>card 1234</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260306<TRNAMT>1500.00<FITID>A2<NAME>SMITH JOHN</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>bad<TRNAMT>-1<FITID>A3<NAME>X</STMTTRN></BANKTRANLIST></OFX>`;
  const t = JB.parseOFX(ofx);
  assert.equal(t.length, 2);
  assert.deepEqual([t[0].date, t[0].cents, t[0].desc, t[0].memo, t[0].id], ['2026-03-05', -4520, 'SHELL OIL & GAS', 'card 1234', 'A1']);
  assert.equal(t[1].cents, 150000);
});

test('bank CSV columns are guessed, including separate debit and credit columns', () => {
  assert.deepEqual(JB.guessBankMapping(['Posted Date', 'Description', 'Amount']), { date: 0, debit: -1, credit: -1, amount: 2, desc: 1 });
  const m = JB.guessBankMapping(['Date', 'Payee', 'Debit', 'Credit']);
  assert.deepEqual([m.date, m.debit, m.credit, m.amount, m.desc], [0, 2, 3, -1, 1]);
  const out = JB.rowsToBankTxns([['3/1/2026', 'Lowes', '45.20', ''], ['3/2/2026', 'Deposit', '', '100'], ['bad', 'x', '1', '']], m);
  assert.deepEqual(out.txns.map((t) => t.cents), [-4520, 10000]);
  assert.equal(out.skipped[0].reason, 'No valid date');
});

test('flip swaps money in and out for credit-card files', () => {
  const { txns } = JB.rowsToBankTxns([['3/1/2026', 'Lowes', '45.20']], { date: 0, desc: 1, amount: 2, debit: -1, credit: -1 }, { flip: true });
  assert.equal(txns[0].cents, -4520);
});

test('autofill learns category and general/match-by-date from past receipts', () => {
  const state = books({ costs: [cost({ id: 'c1', desc: 'Shell gas', category: 'Fuel', assign: 'general', amount: 4520, date: '2026-02-01' }),
    cost({ id: 'c2', desc: 'Home Depot', category: 'Materials', assign: 'a', amount: 9000 })] });
  const exact = JB.suggestFor(state, 'shell GAS');
  assert.deepEqual([exact.known, exact.category, exact.assign, exact.amount], [true, 'Fuel', 'general', 4520]);
  assert.equal(JB.suggestFor(state, 'SHELL OIL 57444 COLUMBUS OH').category, 'Fuel');
  assert.equal(JB.suggestFor(state, 'Home Depot #123').assign, 'auto');
  const guess = JB.suggestFor(state, 'Duke Energy electric');
  assert.deepEqual([guess.known, guess.category], [false, 'Utilities & phone']);
  assert.equal(JB.suggestFor(state, '   '), null);
});

test('bank lines match existing entries by amount and nearby date, once each', () => {
  const state = books({ costs: [cost({ id: 'c1', amount: 4520, date: '2026-03-03' }), cost({ id: 'c2', amount: 4520, date: '2026-03-20' })],
    payments: [pay({ id: 'p1', amount: 150000, date: '2026-03-06' })] });
  const txns = [{ date: '2026-03-05', cents: -4520 }, { date: '2026-03-05', cents: -4520 }, { date: '2026-03-06', cents: 150000 }, { date: '2026-03-07', cents: -999 }];
  const m = JB.matchBank(state, txns);
  assert.equal(m[0].id, 'c1');
  assert.equal(m[1], null);
  assert.equal(m[2].id, 'p1');
  assert.equal(m[3], null);
});

test('entries inside the file dates but missing from the bank are listed', () => {
  const state = books({ costs: [cost({ id: 'c1', amount: 4520, date: '2026-03-03' }), cost({ id: 'c2', amount: 777, date: '2026-03-04' }), cost({ id: 'c3', amount: 1, date: '2026-04-30' })] });
  const txns = [{ date: '2026-03-01', cents: -4520 }, { date: '2026-03-10', cents: -50 }];
  const un = JB.unmatchedEntries(state, txns, JB.matchBank(state, txns));
  assert.deepEqual(un.map((u) => u.entry.id), ['c2']);
});

test('repeating dates never drift off the 31st and respect leap years', () => {
  assert.deepEqual([0, 1, 2, 3].map((k) => JB.occurrence('2026-01-31', 'month', k)), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  assert.equal(JB.occurrence('2024-01-31', 'month', 1), '2024-02-29');
  assert.equal(JB.occurrence('2026-03-01', 'week', 2), '2026-03-15');
  assert.equal(JB.occurrence('2026-03-01', 'biweekly', 1), '2026-03-15');
  assert.equal(JB.occurrence('2026-11-15', 'quarter', 1), '2027-02-15');
  assert.equal(JB.occurrence('2026-06-30', 'year', 1), '2027-06-30');
});

test('due repeating entries include every missed date and stop at the end date', () => {
  const rule = { id: 'r', kind: 'expense', desc: 'Insurance', who: '', amount: 20000, category: 'Insurance', assign: 'general', every: 'month', anchor: '2026-01-15', n: 0, end: '' };
  const state = books({ recurring: [rule] });
  const due = JB.dueRecurring(state, '2026-04-20');
  assert.deepEqual(due[0].dates, ['2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15']);
  assert.equal(JB.dueRecurring(books({ recurring: [{ ...rule, n: 4 }] }), '2026-04-20').length, 0);
  assert.deepEqual(JB.dueRecurring(books({ recurring: [{ ...rule, end: '2026-02-20' }] }), '2026-12-31')[0].dates.length, 2);
  const made = JB.costFromRule(rule, '2026-02-15');
  assert.deepEqual([made.date, made.amount, made.category, made.assign, made.photos], ['2026-02-15', 20000, 'Insurance', 'general', []]);
});

test('repeating rules survive loading and junk is cleaned', () => {
  const s = JB.fromJSON(JSON.stringify({ jobs: [], costs: [], recurring: [{ desc: 'Phone', amount: 8000, every: 'month', anchor: '2026-01-05' }, { desc: 'bad', amount: 5, every: 'month', anchor: 'nope' }, { desc: 'odd', amount: 5, every: 'sometimes', anchor: '2026-01-01' }] }));
  assert.equal(s.recurring.length, 2);
  assert.equal(s.recurring[1].every, 'month');
  assert.deepEqual(JB.fromJSON('{"jobs":[],"costs":[]}').recurring, []);
});
