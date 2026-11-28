'use strict';
// ---------- first-run wizard and "Getting started" checklist ----------
const WIZARD_STEPS = ['welcome', 'job', 'payment', 'receipt', 'results', 'taxtime'];
const RESULT_JOBS_SHOWN = 3;
let wiz = { step: 0, jobId: '' };

function openWizard(step) {
  const last = state.jobs[state.jobs.length - 1];
  wiz = { step: step || 0, jobId: last ? last.id : '' };
  writeFlag('wizardSeen', true);
  renderWizard();
}

function wizGo(step) {
  wiz = { ...wiz, step: Math.max(0, Math.min(step, WIZARD_STEPS.length - 1)) };
  renderWizard();
}

function wizFrame(body, primary, opts) {
  const { back = true, skip = true } = opts || {};
  const dots = WIZARD_STEPS.map((_, i) => `<span class="dot ${i <= wiz.step ? 'on' : ''}"></span>`).join('');
  openDialog(`<form data-form="wiz">
    <div class="row between"><span class="small muted">Step ${wiz.step + 1} of ${WIZARD_STEPS.length}</span>
      <button type="button" class="link small" data-act="wiz-close">Close guide</button></div>
    <div class="dots" aria-hidden="true">${dots}</div>
    ${body}
    <div class="err" data-err></div>
    <div class="actions">${back && wiz.step > 0 ? '<button type="button" class="btn left" data-act="wiz-back">Back</button>' : ''}
      ${skip ? '<button type="button" class="btn" data-act="wiz-next">Skip this step</button>' : ''}
      <button class="btn primary">${primary}</button></div></form>`);
}

function jobOptions(selected) {
  return sortedJobs().map((j) => `<option value="${esc(j.id)}" ${selected === j.id ? 'selected' : ''}>${esc(j.name)}</option>`).join('');
}

const WIZARD_VIEWS = {
  welcome: () => wizFrame(`<h2>Welcome to Job Books</h2>
    <p>In about five minutes you will set up a job, record a payment and a receipt, and see whether you made money. When it is time for taxes, one button gives your accountant everything they need.</p>
    <ul class="small">
      <li>Everything you enter here is <strong>real</strong> — you can edit or delete it any time.</li>
      <li>Your information stays <strong>on this computer</strong>. We will show you how to back it up at the end.</li></ul>
    <label>What is your business called? <span class="opt">(shown on your reports)</span></label>
    <input type="text" name="businessName" value="${esc(state.settings.businessName)}" placeholder="e.g. Smith Home Repair" autofocus>`,
  'Let’s start', { skip: false }),

  job: () => wizFrame(`<h2>Add a job</h2>
    <p>A job is any piece of work you charge a client for. Enter what you are charging — you will add costs to it in a moment.
      ${state.jobs.length ? `<br><span class="muted small">You already have ${state.jobs.length} job${state.jobs.length === 1 ? '' : 's'}. You can add another or skip ahead.</span>` : ''}</p>
    <label>Job name</label><input type="text" name="name" required placeholder="e.g. Smith kitchen remodel" autofocus>
    <label>What you are charging the client</label><input type="text" name="price" inputmode="decimal" required placeholder="$0.00">
    <div class="grid2"><div><label>Start date</label><input type="date" name="start" value="${JB.todayISO()}" required></div>
      <div><label>End date <span class="opt">(blank if not done)</span></label><input type="date" name="end"></div></div>`,
  'Add job &amp; continue'),

  payment: () => (state.jobs.length ? wizFrame(`<h2>Record a payment</h2>
    <p>Whenever a client pays you — a deposit, a progress payment, the final check — record it here. <strong>This is what counts as your income for taxes.</strong></p>
    <label>Which job?</label><select name="jobId" required>${jobOptions(wiz.jobId)}</select>
    <div class="grid2"><div><label>Date received</label><input type="date" name="date" value="${JB.todayISO()}" required></div>
      <div><label>Amount</label><input type="text" name="amount" inputmode="decimal" required placeholder="$0.00"></div></div>
    <label>Note <span class="opt">(optional)</span></label><input type="text" name="note" placeholder="e.g. deposit, check #114">`,
  'Add payment &amp; continue')
    : wizFrame('<h2>Record a payment</h2><p>Add a job first, then you can record what the client paid.</p>', 'Back to add a job', { skip: true })),

  receipt: () => wizFrame(`<h2>Add a receipt</h2>
    <p>Gas, materials, supplies — anything you paid for. You can attach a photo of the receipt later by opening it from the Receipts tab.</p>
    <label>What was it?</label><input type="text" name="desc" required placeholder="e.g. Home Depot — lumber" autofocus>
    <div class="grid2"><div><label>Date</label><input type="date" name="date" value="${JB.todayISO()}" required></div>
      <div><label>Amount</label><input type="text" name="amount" inputmode="decimal" required placeholder="$0.00"></div></div>
    <label>Category</label><select name="category">${JB.CATEGORIES.filter((c) => c !== 'Payroll').map((c) => `<option>${esc(c)}</option>`).join('')}</select>
    <label>Which job is it for?</label><select name="assign">${assignOptions('auto')}</select>
    <p class="hint">Not sure? Leave it on “match by date” — it goes to the job that was running that day. Gas and insurance are usually “General expense.”</p>`,
  'Add receipt &amp; continue'),

  results: () => wizFrame(wizResultsBody(), 'Next', { skip: false }),

  taxtime: () => wizFrame(`<h2>You are set up</h2>
    <p><strong>As you go:</strong> record each payment, receipt and payroll when it happens. A photo of every receipt is the best proof.</p>
    <p><strong>At tax time:</strong> open <em>For my accountant</em>, choose the year, read the checks at the top, and click <em>Download accountant package</em>. Email that zip file to your accountant.</p>
    <p><strong>Back it up:</strong> your books live only in this browser. Download a backup now, and again every week or so.</p>
    <button type="button" class="btn" data-act="wiz-backup">Download a backup now</button>
    <p class="small muted" style="margin-top:12px">You can reopen this guide any time with the <strong>Guide</strong> button at the top.</p>`,
  'Finish', { skip: false }),
};

