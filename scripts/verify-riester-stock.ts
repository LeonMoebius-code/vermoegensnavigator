import { test } from "node:test";
import assert from "node:assert/strict";
import {
  availableOldNewPerson,
  compareStock,
  modelEvidence,
  proportionalPersonFunding,
  regimeForPersonYear,
  selectFundingContracts,
  separateStockFees,
  splitBudget,
  stockWays,
  transferAmounts,
  commonPayoutNet,
  type StockPathInputs,
  type StockComparisonInput,
} from "../app/domain/retirement/riester-stock";
import { effectiveGuaranteeCapital } from "../app/presentation/retirement/payout-basis";
import { calculateDynamicPayout } from "../app/domain/retirement/product-payout";
import { parseGermanMoney, parseGermanDate } from "../app/domain/retirement/riester-pdf-fields";
import type { PayoutEvent } from "../app/domain/retirement/payout-net";
const B = { class: "B", source: "synthetic", version: "b3-v1" } as const;
const S = modelEvidence("b3-v1");
const budget = [
  { id: "a", month: "2027-01", cents: 10000 },
  { id: "b", month: "2027-02", cents: 110000 },
];
test("B3-S03/S07: identical dated budget, split paths and no duplicate contributions", () => {
  for (const way of stockWays) {
    const events = splitBudget(way, budget, 5000);
    assert.deepEqual(
      events.map((e) => e.old + e.new),
      [10000, 110000],
    );
    assert.deepEqual(
      events.map((e) => e.month),
      ["2027-01", "2027-02"],
    );
    const old = events.reduce((a, e) => a + e.old, 0);
    assert.equal(old, way === "1" || way === "2" ? 120000 : way === "4B" ? 60000 : 0);
  }
  assert.throws(() => splitBudget("4B", [budget[0], budget[0]], 5000));
});
test("B3-S03: statutory proportional allocation from one person/year claim", () => {
  const person = availableOldNewPerson({
    personId: "P",
    year: 2027,
    regime: "new",
    evidence: S,
    children: [
      {
        id: "K",
        benefit: { value: "yes", evidence: S },
        assignedPerson: { value: "P", evidence: S },
        supersedesPerson: null,
      },
    ],
    childScope: S,
    oldRiester: null,
  });
  const result = proportionalPersonFunding({
    ...person,
    contracts: [
      { id: "old", ownCents: 60000, eligibility: S },
      { id: "new", ownCents: 60000, eligibility: S },
    ],
    bonus: { beforeAgeLimit: { value: "no", evidence: B }, priorReceipt: null },
  });
  assert.equal(result.totalCents, 69000);
  assert.deepEqual(
    result.claims.filter((c) => c.amount && c.amount.cents > 0).map((c) => c.parts.map((p) => p.cents)),
    [
      [19500, 19500],
      [15000, 15000],
    ],
  );
});
test("B3-S01/S04: person-year regime and priority/third-new-contract distinctions", () => {
  const events = [{ date: "2027-07-01", type: "irrevocable-election" as const, confirmed: true }];
  assert.equal(regimeForPersonYear(2026, true, events), "old");
  assert.equal(regimeForPersonYear(2027, true, events), "new");
  assert.equal(regimeForPersonYear(2028, true, events), "new");
  assert.equal(regimeForPersonYear(2027, false, []), null);
  const contracts = [
    { id: "old", start: "2012-01-01", eligible: true, ownCents: 7000, requestedOn: "2027-01-01" },
    { id: "first", start: "2027-01-01", eligible: true, ownCents: 6000, requestedOn: "2027-02-01" },
    { id: "second", start: "2027-02-01", eligible: true, ownCents: 5000, requestedOn: "2027-03-01" },
    { id: "third", start: "2027-03-01", eligible: true, ownCents: 9000, requestedOn: "2027-04-01" },
  ];
  assert.deepEqual(
    selectFundingContracts(contracts, "direct")?.selected.map((c) => c.id),
    ["old", "first"],
  );
  assert.deepEqual(selectFundingContracts(contracts, "direct")?.excluded, ["third"]);
  assert.deepEqual(
    selectFundingContracts(contracts, "indirect")?.selected.map((c) => c.id),
    ["old"],
  );
});
test("B3-S07/HU05: transfer fee once, distinct objects, ambiguity not zero", () => {
  const transfer = {
    month: "2027-01",
    valueCents: 8000000,
    sourceFeeCents: 10000,
    destinationFeeCents: 0,
    netValue: false,
    accepted: true,
  };
  assert.deepEqual(transferAmounts(transfer), { out: 8000000, in: 7990000 });
  assert.deepEqual(transferAmounts({ ...transfer, sourceFeeCents: null }), { out: 8000000, in: null });
  const fee = {
    id: "fee",
    object: "depot",
    month: "2027-01",
    cents: 10000,
    included: false,
    contract: "old" as const,
  };
  const fees = separateStockFees([
    fee,
    { ...fee, contract: "new" },
    { ...fee, id: "fee2", object: "other" },
    { ...fee, id: "included", object: "already", included: true },
    { ...fee, id: "unknown", object: null },
  ]);
  assert.equal(fees.open, true);
  assert.equal(fees.fees.length, 2);
});
test("B3-HU01/HU02/HU03: 205 payments, separately identifiable guarantee top-up", () => {
  const guarantee = effectiveGuaranteeCapital(8000000, 10000000, false);
  assert.deepEqual(guarantee, { capital: 10000000, addition: 2000000, conflict: false });
  assert.equal(effectiveGuaranteeCapital(8000000, 10000000, true).conflict, true);
  const start = "2072-11",
    end = "2089-12";
  const result = calculateDynamicPayout(41000000, start, end, 0, 0, [], { interval: 12 });
  assert.equal(result.rows.length, 205);
  assert.equal(result.rows[0].paidCents, 200000);
  assert.equal(result.rows.at(-1)?.month, "2089-11");
  assert.equal(
    calculateDynamicPayout(guarantee.capital!, start, end, 0, 0, [], { interval: 36 }).rows[0].paidCents,
    48780,
  );
});
test("B3-S10: two taxable tranches, one annual tariff and same-month KV/PV ceiling", () => {
  const event = (month: string, grossCents: number): PayoutEvent => ({
    id: month,
    month,
    kind: "regular",
    grossCents,
    fundedCents: grossCents,
    unfundedCents: 0,
    unfundedValueCents: null,
    method: "difference",
    final: false,
  });
  const basis = { contributionCents: null, holding: null, annuityAge: null };
  const year = Array.from({ length: 12 }, (_, i) => event("2035-" + String(i + 1).padStart(2, "0"), 50000));
  const result = commonPayoutNet(
    [
      { id: "old", events: year, basis },
      { id: "new", events: year, basis },
    ],
    {
      kind: "tariff",
      assessment: "single",
      otherIncomeCents: 2000000,
      remainingAllowanceCents: 0,
      additionalDeductionsCents: 0,
      solidarity: "none",
      churchBps: 0,
    },
    { kind: "private" },
  );
  assert.equal(result[0].taxableCents, 1200000);
  assert.equal(result[0].regularTaxCents, 321700);
  const contributions = commonPayoutNet(
    [
      { id: "old", events: [event("2035-01", 8000)], basis },
      { id: "new", events: [event("2035-01", 8000)], basis },
    ],
    { kind: "quick", effectiveBps: 0 },
    {
      kind: "voluntary",
      ceilingCents: 580000,
      existingCents: 570000,
      minimumCents: 100000,
      relevantBps: 10000,
      healthBps: 1750,
      careBps: 250,
    },
  );
  assert.equal(
    contributions[0].rows.reduce((sum, r) => sum + (r.contribution ?? 0), 0),
    2000,
  );
});
test("B3-I03: no fallback to zero on malformed money/date", () => {
  assert.equal(parseGermanMoney("24.680,75 EUR"), "2468075");
  assert.equal(parseGermanMoney("24,680.75 EUR"), null);
  assert.equal(parseGermanMoney("offen"), null);
  assert.equal(parseGermanDate("29.02.2027"), null);
  assert.equal(parseGermanDate("29.02.2028"), "2028-02-29");
});
const paths: StockPathInputs[] = stockWays.map((way) => ({
  way,
  product: way === "3" || way === "4A" || way === "4B" ? "basis" : null,
  oldShareBps: 5000,
  oldNetBps: 0,
  newGrossBps: 0,
  newStart: "2027-01",
  transfer:
    way === "3"
      ? {
          month: "2027-01",
          valueCents: 8000000,
          sourceFeeCents: 0,
          destinationFeeCents: 0,
          netValue: false,
          accepted: true,
        }
      : null,
  exclusion: "none",
  exclusionConfirmed: true,
  fees: [],
  oldCostsKnown: true,
  newCostsKnown: false,
  paidUpTermsKnown: true,
  regime: way === "1" ? "old" : "new",
  newRegimeConfirmed: true,
  oldPayout: { form: "plan", endExclusive: "2062-02", annualBps: 0, factorCents: null },
  newPayout: { form: "plan", endExclusive: "2062-02", annualBps: 0, factorCents: null },
  oldGuarantee: null,
  oldGuaranteeMonth: null,
  oldGuaranteeAfterPaidUp: null,
  hardLifetime: false,
  bankAvailable: true,
  oldPayoutConfirmed: true,
}));
test("B3-P01: productive model adapter keeps all five separate and known old components", () => {
  const input: StockComparisonInput = {
    caseId: "synthetic-case",
    provider: "Union Investment",
    oldProduct: "UniProfiRente Select",
    oldOpening: { value: 8000000, evidence: B },
    valuationStart: "2027-01",
    payoutStart: "2042-01",
    birthMonth: "1977-01",
    budget,
    person: null,
    oldFunding: null,
    grantMonth: null,
    paths,
    tax: { kind: "quick", effectiveBps: null },
    insurance: { kind: "open" },
  };
  const result = compareStock(input);
  assert.equal(result.paths.length, 5);
  assert.equal(result.D, "keine_belastbare_priorisierung");
  const values = result.paths.map((p) => {
    assert("oldBalance" in p, p.reasons.join("; "));
    return p;
  });
  assert.equal(values[0].oldBalance, 8120000);
  assert.equal(values[1].oldBalance, 8120000);
  assert.equal(values[2].oldBalance, 0);
  assert.equal(values[3].oldBalance, 8000000);
  assert.equal(values[4].oldBalance, 8060000);
  assert(values[2].newBalance !== null);
  assert(values[3].newBalance !== null);
  assert(values[4].newBalance !== null);
  assert.deepEqual(
    values.map((p) => {
      assert(p.ownOld !== null && p.ownNew !== null);
      return p.ownOld + p.ownNew;
    }),
    Array(5).fill(120000),
  );
});

