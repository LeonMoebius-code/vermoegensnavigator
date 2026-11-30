import { jsonHash } from "../case/recovery-hash";
import { copyAvd, description, id, integer, list, nullable, oneOf, requireAvd, shape } from "./avd-data";
import { monthIndex } from "./premium-calendar";
import { allocationPartId, calculatePersonalFunding, grantEvidence, personYearList } from "./premium-entitlement";
import { bookingAssignmentReference, claimId, claimVersion, deriveFunding, distinctRegister, reversalAssignmentReference, settlementReference,
  type FundingRegister, type Hypothesis } from "./premium-funding";
import { open, type Cashflow } from "./premium-contract";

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

export interface FundingEvidence {
  readonly people: ReturnType<typeof calculatePersonalFunding>;
  readonly register: FundingRegister;
  readonly ownPayments: readonly Cashflow[] | null;
  readonly bookedOwnPayments: readonly Cashflow[];
  readonly ownContractOwners: ReadonlyMap<string, string>;
  readonly bookedOwnOwners: ReadonlyMap<string, string>;
  readonly unresolvedOwnIds: ReadonlySet<string>;
  readonly ownYearOpen: boolean;
  readonly annualOwnCents: ReadonlyMap<number, readonly number[]>;
  readonly ownOpening: { readonly id: string; readonly includedOwnPaymentIds: readonly string[] } | null;
  readonly ownOpeningVersions: ReadonlyMap<string, string>;
  readonly selectedSchedules: ReadonlyMap<string, NonNullable<FundingRegister["hypothesis"]>>;
}

