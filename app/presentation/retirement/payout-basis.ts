import type { ModelTaxYear } from "../../domain/retirement/model-tax-origin";
import { jsonHash } from "../../domain/case/recovery-hash";
import { type GuaranteeYears, type HybridPools, type SeparatePayoutCost, type SmallPensionRate, type Surplus, type TaxPosition } from "../../domain/retirement/product-payout";
import { requireAvd } from "../../domain/retirement/avd-data";
import { monthIndex, shiftMonth, type Timeline } from "../../domain/retirement/premium-calendar";
import { modelIssue, newPremiumIdentity, type Cashflow, type Evidence } from "../../domain/retirement/premium-contract";
import { claimVersion } from "../../domain/retirement/premium-funding";
import { BERLIN_CALENDAR, priceComparisonBasis, reservePrice } from "../../domain/retirement/premium-price";
import { CUSTOMER_RETURN, type calculateCurve } from "../../domain/retirement/premium-series";
import { publicScenarioProduct, PRODUCT_IDS, PRODUCT_RETURNS, withoutLifecycle, type ScenarioProductId } from "../../domain/retirement/stress-profiles";
import { capitalModelCurves, type CapitalTerms } from "./capital-development";
import type { CustomerPlan } from "./customer-plan-adapter";
import { parseEuroCents } from "./direct-grant-adapter";
import { ownPaymentYear } from "../../domain/retirement/premium-own-evidence";
import { premiumPriceTerms, type BoundFundingEvidence, type SelectedFunding } from "./premium-plan-adapter";
import type { TimelineDraft } from "./premium-timeline";
import { chosenScenario, projectStress, type StressSettings } from "./stress-development";

export type PayoutSource = "main" | "lower" | "higher" | "without" | "reference" | "stress" | "alternateReference" | "alternateStress" | "confirmed";
type Position = TaxPosition;
type TaxPayment = Cashflow & { readonly personId: string | null; readonly regime: string | null; readonly attribution: Position["kind"] };
type Curve = Extract<ReturnType<typeof calculateCurve>, { status: "computed" }>["value"];

export type PayoutProof = {
  readonly binding: string;
  readonly kind: "minimum" | "confirmed";
  readonly contractId: string;
  readonly month: string;
  readonly cents: number;
  readonly evidence: Evidence & { readonly class: "B" };
  readonly taxCapital: readonly Position[] | null;
  readonly productId?: ScenarioProductId;
  readonly contractTerms?: { start: string; earlierStatutoryPension: string };
};

export type AnnuityProof = {
  scope: string;
  version: string;
  contractId: string;
  offerDate: string;
  validUntil: string;
  reference: string;
  factorCents: number | null;
  guaranteedCents: number | null;
  totalCents: number | null;
  smallPensionRate: SmallPensionRate | null;
};

export type PayoutProofs = {
  readonly binding: string;
  readonly contractId: string;
  readonly minimum?: PayoutProof;
  readonly confirmed?: PayoutProof;
  readonly annuity?: AnnuityProof;
  readonly hybrid?: { scope: string; reference: string; pools: HybridPools };
  readonly cost?: { scope: string; reference: string; cost: SeparatePayoutCost };
};

/** A plan proof belongs to the confirmed capital/contract/tariff scope,
 * not to the form currently displayed. The caller supplies the existing scope. */
export function boundPayoutCost(proof: PayoutProofs["cost"], documentedScope: string) {
  return documentedScope && proof?.scope === documentedScope ? proof : null;
}

export function payoutCostForPlan(proof: NonNullable<PayoutProofs["cost"]> | null, start: string, endExclusive: string) {
  return proof && proof.cost.month >= start && proof.cost.month < endExclusive ? proof : null;
}

/** An effective guarantee is a separate capital adjustment, never a contribution. */
export function effectiveGuaranteeCapital(capital: number | null, guarantee: number | null, confirmed: boolean) {
  if(capital===null) return { capital:null, addition:null, conflict:false };
  if(guarantee===null) return { capital, addition:0, conflict:false };
  if(confirmed && capital<guarantee) return {capital:null,addition:null,conflict:true};
  const addition=Math.max(0,guarantee-capital);
  return {capital:capital+addition,addition,conflict:false};
}

