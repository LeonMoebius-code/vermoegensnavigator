import { test } from "node:test";
import assert from "node:assert/strict";
import { attributePlan, calculateDynamicPayout, calculateModelAnnuity, checkPlanEnd, checkSmallPension,
  remainingGuaranteeMonths, smallPensionThreshold, transferHybridPools } from "../app/domain/retirement/product-payout";
import { shiftMonth } from "../app/domain/retirement/premium-calendar";
import { activeAnnuityProof, annuityProofScope, confirmAnnuityProof, confirmPayoutProof, recordPayoutProof } from "../app/presentation/retirement/payout-basis";
import { modeledHybridPools, payoutConditions, payoutProducts, productPlanEnd } from "../app/presentation/retirement/payout-advice";

const start = "2035-01";
const yearly = (capital: number, months: number, annual: number, lump = 0, costs?: Parameters<typeof calculateDynamicPayout>[5]) =>
  calculateDynamicPayout(capital, start, shiftMonth(start, months), annual, lump, costs);

test("A52-01–10: annual R+V installments, effective returns, exhaustion, settlement and costs", () => {
  assert.equal(yearly(12000000, 216, 0).rateCents, 55556);
  assert.equal(yearly(12000000, 216, 0, 3000).planStartCents, 8400000);
  assert.equal(yearly(12000000, 216, 0, 3000).rateCents, 38889);
  assert.equal(yearly(25000000, 276, 0).rateCents, 90580);
  assert.equal(yearly(25000000, 276, 200).rows[12].scheduledCents, 92436);
  assert.equal(yearly(25000000, 276, -200).rows[12].scheduledCents, 88724);
  const stressed = yearly(3, 5, -1000);
  assert.deepEqual(stressed.rows.map(row => row.paidCents), [1, 1, 1, 0, 0]);
  assert(stressed.rows.every(row => row.balanceCents >= 0));
  const settled = yearly(25000000, 276, 200);
  assert(settled.rows.at(-1)!.finalExtraCents > 0);
  assert.equal(settled.rows.at(-1)!.balanceCents, 0);
  assert.equal(settled.totalCents, settled.rows.reduce((sum, row) => sum + BigInt(row.paidCents), 0n));
  const cost = { documented: true, month: start, cents: 100001, includedInReturn: false } as const;
  const depleted = yearly(100000, 24, 0, 0, [cost]);
  assert.equal(depleted.rows[0].costCents, 100000);
  assert(depleted.rows.every(row => row.paidCents === 0 && row.balanceCents === 0));
  assert.deepEqual(yearly(100000, 24, 0, 0, [{ ...cost, includedInReturn: true }]), yearly(100000, 24, 0));
});

test("A52-11: hybrid asset transition is value neutral, independent from fiscal origin", () => {
  const pools = { securedCents: 8000000, fundCents: [1500000, 500000, 0, 0], contributionBps: [6000, 4000, 0, 0] };
  assert.deepEqual(transferHybridPools(pools, 10000000, 0), { transferredCents: 8000000, fundCents: [6300000, 3700000, 0, 0] });
  assert.deepEqual(transferHybridPools(pools, 10000000, 3000000), { transferredCents: 5600000, fundCents: [4410000, 2590000, 0, 0] });
  assert.equal(transferHybridPools(pools, 10000001, 0), null);
  assert.equal(modeledHybridPools(null, [60, 40, 0, 0], 10000000), null);
  assert.deepEqual(modeledHybridPools({ positionCents: [8000000, 1500001, 500000, 0, 0], fundPools: { securedCents: 8000000 } },
    [60, 40, 0, 0], 10000000), pools);
  const plan = yearly(10000000, 216, -200, 3000);
  const ledger = attributePlan(plan, start, [{ kind: "funded", cents: 3500000 }, { kind: "unfunded", cents: null }, { kind: "unknown", cents: 6500000 }]);
  assert.deepEqual(ledger.lump.positions.map(part => part.cents), [1050000, null, 1950000]);
  for (const [i, row] of ledger.rows.entries()) {
    assert.equal(row.paid.reduce((sum, part) => sum + (part.cents ?? 0), 0), plan.rows[i].paidCents);
    assert.equal(row.closing.reduce((sum, part) => sum + (part.cents ?? 0), 0), plan.rows[i].balanceCents);
    assert.deepEqual(row.closing, i + 1 === ledger.rows.length ? [{ kind: "funded", cents: 0 }, { kind: "unfunded", cents: null }, { kind: "unknown", cents: 0 }]
      : ledger.rows[i + 1].opening);
    for (const [j, paid] of row.paid.entries()) {
      if (paid.cents === null) continue;
      assert(paid.cents >= 0);
      assert.equal(row.opening[j].cents! + row.earnings[j].cents! - row.costs[j].cents! - paid.cents, row.closing[j].cents);
    }
  }
});

