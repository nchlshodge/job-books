/* Job Books engine, part 4: the tax planner. Estimates and "have you thought about…" checks.
 * Rates and limits come from a rules file (see tax-rules.js), never from code, so they can be refreshed each year.
 * These are planning estimates for a sole proprietor or single-member LLC — not a tax return and not tax advice.
 * Pure functions; money is integer cents; rules files are in dollars. Needs engine.js loaded first. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.JobBooks = Object.assign(root.JobBooks, factory(root.JobBooks));
})(typeof self !== 'undefined' ? self : this, function (core) {
  'use strict';

  const SE_MINIMUM = 400;
  const OTHER_SHARE_WARN = 0.1;
  const OTHER_MIN_WARN = 50000;
  const EQUIPMENT_LIST_MAX = 5;
  const STATUSES = ['single', 'mfj'];
  const cents = (dollars) => Math.round(dollars * 100);

  // ---------- rules files ----------

  function need(ok, message) { if (!ok) throw new Error(message); }
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

  function checkBrackets(year, status, list) {
    need(Array.isArray(list) && list.length >= 2, `${year}: brackets for "${status}" are missing.`);
    let prev = 0;
    list.forEach(([upTo, rate], i) => {
      const last = i === list.length - 1;
      need(isNum(rate) && rate >= 0 && rate <= 1, `${year}: a bracket rate for "${status}" is not between 0 and 1.`);
      need(last ? upTo === null : isNum(upTo) && upTo > prev, `${year}: "${status}" brackets must rise and end with null.`);
      prev = last ? prev : upTo;
    });
  }

  function checkYear(year, y) {
    need(y && typeof y === 'object', `${year}: no figures given.`);
    STATUSES.forEach((s) => {
      need(y.standardDeduction && isNum(y.standardDeduction[s]) && y.standardDeduction[s] > 0, `${year}: standardDeduction.${s} is missing.`);
      checkBrackets(year, s, y.brackets && y.brackets[s]);
      need(y.qbi && y.qbi.threshold && isNum(y.qbi.threshold[s]), `${year}: qbi.threshold.${s} is missing.`);
      need(y.seTax && y.seTax.addlMedicareThreshold && isNum(y.seTax.addlMedicareThreshold[s]), `${year}: seTax.addlMedicareThreshold.${s} is missing.`);
    });
    ['netEarningsFactor', 'ssRate', 'medicareRate', 'ssWageBase', 'addlMedicareRate'].forEach((k) => need(isNum(y.seTax[k]) && y.seTax[k] > 0, `${year}: seTax.${k} is missing.`));
    need(isNum(y.qbi.rate) && y.qbi.rate >= 0 && y.qbi.rate <= 1, `${year}: qbi.rate is missing.`);
    need(y.mileage && Array.isArray(y.mileage.rates) && y.mileage.rates.length, `${year}: mileage.rates is missing.`);
    ['form1099Threshold', 'deMinimis', 'section179Limit'].forEach((k) => need(isNum(y[k]) && y[k] >= 0, `${year}: ${k} is missing.`));
    need(isNum(y.mealsDeductiblePct) && y.mealsDeductiblePct >= 0 && y.mealsDeductiblePct <= 100, `${year}: mealsDeductiblePct must be 0–100.`);
    need(Array.isArray(y.estimatedDueDates) && y.estimatedDueDates.length === 4 && y.estimatedDueDates.every((d) => core.parseDate(d)), `${year}: estimatedDueDates needs four dates.`);
  }

  function validateTaxRules(rules) {
    need(rules && typeof rules === 'object' && rules.years && typeof rules.years === 'object', 'This is not a Job Books tax rules file.');
    const years = Object.keys(rules.years);
    need(years.length > 0, 'This tax rules file has no years in it.');
    years.forEach((year) => { need(/^\d{4}$/.test(year), `"${year}" is not a year.`); checkYear(year, rules.years[year]); });
    return rules;
  }

  // Uploaded years replace built-in years of the same number; the rest are kept.
  function mergeRules(builtin, uploaded) {
    if (!uploaded) return builtin;
    return { ...builtin, updated: uploaded.updated || builtin.updated, years: { ...builtin.years, ...uploaded.years }, uploadedYears: Object.keys(uploaded.years) };
  }

  // ---------- the estimate ----------

  function bracketTax(taxable, brackets) {
    let prev = 0;
    let tax = 0;
    for (const [upTo, rate] of brackets) {
      const top = upTo === null ? Infinity : cents(upTo);
      if (taxable > prev) tax += (Math.min(taxable, top) - prev) * rate;
      prev = top;
      if (taxable <= top) break;
    }
    return Math.round(tax);
  }

  // Federal income tax plus self-employment tax for the year, from net business profit.
  function estimateTax(rules, input) {
    const status = input.status === 'mfj' ? 'mfj' : 'single';
    const { netProfit, otherIncome = 0, paid = 0 } = input;
    const se = rules.seTax;
    const earnings = netProfit > 0 ? Math.round(netProfit * se.netEarningsFactor) : 0;
    const applies = earnings >= cents(SE_MINIMUM);
    const socialSecurity = applies ? Math.round(Math.min(earnings, cents(se.ssWageBase)) * se.ssRate) : 0;
    const medicare = applies ? Math.round(earnings * se.medicareRate) : 0;
    const additionalMedicare = applies ? Math.round(Math.max(0, earnings - cents(se.addlMedicareThreshold[status])) * se.addlMedicareRate) : 0;
    const seTax = socialSecurity + medicare + additionalMedicare;
    const halfSeTax = Math.round((socialSecurity + medicare) / 2);
    const agi = netProfit + otherIncome - halfSeTax;
    const standardDeduction = cents(rules.standardDeduction[status]);
    const beforeQbi = Math.max(0, agi - standardDeduction);
    const qbiLimited = beforeQbi > cents(rules.qbi.threshold[status]);
    const qbiDeduction = qbiLimited ? 0 : Math.round(Math.min(Math.max(0, netProfit - halfSeTax), beforeQbi) * rules.qbi.rate);
    const taxableIncome = Math.max(0, beforeQbi - qbiDeduction);
    const incomeTax = bracketTax(taxableIncome, rules.brackets[status]);
    const total = incomeTax + seTax;
    return {
      status, netProfit, seEarnings: earnings, socialSecurity, medicare, additionalMedicare, seTax, halfSeTax, agi,
      standardDeduction, qbiDeduction, qbiLimited, taxableIncome, incomeTax, total, paid, remaining: total - paid,
    };
  }

  // Splits what is still owed across the estimated-payment dates that have not passed yet.
  function paymentPlan(rules, remaining, today) {
    const upcoming = rules.estimatedDueDates.filter((d) => d >= today);
    if (remaining <= 0) return { upcoming: [], note: 'paid' };
    if (!upcoming.length) return { upcoming: [], note: 'late' };
    const shares = core.splitCents(remaining, upcoming.map(() => 1));
    return { upcoming: upcoming.map((date, i) => ({ date, cents: shares[i] })), note: 'ok' };
  }

  function mileageText(rules) {
    return `${rules.mileage.rates.map((r) => `${r.cents}¢ from ${r.from}`).join(', then ')} per business mile`;
  }

  // ---------- "have you thought about…" checks ----------

  const normalize = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

  function taxChecks(state, rules, year) {
    const costs = state.costs.filter((c) => c.date.startsWith(year));
    const total = (cats) => costs.filter((c) => cats.includes(c.category)).reduce((s, c) => s + c.amount, 0);
    const money = core.fmt;
    const checks = [];
    const add = (id, level, title, detail, action) => checks.push({ id, level, title, detail, action: action || null });

    if (!state.payments.some((p) => p.date.startsWith(year))) {
      add('income', 'warn', `No money received is recorded for ${year}`, 'Your income will show as $0, which would make your estimate far too low. Record each client payment on the Money received tab.', { label: 'Add a payment', act: 'new-payment' });
    }

    const groups = {};
    costs.filter((c) => c.category === 'Subcontractors').forEach((c) => {
      const key = normalize(c.desc) || '(no description)';
      groups[key] = groups[key] || { name: c.desc || '(no description)', cents: 0 };
      groups[key].cents += c.amount;
    });
    Object.values(groups).sort((a, b) => b.cents - a.cents).forEach((g) => {
      if (g.cents >= cents(rules.form1099Threshold)) {
        add(`1099-${normalize(g.name)}`, 'warn', `You may need to send a 1099-NEC to “${g.name}” (${money(g.cents)})`,
          `Payments to a subcontractor of ${money(cents(rules.form1099Threshold))} or more in ${year} generally need a Form 1099-NEC by January 31 (corporations are usually exempt). Collect a W-9 from them now. Grouped by the description you typed, so keep the name consistent.`);
      }
    });

    const meals = total(['Meals']);
    if (meals > 0) {
      const part = Math.round(meals * (rules.mealsDeductiblePct / 100));
      add('meals', 'info', `Meals: only about ${rules.mealsDeductiblePct}% is deductible`, `You entered ${money(meals)} of meals; roughly ${money(part)} is deductible. Your accountant applies the limit. Keep notes on who you met and why.`);
    }

    if (total(['Fuel', 'Vehicle']) > 0) {
      add('vehicle', 'info', 'Vehicle costs: choose one method, and keep a mileage log',
        `You can deduct either actual vehicle costs (fuel, repairs, insurance) or the standard mileage rate (${mileageText(rules)}) — not both for the same vehicle. A log of miles, dates and purposes is what the IRS asks for. Tell your accountant which method you want.`);
    }

    costs.filter((c) => c.category === 'Tools & equipment' && c.amount >= cents(rules.deMinimis)).slice(0, EQUIPMENT_LIST_MAX).forEach((c) => {
      add(`equip-${c.id}`, 'warn', `Big purchase: “${c.desc || 'equipment'}” (${money(c.amount)})`,
        `Items costing ${money(cents(rules.deMinimis))} or more may have to be depreciated instead of deducted all at once, unless a rule like the de minimis safe harbor, Section 179 (limit ${money(cents(rules.section179Limit))}) or bonus depreciation applies. Ask your accountant how to treat it.`);
    });

    const other = total(['Other']);
    const all = costs.reduce((s, c) => s + c.amount, 0);
    if (other >= OTHER_MIN_WARN && all > 0 && other / all > OTHER_SHARE_WARN) {
      add('other', 'warn', `${Math.round((other / all) * 100)}% of your expenses are in “Other”`, 'A large “Other” category invites questions. Move what you can into a specific category.');
    }

    if (costs.some((c) => c.kind === 'payroll')) {
      add('payroll', 'info', 'You pay employees: payroll filings are separate',
        'Quarterly Form 941 and year-end W-2s and W-3 (due January 31) are handled by your payroll provider or accountant. Job Books only records what payroll cost you.');
    }

    const noPhoto = costs.filter((c) => !c.photos.length).length;
    if (noPhoto) {
      add('receipts', 'info', `${noPhoto} expense${noPhoto === 1 ? ' has' : 's have'} no receipt photo`, 'Receipts are your proof if you are ever asked. Attach photos where you can.', { label: 'Find them', act: 'show-no-photo' });
    }
    return checks;
  }

  return { validateTaxRules, mergeRules, estimateTax, bracketTax, paymentPlan, mileageText, taxChecks };
});