import {
  annualStockFunding,
  stockFundingBinding,
  type StockFundingAccount,
  type StockGrantBooking,
} from "../app/domain/retirement/riester-stock-funding";
import {
  assessStockWay,
  decideStock,
  initialDecision,
  requirementAxes,
  type DecisionInput,
  type DecisionProof,
} from "../app/domain/retirement/riester-stock-decision";
import { attributeStockTranches } from "../app/domain/retirement/riester-stock";
import { taxPayoutEvents } from "../app/domain/retirement/payout-net";
function account(
  personId: string,
  role: StockFundingAccount["role"],
  year: number,
  contracts: StockFundingAccount["contracts"],
  partner: string | null = null,
): StockFundingAccount {
  return {
    person: {
      ...availableOldNewPerson({
        personId,
        year,
        regime: "new",
        evidence: S,
        children: [],
        childScope: B,
        oldRiester: null,
      }),
      partnerPersonId: partner,
      bonus: { beforeAgeLimit: { value: "no", evidence: B }, priorReceipt: null },
    },
    role,
    historyComplete: true,
    regimeEvents: [],
    contracts,
    creditMonth: "2028-06",
    confirmed: "synthetic person/year proof",
    partnerConditions: true,
  };
}
const contract = (
  id: string,
  start: string,
  ownCents: number,
  requestedOn: string,
): StockFundingAccount["contracts"][number] => ({
  id,
  start,
  ownCents,
  eligible: true,
  application: "yes",
  requestedOn,
});
test("B3-S01–04 actual annual account adapter: lawful applications, third contract, partner exclusion and coupled new regime", () => {
  const direct = account(
    "P",
    "direct",
    2027,
    [
      contract("old", "2015-01-01", 40000, "2027-02-01"),
      contract("new", "2027-01-01", 60000, "2027-02-02"),
      contract("second", "2027-02-01", 80000, "2027-02-03"),
      contract("third", "2027-03-01", 90000, "2027-03-02"),
    ],
    "Q",
  );
  const indirect = account(
    "Q",
    "indirect",
    2027,
    [
      contract("q-first", "2027-01-01", 12000, "2027-02-01"),
      contract("q-second", "2027-01-02", 30000, "2027-02-02"),
    ],
    "P",
  );
  const result = annualStockFunding([direct, indirect], [], null, "2027-01", "2028-12", "r1");
  assert.deepEqual(result.selection[0].selected, ["second", "new"]);
  assert.deepEqual(result.selection[0].excluded, ["third"]);
  assert.deepEqual(result.selection[1].selected, ["q-first"]);
  assert.equal(result.results[0].totalCents, 44000);
  assert.equal(result.results[1].totalCents, 17500);
  assert.deepEqual(
    result.results[0].claims[0].parts.map((p) => p.cents),
    [25142, 18858],
  );
  const old = account("P", "direct", 2027, [contract("old", "2015-01-01", 120000, "2027-02-01")], "Q");
  const excluded = annualStockFunding([old, indirect], [], null, "2027-01", "2028-12", "r2");
  assert.equal(excluded.results[1].totalCents, 0);
  const own = account("P", "direct", 2027, [
    contract("old", "2015-01-01", 6000, "2027-02-01"),
    contract("new", "2027-01-01", 5999, "2027-02-02"),
  ]);
  assert.equal(annualStockFunding([own], [], null, "2027-01", "2028-12", "r3").results[0].totalCents, 0);
});
test("B3-HU04: actual late grant in recipient exactly once, included opening explicit, no synthetic double credit", () => {
  const p = account("P", "direct", 2027, [contract("old", "2015-01-01", 180000, "2027-02-01")]);
  p.regimeEvents = [{ date: "2027-01-01", type: "irrevocable-election", confirmed: true }];
  const transfer = { accepted: true, month: "2027-12" };
  const scope = stockFundingBinding([p], transfer, "2027-01");
  const b: StockGrantBooking = {
    id: "credit",
    personId: "P",
    year: 2027,
    component: "base",
    childId: null,
    claimContract: "old",
    receiver: "new",
    month: "2028-06",
    cents: 54000,
    reference: "synthetic receipt",
    includedInOpening: false,
    scope,
  };
  const r = annualStockFunding([p], [b], transfer, "2027-01", "2027-12", "r1");
  assert.equal(r.payments.length, 0);
  assert.equal(r.later.length, 1);
  assert.equal(r.later[0].contractId, "new");
  assert.equal(r.later[0].cents, 54000);
  assert.equal(r.later[0].amountEvidence.class, "B");
  const complete = annualStockFunding([p], [b], transfer, "2027-01", "2028-12", "r2");
  assert.equal(complete.payments.length, 1);
  assert.equal(complete.payments[0].cents, 54000);
  const stale = annualStockFunding([p], [{ ...b, scope: "stale" }], transfer, "2027-01", "2028-12", "r3");
  assert.equal(stale.payments.length, 0);
  assert(stale.issues.some((i) => i.reason === "B3_BOOKING_CONFLICT"));
});
test("B3-S08/P09: original and transferred tax holding periods and contribution bases differ at same payout", () => {
  // Synthetic independent equivalent to the statutory legacy example: 30,000 total, distinct 20,000 / 2,900 basis.
  const plan = calculateDynamicPayout(3000000, "2022-10", "2022-11", 0, 0, [], { interval: 12 });
  const tranches = attributeStockTranches(
    3000000,
    "2022-10",
    { rate: 3000000, plan, annuity: null, selective: null },
    [
      {
        id: "old",
        funded: 0,
        unfunded: 2620000,
        unknown: 0,
        contributionCents: 2000000,
        holding: { taxStart: "2008-01-15", birth: "1961-01-01", context: "verified-legacy" },
      },
      {
        id: "transfer",
        funded: 0,
        unfunded: 380000,
        unknown: 0,
        contributionCents: 290000,
        holding: { taxStart: "2011-01-15", birth: "1961-01-01", context: "verified-legacy" },
      },
    ],
    61,
  );
  const taxed = tranches.flatMap((t) => taxPayoutEvents(t.events, t.basis));
  assert.deepEqual(
    taxed.map((e) => e.taxableCents),
    [310000, 90000],
  );
  assert.equal(
    commonPayoutNet(tranches, { kind: "quick", effectiveBps: 1000 }, { kind: "private" })[0].taxableCents,
    400000,
  );
  const unknown = taxPayoutEvents(tranches[1].events, { ...tranches[1].basis, contributionCents: null });
  assert.equal(unknown[0].taxableCents, null);
  assert.equal(taxed[0].taxableCents, 310000);
});
test("E1: U/R/D independently scoped; confirmed, excluded, not investigated, tied, priority, conditional order and stale proofs", () => {
  const d: DecisionInput = {
    ...initialDecision(),
    asOf: "2027-01-01",
    objective: "retirement",
    distribution: "synthetic bank",
    risk: "verified",
    hard: "documented",
    preference: "actual costs",
    criterion: "cost",
    hardCompared: true,
    scope: ["1", "3"],
    scopeReason: "other ways not relevant to the specific comparison",
  };
  const proof = (
    scope: string,
    note = "synthetic requirement",
    finding: "yes" | "no" = "yes",
  ): DecisionProof => ({ scope, reference: "synthetic source", checkedOn: d.asOf, note, finding });
  for (const w of ["1", "3"] as const)
    d.ways[w] = {
      checks: Object.fromEntries(requirementAxes.map((k) => [k, proof(w)])),
      unsupported: null,
      dependency: null,
      tradeoffs: proof(w),
      criterion: {
        scope: w,
        reference: "synthetic K2 both phases",
        checkedOn: d.asOf,
        basis: "identical 20-year full phases",
        value: 100000,
        note: "200 euro savings",
      },
    };
  const a = assessStockWay("1", "1", d, [], []),
    b = assessStockWay("3", "3", d, [], []);
  assert.equal(a.U, "bestaetigt_durchfuehrbar");
  assert.equal(b.U, "bestaetigt_durchfuehrbar");
  const candidates = [
    { way: "1" as const, scope: "1", ...a },
    { way: "3" as const, scope: "3", ...b },
  ];
  assert.equal(decideStock(candidates, d).D, "gleichrangige_optionen");
  d.ways["3"]!.criterion!.value = 120000;
  assert.equal(decideStock(candidates, d).D, "vorrangig_zu_pruefen");
  assert.equal(decideStock(candidates, d).roles["1"], "Vorrangige Prüfoption");
  assert.equal(assessStockWay("3", "other", d, [], []).U, "bedingt_zu_pruefen");
  assert.equal(assessStockWay("3", "3", d, ["negative"], []).U, "ausgeschlossen");
  d.ways["3"]!.unsupported = proof("3", "unsupported special model");
  assert.equal(assessStockWay("3", "3", d, [], []).U, "nicht_untersucht");
  d.ways["3"]!.unsupported = null;
  d.ways["3"]!.dependency = proof("3", "Request transfer value before tariff costs");
  assert.equal(
    decideStock([candidates[0], { ...candidates[1], U: "bedingt_zu_pruefen" }], d).D,
    "nur_bedingte_pruefreihenfolge",
  );
});