test("A52-12, 13, 21, 22: six current products, terms, independent dates and end-age bounds", () => {
  assert.equal(payoutProducts.length, 6);
  for (const product of payoutProducts) {
    const ruv = product.provider === "R+V";
    assert.equal(product.annuity.status === "public", ruv);
    assert(checkPlanEnd(product.id, 85, 216));
    assert.equal(checkPlanEnd(product.id, 90, 276), product.id !== "basis");
    assert.equal(checkPlanEnd(product.id, 95, 336), product.id !== "basis");
    assert.equal(checkPlanEnd(product.id, 96, 348), product.id === "pro" || product.id === "garantie");
    assert.equal(checkPlanEnd(product.id, 85, 215), !ruv);
    const ctx = { start: "2027-01", birth: ["1964-01", "1964-01"] as const };
    const types = (context: typeof ctx, date: string) => payoutConditions(product, context, date, false, false, null);
    assert.equal(types(ctx, "2028-12").find(item => item.label === "Frühester regulärer Auszahlbeginn")?.status, "unmet");
    assert.equal(types({ ...ctx, start: "2026-12" }, "2029-01").find(item => item.label === "Marktstart")?.status, "unmet");
    assert.equal(types(ctx, "2029-01").find(item => item.label === "Mindestvertragslaufzeit")?.status, ruv ? "met" : product.id === "garantie" ? "unmet" : undefined);
    assert.equal(types(ctx, "2032-01").find(item => item.label === "Mindestvertragslaufzeit")?.status, ruv || product.id === "garantie" ? "met" : undefined);
    assert.equal(types(ctx, "2034-02").find(item => item.label === "Alter bei Auszahlbeginn")?.status, "unmet");
    assert.equal(types(ctx, "2034-01").find(item => item.label === "Alter bei Auszahlbeginn")?.status, "open");
    assert.equal(types(ctx, "2028-01").find(item => item.label === "Alter bei Auszahlbeginn")?.status, "open");
    assert.equal(payoutConditions(product, { ...ctx, existingContract: true }, "2030-01", true, false, null)[0].status, "open");
    assert.equal(payoutConditions(product, { ...ctx, existingContract: true, birth: undefined }, "2030-01", false, false, null)[0].status, "open");
    const early = payoutConditions(product, { ...ctx, birth: ["1966-01", "1966-01"] }, "2029-01", false, false,
      { start: "2027-01", earlierStatutoryPension: "2028-01" });
    assert.equal(early.find(item => item.label === "Alter bei Auszahlbeginn")?.status, "met");
    assert.equal(productPlanEnd(product, 85, "2035-06", () => "2053-01"), ruv ? "2053-06" : "2053-01");
  }
});

