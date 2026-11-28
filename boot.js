'use strict';
const ACTIONS = {
  tab: (el) => { ui.tab = el.dataset.tab; ui.jobId = null; render(); },
  'new-job': () => jobForm(null),
  'edit-job': (el) => jobForm(state.jobs.find((j) => j.id === el.dataset.id)),
  'open-job': (el) => { ui.jobId = el.dataset.id; render(); window.scrollTo(0, 0); },
  'back-jobs': () => { ui.jobId = null; render(); },
  'job-filter': (el) => { ui.jobFilter = el.dataset.f; render(); },
  'toggle-done': (el) => {
    const prev = state.jobs.find((j) => j.id === el.dataset.id);
    if (!prev) return;
    const next = { ...prev, done: !prev.done, end: !prev.done && !prev.end ? JB.todayISO() : prev.end };
    commit({ ...state, jobs: state.jobs.map((j) => (j.id === prev.id ? next : j)) }, changeEntries('job', prev, next));
  },
  'new-payment': (el) => paymentForm(null, el.dataset.job),
  'edit-payment': (el) => paymentForm(state.payments.find((p) => p.id === el.dataset.id)),
  'delete-payment': (el) => {
    const gone = state.payments.find((p) => p.id === el.dataset.id);
    if (!gone || !confirm('Delete this payment?')) return;
    commit({ ...state, payments: state.payments.filter((p) => p.id !== gone.id) }, [logIt('deleted', 'payment', JB.describe('payment', gone, jobName))]);
    closeDialog();
  },
  'acct-package': downloadPackage,
  wizard: () => openWizard(0),
  'rules-download': () => download('job-books-tax-rules.json', JSON.stringify(taxRules(), null, 2), 'application/json'),
  'rules-reset': () => { try { localStorage.removeItem(RULES_KEY); } catch (e) { /* nothing stored */ } rulesError = ''; render(); toast('Using the built-in figures.'); },
  'doc-kind': (el) => { ui.docKind = el.dataset.k; render(); },
  'new-doc': (el) => docForm(JB.newDoc(state, el.dataset.k, JB.todayISO(), {})),
  'edit-doc': (el) => { const d = state.docs.find((x) => x.id === el.dataset.id); if (d) docForm(d); },
  'new-invoice': (el) => { const j = state.jobs.find((x) => x.id === el.dataset.job); if (j) docForm(JB.invoiceForJob(state, j, JB.todayISO())); },
  'doc-print': () => {
    const form = $('form[data-form="doc"]');
    const parsed = readDocForm(form);
    if (parsed.error) { formError(form, parsed.error); return; }
    closeDialog();
    printDoc(parsed.value);
  },
  'doc-accept': (el) => acceptEstimate(el.dataset.id),
  'doc-invoice': (el) => invoiceFromEstimate(el.dataset.id),
  'delete-doc': (el) => deleteDoc(el.dataset.id),
  'line-add': (el) => {
    const holder = document.createElement('div');
    holder.innerHTML = docLineRow(null);
    $('[data-lines]', el.closest('form')).appendChild(holder.firstElementChild);
  },
  'line-remove': (el) => {
    const form = el.closest('form');
    if (form.querySelectorAll('.lines-row').length > 1) { el.closest('.lines-row').remove(); updateDocTotals(form); }
  },
  'import-mode': (el) => { ui.importMode = el.dataset.m; render(); },
  'bank-add': addBankRows,
  'new-rule': (el) => ruleForm(el.dataset.kind, null),
  'edit-rule': (el) => { const r = state.recurring.find((x) => x.id === el.dataset.id); if (r) ruleForm(r.kind, r); },
  'add-due': (el) => addDue(el.dataset.id),
  'skip-due': (el) => skipDue(el.dataset.id),
  'delete-rule': (el) => deleteRule(el.dataset.id),
  'goto-due': () => { ui.tab = 'costs'; ui.jobId = null; render(); },
  'split-add': (el) => addSplitRow(el.closest('form')),
  'split-remove': (el) => { const form = el.closest('form'); el.closest('.split-row').remove(); updateSplitLeft(form); },
  'split-even': (el) => splitEvenly(el.closest('form')),
  'wiz-back': () => wizGo(wiz.step - 1),
  'wiz-next': () => wizGo(wiz.step + 1),
  'wiz-close': closeDialog,
  'wiz-backup': async () => { await backup({ quiet: true }); toast('Backup downloaded.'); },
  'hide-guide': () => { writeFlag('guideHidden', true); render(); },
  'show-no-photo': () => { ui.tab = 'costs'; ui.costShow = 'nophoto'; ui.costYear = ui.acctYear; render(); },
  'goto-accountant': () => { ui.tab = 'accountant'; ui.jobId = null; render(); },
  'toggle-log': () => { ui.showAllLog = !ui.showAllLog; render(); },
  'delete-job': (el) => deleteJob(el.dataset.id),
  'new-cost': (el) => costForm(el.dataset.kind, null, el.dataset.job),
  'edit-cost': (el) => { const c = state.costs.find((x) => x.id === el.dataset.id); costForm(c.kind, c); },
  'delete-cost': (el) => {
    if (!confirm('Delete this entry (and its photos)?')) return;
    const gone = state.costs.find((c) => c.id === el.dataset.id);
    commit({ ...state, costs: state.costs.filter((c) => c.id !== el.dataset.id) }, gone ? [logIt('deleted', 'cost', JB.describe('cost', gone, jobName))] : []);
    if (gone) deletePhotos(gone.photos);
    closeDialog();
  },
  'photo-remove': (el) => {
    const p = draft.photos.find((x) => x.id === el.dataset.id);
    if (p && !p.isNew) draft.removed.push(p.id);
    draft = { ...draft, photos: draft.photos.filter((x) => x.id !== el.dataset.id) };
    renderThumbs();
  },
  'photo-view': (el) => { const box = $('#lightbox'); $('img', box).src = el.src; box.showModal(); },
  'close-dlg': closeDialog,
  settings: settingsDialog,
  backup: () => backup(),
  erase: () => {
    if (!confirm('Erase ALL jobs, costs, photos and settings from this browser? This cannot be undone.')) return;
    if (!confirm('Really erase everything? Download a backup first if you are unsure.')) return;
    clearPhotos().catch((e) => console.error('Could not clear photos', e));
    setState(JB.emptyState()); closeDialog();
  },
  'imp-kind': (el) => { startImport({ ...ui.imp, kind: el.dataset.k }); render(); },
  'do-import': doImport,
  'undo-import': undoImport,
  'pl-print': () => window.print(),
  'pl-excel': () => exportPL(true),
};

