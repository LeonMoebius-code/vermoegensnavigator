import { requireAvd } from "./avd-data";
import { advanceSavingsMonth, basisPoints, euros, monthlyFactor, outputCents, splitBalance } from "./model-decimal";
import { monthIndex, shiftMonth } from "./premium-calendar";
import { CUSTOMER_RETURN } from "./premium-series";
import { SCALE } from "./projection-decimal";
import type { ScenarioProductId } from "./stress-profiles";

export type TaxPosition = { readonly kind: "funded" | "unfunded" | "unknown"; readonly cents: number | null };
export type PayoutPositions = readonly TaxPosition[];
export type GuaranteeYears = 0 | 10 | 20;
export type Surplus = "immediate" | "dynamic";

const validCents = (value: number) => Number.isSafeInteger(value) && value >= 0;

export function payoutSplit(capitalCents: number, lumpBps: number, at: string) {
  requireAvd(validCents(capitalCents), "PAYOUT_CAPITAL_OPEN", "capital");
  requireAvd(Number.isInteger(lumpBps) && lumpBps >= 0 && lumpBps <= 3000, "PAYOUT_LUMP_INVALID", "lump");
  const [lump] = splitBalance(euros(capitalCents), [lumpBps]);
  const lumpCents = outputCents(lump, at);
  return { capitalCents, lumpCents, planStartCents: capitalCents - lumpCents };
}

export function splitUnionPayout(capitalCents: number, positions: PayoutPositions | null | undefined,
  fundedBps: number, unfundedBps: number, at: string) {
  requireAvd(validCents(capitalCents), "PAYOUT_CAPITAL_OPEN", "capital");
  requireAvd(Number.isInteger(fundedBps) && fundedBps >= 0 && fundedBps <= 3000
    && Number.isInteger(unfundedBps) && unfundedBps >= 0 && unfundedBps <= 10000, "PAYOUT_LUMP_INVALID", "lump");
  const source = positions ?? [{ kind: "unknown", cents: capitalCents } as const];
  requireAvd(new Set(source.map(part => part.kind)).size === source.length
    && source.every(part => part.cents === null || validCents(part.cents))
    && source.reduce((sum, part) => sum + (part.cents ?? 0), 0) === capitalCents, "PAYOUT_ORIGIN_INVALID", "capital");
  const paid = source.map(part => {
    const bps = part.kind === "funded" ? fundedBps : part.kind === "unfunded" ? unfundedBps : 0;
    const [amount] = splitBalance(euros(part.cents ?? 0), [bps]);
    return { kind: part.kind, cents: outputCents(amount, at) };
  });
  const retained = subtractPositions(source, paid);
  const lumpCents = paid.reduce((sum, part) => sum + part.cents, 0);
  const unfunded = source.find(part => part.kind === "unfunded")?.cents ?? 0;
  const fullUnfunded = unfunded > 0 && paid.some(part => part.kind === "unfunded" && part.cents === unfunded);
  return { capitalCents, lumpCents, planStartCents: capitalCents - lumpCents, paid, retained, fullUnfunded };
}

export type UnionPayoutSplit = ReturnType<typeof splitUnionPayout>;

function subtractPositions(positions: PayoutPositions, paid: PayoutPositions): PayoutPositions {
  return positions.map(part => ({ kind: part.kind,
    cents: part.cents === null ? null : part.cents - (paid.find(row => row.kind === part.kind)?.cents ?? 0) }));
}

/** Split a model amount in the same proportions, closing cent differences by cumulative rounding. */
function proportional(cents: number, weights: readonly number[]) {
  const total = weights.reduce((sum, part) => sum + part, 0);
  if (!total) return weights.map(() => 0);
  let cumulative = 0n;
  let previous = 0n;
  const denominator = BigInt(total);
  return weights.map(weight => {
    cumulative += BigInt(weight);
    const target = (BigInt(cents) * cumulative + denominator / 2n) / denominator;
    const share = target - previous;
    previous = target;
    return Number(share);
  });
}

