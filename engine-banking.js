/* Job Books engine, part 2: bank files, matching, autofill suggestions and repeating entries.
 * Pure functions; money is integer cents. Needs engine.js loaded first. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.JobBooks = Object.assign(root.JobBooks, factory(root.JobBooks));
})(typeof self !== 'undefined' ? self : this, function (core) {
  'use strict';

  const DEFAULT_MATCH_DAYS = 5;
  const MAX_DUE_PER_RULE = 36;
  const MS_PER_DAY = 86400000;
  const MIN_LOOSE_MATCH = 4;
  const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };

  const cellText = (v) => (v == null ? '' : String(v).trim());

  // ---------- bank files ----------

  function ofxDate(text) {
    const m = String(text).match(/^(\d{4})(\d{2})(\d{2})/);
    return m ? core.parseDate(`${m[1]}-${m[2]}-${m[3]}`) : null;
  }

  // Reads OFX / QFX / QBO files (the formats banks and Quicken use).
  function parseOFX(text) {
    const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (e) => ENTITIES[e]);
    const tag = (block, name) => {
      const m = block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i'));
      return m ? decode(m[1].trim()) : '';
    };
    return String(text).split(/<STMTTRN>/i).slice(1).map((block) => {
      const name = tag(block, 'NAME') || tag(block, 'PAYEE');
      const memo = tag(block, 'MEMO');
      return { id: tag(block, 'FITID'), date: ofxDate(tag(block, 'DTPOSTED')), cents: core.parseMoney(tag(block, 'TRNAMT')), desc: name || memo, memo: name ? memo : '' };
    }).filter((t) => t.date && t.cents != null && t.cents !== 0);
  }

  const BANK_GUESS = [
    ['date', /date|posted|when/i], ['debit', /debit|withdraw|paid out|money out/i], ['credit', /credit|deposit|paid in|money in/i],
    ['amount', /amount|total/i], ['desc', /desc|memo|payee|merchant|name|detail|narrative/i],
  ];

  function guessBankMapping(headers) {
    const used = new Set();
    const map = {};
    BANK_GUESS.forEach(([field, pattern]) => {
      const idx = headers.findIndex((h, i) => !used.has(i) && pattern.test(cellText(h)));
      map[field] = idx;
      if (idx >= 0) used.add(idx);
    });
    if (map.amount >= 0) { map.debit = -1; map.credit = -1; }
    return map;
  }

  // Turns spreadsheet rows into bank transactions. `flip` swaps money in/out (credit-card files list charges as positive).
  function rowsToBankTxns(rows, map, options) {
    const sign = options && options.flip ? -1 : 1;
    const get = (row, field) => (map[field] >= 0 ? row[map[field]] : '');
    const txns = [];
    const skipped = [];
    rows.forEach((row, i) => {
      if (!row || row.every((c) => !cellText(c))) return;
      const date = core.parseDate(get(row, 'date'));
      let cents;
      if (map.amount >= 0) cents = core.parseMoney(get(row, 'amount'));
      else {
        const out = Math.abs(core.parseMoney(get(row, 'debit')) || 0);
        const into = Math.abs(core.parseMoney(get(row, 'credit')) || 0);
        cents = into - out;
      }
      if (!date) skipped.push({ row: i + 1, reason: 'No valid date' });
      else if (cents == null || cents === 0) skipped.push({ row: i + 1, reason: 'No amount' });
      else txns.push({ id: '', date, cents: cents * sign, desc: cellText(get(row, 'desc')) || '(no description)', memo: '' });
    });
    return { txns, skipped };
  }

  // ---------- autofill ----------

  const normalize = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

  // Suggests category and job for a description, learning from past expenses.
  function suggestFor(state, text) {
    const key = normalize(text);
    if (!key) return null;
    const past = state.costs.filter((c) => c.kind === 'expense' && c.desc).sort((a, b) => b.date.localeCompare(a.date));
    const first = key.split(' ')[0];
    const tiers = [
      (d) => d === key,
      (d) => d.length >= MIN_LOOSE_MATCH && key.length >= MIN_LOOSE_MATCH && (key.includes(d) || d.includes(key)),
      (d) => first.length >= MIN_LOOSE_MATCH && d.split(' ')[0] === first,
    ];
    for (const test of tiers) {
      const hit = past.find((c) => test(normalize(c.desc)));
      if (hit) {
        // Only carry over "match by date" or "general"; a specific job usually changes between purchases.
        const assign = hit.assign === 'general' ? 'general' : 'auto';
        return { known: true, desc: hit.desc, category: hit.category, assign, amount: hit.amount };
      }
    }
    const category = core.guessCategory(text);
    return { known: false, desc: text, category, assign: core.defaultAssign(category), amount: 0 };
  }

  // ---------- matching bank lines to entries already in the books ----------

  function dayDiff(a, b) {
    return Math.abs((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / MS_PER_DAY);
  }

  // For each transaction, finds the existing entry with the same amount within a few days (each entry is used once).
  function matchBank(state, txns, windowDays) {
    const window = windowDays == null ? DEFAULT_MATCH_DAYS : windowDays;
    const pool = [
      ...state.costs.map((e) => ({ kind: 'cost', e, cents: -e.amount })),
      ...state.payments.map((e) => ({ kind: 'payment', e, cents: e.amount })),
    ];
    const used = new Set();
    return txns.map((t) => {
      const hit = pool.filter((p) => !used.has(p.e.id) && p.cents === t.cents && dayDiff(p.e.date, t.date) <= window)
        .sort((a, b) => dayDiff(a.e.date, t.date) - dayDiff(b.e.date, t.date))[0];
      if (!hit) return null;
      used.add(hit.e.id);
      return { kind: hit.kind, id: hit.e.id, cleared: hit.e.cleared };
    });
  }

  // Entries dated inside the file's date range that the bank file does not show — worth a second look.
  function unmatchedEntries(state, txns, matches) {
    if (!txns.length) return [];
    const dates = txns.map((t) => t.date).sort();
    const [from, to] = [dates[0], dates[dates.length - 1]];
    const matched = new Set(matches.filter(Boolean).map((m) => m.id));
    const inside = (e) => e.date >= from && e.date <= to && !e.cleared && !matched.has(e.id);
    return [
      ...state.costs.filter(inside).map((entry) => ({ kind: 'cost', entry })),
      ...state.payments.filter(inside).map((entry) => ({ kind: 'payment', entry })),
    ].sort((a, b) => a.entry.date.localeCompare(b.entry.date));
  }

  // ---------- repeating entries ----------

  const EVERY = { week: 'Every week', biweekly: 'Every 2 weeks', month: 'Every month', quarter: 'Every 3 months', year: 'Every year' };
  const MONTHS_PER = { month: 1, quarter: 3, year: 12 };

  function pad(n) { return String(n).padStart(2, '0'); }

  // The date of the k-th occurrence, counted from the first date (so a "31st" never drifts to the 28th).
  function occurrence(anchor, every, k) {
    const [y, m, d] = anchor.split('-').map(Number);
    if (every === 'week' || every === 'biweekly') {
      const dt = new Date(Date.UTC(y, m - 1, d + k * (every === 'week' ? 7 : 14)));
      return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
    }
    const total = m - 1 + k * MONTHS_PER[every];
    const ny = y + Math.floor(total / 12);
    const nm = total % 12;
    const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
    return `${ny}-${pad(nm + 1)}-${pad(Math.min(d, lastDay))}`;
  }

  function cleanRule(r) {
    const category = core.CATEGORIES.includes(r.category) ? r.category : 'Other';
    return {
      id: String(r.id || core.makeId()),
      kind: r.kind === 'payroll' ? 'payroll' : 'expense',
      desc: String(r.desc || '').trim(),
      who: String(r.who || '').trim(),
      amount: Number.isInteger(r.amount) ? r.amount : 0,
      category: r.kind === 'payroll' ? 'Payroll' : category,
      assign: String(r.assign || 'auto'),
      every: EVERY[r.every] ? r.every : 'month',
      anchor: core.parseDate(r.anchor) || '',
      n: Number.isInteger(r.n) && r.n >= 0 ? r.n : 0,
      end: core.parseDate(r.end) || '',
    };
  }

  core.EXTRA_STATE.recurring = { empty: () => [], clean: (list) => list.map(cleanRule).filter((r) => r.anchor && r.amount !== 0) };

  function nextDate(rule) { return occurrence(rule.anchor, rule.every, rule.n); }

  // Rules with dates that have come due, with every missed date (so catching up after a holiday works).
  function dueRecurring(state, today) {
    return state.recurring.map((rule) => {
      const dates = [];
      for (let k = rule.n; dates.length < MAX_DUE_PER_RULE; k++) {
        const date = occurrence(rule.anchor, rule.every, k);
        if (date > today || (rule.end && date > rule.end)) break;
        dates.push(date);
      }
      return { rule, dates };
    }).filter((d) => d.dates.length);
  }

  function costFromRule(rule, date) {
    return {
      id: core.makeId(), kind: rule.kind, date, desc: rule.desc, who: rule.who, amount: rule.amount,
      category: rule.category, assign: rule.assign, splits: [], cleared: false, photos: [],
    };
  }

  return {
    parseOFX, guessBankMapping, rowsToBankTxns, suggestFor, matchBank, unmatchedEntries,
    EVERY, occurrence, nextDate, dueRecurring, costFromRule,
  };
});
