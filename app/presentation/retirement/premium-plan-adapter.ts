import { jsonHash } from "../../domain/case/recovery-hash";
import { AvdError, requireAvd } from "../../domain/retirement/avd-data";
import { monthIndex, valuationMonths, type Timeline } from "../../domain/retirement/premium-calendar";
import { newPremiumIdentity, open, type Cashflow, type Evidence, type FundingPerspective } from "../../domain/retirement/premium-contract";
import { claimId, claimVersion, type Claim, type FundingRegister, type Hypothesis } from "../../domain/retirement/premium-funding";
import { DEFAULT_INFLATION } from "../../domain/retirement/premium-price";
import type { PremiumDraft } from "../../domain/retirement/premium-session";
import { CUSTOMER_RETURN, parseCustomerTotalReturn, type CurveRequest } from "../../domain/retirement/premium-series";
import { customerGrant, customerPayments, editCustomerCapital, type CustomerPlan } from "./customer-plan-adapter";
import { fundingRegisterForCase, type FundingEvidence } from "../../domain/retirement/premium-funding-input";
import { ownPaymentYear } from "../../domain/retirement/premium-own-evidence";
import { productCurves, type ProductDraft } from "./premium-product-configuration";
import { parseEuroCents } from "./direct-grant-adapter";
import type { DirectGrantRuleId } from "../../domain/retirement/direct-grant-contract";
import type { SavingsFundingYear } from "./savings-funding";
import { resolvePremiumTimeline, type TimelineDraft } from "./premium-timeline";

export interface BoundFundingEvidence {
  readonly data: FundingEvidence;
  readonly basis: string | null;
  readonly draftBasis: string | null;
  readonly opening: OpeningContext;
  readonly openingContexts: ReadonlyMap<string, OpeningContext>;
  readonly boundOwnYearConflicts: ReadonlyMap<string, BoundOwnYearConflict>;
  readonly activation: string | null;
}

type OpeningContext = { readonly cents: number | null; readonly month: string };
type BoundOwnYearConflict = { readonly personId: string | null; readonly requiresCalendar: boolean };
export type SelectedFunding = { readonly basis: string; readonly caseId: string; readonly bookingMonth: string; readonly openingCents: number | null; readonly timing: string | null;
  readonly register: FundingRegister; readonly automatic?: boolean };

export function fundingBasis(plan: CustomerPlan) {
  return jsonHash({ start: plan.capital.start, end: plan.capital.end, evidence: plan.evidence, birthYear: plan.birthYear,
    funding: plan.funding, children: plan.children, cashflows: customerPayments(plan),
    specialPayment: plan.capital.oneOffEnabled ? [plan.capital.oneOffMonth, parseEuroCents(plan.capital.oneOff)] : null });
}
const timingBasis = (timeline: Timeline) => jsonHash([timeline.paymentMode ?? (timeline.contributions.kind === "regular" ? "dated" : "holdings_only"),
  timeline.valuationStart, timeline.valuationEnd]);
export const matchingFunding = (plan: CustomerPlan, selected: SelectedFunding | null, timeline?: Timeline | null) =>
  selected && selected.basis === fundingBasis(plan) && selected.openingCents === parseEuroCents(plan.capital.initial) && (selected.timing === null || timeline && selected.timing === timingBasis(timeline))
    ? selected : null;

export function selectScenarioFunding(plan: CustomerPlan, caseId: string, bookingMonth: string, timeline?: Timeline,
  modeledChildCount: number | null = null): SelectedFunding | null {
  const trial = customerGrant(plan, modeledChildCount);
  if (trial.status !== "calculated") return null;
  const { result, input } = trial;
  try { monthIndex(bookingMonth); }
  catch (error) { if (error instanceof AvdError) return null; throw error; }
  if (Number(bookingMonth.slice(0, 4)) < input.contributionYear) return null;
  return scenarioFunding(plan, caseId, timeline, newPremiumIdentity(), [{
    bookingMonth, year: input.contributionYear, rule: input.ruleContext,
    sourceVersion: result.ruleContext?.calculationVersion ?? input.ruleContext, amounts: [
      { component: "base", childId: null, cents: result.baseGrantCents },
      ...result.childGrants.map(child => ({ component: "child" as const, childId: child.childId, cents: child.grantCents })),
    ] }]);
}

