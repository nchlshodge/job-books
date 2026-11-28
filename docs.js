'use strict';
// ---------- estimates and invoices ----------
const DOC_NAMES = { estimate: 'Estimate', invoice: 'Invoice' };
const PRINT_CLEANUP_MS = 1500;

const isSavedDoc = (id) => state.docs.some((d) => d.id === id);

function docsView() {
  const kind = ui.docKind || 'estimate';
  const list = state.docs.filter((d) => d.kind === kind).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
  const chips = ['estimate', 'invoice'].map((k) => `<button class="chip" data-act="doc-kind" data-k="${k}" aria-pressed="${kind === k}">${DOC_NAMES[k]}s</button>`).join('');
  const rows = list.map((d) => {
    const total = JB.docTotal(d);
    let status = `<span class="pill ${d.status}">${esc(d.status)}</span>`;
    if (kind === 'invoice') {
      const { balance } = JB.invoiceSummary(state, d);
      status = balance <= 0 ? '<span class="pill making">Paid</span>' : `<span class="pill open">${money(balance)} due</span>`;
    }
    return `<tr class="click" data-act="edit-doc" data-id="${esc(d.id)}"><td><strong>${esc(d.number)}</strong></td><td>${esc(niceDate(d.date))}</td>
      <td>${esc(d.client || d.title || '—')}<div class="small muted">${esc(d.client ? d.title : '')}</div></td><td class="num">${money(total)}</td><td>${status}</td></tr>`;
  }).join('');
  return `
  <div class="row between"><div><h1>Estimates &amp; invoices</h1>
    <p class="sub">Price a job before you start, then bill for it. Print or save either one as a PDF to send to your client.</p></div>
    <div class="row"><button class="btn" data-act="new-doc" data-k="estimate">+ Estimate</button><button class="btn primary" data-act="new-doc" data-k="invoice">+ Invoice</button></div></div>
  <div class="chips" style="margin-bottom:10px">${chips}</div>
  <div class="card tablewrap">${list.length ? `<table><thead><tr><th>Number</th><th>Date</th><th>For</th><th class="num">Total</th><th>${kind === 'invoice' ? 'Balance' : 'Status'}</th></tr></thead><tbody>${rows}</tbody></table>`
    : `<div class="empty"><strong>No ${kind}s yet</strong>${kind === 'estimate' ? 'Make an estimate, and when the client says yes, one click turns it into a job.' : 'Make an invoice for a job and it shows what the client has already paid.'}</div>`}</div>`;
}

function docLineRow(line) {
  const l = line || { desc: '', qty: 1, rate: 0 };
  return `<div class="lines-row"><input type="text" name="lDesc" value="${esc(l.desc)}" placeholder="Description" aria-label="Description">
    <input type="text" name="lQty" value="${esc(l.qty)}" inputmode="decimal" aria-label="Quantity">
    <input type="text" name="lRate" value="${dollarsInput(l.rate)}" inputmode="decimal" placeholder="$0.00" aria-label="Price each">
    <span class="lt" data-lt>${money(JB.lineTotal(l))}</span><button type="button" class="link small" data-act="line-remove" aria-label="Remove line">×</button></div>`;
}