export type PayoutProofScope = {
  readonly binding: string;
  readonly contractId: string | null;
  readonly payout: string;
};

function matchesPayoutProof(proof: PayoutProof, scope: PayoutProofScope) {
  return Boolean(scope.binding && scope.payout && proof.binding === scope.binding && proof.month === scope.payout
    && (scope.contractId === null || scope.contractId === proof.contractId));
}

export function currentPayoutProofs(proofs: PayoutProofs | null, scope: PayoutProofScope): PayoutProofs | null {
  if (!scope.binding || !proofs || proofs.binding !== scope.binding
    || scope.contractId !== null && scope.contractId !== proofs.contractId) return null;
  const bound = { ...scope, contractId: proofs.contractId };
  if (proofs.minimum && !matchesPayoutProof(proofs.minimum, bound)
    || proofs.confirmed && !matchesPayoutProof(proofs.confirmed, bound)) return null;
  return proofs;
}

export function recordPayoutProof(prior: PayoutProofs | null, scope: PayoutProofScope, proof: PayoutProof): PayoutProofs | null {
  const current = currentPayoutProofs(prior, scope);
  const contractId = scope.contractId ?? current?.contractId ?? proof.contractId;
  if (!matchesPayoutProof(proof, { ...scope, contractId })) return prior;
  return { ...current, binding: scope.binding, contractId, [proof.kind]: proof,
    ...(proof.kind === "confirmed" ? { annuity: undefined, hybrid: undefined, cost: undefined } : {}) };
}

export function confirmPayoutProof(input: { kind: PayoutProof["kind"]; payout: string; month: string;
  amount: string; contractId: string; reference: string; attested: boolean; funded: string; unfunded: string;
  productId?: ScenarioProductId; contractTerms?: PayoutProof["contractTerms"] }, binding: string, expectedContractId: string | null = null): PayoutProof | null {
  const contractId = input.contractId.trim();
  const cents = parseEuroCents(input.amount);
  const funded = input.funded ? parseEuroCents(input.funded) : null;
  const unfunded = input.unfunded ? parseEuroCents(input.unfunded) : null;
  const allocated = (funded ?? 0) + (unfunded ?? 0);
  if (!binding || !input.attested || !input.payout || input.month !== input.payout || cents === null
    || !contractId || expectedContractId !== null && expectedContractId !== contractId || !input.reference.trim() || input.funded && funded === null
    || input.unfunded && unfunded === null || allocated > cents) return null;
  return { kind: input.kind, binding, contractId, month: input.month, cents,
    productId: input.productId,
    contractTerms: input.contractTerms,
    evidence: { class: "B", source: input.reference.trim(), version: newPremiumIdentity() },
    taxCapital: input.kind === "confirmed" ? [
      { kind: "funded", cents: funded }, { kind: "unfunded", cents: unfunded }, { kind: "unknown", cents: cents - allocated },
    ] : null };
}

export function payoutCalendar(timeline: Timeline, timing: TimelineDraft, birthYear: string) {
  const savingsEnd = timeline.contributions.kind === "regular" ? timeline.contributions.last : null;
  const payout = timing.payoutMonth || shiftMonth(savingsEnd ?? timeline.valuationEnd, 1);
  const valuationEnd = shiftMonth(payout, -1);
  const start = monthIndex(payout);
  requireAvd(valuationEnd >= timeline.valuationStart && (!savingsEnd || valuationEnd >= savingsEnd)
    && start - monthIndex(timeline.valuationStart) <= 1200, "PAYOUT_START_INVALID", "payout");
  const birth = /^\d{4}$/.test(birthYear)
    ? monthIndex(`${birthYear}-${(timing.birthMonth || "1").padStart(2, "0")}`)
    : start - 67 * 12;
  requireAvd(birth <= start, "PAYOUT_AGE_INVALID", "payout");
  return { payout, valuationEnd, savingsEnd, assumedDate: !timing.payoutMonth,
    assumedAge: !birthYear || !timing.birthMonth || Boolean(timing.birthMonthAssumed),
    age: (month: string) => Math.floor((monthIndex(month) - birth) / 12),
    endAtAge: (age: number) => shiftMonth(payout, birth + age * 12 - start) };
}

