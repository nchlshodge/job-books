/* Job Books engine — pure functions, no DOM. Runs in the browser and in Node.
 * All money is integer cents. State is never mutated; functions return new values. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JobBooks = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CATEGORIES = [
    'Materials', 'Subcontractors', 'Equipment rental', 'Payroll',
    'Fuel', 'Vehicle', 'Insurance', 'Tools & equipment',
    'Office & software', 'Advertising', 'Other',
  ];
  const AUTO_BY_DEFAULT = new Set(['Materials', 'Subcontractors', 'Equipment rental', 'Payroll']);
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

  function emptyState() {
    return { version: 1, jobs: [], costs: [], settings: { businessName: '', allocate: 'price', lastBackup: '' }, lastImport: null };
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
    return {
      id: String(c.id || makeId()),
      kind: c.kind === 'payroll' ? 'payroll' : 'expense',
      date: parseDate(c.date) || '',
      desc: String(c.desc || '').trim(),
      who: String(c.who || '').trim(),
      amount: Number.isInteger(c.amount) ? c.amount : 0,
      category: c.kind === 'payroll' ? 'Payroll' : category,
      assign: String(c.assign || 'auto'),
      photos: Array.isArray(c.photos) ? c.photos.map(String) : [],
    };
  }

  // Validates anything loaded from storage or a backup file.
  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.jobs) || !Array.isArray(raw.costs)) {
      throw new Error('This file is not a Job Books backup.');
    }
    const base = emptyState();
    const s = raw.settings || {};
    return {
      version: 1,
      jobs: raw.jobs.map(cleanJob).filter((j) => j.name),
      costs: raw.costs.map(cleanCost).filter((c) => c.date && c.amount !== 0),
      settings: {
        businessName: String(s.businessName || ''),
        allocate: s.allocate === 'even' ? 'even' : 'price',
        lastBackup: String(s.lastBackup || ''),
      },
      lastImport: raw.lastImport && Array.isArray(raw.lastImport.ids)
        ? { kind: String(raw.lastImport.kind), ids: raw.lastImport.ids.map(String) } : base.lastImport,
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
      const profitBeforeOverhead = job.price - costs;
      const profit = profitBeforeOverhead - overhead;
      let status = 'even';
      if (!items.length) status = 'nocosts';
      else if (profit > 0) status = 'making';
      else if (profit < 0) status = 'losing';
      return {
        job, items, costs, byCategory, overhead, profitBeforeOverhead, profit, status,
        margin: job.price > 0 ? profit / job.price : null,
      };
    });
  }

  // ---------- profit & loss ----------

  function profitAndLoss(state, opts) {
    const { from = '', to = '', includeOpen = true } = opts || {};
    const inRange = (d) => (!from || d >= from) && (!to || d <= to);
    const counted = new Set(state.jobs.filter((j) => includeOpen || j.done).map((j) => j.id));
    const revenue = state.jobs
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
      from, to, revenue, totalRevenue,
      jobCosts: jobCostLines, totalJobCosts,
      grossProfit: totalRevenue - totalJobCosts,
      overhead: overheadLines, totalOverhead,
      netProfit: totalRevenue - totalJobCosts - totalOverhead,
    };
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
    jobs: [
      ['client', /client|customer/i], ['name', /job|project|name|desc/i],
      ['price', /price|charge|quote|estimate|amount|total|contract|bid/i],
      ['start', /start|begin/i], ['end', /end|finish|complete|done|close/i],
    ],
  };
  const REQUIRED = { costs: ['date', 'amount'], payroll: ['date', 'amount'], jobs: ['name', 'price', 'start'] };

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
    ['Fuel', /\b(gas|fuel|diesel|shell|exxon|chevron|sunoco|speedway|wawa|bp)\b/i],
    ['Subcontractors', /subcontract|\bsub\b|contractor|electrician|plumb/i],
    ['Equipment rental', /rental|\brent\b|sunbelt|united rentals/i],
    ['Insurance', /insurance|geico|progressive|state farm/i],
    ['Advertising', /advert|marketing|facebook|\bads\b|yard sign|flyer|website/i],
    ['Office & software', /software|subscription|office|quickbooks|adobe|google|microsoft|phone|internet|verizon|at&t/i],
    ['Tools & equipment', /\btools?\b|dewalt|milwaukee|harbor freight/i],
    ['Vehicle', /truck|vehicle|\bauto\b|\btires?\b|oil change|registration|maint/i],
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
      const result = kind === 'jobs' ? jobFromRow(row, map) : costFromRow(kind, row, map, jobs);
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
    return `${item.kind}|${item.date}|${item.amount}|${(item.kind === 'payroll' ? item.who : item.desc).toLowerCase()}`;
  }

  // Splits items into new ones and ones already in the books (or repeated in the file).
  function dedupe(items, state) {
    const seen = new Set([...state.jobs, ...state.costs].map(dupKey));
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
    CATEGORIES, parseMoney, fmt, parseDate, todayISO, yearOf, splitCents, makeId,
    emptyState, normalizeState, fromJSON, defaultAssign, matchJobs, resolveCost,
    allocateCosts, overheadShares, jobSummaries, profitAndLoss, plToRows, yearsInData,
    importFields, requiredFields, findHeaderRow, guessMapping, guessCategory,
    rowsToItems, dedupe, parseCSV, toCSV, recognitionDate,
  };
});
