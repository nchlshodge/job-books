'use strict';
const JB = window.JobBooks;
const STORE_KEY = 'jobbooks.v1';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const BACKUP_REMINDER_DAYS = 30;
const TOAST_MS = 2600;
const PREVIEW_ROWS = 6;
const DESC_SUGGESTIONS_MAX = 300;
const TABS = [['jobs', 'Jobs'], ['payments', 'Money received'], ['costs', 'Receipts & expenses'], ['payroll', 'Payroll'], ['docs', 'Estimates & invoices'], ['import', 'Import'], ['pl', 'Profit & Loss'], ['planner', 'Tax planner'], ['accountant', 'For my accountant']];

let saveFailed = false;
function readFlag(name) {
  try { return localStorage.getItem(`jobbooks.${name}`) === '1'; } catch (e) { return false; }
}
function writeFlag(name, value) {
  try { localStorage.setItem(`jobbooks.${name}`, value ? '1' : '0'); } catch (e) { /* the guide simply shows again */ }
}
function loadState() {
  try {
    const text = localStorage.getItem(STORE_KEY);
    if (text) return JB.fromJSON(text);
  } catch (e) { console.error('Could not load saved data', e); }
  return JB.emptyState();
}
let state = loadState();
const thisYear = JB.yearOf(JB.todayISO());
let ui = {
  tab: 'jobs', jobId: null, jobFilter: 'all', costYear: thisYear, costShow: 'all',
  plYear: thisYear, plOpen: true, plBasis: state.payments.length ? 'cash' : 'job', acctYear: thisYear, showAllLog: false, imp: null,
};

function setState(next) {
  state = next;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); saveFailed = false; } catch (e) { saveFailed = true; }
  render();
}

// Saves new data and records what changed in the change log.
function commit(next, entries) {
  setState({ ...next, log: [...next.log, ...entries] });
}
const logIt = (action, kind, summary) => JB.makeLog(action, kind, summary);

