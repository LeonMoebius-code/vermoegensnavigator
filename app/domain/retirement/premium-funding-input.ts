import { jsonHash } from "../case/recovery-hash";
import { copyAvd, description, id, integer, list, nullable, oneOf, requireAvd, shape } from "./avd-data";
import { allocationPartId, calculatePersonalFunding, grantEvidence, personYearList } from "./premium-entitlement";
import { bookingAssignmentReference, childYearKey, claimId, claimVersion, deriveFunding, distinctRegister, reversalAssignmentReference, settlementReference,
  type Claim, type FundingRegister, type Hypothesis } from "./premium-funding";
import { open, type Open } from "./premium-contract";
import { unorderedFundingFacts } from "./premium-funding-identity";
import { reconcileOwnPayments, type OwnPaymentEvidence } from "./premium-own-evidence";

const cents = integer(0, Number.MAX_SAFE_INTEGER);
const year = integer(100, 9999);
const month = (input: unknown, at: string) => {
  requireAvd(typeof input === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(input) && input >= "0100-01", "invalid_month", at);
  return input;
};
const bookedEvidence = shape({ class: oneOf("B"), source: description, version: id });
const key = shape({ personId: id, year, component: oneOf("base", "child", "bonus"), childId: nullable(id), bonusLifetimeKey: nullable(id) });
const claim = shape({ key, claimRevision: id, regimeVersion: id, sourceVersion: id,
  amount: nullable(shape({ cents, evidence: grantEvidence })), eligibility: nullable(grantEvidence),
  parts: list(shape({ id, contractId: id, allocationId: id, allocationVersion: id, cents, evidence: grantEvidence }), 10),
  supersedes: nullable(id), reconciliationGroup: nullable(id) });