test("B3-HU04: a documented late funded plan credit changes only the payment month, never initial capital", () => {
  const plan = calculateDynamicPayout(100000, "2028-01", "2028-03", 0, 0, [], {
    interval: 12,
    credits: [{ id: "synthetic-late", month: "2028-02", cents: 54000 }],
  });
  assert.equal(plan.capitalCents, 100000);
  assert.equal(plan.rows[0].paidCents, 50000);
  assert.equal(plan.rows[1].paidCents, 104000);
  const tranches = attributeStockTranches(
    100000,
    "2028-01",
    { rate: 50000, plan, annuity: null, selective: null },
    [{ id: "original", funded: 0, unfunded: 0, unknown: 100000, contributionCents: null, holding: null }],
    65,
  );
  assert.equal(
    tranches[0].events.reduce((a, e) => a + e.grossCents, 0),
    100000,
  );
  assert.equal(tranches[1].events.length, 1);
  assert.equal(tranches[1].events[0].fundedCents, 54000);
  assert.equal(tranches[1].events[0].month, "2028-02");
});
import { stockDecisionScope } from "../app/domain/retirement/riester-stock";
test("B3 E1-F12: actual complete scoped fee records enable decision, K1 or stale proof alone never does", () => {
  const d: DecisionInput = {
    ...initialDecision(),
    asOf: "2027-01-01",
    objective: "synthetic retirement",
    distribution: "synthetic bank",
    risk: "verified",
    hard: "documented",
    preference: "actual costs",
    criterion: "cost",
    hardCompared: true,
    scope: ["1", "2"],
    scopeReason: "isolated costs of continued contract",
  };
  const input: StockComparisonInput = {
    caseId: "synthetic-case",
    provider: "synthetic",
    oldProduct: "synthetic",
    oldOpening: { value: 8000000, evidence: B },
    valuationStart: "2027-01",
    payoutStart: "2042-01",
    birthMonth: "1977-01",
    budget,
    person: null,
    oldFunding: null,
    grantMonth: null,
    paths: paths.map((p) => ({
      ...p,
      fees:
        p.way === "1" || p.way === "2"
          ? [
              {
                id: "saving",
                object: "saving",
                month: "2027-01",
                cents: 5000,
                included: true,
                contract: "old",
              },
              {
                id: "payout",
                object: "payout",
                month: "2042-01",
                cents: p.way === "1" ? 5000 : 25000,
                included: true,
                contract: "old",
              },
            ]
          : [],
    })),
    decision: d,
    tax: { kind: "quick", effectiveBps: null },
    insurance: { kind: "open" },
  };
  for (const w of ["1", "2"] as const) {
    const path = input.paths.find((p) => p.way === w)!;
    const scope = stockDecisionScope(input, path);
    const proof: DecisionProof = {
      scope,
      reference: "synthetic full way",
      checkedOn: d.asOf,
      note: "complete matched condition",
      finding: "yes",
    };
    d.ways[w] = {
      checks: Object.fromEntries(requirementAxes.map((k) => [k, proof])),
      unsupported: null,
      dependency: null,
      tradeoffs: proof,
      criterion: {
        scope,
        reference: "synthetic complete phase fees",
        checkedOn: d.asOf,
        basis: "identical horizon and benefits",
        value: w === "1" ? 10000 : 30000,
        note: "verified fees",
      },
    };
  }
  const r = compareStock(input);
  assert.equal(r.paths[0].U, "bestaetigt_durchfuehrbar");
  assert.equal(r.paths[1].U, "bestaetigt_durchfuehrbar");
  assert.equal(r.D, "vorrangig_zu_pruefen");
  const changed = compareStock({
    ...input,
    paths: input.paths.map((p) => (p.way === "2" ? { ...p, oldCostsKnown: false } : p)),
  });
  assert.equal(changed.D, "keine_belastbare_priorisierung");
  assert.equal(changed.paths[1].U, "bedingt_zu_pruefen");
});

import {
  deriveStockAccounts,
  emptyStockFundingCase,
  emptyStockFundingStrategy,
  stockAccountScope,
  stockReceiptScope,
} from "../app/domain/retirement/riester-stock-funding";
import { routeStockBudget, stockRoutingScope } from "../app/domain/retirement/riester-stock";

test("B3 step 1: reciprocal new indirect thresholds, open quarter cents, independent cap, child and bonus", () => {
  const values = (paid: number, own: number, reciprocal = true) => {
    const p = account(
      "P",
      "direct",
      2027,
      [contract("p", "2027-01-01", paid, "2027-02-01")],
      reciprocal ? "Q" : null,
    );
    p.person = {
      ...p.person,
      bonus: {
        beforeAgeLimit: { value: "yes", evidence: S },
        priorReceipt: { value: "not_paid", evidence: S },
      },
    };
    const q = account("Q", "indirect", 2027, [contract("q", "2027-01-01", own, "2027-02-01")], "P");
    q.person = {
      ...q.person,
      children: [
        {
          id: "K",
          benefit: { value: "yes", evidence: S },
          assignedPerson: { value: "Q", evidence: S },
          supersedesPerson: null,
        },
      ],
    };
    const result = annualStockFunding([p, q], [], null, "2027-01", "2028-12", "r");
    return result.results[1].claims.map((c) => c.amount?.cents ?? null);
  };
  assert.deepEqual(values(36001, 12000), [17500, 30000, 0]);
  assert.deepEqual(values(12001, 12000), [null, 12001, 0]);
  assert.deepEqual(values(12001, 11900), [0, 0, 0]);
  assert.deepEqual(values(30000, 12000), [15000, 30000, 0]);
  assert.deepEqual(values(36001, 12000, false), [null, null, 0]);
});

test("B3 step 1: regular old couple, sixty euros, two direct contracts and entry bonus", () => {
  const p = account(
    "P",
    "direct",
    2027,
    [contract("p1", "2015-01-01", 10000, "2027-02-01"), contract("p2", "2016-01-01", 17500, "2027-02-01")],
    "Q",
  );
  p.person = {
    ...p.person,
    oldRiester: {
      contributionYear: 2027,
      ruleContext: "alt-bestand-2027-checked-20261028",
      entitlement: "direct_old_confirmed",
      regime: "old_protected_confirmed",
      contract: "multiple",
      incomeBasis: "simple_domestic_prior_rv_confirmed",
      priorYearIncomeCents: 3000000,
      incomeYear: 2026,
      partner: "indirect_included",
      bonus: "age_excluded_confirmed",
      childrenStatus: "complete_confirmed",
      children: [],
      eligibleOwnContributionCents: 27500,
      contributionQuality: "actual_confirmed",
      evidenceQuality: "confirmed",
      pendingEvidence: [],
      correction: "none_confirmed",
    },
  };
  const q = account("Q", "indirect", 2027, [contract("q", "2015-01-01", 6000, "2027-02-01")], "P");
  q.person = {
    ...q.person,
    children: [
      {
        id: "K",
        benefit: { value: "yes", evidence: S },
        assignedPerson: { value: "Q", evidence: S },
        supersedesPerson: null,
      },
    ],
  };
  q.person = {
    ...q.person,
    oldRiester: {
      children: [
        {
          id: "K",
          birthYear: 2010,
          contributionYear: 2027,
          ruleContext: "alt-bestand-2027-checked-20261028",
          assignment: "eligible_assigned_confirmed",
        },
      ],
    },
  };
  const r = annualStockFunding([p, q], [], null, "2027-01", "2028-12", "r");
  // 4% of 30,000 = 1,200; less 175+175+300 = 550, 275/550 = half.
  assert.equal(r.results[0].totalCents, 8750);
  assert.equal(r.results[1].totalCents, 23750);
  assert.deepEqual(
    r.results[0].claims[0].parts.map((x) => x.cents),
    [5568, 3182],
  );
  const noSpouse = structuredClone(p);
  noSpouse.person = {
    ...noSpouse.person,
    partnerPersonId: null,
    oldRiester: {
      ...(p.person.oldRiester as object),
      partner: "none_relevant_confirmed",
      bonus: "current_year_confirmed",
    },
    bonus: {
      beforeAgeLimit: { value: "yes", evidence: S },
      priorReceipt: { value: "not_paid", evidence: S },
    },
  };
  noSpouse.contracts[0].ownCents = 82500;
  noSpouse.contracts[1].ownCents = 0;
  assert.equal(
    annualStockFunding([noSpouse], [], null, "2027-01", "2028-12", "r").results[0].totalCents,
    37500,
  );
  const openChild = structuredClone(noSpouse);
  openChild.person = {
    ...openChild.person,
    childScope: null,
    bonus: { beforeAgeLimit: null, priorReceipt: null },
  };
  openChild.contracts[0].ownCents = 120000;
  const independent = annualStockFunding([openChild], [], null, "2027-01", "2028-12", "r").results[0];
  assert.equal(independent.totalCents, null);
  assert.equal(independent.claims[0].amount?.cents, 17500);
  const unknown = structuredClone(noSpouse);
  unknown.person = {
    ...unknown.person,
    oldRiester: { ...(unknown.person.oldRiester as object), incomeBasis: "special" },
  };
  assert.equal(
    annualStockFunding([unknown], [], null, "2027-01", "2028-12", "r").results[0].claims[0].amount,
    null,
  );
});

test("B3 step 1: third pension contract counts even ineligible; savings contract does not; uncertain history persists", () => {
  const a = contract("first", "2027-01-01", 10000, "2027-02-01"),
    b = { ...contract("second", "2027-02-01", 10000, "2027-02-01"), eligible: false };
  const c = contract("third", "2027-03-01", 30000, "2027-04-01");
  const ordinary = { ...contract("ordinary", "2027-01-15", 99999, "2027-02-01"), kind: "ordinary" as const };
  assert.deepEqual(selectFundingContracts([a, b, c, ordinary], "direct")?.excluded, ["third"]);
  const unknown = account("P", "direct", 2027, [{ ...a, kind: "open" }]);
  const after = account("P", "direct", 2028, [contract("old", "2015-01-01", 120000, "2028-02-01")]);
  assert.deepEqual(
    annualStockFunding([unknown, after], [], null, "2027-01", "2028-12", "r").selection.map((x) => x.regime),
    [null, null],
  );
  unknown.regimeEvents = [{ date: "2027-02-01", type: "irrevocable-election", confirmed: true }];
  assert.deepEqual(
    annualStockFunding([unknown, after], [], null, "2027-01", "2028-12", "r").selection.map((x) => x.regime),
    ["new", "new"],
  );
});

