import { jsonHash } from "../../domain/case/recovery-hash";
import { AvdError, requireAvd } from "../../domain/retirement/avd-data";
import { monthIndex, valuationMonths, type Timeline } from "../../domain/retirement/premium-calendar";
import { newPremiumIdentity, type Cashflow, type Evidence, type FundingPerspective } from "../../domain/retirement/premium-contract";
import { claimId, claimVersion, type Claim, type FundingRegister, type Hypothesis } from "../../domain/retirement/premium-funding";
import { DEFAULT_INFLATION } from "../../domain/retirement/premium-price";
import type { PremiumDraft } from "../../domain/retirement/premium-session";
import { CUSTOMER_RETURN, parseCustomerTotalReturn, type CurveRequest } from "../../domain/retirement/premium-series";
import { customerGrant, customerPayments, editCustomerCapital, type CustomerPlan } from "./customer-plan-adapter";
import { fundingRegisterForCase, type FundingEvidence } from "../../domain/retirement/premium-funding-input";
import { productCurves, type ProductDraft } from "./premium-product-configuration";
import { parseEuroCents } from "./direct-grant-adapter";
import { resolvePremiumTimeline, type TimelineDraft } from "./premium-timeline";

export interface BoundFundingEvidence {
  readonly data: FundingEvidence;
  readonly basis: string | null;
  readonly draftBasis: string | null;
  readonly opening: { readonly cents: number | null; readonly month: string };
  readonly activation: string | null;
}

export type SelectedFunding = { readonly basis: string; readonly caseId: string; readonly bookingMonth: string;
  readonly register: FundingRegister };

export function fundingBasis(plan: CustomerPlan) {
  return jsonHash({ start: plan.capital.start, end: plan.capital.end, evidence: plan.evidence, birthYear: plan.birthYear,
    funding: plan.funding, children: plan.children, cashflows: customerPayments(plan) });
}
export const matchingFunding = (plan: CustomerPlan, selected: SelectedFunding | null) =>
  selected && selected.basis === fundingBasis(plan) ? selected : null;

export function selectScenarioFunding(plan: CustomerPlan, caseId: string, bookingMonth: string): SelectedFunding | null {
  const trial = customerGrant(plan);
  if (trial.status !== "calculated") return null;
  const { result, input } = trial;
  try { monthIndex(bookingMonth); }
  catch (error) { if (error instanceof AvdError) return null; throw error; }
  if (Number(bookingMonth.slice(0, 4)) < input.contributionYear) return null;
  const version = newPremiumIdentity(), caseContract = `${caseId}:planned-contract`;
  const evidence = { class: "S" as const, source: input.ruleContext, version };
  const claims: Claim[] = [], events: Hypothesis[] = [];
  const add = (component: "base" | "child", childId: string | null, cents: number) => {
    const part = { id: `${component}:${childId ?? caseId}`, evidence, cents, contractId: caseContract,
      allocationVersion: version, allocationId: `${caseContract}:${childId ?? "base"}` };
    const claim: Claim = { key: { personId: caseId, year: input.contributionYear, component, childId, bonusLifetimeKey: null },
      claimRevision: version, regimeVersion: input.ruleContext,
      sourceVersion: result.ruleContext?.calculationVersion ?? input.ruleContext, amount: { cents, evidence }, eligibility: evidence,
      parts: [part], supersedes: null, reconciliationGroup: null };
    claims.push(claim);
    events.push({ id: `${version}:${part.id}`, month: bookingMonth, kind: "grant", cents, contractId: part.contractId,
      amountEvidence: evidence, claim: claimId(claim.key), claimVersion: claimVersion(claim), partId: part.id,
      allocationId: part.allocationId, allocationVersion: version, hypothesisVersion: version, scheduleRevision: version,
      confirmedBookingIds: [] });
  };
  add("base", null, result.baseGrantCents);
  for (const child of result.childGrants) add("child", child.childId, child.grantCents);
  return { basis: fundingBasis(plan), caseId, bookingMonth, register: {
    registerVersion: version, claims, activeClaimVersions: claims.map(claimVersion), booked: [], opening: null, disjointSettlements: [],
    hypothesis: { version, scheduleRevision: version, firstYear: input.contributionYear, lastYear: input.contributionYear, events },
  } };
}