export function payoutAttribution(capital: number, positions: PayoutPositions | null | undefined) {
  const sources = positions ?? [{ kind: "unknown", cents: capital } as const];
  const weights = sources.map(part => part.cents ?? 0);
  const known = weights.reduce((sum, part) => sum + part, 0);
  const basis = known === capital ? sources : [{ kind: "unknown", cents: capital } as const];
  return (amount: number): PayoutPositions => {
    const amounts = proportional(amount, basis.map(part => part.cents ?? 0));
    return basis.map((part, i) => ({ kind: part.kind, cents: part.cents === null ? null : amounts[i] }));
  };
}

function difference(after: PayoutPositions, before: PayoutPositions): PayoutPositions {
  return after.map((part, i) => ({
    kind: part.kind, cents: part.cents === null ? null : part.cents - (before[i].cents ?? 0),
  }));
}

export type PayoutRow = {
  month: string;
  openingCents: number;
  paidCents: number;
  balanceCents: number;
  costCents?: number;
  creditCents?: number;
};

export function attributePlan(result: { capitalCents: number; planStartCents: number; rows: readonly PayoutRow[] },
  start: string, positions: PayoutPositions | null | undefined, selective?: UnionPayoutSplit | null, creditSlot?:number) {
  const available = payoutAttribution(result.capitalCents, positions)(result.capitalCents);
  const allocate = (amount: number, basis: PayoutPositions) => {
    const values = proportional(amount, basis.map(part => part.cents ?? 0));
    return basis.map((part, i) => ({ kind: part.kind, cents: part.cents === null ? null : values[i] }));
  };
  const lump = selective?.paid ?? allocate(result.capitalCents - result.planStartCents, available);
  const remaining = selective
    ? positions ? available.length===lump.length&&available.every((p,i)=>p.kind===lump[i].kind) ? difference(available,lump) : subtractPositions(available,lump) : selective.retained
    : difference(available, lump);
  let balance = remaining;
  return {
    lump: { month: start, positions: lump },
    rows: result.rows.map(row => {
      const opening = balance;
      const charges = row.costCents ?? 0;
      const credit=row.creditCents??0;
      requireAvd(credit===0||creditSlot!==undefined&&opening[creditSlot]?.kind==="funded","PAYOUT_CREDIT_ORIGIN_OPEN","credit");
      const change = row.balanceCents + row.paidCents + charges - row.openingCents-credit;
      const spread = allocate(Math.abs(change), row.openingCents ? opening : selective ? remaining : available);
      const earnings = change < 0 ? spread.map(part => ({ ...part, cents: part.cents === null ? null : -part.cents })) : spread;
      const grown = difference(opening, earnings.map(part => ({ ...part, cents: part.cents === null ? null : -part.cents }))).map((part,i)=>i===creditSlot?{...part,cents:(part.cents??0)+credit}:part);
      const costs = allocate(charges, grown);
      const afterCosts = difference(grown, costs);
      const paid = allocate(row.paidCents, afterCosts);
      balance = difference(afterCosts, paid);
      return { month: row.month, opening, paid, costs, closing: balance, earnings, creditCents:credit };
    }),
  };
}

export function payoutDuration(start: string, endExclusive: string) {
  const count = monthIndex(endExclusive) - monthIndex(start);
  requireAvd(count > 0 && count <= 1200, "PAYOUT_DURATION_INVALID", "end");
  return count;
}

export type SeparatePayoutCost = {
  documented: true;
  includedInReturn: boolean;
  cents: number;
  month: string;
};