const ownContractYear = (contractId: string | null, year: number | string) => JSON.stringify([contractId, Number(year)]);
const paymentYear = (event: Cashflow) => ownContractYear(event.contractId, event.month.slice(0, 4));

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
  const active = people.flatMap(p => p.claims);
  const historic = previous?.register.claims ?? [];
  const claims = distinctRegister([...historic, ...data.historicClaims, ...active], claimVersion, "claims");
  const booked = distinctRegister([...(previous?.register.booked ?? []), ...data.bookings], b => b.externalId, "bookings");
  const settlements = distinctRegister([...(previous?.register.disjointSettlements ?? []), ...data.settlements],
    s => jsonHash([s.oldBookingId, s.childYearKey]), "settlements");
  const assignments = distinctRegister([...(previous?.register.bookingAssignments ?? []), ...incomingAssignments],
    bookingAssignmentReference, "booking assignments");
  const reversals = distinctRegister([...(previous?.register.reversalAssignments ?? []), ...incomingReversals],
    reversalAssignmentReference, "reversal assignments");
  const s = data.chosenSchedule;
  const selectedSchedules = new Map(previous?.selectedSchedules);
  const prior = s && selectedSchedules.get(s.version);
  requireAvd(!prior || prior.scheduleRevision === jsonHash(s), "SCHEDULE_VERSION_REUSED", "chosenSchedule.version");
  const submittedEvidence = new Set([...booked.map(event => event.id), ...settlements.map(settlementReference),
    ...assignments.map(bookingAssignmentReference), ...reversals.map(reversalAssignmentReference)]);
  const hypothesis = prior ?? (s ? { version: s.version, scheduleRevision: jsonHash(s), firstYear: s.firstYear, lastYear: s.lastYear,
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
        scheduleRevision: jsonHash(s), confirmedBookingIds: event.confirmedBookingIds,
        amountEvidence: { class: "S", source: "Ausdrücklich eingereichter Förderplan", version: s.version } }];
    }) } : null);
  if (hypothesis) selectedSchedules.set(hypothesis.version, hypothesis);
  const byId = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  const ownPayments = data.ownPayments === null ? null : distinctRegister(data.ownPayments, p => p.id, "ownPayments").sort(byId);
  const bookedOwnPayments = distinctRegister([...(previous?.bookedOwnPayments ?? []),
    ...(ownPayments ?? []).filter(event => event.amountEvidence.class === "B")], event => event.id, "bookedOwnPayments").sort(byId);
  distinctRegister([...bookedOwnPayments, ...(ownPayments ?? [])], event => event.id, "ownPayment provenance");
  const contractYears = new Map(data.personYears.flatMap(person => person.contracts
    .map(contract => [ownContractYear(contract.id, person.year), { personId: person.personId, cents: contract.ownCents,
      verified: contract.eligibility.class === "B" && person.contractScope?.class === "B" }] as const)));
  const annualOwnCents = new Map<number, number[]>();
  for (const person of data.personYears) {
    const amounts = annualOwnCents.get(person.year) ?? [];
    for (const contract of person.contracts) amounts.push(contract.ownCents);
    annualOwnCents.set(person.year, amounts);
  }
  const ownContractOwners = new Map(previous?.ownContractOwners);
  for (const [key, current] of contractYears) {
    if (current.verified && !ownContractOwners.has(key)) ownContractOwners.set(key, current.personId);
  }
  const bookedOwnOwners = new Map(previous?.bookedOwnOwners);
  const unresolvedOwnIds = new Set<string>();
  const annualEvents = [...bookedOwnPayments, ...(ownPayments ?? []).filter(event => event.amountEvidence.class === "S")];
  const totals = new Map<string, bigint>();
  for (const event of annualEvents) {
    const key = paymentYear(event);
    const current = contractYears.get(key);
    if (event.amountEvidence.class === "B") {
      const owner = ownContractOwners.get(key);
      if (owner !== undefined && !bookedOwnOwners.has(event.id)) bookedOwnOwners.set(event.id, owner);
      if (!bookedOwnOwners.has(event.id) || current && bookedOwnOwners.get(event.id) !== current.personId) {
        unresolvedOwnIds.add(event.id);
        continue;
      }
    } else if (!current) {
      unresolvedOwnIds.add(event.id);
      continue;
    }
    totals.set(key, (totals.get(key) ?? 0n) + BigInt(event.cents));
  }
  let ownYearOpen = unresolvedOwnIds.size > 0;
  for (const [key, expected] of contractYears) {
    // A legacy dossier without a dated own-payment plan can still use the
    // existing single-contract draft path when no posted payments need reconciliation.
    if ((ownPayments !== null || totals.has(key)) && (totals.get(key) ?? 0n) !== BigInt(expected.cents)) ownYearOpen = true;
  }
  const openingRecord = data.opening;
  let ownOpening = previous?.ownOpening ?? null;
  const ownOpeningVersions = new Map(previous?.ownOpeningVersions);
  if (openingRecord) {
    ownOpening = null;
    if ("includedOwnPaymentIds" in openingRecord && openingRecord.composition === "known") {
      const includedOwnPaymentIds = openingRecord.includedOwnPaymentIds as readonly string[];
      const known = new Set(bookedOwnPayments.map(event => event.id));
      requireAvd(new Set(includedOwnPaymentIds).size === includedOwnPaymentIds.length
        && includedOwnPaymentIds.every(value => known.has(value)), "OWN_OPENING_REFERENCE_OPEN", "opening.includedOwnPaymentIds");
      ownOpening = { id: openingRecord.id, includedOwnPaymentIds: [...includedOwnPaymentIds].sort() };
    }
    const identity = jsonHash([openingRecord.composition, [...openingRecord.includedBookingIds].sort(), ownOpening]);
    requireAvd(!ownOpeningVersions.has(openingRecord.id) || ownOpeningVersions.get(openingRecord.id) === identity,
      "OWN_OPENING_VERSION_REUSED", "opening.id");
    ownOpeningVersions.set(openingRecord.id, identity);
  }
  const register: FundingRegister = { registerVersion: jsonHash([{ ...data, ownPayments }, bookedOwnPayments, [...bookedOwnOwners].sort(),
    booked, settlements, assignments, ...(reversals.length ? [reversals] : [])]), claims,
    activeClaimVersions: active.map(claimVersion), booked, hypothesis, opening: openingRecord ? { id: openingRecord.id, composition: openingRecord.composition,
      includedBookingIds: openingRecord.includedBookingIds } : previous?.register.opening ?? null,
    disjointSettlements: settlements, bookingAssignments: assignments, ...(reversals.length ? { reversalAssignments: reversals } : {}), claimIssues: [
      ...people.flatMap(p => p.issues),
      ...(ownPayments === null && data.personYears.some(p => p.contracts.length > 1) ? [open("OWN_CONTRACT_PLAN_OPEN", "ownPayments")] : []),
    ] };
  const window = { from: "0100-01", through: "9999-12", lastFundingYear: null };
  deriveFunding(register, window); // Reject malformed historical identities before adopting any part.
  if (ownPayments) for (const event of ownPayments) monthIndex(event.month);
  return { people, register, ownPayments, bookedOwnPayments, ownContractOwners, bookedOwnOwners, unresolvedOwnIds, ownYearOpen, annualOwnCents,
    ownOpening, ownOpeningVersions, selectedSchedules };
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
