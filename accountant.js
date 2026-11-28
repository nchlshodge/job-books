'use strict';
// ---------- "For my accountant": tax worksheet, accountant package, change history ----------
const LOG_PREVIEW_ROWS = 100;
const COLUMN_WIDTH_MAX = 60;
const MONEY_FORMAT = '$#,##0.00;[Red]-$#,##0.00';

function acctPeriod() {
  return ui.acctYear === 'all' ? { from: '', to: '' } : { from: `${ui.acctYear}-01-01`, to: `${ui.acctYear}-12-31` };
}

function whenText(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function accountantView() {
  const { from, to } = acctPeriod();
  const tax = JB.taxSummary(state, { from, to });
  const period = ui.acctYear === 'all' ? 'All years' : ui.acctYear;
  const row = (label, cents, cls, note) => `<tr class="${cls || ''}"><td>${esc(label)}${note ? `<div class="small muted">${esc(note)}</div>` : ''}</td><td class="num">${money(cents)}</td></tr>`;
  return `
  <h1>For my accountant</h1>
  <p class="sub">Everything your accountant needs to prepare taxes, in one place.</p>
  <div class="row" style="margin-bottom:10px"><select data-change="acct-year" style="width:auto" aria-label="Period">${yearOptions(ui.acctYear, true)}</select></div>

  <div class="card"><h2>Check before you send</h2>
    <ul class="checklist">${preflightChecks(from, to).map((c) => `<li>${c.ok ? '<span class="good">✓</span>' : '<span class="bad">!</span>'}
      <span>${esc(c.text)}${c.ok ? '' : ` <button class="link" data-act="${c.act}" ${c.kind ? `data-kind="${c.kind}"` : ''}>${esc(c.fix)}</button>`}</span></li>`).join('')}</ul></div>

  <div class="card"><h2>Send it to them</h2>
    <p class="small muted" style="margin-top:0">One zip file with an Excel workbook (tax summary, profit &amp; loss, money received, expenses, payroll, jobs and the change log) and a <strong>receipts</strong> folder of photos named to match each row. Period: <strong>${esc(period)}</strong>.</p>
    <button class="btn primary" data-act="acct-package">Download accountant package (.zip)</button></div>

  <div class="card"><h2>Tax worksheet — Schedule C</h2>
    <div class="tablewrap statement" style="max-width:none"><table>
      ${row('Gross receipts (money received)', tax.grossReceipts, 'head', 'Line 1 — from Money received, by date received')}
      ${tax.lines.map((l) => row(l.label, l.cents, 'indent', l.categories.join(', '))).join('') || '<tr class="indent"><td class="muted">No expenses in this period.</td><td></td></tr>'}
      ${row('Total expenses', tax.totalExpenses, 'total')}
      ${row('Net profit', tax.netProfit, 'net')}</table></div>
    <p class="small muted">A worksheet for your accountant to review — not a tax return and not tax advice. It follows Schedule C, which is used by sole proprietors and single-member LLCs; for other business types your accountant will map these categories themselves. Meals are generally only 50% deductible, and large equipment or tool purchases may be depreciated; your accountant decides.</p>
    <details><summary class="small"><strong>Change which tax line each category goes to</strong></summary>
      <div class="tablewrap"><table><thead><tr><th>Category</th><th>Tax line</th></tr></thead><tbody>
        ${JB.CATEGORIES.map((cat) => `<tr><td>${esc(cat)}</td><td><select data-change="taxline" data-cat="${esc(cat)}" aria-label="Tax line for ${esc(cat)}">
          ${JB.TAX_LINES.map((l) => `<option value="${esc(l.id)}" ${JB.taxLineFor(state.settings, cat) === l.id ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}</select></td></tr>`).join('')}
      </tbody></table></div></details></div>

  <div class="card"><h2>Change history</h2>
    <p class="small muted" style="margin-top:0">Every addition, edit, deletion and import is recorded here and included in the package. It is a visible record, not a tamper-proof one.</p>
    ${changeLogTable()}</div>`;
}

// Plain-language checks shown above the download button.
function preflightChecks(from, to) {
  const inRange = (d) => (!from || d >= from) && (!to || d <= to);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const payments = state.payments.filter((p) => inRange(p.date)).length;
  const noPhoto = state.costs.filter((c) => inRange(c.date) && !c.photos.length).length;
  const last = state.settings.lastBackup;
  const backupAgeDays = last ? (Date.now() - new Date(`${last}T12:00:00`).getTime()) / 86400000 : Infinity;
  return [
    payments
      ? { ok: true, text: `${plural(payments, 'payment', 'payments')} recorded for this period.` }
      : { ok: false, text: 'No money received is recorded for this period, so income will show as $0.', fix: 'Add a payment', act: 'new-payment' },
    noPhoto
      ? { ok: false, text: `${plural(noPhoto, 'expense has', 'expenses have')} no receipt photo. Your accountant can still use them, but photos are the best proof.`, fix: 'Find them', act: 'show-no-photo' }
      : { ok: true, text: 'Every expense has a receipt photo.' },
    backupAgeDays <= BACKUP_REMINDER_DAYS
      ? { ok: true, text: 'You have a recent backup.' }
      : { ok: false, text: 'You have not downloaded a backup lately.', fix: 'Back up now', act: 'backup' },
  ];
}

function changeLogTable() {
  if (!state.log.length) return '<div class="empty">No changes recorded yet.</div>';
  const newest = [...state.log].reverse();
  const shown = ui.showAllLog ? newest : newest.slice(0, LOG_PREVIEW_ROWS);
  return `<div class="tablewrap"><table><thead><tr><th>When</th><th>What happened</th></tr></thead><tbody>
    ${shown.map((e) => `<tr><td class="small muted" style="white-space:nowrap">${esc(whenText(e.t))}</td><td><strong>${esc(e.action)}</strong> ${esc(e.summary)}</td></tr>`).join('')}</tbody></table></div>
    ${newest.length > LOG_PREVIEW_ROWS ? `<p><button class="link" data-act="toggle-log">${ui.showAllLog ? 'Show fewer' : `Show all ${newest.length}`}</button></p>` : ''}`;
}

function setTaxLine(category, lineId) {
  const before = JB.taxLineFor(state.settings, category);
  const taxLines = { ...state.settings.taxLines };
  if (lineId === JB.taxLineFor({ taxLines: {} }, category)) delete taxLines[category]; else taxLines[category] = lineId;
  const entries = before === lineId ? [] : [logIt('changed', 'settings', `Tax line for ${category}: Line ${before} → Line ${lineId}`)];
  commit({ ...state, settings: { ...state.settings, taxLines } }, entries);
}

// ---------- accountant package ----------
function sheetFrom(rows) {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const widths = rows.reduce((w, r) => r.map((c, i) => Math.max(w[i] || 8, Math.min(String(c == null ? '' : c).length + 2, COLUMN_WIDTH_MAX))), []);
  sheet['!cols'] = widths.map((wch) => ({ wch }));
  Object.keys(sheet).filter((k) => k[0] !== '!' && typeof sheet[k].v === 'number').forEach((k) => { sheet[k].z = MONEY_FORMAT; });
  return sheet;
}

function workbookBytes(sheets) {
  const book = XLSX.utils.book_new();
  Object.entries(sheets).forEach(([name, rows]) => XLSX.utils.book_append_sheet(book, sheetFrom(rows), name));
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' });
}

function packageReadme(label, photoCount, missing) {
  return [
    `Job Books — accountant package (${label})`,
    `Prepared ${new Date().toLocaleDateString()}${state.settings.businessName ? ` for ${state.settings.businessName}` : ''}.`, '',
    'job-books.xlsx   Workbook with these sheets: Tax summary, Profit & Loss (cash basis), Money received,',
    '                 Expenses, Payroll, Jobs, Change log.',
    `receipts/        ${photoCount} receipt photo${photoCount === 1 ? '' : 's'}. File names start with the date and amount; the`,
    '                 Expenses and Payroll sheets list each file next to its row.',
    missing ? `\n${missing} receipt photo${missing === 1 ? ' was' : 's were'} listed but could not be read from storage.` : '', '',
    'The tax summary is a worksheet that follows Schedule C. It is not a tax return or tax advice.', '',
  ].join('\n');
}

async function downloadPackage() {
  if (!window.XLSX) { toast('The Excel tool could not load (it needs internet). Try again when you are online.'); return; }
  const { from, to } = acctPeriod();
  const label = ui.acctYear === 'all' ? 'all-years' : ui.acctYear;
  const { sheets, photos } = JB.exportTables(state, { from, to });
  const workbook = workbookBytes(sheets);
  if (!window.JSZip) {
    download(`job-books-${label}.xlsx`, workbook, 'application/octet-stream');
    toast('The zip tool could not load, so you got the Excel workbook without photos.');
    return;
  }
  const zip = new JSZip();
  zip.file('job-books.xlsx', workbook);
  const urls = await Promise.all(photos.map((p) => getPhoto(p.id)));
  let missing = 0;
  photos.forEach((p, i) => {
    if (urls[i]) zip.file(p.path, urls[i].split(',')[1], { base64: true }); else missing += 1;
  });
  zip.file('README.txt', packageReadme(label, photos.length - missing, missing));
  const blob = await zip.generateAsync({ type: 'blob' });
  download(`job-books-accountant-${label}.zip`, blob, 'application/zip');
  commit(state, [logIt('exported', 'package', `Accountant package for ${label}: ${photos.length - missing} photos, ${sheets.Expenses.length - 1} expenses, ${sheets['Money received'].length - 1} payments`)]);
  toast(missing ? `Package downloaded. ${missing} photo(s) could not be read.` : 'Package downloaded.');
}
