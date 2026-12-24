import {
  annualStockFunding,
  openStockChildConflicts,
  deriveStockAccounts,
  stockContractOwnership,
  stockOwnLedger,
  stockOwnSigned,
  stockReceiptScope,
  stockOpeningReceiptScope,
  validStockDay,
  type StockFundingCase,
  type StockFundingStrategy,
} from "./riester-stock-funding";
import {
  assessStockWay,
  decideStock,
  decisionScope,
  type DecisionInput,
  type R,
} from "./riester-stock-decision";
import { jsonHash } from "../case/recovery-hash";
import { requireAvd } from "./avd-data";
import { calculatePersonalFunding, type PersonYearInput } from "./premium-entitlement";
import { claimId, claimVersion, type FundingRegister, type Hypothesis } from "./premium-funding";
import { type Cashflow, type Evidence } from "./premium-contract";
import {
  calculateCurve,
  calculateStressPair,
  type CurveMode,
  type CurveRequest,
  type SavingsInputs,
} from "./premium-series";
import { monthIndex, shiftMonth, type Timeline } from "./premium-calendar";
import { publishedProductCatalog } from "./published-product-catalog";
import {
  attributePlan,
  calculateDynamicPayout,
  calculateModelAnnuity,
  splitUnionPayout,
  type UnionPayoutSplit,
  type SeparatePayoutCost,
  type PlanPayout,
  type PayoutPositions,
} from "./product-payout";
import { calculateNeutralPayout } from "./neutral-payout";
import {
  netPayoutYear,
  taxPayoutEvents,
  allocateCharge,
  type Insurance,
  type PayoutEvent,
  type TaxMethod,
} from "./payout-net";
import { isAmount, type HoldingPeriod } from "./payout-tax";
import type { Ref } from "./identity-contract";
import {
  scenarioPortfolio,
  scenarioReturns,
  type ScenarioProductId,
  type StressProfile,
} from "./stress-profiles";

export const stockWays = ["1", "2", "3", "4A", "4B"] as const;
export type StockWay = (typeof stockWays)[number];
export type Knowledge<T> = { value: T; evidence: Evidence } | null;
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
const safeStockSum = (values: readonly number[]) => {
  const n = values.reduce((a, b) => a + BigInt(b), 0n);
  return n >= 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;
};
const amount = (n: number | null): n is number => isAmount(n);
export const modelEvidence = (revision: string): Evidence & { class: "S" } => ({
  class: "S",
  source: "B3-model",
  version: revision,
});
const validDay = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
type DatedContract = {
  id: string;
  start: string | null;
  eligible: boolean | null;
  ownCents: number | null;
  requestedOn: string | null;
  kind?: "altzertg" | "ordinary" | "open";
  continuation?: "regular" | "open";
};
export type RegimeEvent = {
  id?: string;
  date: string;
  type: "new-contract" | "irrevocable-election";
  confirmed: boolean;
};
export function regimeForPersonYear(year: number, historyComplete: boolean, events: readonly RegimeEvent[]) {
  if (year < 2027) return "old" as const;
  if (
    events.some((e) => e.confirmed && validDay(e.date) && e.date >= "2027-01-01" && e.date <= year + "-12-31")
  )
    return "new" as const;
  return historyComplete &&
    !events.some((e) => !validDay(e.date) || (!e.confirmed && e.date <= year + "-12-31"))
    ? ("old" as const)
    : null;
}
/** §82(5) counts the contractual class, even if an individual contract is
 * ineligible as a result. §87/89 selects from the separately eligible applications. */
export function selectFundingContracts(
  contracts: readonly DatedContract[],
  role: "direct" | "indirect",
  history: readonly DatedContract[] = contracts,
) {
  const relevant = (c: DatedContract) => c.kind !== "ordinary";
  if (
    new Set(contracts.map((c) => c.id)).size !== contracts.length ||
    history.some(
      (c) =>
        relevant(c) && (!c.start || !validDay(c.start) || c.kind === "open" || c.continuation === "open"),
    ) ||
    contracts.some(
      (c) =>
        relevant(c) &&
        (!c.start ||
          !validDay(c.start) ||
          c.eligible === null ||
          !amount(c.ownCents) ||
          (c.requestedOn !== null && (!validDay(c.requestedOn) || c.requestedOn < c.start))),
    )
  )
    return null;
  const newContracts = history
    .filter((c) => relevant(c) && c.start! >= "2027-01-01")
    .sort((a, b) => a.start!.localeCompare(b.start!));
  if (newContracts.length > 2 && newContracts[1].start === newContracts[2].start) return null;
  const excluded = new Set(newContracts.slice(2).map((c) => c.id));
  const applicants = contracts.filter(
    (c) => relevant(c) && c.eligible && c.requestedOn && !excluded.has(c.id),
  );
  const ordered = applicants.sort(
    role === "direct"
      ? (a, b) => b.ownCents! - a.ownCents!
      : (a, b) => a.requestedOn!.localeCompare(b.requestedOn!),
  );
  const limit = role === "direct" ? 2 : 1;
  if (
    ordered.length > limit &&
    (role === "direct"
      ? ordered[limit - 1].ownCents === ordered[limit].ownCents
      : ordered[limit - 1].requestedOn === ordered[limit].requestedOn)
  )
    return null;
  return { selected: ordered.slice(0, limit), excluded: [...excluded] };
}
/** Use the existing person/year entitlement and allocation protection; only
 * the statutory selection and proportional distribution differ from fixtures. */
