'use strict';
// ---------- import ----------
const IMPORT_KINDS = [['costs', 'Receipts & expenses'], ['payroll', 'Payroll'], ['payments', 'Money received'], ['jobs', 'Jobs']];
const IMPORT_TARGET = { jobs: 'jobs', payments: 'payments', costs: 'costs', payroll: 'costs' };
const IMPORT_NOUN = { jobs: 'jobs', payments: 'payments', costs: 'expenses', payroll: 'payroll entries', bank: 'bank entries' };
function fieldLabel(kind, field) {
  if (kind === 'payments' && field === 'job') return 'Job name';
  if (kind === 'payments' && field === 'desc') return 'Note';
  return FIELD_LABELS[field];
}
const FIELD_LABELS = { date: 'Date', amount: 'Amount', desc: 'Description / vendor', category: 'Category', job: 'Job name (if listed)', who: 'Employee', name: 'Job name', client: 'Client', price: 'Price charged', start: 'Start date', end: 'End date' };

function importHeader() {
  const last = state.lastImport;
  const mode = ui.importMode === 'bank' ? 'bank' : 'sheet';
  const chips = [['bank', 'From my bank'], ['sheet', 'From a spreadsheet']].map(([id, label]) => `<button class="chip" data-act="import-mode" data-m="${id}" aria-pressed="${mode === id}">${label}</button>`).join('');
  return `<h1>Import</h1><p class="sub">Bring in what you already have instead of typing it.</p>
  <div class="chips" style="margin-bottom:12px">${chips}</div>
  ${last ? `<div class="note ok">Last import added ${last.ids.length} ${IMPORT_NOUN[last.kind] || 'entries'}. <button class="link" data-act="undo-import">Undo it</button></div>` : ''}`;
}

function importView() {
  if (ui.importMode === 'bank') return importHeader() + bankView();
  const imp = ui.imp;
  return `${importHeader()}
  <p class="sub">Any spreadsheet layout works — you just tell me which column is which.</p>
  <div class="card"><div class="drop"><p style="margin:0 0 10px"><strong>${imp ? esc(imp.fileName) : 'Choose your spreadsheet'}</strong><br><span class="small muted">Excel (.xlsx, .xls) or CSV</span></p>
    <label class="btn primary" style="display:inline-block;margin:0;cursor:pointer">${imp ? 'Choose a different file' : 'Choose file'}<input type="file" accept=".xlsx,.xls,.csv,.txt" hidden data-change="import-file"></label></div>
    <div class="err">${imp && imp.error ? esc(imp.error) : ''}</div></div>
  ${imp && !imp.error ? importSteps(imp) : ''}`;
}

function importContext(imp) {
  const rows = imp.sheets[imp.sheet] || [];
  const headers = rows[imp.headerRow] || [];
  const data = rows.slice(imp.headerRow + 1);
  const { items, skipped } = JB.rowsToItems(imp.kind, data, imp.map, state.jobs);
  const { fresh, dupes } = JB.dedupe(items, state);
  const missing = JB.requiredFields(imp.kind).filter((f) => imp.map[f] < 0);
  return { headers, fresh, dupes, skipped, missing };
}