export const DEFAULT_PREMIUM_TERMS = Object.freeze({ totalReturn: CUSTOMER_RETURN.defaultText, valueBasis: "nominal" as const,
  inflation: DEFAULT_INFLATION.bps, compareWithout: false });
export type PremiumTerms = { readonly totalReturn: string; readonly valueBasis: "nominal" | "real";
  readonly inflation: number; readonly inflationText?: string; readonly priceMonth?: string; readonly compareWithout: boolean };

/** Resolve the active payment plan without overwriting the stored regular draft. */
export function effectivePaymentPlan(plan: CustomerPlan, timeline: Timeline): CustomerPlan {
  valuationMonths(timeline);
  const horizon = timeline.contributions;
  if (horizon.kind === "regular") return editCustomerCapital(plan, {
    ...plan.capital, start: horizon.first, end: horizon.last,
  });
  return { ...plan, contribution: undefined, capital: { ...plan.capital,
    start: timeline.valuationStart, end: timeline.valuationEnd, monthly: "0" } };
}

/** A2 and A4 share the same date validation and effective payment arithmetic. */
export function timedPaymentBasis(plan: CustomerPlan, timing: TimelineDraft) {
  try {
    const timeline = resolvePremiumTimeline(plan, timing, null);
    const effective = effectivePaymentPlan(plan, timeline);
    return { timeline, effective, payments: customerPayments(effective), issue: null };
  } catch (error) {
    if (!(error instanceof AvdError)) throw error;
    const draft = customerPayments(plan);
    const issue = error.code === "END_OVERRIDE_CONFLICT" || error.code === "END_MONTH_OPEN"
      ? "Der letzte Sparmonat ist offen. Bitte klären Sie Spar-Endalter und Endmonat."
      : draft.status === "invalid_input" ? draft.message : "Der Zahlungs- oder Bewertungszeitraum ist offen. Bitte prüfen Sie die Termine.";
    return { timeline: null, effective: null, payments: draft.status === "invalid_input" ? draft :
      { status: "invalid_input" as const, field: "end" as const, message: issue }, issue };
  }
}

export function currentBoundFunding(plan: CustomerPlan, timeline: Timeline | null, bound: BoundFundingEvidence | null) {
  if (!timeline || timeline.contributions.kind !== "regular" || !bound) return false;
  const effective = effectivePaymentPlan(plan, timeline);
  return customerPayments(effective).status === "valid" && bound.basis === fundingBasis(effective);
}

function openingMatches(plan: CustomerPlan, timeline: Timeline, bound: BoundFundingEvidence) {
  return bound.opening.cents === parseEuroCents(plan.capital.initial) && bound.opening.month === timeline.valuationStart;
}

export function importBoundFunding(plan: CustomerPlan, timing: TimelineDraft, data: FundingEvidence, previous: BoundFundingEvidence | null) {
  const { timeline, effective, payments } = timedPaymentBasis(plan, timing);
  const basis = effective && payments.status === "valid" && timing.mode !== "holdings_only" ? fundingBasis(effective) : null;
  const newOpeningProof = data.ownOpening && data.ownOpening.id !== previous?.data.ownOpening?.id;
  const opening = previous && !newOpeningProof ? previous.opening :
    { cents: parseEuroCents(plan.capital.initial), month: plan.capital.start };
  const next: BoundFundingEvidence = { data, basis,
    draftBasis: effective && payments.status === "valid" ? fundingBasis(plan) : null, opening, activation: null };
  // Uploading a prepared dossier with a chosen schedule is an explicit submission.
  // Replays of that schedule after invalidation need a fresh choice.
  const submitted = data.register.hypothesis;
  const known = submitted && previous?.data.selectedSchedules.has(submitted.version);
  const binding = hypothesisBinding(plan, timeline, next);
  return { ...next, activation: !known || previous?.activation === binding ? binding : null };
}

export function hypothesisBinding(plan: CustomerPlan, timeline: Timeline | null, bound: BoundFundingEvidence | null) {
  if (!timeline || !bound?.data.register.hypothesis || !currentBoundFunding(plan, timeline, bound)
    || (bound.data.register.opening && !openingMatches(plan, timeline, bound))
    || effectiveOwnPayments(plan, timeline, bound).issue) return null;
  return jsonHash([bound.basis, bound.data.register.registerVersion, bound.data.register.hypothesis.scheduleRevision,
    parseEuroCents(plan.capital.initial), timeline.valuationStart, timeline.valuationEnd]);
}