type ScenarioAmount = { component: "base" | "child" | "bonus"; childId: string | null; cents: number };
type ScenarioYear = { bookingMonth: string; year: number; rule: DirectGrantRuleId; sourceVersion: string;
  amounts: readonly ScenarioAmount[] };

export function selectSavingsFunding(plan: CustomerPlan, caseId: string, timeline: Timeline,
  years: readonly SavingsFundingYear[], assessed: SelectedFunding | null = null): SelectedFunding | null {
  // An assessed first-year booking replaces only the corresponding base and child components.
  const firstYear = years[0]?.year;
  const assessedClaims = assessed?.register.claims.filter(claim => claim.key.year === firstYear) ?? [];
  const assessmentMonth = assessedClaims.length > 0 ? assessed?.bookingMonth : undefined;
  const rows = years.flatMap(({ year, month, check, amounts, childIds, knownChildCents }): ScenarioYear[] => {
    if (!check.rule) return [];
    const sourceVersion = year > 2028 ? "A2-Regelstand-2028-fortgeschrieben" : "A2-Foerdermodell";
    const components: ScenarioAmount[] = [];
    const assessedBooking = year === firstYear ? assessmentMonth : undefined;
    if (!assessedBooking) {
      if (amounts?.base) components.push({ component: "base", childId: null, cents: amounts.base });
      if (knownChildCents) for (const child of childIds)
        components.push({ component: "child", childId: `a1-kind-${child}`, cents: knownChildCents / childIds.length });
    }
    if (amounts?.bonus) components.push({ component: "bonus", childId: null, cents: amounts.bonus });
    if (!assessedBooking && !amounts) return [];
    const modelRow = { bookingMonth: month, year, rule: check.rule, sourceVersion, amounts: components };
    if (!assessedBooking) return [modelRow];
    return [{ ...modelRow, bookingMonth: assessedBooking, amounts: assessedClaims.flatMap(claim =>
      claim.parts.map(part => ({ component: claim.key.component, childId: claim.key.childId, cents: part.cents }))) }, modelRow];
  });
  const claimIssues = years.flatMap(({ year, check, amounts, month }) => check.rule
    && (assessmentMonth && year === firstYear ? (amounts?.bonus ?? (check.bonusCents === 0 ? 0 : null)) === null : amounts?.total == null)
    ? [open("A2_FUNDING_INCOMPLETE", "funding", month)] : []);
  if (!rows.length) return null;
  if (!claimIssues.length && !rows.some(row => row.amounts.length)) return null;
  const version = jsonHash([caseId, rows, claimIssues, fundingBasis(plan), timingBasis(timeline)]);
  const selected = scenarioFunding(plan, caseId, timeline, version, rows);
  return { ...selected, automatic: true, register: { ...selected.register, claimIssues } };
}