export function calculateDynamicPayout(capitalCents: number, start: string, endExclusive: string,
  annualBps: number, lumpBps: number, costs: readonly SeparatePayoutCost[] = [],
  options?: { interval: 12 | 36; selective?: UnionPayoutSplit; credits?:readonly {id:string;month:string;cents:number}[] }) {
  const count = payoutDuration(start, endExclusive);
  const split = options?.selective ?? payoutSplit(capitalCents, lumpBps, start);
  requireAvd(Number.isInteger(annualBps) && annualBps >= CUSTOMER_RETURN.minBps && annualBps <= CUSTOMER_RETURN.maxBps,
    "TOTAL_RETURN_RANGE", "payoutReturn");
  const factor = monthlyFactor(SCALE + basisPoints(annualBps), "payoutReturn");
  const costByMonth = new Map<string, bigint>();
  for (const cost of costs) {
    requireAvd(cost.documented && validCents(cost.cents), "PAYOUT_COST_OPEN", "cost");
    monthIndex(cost.month);
    if (!cost.includedInReturn) costByMonth.set(cost.month, (costByMonth.get(cost.month) ?? 0n) + euros(cost.cents));
  }
  const creditByMonth=new Map<string,bigint>(),creditIds=new Set<string>();
  for(const credit of options?.credits??[]){
    requireAvd(Boolean(credit.id)&&!creditIds.has(credit.id)&&validCents(credit.cents)&&credit.month>=start&&credit.month<endExclusive,"PAYOUT_CREDIT_INVALID","credit");
    monthIndex(credit.month);creditIds.add(credit.id);creditByMonth.set(credit.month,(creditByMonth.get(credit.month)??0n)+euros(credit.cents));
  }
  let balance = euros(split.planStartCents);
  let scheduledCents = 0;
  let totalCents = BigInt(split.lumpCents);
  const rows = Array.from({ length: count }, (_, i) => {
    const month = shiftMonth(start, i);
    const openingCents = outputCents(balance, month);
    if (i % (options?.interval ?? 12) === 0) scheduledCents = outputCents(balance / BigInt(count - i), month);
    const credit=creditByMonth.get(month)??0n;
    const grown = advanceSavingsMonth(balance, factor, credit);
    const charge = costByMonth.get(month) ?? 0n;
    const available = grown > charge ? grown - charge : 0n;
    const availableCents = outputCents(available, month);
    const last = i === count - 1;
    const paidCents = last ? availableCents : Math.min(scheduledCents, availableCents);
    const remainder = available - euros(paidCents);
    balance = last || remainder < 0n ? 0n : remainder;
    totalCents += BigInt(paidCents);
    return { month, openingCents, scheduledCents, paidCents, balanceCents: outputCents(balance, month),
      costCents: outputCents(grown, month) - availableCents, ...(credit?{creditCents:outputCents(credit,month)}:{}),
      finalExtraCents: last ? Math.max(0, paidCents - scheduledCents) : 0 };
  });
  return { ...split, rows, totalCents, rateCents: rows[0].scheduledCents };
}

export type PlanPayout = ReturnType<typeof calculateDynamicPayout> | ReturnType<typeof import("./neutral-payout").calculateNeutralPayout>;

export function calculateModelAnnuity(capitalCents: number, start: string, lumpBps: number, factorCents: number,
  positions?: PayoutPositions | null) {
  const split = payoutSplit(capitalCents, lumpBps, start);
  requireAvd(validCents(factorCents), "PAYOUT_FACTOR_OPEN", "factor");
  const rateCents = outputCents(euros(split.planStartCents) * BigInt(factorCents) / 1_000_000n, start);
  const attribute = payoutAttribution(capitalCents, positions);
  return { ...split, rateCents, lump: difference(attribute(capitalCents), attribute(split.planStartCents)),
    conversion: attribute(split.planStartCents), monthly: attribute(rateCents) };
}

export function remainingGuaranteeMonths(start: string, death: string, guarantee: GuaranteeYears) {
  const elapsed = monthIndex(death) - monthIndex(start);
  return elapsed < 0 ? null : Math.max(0, guarantee * 12 - (elapsed + 1));
}

export type HybridPools = {
  securedCents: number;
  fundCents: readonly number[];
  contributionBps: readonly number[];
};