test("B3 step 1: actual receipt and reversal keep immutable recipient in all scenario projections", () => {
  const p = account("P", "direct", 2027, [contract("old", "2015-01-01", 180000, "2027-02-01")]);
  p.regimeEvents = [{ date: "2027-01-01", type: "irrevocable-election", confirmed: true }];
  const future = account("P", "direct", 2028, [contract("actual-target", "2028-01-01", 0, "2028-02-01")]);
  const scope = stockReceiptScope("P", "actual-contract", "2027-01");
  const receipt: StockGrantBooking = {
    id: "receipt",
    personId: "P",
    year: 2027,
    component: "base",
    childId: null,
    claimContract: "old",
    receiver: "actual-target",
    month: "2028-06",
    cents: 54000,
    reference: "actual-receipt",
    includedInOpening: false,
    scope,
    assignment: {
      source: "old",
      destination: "actual-target",
      effectiveMonth: "2028-01",
      kind: "partial",
      reference: "partial-transfer",
      scope,
    },
  };
  const reversal: StockGrantBooking = {
    ...receipt,
    id: "reverse",
    reference: "actual-reversal",
    month: "2028-07",
    cents: -10000,
    reverses: "receipt",
  };
  const immutable = structuredClone([receipt, reversal]);
  for (const way of stockWays) {
    const original = { ...emptyStockFundingCase(), accounts: [p, future], bookings: immutable };
    const accounts = deriveStockAccounts(
      original,
      emptyStockFundingStrategy(),
      "P",
      way,
      "2027-01",
      false,
      [],
    );
    const projected = annualStockFunding(
      accounts,
      original.bookings,
      null,
      "2027-01",
      "2027-12",
      way,
      scope,
      original.accounts,
    );
    assert.deepEqual(
      projected.later
        .filter((x) => x.amountEvidence.class === "B")
        .map((x) => [x.contractId, x.cents, x.month]),
      [
        ["actual-target", 54000, "2028-06"],
        ["actual-target", -10000, "2028-07"],
      ],
    );
    assert.equal(projected.payments.filter((x) => x.amountEvidence.class === "B").length, 0);
    assert.equal(projected.assignments[0].originalContract, "old");
  }
  assert.deepEqual(immutable, [receipt, reversal]);
  const dup = annualStockFunding(
    [p, future],
    [receipt, { ...receipt, id: "duplicate" }],
    null,
    "2027-01",
    "2028-12",
    "r",
    scope,
    [p, future],
  );
  assert.equal(dup.payments.filter((x) => x.amountEvidence.class === "B").length, 0);
  assert(dup.issues.some((x) => x.reason === "B3_BOOKING_CONFLICT"));
});

test("B3 step 1: start-based routing, full conservation, scoped exceptions, invalid dates, no transfer contribution", () => {
  const input: StockComparisonInput = {
    caseId: "P",
    provider: "synthetic",
    oldProduct: "synthetic",
    oldOpening: { value: 8000000, evidence: B },
    valuationStart: "2027-01",
    payoutStart: "2042-01",
    birthMonth: "1977-01",
    person: null,
    oldFunding: null,
    grantMonth: null,
    paths,
    budget: [
      { id: "a", month: "2027-01", cents: 40000 },
      { id: "b", month: "2027-07", cents: 40000 },
      { id: "c", month: "2028-01", cents: 40000 },
    ],
    caseRevision: "r1",
    tax: { kind: "quick", effectiveBps: null },
    insurance: { kind: "open" },
  };
  const p = {
    ...paths[2],
    newStart: "2027-06",
    transfer: { ...paths[2].transfer!, month: "2027-12", kind: "full" as const },
  };
  assert.deepEqual(
    routeStockBudget(input, p)?.map((e) => [e.old, e.new]),
    [
      [40000, 0],
      [0, 40000],
      [0, 40000],
    ],
  );
  assert.deepEqual(
    routeStockBudget(input, { ...paths[3], newStart: "2027-06" })?.map((e) => [e.old, e.new]),
    [
      [40000, 0],
      [0, 40000],
      [0, 40000],
    ],
  );
  assert.deepEqual(
    routeStockBudget(input, { ...paths[4], newStart: "2027-06" })?.map((e) => [e.old, e.new]),
    [
      [40000, 0],
      [20000, 20000],
      [20000, 20000],
    ],
  );
  const override = {
    ...p,
    fundingStrategy: {
      ...emptyStockFundingStrategy(),
      routing: [
        {
          from: "2027-07",
          to: "old" as const,
          reference: "synthetic agreement",
          scope: stockRoutingScope(input, p),
        },
        {
          from: "2028-01",
          to: "new" as const,
          reference: "synthetic subsequent agreement",
          scope: stockRoutingScope(input, p),
        },
      ],
    },
  };
  assert.deepEqual(
    routeStockBudget(input, override)?.map((e) => [e.old, e.new]),
    [
      [40000, 0],
      [40000, 0],
      [0, 40000],
    ],
  );
  assert.equal(routeStockBudget({ ...input, caseRevision: "r2" }, override), null);
  assert.equal(routeStockBudget(input, { ...p, transfer: { ...p.transfer, month: "2027-03" } }), null);
  assert.equal(routeStockBudget(input, { ...p, newStart: "" }), null);
  const bad = {
    ...input,
    paths: paths.map((x) => (x.way === "3" ? { ...x, bankAvailable: false, oldShareBps: -1 } : x)),
  };
  assert.equal(compareStock(bad).paths[2].U, "ausgeschlossen");
});

import { stockTransferScope, stockTransferCorrections } from "../app/domain/retirement/riester-stock";
test("B3 step 1: partial transfer with separately identified bounded correction, no contribution or duplicate", () => {
  const input = { caseId: "P", receiptIdentity: "actual", valuationStart: "2027-01", payoutStart: "2042-01" };
  const transfer = {
    month: "2027-07",
    date: "2027-07-01",
    valueCents: 4000000,
    sourceFeeCents: 10000,
    destinationFeeCents: 0,
    netValue: false,
    accepted: true,
    reference: "synthetic transfer",
    sourceContract: "old",
    targetContract: "actual-target",
    kind: "partial" as const,
  };
  const scope = stockTransferScope(input.caseId, input.receiptIdentity, transfer);
  const correction = {
    id: "reverse",
    date: "2027-08-01",
    reference: "synthetic correction",
    scope,
    outCents: 100000,
    inCents: 100000,
    kind: "reversal" as const,
  };
  const r = stockTransferCorrections(input, { ...transfer, corrections: [correction] });
  assert.equal(r.open, false);
  assert.deepEqual(
    r.events.map((e) => [e.kind, e.contractId, e.cents, e.month]),
    [
      ["transfer", "old", 100000, "2027-08"],
      ["transfer", "new", -100000, "2027-08"],
    ],
  );
  assert.equal(
    stockTransferCorrections(input, {
      ...transfer,
      corrections: [correction, { ...correction, id: "duplicate" }],
    }).open,
    true,
  );
  assert.equal(
    stockTransferCorrections(input, { ...transfer, corrections: [{ ...correction, outCents: 5000000 }] })
      .events.length,
    0,
  );
  assert.equal(
    stockTransferCorrections(input, { ...transfer, corrections: [{ ...correction, scope: "stale" }] }).open,
    true,
  );
});

import { stockOpeningReceiptScope } from "../app/domain/retirement/riester-stock-funding";
test("B3 step 1: original receipt remains independent of opening while stale inclusion never revives", () => {
  const p = account("P", "direct", 2027, [contract("old", "2027-01-01", 180000, "2027-02-01")]);
  const scope = stockReceiptScope("P", "contract", "2028-01");
  assert.equal(scope, stockReceiptScope("P", "contract", "2028-02"));
  const oldOpening = stockOpeningReceiptScope(scope, "2028-01", "r1");
  const b: StockGrantBooking = {
    id: "receipt",
    personId: "P",
    year: 2027,
    component: "base",
    childId: null,
    claimContract: "old",
    receiver: "old",
    month: "2028-01",
    cents: 54000,
    reference: "actual-receipt",
    includedInOpening: true,
    scope,
    openingScope: oldOpening,
  };
  const initial = annualStockFunding([p], [b], null, "2028-01", "2028-12", "r1", scope, [p], oldOpening);
  assert.deepEqual(initial.register.opening?.includedBookingIds, ["receipt"]);
  assert.equal(initial.payments.filter((x) => x.amountEvidence.class === "B").length, 0);
  const moved = annualStockFunding(
    [p],
    [b],
    null,
    "2028-02",
    "2028-12",
    "r2",
    scope,
    [p],
    stockOpeningReceiptScope(scope, "2028-02", "r2"),
  );
  assert.deepEqual(moved.register.opening?.includedBookingIds, []);
  assert.equal(moved.register.booked[0].cents, 54000);
  const returned = annualStockFunding(
    [p],
    [b],
    null,
    "2028-01",
    "2028-12",
    "r3",
    scope,
    [p],
    stockOpeningReceiptScope(scope, "2028-01", "r3"),
  );
  assert.deepEqual(returned.register.opening?.includedBookingIds, []);
  assert.equal(returned.register.booked[0].cents, 54000);
  // A known receipt remains in the historical ledger, but cannot be added
  // to a capital curve whose opening composition is open.
  assert.equal(returned.payments.filter((x) => x.amountEvidence.class === "B").length, 1);
  const input: StockComparisonInput = {
    caseId: "P",
    receiptIdentity: "contract",
    openingRevision: "r3",
    provider: "synthetic",
    oldProduct: "synthetic",
    oldOpening: { value: 8000000, evidence: B },
    valuationStart: "2028-01",
    payoutStart: "2042-01",
    birthMonth: "1977-01",
    budget: [],
    person: null,
    oldFunding: null,
    grantMonth: null,
    paths: paths.map((p) => ({ ...p, newStart: "2028-01" })),
    fundingCase: { ...emptyStockFundingCase(), accounts: [p], bookings: [b] },
    tax: { kind: "quick", effectiveBps: null },
    insurance: { kind: "open" },
  };
  const result = compareStock(input).paths[0];
  assert("oldBalance" in result);
  assert.equal(result.oldBalance, null);
  assert(returned.issues.some((x) => x.reason === "B3_OPENING_INCLUSION_OPEN"));
});