test("A52-14–20: modeled pension, jointly bound and time-limited evidence, guarantee duration", () => {
  for (const [factor, expected] of [[2500, 62500], [3000, 75000], [3500, 87500], [0, 0]]) {
    assert.equal(calculateModelAnnuity(25000000, start, 0, factor).rateCents, expected);
  }
  assert.equal(calculateModelAnnuity(25000000, start, 3000, 3000).rateCents, 52500);
  assert.throws(() => calculateModelAnnuity(25000000, start, 0, -1));
  assert.throws(() => calculateModelAnnuity(25000000, start, 0, Infinity));
  const scope = { binding: "case-person-revision", payout: start, contractId: null };
  const shared = { binding: scope.binding, payout: start, month: start, reference: "V1 Test",
    attested: true, funded: "", unfunded: "", productId: "ruv-standard" as const };
  const proof1 = confirmPayoutProof({ ...shared, kind: "minimum", amount: "100000", contractId: "V1" }, scope.binding)!;
  const proof2 = confirmPayoutProof({ ...shared, kind: "confirmed", amount: "99000", contractId: "V2" }, scope.binding)!;
  assert.equal(recordPayoutProof(recordPayoutProof(null, scope, proof1), scope, proof2)?.confirmed, undefined);
  assert.equal(recordPayoutProof(recordPayoutProof(null, scope, proof2), scope, proof1)?.minimum, undefined);
  const args = { binding: scope.binding, confirmed: proof2, productId: "ruv-standard" as const, tariff: "revision-1",
    capitalCents: proof2.cents, lumpBps: 0, guarantee: 0 as const, surplus: "immediate" as const };
  const key = annuityProofScope(args);
  assert(key);
  const input = { scope: key, contractId: "V2", reference: "Angebot", offerDate: "2026-12-01", today: "2026-12-09",
    validUntil: "2026-12-31", factor: "25", guaranteed: "200", total: "270", smallPension: "", attested: true };
  const offer = confirmAnnuityProof(input)!;
  assert.equal(activeAnnuityProof(offer, key, "V2", input.today), offer);
  assert.equal(activeAnnuityProof(offer, key, "V1", input.today), null);
  assert.equal(activeAnnuityProof(offer, key, "V2", "2027-01-01"), null);
  for (const changes of [{ binding: "new" }, { productId: "ruv-individuell" as const }, { tariff: "revision-2" },
    { capitalCents: 1 }, { confirmed: { ...proof2, month: "2035-02" } }, { lumpBps: 3000 }, { guarantee: 10 as const }, { surplus: "dynamic" as const }]) {
    assert.equal(activeAnnuityProof(offer, annuityProofScope({ ...args, ...changes }), "V2", input.today), null);
  }
  assert.equal(confirmAnnuityProof({ ...input, validUntil: "2026-12-08" }), null);
  assert.equal(confirmAnnuityProof({ ...input, total: "199,99" }), null);
  assert.equal(remainingGuaranteeMonths(start, "2038-01", 10), 83);
  assert.equal(remainingGuaranteeMonths(start, "2045-01", 10), 0);
  assert.equal(remainingGuaranteeMonths(start, start, 0), 0);
  assert.equal(remainingGuaranteeMonths(start, "2034-12", 10), null);
});

test("Small pension: exact equality, full capital, household and provider scope, incomplete case", () => {
  const current = { contractId: "V", personId: "P", provider: "R+V", funded: true, rate: { capitalCents: 1338120, months: 216 } };
  const base = smallPensionThreshold(2027, null);
  assert.deepEqual(base, { cents: 6195, model: true });
  assert.equal(smallPensionThreshold(2035, null), null);
  assert.equal(checkSmallPension(current, [], true, false, 6195), null);
  assert.equal(checkSmallPension({ ...current, rate: null }, [], true, true, 6195), null);
  assert.equal(checkSmallPension(current, [], false, true, 6195)?.coverageKnown, false);
  assert.deepEqual(checkSmallPension(current, [], true, true, 6195), { cents: 6195, comparison: "equal", coverageKnown: true });
  for (const [difference, status] of [[-1, "below"], [1, "above"]] as const)
    assert.equal(checkSmallPension({ ...current, rate: { ...current.rate, capitalCents: current.rate.capitalCents + difference } },
      [], true, true, 6195)?.comparison, status);
  const primary = { ...current, rate: { monthlyCents: 4000 } };
  const additional = { ...primary, contractId: "V2", rate: { monthlyCents: 3000 } };
  assert.equal(checkSmallPension(primary, [additional], true, true, 6195)?.comparison, "above");
  assert.equal(checkSmallPension(primary, [{ ...additional, personId: "P2" }, { ...additional, provider: "Union Investment" }],
    true, true, 6195)?.comparison, "below");
  assert.equal(checkSmallPension(primary, [{ ...additional, funded: null }], true, true, 6195)?.coverageKnown, false);
  assert.equal(checkSmallPension(primary, [{ ...additional, rate: null }], true, true, 6195), null);
});

