import { monthIndex } from "../../domain/retirement/premium-calendar";
import type { Timeline } from "../../domain/retirement/premium-calendar";
import type { Cashflow } from "../../domain/retirement/premium-contract";
import { parseEuroCents } from "./direct-grant-adapter";
import { fundingCheck, modeledFunding, type RetirementAnswers } from "./funding-check";

export type SavingsFundingYear = ReturnType<typeof savingsFundingYears>[number];

export function savingsFundingYears(timeline: Timeline, payments: readonly Cashflow[], answers: RetirementAnswers,
  birthYear: string, birthMonth: string, childEndYears: Readonly<Record<number, string>>) {
  if (timeline.contributions.kind !== "regular") return [];
  const { first, last } = timeline.contributions;
  const firstYear = Number(first.slice(0, 4));
  const lastYear = Number(last.slice(0, 4));
  const annual = new Map<number, bigint>();
  for (const payment of payments) {
    const year = Math.floor(monthIndex(payment.month) / 12);
    annual.set(year, (annual.get(year) ?? 0n) + BigInt(payment.cents));
  }
  const partner = parseEuroCents(answers.partnerContribution);
  let bonusUsed = answers.priorBonus === "yes";
  return Array.from({ length: lastYear - firstYear + 1 }, (_, index) => {
    const year = firstYear + index;
    const yearText = String(year).padStart(4, "0");
    const own = Number(annual.get(year) ?? 0n);
    const yearlyAnswers: RetirementAnswers = { ...answers, year: yearText, priorBonus: bonusUsed ? "yes" : answers.priorBonus,
      birthdayAfterJanuaryFirst: answers.birthdayAfterJanuaryFirst || (Number(birthMonth) > 1 ? "yes" : "") };
    const check = fundingCheck(yearlyAnswers, birthYear, yearText, year > 2028 ? "2028" : yearText);
    const childEndErrors = new Map<number, string>();
    const childIds = Array.from({ length: check.childCount ?? 0 }, (_, child) => child + 1).filter(child => {
      const end = childEndYears[child];
      if (!end) return year === firstYear;
      if (!/^\d{4}$/.test(end)) childEndErrors.set(child, "Bitte ein vierstelliges Jahr eingeben oder das Feld leeren.");
      else if (Number(end) < firstYear) childEndErrors.set(child,
        `Die Kinderzulage ist für ${firstYear} angegeben. Das letzte Kindergeldjahr muss ${firstYear} oder später sein.`);
      else return year <= Number(end);
      return false;
    });
    const candidateCount = childIds.length + childEndErrors.size;
    const estimate = Number.isSafeInteger(own)
      ? modeledFunding({ ...check, childCount: check.childCount === null ? null : candidateCount }, own, partner) : null;
    const amounts = estimate && childEndErrors.size > 0 && estimate.child !== 0 ? { ...estimate, child: null, total: null } : estimate;
    const knownChildCents = estimate?.child && childEndErrors.size > 0
      ? estimate.child / candidateCount * childIds.length : estimate?.child ?? null;
    bonusUsed ||= Boolean(amounts?.bonus);
    return { year, month: year === lastYear ? last : `${yearText}-12`, own: Number.isSafeInteger(own) ? own : null,
      check, childIds, childEndErrors, knownChildCents, amounts };
  });
}

/** Linear estimate for individual assessment under § 10a EStG 2027/2028. */
export function additionalTaxRelief(year: SavingsFundingYear, rateText: string) {
  const { own, amounts, check } = year;
  const rateBps = parseEuroCents(rateText);
  if (!check.rule || year.year > 2028 || check.status !== "direct" || own === null
    || amounts?.base == null || amounts.child === null || rateBps === null || rateBps > 10000) return null;
  // The one-time bonus is disregarded both for the deduction and for the comparison.
  const regularGrant = amounts.base + amounts.child;
  const deduction = Math.min(own, 180000) + regularGrant;
  const gross = Math.round(deduction * rateBps / 10000);
  return Math.max(0, gross - regularGrant);
}