function importSteps(imp) {
  const ctx = importContext(imp);
  const fields = JB.importFields(imp.kind);
  const required = JB.requiredFields(imp.kind);
  const colOptions = (sel) => `<option value="-1">— not in my sheet —</option>${ctx.headers.map((h, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(String(h || `Column ${i + 1}`))}</option>`).join('')}`;
  const sheetNames = Object.keys(imp.sheets);
  const skippedList = ctx.skipped.slice(0, 30).map((s) => `<li>Row ${s.row + imp.headerRow + 1}: ${esc(s.reason)}</li>`).join('');
  return `
  <div class="card"><h2>1. What is in this sheet?</h2>
    <div class="chips">${IMPORT_KINDS.map(([id, l]) => `<button class="chip" data-act="imp-kind" data-k="${id}" aria-pressed="${imp.kind === id}">${l}</button>`).join('')}</div>
    <div class="grid2" style="margin-top:6px">
      ${sheetNames.length > 1 ? `<div><label>Sheet</label><select data-change="imp-sheet">${sheetNames.map((n) => `<option ${n === imp.sheet ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>` : ''}
      <div><label>Column names are on row</label><input type="number" min="1" max="50" value="${imp.headerRow + 1}" data-change="imp-header"></div></div></div>
  <div class="card"><h2>2. Match your columns</h2>
    <div class="grid2">${fields.map((f) => `<div><label>${fieldLabel(imp.kind, f)}${required.includes(f) ? '' : ' <span class="opt">(optional)</span>'}</label>
      <select data-change="imp-map" data-field="${f}">${colOptions(imp.map[f])}</select></div>`).join('')}</div>
    ${imp.kind === 'costs' ? '<p class="hint">No category column? I guess one from the description (gas → Fuel, lumber → Materials). You can fix any afterwards.</p>' : ''}
    ${imp.kind === 'payments' ? '<p class="hint">Each payment needs the name of one of your jobs, spelled the same way. Import your jobs first if you have not yet.</p>'
    : imp.kind !== 'jobs' ? '<p class="hint">Rows naming one of your jobs go to that job. The rest follow your normal rules (match by date, or general).</p>' : ''}</div>
  <div class="card"><h2>3. Check and import</h2>
    ${ctx.missing.length ? `<div class="note">Still needed: ${ctx.missing.map((f) => fieldLabel(imp.kind, f)).join(', ')}.</div>` : `
    <p><strong class="good">${ctx.fresh.length}</strong> will be added${ctx.dupes.length ? ` · <strong>${ctx.dupes.length}</strong> already in your books (skipped)` : ''}${ctx.skipped.length ? ` · <strong class="bad">${ctx.skipped.length}</strong> can’t be read` : ''}</p>
    ${importPreview(imp.kind, ctx.fresh)}
    ${ctx.skipped.length ? `<details style="margin-top:10px"><summary class="small">Why were ${ctx.skipped.length} rows skipped?</summary><ul class="small muted">${skippedList}${ctx.skipped.length > 30 ? '<li>…and more</li>' : ''}</ul></details>` : ''}`}
    <div class="actions"><button class="btn primary" data-act="do-import" ${ctx.missing.length || !ctx.fresh.length ? 'disabled' : ''}>Add ${ctx.fresh.length} to my books</button></div></div>`;
}

function importPreview(kind, items) {
  if (!items.length) return '';
  const heads = { jobs: ['Job', 'Client', 'Price', 'Start', 'End'], payroll: ['Date', 'Employee', 'Amount'], payments: ['Date', 'Job', 'Note', 'Amount'], costs: ['Date', 'What', 'Category', 'Amount'] };
  const head = heads[kind];
  const cells = (it) => ({
    jobs: () => [it.name, it.client, money(it.price), niceDate(it.start), niceDate(it.end)],
    payroll: () => [niceDate(it.date), it.who, money(it.amount)],
    payments: () => [niceDate(it.date), jobName(it.jobId), it.note, money(it.amount)],
    costs: () => [niceDate(it.date), it.desc, it.category, money(it.amount)],
  }[kind]());
  return `<div class="tablewrap"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>
    ${items.slice(0, PREVIEW_ROWS).map((it) => `<tr>${cells(it).map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${items.length > PREVIEW_ROWS ? `<p class="small muted">…and ${items.length - PREVIEW_ROWS} more.</p>` : ''}`;
}

function startImport(imp) {
  const rows = imp.sheets[imp.sheet] || [];
  const headerRow = JB.findHeaderRow(rows);
  ui.imp = { ...imp, headerRow, map: JB.guessMapping(imp.kind, rows[headerRow] || []) };
}

// Reads an Excel or CSV file into { sheetName: rows }.
function readSheets(file) {
  return new Promise((resolve, reject) => {
    const isCSV = /\.(csv|txt)$/i.test(file.name);
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.onload = () => {
      try {
        if (isCSV) { resolve({ [file.name]: JB.parseCSV(reader.result) }); return; }
        if (!window.XLSX) throw new Error('The Excel reader could not load (it needs internet). In Excel choose Save As → CSV and import that file instead.');
        const book = XLSX.read(reader.result, { type: 'array' });
        resolve(Object.fromEntries(book.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: true, defval: '' })])));
      } catch (e) { reject(e); }
    };
    if (isCSV) reader.readAsText(file); else reader.readAsArrayBuffer(file);
  });
}

function readSpreadsheet(file) {
  const base = { fileName: file.name, kind: 'costs', error: '' };
  readSheets(file).then((sheets) => {
    const sheet = Object.keys(sheets).find((n) => sheets[n].length);
    if (!sheet) throw new Error('That file has no data in it.');
    startImport({ ...base, sheets, sheet });
  }).catch((e) => { ui.imp = { ...base, sheets: {}, sheet: '', error: e.message || 'Could not read that file.' }; }).finally(render);
}

function doImport() {
  const imp = ui.imp;
  const ctx = importContext(imp);
  if (ctx.missing.length || !ctx.fresh.length) return;
  const key = IMPORT_TARGET[imp.kind];
  const summary = `Imported ${ctx.fresh.length} ${IMPORT_NOUN[imp.kind]} from ${imp.fileName}`;
  ui.imp = null;
  commit({ ...state, [key]: [...state[key], ...ctx.fresh], lastImport: { kind: imp.kind, ids: ctx.fresh.map((i) => i.id) } }, [logIt('imported', imp.kind, summary)]);
  toast(`Added ${ctx.fresh.length} ${IMPORT_NOUN[imp.kind]}.`);
}

function undoImport() {
  const last = state.lastImport;
  if (!last) return;
  const ids = new Set(last.ids);
  const matched = new Set(last.cleared || []);
  commit({
    ...state,
    jobs: state.jobs.filter((j) => !ids.has(j.id)),
    costs: state.costs.filter((c) => !ids.has(c.id)).map((c) => (matched.has(c.id) ? { ...c, cleared: false } : c)),
    payments: state.payments.filter((p) => !ids.has(p.id)).map((p) => (matched.has(p.id) ? { ...p, cleared: false } : p)),
    lastImport: null,
  }, [logIt('undone', last.kind, `Undid the last import (${last.ids.length} ${IMPORT_NOUN[last.kind] || 'entries'})`)]);
  toast('Import undone.');
}
