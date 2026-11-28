const test = require('node:test');
const assert = require('node:assert/strict');
const JB = require('../engine.js');

const job = (o) => ({ id: 'j', name: 'Job', client: '', price: 0, start: '2026-01-01', end: '', done: false, notes: '', ...o });
const cost = (o) => ({ id: 'c', kind: 'expense', date: '2026-03-01', desc: 'x', who: '', amount: 10000, category: 'Materials', assign: 'auto', ...o });
const books = (jobs, costs, settings) => ({ ...JB.emptyState(), jobs, costs, settings: { ...JB.emptyState().settings, ...settings } });

test('parseMoney handles symbols, commas, negatives and junk', () => {
  assert.equal(JB.parseMoney('$1,234.50'), 123450);
  assert.equal(JB.parseMoney('(45.10)'), -4510);
  assert.equal(JB.parseMoney('-12'), -1200);
  assert.equal(JB.parseMoney(19.99), 1999);
  assert.equal(JB.parseMoney(1.005), 101);
  assert.equal(JB.parseMoney('abc'), null);
  assert.equal(JB.parseMoney(''), null);
});

test('parseDate reads Excel serials, US dates, ISO and month names', () => {
  assert.equal(JB.parseDate(46090), '2026-03-09');
  assert.equal(JB.parseDate('3/4/2026'), '2026-03-04');
  assert.equal(JB.parseDate('3/4/26'), '2026-03-04');
  assert.equal(JB.parseDate('2026-03-04T10:00'), '2026-03-04');
  assert.equal(JB.parseDate('Mar 4, 2026'), '2026-03-04');
  assert.equal(JB.parseDate('13/45/2026'), null);
  assert.equal(JB.parseDate('hello'), null);
  assert.equal(JB.parseDate(12), null);
});

test('splitCents never loses a cent', () => {
  assert.deepEqual(JB.splitCents(100, [1, 1, 1]), [34, 33, 33]);
  assert.equal(JB.splitCents(1000001, [3, 5, 7]).reduce((a, b) => a + b, 0), 1000001);
  assert.deepEqual(JB.splitCents(500, [0, 0]), [250, 250]);
  assert.deepEqual(JB.splitCents(-100, [1, 1, 1]), [-34, -33, -33]);
});

test('a cost matches the one job running on its date', () => {
  const jobs = [job({ id: 'a', start: '2026-02-01', end: '2026-02-28' }), job({ id: 'b', start: '2026-03-01' })];
  const r = JB.resolveCost(cost({ date: '2026-03-15' }), jobs);
  assert.equal(r.how, 'date');
  assert.deepEqual(r.parts, [{ jobId: 'b', cents: 10000 }]);
});

test('a cost on overlapping jobs is split evenly', () => {
  const jobs = [job({ id: 'a', start: '2026-03-01', end: '2026-03-31' }), job({ id: 'b', start: '2026-03-10' })];
  const r = JB.resolveCost(cost({ date: '2026-03-15', amount: 10001 }), jobs);
  assert.equal(r.how, 'split');
  assert.deepEqual(r.parts.map((p) => p.cents), [5001, 5000]);
});

test('a cost with no job running becomes a general expense', () => {
  const r = JB.resolveCost(cost({ date: '2025-12-31' }), [job({ id: 'a' })]);
  assert.equal(r.how, 'nomatch');
  assert.equal(r.general, 10000);
  assert.deepEqual(r.parts, []);
});

test('a picked job wins over dates, and a deleted job falls back to dates', () => {
  const jobs = [job({ id: 'a', start: '2026-01-01', end: '2026-01-31' }), job({ id: 'b', start: '2026-03-01' })];
  assert.equal(JB.resolveCost(cost({ assign: 'a' }), jobs).parts[0].jobId, 'a');
  assert.equal(JB.resolveCost(cost({ assign: 'gone' }), jobs).parts[0].jobId, 'b');
});