test("B3 H1: original 690-euro award reconciles partial receipts without deleting disjoint remainders", () => {
  const p = account("P", "direct", 2027, [
    contract("old", "2015-01-01", 60000, "2027-02-01"),
    contract("new", "2027-01-01", 60000, "2027-02-01"),
  ]);
  p.person = {
    ...p.person,
    children: [
      {
        id: "K",
        benefit: { value: "yes", evidence: S },
        assignedPerson: { value: "P", evidence: S },
        supersedesPerson: null,
      },
    ],
  };
  const scope = stockReceiptScope("P", "h1", "2027-01");
  const base: StockGrantBooking = {
    id: "base-paid",
    personId: "P",
    year: 2027,
    component: "base",
    childId: null,
    claimContract: "old",
    receiver: "old",
    month: "2028-01",
    cents: 19500,
    reference: "receipt-base",
    includedInOpening: false,
    scope,
  };
  const child: StockGrantBooking = {
    ...base,
    id: "child-paid",
    reference: "receipt-child",
    component: "child",
    childId: "K",
    cents: 15000,
  };
  const run = (bookings: StockGrantBooking[], a = p) =>
    annualStockFunding([a], bookings, null, "2027-01", "2028-12", "r", scope, [p]);
  const result = run([base, child]);
  assert.equal(result.results[0].totalCents, 69000);
  assert.deepEqual(
    result.payments
      .filter((e) => e.amountEvidence.class === "B")
      .map((e) => e.cents)
      .sort(),
    [15000, 19500],
  );
  assert.equal(
    result.payments.filter((e) => e.amountEvidence.class === "S").reduce((n, e) => n + e.cents, 0),
    34500,
  );
  assert(result.payments.filter((e) => e.amountEvidence.class === "S").every((e) => e.contractId === "new"));
  assert.equal(
    result.issues.some((e) => e.reason === "CLAIM_REMAINDER_OPEN"),
    false,
  );
  const partly = run([{ ...base, cents: 10000 }, child]);
  assert.equal(
    partly.payments.filter((e) => e.amountEvidence.class === "S").reduce((n, e) => n + e.cents, 0),
    44000,
  );
  const all = run([
    base,
    child,
    { ...base, id: "new-base", reference: "new-base", claimContract: "new", receiver: "new" },
    { ...child, id: "new-child", reference: "new-child", claimContract: "new", receiver: "new" },
  ]);
  assert.equal(all.payments.filter((e) => e.amountEvidence.class === "S").length, 0);
  assert.equal(
    all.issues.some((e) => e.reason === "CLAIM_REMAINDER_OPEN"),
    false,
  );
  const open = run([base, child], { ...p, creditMonth: null });
  assert.equal(open.payments.filter((e) => e.amountEvidence.class === "S").length, 0);
  assert(open.issues.some((e) => e.reason === "CLAIM_REMAINDER_OPEN"));
  const reversed = run([
    base,
    child,
    { ...base, id: "reversal", reference: "reversal", month: "2028-02", cents: -5000, reverses: base.id },
  ]);
  assert.equal(
    reversed.payments.filter((e) => e.amountEvidence.class === "S").reduce((n, e) => n + e.cents, 0),
    39500,
  );
  assert.equal(
    reversed.payments.filter((e) => e.amountEvidence.class === "B").reduce((n, e) => n + e.cents, 0),
    29500,
  );
  const redirect = run([
    {
      ...base,
      receiver: "new",
      assignment: {
        source: "old",
        destination: "new",
        effectiveMonth: "2028-01",
        kind: "partial",
        reference: "transfer",
        scope,
      },
    },
    child,
  ]);
  assert.equal(
    redirect.payments.filter((e) => e.amountEvidence.class === "S").reduce((n, e) => n + e.cents, 0),
    34500,
  );
  assert.equal(redirect.assignments[0].originalContract, "old");
  const conflict = run([{ ...base, cents: 20000 }, child]);
  assert.equal(
    conflict.payments.filter((e) => e.amountEvidence.class === "B").reduce((n, e) => n + e.cents, 0),
    35000,
  );
  assert(conflict.issues.some((e) => e.reason === "B3_BOOKING_COVERAGE_OPEN"));
  assert.equal(
    conflict.payments.filter((e) => e.amountEvidence.class === "S" && e.contractId === "old").length,
    0,
  );
});

import {
  bindStockRegimeHistory,
  correctStockRegimeHistory,
  stockRegimeHistory,
  replaceStockAccounts,
  resolveStockChildConflict,
  openStockChildConflicts,
} from "../app/domain/retirement/riester-stock-funding";
test("B3 H2: independent actual regime history survives deleted account and permits only proven correction", () => {
  const p = account("P", "direct", 2027, [contract("old", "2015-01-01", 120000, "2027-02-01")]);
  p.regimeEvents = [{ id: "election", date: "2027-07-15", type: "irrevocable-election", confirmed: true }];
  const initial = { ...emptyStockFundingCase(), accounts: [p] };
  assert.equal(bindStockRegimeHistory(initial, p).regimeHistory!.length, 0);
  p.proof = { reference: "original-election-proof", scope: stockAccountScope(p) };
  const bound = bindStockRegimeHistory(initial, p);
  assert.equal(bound.regimeHistory!.length, 1);
  const a = bound.regimeHistory![0];
  const removed = { ...p, regimeEvents: [], proof: undefined };
  assert.equal(stockRegimeHistory([removed], "P", 2026, bound.regimeHistory!, true), "old");
  assert.equal(stockRegimeHistory([removed], "P", 2027, bound.regimeHistory!, true), "new");
  assert.equal(stockRegimeHistory([], "P", 2028, bound.regimeHistory!, false), "new");
  const contradictory = { ...p, regimeEvents: [{ ...p.regimeEvents[0], date: "2028-07-15" }] };
  assert.equal(stockRegimeHistory([contradictory], "P", 2027, bound.regimeHistory!, true), null);
  const invalid = correctStockRegimeHistory(bound, a.id, "", null);
  assert.equal(invalid, bound);
  const corrected = correctStockRegimeHistory(bound, a.id, "proof-of-ineffectiveness", null);
  assert.equal(corrected.regimeHistory!.length, 2);
  assert.equal(stockRegimeHistory([removed], "P", 2027, corrected.regimeHistory!, true), "old");
  assert.equal(stockRegimeHistory([p], "P", 2027, corrected.regimeHistory!, true), null);
  assert.deepEqual(corrected.regimeHistory![0], a);
});
test("B3 H3: excluded disputed child cannot silently settle, explicit consistent new evidence can", () => {
  const p = account("P", "direct", 2027, [contract("p", "2027-01-01", 120000, "2027-02-01")]);
  const q = account("Q", "direct", 2027, [contract("q", "2027-01-01", 120000, "2027-02-01")]);
  const child = (who: string) => ({
    id: "K",
    benefit: { value: "yes" as const, evidence: S },
    assignedPerson: { value: who, evidence: S },
    supersedesPerson: null,
  });
  p.person = { ...p.person, children: [child("P")] };
  q.person = { ...q.person, children: [child("Q")] };
  const conflicting = replaceStockAccounts(emptyStockFundingCase(), [p, q]);
  assert.equal(openStockChildConflicts(conflicting).length, 1);
  const excluded = replaceStockAccounts(conflicting, [p, { ...q, person: { ...q.person, children: [] } }]);
  assert.equal(openStockChildConflicts(excluded).length, 1);
  const r = annualStockFunding(
    excluded.accounts,
    [],
    null,
    "2027-01",
    "2028-12",
    "r",
    undefined,
    undefined,
    undefined,
    openStockChildConflicts(excluded),
  );
  assert.equal(r.results[0].claims.find((c) => c.key.component === "base")!.amount!.cents, 39000);
  assert.equal(r.results[0].claims.find((c) => c.key.component === "child")!.amount, null);
  assert.equal(resolveStockChildConflict(conflicting, 2027, "K", "invalid", "P"), conflicting);
  const aligned = replaceStockAccounts(excluded, [
    p,
    { ...q, person: { ...q.person, children: [child("P")] } },
  ]);
  const resolved = resolveStockChildConflict(aligned, 2027, "K", "documented reassignment", "P");
  assert.equal(openStockChildConflicts(resolved).length, 0);
  const reopened = replaceStockAccounts(resolved, [p, q]);
  assert.equal(openStockChildConflicts(reopened).length, 1);
  assert.equal(
    openStockChildConflicts(
      replaceStockAccounts(reopened, [p, { ...q, person: { ...q.person, children: [] } }]),
    ).length,
    1,
  );
});

test("B3 H4: sufficient qualified old contribution retains the independently certain base under child/bonus conflict", () => {
  const p = account("P", "direct", 2027, [contract("p", "2015-01-01", 120000, "2027-02-01")]);
  const q = account("Q", "direct", 2027, [contract("q", "2027-01-01", 120000, "2027-02-01")]);
  const child = (who: string) => ({
    id: "K",
    benefit: { value: "yes" as const, evidence: S },
    assignedPerson: { value: who, evidence: S },
    supersedesPerson: null,
  });
  p.person = {
    ...p.person,
    children: [child("P")],
    bonus: { beforeAgeLimit: null, priorReceipt: null },
    oldRiester: {
      contributionYear: 2027,
      ruleContext: "alt-bestand-2027-checked-20261028",
      entitlement: "direct_old_confirmed",
      regime: "old_protected_confirmed",
      contract: "single_private_eligible_confirmed",
      incomeBasis: "simple_domestic_prior_rv_confirmed",
      priorYearIncomeCents: 3000000,
      incomeYear: 2026,
      partner: "none_relevant_confirmed",
      bonus: "unconfirmed",
      childrenStatus: "complete_confirmed",
      children: [
        {
          id: "K",
          birthYear: 2010,
          contributionYear: 2027,
          ruleContext: "alt-bestand-2027-checked-20261028",
          assignment: "eligible_assigned_confirmed",
        },
      ],
      eligibleOwnContributionCents: 120000,
      contributionQuality: "actual_confirmed",
      evidenceQuality: "confirmed",
      pendingEvidence: [],
      correction: "none_confirmed",
    },
  };
  q.person = { ...q.person, children: [child("Q")] };
  const run = (a: StockFundingAccount) =>
    annualStockFunding([a, q], [], null, "2027-01", "2028-12", "r").results[0];
  const result = run(p);
  assert.equal(result.totalCents, null);
  assert.equal(result.claims.find((c) => c.key.component === "base")!.amount!.cents, 17500);
  assert.equal(result.claims.find((c) => c.key.component === "child")!.amount, null);
  assert.equal(result.claims.find((c) => c.key.component === "bonus")!.amount, null);
  const insufficient = run({ ...p, contracts: [{ ...p.contracts[0], ownCents: 10000 }] });
  assert.equal(insufficient.claims.find((c) => c.key.component === "base")!.amount, null);
  const badIncome = run({
    ...p,
    person: { ...p.person, oldRiester: { ...(p.person.oldRiester as object), incomeBasis: "unconfirmed" } },
  });
  assert.equal(badIncome.claims.find((c) => c.key.component === "base")!.amount, null);
});

