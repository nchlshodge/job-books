const test = require('node:test');
const assert = require('node:assert/strict');
const JB = Object.assign(require('../engine.js'), require('../engine-banking.js'), require('../engine-docs.js'), require('../engine-tax.js'));
const BUILTIN = require('../tax-rules.js');

const cost = (o) => ({ id: 'c', kind: 'expense', date: '2026-03-01', desc: 'x', who: '', amount: 10000, category: 'Materials', assign: 'auto', splits: [], cleared: false, photos: [], ...o });
const books = (o) => ({ ...JB.emptyState(), ...o });

// ---------- invoices ----------

test('document totals add up quantity times rate with cent rounding', () => {
  const doc = { lines: [{ desc: 'Labor', qty: 2.5, rate: 6000 }, { desc: 'Paint', qty: 1, rate: 4599 }, { desc: 'Odd', qty: 3, rate: 333 }] };
  assert.equal(JB.docTotal(doc), 15000 + 4599 + 999);
});

test('document numbers count up per kind and ignore other formats', () => {
  const state = books({ docs: [{ kind: 'estimate', number: 'EST-0004' }, { kind: 'estimate', number: 'custom' }, { kind: 'invoice', number: 'INV-0009' }] });
  assert.equal(JB.nextDocNumber(state, 'estimate'), 'EST-0005');
  assert.equal(JB.nextDocNumber(state, 'invoice'), 'INV-0010');
  assert.equal(JB.nextDocNumber(books({}), 'invoice'), 'INV-0001');
});

test('an invoice shows what the client already paid on the job', () => {
  const state = books({ payments: [{ id: 'p', jobId: 'a', date: '2026-02-01', amount: 40000, note: '', cleared: false }] });
  const inv = JB.newDoc(state, 'invoice', '2026-03-01', { jobId: 'a', lines: [{ desc: 'Deck', qty: 1, rate: 100000 }] });
  assert.deepEqual(JB.invoiceSummary(state, inv), { total: 100000, received: 40000, balance: 60000 });
  assert.equal(inv.due, '2026-03-31');
});

test('accepting an estimate makes a job priced at the estimate total', () => {
  const est = JB.newDoc(books({}), 'estimate', '2026-03-01', { title: 'Smith deck', client: 'Smith', lines: [{ desc: 'Build', qty: 1, rate: 500000 }, { desc: 'Stain', qty: 1, rate: 50000 }] });
  const job = JB.jobFromEstimate(est, '2026-03-10');
  assert.deepEqual([job.name, job.client, job.price, job.start], ['Smith deck', 'Smith', 550000, '2026-03-10']);
});

test('documents survive loading and bad ones are dropped', () => {
  const s = JB.fromJSON(JSON.stringify({ jobs: [], costs: [], docs: [
    { kind: 'invoice', number: 'INV-0001', date: '2026-03-01', status: 'bogus', lines: [{ desc: 'A', qty: 'x', rate: 500 }, null] },
    { kind: 'estimate', number: '', date: '2026-03-01' }] }));
  assert.equal(s.docs.length, 1);
  assert.equal(s.docs[0].status, 'draft');
  assert.deepEqual(s.docs[0].lines, [{ desc: 'A', qty: 1, rate: 500 }]);
});

// ---------- tax planner ----------

test('the built-in rules file passes its own validation', () => {
  assert.doesNotThrow(() => JB.validateTaxRules(BUILTIN));
  assert.ok(BUILTIN.years[2026] && BUILTIN.years[2025]);
});

test('a broken rules file is rejected with a clear message', () => {
  assert.throws(() => JB.validateTaxRules({}), /not a Job Books tax rules file/);
  const broken = JSON.parse(JSON.stringify(BUILTIN));
  delete broken.years[2026].standardDeduction.mfj;
  assert.throws(() => JB.validateTaxRules(broken), /2026: standardDeduction.mfj/);
  const unsorted = JSON.parse(JSON.stringify(BUILTIN));
  unsorted.years[2026].brackets.single[1][0] = 1;
  assert.throws(() => JB.validateTaxRules(unsorted), /must rise/);
});

test('uploaded years replace built-in years and the rest stay', () => {
  const newer = { updated: '2027-12-01', years: { 2027: BUILTIN.years[2026], 2026: BUILTIN.years[2025] } };
  const merged = JB.mergeRules(BUILTIN, newer);
  assert.deepEqual(Object.keys(merged.years).sort(), ['2025', '2026', '2027']);
  assert.equal(merged.years[2026].standardDeduction.single, 15750);
  assert.equal(JB.mergeRules(BUILTIN, null), BUILTIN);
});