function docForm(doc) {
  const saved = isSavedDoc(doc.id);
  const isInvoice = doc.kind === 'invoice';
  const clients = [...new Set(state.jobs.map((j) => j.client).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('');
  const jobs = `<option value="">— none yet —</option>${sortedJobs().map((j) => `<option value="${esc(j.id)}" ${doc.jobId === j.id ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}`;
  const statuses = JB.DOC_STATUSES[doc.kind].map((s) => `<option ${doc.status === s ? 'selected' : ''}>${s}</option>`).join('');
  const extra = saved ? `<button type="button" class="btn" data-act="doc-print" data-id="${esc(doc.id)}">Print / Save as PDF</button>
    ${!isInvoice && !doc.jobId ? `<button type="button" class="btn" data-act="doc-accept" data-id="${esc(doc.id)}">Accepted → make a job</button>` : ''}
    ${!isInvoice ? `<button type="button" class="btn" data-act="doc-invoice" data-id="${esc(doc.id)}">Make an invoice</button>` : ''}` : '';
  openDialog(`<form data-form="doc" data-kind="${doc.kind}" data-id="${esc(doc.id)}"><h2>${saved ? 'Edit' : 'New'} ${DOC_NAMES[doc.kind].toLowerCase()}</h2>
    <div class="grid2"><div><label>Number</label><input type="text" name="number" value="${esc(doc.number)}" required></div>
      <div><label>Date</label><input type="date" name="date" value="${esc(doc.date)}" required></div></div>
    <div class="grid2"><div><label>Client</label><input type="text" name="client" value="${esc(doc.client)}" list="docClients" placeholder="Who is it for?"><datalist id="docClients">${clients}</datalist></div>
      <div><label>${isInvoice ? 'Payment due' : 'Project'}</label>${isInvoice ? `<input type="date" name="due" value="${esc(doc.due)}">` : `<input type="text" name="title" value="${esc(doc.title)}" placeholder="e.g. Kitchen remodel">`}</div></div>
    ${isInvoice ? `<div class="grid2"><div><label>Project</label><input type="text" name="title" value="${esc(doc.title)}" placeholder="e.g. Kitchen remodel"></div>
      <div><label>Linked job <span class="opt">(shows what they paid)</span></label><select name="jobId" data-change="doc-job">${jobs}</select></div></div>` : ''}
    <label>Items</label><div data-lines>${(doc.lines.length ? doc.lines : [null]).map(docLineRow).join('')}</div>
    <button type="button" class="btn small" data-act="line-add">+ Add a line</button>
    <div style="text-align:right;margin-top:8px"><div>Total <strong data-doc-total></strong></div>${isInvoice ? '<div class="small muted">Paid so far <span data-doc-paid></span></div><div>Balance due <strong data-doc-balance></strong></div>' : ''}</div>
    <label>Notes <span class="opt">(shown on the printout)</span></label><textarea name="notes" rows="2" placeholder="Payment terms, what is included…">${esc(doc.notes)}</textarea>
    <label>Status</label><select name="status">${statuses}</select>
    ${saved ? '' : '<p class="hint">Save first, then you can print it or turn it into a job or invoice.</p>'}
    <div class="err" data-err></div>
    <div class="actions" style="flex-wrap:wrap">${saved ? `<button type="button" class="btn danger left" data-act="delete-doc" data-id="${esc(doc.id)}">Delete</button>` : ''}${extra}
      <button type="button" class="btn" data-act="close-dlg">Cancel</button><button class="btn primary">Save</button></div></form>`, true);
  updateDocTotals($('form[data-form="doc"]'));
}

// Reads the form back into a document; the same numbers feed saving and printing.
function readDocForm(form) {
  const f = form.elements;
  const lines = [...form.querySelectorAll('.lines-row')].map((row) => {
    const [desc, qty, rate] = [...row.querySelectorAll('input')].map((i) => i.value);
    return { desc: desc.trim(), qty: Number(qty) > 0 ? Number(qty) : 1, rate: JB.parseMoney(rate) };
  }).filter((l) => l.desc || l.rate);
  if (lines.some((l) => l.rate == null)) return { error: 'Every line needs a price.' };
  if (!lines.length) return { error: 'Add at least one line.' };
  if (!f.number.value.trim()) return { error: 'Give it a number.' };
  const date = JB.parseDate(f.date.value);
  if (!date) return { error: 'Pick a date.' };
  const prev = state.docs.find((d) => d.id === form.dataset.id);
  return {
    value: {
      id: form.dataset.id, kind: form.dataset.kind, number: f.number.value.trim(), date, lines,
      jobId: f.jobId ? f.jobId.value : (prev ? prev.jobId : ''), title: f.title.value.trim(), client: f.client.value.trim(),
      due: f.due ? (JB.parseDate(f.due.value) || '') : '', notes: f.notes.value, status: f.status.value,
    },
  };
}

function updateDocTotals(form) {
  if (!form) return;
  const lines = [...form.querySelectorAll('.lines-row')].map((row) => {
    const [, qty, rate] = [...row.querySelectorAll('input')].map((i) => i.value);
    const line = { qty: Number(qty) > 0 ? Number(qty) : 1, rate: JB.parseMoney(rate) || 0 };
    $('[data-lt]', row).textContent = money(JB.lineTotal(line));
    return line;
  });
  const total = lines.reduce((a, l) => a + JB.lineTotal(l), 0);
  $('[data-doc-total]', form).textContent = money(total);
  const paid = $('[data-doc-paid]', form);
  if (paid) {
    const job = form.elements.jobId ? form.elements.jobId.value : '';
    const received = job ? state.payments.filter((p) => p.jobId === job).reduce((a, p) => a + p.amount, 0) : 0;
    paid.textContent = money(received);
    $('[data-doc-balance]', form).textContent = money(total - received);
  }
}

function saveDoc(form) {
  const parsed = readDocForm(form);
  if (parsed.error) return formError(form, parsed.error);
  const doc = parsed.value;
  const prev = state.docs.find((d) => d.id === doc.id);
  const docs = prev ? state.docs.map((d) => (d.id === doc.id ? doc : d)) : [...state.docs, doc];
  const what = `${DOC_NAMES[doc.kind]} ${doc.number} for ${doc.client || doc.title || 'a client'}, ${money(JB.docTotal(doc))}`;
  commit({ ...state, docs }, [logIt(prev ? 'edited' : 'added', doc.kind, what)]);
  ui.docKind = doc.kind;
  closeDialog();
  toast('Saved.');
}

function printDoc(doc) {
  const total = JB.docTotal(doc);
  const { received, balance } = JB.invoiceSummary(state, doc);
  const invoice = doc.kind === 'invoice';
  const lines = doc.lines.map((l) => `<tr><td>${esc(l.desc)}</td><td class="num">${esc(l.qty)}</td><td class="num">${money(l.rate)}</td><td class="num">${money(JB.lineTotal(l))}</td></tr>`).join('');
  $('#printdoc').innerHTML = `<h1>${esc(state.settings.businessName || 'Your business')}</h1>
    <div style="white-space:pre-line">${esc(state.settings.businessContact)}</div>
    <h2 style="text-align:right;margin:16px 0 4px">${DOC_NAMES[doc.kind].toUpperCase()} ${esc(doc.number)}</h2>
    <div style="text-align:right">Date: ${esc(niceDate(doc.date))}${invoice && doc.due ? `<br>Payment due: ${esc(niceDate(doc.due))}` : ''}</div>
    <p><strong>${invoice ? 'Bill to' : 'Prepared for'}:</strong> ${esc(doc.client || '—')}${doc.title ? `<br><strong>Project:</strong> ${esc(doc.title)}` : ''}</p>
    <table><thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Amount</th></tr></thead><tbody>${lines}</tbody></table>
    <p style="text-align:right;font-size:18px"><strong>Total ${money(total)}</strong></p>
    ${invoice && doc.jobId ? `<p style="text-align:right">Payments received: ${money(received)}<br><strong>Balance due: ${money(balance)}</strong></p>` : ''}
    <p style="white-space:pre-line">${esc(doc.notes)}</p>`;
  document.body.classList.add('printing-doc');
  const done = () => document.body.classList.remove('printing-doc');
  window.addEventListener('afterprint', done, { once: true });
  setTimeout(() => { window.print(); setTimeout(done, PRINT_CLEANUP_MS); });
}

function acceptEstimate(id) {
  const est = state.docs.find((d) => d.id === id);
  if (!est) return;
  const price = JB.docTotal(est);
  if (!confirm(`Create a job “${est.title || est.number}” for ${money(price)}?`)) return;
  const job = JB.jobFromEstimate(est, JB.todayISO());
  commit({ ...state, jobs: [...state.jobs, job], docs: state.docs.map((d) => (d.id === id ? { ...d, jobId: job.id, status: 'accepted' } : d)) },
    [...changeEntries('job', null, job), logIt('edited', 'estimate', `${est.number} accepted — job “${job.name}” created`)]);
  closeDialog();
  ui.tab = 'jobs'; ui.jobId = job.id; render();
  toast('Job created from the estimate.');
}

function invoiceFromEstimate(id) {
  const est = state.docs.find((d) => d.id === id);
  if (!est) return;
  const inv = JB.invoiceFromEstimate(state, est, JB.todayISO());
  commit({ ...state, docs: [...state.docs, inv] }, [logIt('added', 'invoice', `Invoice ${inv.number} from ${est.number}, ${money(JB.docTotal(inv))}`)]);
  ui.docKind = 'invoice';
  closeDialog();
  toast(`Created ${inv.number}.`);
}

function deleteDoc(id) {
  const doc = state.docs.find((d) => d.id === id);
  if (!doc || !confirm(`Delete ${DOC_NAMES[doc.kind].toLowerCase()} ${doc.number}?`)) return;
  commit({ ...state, docs: state.docs.filter((d) => d.id !== id) }, [logIt('deleted', doc.kind, `${doc.number}, ${money(JB.docTotal(doc))}`)]);
  closeDialog();
}
