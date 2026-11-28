'use strict';
// ---------- bank import: a bank file, checked line by line ----------
const BANK_LABELS = { date: 'Date', desc: 'Description', amount: 'Amount (one column)', debit: 'Money out (debit column)', credit: 'Money in (credit column)' };
const BANK_DESC_MAX = 80;
const BANK_FILE_TYPES = '.ofx,.qfx,.qbo,.csv,.xlsx,.xls,.txt';

function bankView() {
  const b = ui.bank;
  return `<div class="card"><div class="drop"><p style="margin:0 0 10px"><strong>${b ? esc(b.fileName) : 'Choose the file from your bank'}</strong><br>
    <span class="small muted">Bank (.qfx, .ofx, .qbo) or spreadsheet (.csv, .xlsx)</span></p>
    <label class="btn primary" style="display:inline-block;margin:0;cursor:pointer">${b ? 'Choose a different file' : 'Choose file'}<input type="file" accept="${BANK_FILE_TYPES}" hidden data-change="bank-file"></label></div>
    <div class="err">${b && b.error ? esc(b.error) : ''}</div></div>
    ${b && !b.error ? bankSteps(b) : bankIntro()}`;
}

function bankIntro() {
  return `<div class="card"><h2>How this works</h2>
    <ol class="small"><li>Log in to your bank (or card) website and find <strong>Download</strong> or <strong>Export transactions</strong>. Pick a Quicken / QFX / OFX file if offered, otherwise CSV or Excel.</li>
      <li>Choose that file here. Job Books lines each transaction up against what you already entered.</li>
      <li>Anything already in your books is marked <strong>✓ matched</strong>. New lines are filled in from your past entries — change any you like, untick any that are not business, then add them.</li></ol>
    <p class="small muted">Your bank file stays on this computer. Nothing is uploaded.</p></div>`;
}

// Matches every line against existing entries and suggests a category and job for the new ones.
function buildBankRows(txns) {
  const matches = JB.matchBank(state, txns);
  return txns.map((t, i) => {
    const kind = t.cents < 0 ? 'expense' : 'payment';
    if (matches[i]) return { t, kind, match: matches[i], include: false };
    const sug = kind === 'expense' ? JB.suggestFor(state, t.desc) : null;
    return { t, kind, match: null, include: kind === 'expense', category: sug ? sug.category : 'Other', assign: sug ? sug.assign : 'auto', jobId: '' };
  });
}

function refreshBank(b) {
  let next = b;
  if (b.sheets) {
    const rows = b.sheets[b.sheet] || [];
    next = { ...b, ...JB.rowsToBankTxns(rows.slice(b.headerRow + 1), b.map, { flip: b.flip }) };
  }
  ui.bank = { ...next, rows: buildBankRows(next.txns) };
}

function startBankSheet(b) {
  const rows = b.sheets[b.sheet] || [];
  const headerRow = JB.findHeaderRow(rows);
  refreshBank({ ...b, headerRow, map: JB.guessBankMapping(rows[headerRow] || []) });
}

async function readBankFile(file) {
  const base = { fileName: file.name, error: '', flip: false, txns: [], rows: [], skipped: [], sheets: null };
  try {
    if (/\.(ofx|qfx|qbo)$/i.test(file.name)) {
      const txns = JB.parseOFX(await file.text());
      if (!txns.length) throw new Error('No transactions were found in that file.');
      refreshBank({ ...base, txns });
    } else {
      const sheets = await readSheets(file);
      const sheet = Object.keys(sheets).find((n) => sheets[n].length);
      if (!sheet) throw new Error('That file has no data in it.');
      startBankSheet({ ...base, sheets, sheet });
    }
  } catch (e) {
    ui.bank = { ...base, error: e.message || 'Could not read that file.' };
  }
  render();
}

