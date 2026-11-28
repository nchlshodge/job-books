'use strict';
// ---------- repeating entries (insurance, phone, a regular helper…) ----------
const RULES_PREVIEW_MAX = 50;

const ruleName = (r) => (r.kind === 'payroll' ? `Payroll — ${r.who}` : r.desc);
const ruleLabel = (r) => `${ruleName(r)}, ${money(r.amount)}, ${JB.EVERY[r.every].toLowerCase()}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function dueRules(kind) {
  return JB.dueRecurring(state, JB.todayISO()).filter((d) => !kind || d.rule.kind === kind);
}

function dueNotice() {
  const due = dueRules();
  if (!due.length) return '';
  const count = due.reduce((a, d) => a + d.dates.length, 0);
  return `<div class="callout info"><strong>${plural(count, 'repeating entry is', 'repeating entries are')} due</strong>
    Review them and add them to your books. <button class="link" data-act="goto-due">Review now</button></div>`;
}

function recurringCards(kind) {
  const rules = state.recurring.filter((r) => r.kind === kind).slice(0, RULES_PREVIEW_MAX);
  const due = dueRules(kind);
  const dueHtml = due.length ? `<div class="callout info"><strong>Due now</strong>
    ${due.map((d) => `<div class="row between" style="margin:6px 0"><span>${esc(ruleLabel(d.rule))} — ${plural(d.dates.length, 'time', 'times')} (since ${esc(niceDate(d.dates[0]))})</span>
      <span class="row"><button class="btn small primary" data-act="add-due" data-id="${esc(d.rule.id)}">Add ${d.dates.length === 1 ? 'it' : 'them'}</button>
      <button class="btn small" data-act="skip-due" data-id="${esc(d.rule.id)}">Skip</button></span></div>`).join('')}</div>` : '';
  const list = rules.length ? `<details style="margin-bottom:10px"><summary class="small">Repeating ${kind === 'payroll' ? 'payrolls' : 'expenses'} you have set up (${rules.length})</summary>
    <ul class="checklist">${rules.map((r) => `<li><button class="link" data-act="edit-rule" data-id="${esc(r.id)}">${esc(ruleLabel(r))}</button>
      <span class="small muted">next ${esc(niceDate(JB.nextDate(r)))}</span></li>`).join('')}</ul></details>` : '';
  return `${dueHtml}<div class="row" style="margin-bottom:10px"><button class="btn small" data-act="new-rule" data-kind="${kind}">↻ Set up something that repeats</button></div>${list}`;
}

function ruleForm(kind, rule) {
  const isPay = kind === 'payroll';
  const r = rule || { kind, desc: '', who: '', amount: 0, category: 'Insurance', assign: JB.defaultAssign('Insurance'), every: 'month', anchor: JB.todayISO(), n: 0, end: '' };
  const everyOptions = Object.entries(JB.EVERY).map(([id, label]) => `<option value="${id}" ${r.every === id ? 'selected' : ''}>${esc(label)}</option>`).join('');
  openDialog(`<form data-form="rule" data-kind="${kind}" data-id="${esc(rule ? rule.id : '')}">
    <h2>${rule ? 'Edit' : 'New'} repeating ${isPay ? 'payroll' : 'expense'}</h2>
    <p class="small muted">Job Books will remind you when it is due and ask before adding it — nothing is added behind your back.</p>
    ${isPay ? `<label>Employee</label><input type="text" name="who" value="${esc(r.who)}" list="pastPeople" required>`
    : `<label>What is it?</label><input type="text" name="desc" value="${esc(r.desc)}" list="pastDescs" required placeholder="e.g. Business insurance">
      <label>Category</label><select name="category">${categoryOptions(r.category)}</select>`}
    <div class="grid2"><div><label>Amount each time</label><input type="text" name="amount" inputmode="decimal" value="${dollarsInput(r.amount)}" required placeholder="$0.00"></div>
      <div><label>How often</label><select name="every">${everyOptions}</select></div></div>
    <div class="grid2"><div><label>${rule && rule.n > 0 ? 'Started on' : 'First date'}</label><input type="date" name="anchor" value="${esc(r.anchor)}" required ${rule && rule.n > 0 ? 'readonly' : ''}></div>
      <div><label>Stop after <span class="opt">(optional)</span></label><input type="date" name="end" value="${esc(r.end)}"></div></div>
    <label>Which job is it for?</label><select name="assign">${assignOptions(r.assign, false)}</select>
    <div class="err" data-err></div>
    <div class="actions">${rule ? `<button type="button" class="btn danger left" data-act="delete-rule" data-id="${esc(rule.id)}">Delete</button>` : ''}
      <button type="button" class="btn" data-act="close-dlg">Cancel</button><button class="btn primary">Save</button></div></form>`);
}

function saveRule(form) {
  const f = form.elements;
  const kind = form.dataset.kind;
  const amount = JB.parseMoney(f.amount.value);
  const anchor = JB.parseDate(f.anchor.value);
  const end = f.end.value ? JB.parseDate(f.end.value) : '';
  if (amount == null || amount === 0) return formError(form, 'Enter the amount.');
  if (!anchor) return formError(form, 'Pick the first date.');
  if (end && end < anchor) return formError(form, 'The stop date is before the first date.');
  const id = form.dataset.id;
  const prev = id ? state.recurring.find((r) => r.id === id) : null;
  const rule = {
    id: id || JB.makeId(), kind, desc: kind === 'payroll' ? '' : f.desc.value.trim(), who: kind === 'payroll' ? f.who.value.trim() : '',
    amount, category: kind === 'payroll' ? 'Payroll' : f.category.value, assign: f.assign.value, every: f.every.value, anchor, n: prev ? prev.n : 0, end,
  };
  const list = prev ? state.recurring.map((r) => (r.id === id ? rule : r)) : [...state.recurring, rule];
  commit({ ...state, recurring: list }, [logIt(prev ? 'edited' : 'added', 'repeating', ruleLabel(rule))]);
  closeDialog();
  toast('Saved.');
}

function addDue(id) {
  const due = dueRules().find((d) => d.rule.id === id);
  if (!due) return;
  const costs = due.dates.map((date) => JB.costFromRule(due.rule, date));
  const rule = { ...due.rule, n: due.rule.n + due.dates.length };
  commit({ ...state, costs: [...state.costs, ...costs], recurring: state.recurring.map((r) => (r.id === id ? rule : r)) },
    costs.flatMap((c) => changeEntries('cost', null, c)));
  toast(`Added ${plural(costs.length, 'entry', 'entries')}.`);
}

function skipDue(id) {
  const due = dueRules().find((d) => d.rule.id === id);
  if (!due) return;
  const rule = { ...due.rule, n: due.rule.n + due.dates.length };
  commit({ ...state, recurring: state.recurring.map((r) => (r.id === id ? rule : r)) },
    [logIt('skipped', 'repeating', `${ruleLabel(rule)} — ${plural(due.dates.length, 'date', 'dates')} skipped`)]);
}

function deleteRule(id) {
  const rule = state.recurring.find((r) => r.id === id);
  if (!rule || !confirm('Stop this repeating entry? Entries it already added stay in your books.')) return;
  commit({ ...state, recurring: state.recurring.filter((r) => r.id !== id) }, [logIt('deleted', 'repeating', ruleLabel(rule))]);
  closeDialog();
}