import { stockOwnLedger, stockOwnSigned } from "../app/domain/retirement/riester-stock-funding";
import {
  stockFeeScope,
  stockTransferOwnershipScope,
  stockTransferOwned,
} from "../app/domain/retirement/riester-stock";
test("B3 H5: actual and modeled extra own payments, identical dated effort and exact reversal", () => {
  const a = account("P", "direct", 2027, [contract("old", "2015-01-01", 0, "2027-02-01")]);
  const scope = stockReceiptScope("P", "identity", "2027-01");
  const actual = {
    id: "extra",
    personId: "P",
    contractId: "old",
    month: "2027-02",
    cents: 60000,
    reference: "receipt-extra",
    scope,
    includedInOpening: false,
  };
  const input: StockComparisonInput = {
    caseId: "P",
    receiptIdentity: "identity",
    provider: "S",
    oldProduct: "Riester",
    oldOpening: { value: 8000000, evidence: B },
    valuationStart: "2027-01",
    payoutStart: "2042-01",
    birthMonth: "1977-01",
    budget,
    person: null,
    oldFunding: null,
    grantMonth: null,
    paths,
    tax: { kind: "quick", effectiveBps: null },
    insurance: { kind: "open" },
    fundingCase: { ...emptyStockFundingCase(), accounts: [a], ownPayments: [actual] },
  };
  const result = compareStock(input);
  for (const way of result.paths) {
    assert("totalOwn" in way);
    assert.equal(way.totalOwn, 180000);
    assert.equal(way.extraOwn, 60000);
  }
  const model = {
    ...actual,
    id: "model",
    kind: "model" as const,
    contractId: "route",
    reference: "model-extra",
    month: "2027-12",
  };
  const reverse = {
    ...actual,
    id: "reverse",
    month: "2027-03",
    reference: "reversal",
    cents: 10000,
    reverses: actual.id,
  };
  const withBoth = {
    ...input,
    fundingCase: { ...input.fundingCase!, ownPayments: [actual, model, reverse] },
  };
  const ledger = stockOwnLedger(withBoth.fundingCase, scope);
  assert.equal(
    ledger.valid.reduce((n, e) => n + stockOwnSigned(e), 0),
    110000,
  );
  for (const way of compareStock(withBoth).paths) {
    assert("totalOwn" in way);
    assert.equal(way.totalOwn, 230000);
    assert.equal(way.allocation.filter((e) => e.id === "model").length, 1);
  }
  const over = { ...reverse, cents: 70000 };
  assert.equal(
    stockOwnLedger({ ...withBoth.fundingCase, ownPayments: [actual, over] }, scope).invalid.length,
    1,
  );
  assert.equal(
    stockOwnLedger({ ...withBoth.fundingCase, ownPayments: [actual, { ...actual, id: "dup" }] }, scope).valid
      .length,
    0,
  );
});
test("B3 H6: fee and transfer ownership evidence is concrete, contextual and never inferred from zero", () => {
  const a = account("P", "direct", 2027, [contract("old", "2015-01-01", 0, "2027-02-01")]);
  const input: StockComparisonInput = {
    caseId: "P",
    receiptIdentity: "identity",
    provider: "S",
    oldProduct: "Riester",
    oldOpening: { value: 8000000, evidence: B },
    valuationStart: "2027-01",
    payoutStart: "2042-01",
    birthMonth: "1977-01",
    budget,
    person: null,
    oldFunding: null,
    grantMonth: null,
    paths,
    tax: { kind: "quick", effectiveBps: null },
    insurance: { kind: "open" },
    fundingCase: { ...emptyStockFundingCase(), accounts: [a] },
  };
  const p = {
    ...paths[2],
    transfer: {
      ...paths[2].transfer!,
      sourceContract: "old",
      targetContract: "target",
      reference: "transfer",
      date: "2027-01-02",
      kind: "partial" as const,
    },
  };
  assert(!stockTransferOwned(input, p));
  const owned = {
    ...p,
    transfer: {
      ...p.transfer,
      ownership: {
        personId: "P",
        reference: "transfer",
        scope: stockTransferOwnershipScope(input, p, p.transfer),
      },
    },
  };
  assert(stockTransferOwned(input, owned));
  assert(!stockTransferOwned(input, { ...owned, product: "pro" }));
  const q = account("Q", "direct", 2027, [contract("target", "2027-01-01", 0, "2027-02-01")]);
  assert(!stockTransferOwned({ ...input, fundingCase: { ...input.fundingCase!, accounts: [a, q] } }, owned));
  const fee = {
    id: "f",
    object: "depot",
    month: "2027-01",
    cents: 900,
    included: false,
    contract: "old" as const,
    phase: "saving" as const,
    reference: "cost",
  };
  const bind = (f: typeof fee & { completePhase?: boolean }) => ({ ...f, scope: stockFeeScope(input, p, f) });
  const f = bind(fee),
    f2 = bind({ ...fee, id: "f2" });
  const calc = (items: Parameters<typeof separateStockFees>[0]) =>
    separateStockFees(items, { input, path: p });
  assert.equal(
    calc([f, f2]).fees.reduce((n, f) => n + f.cents!, 0),
    900,
  );
  assert.equal(
    calc([f, bind({ ...fee, id: "f2", object: "another" })]).fees.reduce((n, f) => n + f.cents!, 0),
    1800,
  );
  assert(calc([f, { ...f2, cents: 0 }]).open);
  assert(calc([bind({ ...fee, cents: 0 })]).open);
  assert.equal(calc([bind({ ...fee, cents: 0, completePhase: true })]).known[0].cents, 0);
  assert.equal(calc([bind({ ...fee, included: true })]).fees.length, 0);
  assert(separateStockFees([f], { input, path: { ...p, product: "pro" } }).open);
});

import {
  correctStockContractOwnership,
  openStockOwnershipConflicts,
  stockContractOwnership,
  stockOwnOwnershipScope,
  stockBookingOwnershipScope,
} from "../app/domain/retirement/riester-stock-funding";
import {
  stockContractProofVersion,
  stockTransferCostsKnown,
  stockTransferCostsScope,
  stockActualTarget,
} from "../app/domain/retirement/riester-stock";

