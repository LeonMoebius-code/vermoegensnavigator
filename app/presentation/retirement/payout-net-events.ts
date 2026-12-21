import { annuityModelMonths, centsShare } from "../../domain/retirement/payout-tax";
import { attributePlan, payoutAttribution, type PlanPayout, type PayoutPositions, type UnionPayoutSplit } from "../../domain/retirement/product-payout";
import type { PayoutEvent } from "../../domain/retirement/payout-net";

export type NetCashflow = {
  start: string;
  capitalCents: number;
  lumpCents: number;
  plan: PlanPayout | null;
  annuityCents: number | null;
  positions?: PayoutPositions | null;
  settlement: boolean;
  selective?: UnionPayoutSplit | null;
};

function shares(positions: PayoutPositions) {
  const part = (kind: "funded" | "unfunded") => positions.find(row => row.kind === kind)?.cents ?? 0;
  return { fundedCents: part("funded"), unfundedCents: part("unfunded") };
}

export function netOrigin(cashflow: NetCashflow, shareOfUnknownUnfunded: number | null) {
  const { capitalCents } = cashflow;
  const fromCapital = payoutAttribution(capitalCents, cashflow.positions)(capitalCents);
  const known = shares(fromCapital);
  const unknown = capitalCents - known.fundedCents - known.unfundedCents;
  const assumedUnfunded = shareOfUnknownUnfunded === null ? 0 : centsShare(unknown, shareOfUnknownUnfunded, 10000);
  const positions: PayoutPositions = shareOfUnknownUnfunded === null ? fromCapital : [
    { kind: "funded", cents: known.fundedCents + unknown - assumedUnfunded },
    { kind: "unfunded", cents: known.unfundedCents + assumedUnfunded },
  ];
  return { positions, known, unknown };
}

export function netCashEventsForOrigin(cashflow: NetCashflow, origin: ReturnType<typeof netOrigin>,
  assumptionBps: number | null, year: number, confirmedClosing: boolean) {
  if (assumptionBps === null || origin.unknown === 0) {
    return netCashEvents(cashflow, origin.positions, year, confirmedClosing);
  }
  const documented = netCashEvents(cashflow, netOrigin(cashflow, null).positions, year, confirmedClosing);
  if (cashflow.selective && !cashflow.settlement) {
    // The remaining contributions belong to the documented unfunded pool.
    // A modeled unfunded share stays open for tax, even after that pool closes.
    const fundedBps = BigInt(10000 - assumptionBps);
    return { ...documented, events: documented.events.map(event => {
      const openCents = event.grossCents - event.fundedCents - event.unfundedCents;
      // Round down the funded assumption to keep fractional unresolved amounts open.
      const assumedFunded = Number(BigInt(openCents) * fundedBps / 10000n);
      return assumedFunded === 0 ? event : {
        ...event, fundedCents: event.fundedCents + assumedFunded, documentedFundedCents: event.fundedCents,
      };
    }) };
  }
  const modeled = netCashEvents(cashflow, origin.positions, year, confirmedClosing);
  const documentedById = new Map(documented.events.map(event => [event.id, event]));
  return { ...modeled, events: modeled.events.map(event => {
    const proof = documentedById.get(event.id);
    return {
      ...event, documentedFundedCents: proof?.fundedCents ?? 0, documentedUnfundedCents: proof?.unfundedCents ?? 0,
      documentedUnfundedValueCents: proof?.unfundedValueCents ?? null, documentedFinal: proof?.final,
    };
  }) };
}

