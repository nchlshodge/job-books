'use strict';
// ---------- tax planner ----------
const RULES_KEY = 'jobbooks.taxRules';
const SAFE_HARBOR_NOTE = 'To avoid an underpayment penalty you generally need to pay at least 90% of this year’s tax, or 100% of last year’s tax (110% if last year’s income was over $150,000). Ask your accountant which applies to you.';
let rulesError = '';

function uploadedRules() {
  try {
    const text = localStorage.getItem(RULES_KEY);
    return text ? JB.validateTaxRules(JSON.parse(text)) : null;
  } catch (e) { return null; }
}

function taxRules() { return JB.mergeRules(window.JB_TAX_RULES_BUILTIN, uploadedRules()); }

function planYear(rules) {
  const years = Object.keys(rules.years).sort().reverse();
  if (years.includes(ui.planYear)) return ui.planYear;
  return years.includes(thisYear) ? thisYear : years[0];
}

function setTaxPlan(patch) {
  setState({ ...state, settings: { ...state.settings, taxPlan: { ...state.settings.taxPlan, ...patch } } });
}

const safeUrl = (u) => (/^https:\/\//.test(u) ? u : '#');

function plannerView() {
  const rules = taxRules();
  const year = planYear(rules);
  const yr = rules.years[year];
  const plan = state.settings.taxPlan;
  const tax = JB.taxSummary(state, { from: `${year}-01-01`, to: `${year}-12-31` });
  const est = JB.estimateTax(yr, { status: plan.status, netProfit: tax.netProfit, otherIncome: plan.otherIncome, paid: plan.paid });
  const schedule = JB.paymentPlan(yr, est.remaining, JB.todayISO());
  const checks = JB.taxChecks(state, yr, year);
  const years = Object.keys(rules.years).sort().reverse();
  const share = tax.netProfit > 0 ? Math.round((est.total / tax.netProfit) * 100) : 0;
  const row = (label, cents, cls, note) => `<tr class="${cls || ''}"><td>${esc(label)}${note ? `<div class="small muted">${esc(note)}</div>` : ''}</td><td class="num">${money(cents)}</td></tr>`;
  return `
  <h1>Tax planner</h1>
  <p class="sub">An estimate of your federal income tax and self-employment tax, plus a few things worth checking with your accountant.</p>
  <div class="callout"><strong>An estimate, not tax advice.</strong>It covers federal tax for a sole proprietor or single-member LLC. It leaves out state tax, credits, and many special situations. Use it to plan, and let your accountant prepare the return.</div>
  <div class="card"><div class="grid2">
    <div><label>Tax year</label><select data-change="plan-year">${years.map((y) => `<option ${y === year ? 'selected' : ''}>${y}</option>`).join('')}</select></div>
    <div><label>Filing status</label><select data-change="plan-status"><option value="single" ${plan.status === 'single' ? 'selected' : ''}>Single</option><option value="mfj" ${plan.status === 'mfj' ? 'selected' : ''}>Married filing jointly</option></select></div>
    <div><label>Other income in your household <span class="opt">(spouse’s wages, etc.)</span></label><input type="text" inputmode="decimal" value="${dollarsInput(plan.otherIncome)}" placeholder="$0.00" data-change="plan-income"></div>
    <div><label>Tax already paid this year <span class="opt">(estimated payments, withholding)</span></label><input type="text" inputmode="decimal" value="${dollarsInput(plan.paid)}" placeholder="$0.00" data-change="plan-paid"></div></div></div>

  <div class="card"><h2>Estimated federal tax for ${esc(year)}</h2>
    <div class="bigfigure">${money(est.total)}</div>
    <p class="muted">${tax.netProfit > 0 ? `About <strong>${share}%</strong> of your profit so far (${money(tax.netProfit)}). A good habit: set that share aside from every payment you receive.` : 'No profit yet, so no tax is estimated.'}</p>
    <div class="tablewrap statement" style="max-width:none"><table>
      ${row('Net profit from the business', tax.netProfit, 'head', 'Money received minus expenses, cash basis')}
      ${plan.otherIncome ? row('Other household income', plan.otherIncome, 'indent') : ''}
      ${row('Half of self-employment tax (a deduction)', -est.halfSeTax, 'indent')}
      ${row('Standard deduction', -est.standardDeduction, 'indent')}
      ${row('Qualified business income deduction', -est.qbiDeduction, 'indent', est.qbiLimited ? 'Your income is above the simple-calculation limit, so this is left out. Your accountant may find a deduction here.' : '20% of your business profit, within limits')}
      ${row('Taxable income', est.taxableIncome, 'total')}
      ${row('Federal income tax', est.incomeTax, 'indent')}
      ${row('Self-employment tax', est.seTax, 'indent', 'Social Security and Medicare on your profit')}
      ${row('Total estimated tax', est.total, 'total')}
      ${row('Already paid', -est.paid, 'indent')}
      ${row(est.remaining >= 0 ? 'Still to pay' : 'Overpaid so far', est.remaining >= 0 ? est.remaining : -est.remaining, 'net')}</table></div></div>

  <div class="card"><h2>Quarterly estimated payments</h2>
    ${paymentPlanHtml(schedule, est)}
    <p class="small muted">${esc(SAFE_HARBOR_NOTE)}</p></div>

  <div class="card"><h2>Things to check</h2>
    ${checks.length ? checks.map(checkHtml).join('') : '<p class="muted">Nothing stands out right now. Keep recording payments and receipts as you go.</p>'}</div>
  ${rulesCard(rules, year, yr)}`;
}

function paymentPlanHtml(schedule, est) {
  if (schedule.note === 'paid') return '<p>You have paid enough so far. Nothing more is due for this year’s estimate.</p>';
  if (schedule.note === 'late') return `<p>The estimated-payment dates for this year have passed. The ${money(est.remaining)} still owed is due with your return, and a late-payment penalty may apply. Ask your accountant.</p>`;
  return `<p>To pay what is still owed on time, send about:</p>
    <ul class="checklist">${schedule.upcoming.map((p) => `<li><strong>${money(p.cents)}</strong> by ${esc(niceDate(p.date))}</li>`).join('')}</ul>
    <p class="small muted">Pay at <a href="https://www.irs.gov/payments" target="_blank" rel="noopener">irs.gov/payments</a> (IRS Direct Pay is free). If a date falls on a weekend or holiday, it moves to the next business day.</p>`;
}

function checkHtml(c) {
  return `<div class="callout ${c.level === 'info' ? 'info' : ''}"><strong>${esc(c.title)}</strong>${esc(c.detail)}
    ${c.action ? `<div><button class="link" data-act="${esc(c.action.act)}" data-kind="expense">${esc(c.action.label)}</button></div>` : ''}</div>`;
}

function rulesCard(rules, year, yr) {
  const uploaded = (rules.uploadedYears || []).includes(year);
  const sources = (yr.sources || []).map((s) => `<li><a href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener">${esc(s.label)}</a></li>`).join('');
  const verify = (yr.verify || []).map((v) => `<li>${esc(v)}</li>`).join('');
  return `<div class="card"><h2>Tax rules used for ${esc(year)}</h2>
    <p class="small muted">Rates and limits come from a file of figures, not from the program, so they can be refreshed every year. Figures last updated <strong>${esc(rules.updated)}</strong> (${uploaded ? 'from a file you uploaded' : 'built in'}).</p>
    <ul class="small"><li>Standard deduction: ${money(yr.standardDeduction.single * 100)} single, ${money(yr.standardDeduction.mfj * 100)} married filing jointly</li>
      <li>Social Security tax applies to the first ${money(yr.seTax.ssWageBase * 100)} of earnings</li>
      <li>1099-NEC needed for contractors paid ${money(yr.form1099Threshold * 100)} or more</li>
      <li>Vehicle: ${esc(JB.mileageText(yr))}. ${esc(yr.mileage.note || '')}</li>
      <li>Meals: ${esc(yr.mealsDeductiblePct)}% deductible · Equipment under ${money(yr.deMinimis * 100)} per item can usually be deducted right away</li></ul>
    ${verify ? `<div class="note"><strong>Please confirm:</strong><ul>${verify}</ul></div>` : ''}
    <p class="small"><strong>Sources:</strong></p><ul class="small">${sources}</ul>
    <details><summary class="small"><strong>Update the figures</strong></summary>
      <p class="small">When the IRS publishes new figures each fall, get an updated rules file and upload it here. It replaces the built-in figures for the years it contains. Click “Download current rules” to see the format; you can edit the numbers in any text editor, or ask an AI assistant to produce a new file in that format from the IRS inflation-adjustment notice, then check the numbers against irs.gov before using it.</p>
      <div class="row"><label class="btn small" style="margin:0;cursor:pointer">Upload rules file<input type="file" accept=".json,application/json" hidden data-change="rules-upload"></label>
        <button class="btn small" data-act="rules-download">Download current rules</button>
        ${uploadedRules() ? '<button class="btn small" data-act="rules-reset">Go back to the built-in figures</button>' : ''}</div>
      <div class="err">${esc(rulesError)}</div></details></div>`;
}

function uploadRules(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const rules = JB.validateTaxRules(JSON.parse(reader.result));
      localStorage.setItem(RULES_KEY, JSON.stringify(rules));
      rulesError = '';
      toast(`Loaded tax rules for ${Object.keys(rules.years).join(', ')}.`);
    } catch (e) {
      rulesError = e instanceof SyntaxError ? 'That file is not valid JSON.' : (e.message || 'Could not use that file.');
    }
    render();
  };
  reader.readAsText(file);
}
