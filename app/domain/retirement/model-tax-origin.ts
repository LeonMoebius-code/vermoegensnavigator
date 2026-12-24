import { euros, outputCents, sumBalances } from "./model-decimal";
import type { Cashflow, FundingPerspective } from "./premium-contract";

/** Illustrative contribution treatment, never a contract or contribution-basis proof. */
export type ModelTaxYear = { readonly year: number; readonly own: number | null;
  readonly status: "direct" | "indirect" | "ineligible" | "open"; readonly eligibleModel: boolean };
export type OriginParts = readonly [bigint, bigint, bigint];
const empty = (): OriginParts => [0n, 0n, 0n];
const add = (a: OriginParts, b: OriginParts): OriginParts => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];

/** Allocate the new balance proportionally, conserving the internal fixed point. */
function proportional(value: bigint, parts: OriginParts): OriginParts {
  const total = sumBalances(parts);
  if (!total) return [0n, 0n, value];
  const first = (value * parts[0] + total / 2n) / total;
  const second = (value * (parts[0]+parts[1]) + total / 2n) / total;
  return [first, second-first, value-second];
}

export function modelOriginPayments(own: readonly Cashflow[], years: readonly ModelTaxYear[], perspective: FundingPerspective) {
  const result = new Map<string, OriginParts>();
  const byYear = new Map<number, Cashflow[]>();
  for (const event of own) {
    if (event.amountEvidence.class !== "S" || !["A2-savings-plan","B3-modeled-own"].includes(event.amountEvidence.source)
      || event.kind === "tax_reinvestment" || event.cents < 0) continue;
    const year = Number(event.month.slice(0,4));
    const entries = byYear.get(year) ?? [];
    entries.push(event);
    byYear.set(year, entries);
  }
  for (const year of years) {
    const entries = byYear.get(year.year) ?? [];
    const annual = entries.reduce((sum, event) => sum + event.cents, 0);
    // An extended/shortened valuation window must not silently change the annual basis.
    if (!year.eligibleModel || year.own !== annual || annual > 684000) continue;
    // The model assumes full use of the eligible direct-contribution allowance.
    // No tax deduction, actual allocation, or unused contributions are thereby proven.
    const funded = year.status === "direct" && annual >= 12000 && perspective !== "NUR_BELEGTE_HISTORIE"
      ? Math.min(annual, 180000) : year.status === "ineligible" ? 0 : null;
    if (funded === null || !annual) continue;
    let cumulative = 0n, preceding = 0n;
    for (const event of entries) {
      cumulative += euros(event.cents);
      const target = cumulative * BigInt(funded) / BigInt(annual);
      result.set(event.id, [target-preceding, euros(event.cents)-(target-preceding), 0n]);
      preceding = target;
    }
  }
  return result;
}

/** Shadow accounting: never feeds back into the economic balance. Rebalances
 * transfer provenance proportional to the positions actually sold. */
export class OriginLedger {
  private parts: OriginParts[];
  private unresolved = false;
  constructor(opening: readonly bigint[], private readonly paymentParts: ReadonlyMap<string, OriginParts>) {
    this.parts = opening.map(value => [0n, 0n, value]);
  }
  invalidate() { this.unresolved = true; }
  resize(balances: readonly bigint[]) {
    this.parts = this.parts.map((parts,i) => proportional(balances[i],parts));
  }
  rebalance(balances: readonly bigint[]) {
    let transfers = empty();
    const retained = this.parts.map((parts,i) => {
      const total = sumBalances(parts);
      if (balances[i] >= total) return parts;
      const rest = proportional(balances[i], parts);
      transfers = add(transfers, [parts[0]-rest[0],parts[1]-rest[1],parts[2]-rest[2]]);
      return rest;
    });
    this.parts = retained.map((parts,i) => {
      const need = balances[i]-sumBalances(parts);
      if (need <= 0n) return parts;
      const share = proportional(need,transfers);
      transfers = [transfers[0]-share[0],transfers[1]-share[1],transfers[2]-share[2]];
      return add(parts,share);
    });
  }
  payment(event: Cashflow, before: readonly bigint[], after: readonly bigint[]) {
    if (event.cents < 0) {
      // A reversal must not fabricate a negative funded balance or consume a
      // different origin. When the source cannot be isolated, retain only total.
      if (event.kind === "grant" && this.parts.every((parts,i) => before[i]-after[i] <= parts[0])) {
        this.parts = this.parts.map((parts,i) => [parts[0]-(before[i]-after[i]),parts[1],parts[2]]);
      } else {
        this.unresolved = true;
        this.resize(after);
      }
      return;
    }
    const source = event.kind === "grant" ? [euros(event.cents),0n,0n] as const
      : this.paymentParts.get(event.id) ?? [0n,0n,euros(event.cents)] as const;
    let remaining = source;
    this.parts = this.parts.map((parts,i) => {
      const delta = after[i]-before[i];
      const portion = proportional(delta,remaining);
      remaining = [remaining[0]-portion[0],remaining[1]-portion[1],remaining[2]-portion[2]];
      return add(parts,portion);
    });
  }
  total(): OriginParts {
    const parts = this.parts.reduce(add,empty());
    return this.unresolved ? [0n,0n,sumBalances(parts)] : parts;
  }
}

/** Cumulative rounding preserves the displayed cent-level total. */
export function originCents(parts: OriginParts, month: string, convert: (amount: bigint, month: string) => bigint) {
  const funded = outputCents(convert(parts[0],month),month);
  const known = outputCents(convert(parts[0]+parts[1],month),month);
  const total = outputCents(convert(sumBalances(parts),month),month);
  return { funded, unfunded: known-funded, unknown: total-known };
}