export function proportionalPersonFunding(person: PersonYearInput) {
  const preliminary = calculatePersonalFunding([{ ...person, allocations: [] }], false, true)[0];
  const weights = person.contracts.map((c) => c.ownCents);
  const allocations = preliminary.claims.flatMap((claim) => {
    if (!claim.amount || !sum(weights)) return [];
    return allocateCharge(claim.amount.cents, weights).flatMap((cents, i) =>
      cents
        ? [
            {
              component: claim.key.component,
              childId: claim.key.childId,
              contractId: person.contracts[i].id,
              cents,
              evidence: {
                class: claim.amount!.evidence.class === "B" ? ("B" as const) : ("S" as const),
                source: "EStG-87",
                version: jsonHash([claim.key, weights]),
              },
            },
          ]
        : [],
    );
  });
  return calculatePersonalFunding([{ ...person, allocations }], false, true)[0];
}
export type DatedBudget = {
  id: string;
  month: string;
  cents: number;
  fundingEligible?: boolean | null;
  extra?: boolean;
};
export function splitBudget(way: StockWay, budget: readonly DatedBudget[], oldShareBps: number) {
  requireAvd(Number.isInteger(oldShareBps) && oldShareBps >= 0 && oldShareBps <= 10000, "B3_SHARE", "budget");
  requireAvd(
    new Set(budget.map((b) => b.id)).size === budget.length && budget.every((b) => amount(b.cents)),
    "B3_BUDGET",
    "budget",
  );
  let cumulative = 0n,
    prior = 0n;
  return [...budget]
    .sort((a, b) => a.month.localeCompare(b.month) || a.id.localeCompare(b.id))
    .map((event) => {
      monthIndex(event.month);
      cumulative += BigInt(event.cents);
      const target = (cumulative * BigInt(oldShareBps)) / 10000n;
      const old = way === "1" || way === "2" ? event.cents : way === "4B" ? Number(target - prior) : 0;
      prior = target;
      return { ...event, old, new: event.cents - old };
    });
}
const validMonth = (month: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
export function stockRoutingScope(input: StockComparisonInput, path: StockPathInputs) {
  return jsonHash([
    input.caseId,
    input.caseRevision,
    input.receiptIdentity,
    input.valuationStart,
    input.payoutStart,
    input.budget,
    input.fundingCase?.ownPayments,
    path.way,
    path.product,
    path.newStart,
    path.transfer?.month,
    path.transfer?.kind,
    path.oldShareBps,
  ]);
}
export function routeStockBudget(input: StockComparisonInput, path: StockPathInputs) {
  const added = path.way === "3" || path.way === "4A" || path.way === "4B";
  if (input.budget === null || (added && !validMonth(path.newStart))) return null;
  if (
    path.way === "3" &&
    path.transfer?.month &&
    (!validMonth(path.transfer.month) || path.transfer.month < path.newStart)
  )
    return null;
  const routes = path.fundingStrategy?.routing ?? [];
  const validRoutes = routes.filter(
    (r) => r.scope === stockRoutingScope(input, path) && r.reference.trim() && validMonth(r.from),
  );
  if (
    routes.length !== validRoutes.length ||
    new Set(validRoutes.map((r) => r.from)).size !== validRoutes.length
  )
    return null;
  const ledger = input.fundingCase
    ? stockOwnLedger(
        input.fundingCase,
        stockReceiptScope(input.caseId, input.receiptIdentity, input.valuationStart),
        input.contractFocus,
      )
    : null;
  const models = ledger?.valid.filter((e) => e.kind === "model" && e.personId === input.caseId) ?? [];
  if (
    ledger?.invalid.some((e) => e.kind === "model" && e.personId === input.caseId) ||
    models.some((e) => e.month < input.valuationStart || e.month >= input.payoutStart)
  )
    return null;
  const all = [
    ...input.budget,
    ...models.map((e) => ({
      id: e.id,
      month: e.month,
      cents: e.cents!,
      fundingEligible: e.eligible,
      extra: true,
    })),
  ];
  const before = all.filter((event) => added && event.month < path.newStart);
  const after = all.filter((event) => !added || event.month >= path.newStart);
  const ordered = [...validRoutes].sort((a, b) => b.from.localeCompare(a.from));
  const result = [
    ...before.map((event) => ({ ...event, old: event.cents, new: 0 })),
    ...splitBudget(path.way, after, path.oldShareBps),
  ]
    .sort((a, b) => a.month.localeCompare(b.month) || a.id.localeCompare(b.id))
    .map((event) => {
      const override = ordered.find((r) => r.from <= event.month);
      if (!override) return event;
      if (override.to === "new" && (!added || event.month < path.newStart)) return null;
      if (
        override.to === "old" &&
        path.way === "3" &&
        path.transfer?.month &&
        event.month >= path.transfer.month &&
        path.transfer.kind !== "partial"
      )
        return null;
      return {
        ...event,
        old: override.to === "old" ? event.cents : 0,
        new: override.to === "new" ? event.cents : 0,
      };
    });
  return result.every((e) => e !== null) ? (result as ReturnType<typeof splitBudget>) : null;
}
export type Fee = {
  id: string;
  object: string | null;
  month: string;
  cents: number | null;
  included: boolean | null;
  contract: "old" | "new";
  phase?: "saving" | "payout";
  reference?: string;
  scope?: string;
  completePhase?: boolean;
};
export function stockFeeScope(
  input: Pick<
    StockComparisonInput,
    "caseId" | "receiptIdentity" | "valuationStart" | "payoutStart" | "fundingCase"
  >,
  path: StockPathInputs,
  fee: Fee,
) {
  const { scope: _scope, ...fact } = fee;
  return jsonHash([
    input.caseId,
    input.receiptIdentity,
    input.valuationStart,
    input.payoutStart,
    path.way,
    path.product,
    path.newStart,
    path.actualTargetId,
    path.targetReference,
    path.transfer?.sourceContract,
    path.transfer?.targetContract,
    stockFundingContractFacts(
      input.fundingCase,
      fee.contract === "old" ? ["old"] : [path.actualTargetId, path.transfer?.targetContract],
    ),
    fact,
  ]);
}
export function separateStockFees(
  fees: readonly Fee[],
  binding?: { input: StockComparisonInput; path: StockPathInputs },
) {
  const unique = new Map<string, Fee>();
  let open = false;
  const conflicts = new Set<string>();
  const groupIds = new Map<string, string[]>();
  for (const fee of fees) {
    if (
      !fee.object ||
      !validMonth(fee.month) ||
      fee.included === null ||
      !amount(fee.cents) ||
      (binding &&
        (!fee.reference?.trim() ||
          fee.scope !== stockFeeScope(binding.input, binding.path, fee) ||
          fee.month < binding.input.valuationStart ||
          fee.phase !== (fee.month < binding.input.payoutStart ? "saving" : "payout") ||
          (fee.contract === "new" && (!binding.path.product || fee.month < binding.path.newStart)) ||
          (fee.cents === 0 && !fee.completePhase) ||
          (fee.reference === binding.path.transfer?.costProof?.reference &&
            fee.month === binding.path.transfer.month &&
            !fee.included)))
    ) {
      open = true;
      continue;
    }
    const key = jsonHash([fee.object, fee.month, fee.phase ?? null]);
    if (conflicts.has(key)) continue;
    const prior = unique.get(key);
    if (
      prior &&
      (prior.cents !== fee.cents ||
        prior.included !== fee.included ||
        (binding && (prior.contract !== fee.contract || prior.completePhase !== fee.completePhase)))
    ) {
      open = true;
      unique.delete(key);
      conflicts.add(key);
      continue;
    }
    if (!prior) unique.set(key, fee);
    groupIds.set(key, [...(groupIds.get(key) ?? []), fee.id]);
  }
  const known = [...unique.values()];
  return {
    open,
    known,
    validIds: [...unique.keys()].flatMap((k) => groupIds.get(k) ?? []),
    fees: known.filter((f) => !f.included && f.cents! > 0),
  };
}
export type StockTransferCorrection = {
  id: string;
  date: string;
  reference: string;
  scope: string;
  outCents: number | null;
  inCents: number | null;
  kind: "additional" | "reversal";
};
export type Transfer = {
  month: string;
  valueCents: number | null;
  sourceFeeCents: number | null;
  destinationFeeCents: number | null;
  netValue: boolean;
  accepted: boolean | null;
  reference?: string;
  sourceContract?: string;
  targetContract?: string;
  date?: string;
  kind?: "full" | "partial" | "open";
  corrections?: StockTransferCorrection[];
  ownership?: { personId: string; reference: string; scope: string };
  costProof?: { reference: string; scope: string };
};
export function transferAmounts(transfer: Transfer | null) {
  if (!transfer || !amount(transfer.valueCents)) return null;
  if (transfer.netValue) {
    if (!amount(transfer.sourceFeeCents) || !amount(transfer.destinationFeeCents))
      return { out: null, in: transfer.valueCents };
    const gross =
      BigInt(transfer.valueCents) + BigInt(transfer.sourceFeeCents) + BigInt(transfer.destinationFeeCents);
    return { out: gross <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(gross) : null, in: transfer.valueCents };
  }
  if (!amount(transfer.sourceFeeCents) || !amount(transfer.destinationFeeCents))
    return { out: transfer.valueCents, in: null };
  const net = transfer.valueCents - transfer.sourceFeeCents - transfer.destinationFeeCents;
  return { out: transfer.valueCents, in: net >= 0 ? net : null };
}
export function stockTransferScope(caseId: string, identity: string | undefined, transfer: Transfer) {
  const { corrections: _corrections, ...original } = transfer;
  return jsonHash([caseId, identity, original]);
}
function stockFundingContractFacts(
  fundingCase: StockFundingCase | undefined,
  contractIds: readonly (string | undefined)[],
) {
  if (!fundingCase) return [];
  const ids = new Set(contractIds.filter((id): id is string => Boolean(id)));
  return fundingCase.accounts
    .flatMap((a) =>
      a.contracts
        .filter((c) => ids.has(c.id))
        .map((c) => [a.person.personId, a.person.year, c.id, c.start ?? null, c.kind ?? "altzertg"]),
    )
    .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
}
export function stockTransferOwnershipScope(
  input: Pick<StockComparisonInput, "caseId" | "receiptIdentity" | "fundingCase">,
  path: Pick<StockPathInputs, "product" | "newStart" | "actualTargetId" | "targetReference">,
  transfer: Transfer,
) {
  const { ownership: _ownership, corrections: _corrections, costProof: _costs, ...fact } = transfer;
  return jsonHash([
    input.caseId,
    input.receiptIdentity,
    path.product,
    path.newStart,
    path.actualTargetId,
    path.targetReference,
    stockFundingContractFacts(input.fundingCase, [
      "old",
      path.actualTargetId,
      transfer.sourceContract,
      transfer.targetContract,
    ]),
    fact,
  ]);
}
export function stockTransferOwned(input: StockComparisonInput, path: StockPathInputs) {
  const t = path.transfer;
  if (
    !t?.ownership ||
    t.ownership.personId !== input.caseId ||
    !t.ownership.reference.trim() ||
    t.ownership.scope !== stockTransferOwnershipScope(input, path, t) ||
    t.sourceContract !== "old" ||
    !t.targetContract ||
    t.targetContract === "old" ||
    !path.product ||
    !validMonth(path.newStart) ||
    !t.date ||
    !validDay(t.date) ||
    t.date.slice(0, 7) !== t.month ||
    t.month < path.newStart ||
    !t.reference?.trim() ||
    !t.kind ||
    t.kind === "open"
  )
    return false;
  if (
    input.fundingCase &&
    (stockContractOwnership(input.fundingCase, t.targetContract, input.caseId, input.contractFocus)
      .conflicted ||
      stockContractOwnership(input.fundingCase, t.sourceContract, input.caseId, input.contractFocus)
        .conflicted)
  )
    return false;
  const matches =
    input.fundingCase?.accounts.flatMap((a) =>
      a.contracts.filter((c) => c.id === t.targetContract).map((c) => ({ a, c })),
    ) ?? [];
  if (
    matches.some(
      ({ a, c }) =>
        a.person.personId !== input.caseId || c.start?.slice(0, 7) !== path.newStart || c.kind !== "altzertg",
    )
  )
    return false;
  return path.actualTargetId ? t.targetContract === stockActualTarget(input, path) : matches.length === 0;
}
export function stockTransferCostsScope(
  input: Pick<StockComparisonInput, "caseId" | "receiptIdentity" | "fundingCase">,
  path: Pick<StockPathInputs, "product" | "newStart" | "actualTargetId" | "targetReference">,
  transfer: Transfer,
) {
  return jsonHash([
    "B3-transfer-costs",
    stockTransferOwnershipScope(input, path, transfer),
    transfer.costProof?.reference,
  ]);
}
export function stockTransferCostsKnown(input: StockComparisonInput, path: StockPathInputs) {
  const t = path.transfer;
  return (
    !!t?.costProof?.reference.trim() &&
    amount(t.sourceFeeCents) &&
    amount(t.destinationFeeCents) &&
    !!path.product &&
    validMonth(path.newStart) &&
    !!t.sourceContract &&
    !!t.targetContract &&
    t.sourceContract !== t.targetContract &&
    !!t.date &&
    validDay(t.date) &&
    t.date.slice(0, 7) === t.month &&
    t.month >= path.newStart &&
    !!t.kind &&
    t.kind !== "open" &&
    (!input.fundingCase ||
      (!stockContractOwnership(input.fundingCase, t.targetContract, input.caseId, input.contractFocus)
        .conflicted &&
        !stockContractOwnership(input.fundingCase, t.sourceContract, input.caseId, input.contractFocus)
          .conflicted)) &&
    t.costProof.scope === stockTransferCostsScope(input, path, t)
  );
}
export function stockTransferCorrections(
  input: Pick<StockComparisonInput, "caseId" | "receiptIdentity" | "valuationStart" | "payoutStart">,
  transfer: Transfer | null,
  ownershipVerified?: boolean,
) {
  const corrections = transfer?.corrections ?? [];
  const original = transferAmounts(transfer);
  if (!corrections.length) return { events: [] as Cashflow[], open: false };
  if (
    !transfer ||
    ownershipVerified === false ||
    transfer.accepted !== true ||
    !transfer.reference?.trim() ||
    !transfer.date ||
    !validDay(transfer.date) ||
    !transfer.sourceContract ||
    !transfer.targetContract ||
    transfer.sourceContract === transfer.targetContract ||
    original?.out == null ||
    original.in == null
  )
    return { events: [] as Cashflow[], open: true };
  const scope = stockTransferScope(input.caseId, input.receiptIdentity, transfer);
  let outstandingOut = BigInt(original.out),
    outstandingIn = BigInt(original.in),
    unresolved = false;
  const events: Cashflow[] = [];
  for (const entry of [...corrections].sort(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  )) {
    if (
      entry.scope !== scope ||
      !entry.reference.trim() ||
      entry.reference === transfer.reference ||
      !entry.id ||
      !validDay(entry.date) ||
      entry.date < transfer.date ||
      entry.date.slice(0, 7) < input.valuationStart ||
      entry.date.slice(0, 7) >= input.payoutStart ||
      !amount(entry.outCents) ||
      !amount(entry.inCents) ||
      (entry.outCents === 0 && entry.inCents === 0) ||
      corrections.filter((x) => x.id === entry.id || x.reference === entry.reference).length !== 1
    ) {
      unresolved = true;
      continue;
    }
    const direction = entry.kind === "reversal" ? -1n : 1n;
    const out = outstandingOut + direction * BigInt(entry.outCents),
      into = outstandingIn + direction * BigInt(entry.inCents);
    if (
      out < 0n ||
      into < 0n ||
      out > BigInt(Number.MAX_SAFE_INTEGER) ||
      into > BigInt(Number.MAX_SAFE_INTEGER)
    ) {
      unresolved = true;
      continue;
    }
    outstandingOut = out;
    outstandingIn = into;
    const evidence = { class: "B" as const, source: entry.reference, version: jsonHash(entry) };
    if (entry.outCents)
      events.push({
        id: entry.id + ":out",
        kind: "transfer",
        month: entry.date.slice(0, 7),
        cents: -Number(direction) * entry.outCents,
        contractId: "old",
        amountEvidence: evidence,
      });
    if (entry.inCents)
      events.push({
        id: entry.id + ":in",
        kind: "transfer",
        month: entry.date.slice(0, 7),
        cents: Number(direction) * entry.inCents,
        contractId: "new",
        amountEvidence: evidence,
      });
  }
  return { events, open: unresolved };
}
type PayoutChoice = {
  form: "open" | "plan" | "annuity";
  endExclusive: string;
  annualBps: number | null;
  factorCents: number | null;
  lumpBps?: number | null;
  selectiveLump?: boolean;
  fundedLumpBps?: number | null;
  unfundedLumpBps?: number | null;
  reportedRateCents?: number | null;
};
export type TrancheTaxInput = {
  fundedCents: number | null;
  unfundedCents: number | null;
  contributionCents: number | null;
  holding: HoldingPeriod | null;
  capitalCents: number;
  scope: string;
  confirmed: boolean;
  trancheCents?: number;
  reference?: string;
};
export type StockPathInputs = {
  way: StockWay;
  product: ScenarioProductId | null;
  fundingStrategy?: StockFundingStrategy;
  actualTargetId?: string;
  targetReference?: string;
  revision?: string;
  oldShareBps: number;
  oldNetBps: number | null;
  newGrossBps: number | null;
  newStart: string;
  transfer: Transfer | null;
  exclusion: "open" | "none" | "housing" | "divorce" | "death";
  exclusionConfirmed: boolean;
  exclusionEvidence?: Evidence;
  fees: Fee[];
  oldCostsKnown: boolean;
  oldCostsEvidence?: Evidence;
  newCostsKnown: boolean;
  newCostsEvidence?: Evidence;
  transferAcceptanceEvidence?: Evidence;
  paidUpTermsKnown: boolean;
  paidUpEvidence?: Evidence;
  regime: "old" | "new" | null;
  newRegimeConfirmed: boolean;
  regimeElectionDate?: string;
  oldPayout: PayoutChoice;
  newPayout: PayoutChoice;
  oldGuarantee: Knowledge<number>;
  oldGuaranteeMonth: string | null;
  oldGuaranteeAfterPaidUp: Knowledge<number>;
  newGuaranteeProof?: Knowledge<number>;
  newGuaranteeMonth?: string | null;
  hardLifetime: boolean;
  bankAvailable: boolean | null;
  bankEvidence?: Evidence;
  oldPayoutConfirmed: boolean;
  oldPayoutEvidence?: Evidence;
  oldResidualAnnuity?: "open" | "retained" | "waived";
  oldProfile?: StressProfile | null;
  newProfile?: StressProfile | null;
  oldTax?: TrancheTaxInput | null;
  newTax?: TrancheTaxInput | null;
  transferTax?: TrancheTaxInput | null;
};
export type StockComparisonInput = {
  caseId: string;
  provider: string;
  oldProduct: string;
  oldOpening: Knowledge<number>;
  decision?: DecisionInput;
  fundingCase?: StockFundingCase;
  caseRevision?: string;
  receiptIdentity?: string;
  openingRevision?: string;
  contractFocus?: string;
  valuationStart: string;
  payoutStart: string;
  birthMonth: string;
  budget: readonly DatedBudget[] | null;
  person: PersonYearInput | null;
  oldFunding: PersonYearInput | null;
  grantMonth: string | null;
  paths: readonly StockPathInputs[];
  tax: TaxMethod;
  insurance: Insurance;
  stress?: { month: string; lossBps: number } | null;
};
const fact = (value: "direct_new" | "direct_old", evidence: PersonYearInput["contractScope"] & {}) => ({
  value,
  evidence,
});
const ref = <K extends Ref["kind"]>(kind: K, id: string) =>
  publishedProductCatalog.catalog.current.find((r) => r.kind === kind && r.id === id) as Ref<K> | undefined;
function productMode(id: ScenarioProductId | null, bps: number | null): CurveMode | null {
  if (bps === null) return null;
  if (!id) return { mode: "NEUTRAL", annualBps: bps };
  const product = ref("product", id),
    tariff = ref("tariff", id + "-planung"),
    cost = ref("cost", id + ".k1.M1");
  return product && tariff && cost
    ? { mode: "M1", product: { product, tariff }, cost: { mode: "K1", cost, scenario: null }, annualBps: bps }
    : null;
}
function makeFunding(
  person: PersonYearInput | null,
  allocation: ReturnType<typeof splitBudget>,
  month: string | null,
  revision: string,
) {
  if (!person) return { register: null, claims: [], later: [] };
  const year = person.year;
  const totals = allocation.filter((e) => Number(e.month.slice(0, 4)) === year);
  const contracts = person.contracts.map((c) => ({
    ...c,
    ownCents: sum(totals.map((e) => (c.id === "old" ? e.old : e.new))),
  }));
  const result = proportionalPersonFunding({ ...person, contracts });
  const claims = result.claims;
  const hypotheses: Hypothesis[] = month
    ? claims.flatMap((claim) =>
        claim.parts.map((part) => ({
          id: jsonHash([revision, part.id, month]),
          kind: "grant" as const,
          month,
          cents: part.cents,
          contractId: part.contractId,
          amountEvidence: modelEvidence(revision),
          claim: claimId(claim.key),
          claimVersion: claimVersion(claim),
          partId: part.id,
          allocationId: part.allocationId,
          allocationVersion: part.allocationVersion,
          hypothesisVersion: revision,
          scheduleRevision: revision,
          confirmedBookingIds: [],
        })),
      )
    : [];
  const register: FundingRegister = {
    registerVersion: revision,
    claims,
    activeClaimVersions: claims.map(claimVersion),
    booked: [],
    hypothesis: month
      ? { version: revision, scheduleRevision: revision, firstYear: year, lastYear: year, events: hypotheses }
      : null,
    claimIssues: result.issues,
    opening: null,
    disjointSettlements: [],
  };
  return { register, claims, later: hypotheses };
}
/** A selected actual contract is bound to the person and concrete start, not a way alias. */
export function stockActualTarget(input: StockComparisonInput, path: StockPathInputs) {
  if (
    !path.actualTargetId ||
    !path.targetReference?.trim() ||
    !input.fundingCase ||
    path.actualTargetId === "old" ||
    path.actualTargetId === "new"
  )
    return undefined;
  if (
    stockContractOwnership(input.fundingCase, path.actualTargetId, input.caseId, input.contractFocus)
      .conflicted
  )
    return undefined;
  const matches = input.fundingCase.accounts.flatMap((a) =>
    a.contracts.filter((c) => c.id === path.actualTargetId).map((c) => ({ a, c })),
  );
  return matches.length > 0 &&
    matches.every(
      ({ a, c }) =>
        a.person.personId === input.caseId && c.start?.slice(0, 7) === path.newStart && c.kind === "altzertg",
    )
    ? path.actualTargetId
    : undefined;
}

function curveOf(
  input: StockComparisonInput,
  path: StockPathInputs,
  contract: "old" | "new",
  opening: number | null,
  timeline: Timeline,
  allocation: ReturnType<typeof splitBudget>,
  events: Cashflow[],
  funding: FundingRegister | null,
  revision: string,
) {
  if (opening === null || input.budget === null) return null;
  const contractId = contract === "new" ? (stockActualTarget(input, path) ?? contract) : contract;
  if (
    funding?.claimIssues?.some(
      (issue) =>
        issue.reason === "B3_OPENING_INCLUSION_OPEN" &&
        funding.booked.some(
          (event) =>
            event.id === issue.path &&
            event.contractId === contractId &&
            event.month === timeline.valuationStart,
        ),
    )
  )
    return null;
  const mode = productMode(
    contract === "new" ? path.product : null,
    contract === "old" ? path.oldNetBps : path.newGrossBps,
  );
  if (!mode) return null;
  const own: Cashflow[] = allocation.flatMap((e) =>
    e[contract] > 0
      ? [
          {
            id: e.id + ":" + contract,
            kind: "regular" as const,
            month: e.month,
            cents: e[contract],
            contractId,
            amountEvidence: { ...modelEvidence(revision), source: "B3-modeled-own" },
          },
        ]
      : [],
  );
  const receiptScope = stockReceiptScope(input.caseId, input.receiptIdentity, input.valuationStart);
  const ledger = input.fundingCase
    ? stockOwnLedger(input.fundingCase, receiptScope, input.contractFocus)
    : null;
  const belongs = (e: import("./riester-stock-funding").StockOwnPayment) =>
    e.kind !== "model" && e.personId === input.caseId && e.contractId === contractId;
  if (
    ledger?.invalid.some(belongs) ||
    ledger?.valid.some(
      (e) =>
        belongs(e) &&
        e.includedInOpening &&
        (e.month > timeline.valuationStart ||
          e.openingScope !==
            stockOpeningReceiptScope(receiptScope, input.valuationStart, input.openingRevision ?? "initial")),
    )
  )
    return null;
  const actualOwn =
    ledger?.valid.filter(
      (e) =>
        belongs(e) &&
        e.month >= timeline.valuationStart &&
        e.month <= timeline.valuationEnd &&
        !e.includedInOpening,
    ) ?? [];
  own.push(
    ...actualOwn
      .filter((e) => !e.reverses)
      .map((e) => ({
        id: e.id,
        kind: "special" as const,
        month: e.month,
        cents: e.cents!,
        contractId,
        amountEvidence: { class: "B" as const, source: e.reference, version: jsonHash(e) },
      })),
  );
  const corrections: Cashflow[] = actualOwn
    .filter((e) => e.reverses)
    .map((e) => ({
      id: e.id,
      kind: "own_correction",
      month: e.month,
      cents: stockOwnSigned(e),
      contractId,
      amountEvidence: { class: "B", source: e.reference, version: jsonHash(e) },
    }));
  const modeledTaxYears =
    contract === "new" &&
    path.way !== "3" &&
    funding &&
    !allocation.some((e) => e.fundingEligible === null || e.fundingEligible === false) &&
    !actualOwn.some((e) => e.reverses)
      ? [...new Set(own.map((e) => Number(e.month.slice(0, 4))))].flatMap((year) => {
          const claims = funding.claims.filter(
            (c) => c.key.personId === input.caseId && c.key.year === year && c.key.component === "base",
          );
          const ownCents = sum(own.filter((e) => e.month.startsWith(String(year))).map((e) => e.cents));
          const direct = input.fundingCase?.accounts.length
            ? input.fundingCase.accounts.some(
                (a) => a.person.personId === input.caseId && a.person.year === year && a.role === "direct",
              )
            : input.person?.situation?.value === "direct_new";
          const allOwn = sum(
            allocation.filter((e) => e.month.startsWith(String(year))).map((e) => e.old + e.new),
          );
          return direct &&
            claims.length === 1 &&
            claims[0].regimeVersion.startsWith("estg-") &&
            claims[0].amount &&
            claims[0].parts.length === 1 &&
            claims[0].parts[0].contractId === contractId &&
            allOwn === ownCents
            ? [{ year, own: ownCents, status: "direct" as const, eligibleModel: true }]
            : [];
        })
      : undefined;
  const savings: SavingsInputs = {
    caseId: input.caseId,
    timeline,
    openingCents: opening,
    openingVersion: revision,
    own,
    contractEvents: [
      ...events
        .filter((e) => e.amountEvidence.class === "B")
        .map((e) => (e.contractId === contract ? { ...e, contractId } : e)),
      ...corrections,
    ],
    modeledContractEvents: events
      .filter((e) => e.amountEvidence.class === "S")
      .map((e) => (e.contractId === contract ? { ...e, contractId } : e)),
    profiles: [],
    funding,
    ...(modeledTaxYears ? { modelTaxYears: modeledTaxYears } : {}),
  };
  const request: CurveRequest = {
    id: path.way + ":" + contract,
    scenarioVersion: revision,
    returnEvidence: modelEvidence(revision),
    perspective: funding ? "BEDINGT_KOMBINIERT" : "OHNE_ZULAGEN",
    contractId,
    valueBasis: "nominal",
    model: mode,
  };
  let answer: ReturnType<typeof calculateCurve>;
  try {
    answer = calculateCurve(savings, request, null, publishedProductCatalog);
  } catch {
    return null;
  }
  let stress: null | { base: number | null; stressed: number | null; difference: number | null } = null;
  const profileSelection = contract === "old" ? path.oldProfile : path.newProfile;
  if (input.stress && profileSelection) {
    try {
      const { profile, product } = scenarioPortfolio(profileSelection, input.valuationStart);
      requireAvd(
        contract === "old" ? product === null : product === path.product,
        "B3_STRESS_PRODUCT",
        "stress",
      );
      const returns = product
        ? scenarioReturns(product, 0, 0)
        : scenarioReturns(null, path.oldNetBps!, path.oldNetBps!);
      const pair = calculateStressPair(
        savings,
        {
          ...request,
          model: {
            mode: "SCENARIO_PORTFOLIO",
            profile,
            product,
            returns,
            stress: { id: "B3-crash", ...input.stress, evidence: modelEvidence(revision) },
          },
        },
        null,
        publishedProductCatalog,
      );
      const result = (r: typeof pair.base) =>
        r.status === "computed" && r.value.specifiedEnd.status === "computed"
          ? r.value.specifiedEnd.cents
          : null;
      stress = {
        base: result(pair.base),
        stressed: result(pair.stress),
        difference: pair.endDifferenceCents,
      };
    } catch {
      /* Specific scenario remains open; retain independent M1. */
    }
  }
  return answer.status === "computed" ? { ...answer.value, stress } : null;
}
/** Run existing tax component models on each tranche before a single annual tax/insurance calculation. */
export function commonPayoutNet(
  tranches: readonly {
    id: string;
    events: readonly PayoutEvent[];
    basis: Parameters<typeof taxPayoutEvents>[1];
  }[],
  tax: TaxMethod,
  insurance: Insurance,
) {
  const events = tranches.flatMap((tranche) =>
    taxPayoutEvents(
      tranche.events.map((event) => ({ ...event, id: jsonHash([tranche.id, event.id]) })),
      tranche.basis,
    ),
  );
  requireAvd(new Set(events.map((e) => e.id)).size === events.length, "B3_PAYOUT_DUPLICATE", "payout");
  const years = [...new Set(events.map((e) => e.month.slice(0, 4)))];
  return years.map((year) => ({
    year,
    ...netPayoutYear(
      events.filter((e) => e.month.startsWith(year)),
      { tax, insurance, loss: "open" },
    ),
  }));
}
function modelPayout(
  capital: number | null,
  start: string,
  choice: PayoutChoice,
  product: ScenarioProductId | null,
  positions?: PayoutPositions,
  costs: SeparatePayoutCost[] = [],
  credits: { id: string; month: string; cents: number }[] = [],
) {
  if (
    capital === null ||
    choice.form === "open" ||
    choice.lumpBps === null ||
    (choice.selectiveLump === true &&
      (choice.fundedLumpBps == null ||
        choice.unfundedLumpBps == null ||
        !product ||
        product.startsWith("ruv-") ||
        choice.form !== "plan")) ||
    (choice.fundedLumpBps !== null && choice.fundedLumpBps !== undefined && choice.unfundedLumpBps == null) ||
    (choice.unfundedLumpBps !== null && choice.unfundedLumpBps !== undefined && choice.fundedLumpBps == null)
  )
    return null;
  try {
    if (choice.form === "annuity") {
      if (credits.length || costs.some((c) => !c.includedInReturn)) return null;
      if (!product && amount(choice.reportedRateCents ?? null))
        return { rate: choice.reportedRateCents!, plan: null, annuity: null };
      if (!product?.startsWith("ruv-") || choice.factorCents === null) return null;
      const annuity = calculateModelAnnuity(capital, start, choice.lumpBps ?? 0, choice.factorCents);
      return { rate: annuity.rateCents, plan: null, annuity };
    }
    if (choice.annualBps === null || !choice.endExclusive) return null;
    const selective =
      product && !product.startsWith("ruv-") && choice.fundedLumpBps != null && choice.unfundedLumpBps != null
        ? splitUnionPayout(capital, positions, choice.fundedLumpBps, choice.unfundedLumpBps, start)
        : null;
    if (!product && (credits.length || costs.some((c) => !c.includedInReturn))) return null; // No certified old plan cost mechanism.
    const plan: PlanPayout = product
      ? calculateDynamicPayout(
          capital,
          start,
          choice.endExclusive,
          choice.annualBps,
          choice.lumpBps ?? 0,
          costs,
          {
            interval: product === "pro" || product === "garantie" ? 36 : 12,
            credits,
            ...(selective ? { selective } : {}),
          },
        )
      : calculateNeutralPayout(capital, start, choice.endExclusive, choice.annualBps, choice.lumpBps ?? 0);
    return { rate: plan.rows[0].paidCents, plan, annuity: null, selective };
  } catch {
    return null;
  }
}
export function stockTaxScope(
  input: StockComparisonInput,
  path: StockPathInputs,
  contract: "old" | "new",
  capital: number,
) {
  const { paths: _paths, tax: _tax, insurance: _insurance, decision: _decision, ...common } = input;
  const { oldTax: _old, newTax: _new, transferTax: _transfer, ...scenario } = path;
  return jsonHash([common, scenario, contract, capital]);
}
/** The existing payout attribution allocates actual cash flows, including
 * interest, costs and the final cent, before separate tax-basis consumption.
 * Never manufacture a contribution basis from an allocated capital amount. */
export function attributeStockTranches(
  capital: number,
  start: string,
  pay: NonNullable<ReturnType<typeof modelPayout>>,
  tranches: readonly {
    id: string;
    funded: number;
    unfunded: number;
    unknown: number;
    contributionCents: number | null;
    holding: HoldingPeriod | null;
  }[],
  age: number | null,
) {
  requireAvd(
    new Set(tranches.map((t) => t.id)).size === tranches.length &&
      tranches.every((t) => [t.funded, t.unfunded, t.unknown].every(amount)) &&
      sum(tranches.map((t) => t.funded + t.unfunded + t.unknown)) === capital,
    "B3_TRANCHE_SUM",
    "tax",
  );
  const late = pay.plan?.rows.some((r) => "creditCents" in r && Boolean(r.creditCents));
  if (late)
    tranches = [
      ...tranches,
      { id: "late-funded", funded: 0, unfunded: 0, unknown: 0, contributionCents: null, holding: null },
    ];
  const positions: PayoutPositions = tranches.flatMap((t) => [
    { kind: "funded", cents: t.funded },
    { kind: "unfunded", cents: t.unfunded },
    { kind: "unknown", cents: t.unknown },
  ]);
  const result = tranches.map((t) => ({
    id: t.id,
    events: [] as PayoutEvent[],
    basis: { contributionCents: t.contributionCents, holding: t.holding, annuityAge: age },
  }));
  const emit = (
    month: string,
    kind: PayoutEvent["kind"],
    parts: PayoutPositions,
    values: PayoutPositions | null,
    remaining: PayoutPositions | null,
    method: PayoutEvent["method"],
  ) => {
    for (const [i, t] of result.entries()) {
      const j = i * 3,
        fundedCents = parts[j].cents ?? 0,
        unfundedCents = parts[j + 1].cents ?? 0,
        grossCents = fundedCents + unfundedCents + (parts[j + 2].cents ?? 0);
      if (!grossCents) continue;
      t.events.push({
        id: month + ":" + kind,
        month,
        kind,
        grossCents,
        fundedCents,
        unfundedCents,
        unfundedValueCents: values?.[j + 1].cents ?? null,
        final: method === "difference" && remaining !== null && (remaining[j + 1].cents ?? 0) === 0,
        method,
      });
    }
  };
  if (pay.plan) {
    let split: UnionPayoutSplit | null = null;
    if ("selective" in pay && pay.selective) {
      const selected = pay.selective;
      const paid = positions.map((p, i) => {
        const slots = positions.map((x, j) => ({ x, j })).filter((x) => x.x.kind === p.kind);
        const allocated = allocateCharge(
          selected.paid.find((x) => x.kind === p.kind)?.cents ?? 0,
          slots.map((x) => x.x.cents ?? 0),
        );
        return { ...p, cents: allocated[slots.findIndex((x) => x.j === i)] };
      });
      split = {
        ...selected,
        paid,
        retained: positions.map((p, i) => ({ ...p, cents: (p.cents ?? 0) - (paid[i].cents ?? 0) })),
      };
    }
    const attrs = attributePlan(
      pay.plan,
      start,
      positions,
      split,
      late ? (tranches.length - 1) * 3 : undefined,
    );
    if (pay.plan.lumpCents)
      emit(
        start,
        "lump",
        attrs.lump.positions,
        positions,
        positions.map((p, i) => ({ ...p, cents: (p.cents ?? 0) - (attrs.lump.positions[i].cents ?? 0) })),
        "difference",
      );
    for (const a of attrs.rows) {
      const available = a.opening.map((p, i) => ({
        ...p,
        cents: (p.cents ?? 0) + (a.earnings[i].cents ?? 0) - (a.costs[i].cents ?? 0),
      }));
      emit(a.month, "regular", a.paid, available, a.closing, "difference");
    }
  } else {
    const split = (cents: number, basis: PayoutPositions) =>
      basis.map((p, i) => ({
        ...p,
        cents: allocateCharge(
          cents,
          basis.map((p) => p.cents ?? 0),
        )[i],
      }));
    const lump = split(pay.annuity?.lumpCents ?? 0, positions);
    const rest = positions.map((p, i) => ({ ...p, cents: (p.cents ?? 0) - (lump[i].cents ?? 0) }));
    if (pay.annuity?.lumpCents) emit(start, "lump", lump, positions, rest, "difference");
    const monthly = split(pay.rate, rest);
    for (let i = 0; i < 12; i++) emit(shiftMonth(start, i), "regular", monthly, null, null, "annuity");
  }
  return result;
}
function stockTranches(
  input: StockComparisonInput,
  path: StockPathInputs,
  contract: "old" | "new",
  capital: number,
) {
  const mixed = contract === "new" && path.way === "3";
  const proofs = mixed
    ? [
        { id: "transfer", proof: path.transferTax },
        { id: "new-own", proof: path.newTax },
      ]
    : [{ id: contract, proof: contract === "old" ? path.oldTax : path.newTax }];
  const scope = stockTaxScope(input, path, contract, capital);
  const known = proofs.flatMap(({ id, proof }) => {
    if (
      !proof?.confirmed ||
      proof.capitalCents !== capital ||
      proof.scope !== scope ||
      (mixed && !proof.reference?.trim())
    )
      return [];
    const size = mixed ? proof.trancheCents : capital;
    if (
      !amount(size ?? null) ||
      size! > capital ||
      !amount(proof.fundedCents ?? 0) ||
      !amount(proof.unfundedCents ?? 0) ||
      (proof.fundedCents ?? 0) + (proof.unfundedCents ?? 0) > size!
    )
      return [];
    const holding =
      id === "transfer" && path.transfer?.month && proof.holding?.taxStart.slice(0, 7) !== path.transfer.month
        ? null
        : proof.holding;
    return [
      {
        id: contract + ":" + id,
        funded: proof.fundedCents ?? 0,
        unfunded: proof.unfundedCents ?? 0,
        unknown: size! - (proof.fundedCents ?? 0) - (proof.unfundedCents ?? 0),
        contributionCents: amount(proof.contributionCents) ? proof.contributionCents : null,
        holding,
      },
    ];
  });
  const total = sum(known.map((t) => t.funded + t.unfunded + t.unknown));
  const tranches = total > capital ? [] : known;
  const residual = total > capital ? capital : capital - total;
  if (residual || !tranches.length)
    tranches.push({
      id: contract + ":unassigned",
      funded: 0,
      unfunded: 0,
      unknown: residual,
      contributionCents: null,
      holding: null,
    });
  return tranches;
}
function modelTranche(
  input: StockComparisonInput,
  path: StockPathInputs,
  contract: "old" | "new",
  capital: number | null,
  pay: ReturnType<typeof modelPayout>,
) {
  if (capital === null || !pay) return null;
  const age = input.birthMonth
    ? Math.floor((monthIndex(input.payoutStart) - monthIndex(input.birthMonth)) / 12)
    : null;
  return attributeStockTranches(
    capital,
    input.payoutStart,
    pay,
    stockTranches(input, path, contract, capital),
    age,
  );
}
export function stockPlanCreditScope(input: StockComparisonInput, path: StockPathInputs) {
  return jsonHash([
    input.caseId,
    input.payoutStart,
    path.way,
    path.product,
    path.newStart,
    path.transfer,
    path.newPayout,
  ]);
}
export function stockDecisionScope(input: StockComparisonInput, path: StockPathInputs) {
  const { paths: _paths, decision, ...common } = input;
  return decision ? decisionScope([common, publishedProductCatalog.catalog.current], path, decision) : "";
}
export type StockProofKind =
  | "bank"
  | "exclusion"
  | "oldPayout"
  | "paidUp"
  | "newGuarantee"
  | "oldCosts"
  | "newCosts"
  | "transferAcceptance";
export function stockContractProofVersion(
  input: Pick<
    StockComparisonInput,
    "caseId" | "receiptIdentity" | "provider" | "oldProduct" | "payoutStart" | "fundingCase"
  >,
  path: StockPathInputs,
  kind: StockProofKind,
  reference: string,
) {
  const target = [
    path.product,
    path.newStart,
    path.actualTargetId,
    path.targetReference,
    path.transfer?.sourceContract,
    path.transfer?.targetContract,
  ];
  const relevantContracts =
    kind === "oldPayout" || kind === "paidUp" || kind === "oldCosts"
      ? ["old"]
      : kind === "exclusion" || kind === "transferAcceptance"
        ? ["old", path.actualTargetId, path.transfer?.sourceContract, path.transfer?.targetContract]
        : [path.actualTargetId, path.transfer?.targetContract];
  const contractFacts = stockFundingContractFacts(input.fundingCase, relevantContracts);
  const specific =
    kind === "bank"
      ? [target, path.bankAvailable]
      : kind === "exclusion"
        ? [target, path.transfer?.month, path.exclusion]
        : kind === "oldCosts"
          ? [path.oldCostsKnown]
          : kind === "newCosts"
            ? [target, path.newCostsKnown]
            : kind === "transferAcceptance"
              ? [
                  target,
                  path.transfer?.month,
                  path.transfer?.date,
                  path.transfer?.valueCents,
                  path.transfer?.sourceFeeCents,
                  path.transfer?.destinationFeeCents,
                  path.transfer?.netValue,
                  path.transfer?.kind,
                  path.transfer?.reference,
                  path.transfer?.accepted,
                ]
              : kind === "oldPayout"
                ? [
                    path.oldPayout.form,
                    path.oldPayout.endExclusive,
                    path.oldPayout.reportedRateCents,
                    path.oldPayout.lumpBps,
                    path.oldResidualAnnuity,
                  ]
                : kind === "paidUp"
                  ? [path.oldGuaranteeAfterPaidUp?.value, path.oldGuaranteeMonth]
                  : [
                      target,
                      path.newGuaranteeProof?.value,
                      path.newGuaranteeMonth,
                      path.transfer?.reference,
                      path.transfer?.date,
                    ];
  return jsonHash([
    input.caseId,
    input.receiptIdentity,
    input.provider,
    input.oldProduct,
    input.payoutStart,
    path.way,
    kind,
    reference,
    contractFacts,
    specific,
  ]);
}
const stockContractProofValid = (
  input: StockComparisonInput,
  path: StockPathInputs,
  kind: StockProofKind,
  evidence: Evidence | undefined,
) =>
  !input.fundingCase ||
  (evidence?.class === "B" &&
    !!evidence.source.trim() &&
    evidence.version === stockContractProofVersion(input, path, kind, evidence.source));

function independentStockExclusions(input: StockComparisonInput, path: StockPathInputs) {
  const reasons: string[] = [];
  const added = path.way === "3" || path.way === "4A" || path.way === "4B";
  const union = path.product === "basis" || path.product === "pro" || path.product === "garantie";
  if (
    added &&
    path.bankAvailable === false &&
    stockContractProofValid(input, path, "bank", path.bankEvidence)
  )
    reasons.push("Der konkrete Vertriebsweg ist nicht verfügbar.");
  if (added && path.hardLifetime && union)
    reasons.push("Lebenslange Leistung im gewählten neuen Union-Tarif nicht vorgesehen.");
  const effectiveTransferAccepted =
    path.transfer?.accepted !== null &&
    path.transfer?.accepted !== undefined &&
    stockContractProofValid(input, path, "transferAcceptance", path.transferAcceptanceEvidence)
      ? path.transfer.accepted
      : null;
  if (path.way === "3" && effectiveTransferAccepted === false)
    reasons.push("Annahme des Übertrags für diesen Zielvertrag abgelehnt.");
  if (
    path.way === "3" &&
    union &&
    /^union/i.test(input.provider) &&
    /^UniProfiRente/i.test(input.oldProduct) &&
    path.exclusionConfirmed &&
    stockContractProofValid(input, path, "exclusion", path.exclusionEvidence) &&
    path.exclusion !== "none" &&
    path.exclusion !== "open"
  )
    reasons.push("Einschlägiger Ausschluss im konkret betrachteten Union-Übertrag.");
  return reasons;
}
function computeWay(input: StockComparisonInput, path: StockPathInputs, revision: string) {
  const reasons: string[] = [];
  const excluded: string[] = [];
  const added = path.way === "3" || path.way === "4A" || path.way === "4B";
  const union = path.product === "basis" || path.product === "pro" || path.product === "garantie";
  const oldCostsBound =
    path.oldCostsKnown && stockContractProofValid(input, path, "oldCosts", path.oldCostsEvidence);
  const newCostsBound =
    path.newCostsKnown && stockContractProofValid(input, path, "newCosts", path.newCostsEvidence);
  const effectiveTransferAccepted =
    path.transfer?.accepted !== null &&
    path.transfer?.accepted !== undefined &&
    stockContractProofValid(input, path, "transferAcceptance", path.transferAcceptanceEvidence)
      ? path.transfer.accepted
      : null;
  let routed: ReturnType<typeof routeStockBudget> = null;
  try {
    routed = routeStockBudget(input, path);
  } catch {
    /* Invalid allocation leaves independent prerequisites intact. */
  }
  const allocation = routed ?? [];
  if (!routed) reasons.push("Zahlungszuordnung oder Nachweis der abweichenden Route offen.");
  if (input.budget === null) reasons.push("Datierter Eigenaufwand fehlt.");
  if (!input.oldOpening) reasons.push("Bestandswert mit Stichtag fehlt.");
  if (added && path.actualTargetId && !stockActualTarget(input, path))
    reasons.push("Zahlungszuordnung zum tatsächlichen Zielvertrag offen.");
  if (added && !path.product) reasons.push("Zielprodukt prüfen.");
  if (
    added &&
    path.bankAvailable === false &&
    stockContractProofValid(input, path, "bank", path.bankEvidence)
  )
    excluded.push("Der konkrete Vertriebsweg ist nicht verfügbar.");
  if (
    added &&
    (path.bankAvailable === null || !stockContractProofValid(input, path, "bank", path.bankEvidence))
  )
    reasons.push("Bank-/Vertriebsweg nicht bestätigt.");
  if (path.hardLifetime && added && union)
    excluded.push("Lebenslange Rente im gewählten neuen Union-Tarif nicht vorgesehen.");
  if (path.way === "1" && path.regime === null) reasons.push("Tatsächlich wirksames Förderregime offen.");
  if (path.way !== "1" && !path.newRegimeConfirmed)
    reasons.push("Personenbezogener Förderwechsel nicht bestätigt.");
  if (path.way === "1" && path.regime === "new" && !path.newRegimeConfirmed)
    reasons.push("Zeitlicher Regimeverlauf prüfen.");
  if (
    path.way === "4A" &&
    (!path.paidUpTermsKnown || !stockContractProofValid(input, path, "paidUp", path.paidUpEvidence))
  )
    reasons.push("Garantie und Bedingungen der Beitragsfreistellung prüfen.");
  const termMonths =
    validMonth(path.newStart) && validMonth(input.payoutStart)
      ? monthIndex(input.payoutStart) - monthIndex(path.newStart)
      : null;
  if (added && termMonths !== null && path.newStart < "2027-01")
    excluded.push("Neuabschluss vor Marktstart.");
  if (added && validMonth(input.payoutStart) && input.payoutStart < "2029-01")
    excluded.push("Auszahlbeginn vor regulärem Marktstart der Auszahlung.");
  if (path.product === "garantie" && added && termMonths !== null && termMonths < 60)
    excluded.push("Fünf Jahre bis Auszahlbeginn nicht erfüllt.");
  if (path.product?.startsWith("ruv-") && added && termMonths !== null && termMonths < 24)
    excluded.push("Zwei Jahre bis Auszahlbeginn nicht erfüllt.");
  if (added && termMonths === null) reasons.push("Vertragsbeginn und Laufzeit offen.");
  if (added && path.newStart && path.newStart < input.valuationStart)
    reasons.push("Neuabschluss vor Modellstichtag: Bestand und Zahlungszuordnung gesondert prüfen.");
  if (added && termMonths !== null && termMonths < 0) excluded.push("Neuabschluss nicht vor Auszahlbeginn.");
  if (added && !path.newStart) reasons.push("Zahlungszuordnung zum Neuvertragsbeginn offen.");
  if (path.way === "3" && path.transfer?.month && path.transfer.month > input.payoutStart)
    excluded.push("Übertrag nach Auszahlbeginn nicht im untersuchten Wechselweg.");
  if (path.way === "3" && path.transfer?.month && path.newStart && path.transfer.month < path.newStart)
    excluded.push("Zielvertrag besteht im Übertragungsmonat noch nicht.");
  if (added && !input.birthMonth) reasons.push("Alter und zulässiger Auszahlbeginn noch offen.");
  if (added && validMonth(input.birthMonth) && validMonth(input.payoutStart)) {
    if (path.product?.startsWith("ruv-") && validMonth(path.newStart)) {
      const startAge = monthIndex(path.newStart) - monthIndex(input.birthMonth);
      if (startAge < 16 * 12 || startAge >= 69 * 12)
        excluded.push("R+V Eintrittsalter 16 bis 68 nicht erfüllt.");
    }
    const age = monthIndex(input.payoutStart) - monthIndex(input.birthMonth);
    if (age > 70 * 12) excluded.push("Auszahlbeginn nach 70. Lebensjahr.");
    else if (age < 65 * 12) reasons.push("Ausnahme für früheren Auszahlbeginn prüfen.");
  }
  const transfer = path.way === "3" ? transferAmounts(path.transfer) : null;
  if (path.way === "3") {
    if (
      union &&
      /^union/i.test(input.provider) &&
      /^UniProfiRente/i.test(input.oldProduct) &&
      path.exclusionConfirmed &&
      stockContractProofValid(input, path, "exclusion", path.exclusionEvidence) &&
      path.exclusion !== "none" &&
      path.exclusion !== "open"
    )
      excluded.push("Einschlägiger Ausschluss im konkret betrachteten Union-Übertrag.");
    if (effectiveTransferAccepted === false)
      excluded.push("Annahme des Übertrags für diesen Zielvertrag abgelehnt.");
    if (!path.transfer || effectiveTransferAccepted !== true || transfer?.in == null || transfer?.out == null)
      reasons.push("Übertragungswert, Kosten, Termin und Annahme prüfen.");
  }
  if (!oldCostsBound && path.way !== "3")
    reasons.push("Individuelle Altvertragskosten offen; reine Nettorenditeannahme.");
  if (added && !newCostsBound)
    reasons.push("Zielkosten sind Arbeitswerte, keine individuellen Tarifkosten.");
  const ownershipVerified = input.fundingCase === undefined || stockTransferOwned(input, path);
  const transferCostsVerified = input.fundingCase === undefined || stockTransferCostsKnown(input, path);
  const fees = separateStockFees(path.fees, input.fundingCase ? { input, path } : undefined);
  if (path.way === "3" && !transferCostsVerified)
    reasons.push("Übertragungswert, Kosten, Termin und Annahme prüfen: vollständiger Gebührenbeleg offen.");
  if (path.way === "3" && !ownershipVerified)
    reasons.push(
      "Übertragungswert, Kosten, Termin und Annahme prüfen: Vertragsinhaber-/Identitätsnachweis offen.",
    );
  if (fees.open) reasons.push("Gebührengegenstand oder Kostenabgrenzung offen.");
  const event = (
    id: string,
    kind: "transfer" | "contract_fee",
    month: string,
    cents: number,
    contract: "old" | "new",
  ): Cashflow => ({
    id,
    kind,
    month,
    cents,
    contractId: contract,
    amountEvidence:
      kind === "transfer" &&
      ownershipVerified &&
      transferCostsVerified &&
      effectiveTransferAccepted === true &&
      path.transfer?.reference?.trim()
        ? { class: "B", source: path.transfer.reference, version: jsonHash(path.transfer) }
        : modelEvidence(revision),
  });
  const contractEvents = fees.fees
    .filter((f) => f.month < input.payoutStart)
    .map((f) => ({
      ...event("fee:" + jsonHash(f), "contract_fee", f.month, -f.cents!, f.contract),
      ...(f.reference
        ? { amountEvidence: { class: "B" as const, source: f.reference, version: f.scope! } }
        : {}),
    }));
  const atPayout = path.way === "3" && path.transfer?.month === input.payoutStart;
  if (
    path.way === "3" &&
    !atPayout &&
    transfer &&
    transfer.in !== null &&
    transfer.out !== null &&
    path.transfer
  ) {
    if (transfer.out)
      contractEvents.push(event("transfer:out", "transfer", path.transfer.month, -transfer.out, "old"));
    if (transfer.in)
      contractEvents.push(event("transfer:in", "transfer", path.transfer.month, transfer.in, "new"));
  }
  const correctedTransfer =
    path.way === "3"
      ? stockTransferCorrections(
          input,
          path.transfer,
          ownershipVerified && transferCostsVerified && effectiveTransferAccepted === true,
        )
      : { events: [], open: false };
  contractEvents.push(...correctedTransfer.events);
  if (correctedTransfer.open)
    reasons.push("Korrektur des Übertrags offen: ursprünglicher Nachweis bleibt erhalten.");
  const timelineValid =
    validMonth(input.payoutStart) &&
    validMonth(input.valuationStart) &&
    input.payoutStart > input.valuationStart;
  const horizonEnd = timelineValid ? shiftMonth(input.payoutStart, -1) : "2028-12";
  if (!timelineValid) reasons.push("Bewertungszeitraum offen oder widersprüchlich.");
  const timeline: Timeline = {
    valuationStart: input.valuationStart,
    valuationEnd: horizonEnd,
    contributions: { kind: "regular", first: input.valuationStart, last: horizonEnd },
    finalFundingYear: Number(horizonEnd.slice(0, 4)),
    payoutStart: { month: input.payoutStart, evidence: "S", version: revision },
  };
  const person =
    path.regime === "old"
      ? input.oldFunding
      : path.regime === "new" && path.newRegimeConfirmed
        ? input.person
        : null;
  const evidence = modelEvidence(revision);
  const contractIds = added ? [...(allocation.some((e) => e.old > 0) ? ["old"] : []), "new"] : ["old"];
  const configured = person
    ? {
        ...person,
        contracts: contractIds.map((id) => ({ id, ownCents: 0, eligibility: evidence })),
        contractScope: evidence,
      }
    : null;
  const latestClaimPayment = configured
    ? allocation.filter((e) => e.month.startsWith(String(configured.year))).at(-1)?.month
    : null;
  const grantMonth =
    input.grantMonth && (!latestClaimPayment || input.grantMonth >= latestClaimPayment)
      ? input.grantMonth
      : null;
  if (!configured && !input.fundingCase?.accounts.length)
    reasons.push("Förderbetrag nicht bekannt; Kapitalmodell ohne unbestätigte Zulagen.");
  if (configured && !input.fundingCase?.accounts.length && !grantMonth)
    reasons.push("Gutschriftstermin offen oder vor letztem Eigenbeitrag; keine modellierte Gutschrift.");
  if (
    configured &&
    !input.fundingCase?.accounts.length &&
    allocation.some((e) => !e.month.startsWith(String(configured.year)))
  )
    reasons.push("Fördergrundlagen anderer Beitragsjahre noch offen.");
  const scopeReceipt = input.fundingCase
    ? stockReceiptScope(
        input.caseId,
        input.receiptIdentity ?? [input.provider, input.oldProduct],
        input.valuationStart,
      )
    : undefined;
  const yearlyAccounts =
    input.fundingCase && routed
      ? deriveStockAccounts(
          input.fundingCase,
          path.fundingStrategy,
          input.caseId,
          path.way,
          path.newStart,
          path.newRegimeConfirmed,
          allocation,
          path.regimeElectionDate,
          scopeReceipt,
          stockActualTarget(input, path),
          input.contractFocus,
        )
      : [];
  let annual: ReturnType<typeof annualStockFunding> | null = null;
  if (timelineValid && (yearlyAccounts.length || input.fundingCase?.bookings.length)) {
    try {
      annual = annualStockFunding(
        yearlyAccounts,
        input.fundingCase?.bookings ?? [],
        null,
        input.valuationStart,
        horizonEnd,
        revision,
        scopeReceipt,
        input.fundingCase?.accounts ?? [],
        scopeReceipt
          ? stockOpeningReceiptScope(scopeReceipt, input.valuationStart, input.openingRevision ?? "initial")
          : undefined,
        input.fundingCase ? openStockChildConflicts(input.fundingCase) : [],
        input.fundingCase,
        input.contractFocus,
      );
    } catch {
      reasons.push("Förderkonto inkonsistent; andere Grundlagen bleiben erhalten.");
    }
  }
  const funding =
    annual ??
    makeFunding(
      routed && !input.fundingCase?.accounts.length ? configured : null,
      allocation,
      grantMonth,
      revision,
    );
  if (annual && annual.issues.length)
    reasons.push("Mehrvertragsförderung oder Abgleich der tatsächlichen Buchungen teilweise offen.");
  if (
    annual &&
    allocation.some(
      (e) =>
        !yearlyAccounts!.some(
          (a) => a.person.personId === input.caseId && e.month.startsWith(String(a.person.year)),
        ),
    )
  )
    reasons.push("Weitere Beitragsjahre ohne bestätigte Fördergrundlagen.");
  if (funding.claims.some((c) => c.amount === null) || funding.register?.claimIssues?.length)
    reasons.push("Förderumfang oder einzelne Zuordnung noch offen; berechenbare Teilbeträge separat.");
  if (path.way === "3" && configured && allocation.some((e) => e.old > 0))
    reasons.push(
      "Förderfähige Einzahlungen vor Übertrag und deren Zuordnung im Wechseljahr gesondert nachweisen.",
    );
  const staleExtraOpening = input.fundingCase?.ownPayments.some(
    (e) =>
      e.personId === input.caseId &&
      e.contractId === "old" &&
      e.month === input.valuationStart &&
      e.includedInOpening &&
      e.openingScope !==
        stockOpeningReceiptScope(
          scopeReceipt ?? "",
          input.valuationStart,
          input.openingRevision ?? "initial",
        ),
  );
  if (staleExtraOpening) reasons.push("Anfangsbestandszuordnung einer tatsächlichen Eigenzahlung offen.");
  const actualOldAfterClosure =
    path.way === "3" &&
    path.transfer?.kind === "full" &&
    input.fundingCase?.ownPayments.some(
      (e) =>
        e.contractId === "old" &&
        e.personId === input.caseId &&
        e.month >= path.transfer!.month &&
        !e.includedInOpening,
    );
  if (actualOldAfterClosure)
    reasons.push("Tatsächliche Altzahlung nach vollständigem Übertrag: Vertragsstatus und Zuordnung prüfen.");
  const old =
    routed && timelineValid && !actualOldAfterClosure && !staleExtraOpening
      ? curveOf(
          input,
          path,
          "old",
          input.oldOpening?.value ?? null,
          timeline,
          allocation,
          contractEvents,
          funding.register,
          revision,
        )
      : null;
  const newer =
    routed &&
    timelineValid &&
    added &&
    path.product &&
    (!path.actualTargetId || (stockActualTarget(input, path) && path.newStart >= input.valuationStart))
      ? curveOf(
          input,
          path,
          "new",
          path.way === "3" && transfer?.in == null ? null : 0,
          timeline,
          allocation,
          contractEvents,
          funding.register,
          revision,
        )
      : null;
  // A full transfer can close the old contract only if its actual modeled
  // residual is reconciled; do not silently discard a different market value.
  const balance = (curve: typeof old) =>
    curve?.specifiedEnd.status === "computed" ? curve.specifiedEnd.cents : null;
  let oldBalance = path.way === "3" && transfer?.out == null ? null : balance(old),
    newBalance = added ? balance(newer) : 0;
  if (atPayout) {
    const effective =
      path.oldGuarantee?.evidence.class === "B" &&
      path.oldGuaranteeMonth === input.payoutStart &&
      oldBalance !== null
        ? Math.max(oldBalance, path.oldGuarantee.value)
        : oldBalance;
    // Transfer at payout requires the actual agreed closing statement; not a
    // previously guaranteed amount substituted for the transfer value.
    if (
      effectiveTransferAccepted === true &&
      effective !== null &&
      transfer?.out === effective &&
      transfer.in !== null &&
      newBalance !== null
    ) {
      oldBalance = 0;
      newBalance += transfer.in;
    } else {
      oldBalance = null;
      newBalance = null;
      reasons.push("Abrechnung und Annahme des Übertrags am tatsächlichen Auszahlbeginn offen.");
    }
  }
  if (path.way === "3" && path.transfer?.kind !== "partial" && oldBalance !== null && oldBalance !== 0)
    reasons.push(
      "Alt-Abschlusswert und tatsächlicher Übertrag sind nicht abgestimmt; Gesamtwert des vollständigen Übertrags offen.",
    );
  if (path.way === "3" && (!path.transferTax || !path.newTax))
    reasons.push(
      "Steuerliche Herkunft des übertragenen Kapitals und späterer Beiträge separat je Tranche nachweisen.",
    );
  const oldGuarantee =
    path.way === "3" ? null : path.way === "4A" ? path.oldGuaranteeAfterPaidUp : path.oldGuarantee;
  const validOldGuarantee =
    oldGuarantee?.evidence.class === "B" &&
    path.oldGuaranteeMonth === input.payoutStart &&
    (path.way !== "4A" || stockContractProofValid(input, path, "paidUp", path.paidUpEvidence))
      ? oldGuarantee.value
      : null;
  const oldStart = oldBalance === null ? null : Math.max(oldBalance, validOldGuarantee ?? 0);
  const mainClaims = funding.claims.filter((c) => c.key.personId === input.caseId || !annual);
  const knownGrants = sum(mainClaims.filter((c) => c.amount !== null).map((c) => c.amount!.cents));
  const newGrantBefore = sum(
    (annual?.payments ?? funding.later)
      .filter(
        (e) => e.contractId === (stockActualTarget(input, path) ?? "new") && e.month < input.payoutStart,
      )
      .map((e) => e.cents),
  );
  const modeledNewGuarantee =
    path.product === "garantie" &&
    termMonths !== null &&
    termMonths >= 60 &&
    newBalance !== null &&
    (path.way !== "3" || (transfer?.in != null && effectiveTransferAccepted === true)) &&
    funding.register &&
    funding.claims.every((c) => c.amount !== null) &&
    !funding.register.claimIssues?.length &&
    allocation.every((e) =>
      annual
        ? yearlyAccounts!.some(
            (a) => a.person.personId === input.caseId && e.month.startsWith(String(a.person.year)),
          )
        : configured && e.month.startsWith(String(configured.year)),
    )
      ? (transfer?.in ?? 0) + sum(allocation.map((e) => e.new)) + newGrantBefore
      : null;
  const validNewGuarantee =
    ((path.product === "garantie" && termMonths !== null && termMonths >= 60) ||
      (path.product === "ruv-garantie-80" && termMonths !== null && termMonths >= 24)) &&
    path.newGuaranteeMonth === input.payoutStart &&
    path.newGuaranteeProof?.evidence.class === "B" &&
    stockContractProofValid(input, path, "newGuarantee", path.newGuaranteeProof.evidence) &&
    (!input.fundingCase ||
      !!stockActualTarget(input, path) ||
      (path.way === "3" && ownershipVerified && transferCostsVerified)) &&
    (path.way !== "3" || (ownershipVerified && transferCostsVerified && effectiveTransferAccepted === true))
      ? path.newGuaranteeProof.value
      : null;
  const newGuarantee = validNewGuarantee ?? modeledNewGuarantee;
  if ((path.product === "garantie" || path.product === "ruv-garantie-80") && newGuarantee === null)
    reasons.push("Wirksame Garantiebasis zum konkreten Auszahltermin offen.");
  const newStart = newBalance === null ? null : Math.max(newBalance, newGuarantee ?? 0);
  const payoutFees = (contract: "old" | "new"): SeparatePayoutCost[] =>
    fees.fees
      .filter((f) => f.contract === contract && f.month >= input.payoutStart)
      .map((f) => ({ documented: true, includedInReturn: false, cents: f.cents!, month: f.month }));
  const newPositions =
    newStart === null
      ? undefined
      : stockTranches(input, path, "new", newStart).reduce<PayoutPositions>(
          (p, t) => [
            { kind: "funded", cents: (p[0].cents ?? 0) + t.funded },
            { kind: "unfunded", cents: (p[1].cents ?? 0) + t.unfunded },
            { kind: "unknown", cents: (p[2].cents ?? 0) + t.unknown },
          ],
          [
            { kind: "funded", cents: 0 },
            { kind: "unfunded", cents: 0 },
            { kind: "unknown", cents: 0 },
          ] as PayoutPositions,
        );
  const oldPayoutBound =
    path.oldPayoutConfirmed &&
    stockContractProofValid(input, path, "oldPayout", path.oldPayoutEvidence) &&
    (!input.fundingCase ||
      path.oldPayout.form !== "plan" ||
      path.oldResidualAnnuity === "retained" ||
      path.oldResidualAnnuity === "waived");
  const oldPay = oldPayoutBound
    ? modelPayout(oldStart, input.payoutStart, path.oldPayout, null, undefined, payoutFees("old"))
    : null;
  const planCredits =
    annual?.later
      .filter(
        (e) =>
          e.amountEvidence.class === "B" &&
          (e.contractId === "new" ||
            (e.contractId === path.transfer?.targetContract && effectiveTransferAccepted === true)) &&
          (input.fundingCase?.bookings.some(
            (b) => b.id === e.id && b.planCreditScope === stockPlanCreditScope(input, path),
          ) ||
            path.fundingStrategy?.planCredits?.some(
              (b) =>
                b.bookingId === e.id && b.reference.trim() && b.scope === stockPlanCreditScope(input, path),
            )) &&
          e.month >= input.payoutStart &&
          e.month < path.newPayout.endExclusive,
      )
      .map((e) => ({ id: e.id, month: e.month, cents: e.cents })) ?? [];
  const newPay = added
    ? modelPayout(
        newStart,
        input.payoutStart,
        path.newPayout,
        path.product,
        newPositions,
        payoutFees("new"),
        planCredits,
      )
    : null;
  const oldTranche = path.way === "3" ? null : modelTranche(input, path, "old", oldStart, oldPay);
  const newTranche = added ? modelTranche(input, path, "new", newStart, newPay) : null;
  const completePayout = (path.way === "3" || oldTranche !== null) && (!added || newTranche !== null);
  const tranches = [...(oldTranche ?? []), ...(newTranche ?? [])];
  const net =
    completePayout && tranches.length ? commonPayoutNet(tranches, input.tax, input.insurance) : null;
  if (path.way !== "3" && !oldPayoutBound)
    reasons.push("Individuelle Alt-Auszahlrechte und Restverrentung offen.");
  if (added && !newPay) reasons.push("Neue Auszahlform oder Leistungsgrundlage offen.");
  const criterion = input.decision?.criterion;
  const criterionProof = input.decision?.ways[path.way]?.criterion;
  const knownFees = fees.known;
  const requiredCostContracts: readonly ("old" | "new")[] =
    path.way === "3" ? ["new"] : added ? ["old", "new"] : ["old"];
  const hasCompletePhase = (contract: "old" | "new", phase: "saving" | "payout") =>
    knownFees.some(
      (f) =>
        f.contract === contract &&
        (phase === "saving" ? f.month < input.payoutStart : f.month >= input.payoutStart) &&
        (!input.fundingCase || (f.phase === phase && f.completePhase)),
    );
  const actualCostsComparable =
    !fees.open &&
    (path.way === "3" || oldCostsBound) &&
    (!added || newCostsBound) &&
    (path.way !== "3" || transferCostsVerified) &&
    requiredCostContracts.every(
      (contract) => hasCompletePhase(contract, "saving") && hasCompletePhase(contract, "payout"),
    ) &&
    criterionProof?.value === sum(knownFees.map((f) => f.cents!));
  const guaranteeComparable =
    (path.way === "3" || validOldGuarantee !== null) &&
    (!added || validNewGuarantee !== null) &&
    criterionProof?.value === (path.way === "3" ? 0 : (validOldGuarantee ?? 0)) + (validNewGuarantee ?? 0);
  const criterionComparable =
    criterion === "cost"
      ? actualCostsComparable
      : criterion === "guarantee"
        ? guaranteeComparable
        : criterion === "lifetime"
          ? path.oldPayoutConfirmed &&
            !added &&
            path.oldPayout.form === "annuity" &&
            amount(path.oldPayout.reportedRateCents ?? null) &&
            criterionProof?.value === path.oldPayout.reportedRateCents
          : criterion === "risk"
            ? Boolean(criterionProof)
            : false;
  const scope = stockDecisionScope(input, path);
  // Economic amounts and actual feasibility are independent. Missing K2,
  // tax or rate information cannot by itself invalidate a feasible contract.
  const necessaryOpen = reasons.filter((reason) =>
    /Förderregime|Förderwechsel|Jahresbezug|Freistellung|Vertriebsweg|Zielprodukt|Vertragsbeginn|Neuabschluss vor Modell|Zahlungszuordnung|Alter und|Ausnahme für|Übertragungswert, Kosten|Alt-Auszahlrechte|Abrechnung und Annahme/.test(
      reason,
    ),
  );
  const assessment = assessStockWay(path.way, scope, input.decision, excluded, necessaryOpen);
  const U = assessment.U;
  const ownLedger = input.fundingCase
    ? stockOwnLedger(
        input.fundingCase,
        stockReceiptScope(input.caseId, input.receiptIdentity, input.valuationStart),
        input.contractFocus,
      )
    : null;
  const validExtras = ownLedger?.valid.filter((e) => e.personId === input.caseId) ?? [];
  const invalidExtras = ownLedger?.invalid.filter((e) => e.personId === input.caseId) ?? [];
  const extraOwn = invalidExtras.length ? null : safeStockSum(validExtras.map(stockOwnSigned));
  const totalOwn =
    routed && extraOwn !== null
      ? safeStockSum([...allocation.filter((e) => !e.extra).map((e) => e.cents), extraOwn])
      : null;
  const actualNewContractId = stockActualTarget(input, path) ?? path.actualTargetId ?? "new";
  const oldExtraInvalid = invalidExtras.some((e) => e.kind !== "model" && e.contractId === "old");
  const newExtraInvalid = invalidExtras.some(
    (e) => e.kind !== "model" && e.contractId === actualNewContractId,
  );
  const actualExtra = (role: "old" | "new") =>
    validExtras
      .filter(
        (e) =>
          e.kind !== "model" &&
          e.contractId === (role === "new" ? (stockActualTarget(input, path) ?? role) : role),
      )
      .map(stockOwnSigned);
  if (invalidExtras.length) reasons.push("Eigenzahlung oder Korrektur nicht eindeutig belegt.");
  if (
    validExtras.some(
      (e) =>
        e.includedInOpening &&
        (e.month > input.valuationStart ||
          e.openingScope !==
            stockOpeningReceiptScope(
              scopeReceipt ?? "",
              input.valuationStart,
              input.openingRevision ?? "initial",
            )),
    )
  )
    reasons.push("Anfangsbestandszuordnung einer tatsächlichen Eigenzahlung offen.");
  if (
    validExtras.some(
      (e) => e.kind !== "model" && e.contractId !== "old" && e.contractId !== stockActualTarget(input, path),
    )
  )
    reasons.push(
      "Tatsächliche Eigenzahlung außerhalb der für diesen Weg gebundenen Verträge; im gemeinsamen Aufwand enthalten.",
    );
  const total =
    !correctedTransfer.open &&
    oldBalance !== null &&
    newBalance !== null &&
    (path.way !== "3" ||
      oldBalance === 0 ||
      (path.transfer?.kind === "partial" && effectiveTransferAccepted === true))
      ? oldBalance + newBalance
      : null;
  const later = funding.later.filter((e) => e.month >= input.payoutStart);
  return {
    way: path.way,
    U,
    scope,
    criterionComparable,
    checks: assessment.checks,
    reasons: [...new Set([...assessment.reasons, ...reasons])],
    R: (total === null
      ? "nicht_berechenbar"
      : funding.register?.claimIssues?.length
        ? "bedingt_berechnet"
        : "aktuell_berechnet") as R,
    results: {
      capital: (total === null ? "nicht_berechenbar" : "aktuell_berechnet") as R,
      grant: (funding.claims.length &&
      funding.claims.every((c) => c.amount !== null) &&
      !funding.register?.claimIssues?.length
        ? "aktuell_berechnet"
        : funding.claims.some((c) => c.amount !== null)
          ? "bedingt_berechnet"
          : "nicht_berechenbar") as R,
      transfer: (path.way !== "3" || (transfer?.in != null && transfer?.out != null)
        ? "aktuell_berechnet"
        : "nicht_berechenbar") as R,
      guarantee: (validOldGuarantee !== null || newGuarantee !== null
        ? "aktuell_berechnet"
        : "nicht_berechenbar") as R,
      payout: (completePayout ? "aktuell_berechnet" : "nicht_berechenbar") as R,
      net: (net?.every((y) => y.rows.every((r) => r.netCents !== null))
        ? "aktuell_berechnet"
        : "nicht_berechenbar") as R,
    },
    oldBalance,
    newBalance,
    total,
    oldStart,
    newStart,
    oldGuarantee: validOldGuarantee,
    newGuarantee,
    transfer,
    transferCorrections: correctedTransfer,
    transferOwnershipVerified: ownershipVerified,
    transferCostsVerified,
    feeEvidence: {
      open: fees.open,
      known: knownFees,
      validIds: fees.validIds,
      additional: sum(fees.fees.map((f) => f.cents!)),
    },
    actualOwnRecords: validExtras
      .filter((e) => e.kind !== "model")
      .map((e) => ({
        ...e,
        signedCents: stockOwnSigned(e),
        role: e.contractId === "old" ? "old" : e.contractId === stockActualTarget(input, path) ? "new" : null,
      })),
    oldResidualAnnuity: oldPayoutBound ? (path.oldResidualAnnuity ?? "open") : "open",
    allocation,
    ownOld:
      routed && !oldExtraInvalid
        ? safeStockSum([...allocation.map((e) => e.old), ...actualExtra("old")])
        : null,
    ownNew:
      routed && !newExtraInvalid
        ? safeStockSum([...allocation.map((e) => e.new), ...actualExtra("new")])
        : null,
    extraOwn,
    totalOwn,
    knownGrants: mainClaims.some((c) => c.amount !== null) ? knownGrants : null,
    planCredits,
    annualFunding: annual
      ? {
          selection: annual.selection,
          results: annual.results,
          issues: annual.issues,
          scope: annual.scope,
          payments: annual.payments,
          assignments: annual.assignments,
        }
      : null,
    grantClaims: funding.claims,
    grantSchedule: annual ? [...annual.payments, ...annual.later] : funding.later,
    laterGrants: later,
    oldPay,
    newPay,
    net,
    oldCurve: old,
    newCurve: newer,
    revision,
  };
}
export function compareStock(input: StockComparisonInput) {
  requireAvd(
    input.paths.length === 5 &&
      stockWays.every((way) => input.paths.filter((p) => p.way === way).length === 1),
    "B3_PATH_SET",
    "paths",
  );
  const revision = jsonHash(input);
  const output = input.paths.map((path) => {
    const { paths: _paths, decision: _decision, ...common } = input;
    const pathRevision = jsonHash([common, path]);
    try {
      return computeWay(input, path, pathRevision);
    } catch {
      const scope = stockDecisionScope(input, path);
      const excluded = independentStockExclusions(input, path);
      const assessment = assessStockWay(path.way, scope, input.decision, excluded, [
        "Datums- oder Fallgrundlagen noch nicht konsistent.",
      ]);
      return {
        way: path.way,
        U: assessment.U,
        R: "nicht_berechenbar" as const,
        scope,
        reasons: assessment.reasons,
        revision: pathRevision,
      };
    }
  });
  return { revision, caseId: input.caseId, ...decideStock(output, input.decision), paths: output };
}
export function availableOldNewPerson(input: {
  personId: string;
  year: number;
  regime: "old" | "new";
  evidence: PersonYearInput["contractScope"] & {};
  children: PersonYearInput["children"];
  childScope: PersonYearInput["childScope"];
  oldRiester: unknown;
}): PersonYearInput {
  return {
    personId: input.personId,
    year: input.year,
    ruleVersion:
      input.regime === "new"
        ? input.year === 2027
          ? "estg-2027-v1"
          : "estg-2028-v1"
        : input.year === 2026
          ? "alt-2026-checked-20261028"
          : input.year === 2027
            ? "alt-bestand-2027-checked-20261028"
            : "alt-bestand-2028-checked-20261028",
    situation: fact(input.regime === "old" ? "direct_old" : "direct_new", input.evidence),
    oldRiester: input.oldRiester,
    partnerPersonId: null,
    partnerReview: null,
    contractScope: input.evidence,
    contracts: [],
    childScope: input.childScope,
    children: input.children,
    bonus: { beforeAgeLimit: null, priorReceipt: null },
    allocations: [],
  };
}