// ---------- small helpers ----------
const $ = (sel, root = document) => root.querySelector(sel);
// Every piece of user-entered text passes through esc() before it is placed into HTML.
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (c) => JB.fmt(c);
const signed = (c) => `<span class="${c < 0 ? 'bad' : c > 0 ? 'good' : ''}">${money(c)}</span>`;
function niceDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${MONTHS[+m - 1]} ${+d}, ${y}`;
}
function dollarsInput(cents) { return cents ? (cents / 100).toFixed(2) : ''; }
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg; el.setAttribute('role', 'status');
  document.body.appendChild(el);
  setTimeout(() => el.remove(), TOAST_MS);
}
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const jobName = (id) => (state.jobs.find((j) => j.id === id) || {}).name || 'Unknown job';
const sortedJobs = () => [...state.jobs].sort((a, b) => (b.start || '').localeCompare(a.start || ''));
const assignLabel = (v) => (v === 'auto' ? 'match by date' : v === 'general' ? 'general expense' : jobName(v));
// Log entries for adding or editing a job, cost or payment (none when nothing changed).
function changeEntries(kind, prev, next) {
  if (!prev) return [logIt('added', kind, JB.describe(kind, next, jobName))];
  const diff = JB.diffSummary(kind, prev, next, assignLabel);
  return diff ? [logIt('edited', kind, `${JB.describe(kind, prev, jobName)}: ${diff}`)] : [];
}
const HOW = { picked: 'Picked', date: 'Matched by date', split: 'Split between jobs', splitpick: 'Split by you', general: 'General', nomatch: 'General (no job that day)' };

// ---------- render ----------
function render() {
  $('#bizname').textContent = state.settings.businessName;
  $('#tabs').innerHTML = TABS.map(([id, label]) =>
    `<button data-act="tab" data-tab="${id}" ${ui.tab === id ? 'aria-current="page"' : ''}>${label}</button>`).join('');
  const views = {
    jobs: ui.jobId ? jobDetailView : jobsView, payments: paymentsView, costs: () => costsView('expense'),
    payroll: () => costsView('payroll'), docs: docsView, import: importView, pl: plView, planner: plannerView, accountant: accountantView,
  };
  const warning = saveFailed ? '<div class="note">Your browser would not save the latest change. Use Settings &amp; backup to download a copy now.</div>' : '';
  $('#lists').innerHTML = suggestionLists();
  $('#view').innerHTML = warning + views[ui.tab]();
}

function yearOptions(selected, withAll) {
  const years = JB.yearsInData(state);
  return (withAll ? `<option value="all" ${selected === 'all' ? 'selected' : ''}>All years</option>` : '') +
    years.map((y) => `<option ${y === selected ? 'selected' : ''}>${y}</option>`).join('');
}

// ----- jobs list -----
function jobsView() {
  const all = JB.jobSummaries(state);
  const sums = all.filter((s) => ui.jobFilter === 'all' || (ui.jobFilter === 'open' ? !s.job.done : s.job.done))
    .sort((a, b) => (b.job.start || '').localeCompare(a.job.start || ''));
  const charged = all.reduce((a, s) => a + s.job.price, 0);
  const profit = all.reduce((a, s) => a + s.profit, 0);
  const losing = all.filter((s) => s.status === 'losing').length;
  const owed = all.reduce((a, s) => a + Math.max(s.owed, 0), 0);
  const filters = [['all', 'All'], ['open', 'In progress'], ['done', 'Finished']];
  return `
  <div class="row between"><div><h1>Jobs</h1><p class="sub">Add a job and what you charge. Add costs to it and it tells you if you made money.</p></div>
    <button class="btn primary" data-act="new-job">+ New job</button></div>
  ${dueNotice()}
  ${guideCard()}
  ${state.jobs.length ? `<div class="tiles">
    <div class="tile"><div class="k">Charged (all jobs)</div><div class="v">${money(charged)}</div></div>
    <div class="tile"><div class="k">Still owed to you</div><div class="v">${money(owed)}</div><div class="n">charged minus money received</div></div>
    <div class="tile"><div class="k">Profit after everything</div><div class="v">${signed(profit)}</div><div class="n">after your share of gas, insurance, etc.</div></div>
    <div class="tile"><div class="k">Jobs losing money</div><div class="v ${losing ? 'bad' : ''}">${losing}</div></div></div>
  <div class="chips" style="margin-bottom:10px">${filters.map(([id, l]) => `<button class="chip" data-act="job-filter" data-f="${id}" aria-pressed="${ui.jobFilter === id}">${l}</button>`).join('')}</div>` : ''}
  <div class="card tablewrap">${sums.length ? `<table><thead><tr><th>Job</th><th class="hide-sm">Dates</th><th class="num">Charged</th><th class="num hide-sm">Owed</th><th class="num">Costs</th><th class="num">Profit</th><th>Status</th></tr></thead><tbody>
    ${sums.map((s) => `<tr class="click" data-act="open-job" data-id="${esc(s.job.id)}">
      <td><strong>${esc(s.job.name)}</strong><div class="small muted">${esc(s.job.client)}</div></td>
      <td class="hide-sm small">${niceDate(s.job.start)} – ${s.job.end ? niceDate(s.job.end) : 'ongoing'}</td>
      <td class="num">${money(s.job.price)}</td><td class="num hide-sm">${money(s.owed)}</td><td class="num">${money(s.costs)}</td><td class="num"><strong>${signed(s.profit)}</strong></td>
      <td>${statusPill(s)}</td></tr>`).join('')}</tbody></table>`
    : `<div class="empty"><strong>${state.jobs.length ? 'No jobs here' : 'No jobs yet'}</strong>${state.jobs.length ? 'Try a different filter.' : 'Click “New job”, or bring in a spreadsheet with “Import from Excel”.'}</div>`}</div>`;
}
function statusPill(s) {
  const label = { making: 'Making money', losing: 'Losing money', nocosts: 'No costs yet', even: 'Break even' }[s.status];
  return `<span class="pill ${s.status}">${label}</span>${s.job.done ? '' : ' <span class="pill open">In progress</span>'}`;
}

// ----- job detail -----
function jobDetailView() {
  const s = JB.jobSummaries(state).find((x) => x.job.id === ui.jobId);
  if (!s) { ui.jobId = null; return jobsView(); }
  const j = s.job;
  const usedPct = j.price > 0 ? Math.min(100, Math.round(((s.costs + s.overhead) / j.price) * 100)) : 0;
  const over = s.profit < 0;
  const margin = s.margin != null ? ` (${Math.round(s.margin * 100)}% of what you charged)` : '';
  const verdict = s.status === 'nocosts' ? 'No costs entered yet.' : over ? `You are losing ${money(-s.profit)} on this job.` : `You made ${money(s.profit)} on this job${margin}.`;
  return `
  <p style="margin:14px 0 0"><button class="link" data-act="back-jobs">← All jobs</button></p>
  <div class="row between"><div><h1>${esc(j.name)}</h1><p class="sub">${esc(j.client)}${j.client ? ' · ' : ''}${niceDate(j.start)} – ${j.end ? niceDate(j.end) : 'ongoing'} ${statusPill(s)}</p></div>
    <div class="row"><button class="btn" data-act="edit-job" data-id="${esc(j.id)}">Edit job</button>
      <button class="btn" data-act="new-invoice" data-job="${esc(j.id)}">Create invoice</button>
      <button class="btn" data-act="toggle-done" data-id="${esc(j.id)}">${j.done ? 'Reopen' : 'Mark finished'}</button></div></div>
  <div class="tiles">
    <div class="tile"><div class="k">You charge</div><div class="v">${money(j.price)}</div></div>
    <div class="tile"><div class="k">Received</div><div class="v">${money(s.received)}</div><div class="n">${s.owed > 0 ? `${money(s.owed)} still owed` : s.owed < 0 ? `${money(-s.owed)} over the price` : 'paid in full'}</div></div>
    <div class="tile"><div class="k">Costs on this job</div><div class="v">${money(s.costs)}</div></div>
    <div class="tile"><div class="k">Share of general expenses</div><div class="v">${money(s.overhead)}</div><div class="n">gas, insurance, etc. for ${esc(JB.yearOf(JB.recognitionDate(j)))}</div></div>
    <div class="tile"><div class="k">Profit</div><div class="v">${signed(s.profit)}</div><div class="n">${money(s.profitBeforeOverhead)} before general expenses</div></div></div>
  <div class="card"><strong class="${over ? 'bad' : s.status === 'making' ? 'good' : ''}">${verdict}</strong>
    <div class="bar ${over ? 'over' : ''}"><span style="width:${usedPct}%"></span></div>
    <div class="small muted">${usedPct}% of the price is used up by costs and general expenses.</div></div>
  <div class="card"><div class="row between" style="margin-bottom:8px"><h2 style="margin:0">Costs on this job</h2>
    <div class="row"><button class="btn small" data-act="new-cost" data-kind="expense" data-job="${esc(j.id)}">+ Receipt / expense</button>
    <button class="btn small" data-act="new-cost" data-kind="payroll" data-job="${esc(j.id)}">+ Payroll</button></div></div>
  ${s.items.length ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>What</th><th>Category</th><th>How it got here</th><th class="num">Amount</th></tr></thead><tbody>
    ${[...s.items].sort((a, b) => a.cost.date.localeCompare(b.cost.date)).map((it) => `<tr class="click" data-act="edit-cost" data-id="${esc(it.cost.id)}">
      <td>${niceDate(it.cost.date)}</td><td>${esc(costLabel(it.cost))}${clip(it.cost)}</td><td>${esc(it.cost.category)}</td>
      <td class="small muted">${HOW[it.how]}${it.cents !== it.cost.amount ? ` (your share of ${money(it.cost.amount)})` : ''}</td><td class="num">${money(it.cents)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="4">Total</td><td class="num">${money(s.costs)}</td></tr></tfoot></table></div>`
    : '<div class="empty">Nothing on this job yet. Add a receipt or payroll — or enter them on the other tabs and they will land here by date.</div>'}</div>
  <div class="card"><div class="row between" style="margin-bottom:8px"><h2 style="margin:0">Money received</h2>
    <button class="btn small" data-act="new-payment" data-job="${esc(j.id)}">+ Payment</button></div>
  ${paymentsTable(state.payments.filter((p) => p.jobId === j.id), false)}</div>`;
}

// ----- money received -----
function paymentsTable(list, showJob) {
  if (!list.length) return '<div class="empty">No payments recorded yet.</div>';
  const rows = [...list].sort((a, b) => b.date.localeCompare(a.date));
  const total = rows.reduce((a, p) => a + p.amount, 0);
  return `<div class="tablewrap"><table><thead><tr><th>Date</th>${showJob ? '<th>Job</th>' : ''}<th>Note</th><th class="num">Amount</th></tr></thead><tbody>
    ${rows.map((p) => `<tr class="click" data-act="edit-payment" data-id="${esc(p.id)}"><td>${niceDate(p.date)}</td>${showJob ? `<td>${esc(jobName(p.jobId))}</td>` : ''}<td>${esc(p.note)}${bankMark(p)}</td><td class="num">${money(p.amount)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="${showJob ? 3 : 2}">Total (${rows.length})</td><td class="num">${money(total)}</td></tr></tfoot></table></div>`;
}
function paymentsView() {
  const list = state.payments.filter((p) => ui.costYear === 'all' || JB.yearOf(p.date) === ui.costYear);
  return `
  <div class="row between"><div><h1>Money received</h1><p class="sub">Every payment a client makes you. This is what the cash-basis Profit &amp; Loss and your accountant use as income.</p></div>
    <button class="btn primary" data-act="new-payment">+ Add payment</button></div>
  ${quickPaymentRow()}
  <div class="row" style="margin-bottom:10px"><select data-change="cost-year" style="width:auto" aria-label="Year">${yearOptions(ui.costYear, true)}</select></div>
  <div class="card">${paymentsTable(list, true)}</div>`;
}
const clip = (c) => (c.photos && c.photos.length ? ` <span class="small muted" title="Has receipt photo">📎${c.photos.length}</span>` : '');
const bankMark = (e) => (e.cleared ? ' <span class="small good" title="Matched to your bank">✓ bank</span>' : '');
const costLabel = (c) => (c.kind === 'payroll' ? `Payroll — ${c.who || 'staff'}` : c.desc);

// ----- receipts & payroll lists -----
function costsView(kind) {
  const isPay = kind === 'payroll';
  const rows = state.costs.filter((c) => c.kind === kind && (ui.costYear === 'all' || JB.yearOf(c.date) === ui.costYear))
    .map((c) => ({ c, r: JB.resolveCost(c, state.jobs) }))
    .filter(({ c, r }) => ({ all: true, general: r.general !== 0, jobs: r.parts.length > 0, nophoto: !c.photos.length })[ui.costShow])
    .sort((a, b) => b.c.date.localeCompare(a.c.date));
  const total = rows.reduce((a, { c }) => a + c.amount, 0);
  const people = {};
  if (isPay) rows.forEach(({ c }) => { const n = c.who || 'Unnamed'; people[n] = (people[n] || 0) + c.amount; });
  return `
  <div class="row between"><div><h1>${isPay ? 'Payroll' : 'Receipts & expenses'}</h1>
    <p class="sub">${isPay ? 'You run payroll elsewhere — just enter what each payroll cost you here.' : 'Gas, materials, anything you paid for. Not sure which job? Pick “Match by date”.'}</p></div>
    <button class="btn primary" data-act="new-cost" data-kind="${kind}">+ ${isPay ? 'Add payroll' : 'Add receipt'}</button></div>
  <div class="row" style="margin-bottom:10px"><select data-change="cost-year" style="width:auto" aria-label="Year">${yearOptions(ui.costYear, true)}</select>
    <select data-change="cost-show" style="width:auto" aria-label="Show">
      <option value="all" ${ui.costShow === 'all' ? 'selected' : ''}>Everything</option>
      <option value="jobs" ${ui.costShow === 'jobs' ? 'selected' : ''}>On a job</option>
      <option value="general" ${ui.costShow === 'general' ? 'selected' : ''}>General only</option>
      <option value="nophoto" ${ui.costShow === 'nophoto' ? 'selected' : ''}>Missing a photo</option></select></div>
  ${recurringCards(kind)}
  ${quickCostRow(kind)}
  ${isPay && Object.keys(people).length ? `<div class="tiles">${Object.entries(people).map(([n, v]) => `<div class="tile"><div class="k">${esc(n)}</div><div class="v">${money(v)}</div></div>`).join('')}</div>` : ''}
  <div class="card tablewrap">${rows.length ? `<table><thead><tr><th>Date</th><th>${isPay ? 'Who' : 'What'}</th>${isPay ? '' : '<th class="hide-sm">Category</th>'}<th>Applied to</th><th class="num">Amount</th></tr></thead><tbody>
    ${rows.map(({ c, r }) => `<tr class="click" data-act="edit-cost" data-id="${esc(c.id)}"><td>${niceDate(c.date)}</td><td>${esc(isPay ? c.who : c.desc)}${clip(c)}${bankMark(c)}</td>${isPay ? '' : `<td class="hide-sm">${esc(c.category)}</td>`}
      <td>${appliedTo(r)}</td><td class="num">${money(c.amount)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="${isPay ? 3 : 4}">Total (${rows.length})</td><td class="num">${money(total)}</td></tr></tfoot></table>`
    : `<div class="empty"><strong>Nothing here yet</strong>${isPay ? 'Add a payroll, or import a spreadsheet.' : 'Add a receipt, or import a spreadsheet.'}</div>`}</div>`;
}
function appliedTo(r) {
  if (r.how === 'general') return '<span class="muted">General expense</span>';
  if (r.how === 'nomatch') return '<span class="muted">General (no job that day)</span>';
  const names = r.parts.map((p) => esc(jobName(p.jobId))).concat(r.how === 'splitpick' && r.general !== 0 ? ['General'] : []).join(', ');
  if (r.how === 'splitpick') return `${names} <span class="small muted">· split by you</span>`;
  return r.how === 'date' ? `${names} <span class="small muted">· by date</span>` : r.how === 'split' ? `${names} <span class="small muted">· split</span>` : names;
}

// ----- profit & loss -----
function plPeriod() {
  return ui.plYear === 'all' ? { from: '', to: '' } : { from: `${ui.plYear}-01-01`, to: `${ui.plYear}-12-31` };
}
function plView() {
  const { from, to } = plPeriod();
  const cash = ui.plBasis === 'cash';
  const pl = JB.profitAndLoss(state, { from, to, includeOpen: ui.plOpen, basis: ui.plBasis });
  const period = ui.plYear === 'all' ? 'All time' : `${niceDate(from)} – ${niceDate(to)}`;
  const line = (label, cents, cls) => `<tr class="${cls || ''}"><td>${esc(label)}</td><td class="num">${money(cents)}</td></tr>`;
  const none = '<tr class="indent"><td class="muted">None</td><td></td></tr>';
  const empty = !pl.revenue.length && !pl.jobCosts.length && !pl.overhead.length;
  return `
  <div class="row between noprint"><div><h1>Profit &amp; Loss</h1><p class="sub">Your income, costs and what was left over.</p></div>
    <div class="row"><button class="btn" data-act="pl-print">Print / Save as PDF</button><button class="btn primary" data-act="pl-excel">Download Excel</button></div></div>
  <div class="row noprint" style="margin-bottom:10px"><select data-change="pl-year" style="width:auto" aria-label="Period">${yearOptions(ui.plYear, true)}</select>
    <select data-change="pl-basis" style="width:auto" aria-label="Basis">
      <option value="cash" ${cash ? 'selected' : ''}>Cash basis — money received</option>
      <option value="job" ${cash ? '' : 'selected'}>By job — price when finished</option></select>
    ${cash ? '' : `<label style="margin:0;font-weight:500"><input type="checkbox" data-change="pl-open" ${ui.plOpen ? 'checked' : ''}> Include jobs not finished yet</label>`}</div>
  <div class="card"><div class="statement">
    <h2 class="title">${esc(state.settings.businessName || 'Profit & Loss')}</h2>
    <div class="period"><strong>Profit &amp; Loss Statement</strong> (${cash ? 'cash basis' : 'by job'})<br>${period}</div>
    ${cash && !state.payments.length ? '<div class="note">No payments recorded yet. Add them on the “Money received” tab so income shows here.</div>' : ''}
    ${empty ? '<div class="empty">Nothing to show for this period yet.</div>' : `<table>
      <tr class="head"><td colspan="2">${cash ? 'Revenue (money received)' : 'Revenue (jobs)'}</td></tr>
      ${pl.revenue.map((r) => line(r.job.name, r.cents, 'indent')).join('')}
      ${line('Total revenue', pl.totalRevenue, 'total')}
      <tr class="head"><td colspan="2">Cost of jobs</td></tr>
      ${pl.jobCosts.map((r) => line(r.category, r.cents, 'indent')).join('') || none}
      ${line('Total cost of jobs', pl.totalJobCosts, 'total')}
      ${line('Gross profit', pl.grossProfit, 'total')}
      <tr class="head"><td colspan="2">General expenses</td></tr>
      ${pl.overhead.map((r) => line(r.category, r.cents, 'indent')).join('') || none}
      ${line('Total general expenses', pl.totalOverhead, 'total')}
      ${line('NET PROFIT', pl.netProfit, 'net')}</table>
    <p class="small muted" style="margin-top:16px">${cash ? 'Income is counted on the date each payment was received.' : 'Each job’s price is counted in the period it finished (or started, if still going).'} Costs are counted on the date you paid them.</p>`}
  </div></div>`;
}
function exportPL(asExcel) {
  const { from, to } = plPeriod();
  const pl = JB.profitAndLoss(state, { from, to, includeOpen: ui.plOpen, basis: ui.plBasis });
  const label = ui.plYear === 'all' ? 'All time' : ui.plYear;
  const head = [[state.settings.businessName || 'Business'], [`Profit & Loss Statement (${ui.plBasis === 'cash' ? 'cash basis' : 'by job'})`], [label], []];
  const body = JB.plToRows(pl);
  const name = `profit-and-loss-${ui.plYear}-${ui.plBasis}`;
  if (asExcel && window.XLSX) {
    const sheet = XLSX.utils.aoa_to_sheet([...head, ...body.map(([l, c]) => [l, c == null ? '' : c / 100])]);
    sheet['!cols'] = [{ wch: 38 }, { wch: 16 }];
    Object.keys(sheet).filter((k) => k[0] === 'B' && typeof sheet[k].v === 'number').forEach((k) => { sheet[k].z = '$#,##0.00;[Red]-$#,##0.00'; });
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Profit & Loss');
    XLSX.writeFile(book, `${name}.xlsx`);
    return;
  }
  download(`${name}.csv`, JB.toCSV([...head, ...body.map(([l, c]) => [l, c == null ? '' : (c / 100).toFixed(2)])]), 'text/csv');
  if (asExcel) toast('Excel tool not loaded — saved as a CSV file instead.');
}

// ---------- dialogs ----------
const dlg = $('#dlg');
function openDialog(html, wide) { dlg.classList.toggle('wide', Boolean(wide)); dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); }
function closeDialog() { if (dlg.open) dlg.close(); dlg.innerHTML = ''; dlg.classList.remove('wide'); }

function jobForm(job) {
  const j = job || { name: '', client: '', price: 0, start: JB.todayISO(), end: '', done: false, notes: '' };
  openDialog(`<form data-form="job" data-id="${esc(job ? job.id : '')}"><h2>${job ? 'Edit job' : 'New job'}</h2>
    <label>Job name</label><input type="text" name="name" value="${esc(j.name)}" required autofocus placeholder="e.g. Smith kitchen remodel">
    <label>Client <span class="opt">(optional)</span></label><input type="text" name="client" value="${esc(j.client)}">
    <label>What you charge the client</label><input type="text" name="price" inputmode="decimal" value="${dollarsInput(j.price)}" required placeholder="$0.00">
    <div class="grid2"><div><label>Start date</label><input type="date" name="start" value="${esc(j.start)}" required></div>
      <div><label>End date <span class="opt">(blank if still going)</span></label><input type="date" name="end" value="${esc(j.end)}"></div></div>
    <p class="hint">Receipts set to “match by date” are attached to the job that was running on that date.</p>
    <label><input type="checkbox" name="done" ${j.done ? 'checked' : ''}> This job is finished</label>
    <label>Notes <span class="opt">(optional)</span></label><textarea name="notes" rows="2">${esc(j.notes)}</textarea>
    <div class="err" data-err></div>
    <div class="actions">${job ? `<button type="button" class="btn danger left" data-act="delete-job" data-id="${esc(job.id)}">Delete</button>` : ''}
      <button type="button" class="btn" data-act="close-dlg">Cancel</button><button class="btn primary">Save job</button></div></form>`);
}

function assignOptions(selected, withSplit) {
  return `<option value="auto" ${selected === 'auto' ? 'selected' : ''}>Not sure — match by date</option>
    ${withSplit ? `<option value="split" ${selected === 'split' ? 'selected' : ''}>Split between jobs…</option>` : ''}
    <option value="general" ${selected === 'general' ? 'selected' : ''}>General expense — spread across all jobs</option>
    ${sortedJobs().map((j) => `<option value="${esc(j.id)}" ${selected === j.id ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}`;
}

function costForm(kind, cost, presetJob) {
  const isPay = kind === 'payroll';
  const c = cost || { date: JB.todayISO(), desc: '', who: '', amount: 0, category: isPay ? 'Payroll' : 'Materials', assign: presetJob || (isPay ? 'auto' : JB.defaultAssign('Materials')) };
  const cats = JB.CATEGORIES.filter((x) => x !== 'Payroll').map((x) => `<option ${x === c.category ? 'selected' : ''}>${esc(x)}</option>`).join('');
  openDialog(`<form data-form="cost" data-kind="${kind}" data-id="${esc(cost ? cost.id : '')}" data-touched="${cost || presetJob ? '1' : ''}">
    <h2>${cost ? 'Edit' : 'Add'} ${isPay ? 'payroll' : 'receipt / expense'}</h2>
    <div class="grid2"><div><label>Date</label><input type="date" name="date" value="${esc(c.date)}" required></div>
      <div><label>${isPay ? 'Total cost to you' : 'Amount'}</label><input type="text" name="amount" inputmode="decimal" value="${dollarsInput(c.amount)}" required placeholder="$0.00"></div></div>
    ${isPay ? `<label>Employee</label><input type="text" name="who" value="${esc(c.who)}" list="pastPeople" required placeholder="Who was paid?">
      <p class="hint">Include wages plus any payroll taxes you pay, so the job shows its full cost.</p>`
      : `<label>What was it?</label><input type="text" name="desc" value="${esc(c.desc)}" list="pastDescs" required placeholder="e.g. Home Depot — lumber" autofocus>
      <div class="hint" data-fill-hint></div>
      <label>Category</label><select name="category">${cats}</select>`}
    <label>Which job is it for?</label><select name="assign">${assignOptions(c.assign, true)}</select>
    <div data-splits ${c.assign === 'split' ? '' : 'hidden'}>
      <div data-split-rows>${(c.splits && c.splits.length ? c.splits : defaultSplitRows()).map((sp) => splitRowHtml(sp.target, sp.cents)).join('')}</div>
      <div class="row"><button type="button" class="btn small" data-act="split-add">+ Add another</button><button type="button" class="btn small" data-act="split-even">Split evenly</button><span class="small muted" data-split-left></span></div>
    </div>
    <div class="hint" data-hint></div>
    <label>${isPay ? 'Pay stub / paperwork photos' : 'Receipt photos'} <span class="opt">(optional)</span></label>
    <div class="thumbs" data-thumbs></div>
    <label class="btn small" style="display:inline-block;cursor:pointer;margin:8px 0 0">+ Add photo<input type="file" accept="image/*" multiple hidden data-change="photo-add"></label>
    <div class="hint">Photos are shrunk and kept on this computer. They are included when you download a backup.</div>
    <div class="err" data-err></div>
    <div class="actions">${cost ? `<button type="button" class="btn danger left" data-act="delete-cost" data-id="${esc(cost.id)}">Delete</button>` : ''}
      <button type="button" class="btn" data-act="close-dlg">Cancel</button><button class="btn primary">Save</button></div></form>`);
  updateCostHint();
  draft = { photos: [], removed: [] };
  const existing = cost && cost.photos ? cost.photos : [];
  Promise.all(existing.map(getPhoto)).then((urls) => {
    urls.forEach((url, i) => { if (url) draft.photos.push({ id: existing[i], url, isNew: false }); });
    renderThumbs();
  });
}

function updateCostHint() {
  const f = $('form[data-form="cost"]');
  if (!f) return;
  const date = f.elements.date.value;
  const assign = f.elements.assign.value;
  const hint = $('[data-hint]', f);
  const splits = $('[data-splits]', f);
  if (splits) splits.hidden = assign !== 'split';
  if (assign === 'split') { hint.textContent = ''; updateSplitLeft(f); return; }
  if (assign === 'general') {
    hint.textContent = state.settings.allocate === 'even' ? 'Shared equally between all jobs finished that year.' : 'Shared across all jobs finished that year, based on what you charged for each.';
  } else if (assign !== 'auto') hint.textContent = '';
  else if (!date) hint.textContent = 'Pick a date to see which job it matches.';
  else {
    const ids = JB.matchJobs(state.jobs, date);
    hint.textContent = !ids.length ? 'No job was running on that date, so it will count as a general expense.'
      : ids.length === 1 ? `Will be attached to: ${jobName(ids[0])}`
        : `${ids.length} jobs were running (${ids.map(jobName).join(', ')}). The cost will be split evenly.`;
  }
}

function settingsDialog() {
  const last = state.settings.lastBackup ? niceDate(state.settings.lastBackup) : 'never';
  openDialog(`<form data-form="settings"><h2>Settings &amp; backup</h2>
    <label>Business name <span class="opt">(shown on your Profit &amp; Loss)</span></label><input type="text" name="businessName" value="${esc(state.settings.businessName)}">
    <label>Address, phone, email <span class="opt">(shown on estimates and invoices)</span></label><textarea name="businessContact" rows="3">${esc(state.settings.businessContact)}</textarea>
    <label>Spread general expenses (gas, insurance…) across jobs</label>
    <select name="allocate"><option value="price" ${state.settings.allocate === 'price' ? 'selected' : ''}>By what you charged — bigger jobs carry more</option>
      <option value="even" ${state.settings.allocate === 'even' ? 'selected' : ''}>Evenly — every job carries the same</option></select>
    <hr style="border:0;border-top:1px solid var(--line);margin:18px 0 6px">
    <h2 style="font-size:15px;margin-top:12px">Backup</h2>
    <p class="small muted">Your books live in this browser on this computer. Download a backup now and then. Last backup: <strong>${last}</strong></p>
    <div class="row"><button type="button" class="btn" data-act="backup">Download backup</button>
      <label class="btn" style="margin:0;cursor:pointer">Restore from backup<input type="file" accept=".json" hidden data-change="restore"></label></div>
    <div class="err" data-err></div>
    <div class="actions"><button type="button" class="btn danger left" data-act="erase">Erase everything</button>
      <button type="button" class="btn" data-act="close-dlg">Close</button><button class="btn primary">Save</button></div></form>`);
}

// ---------- actions ----------
function formError(form, msg) { $('[data-err]', form).textContent = msg; }

function parseJobFields(f, id) {
  const price = JB.parseMoney(f.price.value);
  const start = JB.parseDate(f.start.value);
  const end = f.end.value ? JB.parseDate(f.end.value) : '';
  if (price == null || price < 0) return { error: 'Enter the price you charge the client.' };
  if (!start) return { error: 'Pick a start date.' };
  if (end && end < start) return { error: 'The end date is before the start date.' };
  return {
    value: {
      id: id || JB.makeId(), name: f.name.value.trim(), client: f.client ? f.client.value.trim() : '', price, start, end,
      done: f.done ? f.done.checked : false, notes: f.notes ? f.notes.value : '',
    },
  };
}

// Adds or replaces one job, cost or payment and records it in the change log.
function saveRecord(key, kind, record) {
  const prev = state[key].find((r) => r.id === record.id) || null;
  const list = prev ? state[key].map((r) => (r.id === record.id ? record : r)) : [...state[key], record];
  commit({ ...state, [key]: list }, changeEntries(kind, prev, record));
}

function saveJob(form) {
  const parsed = parseJobFields(form.elements, form.dataset.id);
  if (parsed.error) return formError(form, parsed.error);
  saveRecord('jobs', 'job', parsed.value);
  closeDialog();
  toast('Job saved.');
}

function paymentForm(payment, presetJob) {
  const p = payment || { date: JB.todayISO(), amount: 0, jobId: presetJob || '', note: '' };
  const known = state.jobs.some((j) => j.id === p.jobId);
  const options = sortedJobs().map((j) => `<option value="${esc(j.id)}" ${p.jobId === j.id ? 'selected' : ''}>${esc(j.name)}</option>`).join('');
  openDialog(`<form data-form="payment" data-id="${esc(payment ? payment.id : '')}"><h2>${payment ? 'Edit' : 'Add'} payment received</h2>
    <div class="grid2"><div><label>Date received</label><input type="date" name="date" value="${esc(p.date)}" required></div>
      <div><label>Amount</label><input type="text" name="amount" inputmode="decimal" value="${dollarsInput(p.amount)}" required placeholder="$0.00"></div></div>
    <label>Which job is it for?</label><select name="jobId" required><option value="">Choose a job…</option>
      ${payment && !known ? `<option value="${esc(p.jobId)}" selected>(deleted job)</option>` : ''}${options}</select>
    <label>Note <span class="opt">(optional)</span></label><input type="text" name="note" value="${esc(p.note)}" placeholder="e.g. deposit, check #114, final payment">
    ${state.jobs.length ? '' : '<p class="hint">Add a job first, then record what the client paid.</p>'}
    <div class="err" data-err></div>
    <div class="actions">${payment ? `<button type="button" class="btn danger left" data-act="delete-payment" data-id="${esc(payment.id)}">Delete</button>` : ''}
      <button type="button" class="btn" data-act="close-dlg">Cancel</button><button class="btn primary">Save</button></div></form>`);
}

function parsePaymentFields(f, id) {
  const amount = JB.parseMoney(f.amount.value);
  const date = JB.parseDate(f.date.value);
  if (!date) return { error: 'Pick the date you received it.' };
  if (amount == null || amount === 0) return { error: 'Enter an amount.' };
  if (!f.jobId.value) return { error: 'Choose which job it is for.' };
  return { value: { id: id || JB.makeId(), jobId: f.jobId.value, date, amount, note: f.note.value.trim() } };
}

function savePayment(form) {
  const parsed = parsePaymentFields(form.elements, form.dataset.id);
  if (parsed.error) return formError(form, parsed.error);
  saveRecord('payments', 'payment', parsed.value);
  closeDialog();
  toast('Payment saved.');
}

function parseCostFields(f, kind, id, photos, splits) {
  const amount = JB.parseMoney(f.amount.value);
  const date = JB.parseDate(f.date.value);
  if (!date) return { error: 'Pick a date.' };
  if (amount == null || amount === 0) return { error: 'Enter an amount.' };
  const base = { id: id || JB.makeId(), kind, date, amount, assign: f.assign.value, splits: splits || [], cleared: false, photos };
  return {
    value: kind === 'payroll'
      ? { ...base, desc: '', who: f.who.value.trim(), category: 'Payroll' }
      : { ...base, desc: f.desc.value.trim(), who: '', category: f.category.value },
  };
}

async function saveCost(form) {
  let splits = [];
  if (form.elements.assign.value === 'split') {
    const read = readSplits(form);
    if (read.error) return formError(form, read.error);
    splits = read.splits;
  }
  const parsed = parseCostFields(form.elements, form.dataset.kind, form.dataset.id, draft.photos.map((p) => p.id), splits);
  if (parsed.error) return formError(form, parsed.error);
  try {
    await Promise.all(draft.photos.filter((p) => p.isNew).map((p) => putPhoto(p.id, p.url)));
  } catch (e) {
    return formError(form, 'Your browser could not store the photos (it may be out of space). Remove a photo or free up space, then save again.');
  }
  deletePhotos(draft.removed);
  const prev = state.costs.find((c) => c.id === parsed.value.id);
  saveRecord('costs', 'cost', prev ? { ...parsed.value, cleared: prev.cleared } : parsed.value);
  closeDialog();
  toast('Saved.');
}

function saveSettings(form) {
  const settings = { ...state.settings, businessName: form.elements.businessName.value.trim(), businessContact: form.elements.businessContact.value, allocate: form.elements.allocate.value };
  const changes = [];
  if (settings.businessName !== state.settings.businessName) changes.push(`business name "${state.settings.businessName}" → "${settings.businessName}"`);
  if (settings.businessContact !== state.settings.businessContact) changes.push('business contact details');
  if (settings.allocate !== state.settings.allocate) changes.push(`general expenses spread ${state.settings.allocate} → ${settings.allocate}`);
  commit({ ...state, settings }, changes.length ? [logIt('changed', 'settings', changes.join('; '))] : []);
  closeDialog();
}

async function backup(options) {
  const stamped = { ...state, settings: { ...state.settings, lastBackup: JB.todayISO() } };
  const ids = state.costs.flatMap((c) => c.photos);
  const urls = await Promise.all(ids.map(getPhoto));
  const photoData = Object.fromEntries(ids.map((id, i) => [id, urls[i]]).filter(([, url]) => url));
  download(`job-books-backup-${JB.todayISO()}.json`, JSON.stringify({ ...stamped, photoData }), 'application/json');
  setState(stamped);
  if (!(options && options.quiet)) settingsDialog();
}

function restore(file) {
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const next = JB.fromJSON(reader.result);
      const photoData = JSON.parse(reader.result).photoData || {};
      const count = Object.keys(photoData).length;
      if (!confirm(`Replace everything with this backup (${next.jobs.length} jobs, ${next.costs.length} entries, ${count} photos)?`)) return;
      await clearPhotos();
      await Promise.all(Object.entries(photoData).map(([id, url]) => putPhoto(id, String(url))));
      commit(next, [logIt('restored', 'backup', `Restored a backup with ${next.jobs.length} jobs, ${next.costs.length} entries, ${next.payments.length} payments, ${count} photos`)]);
      closeDialog(); toast('Backup restored.');
    } catch (e) { formError($('form[data-form="settings"]'), e.message || 'Could not restore that backup.'); }
  };
  reader.readAsText(file);
}

function deleteJob(id) {
  const job = state.jobs.find((j) => j.id === id);
  if (!job) return;
  if (state.payments.some((p) => p.jobId === id)) {
    formError($('form[data-form="job"]'), 'This job has payments recorded. Delete or move those payments first so your income stays correct.');
    return;
  }
  if (!confirm('Delete this job? Its costs stay in your books and will be matched by date again.')) return;
  const moved = state.costs.filter((c) => c.assign === id).length;
  const note = moved ? ` (${moved} cost${moved === 1 ? '' : 's'} now match by date)` : '';
  commit({ ...state, jobs: state.jobs.filter((j) => j.id !== id), costs: state.costs.map((c) => (c.assign === id ? { ...c, assign: 'auto' } : c)) },
    [logIt('deleted', 'job', `${JB.describe('job', job)}, ${money(job.price)}${note}`)]);
  ui.jobId = null; closeDialog();
}
