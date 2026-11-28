/* Built-in federal tax figures used by the Tax planner. Dollar amounts (not cents).
 * Last checked 2026-11-28. These are estimates for planning; confirm against irs.gov before relying on them.
 * To refresh them, upload a newer rules file on the Tax planner page (same format as this one). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JB_TAX_RULES_BUILTIN = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  return {
    version: 1,
    updated: '2026-11-28',
    years: {
      2026: {
        standardDeduction: { single: 16100, mfj: 32200 },
        brackets: {
          single: [[12400, 0.10], [50400, 0.12], [105700, 0.22], [201775, 0.24], [256225, 0.32], [640600, 0.35], [null, 0.37]],
          mfj: [[24800, 0.10], [100800, 0.12], [211400, 0.22], [403550, 0.24], [512450, 0.32], [768700, 0.35], [null, 0.37]],
        },
        seTax: {
          netEarningsFactor: 0.9235, ssRate: 0.124, medicareRate: 0.029, ssWageBase: 184500,
          addlMedicareRate: 0.009, addlMedicareThreshold: { single: 200000, mfj: 250000 },
        },
        qbi: { rate: 0.2, threshold: { single: 201750, mfj: 403500 } },
        mileage: {
          rates: [{ from: '2026-01-01', cents: 72.5 }, { from: '2026-07-01', cents: 76 }],
          note: '72.5¢ per mile for Jan–Jun 2026. The IRS announced an increase from July 1, 2026 (reported as 76¢) — confirm the current rate on irs.gov.',
        },
        form1099Threshold: 2000,
        deMinimis: 2500,
        mealsDeductiblePct: 50,
        section179Limit: 2560000,
        estimatedDueDates: ['2026-04-15', '2026-06-15', '2026-09-15', '2027-01-15'],
        verify: ['The QBI income thresholds and the July 2026 mileage change came from secondary sources. Confirm both on irs.gov.'],
        sources: [
          { label: 'IRS Rev. Proc. 2025-32 — 2026 inflation adjustments', url: 'https://www.irs.gov/pub/irs-drop/rp-25-32.pdf' },
          { label: 'IRS — 2026 standard mileage rates', url: 'https://www.irs.gov/forms-pubs/the-standard-mileage-rates-and-maximum-automobile-fair-market-values-have-been-updated-for-2026' },
          { label: 'IRS Form 1040-ES (2026) — estimated tax dates', url: 'https://www.irs.gov/pub/irs-pdf/f1040es.pdf' },
        ],
      },
      2025: {
        standardDeduction: { single: 15750, mfj: 31500 },
        brackets: {
          single: [[11925, 0.10], [48475, 0.12], [103350, 0.22], [197300, 0.24], [250525, 0.32], [626350, 0.35], [null, 0.37]],
          mfj: [[23850, 0.10], [96950, 0.12], [206700, 0.22], [394600, 0.24], [501050, 0.32], [751600, 0.35], [null, 0.37]],
        },
        seTax: {
          netEarningsFactor: 0.9235, ssRate: 0.124, medicareRate: 0.029, ssWageBase: 176100,
          addlMedicareRate: 0.009, addlMedicareThreshold: { single: 200000, mfj: 250000 },
        },
        qbi: { rate: 0.2, threshold: { single: 197300, mfj: 394600 } },
        mileage: { rates: [{ from: '2025-01-01', cents: 70 }], note: '70¢ per mile for 2025.' },
        form1099Threshold: 600,
        deMinimis: 2500,
        mealsDeductiblePct: 50,
        section179Limit: 2500000,
        estimatedDueDates: ['2025-04-15', '2025-06-16', '2025-09-15', '2026-01-15'],
        verify: ['The 2025 figures were entered from memory of IRS guidance. Confirm them on irs.gov before relying on them.'],
        sources: [
          { label: 'IRS Rev. Proc. 2024-40 — 2025 inflation adjustments', url: 'https://irs.gov/pub/irs-drop/rp-24-40.pdf' },
          { label: 'IRS — Working Families Tax Cuts (2025 law changes)', url: 'https://www.irs.gov/newsroom/working-families-tax-cuts-individuals-and-workers' },
        ],
      },
    },
  };
});