export function netCashEvents(cashflow: NetCashflow, positions: PayoutPositions, annuityYear: number, confirmedClosing = false) {
  const { start, plan, lumpCents, capitalCents, annuityCents, settlement } = cashflow;
  const events: PayoutEvent[] = [];
  const distribution = payoutAttribution(capitalCents, positions);
  const opening = shares(positions);
  const selective = settlement ? null : cashflow.selective;
  const closingOpen = Boolean(selective?.fullUnfunded && !confirmedClosing);
  const unfundedBeforeLump = selective ? shares(selective.paid).unfundedCents + shares(selective.retained).unfundedCents
    : opening.unfundedCents;
  const addLump = (paid: PayoutPositions) => {
    if (lumpCents) events.push({ id: start + (settlement ? ":settlement" : ":lump"), month: start,
      kind: settlement ? "settlement" : "lump", grossCents: lumpCents, ...shares(paid),
      unfundedValueCents: unfundedBeforeLump, final: settlement || Boolean(selective?.fullUnfunded && confirmedClosing),
      ...(closingOpen ? { contributionClosingOpen: true } : {}), method: "difference" });
  };
  if (settlement) {
    addLump(positions);
    return { events, unsettled: false };
  }
  if (!plan && selective) {
    addLump(selective.paid);
    return { events, unsettled: false };
  }
  if (!plan) {
    const rest = shares(distribution(capitalCents - lumpCents));
    addLump([
      { kind: "funded", cents: opening.fundedCents - rest.fundedCents },
      { kind: "unfunded", cents: opening.unfundedCents - rest.unfundedCents },
    ]);
    if (annuityCents && capitalCents > lumpCents) {
      const remainingCapital = capitalCents - lumpCents;
      const monthly = shares(payoutAttribution(remainingCapital, [
        { kind: "funded", cents: rest.fundedCents },
        { kind: "unfunded", cents: rest.unfundedCents },
        { kind: "unknown", cents: remainingCapital - rest.fundedCents - rest.unfundedCents },
      ])(annuityCents));
      for (const month of annuityModelMonths(start, annuityYear)) {
        events.push({ id: month + ":regular", month, kind: "regular", grossCents: annuityCents,
          ...monthly, unfundedValueCents: null, final: false, method: "annuity" });
      }
    }
    return { events, unsettled: false };
  }
  const attribution = attributePlan(plan, start, positions, selective);
  addLump(attribution.lump.positions);
  let last = plan.rows.length - 1;
  while (last >= 0 && plan.rows[last].paidCents === 0) last--;
  for (const [i, row] of plan.rows.entries()) {
    if (row.paidCents === 0) continue;
    const paid = shares(attribution.rows[i].paid), closing = shares(attribution.rows[i].closing);
    const available = { fundedCents: paid.fundedCents + closing.fundedCents, unfundedCents: paid.unfundedCents + closing.unfundedCents };
    const final = row.balanceCents === 0 && last === i;
    const extra = "finalExtraCents" in row ? row.finalExtraCents as number
      : final ? Math.max(0, row.paidCents - plan.rateCents) : 0;
    const rate = row.paidCents - extra;
    const regularFunded = centsShare(paid.fundedCents, rate, row.paidCents);
    const regularKnown = centsShare(paid.fundedCents + paid.unfundedCents, rate, row.paidCents);
    const regular = { fundedCents: regularFunded, unfundedCents: regularKnown - regularFunded };
    if (rate > 0) events.push({ id: row.month + ":regular", month: row.month, kind: "regular", grossCents: rate,
      ...regular, unfundedValueCents: available.unfundedCents, final: final && paid.unfundedCents === regular.unfundedCents, method: "difference" });
    if (extra > 0) events.push({ id: row.month + ":closing", month: row.month, kind: "closing", grossCents: extra,
      fundedCents: paid.fundedCents - regular.fundedCents, unfundedCents: paid.unfundedCents - regular.unfundedCents,
      unfundedValueCents: available.unfundedCents - regular.unfundedCents, final, method: "difference" });
  }
  // An extinguished balance with no closing cashflow cannot realize a tax loss.
  const remainingUnfunded = opening.unfundedCents - (selective ? shares(selective.paid).unfundedCents : 0);
  const unsettled = remainingUnfunded > 0 && !events.some(event => event.kind !== "lump" && event.final && event.unfundedCents > 0);
  return { events, unsettled };
}