export function payoutPrice(terms: CapitalTerms, now: string) {
  const { price, inflation } = premiumPriceTerms({ ...terms, valueBasis: "real" });
  return reservePrice(price, BERLIN_CALENDAR, now, inflation);
}

export const payoutSources = [
  ["main", "A4.1 · Hauptszenario"],
  ["lower", "A4.1 · Niedrigere Rendite"],
  ["higher", "A4.1 · Höhere Rendite"],
  ["without", "A4.1 · Ohne Zulagen"],
  ["reference", "A4.2 · Ohne Crash"],
  ["stress", "A4.2 · Mit Crash"],
  ["alternateReference", "A4.2 · Vergleichsprofil ohne Crash"],
  ["alternateStress", "A4.2 · Vergleichsprofil mit Crash"],
  ["confirmed", "Bestätigtes Startkapital"],
] as const satisfies readonly (readonly [PayoutSource, string])[];

const scenarioNames = { equity: "100 % Aktien", balanced: "60 % Aktien / 40 % defensiv",
  custom: "Freie Aktienquote", lifecycle: "Ablaufmanagement" };

const partialFunding = new Set(["A2_FUNDING_INCOMPLETE", "FUNDING_SELECTION_OPEN", "CLAIM_REMAINDER_OPEN", "ALLOCATION_OPEN", "YEAR_RULE_OPEN"]);

