import { distinctRegister } from "./premium-funding";
import type { Cashflow } from "./premium-contract";
import type { PersonYearInput } from "./premium-entitlement";

const contractYear = (contractId: string | null, year: number | string) => JSON.stringify([contractId, Number(year)]);
const paymentYear = (event: Cashflow) => contractYear(event.contractId, event.month.slice(0, 4));
type AnnualBasis = { readonly personId: string; readonly cents: number; readonly verified: boolean };
type OwnIssue = "OWN_CONTRACT_YEAR_OPEN" | "OWN_PLAN_OVERLAP_OPEN";
type AnnualConflict = { readonly reason: OwnIssue; readonly requiresPlan: boolean; readonly personId: string | null };

export interface OwnPaymentEvidence {
  readonly ownPayments: readonly Cashflow[] | null;
  readonly bookedOwnPayments: readonly Cashflow[];
  readonly bookedOwnOwners: ReadonlyMap<string, string>;
  readonly unresolvedOwnIds: ReadonlySet<string>;
  readonly annualOwnCents: ReadonlyMap<number, readonly number[]>;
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

  const currentYears = new Map<string, AnnualBasis>();
  const annualOwnCents = new Map<number, number[]>();
  for (const person of people) {
    const amounts = annualOwnCents.get(person.year) ?? [];
    for (const contract of person.contracts) {
      currentYears.set(contractYear(contract.id, person.year), { personId: person.personId, cents: contract.ownCents,
        verified: contract.eligibility.class === "B" && person.contractScope?.class === "B" });
      amounts.push(contract.ownCents);
    }
    annualOwnCents.set(person.year, amounts);
  }
  const documentedYears = new Map(previous?.documentedYears);
  for (const [key, current] of currentYears) {
    const before = documentedYears.get(key);
    if (current.verified && (!before || before.personId === current.personId)) documentedYears.set(key, current);
  }

  const openOwnYears = new Map(previous?.openOwnYears);
  const bookedOwnOwners = new Map(previous?.bookedOwnOwners);
  const unresolvedOwnIds = new Set<string>();
  const totals = new Map<string, bigint>();
  const bookedMonths = new Set<string>();
  const overlaps = new Set<string>();
  const plannedYears = new Set<string>();
  const invalidYears = new Set<string>();
  const checkedYears = new Set(currentYears.keys());
  const existingIds = new Set(previous?.bookedOwnPayments.map(event => event.id));
  for (const event of bookedOwnPayments) {
    const key = paymentYear(event);
    if (!existingIds.has(event.id)) checkedYears.add(key);
    if (event.cents > 0) bookedMonths.add(JSON.stringify([event.contractId, event.month]));
    const owner = documentedYears.get(key)?.personId;
    if (owner !== undefined && !bookedOwnOwners.has(event.id)) bookedOwnOwners.set(event.id, owner);
    const current = currentYears.get(key);
    if (!bookedOwnOwners.has(event.id) || current && bookedOwnOwners.get(event.id) !== current.personId) {
      unresolvedOwnIds.add(event.id);
      invalidYears.add(key);
    }
    totals.set(key, (totals.get(key) ?? 0n) + BigInt(event.cents));
  }
  for (const event of ownPayments ?? []) {
    const key = paymentYear(event);
    checkedYears.add(key);
    plannedYears.add(key);
    if (!currentYears.has(key)) {
      unresolvedOwnIds.add(event.id);
      invalidYears.add(key);
    }
    if (event.cents > 0 && bookedMonths.has(JSON.stringify([event.contractId, event.month]))) overlaps.add(key);
    totals.set(key, (totals.get(key) ?? 0n) + BigInt(event.cents));
  }
  for (const key of checkedYears) {
    const current = currentYears.get(key);
    const expected = current ?? documentedYears.get(key);
    const compare = ownPayments !== null || totals.has(key);
    const total = totals.get(key) ?? 0n;
    const prior = openOwnYears.get(key);
    const reason = overlaps.has(key) ? "OWN_PLAN_OVERLAP_OPEN"
      : invalidYears.has(key) || compare && (!expected || total !== BigInt(expected.cents)) ? "OWN_CONTRACT_YEAR_OPEN" : null;
    if (reason) {
      openOwnYears.set(key, { reason, requiresPlan: plannedYears.has(key) || prior?.requiresPlan === true,
        personId: prior?.personId ?? documentedYears.get(key)?.personId ?? current?.personId ?? null });
    } else if (current?.verified && compare && (!prior?.personId || prior.personId === current.personId)
      && (ownPayments !== null || !prior?.requiresPlan)) {
      // Omission cannot settle a recorded discrepancy. A booked-only correction can
      // settle a legacy account; replacing an explicit plan needs an explicit plan.
      openOwnYears.delete(key);
    }
  }
  // A previously disputed owner remains unusable for opening inclusion when its
  // contract year is omitted, even though the original posted payment survives.
  for (const event of bookedOwnPayments) {
    if (!currentYears.has(paymentYear(event)) && previous?.unresolvedOwnIds.has(event.id)) unresolvedOwnIds.add(event.id);
  }
  return { ownPayments, bookedOwnPayments, bookedOwnOwners, unresolvedOwnIds, annualOwnCents, documentedYears, openOwnYears };
}
