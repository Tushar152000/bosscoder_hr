/**
 * Income tax on salary (TDS, new tax regime) — Indian tax year 2026-27 (April 2026 – March 2027).
 *
 * Rates as of Union Budget 2026-27, which left the new-regime slabs, standard deduction and rebate
 * unchanged from 2025-26 (Income-tax Act, 2025 in force from 1 April 2026):
 *   - slabs: nil to ₹4L, then 5 / 10 / 15 / 20 / 25 % in ₹4L steps, 30 % above ₹24L
 *   - standard deduction for salary: ₹75,000
 *   - rebate: no tax when taxable income is ₹12L or less; just above, the tax can't exceed the
 *     income over ₹12L (marginal relief)
 *   - surcharge: 10 % above ₹50L, 15 % above ₹1Cr, 25 % above ₹2Cr (new regime cap), with marginal relief
 *   - health & education cess: 4 % on tax + surcharge
 * Check these each April (and after every Budget) and update this file — nothing else needs to change.
 *
 * How a month's TDS is worked out (spread over the rest of the tax year, as payroll software does):
 *   year's salary = salary already paid this tax year + this month's regular pay + fixed pay × months left after this one
 *   regular TDS   = (tax on that year's salary − TDS already deducted this year) ÷ months left including this one
 *   one-off TDS   = extra tax because of this month's incentive / bonus / referral — taken in full this month
 */

export const TAX_YEAR_LABEL = '2026-27';
export const STANDARD_DEDUCTION = 75_000;
const REBATE_LIMIT = 12_00_000;
const CESS = 0.04;
const SLABS: [upTo: number, rate: number][] = [
  [4_00_000, 0],
  [8_00_000, 0.05],
  [12_00_000, 0.1],
  [16_00_000, 0.15],
  [20_00_000, 0.2],
  [24_00_000, 0.25],
  [Infinity, 0.3],
];
const SURCHARGE: [above: number, rate: number][] = [
  [2_00_00_000, 0.25],
  [1_00_00_000, 0.15],
  [50_00_000, 0.1],
];

function slabTax(income: number): number {
  let tax = 0;
  let from = 0;
  for (const [upTo, rate] of SLABS) {
    if (income <= from) break;
    tax += (Math.min(income, upTo) - from) * rate;
    from = upTo;
  }
  return tax;
}

/** Tax before cess, after the rebate and surcharge (both with marginal relief). */
function taxBeforeCess(income: number): number {
  if (income <= REBATE_LIMIT) return 0;
  const tax = Math.min(slabTax(income), income - REBATE_LIMIT);
  const band = SURCHARGE.find(([above]) => income > above);
  if (!band) return tax;
  const [above, rate] = band;
  const below = SURCHARGE.find(([a]) => above > a)?.[1] ?? 0;
  // Marginal relief: crossing a surcharge threshold can't cost more than the income above it.
  const atThreshold = slabTax(above) * (1 + below);
  return Math.min(tax * (1 + rate), atThreshold + (income - above));
}

/** Total income tax for the year on a taxable income (after the standard deduction), cess included. */
export function annualTax(taxableIncome: number): number {
  const t = Math.max(0, taxableIncome);
  return Math.round(taxBeforeCess(t) * (1 + CESS));
}

/** Tax year a pay month (YYYY-MM) falls in, by its starting calendar year: 2026-12 → 2026, 2027-01 → 2026. */
export function taxYearOf(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return m >= 4 ? y : y - 1;
}

/** Pay months left in the tax year, including this one: December → 4 (Dec, Jan, Feb, Mar). */
export function monthsLeftInTaxYear(month: string): number {
  const m = Number(month.slice(5, 7));
  return m >= 4 ? 12 - m + 4 : 4 - m;
}

export interface TdsInput {
  month: string;
  /** Fixed salary for a full month — what the rest of the year is projected from. */
  fixedPay: number;
  /** This month's regular (taxable) pay: the prorated salary. */
  regularThisMonth: number;
  /** This month's one-off taxable amounts: incentive, bonus/allowance, referral (not reimbursements). */
  oneOffThisMonth: number;
  /** Taxable salary already paid earlier this tax year, and the TDS already deducted from it. */
  salarySoFar: number;
  tdsSoFar: number;
}

export interface TdsBreakdown extends TdsInput {
  monthsLeft: number;
  projectedYear: number;
  taxableYear: number;
  yearTax: number;
  yearTaxWithOneOff: number;
  regularTds: number;
  oneOffTds: number;
  tds: number;
}

export function computeTds(input: TdsInput): TdsBreakdown {
  const monthsLeft = monthsLeftInTaxYear(input.month);
  const projectedYear = input.salarySoFar + input.regularThisMonth + input.fixedPay * (monthsLeft - 1);
  const taxableYear = Math.max(0, projectedYear - STANDARD_DEDUCTION);
  const yearTax = annualTax(taxableYear);
  const yearTaxWithOneOff = annualTax(taxableYear + input.oneOffThisMonth);
  const regularTds = Math.max(0, (yearTax - input.tdsSoFar) / monthsLeft);
  const oneOffTds = Math.max(0, yearTaxWithOneOff - yearTax);
  return {
    ...input,
    monthsLeft,
    projectedYear,
    taxableYear,
    yearTax,
    yearTaxWithOneOff,
    regularTds: Math.round(regularTds),
    oneOffTds,
    tds: Math.round(regularTds + oneOffTds),
  };
}