export function transferHybridPools(pools: HybridPools, capitalCents: number, lumpCents: number) {
  const { securedCents, fundCents, contributionBps } = pools;
  const balances = [securedCents, ...fundCents];
  if (!validCents(capitalCents) || !validCents(lumpCents) || lumpCents > capitalCents
    || fundCents.length !== 4 || contributionBps.length !== 4 || !balances.every(validCents)
    || !contributionBps.every(validCents) || contributionBps.reduce((sum, part) => sum + part, 0) !== 10_000
    || balances.reduce((sum, part) => sum + part, 0) !== capitalCents) return null;
  const [secured, ...funds] = proportional(capitalCents - lumpCents, balances);
  const additions = proportional(secured, contributionBps);
  return { transferredCents: secured, fundCents: funds.map((value, i) => value + additions[i]) };
}

export function checkPlanEnd(product: ScenarioProductId, endAge: number, months: number) {
  if (product === "basis") return endAge === 85 && months > 0;
  if (product.startsWith("ruv-")) return Number.isInteger(endAge) && endAge >= 85 && endAge <= 95 && months > 0 && months % 12 === 0;
  return Number.isInteger(endAge) && endAge >= 85 && months > 0;
}

export type SmallPensionRate = { capitalCents: number; months: number } | { monthlyCents: number; roundingCents?: 1 | 10 | 100 };
export type SmallPensionContract = {
  contractId: string; personId: string; provider: string; funded: boolean | null; rate: SmallPensionRate | null;
};

export function smallPensionThreshold(year: number, assumedCents: number | null) {
  if (assumedCents !== null && validCents(assumedCents)) return { cents: assumedCents, model: true };
  return year === 2027 ? { cents: 6195, model: true } : null;
}

export function checkSmallPension(current: SmallPensionContract, related: readonly SmallPensionContract[],
  coverageKnown: boolean, newRegime: boolean, thresholdCents: number | null) {
  if (!newRegime || thresholdCents === null || !validCents(thresholdCents) || current.funded === false || !current.rate) return null;
  const sameProvider = related.filter(item => item.personId === current.personId && item.provider === current.provider && item.funded !== false);
  const contracts = [current, ...sameProvider];
  const references = contracts.map(item => item.contractId.trim().normalize("NFC").toUpperCase());
  if (references.some(ref => !ref) || new Set(references).size !== contracts.length) return null;

  let numerator = 0n;
  let denominator = 1n;
  let lowerHalfCents = 0n;
  let upperHalfCents = 0n;
  for (const { rate } of contracts) {
    if (!rate) return null;
    const monthly = "monthlyCents" in rate;
    const amount = monthly ? rate.monthlyCents : rate.capitalCents;
    const months = monthly ? 1 : rate.months;
    if (!validCents(amount) || !Number.isInteger(months) || months < 1 || months > 1200) return null;
    numerator = numerator * BigInt(months) + BigInt(amount) * denominator;
    denominator *= BigInt(months);
    if (monthly && rate.roundingCents !== undefined) {
      const rounding = rate.roundingCents;
      if (![1, 10, 100].includes(rounding) || amount % rounding !== 0) return null;
      // Use both tie boundaries when the document's rounding convention is unknown.
      if (amount > 0) lowerHalfCents += BigInt(rounding);
      upperHalfCents += BigInt(rounding);
    }
  }
  const threshold = 2n * BigInt(thresholdCents) * denominator;
  const lower = 2n * numerator - lowerHalfCents * denominator;
  const upper = 2n * numerator + upperHalfCents * denominator;
  const displayCents = (numerator + denominator / 2n) / denominator;
  if (displayCents > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return { cents: Number(displayCents), comparison: lower > threshold ? "above" as const
    : upper < threshold ? "below" as const : lower === upper ? "equal" as const : null,
    coverageKnown: coverageKnown && current.funded !== null && sameProvider.every(item => item.funded === true) };
}
