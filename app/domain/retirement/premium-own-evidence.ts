import { requireAvd } from "./avd-data";
import { distinctRegister } from "./premium-funding";
import type { Cashflow } from "./premium-contract";
import type { PersonYearInput } from "./premium-entitlement";

const contractYear = (contractId: string | null, year: number | string) => JSON.stringify([contractId, Number(year)]);
export const ownPaymentYear = (event: Cashflow) => contractYear(event.contractId, event.month.slice(0, 4));
type AnnualBasis = { readonly personId: string; readonly cents: number; readonly verified: boolean };
type OwnIssue = "OWN_CONTRACT_YEAR_OPEN" | "OWN_PLAN_OVERLAP_OPEN";
type AnnualConflict = { readonly reason: OwnIssue; readonly requiresPlan: boolean; readonly personId: string | null };

export interface OwnPaymentEvidence {
  readonly ownPayments: readonly Cashflow[] | null;
  readonly bookedOwnPayments: readonly Cashflow[];
  readonly bookedOwnOwners: ReadonlyMap<string, string>;
  readonly unresolvedOwnIds: ReadonlySet<string>;
  readonly submittedOwnYears: ReadonlyMap<string, AnnualBasis & { readonly year: number }>;
  readonly documentedYears: ReadonlyMap<string, AnnualBasis>;
  readonly openOwnYears: ReadonlyMap<string, AnnualConflict>;
}

export function reconcileOwnPayments(people: readonly PersonYearInput[], incoming: readonly Cashflow[] | null,
  previous: OwnPaymentEvidence | null): OwnPaymentEvidence {
  const order = (a: Cashflow, b: Cashflow) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  const received = incoming && distinctRegister(incoming, event => event.id, "ownPayments");
  const ownPayments = received?.filter(event => event.amountEvidence.class === "S").sort(order) ?? null;
  const freshBooked = received?.filter(event => event.amountEvidence.class === "B") ?? [];
  const bookedOwnPayments = distinctRegister([...(previous?.bookedOwnPayments ?? []), ...freshBooked],
    event => event.id, "bookedOwnPayments").sort(order);
  distinctRegister([...bookedOwnPayments, ...(ownPayments ?? [])], event => event.id, "ownPayment provenance");

  const currentYears = new Map<string, AnnualBasis & { year: number }>();
  for (const person of people) {
    for (const contract of person.contracts) {
      currentYears.set(contractYear(contract.id, person.year), { personId: person.personId, year: person.year, cents: contract.ownCents,
        verified: contract.eligibility.class === "B" && person.contractScope?.class === "B" });
    }
  }
  const documentedYears = new Map(previous?.documentedYears);
  for (const [key, current] of currentYears) {
    const owner = documentedYears.get(key)?.personId ?? previous?.openOwnYears.get(key)?.personId;
    if (current.verified && (owner == null || owner === current.personId)) {
      documentedYears.set(key, { personId: current.personId, cents: current.cents, verified: current.verified });
    }
  }

  const openOwnYears = new Map(previous?.openOwnYears);
  const bookedOwnOwners = new Map(previous?.bookedOwnOwners);
  const unresolvedOwnIds = new Set<string>();
  const totals = new Map<string, bigint>();
  const bookedMonths = new Set<string>();
  const overlaps = new Set<string>();
  const plannedYears = new Set<string>();
  const invalidYears = new Set<string>();
  const previousPlannedYears = new Set(previous?.ownPayments?.filter(event => event.cents > 0).map(ownPaymentYear));
  for (const event of bookedOwnPayments) {
    const key = ownPaymentYear(event);
    if (event.cents > 0) bookedMonths.add(JSON.stringify([event.contractId, event.month]));
    const owner = documentedYears.get(key)?.personId;
    const current = currentYears.get(key);
    if (owner !== undefined && !bookedOwnOwners.has(event.id)) {
      // A new booking must not inherit a historical owner contradicted by its dossier.
      requireAvd(!current || owner === current.personId, "CONTRACT_OWNER_CONFLICT", key);
      bookedOwnOwners.set(event.id, owner);
    }
    if (!bookedOwnOwners.has(event.id) || current && bookedOwnOwners.get(event.id) !== current.personId
      || !current && previous?.unresolvedOwnIds.has(event.id)) {
      unresolvedOwnIds.add(event.id);
      invalidYears.add(key);
    }
    totals.set(key, (totals.get(key) ?? 0n) + BigInt(event.cents));
  }
  for (const event of ownPayments ?? []) {
    const key = ownPaymentYear(event);
    if (event.cents > 0) plannedYears.add(key);
    if (!currentYears.has(key)) {
      unresolvedOwnIds.add(event.id);
      invalidYears.add(key);
    }
    if (event.cents > 0 && bookedMonths.has(JSON.stringify([event.contractId, event.month]))) overlaps.add(key);
    totals.set(key, (totals.get(key) ?? 0n) + BigInt(event.cents));
  }
  // Years with booked money or an unresolved discrepancy survive omission.
  // A withdrawn projection without postings leaves the scope with its claim.
  const checkedYears = new Set([...currentYears.keys(), ...totals.keys(), ...openOwnYears.keys()]);
  for (const key of checkedYears) {
    const current = currentYears.get(key);
    const documented = documentedYears.get(key);
    const expected = documented ?? current;
    const prior = openOwnYears.get(key);
    const compare = Boolean(current && ownPayments !== null || totals.has(key) || previousPlannedYears.has(key));
    const requiresPlan = plannedYears.has(key) || previousPlannedYears.has(key) || prior?.requiresPlan === true;
    const inconsistent = compare && (!expected || (totals.get(key) ?? 0n) !== BigInt(expected.cents)
      || current && (current.personId !== expected.personId || current.cents !== expected.cents)
      || ownPayments === null && previousPlannedYears.has(key));
    const reason = overlaps.has(key) ? "OWN_PLAN_OVERLAP_OPEN"
      : invalidYears.has(key) || inconsistent ? "OWN_CONTRACT_YEAR_OPEN" : null;
    if (reason) {
      openOwnYears.set(key, { reason, requiresPlan, personId: prior?.personId ?? expected?.personId ?? null });
    } else if (current?.verified && compare && (!prior?.personId || prior.personId === current.personId)
      && (ownPayments !== null || !prior?.requiresPlan)) {
      // Omission cannot settle a recorded discrepancy. A booked-only correction can
      // settle a legacy account; replacing an explicit plan needs an explicit plan.
      openOwnYears.delete(key);
    }
  }
  return { ownPayments, bookedOwnPayments, bookedOwnOwners, unresolvedOwnIds,
    submittedOwnYears: currentYears, documentedYears, openOwnYears };
}