export function retainHypothesis(plan: CustomerPlan, timing: TimelineDraft, bound: BoundFundingEvidence | null) {
  if (!bound?.activation || bound.activation === hypothesisBinding(plan, timedPaymentBasis(plan, timing).timeline, bound)) return bound;
  return { ...bound, activation: null };
}

export function boundFundingRegister(plan: CustomerPlan, timeline: Timeline, bound: BoundFundingEvidence) {
  const active = Boolean(bound.activation && bound.activation === hypothesisBinding(plan, timeline, bound));
  const openingCurrent = !bound.data.register.opening || openingMatches(plan, timeline, bound);
  return fundingRegisterForCase(bound.data, currentBoundFunding(plan, timeline, bound), openingCurrent, active);
}

export function effectiveOwnPayments(plan: CustomerPlan, timeline: Timeline, bound: BoundFundingEvidence | null) {
  const effective = effectivePaymentPlan(plan, timeline);
  const shared = customerPayments(effective);
  requireAvd(shared.status === "valid", "OWN_PAYMENT_INVALID", shared.status === "invalid_input" ? shared.field : "payments");
  const months = valuationMonths(timeline);
  const period = new Set(months);
  const domain = timeline.contributions;
  const imported = bound?.data.ownPayments;
  const usesDossier = imported != null && (domain.kind === "regular" ? currentBoundFunding(plan, timeline, bound)
    : bound?.draftBasis === fundingBasis(plan));
  const planned: Cashflow[] = [];
  if (usesDossier) {
    for (const event of imported) if (event.amountEvidence.class === "S" && period.has(event.month)
      && (event.kind !== "regular" || domain.kind === "regular" && event.month >= domain.first && event.month <= domain.last)) {
      planned.push(event);
    }
  } else {
    const paymentEvidence: Evidence = { class: "S", source: "A2-savings-plan", version: fundingBasis(effective) };
    const append = (month: string, cents: number, kind: Cashflow["kind"], id: string) => {
      planned.push({ month, cents, kind, id, contractId: null, amountEvidence: paymentEvidence });
    };
    for (const month of months) if (domain.kind === "regular" && month >= domain.first && month <= domain.last) {
      append(month, shared.monthly, "regular", `regular:${month}`);
    }
    if (domain.kind === "regular" && shared.remainder > 0) append(shared.remainderMonth, shared.remainder, "regular", "first-year-remainder");
    if (plan.capital.oneOffEnabled) {
      const cents = parseEuroCents(plan.capital.oneOff);
      requireAvd(cents !== null, "OWN_PAYMENT_INVALID", "oneOff");
      append(plan.capital.oneOffMonth, cents, "special", "one-off");
    }
  }

  const history = bound?.data.bookedOwnPayments ?? [];
  const opening = bound && openingMatches(plan, timeline, bound);
  const included = new Set(opening ? bound?.data.ownOpening?.includedOwnPaymentIds : undefined);
  const booked = history.filter(event => period.has(event.month) && !(included.has(event.id) && event.month === timeline.valuationStart));
  const initial = parseEuroCents(plan.capital.initial);
  const openingOpen = (initial !== 0 && booked.some(event => event.cents > 0 &&
    (!opening || event.month === timeline.valuationStart && !bound?.data.ownOpening)))
    || booked.some(event => included.has(event.id));
  const byMonth = new Map<string, Cashflow[]>();
  for (const event of booked) if (event.cents > 0) {
    const sameMonth = byMonth.get(event.month);
    if (sameMonth) sameMonth.push(event);
    else byMonth.set(event.month, [event]);
  }
  const overlap = planned.some(event => event.cents > 0 && byMonth.get(event.month)?.some(actual =>
    actual.contractId === null || event.contractId === null || event.contractId === actual.contractId));
  const issue = openingOpen ? "OWN_OPENING_OVERLAP_OPEN" : overlap ? "OWN_PLAN_OVERLAP_OPEN" : null;
  return { booked, planned, issue, events: issue ? null : [...booked, ...planned], usesDossier };
}

export const ownPaymentIssueText = (issue: string) => issue === "OWN_OPENING_OVERLAP_OPEN"
  ? "Eigenzahlungen offen. Bitte belegen, welche Zahlungen im Anfangsbestand enthalten sind."
  : "Eigenzahlungen offen. Bitte die Überschneidung zwischen belegten Zahlungen und Beitragsentwurf klären.";