function bankMapping(b) {
  const headers = (b.sheets[b.sheet] || [])[b.headerRow] || [];
  const options = (sel) => `<option value="-1">— not in my file —</option>${headers.map((h, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(String(h || `Column ${i + 1}`))}</option>`).join('')}`;
  const sheetNames = Object.keys(b.sheets);
  return `<div class="card"><h2>Which column is which?</h2>
    <div class="grid2">${['date', 'desc', 'amount', 'debit', 'credit'].map((f) => `<div><label>${BANK_LABELS[f]}</label><select data-change="bank-map" data-field="${f}">${options(b.map[f])}</select></div>`).join('')}
      <div><label>Column names are on row</label><input type="number" min="1" max="50" value="${b.headerRow + 1}" data-change="bank-header"></div>
      ${sheetNames.length > 1 ? `<div><label>Sheet</label><select data-change="bank-sheet">${sheetNames.map((n) => `<option ${n === b.sheet ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>` : ''}</div>
    <label style="font-weight:500"><input type="checkbox" data-change="bank-flip" ${b.flip ? 'checked' : ''}> This file shows money spent as positive numbers (common for credit cards)</label></div>`;
}

function bankRowHtml(r, i) {
  const amount = `<span class="${r.t.cents < 0 ? '' : 'good'}">${money(r.t.cents)}</span>`;
  let action;
  if (r.match) action = `<span class="small good">✓ matched to your entry</span>`;
  else if (r.kind === 'expense') {
    action = `<div class="row"><select data-change="bank-cat" data-i="${i}" aria-label="Category">${categoryOptions(r.category)}</select>
      <select data-change="bank-assign" data-i="${i}" aria-label="Which job">${assignOptions(r.assign, false)}</select></div>`;
  } else {
    action = `<select data-change="bank-job" data-i="${i}" aria-label="Which job paid you"><option value="">Which job paid you?</option>
      ${sortedJobs().map((j) => `<option value="${esc(j.id)}" ${r.jobId === j.id ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}</select>`;
  }
  return `<tr><td><input type="checkbox" data-change="bank-include" data-i="${i}" aria-label="Include" ${r.include ? 'checked' : ''} ${r.match ? 'disabled' : ''}></td>
    <td class="small" style="white-space:nowrap">${esc(niceDate(r.t.date))}</td><td>${esc(r.t.desc)}</td><td class="num">${amount}</td><td>${action}</td></tr>`;
}

function bankSteps(b) {
  const picked = b.rows.filter((r) => r.include && !r.match);
  const matched = b.rows.filter((r) => r.match);
  const missingJob = picked.filter((r) => r.kind === 'payment' && !r.jobId).length;
  const unmatched = JB.unmatchedEntries(state, b.txns, b.rows.map((r) => r.match));
  const newMatches = matched.filter((r) => !r.match.cleared).length;
  const label = picked.length ? `Add ${picked.length} to my books${newMatches ? ` and mark ${newMatches} as matched` : ''}` : `Mark ${newMatches} as matched`;
  return `${b.sheets ? bankMapping(b) : ''}
  <div class="card"><h2>Check each line</h2>
    <p><strong>${b.txns.length}</strong> lines in the file · <strong class="good">${matched.length}</strong> already in your books${b.skipped.length ? ` · <strong class="bad">${b.skipped.length}</strong> could not be read` : ''}</p>
    <p class="small muted">Money <strong>out</strong> becomes an expense. Money <strong>in</strong> is left unticked until you say which job it paid for. Untick anything that is not business — like a transfer or a personal purchase.</p>
    ${b.txns.length ? `<div class="tablewrap"><table><thead><tr><th></th><th>Date</th><th>Bank description</th><th class="num">Amount</th><th>What to do</th></tr></thead><tbody>${b.rows.map(bankRowHtml).join('')}</tbody></table></div>` : '<div class="empty">No lines yet — match the columns above.</div>'}
    ${missingJob ? `<div class="note" style="margin-top:10px">Choose a job for the ${missingJob} payment${missingJob === 1 ? '' : 's'} you ticked.</div>` : ''}
    <div class="actions"><button class="btn primary" data-act="bank-add" ${(!picked.length && !newMatches) || missingJob ? 'disabled' : ''}>${label}</button></div></div>
  ${unmatched.length ? `<div class="card"><h2>In your books, but not in this bank file</h2>
    <p class="small muted">These fall inside the file's dates but nothing at the bank matches them. Could be a typo in the amount or date, a cash payment, or something not yet cleared.</p>
    <div class="tablewrap"><table><tbody>${unmatched.map((u) => `<tr><td class="small">${esc(niceDate(u.entry.date))}</td><td>${esc(u.kind === 'cost' ? costLabel(u.entry) : `Payment from ${jobName(u.entry.jobId)}`)}</td><td class="num">${money(u.entry.amount)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
}

function addBankRows() {
  const b = ui.bank;
  const chosen = b.rows.filter((r) => r.include && !r.match);
  if (chosen.some((r) => r.kind === 'payment' && !r.jobId)) { toast('Choose a job for each payment you ticked.'); return; }
  const costs = chosen.filter((r) => r.kind === 'expense').map((r) => ({
    id: JB.makeId(), kind: 'expense', date: r.t.date, desc: r.t.desc.slice(0, BANK_DESC_MAX), who: '', amount: -r.t.cents,
    category: r.category, assign: r.assign, splits: [], cleared: true, photos: [],
  }));
  const payments = chosen.filter((r) => r.kind === 'payment').map((r) => ({
    id: JB.makeId(), jobId: r.jobId, date: r.t.date, amount: r.t.cents, note: r.t.desc.slice(0, BANK_DESC_MAX), cleared: true,
  }));
  const matchedIds = new Set(b.rows.filter((r) => r.match && !r.match.cleared).map((r) => r.match.id));
  const mark = (e) => (matchedIds.has(e.id) ? { ...e, cleared: true } : e);
  const summary = `From ${b.fileName}: ${costs.length} expenses and ${payments.length} payments added, ${matchedIds.size} existing entries matched to the bank`;
  ui.bank = null;
  commit({
    ...state,
    costs: [...state.costs.map(mark), ...costs],
    payments: [...state.payments.map(mark), ...payments],
    lastImport: { kind: 'bank', ids: [...costs, ...payments].map((x) => x.id), cleared: [...matchedIds] },
  }, [logIt('imported', 'bank', summary)]);
  toast(`Added ${costs.length + payments.length}, matched ${matchedIds.size}.`);
}

function setBankRow(i, patch) {
  const rows = ui.bank.rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r));
  ui.bank = { ...ui.bank, rows };
  render();
}