test("B3 K1/K2: archived foreign ownership blocks extra payments, bookings, targets and transfers across removals", () => {
  const scope = stockReceiptScope("P", "identity", "2027-01");
  const p = account("P", "direct", 2027, [contract("old", "2015-01-01", 0, "2027-02-01")]);
  const q = account("Q", "direct", 2027, [contract("target", "2027-01-01", 0, "2027-02-01")]);
  q.confirmed = "q-proof";
  q.proof = { reference: "q-proof", scope: stockAccountScope(q) };
  const extra = {
    id: "ex-600",
    personId: "P",
    contractId: "target",
    month: "2027-02",
    cents: 60000,
    reference: "ex-ref-600",
    scope,
    includedInOpening: false,
    ownershipScope: "",
  };
  extra.ownershipScope = stockOwnOwnershipScope(extra);
  const booking = {
    id: "bk-1",
    personId: "P",
    year: 2027,
    component: "base" as const,
    childId: null,
    claimContract: "target",
    receiver: "target",
    month: "2028-06",
    cents: 10000,
    reference: "bk-ref-1",
    includedInOpening: false,
    scope,
    ownershipScope: "",
  };
  booking.ownershipScope = stockBookingOwnershipScope(booking);

  const fcActive = {
    ...replaceStockAccounts(emptyStockFundingCase(), [p, q], "focus-a"),
    ownPayments: [extra],
    bookings: [booking],
  };
  const fcRemoved = replaceStockAccounts(fcActive, [p], "focus-a");
  assert.equal(fcRemoved.accountHistory!.length, 1);
  assert.equal(stockOwnLedger(fcRemoved, scope, "focus-a").invalid.length, 1);
  assert.equal(openStockOwnershipConflicts(fcRemoved, "focus-a", "P").length, 1);

  const basePaths = paths.map((way) => ({
    ...way,
    product: way.way === "3" || way.way === "4A" || way.way === "4B" ? ("basis" as const) : null,
    newCostsKnown: true,
    transfer:
      way.way === "3"
        ? {
            ...way.transfer!,
            sourceContract: "old",
            targetContract: "target",
            reference: "tr-k2",
            date: "2027-01-02",
            kind: "partial" as const,
          }
        : null,
  }));
  const inputRemoved: StockComparisonInput = {
    caseId: "P",
    receiptIdentity: "identity",
    contractFocus: "focus-a",
    provider: "S",
    oldProduct: "Riester",
    oldOpening: { value: 8000000, evidence: B },
    valuationStart: "2027-01",
    payoutStart: "2042-01",
    birthMonth: "1977-01",
    budget,
    person: null,
    oldFunding: null,
    grantMonth: null,
    paths: basePaths,
    tax: { kind: "quick", effectiveBps: null },
    insurance: { kind: "open" },
    fundingCase: fcRemoved,
  };
  // Even a freshly signed transfer ownership/cost scope cannot override an archived foreign owner.
  const w3 = { ...basePaths[2] };
  w3.transfer = {
    ...w3.transfer!,
    ownership: {
      personId: "P",
      reference: "tr-k2",
      scope: stockTransferOwnershipScope(inputRemoved, w3, w3.transfer!),
    },
    costProof: {
      reference: "tc-k2",
      scope: stockTransferCostsScope(inputRemoved, w3, {
        ...w3.transfer!,
        costProof: { reference: "tc-k2", scope: "" },
      }),
    },
  };
  const checkedPaths = basePaths.map((x) => (x.way === "3" ? w3 : x));
  const resRemoved = compareStock({ ...inputRemoved, paths: checkedPaths });
  for (const r of resRemoved.paths) {
    assert("totalOwn" in r);
    assert.equal(r.extraOwn, null);
    assert.equal(r.totalOwn, null);
    // Independent market value and old-contract contribution stay preserved.
    assert.notEqual(r.oldBalance, null);
    assert.notEqual(r.ownOld, null);
  }
  assert.equal(stockTransferOwned({ ...inputRemoved, paths: checkedPaths }, w3), false);
  assert.equal(stockTransferCostsKnown({ ...inputRemoved, paths: checkedPaths }, w3), false);
  assert.equal(
    stockActualTarget(
      { ...inputRemoved, fundingCase: fcRemoved },
      { ...basePaths[4], actualTargetId: "target", targetReference: "t-ref" },
    ),
    undefined,
  );
  // Receipt ledger also rejects archived foreign owner on grant bookings.
  const fundingRemoved = annualStockFunding(
    fcRemoved.accounts,
    [booking],
    null,
    "2027-01",
    "2028-12",
    "r",
    scope,
    fcRemoved.accounts,
    scope,
    [],
    fcRemoved,
    "focus-a",
  );
  assert(fundingRemoved.issues.some((i) => i.reason === "B3_BOOKING_CONFLICT"));

  // Other valid contract target stays usable; documented ownership correction unlocks cleanly.
  const validTarget = { ...w3, transfer: { ...w3.transfer!, targetContract: "other-target" } };
  validTarget.transfer!.ownership = {
    personId: "P",
    reference: "tr-k2",
    scope: stockTransferOwnershipScope(inputRemoved, validTarget, validTarget.transfer!),
  };
  assert.equal(stockTransferOwned(inputRemoved, validTarget), true);

  // Re-checking invalidates nothing; only a documented correction with fresh reference unlocks.
  assert.equal(correctStockContractOwnership(fcActive, "target", "P", "corr-active", "focus-a"), fcActive);
  assert.equal(correctStockContractOwnership(fcRemoved, "target", "P", "q-proof", "focus-a"), fcRemoved);
  const resolved = correctStockContractOwnership(fcRemoved, "target", "P", "corr-k1k2", "focus-a");
  assert.equal(stockContractOwnership(resolved, "target", "P", "focus-a").resolved, true);
  assert.equal(stockOwnLedger(resolved, scope, "focus-a").invalid.length, 0);
  const inputResolved = { ...inputRemoved, fundingCase: resolved, paths: checkedPaths };
  assert.equal(stockTransferOwned(inputResolved, w3), true);
  assert.equal(stockTransferCostsKnown(inputResolved, w3), true);

  // Re-adding the foreign account immediately revokes the prior ownership correction.
  const readded = replaceStockAccounts(resolved, [p, q], "focus-a");
  const removedAgain = replaceStockAccounts(readded, [p], "focus-a");
  assert.equal(stockContractOwnership(removedAgain, "target", "P", "focus-a").conflicted, true);
  assert.equal(stockOwnLedger(removedAgain, scope, "focus-a").invalid.length, 1);

  // Unconflicted positive control: 600 € own on old + 1,200 € budget = 1,800 € totalOwn, once.
  const cleanExtra = {
    ...extra,
    id: "ex-old",
    contractId: "old",
    reference: "ex-old-ref",
    eligible: false,
  };
  cleanExtra.ownershipScope = stockOwnOwnershipScope(cleanExtra);
  const fcClean = { ...replaceStockAccounts(emptyStockFundingCase(), [p], "focus-b"), ownPayments: [cleanExtra] };
  const resClean = compareStock({ ...inputRemoved, contractFocus: "focus-b", fundingCase: fcClean });
  for (const r of resClean.paths) {
    assert("totalOwn" in r);
    assert.equal(r.extraOwn, 60000);
    assert.equal(r.totalOwn, 180000);
  }
  // Same contract id "old" in a genuinely different contractFocus context does not collide.
  const qOld = account("Q", "direct", 2027, [contract("old", "2015-01-01", 0, "2027-02-01")]);
  qOld.confirmed = "q-old-proof";
  qOld.proof = { reference: "q-old-proof", scope: stockAccountScope(qOld) };
  const fcOldReset = replaceStockAccounts(
    replaceStockAccounts(emptyStockFundingCase(), [qOld], "focus-old-1"),
    [],
    "focus-old-1",
  );
  const fcOldArch = replaceStockAccounts(fcOldReset, [p], "focus-old-2");
  assert.equal(stockContractOwnership(fcOldArch, "old", "P", "focus-old-2").conflicted, false);
  assert.equal(stockContractOwnership(fcOldArch, "old", "P", "focus-old-1").conflicted, true);
});

test("B3 K3: edited contract kind to ordinary cannot bypass regime history or two-contract limit", () => {
  const c = (id: string, start: string, ownCents: number, kind: "altzertg" | "ordinary" = "altzertg") => ({
    id,
    start,
    kind,
    continuation: "regular" as const,
    eligible: true,
    ownCents,
    requestedOn: start,
    application: "yes" as const,
  });
  const p3 = account("P", "direct", 2027, [
    c("old", "2015-01-01", 40000),
    c("c1", "2027-01-01", 60000),
    c("c2", "2027-02-01", 80000),
    c("c3", "2027-03-01", 90000),
  ]);
  p3.confirmed = "p3-proof";
  p3.proof = { reference: "p3-proof", scope: stockAccountScope(p3) };
  const fc3 = bindStockRegimeHistory(replaceStockAccounts(emptyStockFundingCase(), [p3]), p3);
  const init = annualStockFunding([{ ...p3, regimeHistory: fc3.regimeHistory }], [], null, "2027-01", "2028-12", "r");
  assert.deepEqual(init.selection[0].selected, ["c2", "c1"]);
  assert.deepEqual(init.selection[0].excluded, ["c3"]);

  const removedC2 = {
    ...p3,
    proof: undefined,
    contracts: p3.contracts.filter((x) => x.id !== "c2"),
    regimeHistory: fc3.regimeHistory,
  };
  const rRemoved = annualStockFunding([removedC2], [], null, "2027-01", "2028-12", "r");
  assert.deepEqual(rRemoved.selection[0].excluded, ["c3"]);

  const ordinaryC2 = {
    ...p3,
    proof: undefined,
    contracts: p3.contracts.map((x) => (x.id === "c2" ? { ...x, kind: "ordinary" as const } : x)),
    regimeHistory: fc3.regimeHistory,
  };
  const rOrdinary = annualStockFunding([ordinaryC2], [], null, "2027-01", "2028-12", "r");
  assert.equal(rOrdinary.selection[0].regime, null);
  assert.equal(rOrdinary.selection[0].selected, null);
  assert.equal(
    rOrdinary.results[0].claims.find((cl) => cl.key.component === "base")?.parts.length ?? 0,
    0,
  );
  // Documented correction marks c2 ineffective and unlocks c1/c3 lawfully.
  const c2Proof = fc3.regimeHistory!.find((h) => h.contractId === "c2")!;
  const fc3Corr = correctStockRegimeHistory(fc3, c2Proof.id, "c2-not-altzertg", null);
  const rCorr = annualStockFunding(
    [{ ...ordinaryC2, regimeHistory: fc3Corr.regimeHistory }],
    [],
    null,
    "2027-01",
    "2028-12",
    "r",
  );
  assert.equal(rCorr.selection[0].regime, "new");
  assert.deepEqual(rCorr.selection[0].selected, ["c3", "c1"]);

  // Single 2027 contract edited to ordinary produces conflict (null), never "new" or "old".
  const p1 = account("P", "direct", 2027, [c("c1", "2027-01-01", 120000)]);
  p1.confirmed = "p1-proof";
  p1.proof = { reference: "p1-proof", scope: stockAccountScope(p1) };
  const fc1 = bindStockRegimeHistory(replaceStockAccounts(emptyStockFundingCase(), [p1]), p1);
  const edited1 = {
    ...p1,
    proof: undefined,
    contracts: [{ ...p1.contracts[0], kind: "ordinary" as const }],
    regimeHistory: fc1.regimeHistory,
  };
  assert.equal(stockRegimeHistory([edited1], "P", 2027, fc1.regimeHistory!, true), null);
  assert.equal(stockRegimeHistory([edited1], "P", 2028, fc1.regimeHistory!, true), null);
  const c1Proof = fc1.regimeHistory!.find((h) => h.contractId === "c1")!;
  const fc1Corr = correctStockRegimeHistory(fc1, c1Proof.id, "c1-not-altzertg", null);
  assert.equal(stockRegimeHistory([edited1], "P", 2027, fc1Corr.regimeHistory!, true), "old");
  // Contradicting the ineffective correction back to altzertg is also rejected as conflict.
  assert.equal(stockRegimeHistory([p1], "P", 2027, fc1Corr.regimeHistory!, true), null);
  // Genuine ordinary savings contracts never count.
  const ordOnly = account("P", "direct", 2027, [c("old", "2015-01-01", 120000), c("sav", "2027-01-01", 50000, "ordinary")]);
  assert.equal(stockRegimeHistory([ordOnly], "P", 2027, [], true), "old");
});