test('job profit subtracts its costs and share of general expenses by price', () => {
  const jobs = [job({ id: 'a', price: 300000, start: '2026-01-01', end: '2026-01-31', done: true }),
    job({ id: 'b', price: 100000, start: '2026-02-01', end: '2026-02-28', done: true })];
  const costs = [cost({ assign: 'a', amount: 100000 }), cost({ id: 'g', assign: 'general', date: '2026-05-05', amount: 40000, category: 'Fuel' })];
  const [a, b] = JB.jobSummaries(books(jobs, costs));
  assert.equal(a.costs, 100000);
  assert.equal(a.overhead, 30000);
  assert.equal(a.profit, 170000);
  assert.equal(b.overhead, 10000);
  assert.equal(b.profit, 90000);
  assert.equal(a.status, 'making');
  assert.equal(b.status, 'nocosts');
});

test('evenly setting splits general expenses equally between jobs', () => {
  const jobs = [job({ id: 'a', price: 300000, end: '2026-01-31' }), job({ id: 'b', price: 100000, end: '2026-02-28' })];
  const costs = [cost({ assign: 'general', amount: 40000 })];
  const [a, b] = JB.jobSummaries(books(jobs, costs, { allocate: 'even' }));
  assert.equal(a.overhead, 20000);
  assert.equal(b.overhead, 20000);
});

test('a job that loses money is flagged', () => {
  const jobs = [job({ id: 'a', price: 50000, end: '2026-01-31' })];
  const [a] = JB.jobSummaries(books(jobs, [cost({ assign: 'a', amount: 60000 })]));
  assert.equal(a.status, 'losing');
  assert.equal(a.profit, -10000);
});

