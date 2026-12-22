import type { ModelTaxYear } from "../../domain/retirement/model-tax-origin";
import type { PortfolioPolicy } from "../../domain/retirement/premium-portfolio";
import { requireAvd } from "../../domain/retirement/avd-data";
import { monthIndex, shiftMonth, valuationMonths, type Timeline } from "../../domain/retirement/premium-calendar";
import { modelIssue } from "../../domain/retirement/premium-contract";
import { deflatorFor } from "../../domain/retirement/premium-price";
import { euros, outputCents, catalogRatio, applyFactor } from "../../domain/retirement/model-decimal";
import { calculateStressPair, parseCustomerTotalReturn, type CurveRequest } from "../../domain/retirement/premium-series";
import { COMFORT_60, COMFORT_100, publicScenarioProduct, scenarioPortfolio, scenarioReturns, STRESS_EVIDENCE, withoutLifecycle, type StressProfile } from "../../domain/retirement/stress-profiles";
import { capitalModelBasis, type CapitalTerms } from "./capital-development";
import { parseStressLoss } from "./premium-product-configuration";
import type { CustomerPlan } from "./customer-plan-adapter";
import type { BoundFundingEvidence, SelectedFunding } from "./premium-plan-adapter";

export type Model = StressProfile["kind"] | "product-open" | "equity80" | "equity40";
export type Variant = "default" | "free" | "100" | "60" | "20" | "40";
type Mix = typeof COMFORT_100;
export interface StressSettings {
  readonly model: Model;
  readonly variant: Variant;
  readonly crash: string | null;
  readonly loss: string;
  readonly defensive: string;
  readonly equity: number;
  readonly from: number;
  readonly to: number;
  readonly years: number;
  readonly phase2: number;
  readonly phase3: number;
  readonly fund: Mix;
  readonly secured: number;
  readonly compare: boolean;
  readonly comparisons?: readonly StressProfile[];
}

export const START_STRESS_SETTINGS: StressSettings = {
  model: "equity", variant: "default", crash: null, loss: "-40", defensive: "2,50", equity: 100,
  from: 80, to: 20, years: 10, phase2: 50, phase3: 30, fund: COMFORT_60, secured: 80, compare: false,
};

export function chosenScenario(s: StressSettings): StressProfile | null {
  const { model, variant, equity, from, to, years, phase2, phase3, fund, secured } = s;
  switch (model) {
    case "product-open": return null;
    case "equity": case "balanced": return { kind: model };
    case "custom": return { kind: model, equity };
    case "equity80": return { kind: "custom", equity: 80 };
    case "equity40": return { kind: "custom", equity: 40 };
    case "lifecycle": return { kind: model, from, to, years };
    case "basis": return variant === "100" ? { kind: model, before: 100, phase2: 100, phase3: 100 }
      : variant === "free" ? { kind: model, before: equity, phase2, phase3 } : { kind: model, before: equity };
    case "pro": return variant === "free" ? Number.isFinite(equity) ? { kind: model, stabilizedEquity: equity } : null : { kind: model };
    case "garantie": return variant === "default" || variant === "free" && !Number.isFinite(equity) ? null : { kind: model, equity: variant === "free" ? equity : Number(variant) };
    case "ruv-standard": return { kind: model, equity, caps: variant === "default" };
    case "ruv-individuell": return { kind: model, weights: variant === "free" ? fund : variant === "60" ? COMFORT_60 : COMFORT_100 };
    case "ruv-garantie-80": return { kind: model, weights: variant === "free" ? fund : variant === "60" ? COMFORT_60 : COMFORT_100, securedOpening: secured };
  }
}

export function stressCalendar(timeline: Timeline, explicitPayout: string) {
  const payout = explicitPayout || shiftMonth(timeline.valuationEnd, 1);
  const payoutIndex = monthIndex(payout);
  requireAvd(timeline.contributions.kind !== "regular" || monthIndex(timeline.contributions.last) < payoutIndex,
    "STRESS_PAYOUT_BEFORE_SAVINGS_END", "payout");
  const dates: Timeline = { ...timeline, valuationEnd: shiftMonth(payout, -1),
    payoutStart: { month: payout, evidence: "S", version: payout } };
  const months = valuationMonths(dates);
  const preferred = payoutIndex - 60;
  const defaultMonth = preferred >= monthIndex(dates.valuationStart) && preferred < payoutIndex
    ? shiftMonth(payout, -60) : months[Math.floor((months.length - 1) / 2)];
  return { dates, months, defaultMonth };
}