const CHANGES = {
  'photo-add': (el) => { const files = [...el.files]; el.value = ''; addPhotos(files); },
  'cost-year': (el) => { ui.costYear = el.value; render(); },
  'cost-show': (el) => { ui.costShow = el.value; render(); },
  'pl-year': (el) => { ui.plYear = el.value; render(); },
  'pl-open': (el) => { ui.plOpen = el.checked; render(); },
  'bank-file': (el) => { if (el.files[0]) readBankFile(el.files[0]); },
  'bank-map': (el) => { refreshBank({ ...ui.bank, map: { ...ui.bank.map, [el.dataset.field]: parseInt(el.value, 10) } }); render(); },
  'bank-header': (el) => {
    const row = Math.max(0, (parseInt(el.value, 10) || 1) - 1);
    const rows = ui.bank.sheets[ui.bank.sheet] || [];
    refreshBank({ ...ui.bank, headerRow: row, map: JB.guessBankMapping(rows[row] || []) });
    render();
  },
  'bank-sheet': (el) => { startBankSheet({ ...ui.bank, sheet: el.value }); render(); },
  'bank-flip': (el) => { refreshBank({ ...ui.bank, flip: el.checked }); render(); },
  'bank-include': (el) => setBankRow(+el.dataset.i, { include: el.checked }),
  'bank-cat': (el) => setBankRow(+el.dataset.i, { category: el.value }),
  'bank-assign': (el) => setBankRow(+el.dataset.i, { assign: el.value }),
  'bank-job': (el) => setBankRow(+el.dataset.i, { jobId: el.value, include: Boolean(el.value) }),
  'doc-job': (el) => updateDocTotals(el.closest('form')),
  'plan-year': (el) => { ui.planYear = el.value; render(); },
  'plan-status': (el) => setTaxPlan({ status: el.value }),
  'plan-income': (el) => setTaxPlan({ otherIncome: Math.max(0, JB.parseMoney(el.value) || 0) }),
  'plan-paid': (el) => setTaxPlan({ paid: Math.max(0, JB.parseMoney(el.value) || 0) }),
  'rules-upload': (el) => { if (el.files[0]) uploadRules(el.files[0]); },
  'pl-basis': (el) => { ui.plBasis = el.value; render(); },
  'acct-year': (el) => { ui.acctYear = el.value; render(); },
  taxline: (el) => setTaxLine(el.dataset.cat, el.value),
  'import-file': (el) => { if (el.files[0]) readSpreadsheet(el.files[0]); },
  restore: (el) => { if (el.files[0]) restore(el.files[0]); },
  'imp-sheet': (el) => { startImport({ ...ui.imp, sheet: el.value }); render(); },
  'imp-header': (el) => {
    const row = Math.max(0, (parseInt(el.value, 10) || 1) - 1);
    const rows = ui.imp.sheets[ui.imp.sheet] || [];
    ui.imp = { ...ui.imp, headerRow: row, map: JB.guessMapping(ui.imp.kind, rows[row] || []) };
    render();
  },
  'imp-map': (el) => { ui.imp = { ...ui.imp, map: { ...ui.imp.map, [el.dataset.field]: parseInt(el.value, 10) } }; render(); },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && ACTIONS[el.dataset.act]) ACTIONS[el.dataset.act](el);
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset && CHANGES[el.dataset.change]) { CHANGES[el.dataset.change](el); return; }
  const wizForm = el.closest && el.closest('form[data-form="wiz"]');
  if (wizForm) { wizChange(el, wizForm); return; }
  const form = el.closest && el.closest('form[data-form="cost"], form[data-form="quick-cost"]');
  if (!form) return;
  if (el.name === 'assign') form.dataset.touched = '1';
  if (el.name === 'category') {
    form.dataset.catTouched = '1';
    if (!form.dataset.touched) form.elements.assign.value = JB.defaultAssign(el.value);
  }
  if (el.name === 'desc') autofillCost(form);
  updateCostHint();
});
document.addEventListener('input', (e) => {
  const name = e.target.name;
  if (name === 'date') updateCostHint();
  if (name === 'lQty' || name === 'lRate') updateDocTotals(e.target.closest('form[data-form="doc"]'));
  if (name === 'splitAmount' || name === 'amount') {
    const form = e.target.closest('form[data-form="cost"]');
    if (form && form.elements.assign.value === 'split') updateSplitLeft(form);
  }
});
document.addEventListener('submit', (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  ({ job: saveJob, cost: saveCost, payment: savePayment, settings: saveSettings, wiz: saveWizard, rule: saveRule, doc: saveDoc, 'quick-cost': saveQuickCost, 'quick-payment': saveQuickPayment })[form.dataset.form](form);
});
dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDialog(); });
$('#lightbox').addEventListener('click', () => $('#lightbox').close());

// Gentle reminder when there is data but no recent backup.
(function backupReminder() {
  if (!state.jobs.length && !state.costs.length && !state.payments.length) return;
  const last = state.settings.lastBackup;
  const age = last ? (Date.now() - new Date(`${last}T12:00:00`).getTime()) / 86400000 : Infinity;
  if (age > BACKUP_REMINDER_DAYS) setTimeout(() => toast('Tip: Settings & backup → download a backup of your books.'), 800);
})();
render();
// First visit with an empty book: walk the person through setup.
if (!state.jobs.length && !state.costs.length && !state.payments.length && !readFlag('wizardSeen')) openWizard(0);