export function projectPayoutBasis(args: {
  plan: CustomerPlan; caseId: string; caseRevision: string; terms: CapitalTerms; timeline: Timeline;
  calendar: ReturnType<typeof payoutCalendar>; selection: SelectedFunding | null; fundingEvidence: BoundFundingEvidence | null;
  fundingOpen: boolean; taxYears?: readonly ModelTaxYear[]; stressSettings: StressSettings; existingContract: boolean; now: string;
  source: Exclude<PayoutSource, "confirmed">;
}) {
  const { plan, caseId, caseRevision, terms, timeline, calendar, selection, fundingEvidence,
    fundingOpen, stressSettings, existingContract, now, source } = args;
  try {
    let curve: Curve, assumptions: string, inputs: unknown, grantRemainderOpen = false;
    let product: ScenarioProductId | null = null, contributionWeights: readonly number[] | null = null;
    const nominal = { ...terms, valueBasis: "nominal" as const };
    const register = fundingEvidence?.data.register ?? selection?.register ?? null;
    const stressPath = source === "reference" || source === "stress" || source === "alternateReference" || source === "alternateStress";
    const alternate = source === "alternateReference" || source === "alternateStress";
    requireAvd(!fundingEvidence?.data.grantConflicts.length, "PAYOUT_PAYMENT_CONFLICT", "funding");
    if (stressPath) {
      const scenario = chosenScenario(stressSettings);
      requireAvd(scenario && (!alternate || stressSettings.compare), "PAYOUT_SOURCE_OPEN", "stress");
      const result = projectStress({ plan, caseId, terms: nominal, timeline, explicitPayout: calendar.payout, selection, fundingEvidence,
        fundingOpen, existingContract, taxYears: args.taxYears, scenario, defensiveReturn: stressSettings.defensive, crashMonth: stressSettings.crash,
        marketLoss: stressSettings.loss, compare: alternate, now });
      if (result.status === "O") return result;
      const chosen = !alternate ? (source === "stress" ? result.stressed : result.base)
        : source === "alternateStress" ? result.compare?.stress : result.compare?.base;
      const selectedCurve = chosen && "status" in chosen ? chosen.status === "computed" ? chosen.value : null : chosen;
      requireAvd(selectedCurve, "PAYOUT_SOURCE_OPEN", "stress");
      curve = selectedCurve;
      const activeProfile = alternate ? withoutLifecycle(scenario) ?? scenario : scenario;
      const profile = activeProfile.kind;
      const productId = PRODUCT_IDS.find(id => id === profile);
      product = productId ?? null;
      contributionWeights = activeProfile.kind === "ruv-garantie-80" ? activeProfile.weights : null;
      const profileLabel = activeProfile.kind === "custom" ? `${activeProfile.equity} % Aktien`
        : activeProfile.kind === "lifecycle" ? `Ablaufmanagement · Aktienquote ${activeProfile.from} auf ${activeProfile.to} %`
          : scenarioNames[profile as keyof typeof scenarioNames];
      const isCrash = source === "stress" || source === "alternateStress";
      assumptions = (productId ? `${publicScenarioProduct(productId).name} · ${PRODUCT_RETURNS.equity / 100} % Aktienrendite p. a. vor Kosten`
        : `${profileLabel} · ${terms.netReturn} % p. a.${profile !== "equity" ? ` Aktien / ${stressSettings.defensive} % defensiv` : ""}`)
        + (isCrash ? ` · Crash ${result.month}, −${result.stress.lossBps / 100} %` : "");
      inputs = [stressSettings, result.month, terms.netReturn];
      grantRemainderOpen = result.fundingIssue !== null;
    } else {
      const { rate, ownIssue, perspective, evaluate } = capitalModelCurves(plan, caseId, nominal, timeline,
        selection, fundingEvidence, now, calendar.valuationEnd, args.taxYears);
      requireAvd(!ownIssue, ownIssue ?? "OWN_PAYMENT_INVALID", "ownPayments");
      requireAvd(source === "main" || source === "without" && terms.compareWithout
        || (source === "lower" || source === "higher") && terms.scenarios, "PAYOUT_SOURCE_OPEN", "capital");
      const annualBps = rate + (source === "lower" ? CUSTOMER_RETURN.offsetsBps[0] : source === "higher" ? CUSTOMER_RETURN.offsetsBps[2] : 0);
      const result = evaluate(annualBps, source === "without" ? "OHNE_ZULAGEN" : perspective, "nominal", null, true);
      if (result.status === "O") return result;
      curve = result.value;
      assumptions = `${(annualBps / 100).toLocaleString("de-DE")} % p. a. nach Kosten in der Sparphase`;
      inputs = [annualBps, perspective];
      grantRemainderOpen = source !== "without" && fundingOpen;
    }
    const balance = curve.specifiedEnd;
    if (balance.status === "O") return balance;
    const blocker = curve.fundingIssues.find(issue => !partialFunding.has(issue.reason));
    if (blocker) return blocker;
    requireAvd(curve.comparableOwnPayments, "PAYOUT_REINVESTMENT_OPEN", "payments");
    const paymentDetails = new Map(register?.claims.map(claim => [claimVersion(claim), claim]) ?? []);
    const payments: TaxPayment[] = [...curve.ownPaymentEvents, ...curve.grantEvents].map(payment => {
      const reference = "claimVersion" in payment && typeof payment.claimVersion === "string" ? paymentDetails.get(payment.claimVersion) : null;
      const personId = reference?.key.personId ?? fundingEvidence?.data.bookedOwnOwners.get(payment.id)
        ?? (payment.contractId === null && !fundingEvidence ? caseId : fundingEvidence?.data.documentedYears.get(ownPaymentYear(payment))?.personId) ?? null;
      return { ...payment, personId, regime: reference?.regimeVersion ?? null, attribution: payment.kind === "grant" ? "funded" : "unknown" };
    });
    const origin = curve.rows.at(-1)?.modelOrigin;
    const taxCapital: readonly Position[] = [
      { kind: "funded", cents: origin?.funded || (origin?.unknown === 0 ? 0 : null) },
      { kind: "unfunded", cents: origin?.unfunded || (origin?.unknown === 0 ? 0 : null) },
      { kind: "unknown", cents: origin?.unknown ?? balance.cents },
    ];
    let price = null;
    try { price = payoutPrice(terms, now); }
    catch (error) { modelIssue(error); }
    return { status: "computed" as const, nominalCents: balance.cents, price, assumptions,
      provenance: {
        caseId, caseRevision, personId: fundingEvidence ? null : caseId, product, source, valuationEnd: calendar.valuationEnd, payout: calendar.payout,
        opening: { cents: curve.openingCents, attribution: "unknown" as const }, regime: plan.evidence.regime,
        resultRevision: jsonHash([caseId, caseRevision, source, calendar.payout, inputs, curve.paymentDependency, priceComparisonBasis(price)]),
        evidence: curve.returnEvidence, perspective: curve.fundingPerspective,
        fundingOpen: grantRemainderOpen || curve.fundingIssues.length > 0, payments, taxCapital,
        assetPools: curve.rows.at(-1)?.portfolio?.fundPools ?? null,
        portfolio: curve.rows.at(-1)?.portfolio ?? null, contributionWeights,
      },
    };
  } catch (error) { return modelIssue(error); }
}