function stressPhases(policy: PortfolioPolicy | null, start: string, payout: string) {
  if (!policy || policy.kind === "fund-only") return [];
  const labels = policy.kind === "caps" ? [[60, "Obergrenze 50 %"], [24, "Obergrenze 30 %"]] as const
    : policy.kind === "step" ? [[policy.months, "Stabilisierung"]] as const
      : policy.reductionMonths < policy.months
        ? [[policy.months, "Schrittweise Umschichtung"], [policy.months - policy.reductionMonths, "Schlussphase"]] as const
        : [[policy.months, "Schrittweise Umschichtung"]] as const;
  const payoutIndex = monthIndex(payout), first = monthIndex(start);
  const clipped = new Map(labels.map(([offset, label]) => [Math.max(0, payoutIndex - offset - first), label]));
  return [...clipped].map(([offset, label]) => ({ from: shiftMonth(start, offset), label }));
}

export function lossBps(text: string) {
  const value = text.trim().replace(/^−/, "-");
  return parseStressLoss(value.startsWith("-") ? value : "-" + value);
}

export function projectStress(args: { plan: CustomerPlan; caseId: string; terms: CapitalTerms; timeline: Timeline;
  explicitPayout: string; selection: SelectedFunding | null; fundingEvidence: BoundFundingEvidence | null;
  fundingOpen: boolean; taxYears?: readonly ModelTaxYear[]; scenario: StressProfile; defensiveReturn: string; crashMonth: string | null;
  marketLoss: string; compare: boolean; existingContract: boolean; now: string }) {
  try {
    const { plan, caseId, terms, timeline, explicitPayout, selection, fundingEvidence, fundingOpen, now } = args;
    const { dates, months, defaultMonth } = stressCalendar(timeline, explicitPayout);
    const { savings, ownIssue, reservation, perspective } = capitalModelBasis(
      plan, caseId, terms, timeline, selection, fundingEvidence, now, dates.valuationEnd, args.taxYears);
    requireAvd(!ownIssue, ownIssue ?? "OWN_PAYMENT_INVALID", "ownPayments");
    const inputs = { ...savings, timeline: { ...savings.timeline, payoutStart: dates.payoutStart }, profiles: [] };
    const month = args.crashMonth ?? defaultMonth;
    requireAvd(months.includes(month), "INVALID_STRESS_EVENT", "stress");
    const stress = { id: "A4.2-once", month, lossBps: lossBps(args.marketLoss), evidence: STRESS_EVIDENCE };
    const run = (scenario: StressProfile) => {
      const { profile, product } = scenarioPortfolio(scenario, dates.valuationStart);
      const returns = product ? scenarioReturns(product, 0, 0)
        : scenarioReturns(null, parseCustomerTotalReturn(terms.netReturn),
          scenario.kind === "equity" ? 0 : parseCustomerTotalReturn(args.defensiveReturn));
      const request: CurveRequest = { id: "A4.2", scenarioVersion: STRESS_EVIDENCE.version, returnEvidence: STRESS_EVIDENCE,
        valueBasis: terms.valueBasis, perspective, contractId: null,
        model: { mode: "SCENARIO_PORTFOLIO", profile, product, returns, stress } };
      return { ...calculateStressPair(inputs, request, reservation, null), product, policy: profile.policy };
    };
    const main = run(args.scenario);
    if (main.base.status === "O") return main.base;
    if (main.stress.status === "O") return main.stress;
    const { base, stress: stressed } = main;
    const alternate = args.compare ? withoutLifecycle(args.scenario) : null;
    const compare = alternate ? run(alternate) : null;
    const productTerms = main.product ? publicScenarioProduct(main.product) : null;
    const fundingIssue = stressed.value.fundingIssues[0]?.reason ?? (fundingOpen && !savings.funding ? "FUNDING_SELECTION_OPEN" : null);
    const rate = productTerms?.guaranteeRate ?? null;
    let guaranteeCents: number | null = null;
    // A starting balance is a market value, so it cannot establish prior contributions.
    if (rate !== null && inputs.openingCents === 0 && !args.existingContract && !fundingIssue && stressed.value.complete) {
      const payments = [...stressed.value.ownPaymentEvents.filter(item => item.kind !== "tax_reinvestment"), ...stressed.value.grantEvents];
      const total = euros(payments.reduce((sum, item) => sum + item.cents, 0));
      const guaranteed = rate === 1 ? total : applyFactor(total, catalogRatio(rate, "A4.2 guarantee"));
      guaranteeCents = outputCents(reservation ? deflatorFor(reservation)(guaranteed, dates.payoutStart!.month) : guaranteed, "guarantee");
    }
    const opening = reservation ? outputCents(deflatorFor(reservation)(euros(inputs.openingCents), dates.valuationStart), "opening")
      : inputs.openingCents;
    return { status: "computed" as const, base: base.value, stressed: stressed.value, month, stress, fundingIssue, opening,
      compare, phases: stressPhases(main.policy, dates.valuationStart, dates.payoutStart!.month),
      costBps: productTerms?.costBps ?? null, guarantee: rate === null ? null : { rate, cents: guaranteeCents },
      payout: dates.payoutStart!.month, endDifferenceCents: main.endDifferenceCents };
  } catch (error) {
    return modelIssue(error);
  }
}
