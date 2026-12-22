import type { ModelTaxYear } from "../../domain/retirement/model-tax-origin";
import { AvdError } from "../../domain/retirement/avd-data";
import { euros, signedOutputCents } from "../../domain/retirement/model-decimal";
import { open, type FundingPerspective } from "../../domain/retirement/premium-contract";
import { BERLIN_CALENDAR, DEFAULT_INFLATION, deflatorFor, reservePrice } from "../../domain/retirement/premium-price";
import { calculateCurve, CUSTOMER_RETURN, parseCustomerTotalReturn } from "../../domain/retirement/premium-series";
import type { CustomerPlan } from "./customer-plan-adapter";
import { premiumPaymentInputs, premiumPriceTerms, type BoundFundingEvidence, type PremiumTerms, type SelectedFunding } from "./premium-plan-adapter";
import type { Timeline } from "../../domain/retirement/premium-calendar";

export type CapitalTerms = {
  readonly netReturn: string;
  readonly scenarios: boolean;
} & Pick<PremiumTerms, "valueBasis" | "inflation" | "inflationText" | "compareWithout">;

export const DEFAULT_CAPITAL_TERMS: CapitalTerms = Object.freeze({
  netReturn: "6,00", valueBasis: "nominal", inflation: DEFAULT_INFLATION.bps, scenarios: false, compareWithout: false,
});

type Curve = Extract<ReturnType<typeof calculateCurve>, { status: "computed" }>["value"];

export function annualCapital(curve: Curve) {
  const opening = curve.price
    ? signedOutputCents(deflatorFor(curve.price)(euros(curve.openingCents), curve.rows[0].month), curve.rows[0].month)
    : curve.openingCents;
  const start = { month: curve.rows[0].month, opening, own: 0, grants: 0, balance: opening, growth: 0 };
  return [start, ...curve.rows.flatMap((row, i) => {
    if (row.month.slice(5) !== "12" && i !== curve.rows.length - 1) return [];
    const balance = row.balance.status === "computed" ? row.balance.cents : null;
    const paid = euros(opening) + euros(row.ownCents) + euros(row.grantCents);
    const growth = balance === null ? null : signedOutputCents(euros(balance) - paid, row.month);
    return [{ month: row.month, opening, own: row.ownCents, grants: row.grantCents, balance, growth }];
  })];
}

export function capitalModelBasis(plan: CustomerPlan, caseId: string, terms: CapitalTerms, timeline: Timeline,
  selection: SelectedFunding | null, fundingEvidence: BoundFundingEvidence | null, now: string, valuationEnd?: string, taxYears: readonly ModelTaxYear[] = []) {
  const { savings, ownIssue, historicalOnly } = premiumPaymentInputs(plan, caseId, selection, timeline, fundingEvidence, valuationEnd);
  const { price, inflation } = premiumPriceTerms(terms);
  const reservation = terms.valueBasis === "real" ? reservePrice(price, BERLIN_CALENDAR, now, inflation) : null;
  const perspective: FundingPerspective = historicalOnly ? "NUR_BELEGTE_HISTORIE"
    : savings.funding ? "BEDINGT_KOMBINIERT" : "OHNE_ZULAGEN";
  return { savings: { ...savings, modelTaxYears: taxYears }, ownIssue, reservation, perspective };
}

export function capitalModelCurves(plan: CustomerPlan, caseId: string, terms: CapitalTerms, timeline: Timeline,
  selection: SelectedFunding | null, fundingEvidence: BoundFundingEvidence | null, now: string, valuationEnd?: string, taxYears: readonly ModelTaxYear[] = []) {
  const rate = parseCustomerTotalReturn(terms.netReturn);
  const { savings, ownIssue, reservation, perspective } = capitalModelBasis(plan, caseId, terms, timeline, selection, fundingEvidence, now, valuationEnd, taxYears);
  const evaluate = (annualBps: number, basis: FundingPerspective, valueBasis = terms.valueBasis, priceBasis = reservation, trackFundingCapital = false) =>
    calculateCurve({ ...savings, profiles: [] }, {
      id: `capital:${basis}:${annualBps}`, scenarioVersion: String(annualBps),
      returnEvidence: { class: "S", source: "A4-net-return", version: String(annualBps) },
      perspective: basis, valueBasis, contractId: null, model: { mode: "NEUTRAL", annualBps },
    }, priceBasis, null, trackFundingCapital);
  return { rate, savings, ownIssue, reservation, perspective, evaluate };
}

export function projectCapitalDevelopment(plan: CustomerPlan, caseId: string, terms: CapitalTerms, timeline: Timeline,
  selection: SelectedFunding | null, fundingEvidence: BoundFundingEvidence | null, fundingOpen: boolean, now: string, taxYears: readonly ModelTaxYear[] = []) {
  try {
    const { rate, savings, ownIssue, reservation, perspective, evaluate } =
      capitalModelCurves(plan, caseId, terms, timeline, selection, fundingEvidence, now, undefined, taxYears);
    const funding = savings.funding;
    const primary = evaluate(rate, perspective);
    if (primary.status === "O") return primary;
    const issue = ownIssue ?? (primary.value.end.status === "O" ? primary.value.end.reason
      : fundingOpen && !funding ? "FUNDING_SELECTION_OPEN" : null);
    const scenarios = terms.scenarios ? CUSTOMER_RETURN.offsetsBps.filter(offset => offset !== 0).map(offset => {
      const curve = evaluate(rate + offset, perspective);
      return { rate: rate + offset, points: curve.status === "computed" ? annualCapital(curve.value) : null };
    }) : [];
    const without = terms.compareWithout && !ownIssue ? evaluate(rate, "OHNE_ZULAGEN") : null;
    return { status: "computed" as const, rate, issue, points: annualCapital(primary.value), monthly: primary.value.rows, scenarios,
      without: without?.status === "computed" ? annualCapital(without.value) : null, price: reservation, modelOrigin: primary.value.rows.at(-1)?.modelOrigin ?? null,
      otherValue: oppositeEndValue(terms, now, (basis, priceBasis) => evaluate(rate, perspective, basis, priceBasis)) };
  } catch (error) {
    if (!(error instanceof AvdError)) throw error;
    return open(error.code, error.at);
  }
}

function oppositeEndValue(terms: CapitalTerms, now: string,
  evaluate: (basis: CapitalTerms["valueBasis"], price: ReturnType<typeof reservePrice> | null) => ReturnType<typeof calculateCurve>) {
  const basis = terms.valueBasis === "real" ? "nominal" : "real";
  try {
    const { price, inflation } = premiumPriceTerms({ ...terms, valueBasis: basis });
    const reservation = basis === "real" ? reservePrice(price, BERLIN_CALENDAR, now, inflation) : null;
    const curve = evaluate(basis, reservation);
    const end = curve.status === "computed" ? curve.value.specifiedEnd : null;
    return { basis, price: reservation, cents: end?.status === "computed" ? end.cents : null };
  } catch (error) {
    if (!(error instanceof AvdError)) throw error;
    return { basis, price: null, cents: null };
  }
}