export function annuityProofScope(args: { binding: string; confirmed: PayoutProof | null; productId: ScenarioProductId | undefined;
  tariff: string | null; capitalCents: number | null; lumpBps: number | null; guarantee: GuaranteeYears; surplus: Surplus }) {
  const { binding, confirmed, productId, tariff, capitalCents, lumpBps, guarantee, surplus } = args;
  if (!binding || !confirmed || !productId || confirmed.productId !== productId || !tariff || capitalCents !== confirmed.cents || lumpBps === null) return "";
  return jsonHash([binding, confirmed.contractId, confirmed.evidence.version, productId, tariff,
    confirmed.month, capitalCents, lumpBps, guarantee, surplus]);
}

export function validPayoutDay(value: string) {
  const date = new Date(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function activeAnnuityProof(proof: AnnuityProof | undefined, scope: string, contractId: string | null, today: string) {
  return proof && scope && proof.scope === scope && proof.contractId === contractId
    && proof.offerDate <= today && today <= proof.validUntil ? proof : null;
}

export function smallPensionMonthlyRate(raw: string, exact: boolean): SmallPensionRate | null {
  const monthlyCents = parseEuroCents(raw);
  if (monthlyCents === null) return null;
  if (exact) return { monthlyCents };
  const decimalPlaces = raw.trim().split(",")[1]?.length ?? 0;
  return { monthlyCents, roundingCents: decimalPlaces === 2 ? 1 : decimalPlaces === 1 ? 10 : 100 };
}

export function confirmAnnuityProof(input: { scope: string; contractId: string; reference: string; attested: boolean;
  offerDate: string; validUntil: string; today: string; factor: string; guaranteed: string; total: string; smallPension: string; smallPensionExact?: boolean }): AnnuityProof | null {
  const { scope, contractId, offerDate, validUntil, today } = input;
  const reference = input.reference.trim();
  if (!scope || !contractId || !reference || !input.attested || !validPayoutDay(offerDate) || !validPayoutDay(validUntil)
    || offerDate > today || validUntil < today) return null;
  const entries = [input.factor, input.guaranteed, input.total, input.smallPension].map(value => value.trim());
  const [factorCents, guaranteedCents, totalCents, smallPensionCents] = entries.map(value => value ? parseEuroCents(value) : null);
  const values = [factorCents, guaranteedCents, totalCents, smallPensionCents];
  if (entries.some((value, i) => value && values[i] === null) || values.every(value => value === null)
    || totalCents !== null && guaranteedCents !== null && totalCents < guaranteedCents) return null;
  return { scope, version: newPremiumIdentity(), contractId, reference, offerDate, validUntil, factorCents, guaranteedCents, totalCents,
    smallPensionRate: smallPensionMonthlyRate(input.smallPension, Boolean(input.smallPensionExact)) };
}
