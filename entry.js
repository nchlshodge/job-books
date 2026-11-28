'use strict';
// ---------- fast entry: quick rows, autofill and split receipts ----------

// Past descriptions and employee names, offered as you type (rendered once for every form to share).
function suggestionLists() {
  const descs = [...new Set(state.costs.filter((c) => c.kind === 'expense' && c.desc).sort((a, b) => b.date.localeCompare(a.date)).map((c) => c.desc))].slice(0, DESC_SUGGESTIONS_MAX);
  const people = [...new Set(state.costs.filter((c) => c.kind === 'payroll' && c.who).map((c) => c.who))];
  const options = (list) => list.map((v) => `<option value="${esc(v)}">`).join('');
  return `<datalist id="pastDescs">${options(descs)}</datalist><datalist id="pastPeople">${options(people)}</datalist>`;
}

// When you pick a description you have used before, fill in what you usually enter with it.
function autofillCost(form) {
  if (form.dataset.id) return;
  const f = form.elements;
  const text = (f.desc || f.who || {}).value;
  const s = f.desc ? JB.suggestFor(state, text) : null;
  if (!s) return;
  if (f.category && !form.dataset.catTouched) f.category.value = s.category;
  if (!form.dataset.touched) f.assign.value = s.assign;
  if (!f.amount.value && s.amount) f.amount.value = dollarsInput(s.amount);
  const hint = $('[data-fill-hint]', form);
  if (hint) hint.textContent = s.known ? `Filled in from your earlier “${s.desc}”. Change anything that is different.` : '';
  updateCostHint();
}

// ----- quick-add rows at the top of the lists -----
function categoryOptions(selected) {
  return JB.CATEGORIES.filter((c) => c !== 'Payroll').map((c) => `<option ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');
}

function quickCostRow(kind) {
  const isPay = kind === 'payroll';
  const date = ui.quickDate || JB.todayISO();
  return `<form class="quick ${isPay ? 'pay' : ''}" data-form="quick-cost" data-kind="${kind}" autocomplete="off">
    <input type="date" name="date" value="${esc(date)}" aria-label="Date" required>
    ${isPay ? '<input type="text" name="who" list="pastPeople" placeholder="Employee" aria-label="Employee" required>'
    : '<input type="text" name="desc" list="pastDescs" placeholder="What was it? (Enter adds it)" aria-label="What was it" required>'}
    <input type="text" name="amount" inputmode="decimal" placeholder="$0.00" aria-label="Amount" required>
    ${isPay ? '' : `<select name="category" aria-label="Category">${categoryOptions('Materials')}</select>`}
    <select name="assign" aria-label="Which job">${assignOptions('auto', false)}</select>
    <button class="btn primary">Add</button>
    <div class="err" data-err style="grid-column:1/-1;margin:0"></div></form>`;
}

function quickPaymentRow() {
  const date = ui.quickDate || JB.todayISO();
  return `<form class="quick pay" data-form="quick-payment" autocomplete="off">
    <input type="date" name="date" value="${esc(date)}" aria-label="Date received" required>
    <select name="jobId" aria-label="Which job" required><option value="">Which job?</option>${sortedJobs().map((j) => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join('')}</select>
    <input type="text" name="amount" inputmode="decimal" placeholder="$0.00" aria-label="Amount" required>
    <input type="text" name="note" placeholder="Note (optional)" aria-label="Note">
    <button class="btn primary">Add</button>
    <div class="err" data-err style="grid-column:1/-1;margin:0"></div></form>`;
}

function refocusQuickRow() {
  setTimeout(() => { const el = $('.quick input[name="desc"], .quick input[name="who"], .quick select[name="jobId"]'); if (el) el.focus(); });
}

function saveQuickCost(form) {
  const kind = form.dataset.kind;
  const parsed = parseCostFields(form.elements, kind, '', [], []);
  if (parsed.error) return formError(form, parsed.error);
  ui.quickDate = parsed.value.date;
  saveRecord('costs', 'cost', parsed.value);
  toast('Added.');
  refocusQuickRow();
}

function saveQuickPayment(form) {
  const parsed = parsePaymentFields(form.elements, '');
  if (parsed.error) return formError(form, parsed.error);
  ui.quickDate = parsed.value.date;
  saveRecord('payments', 'payment', parsed.value);
  toast('Added.');
  refocusQuickRow();
}

// ----- splitting one receipt between jobs -----
function splitTargetOptions(selected) {
  return `<option value="general" ${selected === 'general' ? 'selected' : ''}>General expense</option>
    ${sortedJobs().map((j) => `<option value="${esc(j.id)}" ${selected === j.id ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}`;
}

function splitRowHtml(target, cents) {
  return `<div class="split-row"><select name="splitTarget" aria-label="Job">${splitTargetOptions(target)}</select>
    <input type="text" name="splitAmount" inputmode="decimal" value="${dollarsInput(cents)}" placeholder="$0.00" aria-label="Amount for this job">
    <button type="button" class="link small" data-act="split-remove">Remove</button></div>`;
}

function defaultSplitRows() {
  const first = sortedJobs()[0];
  return [{ target: first ? first.id : 'general', cents: 0 }, { target: 'general', cents: 0 }];
}

function splitRows(form) {
  return [...form.querySelectorAll('.split-row')].map((row) => ({
    row, target: $('select', row).value, cents: JB.parseMoney($('input', row).value),
  }));
}

function updateSplitLeft(form) {
  const total = JB.parseMoney(form.elements.amount.value);
  const label = $('[data-split-left]', form);
  if (!label) return;
  if (total == null) { label.textContent = 'Enter the amount above first.'; return; }
  const used = splitRows(form).reduce((a, r) => a + (r.cents || 0), 0);
  const left = total - used;
  label.textContent = left === 0 ? 'Adds up ✓' : left > 0 ? `${money(left)} left to assign` : `${money(-left)} too much`;
}

function readSplits(form) {
  const total = JB.parseMoney(form.elements.amount.value);
  if (total == null || total === 0) return { error: 'Enter the amount first.' };
  const pieces = splitRows(form).filter((r) => r.cents).map((r) => ({ target: r.target, cents: r.cents }));
  if (pieces.length < 2) return { error: 'Give at least two jobs an amount, or choose a single job instead.' };
  const used = pieces.reduce((a, p) => a + p.cents, 0);
  if (used !== total) return { error: `The pieces add up to ${money(used)} but the receipt is ${money(total)}.` };
  return { splits: pieces };
}

function splitEvenly(form) {
  const total = JB.parseMoney(form.elements.amount.value);
  const rows = splitRows(form);
  if (total == null || !rows.length) return;
  JB.splitCents(total, rows.map(() => 1)).forEach((cents, i) => { $('input', rows[i].row).value = dollarsInput(cents); });
  updateSplitLeft(form);
}

function addSplitRow(form) {
  $('[data-split-rows]', form).insertAdjacentHTML('beforeend', splitRowHtml('general', 0));
  updateSplitLeft(form);
}
