/* Job Books engine — pure functions, no DOM. Runs in the browser and in Node.
 * All money is integer cents. State is never mutated; functions return new values. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JobBooks = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CATEGORIES = [
    'Materials', 'Subcontractors', 'Equipment rental', 'Payroll',
    'Fuel', 'Vehicle', 'Repairs & maintenance', 'Insurance', 'Tools & equipment',
    'Office & software', 'Utilities & phone', 'Advertising', 'Professional fees',
    'Licenses & permits', 'Travel', 'Meals', 'Interest', 'Other',
  ];
  const AUTO_BY_DEFAULT = new Set(['Materials', 'Subcontractors', 'Equipment rental', 'Payroll']);

  // IRS Schedule C (sole proprietor / single-member LLC) expense lines, in form order.
  const TAX_LINES = [
    { id: '4', label: 'Line 4 — Cost of goods sold' },
    { id: '8', label: 'Line 8 — Advertising' },
    { id: '9', label: 'Line 9 — Car and truck expenses' },
    { id: '11', label: 'Line 11 — Contract labor' },
    { id: '13', label: 'Line 13 — Depreciation and section 179' },
    { id: '15', label: 'Line 15 — Insurance (other than health)' },
    { id: '16b', label: 'Line 16b — Interest (other)' },
    { id: '17', label: 'Line 17 — Legal and professional services' },
    { id: '18', label: 'Line 18 — Office expense' },
    { id: '20a', label: 'Line 20a — Rent or lease (vehicles, machinery, equipment)' },
    { id: '20b', label: 'Line 20b — Rent or lease (other business property)' },
    { id: '21', label: 'Line 21 — Repairs and maintenance' },
    { id: '22', label: 'Line 22 — Supplies' },
    { id: '23', label: 'Line 23 — Taxes and licenses' },
    { id: '24a', label: 'Line 24a — Travel' },
    { id: '24b', label: 'Line 24b — Meals (generally 50% deductible)' },
    { id: '25', label: 'Line 25 — Utilities' },
    { id: '26', label: 'Line 26 — Wages' },
    { id: '27a', label: 'Line 27a — Other expenses' },
  ];
  const DEFAULT_TAX_LINE = {
    Materials: '22', Subcontractors: '11', 'Equipment rental': '20a', Payroll: '26', Fuel: '9', Vehicle: '9',
    'Repairs & maintenance': '21', Insurance: '15', 'Tools & equipment': '22', 'Office & software': '18',
    'Utilities & phone': '25', Advertising: '8', 'Professional fees': '17', 'Licenses & permits': '23',
    Travel: '24a', Meals: '24b', Interest: '16b', Other: '27a',
  };
  const TAX_LINE_IDS = new Set(TAX_LINES.map((l) => l.id));

  function taxLineFor(settings, category) {
    const own = settings && settings.taxLines && settings.taxLines[category];
    return TAX_LINE_IDS.has(own) ? own : DEFAULT_TAX_LINE[category] || '27a';
  }
  const FAR_FUTURE = '9999-12-31';
  const EXCEL_SERIAL_MIN = 20000; // 1954
  const EXCEL_SERIAL_MAX = 80000; // 2119
  const HEADER_SCAN_ROWS = 15;

  // ---------- numbers & dates ----------

  function parseMoney(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100 + Math.sign(value) * 1e-7) : null;
    if (value == null) return null;
    const text = String(value).trim();
    if (!text) return null;
    const negative = /^\(.*\)$/.test(text) || /^-/.test(text) || /-$/.test(text);
    const digits = text.replace(/[^0-9.]/g, '');
    if (!digits || digits === '.') return null;
    const n = Number(digits);
    if (!Number.isFinite(n)) return null;
    const cents = Math.round(n * 100 + 1e-7);
    return negative ? -cents : cents;
  }

  function fmt(cents) {
    const dollars = Math.abs(cents) / 100;
    const body = dollars.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (cents < 0 ? '-$' : '$') + body;
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function validYMD(y, m, d) {
    if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return false;
    return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
  }

  function toISO(y, m, d) { return validYMD(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null; }

  function parseDate(value) {
    if (value == null || value === '') return null;
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : toISO(value.getFullYear(), value.getMonth() + 1, value.getDate());
    }
    if (typeof value === 'number') return serialToISO(value);
    const text = String(value).trim();
    if (/^\d{5}(\.\d+)?$/.test(text)) return serialToISO(Number(text));
    let m = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m) return toISO(+m[1], +m[2], +m[3]);
    m = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$/);
    if (m) {
      const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
      return toISO(year, +m[1], +m[2]);
    }
    if (/[a-z]{3}/i.test(text)) {
      const parsed = new Date(text);
      if (!Number.isNaN(parsed.getTime())) return toISO(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate());
    }
    return null;
  }

  function serialToISO(serial) {
    if (!Number.isFinite(serial) || serial < EXCEL_SERIAL_MIN || serial > EXCEL_SERIAL_MAX) return null;
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
    return toISO(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }

  function todayISO() {
    const d = new Date();
    return toISO(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  function yearOf(iso) { return iso ? iso.slice(0, 4) : ''; }

  // Splits `total` cents across weights with no cent lost (largest remainder).
  function splitCents(total, weights) {
    const n = weights.length;
    if (!n) return [];
    const sign = total < 0 ? -1 : 1;
    const t = Math.abs(total);
    const sum = weights.reduce((a, b) => a + b, 0);
    const w = sum > 0 ? weights : weights.map(() => 1);
    const wsum = sum > 0 ? sum : n;
    const raw = w.map((x) => (t * x) / wsum);
    const base = raw.map(Math.floor);
    const left = t - base.reduce((a, b) => a + b, 0);
    const order = raw.map((r, i) => ({ i, frac: r - base[i] })).sort((a, b) => b.frac - a.frac || a.i - b.i);
    for (let k = 0; k < left; k++) base[order[k % n].i] += 1;
    return base.map((x) => x * sign);
  }

  let idCounter = 0;
  function makeId() {
    idCounter += 1;
    return `${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  }

  // ---------- state ----------

  // Extra top-level lists (repeating entries, invoices…) are registered here by the other engine files.
  const EXTRA_STATE = {};
  const DEFAULT_TAX_PLAN = { status: 'single', otherIncome: 0, paid: 0 };

  function emptyState() {
    const base = {
      version: 1, jobs: [], costs: [], payments: [], log: [],
      settings: { businessName: '', businessContact: '', allocate: 'price', lastBackup: '', taxLines: {}, taxPlan: { ...DEFAULT_TAX_PLAN } }, lastImport: null,
    };
    Object.keys(EXTRA_STATE).forEach((key) => { base[key] = EXTRA_STATE[key].empty(); });
    return base;
  }

  function cleanTaxPlan(plan) {
    const p = plan || {};
    return {
      status: p.status === 'mfj' ? 'mfj' : 'single',
      otherIncome: Number.isInteger(p.otherIncome) ? p.otherIncome : 0,
      paid: Number.isInteger(p.paid) ? p.paid : 0,
    };
  }

  // A split is only kept when its pieces add up to the whole amount.
  function cleanSplits(amount, splits) {
    if (!Array.isArray(splits) || !splits.length) return [];
    const pieces = splits.filter((s) => s && typeof s.target === 'string' && Number.isInteger(s.cents) && s.cents !== 0)
      .map((s) => ({ target: s.target, cents: s.cents }));
    return pieces.length > 1 && pieces.length === splits.length && pieces.reduce((a, s) => a + s.cents, 0) === amount ? pieces : [];
  }

  function cleanJob(j) {
    return {
      id: String(j.id || makeId()),
      name: String(j.name || '').trim(),
      client: String(j.client || '').trim(),
      price: Number.isInteger(j.price) ? j.price : 0,
      start: parseDate(j.start) || '',
      end: parseDate(j.end) || '',
      done: Boolean(j.done),
      notes: String(j.notes || ''),
    };
  }

  function cleanCost(c) {
    const category = CATEGORIES.includes(c.category) ? c.category : 'Other';
    const amount = Number.isInteger(c.amount) ? c.amount : 0;
    return {
      id: String(c.id || makeId()),
      kind: c.kind === 'payroll' ? 'payroll' : 'expense',
      date: parseDate(c.date) || '',
      desc: String(c.desc || '').trim(),
      who: String(c.who || '').trim(),
      amount,
      category: c.kind === 'payroll' ? 'Payroll' : category,
      assign: String(c.assign || 'auto'),
      splits: cleanSplits(amount, c.splits),
      cleared: Boolean(c.cleared),
      photos: Array.isArray(c.photos) ? c.photos.map(String) : [],
    };
  }

  function cleanPayment(p) {
    return {
      id: String(p.id || makeId()),
      jobId: String(p.jobId || ''),
      date: parseDate(p.date) || '',
      amount: Number.isInteger(p.amount) ? p.amount : 0,
      note: String(p.note || ''),
      cleared: Boolean(p.cleared),
    };
  }

  function cleanLog(entry) {
    return { t: String(entry.t || ''), action: String(entry.action || ''), kind: String(entry.kind || ''), summary: String(entry.summary || '') };
  }

  function cleanTaxLines(map) {
    const out = {};
    Object.keys(map || {}).forEach((cat) => { if (CATEGORIES.includes(cat) && TAX_LINE_IDS.has(map[cat])) out[cat] = map[cat]; });
    return out;
  }

  // Validates anything loaded from storage or a backup file.
  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.jobs) || !Array.isArray(raw.costs)) {
      throw new Error('This file is not a Job Books backup.');
    }
    const base = emptyState();
    const s = raw.settings || {};
    const objects = (list) => (Array.isArray(list) ? list.filter((x) => x && typeof x === 'object') : []);
    const extras = {};
    Object.keys(EXTRA_STATE).forEach((key) => { extras[key] = EXTRA_STATE[key].clean(objects(raw[key])); });
    return {
      ...extras,
      version: 1,
      jobs: raw.jobs.map(cleanJob).filter((j) => j.name),
      costs: raw.costs.map(cleanCost).filter((c) => c.date && c.amount !== 0),
      payments: objects(raw.payments).map(cleanPayment).filter((p) => p.date && p.amount !== 0),
      log: objects(raw.log).map(cleanLog),
      settings: {
        businessName: String(s.businessName || ''),
        businessContact: String(s.businessContact || ''),
        allocate: s.allocate === 'even' ? 'even' : 'price',
        lastBackup: String(s.lastBackup || ''),
        taxLines: cleanTaxLines(s.taxLines),
        taxPlan: cleanTaxPlan(s.taxPlan),
      },
      lastImport: raw.lastImport && Array.isArray(raw.lastImport.ids)
        ? {
          kind: String(raw.lastImport.kind), ids: raw.lastImport.ids.map(String),
          cleared: Array.isArray(raw.lastImport.cleared) ? raw.lastImport.cleared.map(String) : [],
        } : base.lastImport,
    };
  }

  function fromJSON(text) {
    let raw;
    try { raw = JSON.parse(text); } catch (e) { throw new Error('This file is not a Job Books backup.'); }
    return normalizeState(raw);
  }

  function defaultAssign(category) { return AUTO_BY_DEFAULT.has(category) ? 'auto' : 'general'; }

  // ---------- job matching & allocation ----------

  function matchJobs(jobs, date) {
    return jobs.filter((j) => j.start && j.start <= date && date <= (j.end || FAR_FUTURE)).map((j) => j.id);
  }

  // Decides which job(s) one cost belongs to. Returns parts (per job) and a general remainder.
  function resolveCost(cost, jobs) {
    const amount = cost.amount;
    if (cost.splits && cost.splits.length) {
      const parts = cost.splits.filter((s) => s.target !== 'general' && jobs.some((j) => j.id === s.target)).map((s) => ({ jobId: s.target, cents: s.cents }));
      const general = amount - parts.reduce((a, p) => a + p.cents, 0);
      return { parts, general, how: 'splitpick' };
    }
    if (cost.assign === 'general') return { parts: [], general: amount, how: 'general' };
    if (cost.assign !== 'auto' && jobs.some((j) => j.id === cost.assign)) {
      return { parts: [{ jobId: cost.assign, cents: amount }], general: 0, how: 'picked' };
    }
    const ids = matchJobs(jobs, cost.date);
    if (!ids.length) return { parts: [], general: amount, how: 'nomatch' };
    const shares = splitCents(amount, ids.map(() => 1));
    return {
      parts: ids.map((jobId, i) => ({ jobId, cents: shares[i] })),
      general: 0,
      how: ids.length === 1 ? 'date' : 'split',
    };
  }

  function recognitionDate(job) { return job.end || job.start || ''; }

  function allocateCosts(state) {
    const byJob = {};
    const general = [];
    state.costs.forEach((cost) => {
      const r = resolveCost(cost, state.jobs);
      r.parts.forEach((p) => {
        (byJob[p.jobId] = byJob[p.jobId] || []).push({ cost, cents: p.cents, how: r.how });
      });
      if (r.general !== 0) general.push({ cost, cents: r.general, how: r.how });
    });
    return { byJob, general };
  }

  // General expenses of each year are shared by the jobs finished that year.
  function overheadShares(state, general) {
    const shares = {};
    const unallocated = {};
    const pools = {};
    general.forEach((g) => { const y = yearOf(g.cost.date); pools[y] = (pools[y] || 0) + g.cents; });
    Object.keys(pools).forEach((year) => {
      const jobs = state.jobs.filter((j) => yearOf(recognitionDate(j)) === year);
      if (!jobs.length) { unallocated[year] = pools[year]; return; }
      const weights = jobs.map((j) => (state.settings.allocate === 'even' ? 1 : Math.max(j.price, 0)));
      splitCents(pools[year], weights).forEach((cents, i) => { shares[jobs[i].id] = cents; });
    });
    return { shares, unallocated };
  }

  function jobSummaries(state) {
    const { byJob, general } = allocateCosts(state);
    const { shares } = overheadShares(state, general);
    return state.jobs.map((job) => {
      const items = byJob[job.id] || [];
      const costs = items.reduce((sum, it) => sum + it.cents, 0);
      const byCategory = {};
      items.forEach((it) => { byCategory[it.cost.category] = (byCategory[it.cost.category] || 0) + it.cents; });
      const overhead = shares[job.id] || 0;
      const received = state.payments.filter((p) => p.jobId === job.id).reduce((sum, p) => sum + p.amount, 0);
      const profitBeforeOverhead = job.price - costs;
      const profit = profitBeforeOverhead - overhead;
      let status = 'even';
      if (!items.length) status = 'nocosts';
      else if (profit > 0) status = 'making';
      else if (profit < 0) status = 'losing';
      return {
        job, items, costs, byCategory, overhead, profitBeforeOverhead, profit, status, received, owed: job.price - received,
        margin: job.price > 0 ? profit / job.price : null,
      };
    });
  }

  // ---------- profit & loss ----------

  function profitAndLoss(state, opts) {
    const { from = '', to = '', includeOpen = true, basis = 'job' } = opts || {};
    const cash = basis === 'cash';
    const inRange = (d) => (!from || d >= from) && (!to || d <= to);
    const counted = new Set(state.jobs.filter((j) => cash || includeOpen || j.done).map((j) => j.id));
    const revenue = cash ? cashRevenue(state, inRange) : state.jobs
      .filter((j) => counted.has(j.id) && inRange(recognitionDate(j)))
      .map((j) => ({ job: j, cents: j.price }))
      .sort((a, b) => recognitionDate(a.job).localeCompare(recognitionDate(b.job)));
    const jobCosts = {};
    const overhead = {};
    state.costs.filter((c) => inRange(c.date)).forEach((cost) => {
      const r = resolveCost(cost, state.jobs);
      r.parts.forEach((p) => {
        if (counted.has(p.jobId)) jobCosts[cost.category] = (jobCosts[cost.category] || 0) + p.cents;
      });
      if (r.general !== 0) overhead[cost.category] = (overhead[cost.category] || 0) + r.general;
    });
    const lines = (map) => CATEGORIES.filter((c) => map[c]).map((category) => ({ category, cents: map[category] }));
    const sum = (rows) => rows.reduce((a, r) => a + r.cents, 0);
    const jobCostLines = lines(jobCosts);
    const overheadLines = lines(overhead);
    const totalRevenue = sum(revenue);
    const totalJobCosts = sum(jobCostLines);
    const totalOverhead = sum(overheadLines);
    return {
      basis, from, to, revenue, totalRevenue,
      jobCosts: jobCostLines, totalJobCosts,
      grossProfit: totalRevenue - totalJobCosts,
      overhead: overheadLines, totalOverhead,
      netProfit: totalRevenue - totalJobCosts - totalOverhead,
    };
  }

  // Money actually received in the period, one line per job.
  function cashRevenue(state, inRange) {
    const byJob = new Map();
    state.payments.filter((p) => inRange(p.date)).forEach((p) => byJob.set(p.jobId, (byJob.get(p.jobId) || 0) + p.amount));
    return [...byJob.entries()]
      .map(([jobId, cents]) => ({ job: state.jobs.find((j) => j.id === jobId) || { id: jobId, name: '(deleted job)', start: '', end: '' }, cents }))
      .sort((a, b) => recognitionDate(a.job).localeCompare(recognitionDate(b.job)));
  }

  // Schedule C worksheet: cash receipts and expenses grouped by tax line.
  function taxSummary(state, opts) {
    const { from = '', to = '' } = opts || {};
    const inRange = (d) => (!from || d >= from) && (!to || d <= to);
    const grossReceipts = state.payments.filter((p) => inRange(p.date)).reduce((sum, p) => sum + p.amount, 0);
    const byLine = {};
    state.costs.filter((c) => inRange(c.date)).forEach((c) => {
      const id = taxLineFor(state.settings, c.category);
      const entry = byLine[id] || (byLine[id] = { cents: 0, categories: [] });
      entry.cents += c.amount;
      if (!entry.categories.includes(c.category)) entry.categories.push(c.category);
    });
    const lines = TAX_LINES.filter((l) => byLine[l.id]).map((l) => ({ id: l.id, label: l.label, cents: byLine[l.id].cents, categories: byLine[l.id].categories }));
    const totalExpenses = lines.reduce((sum, l) => sum + l.cents, 0);
    return { from, to, grossReceipts, lines, totalExpenses, netProfit: grossReceipts - totalExpenses };
  }

  // ---------- change log ----------

  const FIELDS = {
    job: ['name', 'client', 'price', 'start', 'end', 'done', 'notes'],
    cost: ['date', 'desc', 'who', 'amount', 'category', 'assign', 'splits', 'photos'],
    payment: ['date', 'amount', 'jobId', 'note'],
  };
  const FIELD_NAMES = { desc: 'description', who: 'employee', assign: 'applied to', jobId: 'job', start: 'start date', end: 'end date' };
  const MONEY_FIELDS = new Set(['price', 'amount']);

  function showField(field, value, label) {
    if (MONEY_FIELDS.has(field)) return fmt(value);
    if (field === 'photos') return `${value.length} photo${value.length === 1 ? '' : 's'}`;
    if (field === 'splits') return value.length ? `split ${value.length} ways` : 'not split';
    if (field === 'done') return value ? 'finished' : 'in progress';
    if (field === 'assign' || field === 'jobId') return label(value);
    return value === '' || value == null ? '(blank)' : String(value);
  }

  // Describes what changed between two versions of a record ('' when nothing did).
  function diffSummary(kind, before, after, label) {
    const name = label || ((x) => x);
    return FIELDS[kind]
      .filter((f) => JSON.stringify(before[f]) !== JSON.stringify(after[f]))
      .map((f) => `${FIELD_NAMES[f] || f} ${showField(f, before[f], name)} → ${showField(f, after[f], name)}`)
      .join('; ');
  }

  function describe(kind, rec, label) {
    const name = label || ((x) => x);
    if (kind === 'job') return `Job "${rec.name}"`;
    if (kind === 'payment') return `Payment ${fmt(rec.amount)} from ${name(rec.jobId)} on ${rec.date}`;
    return `${rec.kind === 'payroll' ? 'Payroll' : 'Expense'} "${rec.desc || rec.who}" ${fmt(rec.amount)} on ${rec.date}`;
  }

  function makeLog(action, kind, summary, now) {
    return { t: now || new Date().toISOString(), action, kind, summary };
  }

  // The getting-started checklist: which first steps have been done.
  function setupProgress(state) {
    return [
      { id: 'name', label: 'Enter your business name', done: Boolean(state.settings.businessName) },
      { id: 'job', label: 'Add your first job', done: state.jobs.length > 0 },
      { id: 'payment', label: 'Record a payment from a client', done: state.payments.length > 0 },
      { id: 'receipt', label: 'Add a receipt or expense', done: state.costs.some((c) => c.kind === 'expense') },
      { id: 'backup', label: 'Download a backup', done: Boolean(state.settings.lastBackup) },
      { id: 'package', label: 'Try the accountant package', done: state.log.some((e) => e.action === 'exported') },
    ];
  }

  // ---------- accountant export ----------

  function slug(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  }

  function photoFileName(cost, index) {
    const what = slug(cost.desc || cost.who) || (cost.kind === 'payroll' ? 'payroll' : 'receipt');
    return `${cost.date}_${(cost.amount / 100).toFixed(2)}_${what}_${index + 1}.jpg`;
  }

  // Builds the sheets (as rows of cells, money in dollars) and the receipt files for the accountant package.
  function exportTables(state, opts) {
    const { from = '', to = '' } = opts || {};
    const inRange = (d) => (!from || d >= from) && (!to || d <= to);
    const dollars = (c) => c / 100;
    const jobName = (id) => (id === 'general' ? 'General expense' : (state.jobs.find((j) => j.id === id) || { name: '(deleted job)' }).name);
    const appliedTo = (cost) => {
      const r = resolveCost(cost, state.jobs);
      const names = r.parts.map((p) => jobName(p.jobId));
      if (r.general !== 0) names.push('General expense');
      return names.join(' + ');
    };
    const yes = (flag) => (flag ? 'Yes' : '');
    const used = new Set();
    const photos = [];
    const filesFor = (cost) => cost.photos.map((id, i) => {
      const base = photoFileName(cost, i).replace(/\.jpg$/, '');
      let name = `${base}.jpg`;
      for (let n = 2; used.has(name); n++) name = `${base}-${n}.jpg`;
      used.add(name);
      photos.push({ id, path: `receipts/${name}` });
      return `receipts/${name}`;
    }).join('; ');
    const costsIn = state.costs.filter((c) => inRange(c.date)).sort((a, b) => a.date.localeCompare(b.date));
    const period = from || to ? `${from || 'start'} to ${to || 'today'}` : 'All dates';
    const tax = taxSummary(state, { from, to });
    const pl = profitAndLoss(state, { from, to, basis: 'cash' });
    const money = (rows) => rows.map(([label, cents]) => [label, cents == null ? '' : dollars(cents)]);
    const sheets = {
      'Tax summary': [
        ['Schedule C worksheet — for your accountant to review (sole proprietor / single-member LLC)'], [`Period: ${period}`, ''], [],
        ['Gross receipts (money received)', dollars(tax.grossReceipts)], [],
        ['Expenses by Schedule C line', 'Amount', 'Categories included'],
        ...tax.lines.map((l) => [l.label, dollars(l.cents), l.categories.join(', ')]),
        ['Total expenses', dollars(tax.totalExpenses), ''], [], ['Net profit', dollars(tax.netProfit), ''],
      ],
      'Profit & Loss': [['Profit & Loss (cash basis)', ''], [`Period: ${period}`, ''], [], ...money(plToRows(pl))],
      'Money received': [['Date', 'Job', 'Client', 'Amount', 'Note', 'Matched to bank'],
        ...state.payments.filter((p) => inRange(p.date)).sort((a, b) => a.date.localeCompare(b.date))
          .map((p) => [p.date, jobName(p.jobId), (state.jobs.find((j) => j.id === p.jobId) || {}).client || '', dollars(p.amount), p.note, yes(p.cleared)])],
      Expenses: [['Date', 'What', 'Category', 'Tax line', 'Applied to', 'Amount', 'Receipt files', 'Matched to bank'],
        ...costsIn.filter((c) => c.kind === 'expense').map((c) => [c.date, c.desc, c.category, `Line ${taxLineFor(state.settings, c.category)}`, appliedTo(c), dollars(c.amount), filesFor(c), yes(c.cleared)])],
      Payroll: [['Date', 'Employee', 'Applied to', 'Amount', 'Paperwork files', 'Matched to bank'],
        ...costsIn.filter((c) => c.kind === 'payroll').map((c) => [c.date, c.who, appliedTo(c), dollars(c.amount), filesFor(c), yes(c.cleared)])],
      Jobs: [['Job', 'Client', 'Start', 'End', 'Status', 'Price', 'Received', 'Still owed', 'Costs', 'Profit (after general expenses)'],
        ...jobSummaries(state).map((s) => [s.job.name, s.job.client, s.job.start, s.job.end, s.job.done ? 'Finished' : 'In progress',
          dollars(s.job.price), dollars(s.received), dollars(s.owed), dollars(s.costs), dollars(s.profit)])],
      'Change log': [['When', 'Action', 'What'], ...state.log.map((e) => [e.t, `${e.action} ${e.kind}`, e.summary])],
    };
    return { sheets, photos };
  }

  // Flat rows ([label, cents|null]) used for Excel, CSV and print exports.
  function plToRows(pl) {
    const rows = [['Revenue', null]];
    pl.revenue.forEach((r) => rows.push([`  ${r.job.name}`, r.cents]));
    rows.push(['Total revenue', pl.totalRevenue], ['', null], ['Cost of jobs', null]);
    pl.jobCosts.forEach((r) => rows.push([`  ${r.category}`, r.cents]));
    rows.push(['Total cost of jobs', pl.totalJobCosts], ['Gross profit', pl.grossProfit], ['', null], ['General expenses', null]);
    pl.overhead.forEach((r) => rows.push([`  ${r.category}`, r.cents]));
    rows.push(['Total general expenses', pl.totalOverhead], ['', null], ['NET PROFIT', pl.netProfit]);
    return rows;
  }

  function yearsInData(state) {
    const years = new Set([yearOf(todayISO())]);
    state.jobs.forEach((j) => { const y = yearOf(recognitionDate(j)); if (y) years.add(y); });
    state.costs.forEach((c) => { const y = yearOf(c.date); if (y) years.add(y); });
    return [...years].sort().reverse();
  }

  // ---------- import ----------

  const GUESS = {
    costs: [
      ['date', /date|day|when/i], ['amount', /amount|total|cost|paid|charge|debit|spent|price/i],
      ['category', /categ|type|account|class/i], ['job', /job|project/i],
      ['desc', /desc|memo|vendor|payee|merchant|detail|item|note|name/i],
    ],
    payroll: [
      ['date', /date|day|when|period/i], ['amount', /amount|total|gross|wage|pay|cost/i],
      ['job', /job|project/i], ['who', /employee|person|staff|worker|name|payee/i],
    ],
    payments: [
      ['date', /date|day|when|received/i], ['amount', /amount|total|paid|payment|received|deposit/i],
      ['job', /job|project|customer|client|invoice/i], ['desc', /note|memo|desc|check|ref|method/i],
    ],
    jobs: [
      ['client', /client|customer/i], ['name', /job|project|name|desc/i],
      ['price', /price|charge|quote|estimate|amount|total|contract|bid/i],
      ['start', /start|begin/i], ['end', /end|finish|complete|done|close/i],
    ],
  };
  const REQUIRED = { costs: ['date', 'amount'], payroll: ['date', 'amount'], payments: ['date', 'amount', 'job'], jobs: ['name', 'price', 'start'] };

  function importFields(kind) { return GUESS[kind].map(([f]) => f); }
  function requiredFields(kind) { return REQUIRED[kind]; }

  function cellText(v) { return v == null ? '' : String(v).trim(); }

  function findHeaderRow(rows) {
    const limit = Math.min(rows.length, HEADER_SCAN_ROWS);
    for (let i = 0; i < limit; i++) {
      const labels = (rows[i] || []).filter((c) => cellText(c) && Number.isNaN(Number(cellText(c).replace(/[$,]/g, ''))));
      if (labels.length >= 2) return i;
    }
    return 0;
  }

  // Returns { field: columnIndex or -1 } by matching header names.
  function guessMapping(kind, headers) {
    const used = new Set();
    const map = {};
    GUESS[kind].forEach(([field, pattern]) => {
      const idx = headers.findIndex((h, i) => !used.has(i) && pattern.test(cellText(h)));
      map[field] = idx;
      if (idx >= 0) used.add(idx);
    });
    return map;
  }

  const CATEGORY_WORDS = [
    ['Licenses & permits', /licen[sc]e|permit/i],
    ['Utilities & phone', /electric(?!ian)|energy|utilit|water bill|gas bill|natural gas|phone|internet|verizon|at&t|comcast/i],
    ['Meals', /restaurant|lunch|dinner|breakfast|coffee|diner|grill|pizza|cafe|mcdonald|chipotle|olive garden/i],
    ['Fuel', /\b(gas|fuel|diesel|shell|exxon|chevron|sunoco|speedway|wawa|bp)\b/i],
    ['Subcontractors', /subcontract|\bsub\b|contractor|electrician|plumb/i],
    ['Equipment rental', /rental|\brent\b|sunbelt|united rentals/i],
    ['Insurance', /insurance|geico|progressive|state farm/i],
    ['Advertising', /advert|marketing|facebook|\bads\b|yard sign|flyer|website/i],
    ['Professional fees', /attorney|lawyer|legal|accountant|\bcpa\b|bookkeep/i],
    ['Travel', /hotel|motel|airline|airfare|lodging|airbnb/i],
    ['Interest', /interest|loan payment/i],
    ['Repairs & maintenance', /repair|maint|service call/i],
    ['Office & software', /software|subscription|office|quickbooks|adobe|google|microsoft/i],
    ['Tools & equipment', /\btools?\b|dewalt|milwaukee|harbor freight/i],
    ['Vehicle', /truck|vehicle|\bauto\b|\btires?\b|oil change|registration/i],
    ['Materials', /lumber|home depot|lowe'?s|material|suppl|paint|hardware|concrete|drywall|tile|plywood|sherwin/i],
  ];

  function guessCategory(text) {
    const hit = CATEGORY_WORDS.find(([, re]) => re.test(text || ''));
    return hit ? hit[0] : 'Other';
  }

  function categoryFrom(cell, desc) {
    const exact = CATEGORIES.find((c) => c.toLowerCase() === cellText(cell).toLowerCase());
    return exact || guessCategory(`${cellText(cell)} ${desc}`);
  }

  function jobByName(jobs, name) {
    const key = cellText(name).toLowerCase();
    return key ? jobs.find((j) => j.name.toLowerCase() === key) : undefined;
  }

  function pick(row, map, field) { return map[field] >= 0 ? row[map[field]] : ''; }

  // Turns sheet rows (after the header) into new items; bad rows go to `skipped` with a reason.
  function rowsToItems(kind, rows, map, jobs) {
    const items = [];
    const skipped = [];
    rows.forEach((row, i) => {
      const rowNumber = i + 1;
      if (!row || row.every((c) => !cellText(c))) return;
      const result = kind === 'jobs' ? jobFromRow(row, map)
        : kind === 'payments' ? paymentFromRow(row, map, jobs) : costFromRow(kind, row, map, jobs);
      if (result.error) skipped.push({ row: rowNumber, reason: result.error });
      else items.push(result.item);
    });
    return { items, skipped };
  }

  function jobFromRow(row, map) {
    const name = cellText(pick(row, map, 'name'));
    const price = parseMoney(pick(row, map, 'price'));
    const start = parseDate(pick(row, map, 'start'));
    const end = parseDate(pick(row, map, 'end')) || '';
    if (!name) return { error: 'No job name' };
    if (price == null || price < 0) return { error: 'No price' };
    if (!start) return { error: 'No valid start date' };
    return { item: { id: makeId(), name, client: cellText(pick(row, map, 'client')), price, start, end, done: Boolean(end), notes: '' } };
  }

  function paymentFromRow(row, map, jobs) {
    const date = parseDate(pick(row, map, 'date'));
    const raw = parseMoney(pick(row, map, 'amount'));
    if (!date) return { error: 'No valid date' };
    if (raw == null || raw === 0) return { error: 'No amount' };
    const matched = jobByName(jobs, pick(row, map, 'job'));
    if (!matched) return { error: 'No matching job' };
    return { item: { id: makeId(), jobId: matched.id, date, amount: Math.abs(raw), note: cellText(pick(row, map, 'desc')) } };
  }

  function costFromRow(kind, row, map, jobs) {
    const date = parseDate(pick(row, map, 'date'));
    const raw = parseMoney(pick(row, map, 'amount'));
    if (!date) return { error: 'No valid date' };
    if (raw == null || raw === 0) return { error: 'No amount' };
    const amount = Math.abs(raw);
    const matched = jobByName(jobs, pick(row, map, 'job'));
    if (kind === 'payroll') {
      return { item: { id: makeId(), kind: 'payroll', date, desc: '', who: cellText(pick(row, map, 'who')), amount, category: 'Payroll', assign: matched ? matched.id : 'auto' } };
    }
    const desc = cellText(pick(row, map, 'desc')) || '(no description)';
    const category = categoryFrom(pick(row, map, 'category'), desc);
    return { item: { id: makeId(), kind: 'expense', date, desc, who: '', amount, category, assign: matched ? matched.id : defaultAssign(category) } };
  }

  function dupKey(item) {
    if ('price' in item) return `job|${item.name.toLowerCase()}|${item.start}|${item.price}`;
    if ('jobId' in item) return `payment|${item.jobId}|${item.date}|${item.amount}`;
    return `${item.kind}|${item.date}|${item.amount}|${(item.kind === 'payroll' ? item.who : item.desc).toLowerCase()}`;
  }

  // Splits items into new ones and ones already in the books (or repeated in the file).
  function dedupe(items, state) {
    const seen = new Set([...state.jobs, ...state.costs, ...state.payments].map(dupKey));
    const fresh = [];
    const dupes = [];
    items.forEach((item) => {
      const key = dupKey(item);
      if (seen.has(key)) { dupes.push(item); return; }
      seen.add(key);
      fresh.push(item);
    });
    return { fresh, dupes };
  }

  // ---------- CSV (used when the Excel reader is unavailable) ----------

  function parseCSV(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  function toCSV(rows) {
    const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return rows.map((r) => r.map(esc).join(',')).join('\n');
  }

  return {
    EXTRA_STATE, CATEGORIES, TAX_LINES, setupProgress, cleanSplits, DEFAULT_TAX_PLAN, taxLineFor, taxSummary, exportTables, photoFileName, diffSummary, describe, makeLog, parseMoney, fmt, parseDate, todayISO, yearOf, splitCents, makeId,
    emptyState, normalizeState, fromJSON, defaultAssign, matchJobs, resolveCost,
    allocateCosts, overheadShares, jobSummaries, profitAndLoss, plToRows, yearsInData,
    importFields, requiredFields, findHeaderRow, guessMapping, guessCategory,
    rowsToItems, dedupe, parseCSV, toCSV, recognitionDate,
  };
});