test("HOLD-01: additional contracts cannot duplicate the current or another contract", () => {
  const v1 = { contractId: "V1", personId: "P", provider: "R+V", funded: true, rate: { capitalCents: 864000, months: 216 } };
  const v2 = { ...v1, contractId: "V2", rate: { capitalCents: 648000, months: 216 } };
  const expected = { cents: 7000, comparison: "above", coverageKnown: true };
  assert.deepEqual(checkSmallPension(v1, [v2], true, true, 6195), expected);
  assert.deepEqual(checkSmallPension(v2, [v1], true, true, 6195), expected);
  assert.equal(checkSmallPension(v2, [{ ...v2, contractId: " v2 " }], true, true, 6195), null);
  assert.equal(checkSmallPension(v1, [v2, { ...v2, contractId: "v2" }], true, true, 6195), null);
  assert.equal(checkSmallPension(v1, [{ ...v2, contractId: "" }], true, true, 6195), null);
  assert.equal(checkSmallPension(v1, [{ ...v2, personId: "P2" }, { ...v2, provider: "Union Investment" }],
    true, true, 6195)?.cents, 4000);
});

test("HOLD-02: exact and rounded bases remain distinguishable through the threshold", () => {
  const v1 = { contractId: "V1", personId: "P", provider: "R+V", funded: true, rate: { capitalCents: 864151, months: 216 } };
  for (const [capitalCents, comparison] of [[473990, "above"], [473969, "equal"], [473968, "below"]] as const) {
    const v2 = { ...v1, contractId: "V2", rate: { capitalCents, months: 216 } };
    assert.deepEqual(checkSmallPension(v1, [v2], true, true, 6195), { cents: 6195, comparison, coverageKnown: true });
  }
  const exact = { ...v1, contractId: "V2", rate: { monthlyCents: 2194 } };
  const rounded = { ...exact, rate: { monthlyCents: 2194, roundingCents: 1 as const } };
  assert.equal(checkSmallPension(v1, [exact], true, true, 6195)?.comparison, "below");
  assert.equal(checkSmallPension(v1, [rounded], true, true, 6195)?.comparison, null);
  for (const [amount, comparison] of [[2193, "below"], [2196, "above"]] as const) {
    assert.equal(checkSmallPension(v1, [{ ...rounded, rate: { ...rounded.rate, monthlyCents: amount } }],
      true, true, 6195)?.comparison, comparison);
  }
  const third = { ...exact, contractId: "V3", rate: { monthlyCents: 1 } };
  assert.equal(checkSmallPension(v1, [rounded, third], true, true, 6195)?.comparison, "above");
  assert.equal(checkSmallPension(v1, [rounded, { ...third, rate: null }], true, true, 6195), null);
  const euroRounded = { ...exact, rate: { monthlyCents: 2200, roundingCents: 100 as const } };
  assert.equal(checkSmallPension(v1, [euroRounded], true, true, 6195)?.comparison, null);
  const tie = { ...v1, rate: { capitalCents: 8001, months: 2 } };
  assert.equal(checkSmallPension(tie, [rounded], true, true, 6195)?.comparison, null);
});