const bookingFields = { id, externalId: id, claim: id, claimVersion: id, kind: oneOf("grant"), contractId: nullable(id),
  partId: nullable(id), allocationId: nullable(id), month, cents: integer(-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
  bookingVersion: id, reverses: nullable(id), openingInclusion: nullable(id), amountEvidence: bookedEvidence };
const bookingWithoutAllocation = shape(bookingFields);
const bookingWithAllocation = shape({ ...bookingFields, allocation: shape({ kind: oneOf("weights"),
  weightsBps: list(integer(0, 10000), 30, 1), evidence: bookedEvidence }) });
function booking(input: unknown, at: string) {
  return input && typeof input === "object" && Object.hasOwn(input, "allocation")
    ? bookingWithAllocation(input, at) : bookingWithoutAllocation(input, at);
}
const scheduleEventFields = { personId: id, year, component: oneOf("base", "child", "bonus"), childId: nullable(id),
  contractId: id, month, cents, confirmedBookingIds: list(id, 500) };
const wholeScheduleEvent = shape(scheduleEventFields);
const partScheduleEvent = shape({ ...scheduleEventFields, part: id });
const scheduleEvent = (input: unknown, at: string) => input && typeof input === "object" && Object.hasOwn(input, "part")
  ? partScheduleEvent(input, at) : wholeScheduleEvent(input, at);
const schedule = nullable(shape({ version: id, firstYear: year, lastYear: year, events: list(scheduleEvent, 1000) }));
const payment = shape({ id, contractId: id, month, cents, kind: oneOf("regular", "special"), amountEvidence: grantEvidence });
const openingFields = { id, includedBookingIds: list(id, 500), composition: oneOf("known", "open") };
const openingWithOwn = shape({ ...openingFields, includedOwnPaymentIds: list(id, 3500) });
const openingWithoutOwn = shape(openingFields);
const opening = nullable((input: unknown, at: string) => input && typeof input === "object" && Object.hasOwn(input, "includedOwnPaymentIds")
  ? openingWithOwn(input, at) : openingWithoutOwn(input, at));
const dossierFields = { format: oneOf("avd.funding-evidence.v1"), personYears: personYearList,
  historicClaims: list(claim, 500), bookings: list(booking, 2000), chosenSchedule: schedule,
  opening,
  settlements: list(shape({oldBookingId: id, childYearKey: id, evidence: bookedEvidence, month}), 500),
  ownPayments: nullable(list(payment, 3500)) };
const bookingAssignments = list(shape({ bookingId: id, bookingVersion: id, sourceClaimVersion: id,
  claimVersion: id, partId: id, allocationId: id, allocationVersion: id, effectiveMonth: month, evidence: bookedEvidence }), 2000);
const reversalAssignments = list(shape({ reversalId: id, reversalVersion: id, originalId: id, originalVersion: id,
  effectiveMonth: month, evidence: bookedEvidence }), 2000);

export interface FundingEvidence extends OwnPaymentEvidence {
  readonly people: ReturnType<typeof calculatePersonalFunding>;
  readonly register: FundingRegister;
  readonly ownOpening: { readonly id: string; readonly includedOwnPaymentIds: readonly string[] } | null;
  readonly hypothesisSupported: boolean;
  readonly grantConflicts: readonly Open[];
  readonly ownOpeningUnknown: boolean;
  readonly ownOpeningVersions: ReadonlyMap<string, string>;
  readonly selectedSchedules: ReadonlyMap<string, NonNullable<FundingRegister["hypothesis"]>>;
}

const normalizedClaim = (claim: Claim) => ({ ...claim, parts: unorderedFundingFacts(claim.parts, part => part.id) });

export function readFundingEvidence(input: unknown, previous: FundingEvidence | null = null): FundingEvidence {
  const payload = copyAvd(input);
  const fields = {
    ...dossierFields,
    ...(payload && typeof payload === "object" && Object.hasOwn(payload, "bookingAssignments") ? { bookingAssignments } : {}),
    ...(payload && typeof payload === "object" && Object.hasOwn(payload, "reversalAssignments") ? { reversalAssignments } : {}),
  };
  const { bookingAssignments: incomingAssignments = [], reversalAssignments: incomingReversals = [], ...data } =
    shape(fields)(payload, "förderakte");
  const people = calculatePersonalFunding(data.personYears);
  const active = people.flatMap(p => p.claims).map(normalizedClaim);
  const historic = previous?.register.claims ?? [];
  const booked = distinctRegister([...(previous?.register.booked ?? []), ...data.bookings], b => b.externalId, "bookings");
  const settlements = distinctRegister([...(previous?.register.disjointSettlements ?? []), ...data.settlements],
    s => jsonHash([s.oldBookingId, s.childYearKey]), "settlements");
  const assignments = distinctRegister([...(previous?.register.bookingAssignments ?? []), ...incomingAssignments],
    bookingAssignmentReference, "booking assignments");
  const reversals = distinctRegister([...(previous?.register.reversalAssignments ?? []), ...incomingReversals],
    reversalAssignmentReference, "reversal assignments");
  const claims = distinctRegister([...historic, ...data.historicClaims.map(normalizedClaim), ...active], claimVersion, "claims");
  const knownClaims = new Set(claims.map(claimVersion));
  const referencedClaims = new Set(booked.map(event => event.claimVersion));
  const activeVersions = new Set(active.map(claimVersion));
  const assignmentTargets = new Set(assignments.map(proof => proof.claimVersion));
  const claimAliases = new Map(previous?.register.claimAliases);
  if ([...referencedClaims].some(reference => !knownClaims.has(reference))
    || [...assignmentTargets].some(reference => !activeVersions.has(reference) && !claimAliases.has(reference))) {
    // v1 dossiers may refer to identities calculated before normalization.
    // Preserve original booking and proof references in the deposited history.
    const canonicalByClaim = new Map(active.map(claim => [claimId(claim.key), claimVersion(claim)]));
    for (const era of [true, "n6"] as const) {
      for (const { claims: originals } of calculatePersonalFunding(data.personYears, era)) {
        for (const claim of originals) {
          const from = claimVersion(claim), to = canonicalByClaim.get(claimId(claim.key));
          if (referencedClaims.has(from) && !knownClaims.has(from)) {
            claims.push(normalizedClaim(claim));
            knownClaims.add(from);
          }
          if (to && from !== to && assignmentTargets.has(from)) claimAliases.set(from, to);
        }
      }
    }
  }
  const s = data.chosenSchedule && { ...data.chosenSchedule, events: unorderedFundingFacts(data.chosenSchedule.events
    .map(event => ({ ...event, confirmedBookingIds: [...event.confirmedBookingIds].sort() }))) };
  const scheduleRevision = s && jsonHash(s);
  const selectedSchedules = new Map(previous?.selectedSchedules);
  const prior = s && selectedSchedules.get(s.version);
  requireAvd(!prior || prior.scheduleRevision === scheduleRevision, "SCHEDULE_VERSION_REUSED", "chosenSchedule.version");
  const submittedEvidence = new Set([...booked.map(event => event.id), ...settlements.map(settlementReference),
    ...assignments.map(bookingAssignmentReference), ...reversals.map(reversalAssignmentReference)]);
  const hypothesis = prior ?? (s ? { version: s.version, scheduleRevision: scheduleRevision!, firstYear: s.firstYear, lastYear: s.lastYear,
    events: s.events.flatMap((event): Hypothesis[] => {
      const c = active.find(c => c.key.personId === event.personId && c.key.year === event.year
        && c.key.component === event.component && c.key.childId === event.childId);
      requireAvd(c, "SCHEDULE_PART_OPEN", event.contractId);
      const partId = "part" in event && typeof event.part === "string" ? allocationPartId(claimId(c.key), event.contractId, event.part) : null;
      const [part, ...others] = c.parts.filter(p => p.contractId === event.contractId && (!partId || p.id === partId));
      requireAvd(part && others.length === 0 && event.cents <= part.cents, "SCHEDULE_PART_OPEN", event.contractId);
      // A plan submitted before its supporting evidence cannot become active on evidence arrival alone.
      if (event.confirmedBookingIds.some(id => !submittedEvidence.has(id))) return [];
      return [{ id: jsonHash([s.version, event]), month: event.month, kind: "grant", cents: event.cents,
        contractId: part.contractId, claim: claimId(c.key), claimVersion: claimVersion(c), partId: part.id,
        allocationId: part.allocationId, allocationVersion: part.allocationVersion, hypothesisVersion: s.version,
        scheduleRevision: scheduleRevision!, confirmedBookingIds: event.confirmedBookingIds,
        amountEvidence: { class: "S", source: "Ausdrücklich eingereichter Förderplan", version: s.version } }];
    }) } : null);
  if (hypothesis) selectedSchedules.set(hypothesis.version, hypothesis);
  const own = reconcileOwnPayments(data.personYears, data.ownPayments, previous);
  const openingRecord = data.opening;
  let ownOpening = previous?.ownOpening ?? null;
  let ownOpeningUnknown = previous?.ownOpeningUnknown ?? false;
  const ownOpeningVersions = new Map(previous?.ownOpeningVersions);
  if (openingRecord) {
    const ownRefs = "includedOwnPaymentIds" in openingRecord ? openingRecord.includedOwnPaymentIds as readonly string[] : null;
    if (ownRefs && openingRecord.composition === "known") {
      const includedOwnPaymentIds = ownRefs;
      const known = new Set(own.bookedOwnPayments.map(event => event.id));
      requireAvd(new Set(includedOwnPaymentIds).size === includedOwnPaymentIds.length
        && includedOwnPaymentIds.every(value => known.has(value)), "OWN_OPENING_REFERENCE_OPEN", "opening.includedOwnPaymentIds");
      ownOpening = { id: openingRecord.id, includedOwnPaymentIds: [...includedOwnPaymentIds].sort() };
      ownOpeningUnknown = false;
    } else if (openingRecord.composition === "open") {
      ownOpeningUnknown ||= ownRefs !== null || Boolean(ownOpening?.includedOwnPaymentIds.length);
    }
    const identity = jsonHash([openingRecord.composition, [...openingRecord.includedBookingIds].sort(), ownRefs && [...ownRefs].sort()]);
    requireAvd(!ownOpeningVersions.has(openingRecord.id) || ownOpeningVersions.get(openingRecord.id) === identity,
      "OWN_OPENING_VERSION_REUSED", "opening.id");
    ownOpeningVersions.set(openingRecord.id, identity);
  }
  const content = { claims, activeClaimVersions: active.map(claimVersion), booked, hypothesis,
    ...(claimAliases.size ? { claimAliases: unorderedFundingFacts([...claimAliases]) } : {}),
    opening: openingRecord ? { id: openingRecord.id, composition: openingRecord.composition,
      includedBookingIds: [...openingRecord.includedBookingIds].sort() } : previous?.register.opening ?? null,
    disjointSettlements: settlements, bookingAssignments: assignments, ...(reversals.length ? { reversalAssignments: reversals } : {}),
    claimIssues: [...people.flatMap(p => p.issues),
      ...(own.ownPayments === null && data.personYears.some(p => p.contracts.length > 1) ? [open("OWN_CONTRACT_PLAN_OPEN", "ownPayments")] : [])],
  };
  const window = { from: "0100-01", through: "9999-12", lastFundingYear: null };
  const derived = deriveFunding({ ...content, registerVersion: "" }, window);
  const combined = derived.perspectives.BEDINGT_KOMBINIERT;
  const projected = new Set(combined.payments.filter(event => event.amountEvidence.class === "S").map(event => event.id));
  const hypothesisSupported = Boolean(s && hypothesis && hypothesis.events.length === s.events.length
    && hypothesis.events.every(event => projected.has(event.id)));
  const childGroups = new Set(active.filter(claim => claim.eligibility?.class === "B").map(claim => childYearKey(claim.key)));
  const coveredClaims = new Set(active.filter(claim => claim.eligibility?.class === "B").map(claim => claimId(claim.key)));
  const claimGroups = new Map(claims.map(claim => [claimId(claim.key), childYearKey(claim.key)]));
  const postedClaims = new Set(booked.filter(event => event.cents > 0).map(event => event.claim));
  const grantConflicts = distinctRegister([
    ...combined.issues.filter(issue => issue.reason === "BOOKING_ALLOCATION_OPEN" || issue.reason === "AUSGLEICH_OFFEN"
      || issue.reason === "OPENING_BOOKING_UNKNOWN" || issue.reason === "CHILD_ASSIGNMENT_CONFLICT"
      || issue.reason === "CLAIM_REMAINDER_OPEN" && postedClaims.has(issue.path)),
    // An omitted claim or child-year is not evidence that a discrepancy was resolved.
    ...(previous?.grantConflicts.filter(issue =>
      (issue.reason === "AUSGLEICH_OFFEN" && !childGroups.has(issue.path))
      || (issue.reason === "CLAIM_REMAINDER_OPEN" && !coveredClaims.has(issue.path))
      || (issue.reason === "CHILD_ASSIGNMENT_CONFLICT" && !childGroups.has(claimGroups.get(issue.path) ?? null))) ?? []),
  ], issue => jsonHash(issue), "grant conflicts");
  // Hash the accumulated effective evidence. The raw upload can omit deposited
  // facts or reorder independently identified rows without changing this basis.
  const usedClaims = new Set([...referencedClaims, ...content.activeClaimVersions]);
  const registerVersion = jsonHash([{ ...content, claims: unorderedFundingFacts(claims.filter(claim => usedClaims.has(claimVersion(claim))), claimVersion),
    activeClaimVersions: [...content.activeClaimVersions].sort(), booked: unorderedFundingFacts(booked, event => event.externalId),
    disjointSettlements: unorderedFundingFacts(settlements), bookingAssignments: unorderedFundingFacts(assignments),
    reversalAssignments: unorderedFundingFacts(reversals), claimIssues: unorderedFundingFacts(content.claimIssues) },
    own.ownPayments, own.bookedOwnPayments, unorderedFundingFacts([...own.documentedYears]),
    ...(own.ownPayments === null ? [unorderedFundingFacts([...own.submittedOwnYears])] : []),
    unorderedFundingFacts([...own.bookedOwnOwners]), unorderedFundingFacts([...own.openOwnYears]),
    [...own.unresolvedOwnIds].sort(), ownOpening, ownOpeningUnknown, hypothesisSupported, unorderedFundingFacts(grantConflicts)]);
  if (previous?.register.registerVersion === registerVersion && previous.register.claims.length === claims.length
    && previous.ownOpeningVersions.size === ownOpeningVersions.size) {
    // A dated partial upload can preserve the model yet omit proof needed to clear an open year.
    const sameSubmission = previous.submittedOwnYears.size === own.submittedOwnYears.size
      && [...own.submittedOwnYears].every(([key, proof]) => {
        const prior = previous.submittedOwnYears.get(key);
        return prior?.personId === proof.personId && prior.cents === proof.cents && prior.verified === proof.verified;
      });
    return sameSubmission ? previous : { ...previous, submittedOwnYears: own.submittedOwnYears };
  }
  const register: FundingRegister = { ...content, registerVersion };
  return { ...own, people, register, hypothesisSupported, grantConflicts, ownOpening, ownOpeningUnknown, ownOpeningVersions, selectedSchedules };
}

/** Posted evidence survives changes of assumptions, contribution inputs and legal context. */
export function fundingRegisterForCase(data: FundingEvidence, isCurrent: boolean, openingUnchanged: boolean,
  activeHypothesis = true): FundingRegister {
  if (isCurrent && openingUnchanged) {
    if (activeHypothesis || !data.register.hypothesis) return data.register;
    return { ...data.register, registerVersion: jsonHash([data.register.registerVersion, "hypothesis-deselected"]), hypothesis: null };
  }
  return { ...data.register, registerVersion: jsonHash([data.register.registerVersion, "history-only"]),
    activeClaimVersions: [], claimIssues: [], hypothesis: null, openingContextOpen: !openingUnchanged && Boolean(data.register.opening) };
}
