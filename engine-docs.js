/* Job Books engine, part 3: estimates and invoices. Pure functions; money is integer cents.
 * Needs engine.js loaded first. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.JobBooks = Object.assign(root.JobBooks, factory(root.JobBooks));
})(typeof self !== 'undefined' ? self : this, function (core) {
  'use strict';

  const PREFIX = { estimate: 'EST', invoice: 'INV' };
  const STATUSES = { estimate: ['draft', 'sent', 'accepted', 'declined'], invoice: ['draft', 'sent'] };
  const DEFAULT_DUE_DAYS = 30;

  function cleanLine(l) {
    const qty = Number(l.qty);
    return {
      desc: String(l.desc || '').trim(),
      qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
      rate: Number.isInteger(l.rate) ? l.rate : 0,
    };
  }

  function cleanDoc(d) {
    const kind = d.kind === 'invoice' ? 'invoice' : 'estimate';
    return {
      id: String(d.id || core.makeId()),
      kind,
      number: String(d.number || '').trim(),
      jobId: String(d.jobId || ''),
      title: String(d.title || '').trim(),
      client: String(d.client || '').trim(),
      date: core.parseDate(d.date) || '',
      due: core.parseDate(d.due) || '',
      lines: (Array.isArray(d.lines) ? d.lines : []).filter((l) => l && typeof l === 'object').map(cleanLine).filter((l) => l.desc || l.rate),
      notes: String(d.notes || ''),
      status: STATUSES[kind].includes(d.status) ? d.status : 'draft',
    };
  }

  core.EXTRA_STATE.docs = { empty: () => [], clean: (list) => list.map(cleanDoc).filter((d) => d.number && d.date) };

  const lineTotal = (line) => Math.round(line.qty * line.rate);
  const docTotal = (doc) => doc.lines.reduce((sum, l) => sum + lineTotal(l), 0);

  function nextDocNumber(state, kind) {
    const prefix = PREFIX[kind];
    const used = state.docs.filter((d) => d.kind === kind).map((d) => Number((d.number.match(new RegExp(`^${prefix}-(\\d+)$`)) || [])[1]) || 0);
    return `${prefix}-${String(Math.max(0, ...used) + 1).padStart(4, '0')}`;
  }

  function addDays(iso, days) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + days));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }

  // What the client has paid on the job so far, and what is left of this invoice.
  function invoiceSummary(state, doc) {
    const total = docTotal(doc);
    const received = doc.jobId ? state.payments.filter((p) => p.jobId === doc.jobId).reduce((sum, p) => sum + p.amount, 0) : 0;
    return { total, received, balance: total - received };
  }

  // Accepting an estimate creates the job, priced at the estimate total.
  function jobFromEstimate(doc, startDate) {
    return { id: core.makeId(), name: doc.title || doc.number, client: doc.client, price: docTotal(doc), start: startDate, end: '', done: false, notes: `From ${doc.number}` };
  }

  function newDoc(state, kind, today, base) {
    return cleanDoc({ ...base, id: core.makeId(), kind, number: nextDocNumber(state, kind), date: today, due: kind === 'invoice' ? addDays(today, DEFAULT_DUE_DAYS) : '' });
  }

  // A starting invoice for a job: one line for the job at its price.
  function invoiceForJob(state, job, today) {
    return newDoc(state, 'invoice', today, { jobId: job.id, title: job.name, client: job.client, lines: [{ desc: job.name, qty: 1, rate: job.price }] });
  }

  function invoiceFromEstimate(state, est, today) {
    return newDoc(state, 'invoice', today, { jobId: est.jobId, title: est.title, client: est.client, lines: est.lines, notes: est.notes });
  }

  return { lineTotal, docTotal, nextDocNumber, invoiceSummary, jobFromEstimate, invoiceForJob, invoiceFromEstimate, newDoc, addDays, DOC_STATUSES: STATUSES };
});