export function buildPremiumDraft(plan: CustomerPlan, caseId: string, caseRevision: string, terms: PremiumTerms,
  selection: SelectedFunding | null, dates?: Timeline, bound: BoundFundingEvidence | null = null, product: ProductDraft | null = null): PremiumDraft {
  const start = plan.capital.start, end = plan.capital.end;
  const preliminary: Timeline = dates ?? { valuationStart: start, valuationEnd: end,
    contributions: { kind: "regular", first: start, last: end }, finalFundingYear: null, payoutStart: null };
  const effective = effectivePaymentPlan(plan, preliminary);
  const selected = preliminary.contributions.kind === "regular" ? matchingFunding(effective, selection) : null;
  const activeFunding = bound ? boundFundingRegister(plan, preliminary, bound)
    : selected?.caseId === caseId ? selected.register : null;
  const timeline = { ...preliminary, finalFundingYear: dates ? preliminary.finalFundingYear : activeFunding?.hypothesis?.lastYear ?? null };
  const { events: own, issue: ownIssue } = effectiveOwnPayments(plan, timeline, bound);
  requireAvd(own, ownIssue ?? "OWN_PAYMENT_INVALID", "ownPayments");
  const initial = parseEuroCents(plan.capital.initial);
  requireAvd(initial !== null, "OPENING_INVALID", "initial");
  const rate = parseCustomerTotalReturn(terms.totalReturn);
  const marketVersion = jsonHash([rate, CUSTOMER_RETURN.offsetsBps]);
  const evidence = { class: "S" as const, source: "A4-total-return", version: marketVersion };
  const curves: CurveRequest[] = [];
  const add = (mode: "NEUTRAL" | "ETF_BRUTTO", perspective: FundingPerspective, offset: number) => {
    curves.push({ id: `${mode}:${perspective}:${offset}`, valueBasis: terms.valueBasis, scenarioVersion: marketVersion,
      returnEvidence: evidence, contractId: null, perspective, model: { mode, annualBps: rate + offset } });
  };
  for (const offset of CUSTOMER_RETURN.offsetsBps) {
    add("NEUTRAL", activeFunding ? "BEDINGT_KOMBINIERT" : "OHNE_ZULAGEN", offset);
    if (activeFunding?.booked.length) add("NEUTRAL", "NUR_BELEGTE_HISTORIE", offset);
    if (activeFunding && (terms.compareWithout || !activeFunding.hypothesis)) add("NEUTRAL", "OHNE_ZULAGEN", offset);
    if (plan.capital.referenceEnabled) add("ETF_BRUTTO", "OHNE_ZULAGEN", offset);
  }
  const configured = product ? productCurves(product, timeline, caseId, { valueBasis: terms.valueBasis,
    perspective: activeFunding ? "BEDINGT_KOMBINIERT" : "OHNE_ZULAGEN", scenarioVersion: marketVersion, returnEvidence: evidence }, rate) : null;
  if (configured) curves.push(...configured.curves);
  let inflationBps = terms.inflation;
  if (terms.valueBasis === "real" && terms.inflationText !== undefined) {
    requireAvd(/^-?\d{1,6}(?:[.,]\d{1,2})?$/.test(terms.inflationText), "INFLATION_OPEN", "price.inflation");
    const [whole, decimal = ""] = terms.inflationText.replace("-", "").split(/[.,]/);
    inflationBps = (Number(whole) * 100 + Number(decimal.padEnd(2, "0"))) * (terms.inflationText.startsWith("-") ? -1 : 1);
    requireAvd(inflationBps > -10000, "INFLATION_OPEN", "price.inflation");
  }
  const inflation = inflationBps === DEFAULT_INFLATION.bps ? DEFAULT_INFLATION : { bps: inflationBps,
    evidence: { class: "S" as const, source: "A4-price", version: jsonHash([inflationBps]) } };
  const price = terms.valueBasis === "real" && terms.priceMonth ? {
    mode: "manual" as const, month: terms.priceMonth, evidence: { class: "S" as const, source: "Gewählter Preisbezugsmonat", version: jsonHash(terms.priceMonth) },
  } : { mode: "automatic" as const };
  return { caseRevision, savings: { caseId, timeline, openingCents: initial, openingVersion: jsonHash(initial), own,
    funding: activeFunding, profiles: configured?.profiles ?? [] }, curves, price, inflation };
}