test('estimate for $50,000 profit, single, 2026 matches a hand calculation', () => {
  const t = JB.estimateTax(BUILTIN.years[2026], { status: 'single', netProfit: 5000000, otherIncome: 0, paid: 0 });
  assert.equal(t.seEarnings, 4617500);
  assert.equal(t.seTax, 706478);
  assert.equal(t.halfSeTax, 353239);
  assert.equal(t.qbiDeduction, 607352);
  assert.equal(t.taxableIncome, 2429409);
  assert.equal(t.incomeTax, 266729);
  assert.equal(t.total, 973207);
  assert.equal(t.remaining, 973207);
});

test('no self-employment tax under $400 of earnings, and no negative tax on a loss', () => {
  const rules = BUILTIN.years[2026];
  assert.equal(JB.estimateTax(rules, { status: 'single', netProfit: 40000 }).seTax, 0);
  const loss = JB.estimateTax(rules, { status: 'single', netProfit: -500000 });
  assert.equal(loss.total, 0);
  assert.equal(loss.qbiDeduction, 0);
});

test('married filing jointly uses the larger standard deduction and brackets', () => {
  const rules = BUILTIN.years[2026];
  const single = JB.estimateTax(rules, { status: 'single', netProfit: 8000000 });
  const joint = JB.estimateTax(rules, { status: 'mfj', netProfit: 8000000 });
  assert.ok(joint.incomeTax < single.incomeTax);
  assert.equal(joint.standardDeduction, 3220000);
});

test('high income turns off the simple QBI deduction and adds Medicare surtax', () => {
  const t = JB.estimateTax(BUILTIN.years[2026], { status: 'single', netProfit: 30000000 });
  assert.equal(t.qbiLimited, true);
  assert.equal(t.qbiDeduction, 0);
  assert.ok(t.additionalMedicare > 0);
});

test('bracket tax crosses brackets correctly', () => {
  const single = BUILTIN.years[2026].brackets.single;
  assert.equal(JB.bracketTax(1240000, single), 124000);
  assert.equal(JB.bracketTax(5040000 + 100000, single), Math.round(124000 + 3800000 * 0.12 + 100000 * 0.22));
  assert.equal(JB.bracketTax(0, single), 0);
});

test('remaining tax is spread over payment dates that have not passed', () => {
  const rules = BUILTIN.years[2026];
  const plan = JB.paymentPlan(rules, 100001, '2026-07-01');
  assert.deepEqual(plan.upcoming.map((p) => p.date), ['2026-09-15', '2027-01-15']);
  assert.equal(plan.upcoming.reduce((s, p) => s + p.cents, 0), 100001);
  assert.equal(JB.paymentPlan(rules, 5000, '2027-03-01').note, 'late');
  assert.equal(JB.paymentPlan(rules, -5, '2026-07-01').note, 'paid');
});

test('checks flag contractors over the 1099 limit, big equipment, meals, vehicles and missing income', () => {
  const rules = BUILTIN.years[2026];
  const state = books({
    costs: [
      cost({ id: '1', category: 'Subcontractors', desc: "Joe's Plumbing", amount: 150000 }),
      cost({ id: '2', category: 'Subcontractors', desc: "Joe's  plumbing!", amount: 60000 }),
      cost({ id: '3', category: 'Subcontractors', desc: 'Pat', amount: 100000 }),
      cost({ id: '4', category: 'Tools & equipment', desc: 'Table saw', amount: 300000 }),
      cost({ id: '5', category: 'Tools & equipment', desc: 'Drill bits', amount: 4000 }),
      cost({ id: '6', category: 'Meals', desc: 'Lunch', amount: 10000 }),
      cost({ id: '7', category: 'Fuel', desc: 'Gas', amount: 5000 }),
    ],
  });
  const ids = JB.taxChecks(state, rules, '2026').map((c) => c.id);
  assert.ok(ids.includes('income'));
  assert.equal(ids.filter((i) => i.startsWith('1099-')).length, 1);
  assert.ok(ids.includes('1099-joe s plumbing'));
  assert.ok(ids.includes('equip-4'));
  assert.ok(!ids.includes('equip-5'));
  assert.ok(ids.includes('meals'));
  assert.ok(ids.includes('vehicle'));
  const old = JB.taxChecks(state, BUILTIN.years[2025], '2026').filter((c) => c.id.startsWith('1099-'));
  assert.equal(old.length, 2);
});

test('the 1099 limit comes from the rules file for the year', () => {
  const state = books({ costs: [cost({ category: 'Subcontractors', desc: 'Sam', amount: 100000 })] });
  assert.equal(JB.taxChecks(state, BUILTIN.years[2026], '2026').filter((c) => c.id.startsWith('1099-')).length, 0);
  assert.equal(JB.taxChecks(state, BUILTIN.years[2025], '2026').filter((c) => c.id.startsWith('1099-')).length, 1);
});
