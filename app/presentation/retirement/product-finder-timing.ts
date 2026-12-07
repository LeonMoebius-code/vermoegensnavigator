import { AvdError } from "../../domain/retirement/avd-data";
import { monthIndex, regularEnd, shiftMonth, valuationMonths } from "../../domain/retirement/premium-calendar";
import { parseEuroCents } from "./direct-grant-adapter";
import { customerPayments, editCustomerCapital, type CustomerPlan } from "./customer-plan-adapter";
import { endAgeBasis, resolvePremiumTimeline, type TimelineDraft } from "./premium-timeline";

export type MonthRange = readonly [earliest: string, latest: string];
export type FinderContext = {
  start?: string;
  existingContract?: boolean;
  payout?: string | MonthRange;
  payoutSource?: "explicit" | "model";
  timingIssue?: string;
  birth?: MonthRange;
  payoutAge?: number;
  firstYearContribution?: number;
  fullContributionYear?: boolean;
};

export function finderTiming(plan: CustomerPlan, timing: TimelineDraft, existingContract: boolean): FinderContext {
  const birthBasis = endAgeBasis(plan, timing);
  const birthYear = plan.birthYear;
  const knownBirthday = birthYear + "-" + String(birthBasis.birthMonth).padStart(2, "0");
  const birth = /^\d{4}$/.test(birthYear) && birthYear >= "0100" && birthYear <= plan.capital.start.slice(0, 4)
    && (birthBasis.birthMonth === null || Number.isInteger(birthBasis.birthMonth) && birthBasis.birthMonth >= 1 && birthBasis.birthMonth <= 12)
    ? birthBasis.birthMonth === null || timing.birthMonthAssumed ? [birthYear + "-01", birthYear + "-12"] as const
      : [knownBirthday, knownBirthday] as const
    : undefined;
  const opening = parseEuroCents(plan.capital.initial);
  const existing = existingContract || (opening !== null && opening > 0) || timing.mode === "holdings_only";
  const contract: Pick<FinderContext, "start" | "existingContract" | "birth"> = { start: undefined, existingContract: existing, birth };
  try {
    monthIndex(plan.capital.start);
    if (!existing && opening === 0) contract.start = plan.capital.start;
    const { start } = contract;
    const explicit = timing.payoutMonth;
    if (explicit) monthIndex(explicit);
    if (explicit && explicit < plan.capital.start) {
      return { ...contract, timingIssue: "Der eingegebene Auszahlbeginn liegt vor dem Beginn des Modellzeitraums." };
    }
    const ageEnd = timing.mode === "end_age" ? regularEnd(birthBasis, timing.override) : null;
    if (ageEnd?.status === "Konflikt_ungelöst") {
      return { ...contract, timingIssue: "Der geänderte Spar-Endmonat muss bestätigt werden." };
    }
    if (ageEnd?.status === "offen") {
      // The A2 month stays open. Validate both possible limits with the same timeline
      // contract before using the bounded age-based interval for A3.
      const year = String(ageEnd.year).padStart(4, "0");
      const range = [year + "-01", year + "-12"] as const;
      const earliest = resolvePremiumTimeline(plan, { ...timing, birthMonth: "1", payoutMonth: "" }, null);
      const latest = resolvePremiumTimeline(plan, { ...timing, birthMonth: "12", payoutMonth: "" }, null);
      valuationMonths(earliest);
      valuationMonths(latest);
      const last = earliest.contributions.kind === "regular" ? earliest.contributions.last : null;
      const sharedYear = start && last && last >= start.slice(0, 4) + "-12"
        && (!explicit || explicit > start.slice(0, 4) + "-12");
      const payments = sharedYear ? customerPayments(editCustomerCapital(plan, { ...plan.capital, end: last })) : null;
      return { ...contract, payout: explicit || range, payoutSource: explicit ? "explicit" : "model",
        payoutAge: explicit ? undefined : birthBasis.endAge, fullContributionYear: Boolean(sharedYear && start.endsWith("-01")),
        firstYearContribution: payments?.status === "valid" ? payments.total : undefined };
    }
    const timeline = resolvePremiumTimeline(plan, timing, null);
    valuationMonths(timeline);
    const regular = timeline.contributions.kind === "regular" ? timeline.contributions : null;
    if (explicit && regular && explicit <= regular.last && (timing.directEnd || ageEnd?.status === "direkt_übersteuert")) {
      return { ...contract, timingIssue: "Der eingetragene Auszahlbeginn überschneidet sich mit dem festgelegten letzten Sparmonat." };
    }
    const payout = timeline.payoutStart?.month ?? (regular ? shiftMonth(regular.last, 1) : undefined);
    const fullContributionYear = Boolean(start?.endsWith("-01") && regular && regular.last >= start.slice(0, 4) + "-12"
      && (!payout || payout >= shiftMonth(start, 12)));
    const paysIntoPayout = Boolean(explicit && regular && explicit <= regular.last && explicit.slice(0, 4) === regular.first.slice(0, 4));
    const payments = regular && !paysIntoPayout ? customerPayments(editCustomerCapital(plan, { ...plan.capital, start: regular.first, end: regular.last })) : null;
    return { ...contract, payout, payoutSource: explicit ? "explicit" : payout ? "model" : undefined,
      payoutAge: !explicit && ageEnd?.status === "abgeleitet" ? birthBasis.endAge : undefined,
      firstYearContribution: start && payments?.status === "valid" ? payments.total : undefined, fullContributionYear };
  } catch (error) {
    if (!(error instanceof AvdError)) throw error;
    return { ...contract, timingIssue: timing.payoutMonth && error.code === "INVALID_MONTH"
      ? "Der eingegebene Auszahlbeginn ist ungültig."
      : "Der Zahlungs- oder Bewertungszeitraum ist offen. Bitte prüfen Sie die Termine." };
  }
}
