import { monthIndex } from "./premium-calendar";

export const PAYOUT_TAX_REFERENCE = { id: "ESt-DE-2026-v1", year: 2026, lawAsOf: "16.12.2026" } as const;

export const isCents = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);
export const isAmount = (value: unknown): value is number => isCents(value) && value >= 0;
export const isBps = (value: unknown): value is number => isAmount(value) && value <= 10000;

/** Round a signed product/quotient to cents, breaking ties towards the even cent. */
export function centsShare(cents: number, numerator: number, denominator: number) {
  const product = BigInt(Math.abs(cents)) * BigInt(numerator);
  const divisor = BigInt(denominator);
  const quotient = product / divisor;
  const twiceRemainder = 2n * (product % divisor);
  const roundUp = twiceRemainder > divisor || twiceRemainder === divisor && quotient % 2n !== 0n;
  return Math.sign(cents) * Number(quotient + (roundUp ? 1n : 0n)) || 0;
}

export type Assessment = "single" | "joint";

/** §32a EStG 2026. Integer form of the statutory formulas, with both euro floors. */
export function incomeTax2026(taxableCents: number, assessment: Assessment) {
  return tariffFraction(taxableCents, assessment, 1);
}

function tariffFraction(taxableCents: number, assessment: Assessment, fraction: number) {
  const factor = assessment === "joint" ? 2n : 1n;
  const x = BigInt(taxableCents) / (100n * factor * BigInt(fraction));
  let tax: bigint;
  if (x <= 12348n) tax = 0n;
  else if (x <= 17799n) {
    const y = x - 12348n;
    tax = (91451n * y + 140000n * 10000n) * y / 10000000000n;
  } else if (x <= 69878n) {
    const z = x - 17799n;
    tax = ((17310n * z + 239700n * 10000n) * z + 103487n * 100000000n) / 10000000000n;
  } else if (x <= 277825n) tax = (42n * x - 1113563n) / 100n;
  else tax = (45n * x - 1947038n) / 100n;
  return Number(tax * factor * 100n);
}

/** §34(1) EStG. Pass only the qualifying taxable amount after allocable deductions. */
export function oneFifthTax2026(ordinaryCents: number, extraordinaryCents: number, assessment: Assessment) {
  const total = ordinaryCents + extraordinaryCents;
  if (ordinaryCents < 0 && total > 0) return 5 * tariffFraction(total, assessment, 5);
  const ordinaryTax = incomeTax2026(ordinaryCents, assessment);
  const fifthTax = tariffFraction(ordinaryCents * 5 + extraordinaryCents, assessment, 5);
  return ordinaryTax + 5 * (fifthTax - ordinaryTax);
}

export function solidarity2026(incomeTaxCents: number, assessment: Assessment) {
  const threshold = assessment === "joint" ? 4070000 : 2035000;
  if (incomeTaxCents <= threshold) return 0;
  const tax = BigInt(incomeTaxCents);
  return Number([tax * 55n, (tax - BigInt(threshold)) * 119n].reduce((a, b) => a < b ? a : b) / 1000n);
}

export function remainingPensionAllowance(taxableCents: number, residualCents: number) {
  return Math.max(0, Math.min(10200, residualCents, taxableCents));
}

/** §22 Nr. 1 Satz 3 a bb EStG. Age at commencement of a one-life annuity. */
const annuityAgeBands = [
  [1, 59], [3, 58], [5, 57], [8, 56], [10, 55], [12, 54], [14, 53], [16, 52], [18, 51], [20, 50],
  [22, 49], [24, 48], [26, 47], [27, 46], [29, 45], [31, 44], [32, 43], [34, 42], [35, 41], [36, 40],
  [38, 39], [40, 38], [41, 37], [42, 36], [44, 35], [45, 34], [47, 33], [48, 32], [49, 31], [50, 30],
  [52, 29], [53, 28], [55, 27], [56, 26], [57, 25], [58, 24], [59, 23], [61, 22], [62, 21], [63, 20],
  [64, 19], [66, 18], [67, 17], [68, 16], [70, 15], [71, 14], [73, 13], [74, 12], [75, 11], [77, 10],
  [79, 9], [80, 8], [82, 7], [84, 6], [87, 5], [91, 4], [93, 3], [96, 2], [Infinity, 1],
];

export function annuityTaxBps(startAge: number | null) {
  if (!isAmount(startAge) || startAge > 120) return null;
  return annuityAgeBands.find(([upper]) => startAge <= upper)![1] * 100;
}

type DateBounds = { first: string; last: string };
function dateBounds(value: string): DateBounds | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?$/.test(value) || value < "0100") return null;
  const lastDay = new Date(Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)), 0)).getUTCDate();
  if (value.length === 10) return Number(value.slice(8)) <= lastDay ? { first: value, last: value } : null;
  return { first: value + "-01", last: value + "-" + lastDay };
}

function anniversary(date: string, years: number, birthday = false) {
  const year = String(Number(date.slice(0, 4)) + years).padStart(4, "0");
  const monthDay = date.slice(4);
  // §§187–188 BGB: end of term on 28 February, completed age from 1 March.
  const day = monthDay === "-02-29" && !dateBounds(year + monthDay)
    ? birthday ? "-03-01" : "-02-28" : monthDay;
  return year + day;
}

export type HoldingPeriod = { taxStart: string; birth: string; context: "new" | "verified-legacy" };

/** A full or half basis is returned only when all dates within the supplied precision agree. */
export function differenceTaxBps(payment: string, basis: HoldingPeriod | null) {
  if (!basis) return null;
  const paid = dateBounds(payment), start = dateBounds(basis.taxStart), birth = dateBounds(basis.birth);
  if (!paid || !start || start.last > paid.last) return null;
  if (basis.context === "new" && start.first < "2027-01-01") return null;
  const age = start.last < "2012-01-01" ? 60 : 62;
  if (paid.last <= anniversary(start.first, 12)) return 10000;
  if (!birth || birth.last >= start.first) return null;
  if (paid.last < anniversary(birth.first, age, true)) return 10000;
  if (paid.first > anniversary(start.last, 12) && paid.first >= anniversary(birth.last, age, true)) return 5000;
  return null;
}

export function consumePayoutContributions(paidCents: number, valueCents: number | null, remainingCents: number, final: boolean) {
  if (!isAmount(paidCents) || paidCents === 0 || !isAmount(remainingCents)
    || !isAmount(valueCents) || valueCents < paidCents || final && valueCents !== paidCents) return null;
  const usedCents = final ? remainingCents : remainingCents >= valueCents
    ? paidCents : centsShare(remainingCents, paidCents, valueCents);
  return { usedCents, differenceCents: paidCents - usedCents, remainingCents: remainingCents - usedCents };
}

export function annuityModelMonths(start: string, year: number) {
  const first = monthIndex(start);
  const offset = Math.max(0, first - year * 12);
  return offset < 12 ? Array.from({ length: 12 - offset }, (_, i) =>
    `${String(year).padStart(4, "0")}-${String(offset + i + 1).padStart(2, "0")}`) : [];
}