test('profit & loss agrees with the sum of job profits when every job is finished', () => {
  const jobs = [job({ id: 'a', price: 300000, end: '2026-01-31', done: true }), job({ id: 'b', price: 100000, end: '2026-02-28', done: true })];
  const costs = [cost({ assign: 'a', amount: 100000 }), cost({ id: 'p', kind: 'payroll', category: 'Payroll', assign: 'b', date: '2026-02-15', amount: 25000 }),
    cost({ id: 'g', assign: 'general', date: '2026-05-05', amount: 40001, category: 'Fuel' })];
  const state = books(jobs, costs);
  const pl = JB.profitAndLoss(state, { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(pl.totalRevenue, 400000);
  assert.equal(pl.totalJobCosts, 125000);
  assert.equal(pl.totalOverhead, 40001);
  assert.equal(pl.netProfit, 400000 - 125000 - 40001);
  const jobProfits = JB.jobSummaries(state).reduce((s, x) => s + x.profit, 0);
  assert.equal(jobProfits, pl.netProfit);
});

test('profit & loss respects the period and the include-open switch', () => {
  const jobs = [job({ id: 'a', price: 100000, end: '2025-12-20', done: true, start: '2025-12-01' }),
    job({ id: 'b', price: 200000, start: '2026-02-01', done: false })];
  const costs = [cost({ assign: 'b', amount: 5000 })];
  const state = books(jobs, costs);
  assert.equal(JB.profitAndLoss(state, { from: '2026-01-01', to: '2026-12-31' }).totalRevenue, 200000);
  const closed = JB.profitAndLoss(state, { from: '2026-01-01', to: '2026-12-31', includeOpen: false });
  assert.equal(closed.totalRevenue, 0);
  assert.equal(closed.totalJobCosts, 0);
  assert.equal(JB.profitAndLoss(state, {}).totalRevenue, 300000);
});

test('plToRows ends with net profit', () => {
  const state = books([job({ id: 'a', price: 1000, end: '2026-01-31', done: true })], []);
  const rows = JB.plToRows(JB.profitAndLoss(state, {}));
  assert.deepEqual(rows[rows.length - 1], ['NET PROFIT', 1000]);
});

test('guessMapping and findHeaderRow find columns in a messy sheet', () => {
  const rows = [['Smith Roofing LLC'], [], ['Date', 'Vendor', 'Memo', 'Amount', 'Job'], [46090, 'Shell', 'gas', 45.2, '']];
  assert.equal(JB.findHeaderRow(rows), 2);
  const map = JB.guessMapping('costs', rows[2]);
  assert.equal(map.date, 0);
  assert.equal(map.amount, 3);
  assert.equal(map.job, 4);
  assert.equal(map.desc, 1);
});

test('rowsToItems imports costs, links named jobs, and skips bad rows with reasons', () => {
  const jobs = [job({ id: 'a', name: 'Kitchen Remodel' })];
  const map = { date: 0, desc: 1, amount: 2, category: -1, job: 3 };
  const rows = [
    [46090, 'Home Depot lumber', -150.5, 'kitchen remodel'],
    ['3/5/2026', 'Shell gas', '$45.20', ''],
    ['nope', 'Bad date', 10, ''],
    ['3/5/2026', 'No amount', '', ''],
    [],
  ];
  const { items, skipped } = JB.rowsToItems('costs', rows, map, jobs);
  assert.equal(items.length, 2);
  assert.equal(items[0].amount, 15050);
  assert.equal(items[0].assign, 'a');
  assert.equal(items[0].category, 'Materials');
  assert.equal(items[1].category, 'Fuel');
  assert.equal(items[1].assign, 'general');
  assert.deepEqual(skipped.map((s) => s.reason), ['No valid date', 'No amount']);
});

test('rowsToItems imports jobs and payroll', () => {
  const jobsOut = JB.rowsToItems('jobs', [['Deck', 'Pat', '$12,000', '1/5/2026', '2/1/2026'], ['', 'x', 1, '1/1/2026', '']],
    { name: 0, client: 1, price: 2, start: 3, end: 4 }, []);
  assert.equal(jobsOut.items[0].price, 1200000);
  assert.equal(jobsOut.items[0].done, true);
  assert.equal(jobsOut.skipped[0].reason, 'No job name');
  const pay = JB.rowsToItems('payroll', [['1/15/2026', 'Sam', 800]], { date: 0, who: 1, amount: 2, job: -1 }, []);
  assert.equal(pay.items[0].category, 'Payroll');
  assert.equal(pay.items[0].who, 'Sam');
});

test('dedupe drops repeats already in the books or inside the file', () => {
  const existing = cost({ desc: 'Shell gas', amount: 4520, date: '2026-03-05' });
  const state = books([], [existing]);
  const again = { ...existing, id: 'new1' };
  const fresh = { ...existing, id: 'new2', amount: 999 };
  const { fresh: ok, dupes } = JB.dedupe([again, fresh, { ...fresh, id: 'new3' }], state);
  assert.equal(ok.length, 1);
  assert.equal(dupes.length, 2);
});

test('fromJSON rejects junk and cleans bad rows', () => {
  assert.throws(() => JB.fromJSON('not json'), /backup/);
  assert.throws(() => JB.fromJSON('{"a":1}'), /backup/);
  const s = JB.fromJSON(JSON.stringify({ jobs: [{ name: 'A', price: 100, start: '2026-01-01' }, { name: '' }], costs: [{ date: 'bad', amount: 5 }, { date: '2026-01-02', amount: 500, category: 'Nope' }] }));
  assert.equal(s.jobs.length, 1);
  assert.equal(s.costs.length, 1);
  assert.equal(s.costs[0].category, 'Other');
});

test('photo ids survive loading, and junk photo fields become an empty list', () => {
  const s = JB.fromJSON(JSON.stringify({ jobs: [], costs: [
    { date: '2026-01-02', amount: 500, photos: ['p1', 'p2'] }, { date: '2026-01-03', amount: 500, photos: 'oops' }, { date: '2026-01-04', amount: 500 }] }));
  assert.deepEqual(s.costs.map((c) => c.photos), [['p1', 'p2'], [], []]);
});

const pay = (o) => ({ id: 'p', jobId: 'a', date: '2026-02-10', amount: 100000, note: '', ...o });
const withPay = (jobs, costs, payments, settings) => ({ ...books(jobs, costs, settings), payments });

test('a job tracks money received and what is still owed', () => {
  const state = withPay([job({ id: 'a', price: 300000 })], [], [pay({ amount: 100000 }), pay({ id: 'p2', amount: 50000 })]);
  const [a] = JB.jobSummaries(state);
  assert.equal(a.received, 150000);
  assert.equal(a.owed, 150000);
});

test('cash-basis P&L counts payments in the period, not job prices', () => {
  const jobs = [job({ id: 'a', price: 300000, end: '2026-01-31', done: true, start: '2026-01-01' })];
  const payments = [pay({ date: '2025-12-20', amount: 50000 }), pay({ id: 'p2', date: '2026-02-10', amount: 120000 }), pay({ id: 'p3', date: '2026-06-01', amount: 30000 })];
  const state = withPay(jobs, [cost({ assign: 'a', amount: 20000 })], payments);
  const pl = JB.profitAndLoss(state, { from: '2026-01-01', to: '2026-12-31', basis: 'cash' });
  assert.equal(pl.totalRevenue, 150000);
  assert.equal(pl.revenue.length, 1);
  assert.equal(pl.netProfit, 150000 - 20000);
  assert.equal(JB.profitAndLoss(state, { from: '2026-01-01', to: '2026-12-31' }).totalRevenue, 300000);
});

test('cash basis still shows a payment whose job was deleted', () => {
  const state = withPay([], [], [pay({ jobId: 'gone', amount: 7000 })]);
  const pl = JB.profitAndLoss(state, { basis: 'cash' });
  assert.equal(pl.totalRevenue, 7000);
  assert.equal(pl.revenue[0].job.name, '(deleted job)');
});

test('tax summary groups expenses by Schedule C line and honours overrides', () => {
  const costs = [cost({ category: 'Fuel', amount: 10000, assign: 'general' }), cost({ id: 'c2', category: 'Vehicle', amount: 5000, assign: 'general' }),
    cost({ id: 'c3', category: 'Materials', amount: 20000 }), cost({ id: 'c4', category: 'Meals', amount: 3000, date: '2025-05-05' })];
  const state = withPay([], costs, [pay({ amount: 90000 })]);
  const t = JB.taxSummary(state, { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(t.grossReceipts, 90000);
  assert.deepEqual(t.lines.map((l) => [l.id, l.cents]), [['9', 15000], ['22', 20000]]);
  assert.equal(t.netProfit, 90000 - 35000);
  const moved = JB.taxSummary({ ...state, settings: { ...state.settings, taxLines: { Materials: '4', Bogus: '9' } } }, { from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(moved.lines.map((l) => l.id), ['4', '9']);
});

test('every category has a default tax line that exists', () => {
  const ids = new Set(JB.TAX_LINES.map((l) => l.id));
  JB.CATEGORIES.forEach((c) => assert.ok(ids.has(JB.taxLineFor({ taxLines: {} }, c)), c));
});

test('accountant export lists receipts with unique file names and respects the period', () => {
  const costs = [cost({ id: 'c1', desc: 'Home Depot!', amount: 4520, photos: ['p1', 'p2'] }), cost({ id: 'c2', desc: 'Home Depot!', amount: 4520, photos: ['p3'] }),
    cost({ id: 'c3', date: '2025-01-01', amount: 100, photos: ['p9'] })];
  const state = withPay([job({ id: 'a', end: '2026-12-01' })], costs, [pay()]);
  const out = JB.exportTables(state, { from: '2026-01-01', to: '2026-12-31' });
  const paths = out.photos.map((p) => p.path);
  assert.equal(paths.length, 3);
  assert.equal(new Set(paths).size, 3);
  assert.ok(paths.every((p) => p.startsWith('receipts/') && p.endsWith('.jpg')));
  assert.ok(paths[0].includes('2026-03-01_45.20_home-depot_1'));
  assert.equal(out.sheets.Expenses.length, 1 + 2);
  assert.deepEqual(Object.keys(out.sheets), ['Tax summary', 'Profit & Loss', 'Money received', 'Expenses', 'Payroll', 'Jobs', 'Change log']);
  assert.equal(out.sheets['Money received'][1][3], 1000);
});

test('diffSummary lists only what changed', () => {
  const before = { name: 'A', client: '', price: 1000, start: '2026-01-01', end: '', done: false, notes: '' };
  assert.equal(JB.diffSummary('job', before, before), '');
  const text = JB.diffSummary('job', before, { ...before, price: 2500, done: true });
  assert.match(text, /price \$10\.00 → \$25\.00/);
  assert.match(text, /done in progress → finished/);
  assert.doesNotMatch(text, /name/);
});

test('log entries and payments survive loading; junk is cleaned', () => {
  const s = JB.fromJSON(JSON.stringify({ jobs: [], costs: [], payments: [{ jobId: 'a', date: '2026-01-01', amount: 500 }, { jobId: 'a', date: 'bad', amount: 5 }],
    log: [{ t: '2026-01-01T00:00:00Z', action: 'added', kind: 'job', summary: 'x' }, 'junk'], settings: { taxLines: { Fuel: '21', Nope: '9', Meals: 'zz' } } }));
  assert.equal(s.payments.length, 1);
  assert.equal(s.log.length, 1);
  assert.deepEqual(s.settings.taxLines, { Fuel: '21' });
  assert.deepEqual(JB.fromJSON('{"jobs":[],"costs":[]}').payments, []);
});

test('payments import links a named job and skips rows without one', () => {
  const jobs = [job({ id: 'a', name: 'Deck' })];
  const { items, skipped } = JB.rowsToItems('payments', [['2/1/2026', 'Deck', '$500.00', 'check 114'], ['2/2/2026', 'Nope', 10, '']],
    { date: 0, job: 1, amount: 2, desc: 3 }, jobs);
  assert.equal(items.length, 1);
  assert.equal(items[0].jobId, 'a');
  assert.equal(items[0].amount, 50000);
  assert.deepEqual(skipped.map((s) => s.reason), ['No matching job']);
  const state = withPay(jobs, [], [pay({ date: '2026-02-01', amount: 50000 })]);
  assert.equal(JB.dedupe(items, state).dupes.length, 1);
});

test('new categories are guessed from receipts', () => {
  assert.equal(JB.guessCategory('Duke Energy electric bill'), 'Utilities & phone');
  assert.equal(JB.guessCategory('Olive Garden lunch'), 'Meals');
  assert.equal(JB.guessCategory('Contractor license renewal'), 'Licenses & permits');
});

test('setup progress ticks off each getting-started step as the books fill in', () => {
  const done = (s) => JB.setupProgress(s).filter((x) => x.done).map((x) => x.id);
  assert.deepEqual(done(JB.emptyState()), []);
  const state = withPay([job({ id: 'a' })], [cost()], [pay()], { businessName: 'Acme', lastBackup: '2026-03-01' });
  assert.deepEqual(done(state), ['name', 'job', 'payment', 'receipt', 'backup']);
  const exported = { ...state, log: [JB.makeLog('exported', 'package', 'x')] };
  assert.ok(done(exported).includes('package'));
  assert.ok(!done({ ...state, costs: [cost({ kind: 'payroll' })] }).includes('receipt'));
});

test('parseCSV handles quotes and toCSV round-trips', () => {
  const rows = JB.parseCSV('a,b\n"x, y","say ""hi"""\r\n1,2');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'say "hi"'], ['1', '2']]);
  assert.deepEqual(JB.parseCSV(JB.toCSV(rows)), rows);
});

test('defaultAssign sends gas to general and materials to date matching', () => {
  assert.equal(JB.defaultAssign('Fuel'), 'general');
  assert.equal(JB.defaultAssign('Materials'), 'auto');
});