test("B3 K4: direct_old base grant survives statutorily excluded reciprocal indirect_new partner", () => {
  const mkOld = (
    partnerStatus: string,
    ownCents = 120000,
    bonus: string = "age_excluded_confirmed",
    children: StockFundingAccount["person"]["children"] = [],
  ) => {
    const p = account("P", "direct", 2027, [contract("old", "2015-01-01", ownCents, "2027-02-01")]);
    p.person = {
      ...p.person,
      partnerPersonId: "Q",
      children,
      bonus:
        bonus === "unconfirmed"
          ? { beforeAgeLimit: null, priorReceipt: null }
          : { beforeAgeLimit: { value: "no", evidence: B }, priorReceipt: null },
      oldRiester: {
        contributionYear: 2027,
        ruleContext: "alt-bestand-2027-checked-20261028",
        entitlement: "direct_old_confirmed",
        regime: "old_protected_confirmed",
        contract: "single_private_eligible_confirmed",
        incomeBasis: "simple_domestic_prior_rv_confirmed",
        priorYearIncomeCents: 3000000,
        incomeYear: 2026,
        partner: partnerStatus,
        bonus,
        childrenStatus: "complete_confirmed",
        children: [],
        eligibleOwnContributionCents: ownCents,
        contributionQuality: "actual_confirmed",
        evidenceQuality: "confirmed",
        pendingEvidence: [],
        correction: "none_confirmed",
      },
    };
    return p;
  };
  const mkPartner = (partnerConditions: boolean, partnerPersonId: string | null = "P", start = "2027-01-01") => {
    const q = account("Q", "indirect", 2027, [contract("q-new", start, 12000, "2027-02-01")]);
    q.person = { ...q.person, partnerPersonId };
    q.partnerConditions = partnerConditions;
    return q;
  };
  const run = (p: StockFundingAccount, q: StockFundingAccount) =>
    annualStockFunding([p, q], [], null, "2027-01", "2028-12", "r");

  const ok = run(mkOld("indirect_new_direct_old"), mkPartner(true));
  assert.equal(ok.results.find((x) => x.personId === "P")!.claims.find((c) => c.key.component === "base")!.amount!.cents, 17500);
  assert.equal(ok.results.find((x) => x.personId === "Q")!.claims.find((c) => c.key.component === "base")!.amount!.cents, 0);

  // Negative controls: unverified partner, non-reciprocal link, mismatched old status, unqualified indirect_old.
  assert.equal(run(mkOld("indirect_new_direct_old"), mkPartner(false)).results.find((x) => x.personId === "P")!.claims.find((c) => c.key.component === "base")!.amount, null);
  assert.equal(run(mkOld("indirect_new_direct_old"), mkPartner(true, null)).results.find((x) => x.personId === "P")!.claims.find((c) => c.key.component === "base")!.amount, null);
  assert.equal(run(mkOld("unconfirmed"), mkPartner(true)).results.find((x) => x.personId === "P")!.claims.find((c) => c.key.component === "base")!.amount, null);
  assert.equal(run(mkOld("indirect_new_direct_old"), mkPartner(false, "P", "2015-01-01")).results.find((x) => x.personId === "P")!.claims.find((c) => c.key.component === "base")!.amount, null);

  // Child/bonus conflict keeps independently certain 175 € base under sufficient contribution; insufficient stays open.
  const child = (who: string) => ({
    id: "K",
    benefit: { value: "yes" as const, evidence: S },
    assignedPerson: { value: who, evidence: S },
    supersedesPerson: null,
  });
  const qChild = { ...mkPartner(true), person: { ...mkPartner(true).person, children: [child("Q")] } };
  const conflicted = run(mkOld("indirect_new_direct_old", 120000, "unconfirmed", [child("P")]), qChild);
  assert.equal(conflicted.results.find((x) => x.personId === "P")!.claims.find((c) => c.key.component === "base")!.amount!.cents, 17500);
  assert.equal(conflicted.results.find((x) => x.personId === "P")!.claims.find((c) => c.key.component === "child")!.amount, null);
  assert.equal(run(mkOld("indirect_new_direct_old", 10000, "unconfirmed", [child("P")]), qChild).results.find((x) => x.personId === "P")!.claims.find((c) => c.key.component === "base")!.amount, null);
  assert.equal(run(mkOld("indirect_new_direct_old", 10000), mkPartner(true)).results.find((x) => x.personId === "P")!.claims.find((c) => c.key.component === "base")!.amount!.cents, 1707);
});

test("B3 K5/H2/H3: bound domain proof versions, child resolution hardening and per-contract cost completeness", () => {
  const p = account("P", "direct", 2027, [contract("old", "2015-01-01", 120000, "2027-02-01")]);
  const q = account("Q", "direct", 2027, [contract("q", "2027-01-01", 120000, "2027-02-01")]);
  const child = (who: string) => ({
    id: "K",
    benefit: { value: "yes" as const, evidence: S },
    assignedPerson: { value: who, evidence: S },
    supersedesPerson: null,
  });
  p.person = { ...p.person, children: [child("P")] };
  q.person = { ...q.person, children: [child("Q")] };
  const conflict = replaceStockAccounts(emptyStockFundingCase(), [p, q]);
  // K5-H2: deleting child on Q (with or without childScope) cannot settle conflict.
  const delNoScope = replaceStockAccounts(conflict, [p, { ...q, person: { ...q.person, children: [], childScope: null } }]);
  const delWithScope = replaceStockAccounts(conflict, [p, { ...q, person: { ...q.person, children: [], childScope: S } }]);
  assert.equal(openStockChildConflicts(resolveStockChildConflict(delNoScope, 2027, "K", "bad-1", "P")).length, 1);
  assert.equal(openStockChildConflicts(resolveStockChildConflict(delWithScope, 2027, "K", "bad-2", "P")).length, 1);
  // Documented consistent reassignment succeeds; unchecking childScope reopens conflict.
  const agreed = replaceStockAccounts(conflict, [p, { ...q, person: { ...q.person, children: [child("P")] } }]);
  const resolved = resolveStockChildConflict(agreed, 2027, "K", "doc-child-ok", "P");
  assert.equal(openStockChildConflicts(resolved).length, 0);
  const droppedScope = replaceStockAccounts(resolved, [p, { ...q, person: { ...q.person, children: [child("P")], childScope: null } }]);
  assert.equal(openStockChildConflicts(droppedScope).length, 1);

  // K5-H3: actualCostsComparable requires complete saving + payout phases per contract of the way.
  const d: DecisionInput = {
    ...initialDecision(),
    asOf: "2027-01-01",
    objective: "o",
    distribution: "d",
    risk: "r",
    hard: "h",
    preference: "costs",
    criterion: "cost",
    hardCompared: true,
    scope: ["1", "4B"],
    scopeReason: "s",
  };
  const basePaths = paths.map((x) => ({
    ...x,
    oldCostsKnown: true,
    newCostsKnown: true,
  }));
  const baseInput: StockComparisonInput = {
    caseId: "P",
    receiptIdentity: "id",
    provider: "S",
    oldProduct: "Riester",
    oldOpening: { value: 8000000, evidence: B },
    valuationStart: "2027-01",
    payoutStart: "2042-01",
    birthMonth: "1977-01",
    budget,
    person: null,
    oldFunding: null,
    grantMonth: null,
    paths: basePaths,
    decision: d,
    tax: { kind: "quick", effectiveBps: null },
    insurance: { kind: "open" },
    fundingCase: { ...emptyStockFundingCase(), accounts: [p] },
  };
  const bindProof = (path: StockPathInputs, kind: Parameters<typeof stockContractProofVersion>[2], source: string) => ({
    class: "B" as const,
    source,
    version: stockContractProofVersion(baseInput, path, kind, source),
  });
  const bindAll = (path: StockPathInputs): StockPathInputs => ({
    ...path,
    bankEvidence: bindProof(path, "bank", "bk"),
    oldCostsEvidence: bindProof(path, "oldCosts", "oc"),
    newCostsEvidence: bindProof(path, "newCosts", "nc"),
    paidUpEvidence: bindProof(path, "paidUp", "pu"),
    oldPayoutEvidence: bindProof(path, "oldPayout", "op"),
    exclusionEvidence: bindProof(path, "exclusion", "ex"),
  });
  const makeFee = (path: StockPathInputs, id: string, contract: "old" | "new", phase: "saving" | "payout", month: string, cents: number) => {
    const f = { id, object: id, month, cents, included: true, contract, phase, reference: id + "-ref", completePhase: true };
    return { ...f, scope: stockFeeScope(baseInput, path, f) };
  };
  const w4b = bindAll({ ...basePaths[4] });
  const w4bOldOnly = {
    ...w4b,
    fees: [makeFee(w4b, "os", "old", "saving", "2027-01", 1000), makeFee(w4b, "op", "old", "payout", "2042-01", 2000)],
  };
  const scOldOnly = stockDecisionScope(baseInput, w4bOldOnly);
  const pf = (scope: string): DecisionProof => ({ scope, reference: "r", checkedOn: "2027-01-01", note: "n", finding: "yes" });
  d.ways["4B"] = {
    checks: Object.fromEntries(requirementAxes.map((k) => [k, pf(scOldOnly)])),
    unsupported: null,
    dependency: null,
    tradeoffs: pf(scOldOnly),
    criterion: { scope: scOldOnly, reference: "r", checkedOn: "2027-01-01", basis: "b", value: 3000, note: "n" },
  };
  const comparableOf = (w: ReturnType<typeof compareStock>["paths"][number]) =>
    "criterionComparable" in w ? w.criterionComparable : false;
  assert.equal(comparableOf(compareStock({ ...baseInput, paths: basePaths.map((x) => (x.way === "4B" ? w4bOldOnly : x)) }).paths[4]), false);

  const w4bFull = {
    ...w4b,
    fees: [
      makeFee(w4b, "os", "old", "saving", "2027-01", 1000),
      makeFee(w4b, "op", "old", "payout", "2042-01", 2000),
      makeFee(w4b, "ns", "new", "saving", "2027-01", 500),
      makeFee(w4b, "np", "new", "payout", "2042-01", 500),
    ],
  };
  const scFull = stockDecisionScope(baseInput, w4bFull);
  d.ways["4B"] = {
    checks: Object.fromEntries(requirementAxes.map((k) => [k, pf(scFull)])),
    unsupported: null,
    dependency: null,
    tradeoffs: pf(scFull),
    criterion: { scope: scFull, reference: "r", checkedOn: "2027-01-01", basis: "b", value: 4000, note: "n" },
  };
  assert.equal(comparableOf(compareStock({ ...baseInput, paths: basePaths.map((x) => (x.way === "4B" ? w4bFull : x)) }).paths[4]), true);

  // Changing old contract start invalidates oldCosts proof at domain level.
  const changedOld = {
    ...baseInput,
    fundingCase: {
      ...emptyStockFundingCase(),
      accounts: [{ ...p, contracts: [{ ...p.contracts[0], start: "2016-01-01" }] }],
    },
    paths: basePaths.map((x) => (x.way === "4B" ? w4bFull : x)),
  };
  assert.equal(comparableOf(compareStock(changedOld).paths[4]), false);
});