function wizResultsBody() {
  const sums = JB.jobSummaries(state);
  if (!sums.length) return '<h2>See how you are doing</h2><p>Add a job in step 2 and its results will appear here.</p>';
  const pl = JB.profitAndLoss(state, { from: `${thisYear}-01-01`, to: `${thisYear}-12-31`, basis: 'cash' });
  const verdict = (s) => (s.status === 'nocosts' ? 'No costs on this job yet.' : s.profit < 0 ? `Losing ${money(-s.profit)} so far.` : `Making ${money(s.profit)} so far.`);
  const cards = sums.slice(-RESULT_JOBS_SHOWN).map((s) => `<div class="card" style="padding:12px;margin-bottom:8px">
    <strong>${esc(s.job.name)}</strong><div class="small muted">Charging ${money(s.job.price)} · received ${money(s.received)} · costs ${money(s.costs)}</div>
    <div class="${s.profit < 0 ? 'bad' : 'good'}"><strong>${verdict(s)}</strong></div></div>`).join('');
  return `<h2>Here is how you are doing</h2>${cards}
    <p>This year so far, on a cash basis (money actually received): income <strong>${money(pl.totalRevenue)}</strong>, costs <strong>${money(pl.totalJobCosts + pl.totalOverhead)}</strong>, profit <strong>${signed(pl.netProfit)}</strong>.</p>
    <p class="small muted">You can see this any time on the Jobs and Profit &amp; Loss tabs.</p>`;
}

function renderWizard() { WIZARD_VIEWS[WIZARD_STEPS[wiz.step]](); }

// ---------- saving each step ----------
function wizWelcome(form) {
  const name = form.elements.businessName.value.trim();
  if (name !== state.settings.businessName) {
    commit({ ...state, settings: { ...state.settings, businessName: name } },
      [logIt('changed', 'settings', `business name "${state.settings.businessName}" → "${name}"`)]);
  }
  wizGo(wiz.step + 1);
}

function wizJob(form) {
  const parsed = parseJobFields(form.elements, '');
  if (parsed.error) return formError(form, parsed.error);
  saveRecord('jobs', 'job', parsed.value);
  wiz = { ...wiz, jobId: parsed.value.id };
  wizGo(wiz.step + 1);
}

function wizPayment(form) {
  if (!state.jobs.length) { wizGo(1); return; }
  const parsed = parsePaymentFields(form.elements, '');
  if (parsed.error) return formError(form, parsed.error);
  saveRecord('payments', 'payment', parsed.value);
  wizGo(wiz.step + 1);
}

function wizReceipt(form) {
  const f = form.elements;
  if (!f.desc.value.trim()) return formError(form, 'Say what the receipt was for.');
  const parsed = parseCostFields(f, 'expense', '', []);
  if (parsed.error) return formError(form, parsed.error);
  saveRecord('costs', 'cost', parsed.value);
  wizGo(wiz.step + 1);
}

function wizFinish() {
  closeDialog();
  ui.tab = 'jobs'; ui.jobId = null; render();
  toast('You are set up. Reopen the guide any time from the Guide button.');
}

function saveWizard(form) {
  ({ welcome: wizWelcome, job: wizJob, payment: wizPayment, receipt: wizReceipt, results: () => wizGo(wiz.step + 1), taxtime: wizFinish })[WIZARD_STEPS[wiz.step]](form);
}

// Receipt step: switching the category picks a sensible default for "which job".
function wizChange(el, form) {
  if (!form.elements.assign) return;
  if (el.name === 'assign') form.dataset.touched = '1';
  if (el.name === 'category' && !form.dataset.touched) form.elements.assign.value = JB.defaultAssign(el.value);
}

// ---------- checklist on the Jobs tab ----------
const GUIDE_ACTIONS = { name: 'settings', job: 'new-job', payment: 'new-payment', receipt: 'new-cost', backup: 'settings', package: 'goto-accountant' };

function guideCard() {
  if (readFlag('guideHidden')) return '';
  const steps = JB.setupProgress(state);
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return '';
  const pct = Math.round((done / steps.length) * 100);
  return `<div class="card"><div class="row between"><h2 style="margin:0">Getting started — ${done} of ${steps.length} done</h2>
    <div class="row"><button class="btn small" data-act="wizard">Open the guide</button><button class="link small" data-act="hide-guide">Hide</button></div></div>
    <div class="bar"><span style="width:${pct}%"></span></div>
    <ul class="checklist">${steps.map((s) => `<li>${s.done ? `<span class="good">✓</span> <span class="muted">${esc(s.label)}</span>`
    : `○ <button class="link" data-act="${GUIDE_ACTIONS[s.id]}" data-kind="expense">${esc(s.label)}</button>`}</li>`).join('')}</ul></div>`;
}