function scenarioFunding(plan: CustomerPlan, caseId: string, timeline: Timeline | undefined, version: string,
  years: readonly ScenarioYear[]): SelectedFunding {
  const caseContract = `${caseId}:planned-contract`;
  const claims: Claim[] = [], events: Hypothesis[] = [];
  for (const { bookingMonth, year, rule, sourceVersion, amounts } of years) {
    const evidence = { class: "S" as const, source: year > 2028 ? sourceVersion : rule, version };
    for (const { component, childId, cents } of amounts) {
      const part = { id: `${component}:${childId ?? caseId}`, evidence, cents, contractId: caseContract,
        allocationVersion: version, allocationId: `${caseContract}:${childId ?? component}` };
      const claim: Claim = { key: { personId: caseId, year, component, childId,
        bonusLifetimeKey: component === "bonus" ? jsonHash([caseId, "entry-bonus"]) : null },
        claimRevision: version, regimeVersion: rule,
        sourceVersion, amount: { cents, evidence }, eligibility: evidence,
        parts: [part], supersedes: null, reconciliationGroup: null };
      claims.push(claim);
      events.push({ id: `${version}:${year}:${part.id}`, month: bookingMonth, kind: "grant", cents, contractId: part.contractId,
        amountEvidence: evidence, claim: claimId(claim.key), claimVersion: claimVersion(claim), partId: part.id,
        allocationId: part.allocationId, allocationVersion: version, hypothesisVersion: version, scheduleRevision: version,
        confirmedBookingIds: [] });
    }
  }
  return { basis: fundingBasis(plan), caseId, bookingMonth: years[0].bookingMonth, openingCents: parseEuroCents(plan.capital.initial), timing: timeline ? timingBasis(timeline) : null, register: {
    registerVersion: version, claims, activeClaimVersions: claims.map(claimVersion), booked: [], opening: null, disjointSettlements: [],
    hypothesis: { version, scheduleRevision: version, firstYear: years[0].year, lastYear: years[years.length - 1].year, events },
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
    // The payout assumption belongs to product analysis. It cannot change the payment basis.
    const timeline = resolvePremiumTimeline(plan, { ...timing, payoutMonth: "" }, null);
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

function openingMatches(plan: CustomerPlan, timeline: Timeline, bound: BoundFundingEvidence, proofId?: string) {
  const context = proofId ? bound.openingContexts.get(proofId) : bound.opening;
  return context?.cents === parseEuroCents(plan.capital.initial) && context?.month === timeline.valuationStart;
}

export function grantOpeningCurrent(plan: CustomerPlan, timeline: Timeline, bound: BoundFundingEvidence) {
  const proof = bound.data.register.opening;
  if (!proof) return true;
  if (!openingMatches(plan, timeline, bound, proof.id)) return false;
  const included = new Set(proof.includedBookingIds);
  const initial = parseEuroCents(plan.capital.initial);
  return !bound.data.register.booked.some(event => {
    if (included.has(event.id)) return event.openingInclusion !== proof.id || event.month > timeline.valuationStart
      || (initial === 0 && event.cents > 0);
    return event.openingInclusion !== null || (proof.composition === "open" && event.month === timeline.valuationStart);
  });
}

function planOutsideTerm(event: Cashflow, term: Timeline["contributions"]) {
  return event.cents > 0 && event.kind === "regular" && term.kind === "regular"
    && (event.month < term.first || event.month > term.last);
}

/** A2 has no contract allocation. Only a sole relevant contract-year can use its draft. */
function legacyOwnYears(data: FundingEvidence, plan: CustomerPlan | null, term: Timeline["contributions"] | undefined,
  payments: ReturnType<typeof customerPayments>, prior: BoundFundingEvidence["boundOwnYearConflicts"]) {
  const relevant = new Set([...data.submittedOwnYears.keys(), ...data.openOwnYears.keys(), ...prior.keys()]);
  const posted = new Map<string, bigint>();
  for (const event of data.bookedOwnPayments) {
    const key = ownPaymentYear(event);
    relevant.add(key);
    const proof = data.submittedOwnYears.get(key);
    if (proof && data.bookedOwnOwners.get(event.id) === proof.personId && !data.unresolvedOwnIds.has(event.id)) {
      posted.set(key, (posted.get(key) ?? 0n) + BigInt(event.cents));
    }
  }
  const scope = new Map<number, number>();
  for (const key of relevant) {
    const [, year]: [string, number] = JSON.parse(key);
    scope.set(year, (scope.get(year) ?? 0) + 1);
  }
  const assessment = new Map<string, boolean>();
  for (const [key, proof] of data.submittedOwnYears) {
    const { year, cents, personId } = proof;
    const documented = data.documentedYears.get(key);
    const actual = posted.get(key) ?? 0n;
    let planned = 0n;
    if (term?.kind === "regular" && plan && payments.status === "valid") {
      const months = Math.min(monthIndex(term.last), year * 12 + 11) - Math.max(monthIndex(term.first), year * 12) + 1;
      planned = BigInt(Math.max(months, 0)) * BigInt(payments.monthly);
      if (Number(payments.remainderMonth.slice(0, 4)) === year) planned += BigInt(payments.remainder);
      if (plan.capital.oneOffEnabled && Number(plan.capital.oneOffMonth.slice(0, 4)) === year) {
        planned += BigInt(parseEuroCents(plan.capital.oneOff)!);
      }
    }
    const allocated = planned === 0n || (scope.get(year) === 1 && actual === 0n);
    assessment.set(key, proof.verified && documented?.personId === personId && allocated && actual + planned === BigInt(cents));
  }
  return assessment;
}

function reconcileBoundOwnYears(data: FundingEvidence, timeline: Timeline | null, effective: CustomerPlan | null,
  payments: ReturnType<typeof customerPayments>, prior?: BoundFundingEvidence["boundOwnYearConflicts"]) {
  const conflicts = new Map(prior);
  const term = timeline?.contributions;
  const regular = (data.ownPayments ?? []).filter(event => event.cents > 0 && event.kind === "regular");
  const regularYears = new Set(regular.map(ownPaymentYear));
  const lateYears = new Set(term ? regular.filter(event => planOutsideTerm(event, term)).map(ownPaymentYear) : []);
  const legacy = data.ownPayments === null ? legacyOwnYears(data, effective, term, payments, conflicts) : null;
  for (const [key, conflict] of conflicts) {
    const proof = data.submittedOwnYears.get(key);
    const consistent = data.ownPayments === null ? !conflict.requiresCalendar && legacy?.get(key) === true
      : !lateYears.has(key) && (term?.kind === "regular" || !regularYears.has(key));
    if (proof?.verified && (conflict.personId === null || conflict.personId === proof.personId)
      && !data.openOwnYears.has(key) && consistent) conflicts.delete(key);
  }
  const record = (key: string, requiresCalendar: boolean) => {
    const before = conflicts.get(key);
    if (before && (before.requiresCalendar || !requiresCalendar)) return;
    conflicts.set(key, { requiresCalendar, personId: before?.personId ?? data.openOwnYears.get(key)?.personId ?? data.documentedYears.get(key)?.personId
      ?? data.submittedOwnYears.get(key)?.personId ?? null });
  };
  for (const key of lateYears) record(key, true);
  for (const [key, consistent] of legacy ?? []) {
    if (!consistent) record(key, false);
  }
  return prior && conflicts.size === prior.size && [...conflicts].every(([key, conflict]) => prior.get(key) === conflict) ? prior : conflicts;
}

export function importBoundFunding(plan: CustomerPlan, timing: TimelineDraft, data: FundingEvidence, previous: BoundFundingEvidence | null) {
  const sameRegister = previous?.data.register.registerVersion === data.register.registerVersion;
  const { timeline, effective, payments } = timedPaymentBasis(plan, timing);
  const boundOwnYearConflicts = reconcileBoundOwnYears(data, timeline, effective, payments, previous?.boundOwnYearConflicts);
  if (sameRegister && boundOwnYearConflicts === previous.boundOwnYearConflicts) {
    return previous.data === data ? previous : { ...previous, data };
  }
  const basis = effective && payments.status === "valid" && timing.mode !== "holdings_only" ? fundingBasis(effective) : null;
  const currentOpening = { cents: parseEuroCents(plan.capital.initial), month: plan.capital.start };
  const openingContexts = new Map(previous?.openingContexts);
  const proof = data.register.opening;
  for (const record of [proof, data.ownOpening]) {
    if (record && !openingContexts.has(record.id)) openingContexts.set(record.id, currentOpening);
  }
  const opening = data.ownOpening ? openingContexts.get(data.ownOpening.id)! : previous?.opening ?? currentOpening;
  const next: BoundFundingEvidence = { data, basis,
    draftBasis: effective && payments.status === "valid" ? fundingBasis(plan) : null, opening, openingContexts, boundOwnYearConflicts, activation: null };
  // Uploading a prepared dossier with a chosen schedule is an explicit submission.
  // Replays of that schedule after invalidation need a fresh choice.
  const submitted = data.register.hypothesis;
  const known = submitted && previous?.data.selectedSchedules.has(submitted.version);
  const binding = hypothesisBinding(plan, timeline, next);
  const activation = !known || previous?.activation === binding ? binding : null;
  return { ...next, activation };
}

export function hypothesisBinding(plan: CustomerPlan, timeline: Timeline | null, bound: BoundFundingEvidence | null) {
  if (!timeline || !bound?.data.register.hypothesis || !currentBoundFunding(plan, timeline, bound)
    || !bound.data.hypothesisSupported || bound.data.grantConflicts.length > 0
    || !grantOpeningCurrent(plan, timeline, bound)
    || effectiveOwnPayments(plan, timeline, bound).issue) return null;
  return jsonHash([bound.basis, bound.data.register.registerVersion, bound.data.register.hypothesis.scheduleRevision,
    parseEuroCents(plan.capital.initial), timingBasis(timeline)]);
}

export function retainHypothesis(plan: CustomerPlan, timing: TimelineDraft, bound: BoundFundingEvidence | null) {
  if (!bound?.activation || bound.activation === hypothesisBinding(plan, timedPaymentBasis(plan, timing).timeline, bound)) return bound;
  return { ...bound, activation: null };
}

export function boundFundingRegister(plan: CustomerPlan, timeline: Timeline, bound: BoundFundingEvidence,
  ownIssue = effectiveOwnPayments(plan, timeline, bound).issue) {
  const active = Boolean(!ownIssue && bound.activation && bound.activation === hypothesisBinding(plan, timeline, bound));
  const openingCurrent = grantOpeningCurrent(plan, timeline, bound);
  const register = fundingRegisterForCase(bound.data, currentBoundFunding(plan, timeline, bound), openingCurrent, active);
  const issues = [...bound.data.grantConflicts, ...(ownIssue ? [open(ownIssue, "ownPayments")] : [])];
  return issues.length ? { ...register, claimIssues: [...(register.claimIssues ?? []), ...issues] } : register;
}

export function effectiveOwnPayments(plan: CustomerPlan, timeline: Timeline, bound: BoundFundingEvidence | null,
  valuationEnd = timeline.valuationEnd) {
  const effective = effectivePaymentPlan(plan, timeline);
  const shared = customerPayments(effective);
  requireAvd(shared.status === "valid", "OWN_PAYMENT_INVALID", shared.status === "invalid_input" ? shared.field : "payments");
  const months = valuationMonths({ ...timeline, valuationEnd });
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
    if (plan.capital.oneOffEnabled && period.has(plan.capital.oneOffMonth)) {
      const cents = parseEuroCents(plan.capital.oneOff);
      requireAvd(cents !== null, "OWN_PAYMENT_INVALID", "oneOff");
      append(plan.capital.oneOffMonth, cents, "special", "one-off");
    }
  }

  const history = bound?.data.bookedOwnPayments ?? [];
  const opening = bound && openingMatches(plan, timeline, bound);
  const initial = parseEuroCents(plan.capital.initial);
  const belongsToCase = (event: Cashflow) => bound?.data.bookedOwnOwners.has(event.id);
  const byId = new Map(history.map(event => [event.id, event]));
  const included = new Set<string>();
  let openingOpen = bound?.data.ownOpeningUnknown === true;
  for (const id of bound?.data.ownOpening?.includedOwnPaymentIds ?? []) {
    const event = byId.get(id);
    // No supplied evidence can reconcile a positive included payment to a
    // zero opening balance. A future event cannot be part of that balance.
    if (!event || !belongsToCase(event) || bound?.data.unresolvedOwnIds.has(id)
      || !opening || event.month > timeline.valuationStart || (initial === 0 && event.cents > 0)) {
      openingOpen = true;
    } else {
      included.add(id);
    }
  }
  const booked = history.filter(event => belongsToCase(event) && period.has(event.month) && !included.has(event.id));
  openingOpen ||= initial !== 0 && booked.some(event => event.cents > 0 &&
    (!opening || event.month === timeline.valuationStart && !bound?.data.ownOpening));
  const byMonth = new Map<string, Cashflow[]>();
  for (const event of usesDossier ? history : booked) if (event.cents > 0) {
    const sameMonth = byMonth.get(event.month);
    if (sameMonth) sameMonth.push(event);
    else byMonth.set(event.month, [event]);
  }
  const candidates = usesDossier ? imported.filter(event => event.amountEvidence.class === "S") : planned;
  const overlap = candidates.some(event => event.cents > 0 && byMonth.get(event.month)?.some(actual =>
    actual.contractId === null || event.contractId === null || event.contractId === actual.contractId));
  const plannedOutOfTerm = usesDossier && candidates.some(event => planOutsideTerm(event, domain));
  const bookedYears = new Set(history.filter(event => belongsToCase(event) && event.cents > 0).map(event => event.month.slice(0, 4)));
  const unallocatedDraft = !usesDossier && planned.some(event => event.cents > 0 && bookedYears.has(event.month.slice(0, 4)));
  const recorded = [...(bound?.data.openOwnYears.values() ?? [])];
  const recordedIssue = recorded.some(conflict => conflict.reason === "OWN_PLAN_OVERLAP_OPEN") ? "OWN_PLAN_OVERLAP_OPEN"
    : recorded.length || bound?.boundOwnYearConflicts.size ? "OWN_CONTRACT_YEAR_OPEN" : null;
  const issue = openingOpen ? "OWN_OPENING_OVERLAP_OPEN" : recordedIssue ?? (overlap ? "OWN_PLAN_OVERLAP_OPEN"
    : plannedOutOfTerm || unallocatedDraft ? "OWN_CONTRACT_YEAR_OPEN" : null);
  return { booked, planned, issue, events: issue ? null : [...booked, ...planned], usesDossier };
}

export const ownPaymentIssueText = (issue: string) => {
  if (issue === "OWN_OPENING_OVERLAP_OPEN") return "Eigenzahlungen offen. Bitte belegen, welche Zahlungen im Anfangsbestand enthalten sind.";
  if (issue === "OWN_CONTRACT_YEAR_OPEN") return "Eigenzahlungen offen. Bitte die Zahlungen je Vertrag und Förderjahr mit der Akte abgleichen.";
  return "Eigenzahlungen offen. Bitte die Überschneidung zwischen belegten Zahlungen und Beitragsentwurf klären.";
};

export function premiumPaymentInputs(plan: CustomerPlan, caseId: string, selection: SelectedFunding | null,
  dates: Timeline | undefined, bound: BoundFundingEvidence | null, valuationEnd?: string) {
  const { start, end } = plan.capital;
  const preliminary: Timeline = dates ?? { valuationStart: start, valuationEnd: end,
    contributions: { kind: "regular", first: start, last: end }, finalFundingYear: null, payoutStart: null };
  const effective = effectivePaymentPlan(plan, preliminary);
  const selected = preliminary.contributions.kind === "regular" ? matchingFunding(effective, selection, preliminary) : null;
  // The projection window scopes cashflows. The original plan still binds funding approvals.
  const { events, booked, issue: ownIssue } = effectiveOwnPayments(plan, preliminary, bound, valuationEnd);
  const historicalOnly = ownIssue === "OWN_CONTRACT_YEAR_OPEN" || ownIssue === "OWN_PLAN_OVERLAP_OPEN";
  const own = events ?? (historicalOnly ? booked : null);
  requireAvd(own, ownIssue ?? "OWN_PAYMENT_INVALID", "ownPayments");
  const activeFunding = bound ? boundFundingRegister(plan, preliminary, bound, ownIssue)
    : selected?.caseId === caseId ? selected.register : null;
  const timeline = { ...preliminary, valuationEnd: valuationEnd ?? preliminary.valuationEnd,
    finalFundingYear: dates ? preliminary.finalFundingYear : activeFunding?.hypothesis?.lastYear ?? null };
  const initial = parseEuroCents(plan.capital.initial);
  requireAvd(initial !== null, "OPENING_INVALID", "initial");
  return { savings: { caseId, timeline, openingCents: initial, openingVersion: jsonHash(initial), own, funding: activeFunding }, ownIssue, historicalOnly, booked };
}

export function premiumPriceTerms(terms: Pick<PremiumTerms, "valueBasis" | "inflation" | "inflationText" | "priceMonth">) {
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
  return { price, inflation };
}

export function buildPremiumDraft(plan: CustomerPlan, caseId: string, caseRevision: string, terms: PremiumTerms,
  selection: SelectedFunding | null, dates?: Timeline, bound: BoundFundingEvidence | null = null, product: ProductDraft | null = null): PremiumDraft {
  const { savings, ownIssue, historicalOnly, booked } = premiumPaymentInputs(plan, caseId, selection, dates, bound);
  const { timeline, funding: activeFunding } = savings;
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
    if (activeFunding?.booked.length || historicalOnly && booked.length) add("NEUTRAL", "NUR_BELEGTE_HISTORIE", offset);
    if (activeFunding && (terms.compareWithout || !activeFunding.hypothesis)) add("NEUTRAL", "OHNE_ZULAGEN", offset);
    if (plan.capital.referenceEnabled) add("ETF_BRUTTO", "OHNE_ZULAGEN", offset);
  }
  const configured = product ? productCurves(product, timeline, caseId, { valueBasis: terms.valueBasis,
    perspective: activeFunding ? "BEDINGT_KOMBINIERT" : "OHNE_ZULAGEN", scenarioVersion: marketVersion, returnEvidence: evidence }, rate) : null;
  if (configured) curves.push(...configured.curves);
  return { caseRevision, savings: { ...savings, profiles: configured?.profiles ?? [] },
    curves: historicalOnly ? curves.map(curve => curve.perspective === "NUR_BELEGTE_HISTORIE" ? curve
      : { ...curve, blocked: open(ownIssue ?? "OWN_PAYMENT_INVALID", "ownPayments") }) : curves, ...premiumPriceTerms(terms) };
}
