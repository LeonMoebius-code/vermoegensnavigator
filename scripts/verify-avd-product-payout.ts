import { test } from "node:test";
import assert from "node:assert/strict";
import { attributePlan, calculateDynamicPayout, calculateModelAnnuity, checkPlanEnd, checkSmallPension,
  remainingGuaranteeMonths, smallPensionThreshold, splitUnionPayout, transferHybridPools } from "../app/domain/retirement/product-payout";
import { shiftMonth } from "../app/domain/retirement/premium-calendar";
import { activeAnnuityProof, annuityProofScope, boundPayoutCost, confirmAnnuityProof, confirmPayoutProof, payoutCostForPlan, recordPayoutProof } from "../app/presentation/retirement/payout-basis";
import { modeledHybridPools, parsePayoutReturn, payoutConditions, payoutProducts, productPlanEnd } from "../app/presentation/retirement/payout-advice";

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

test("HU02-08/09: Union model rates and cashflows match all twelve independent reference rows", () => {
  // Synthetic cases. Reference rows use effective monthly compounding and cent-rounded payments.
  const cases = [
    [25000000, 0, 12, [115741, 115741, 115741, 115741, 115741, 115740, 115744, 25000000]],
    [25000000, 0, 36, [115741, 115741, 115741, 115741, 115741, 115740, 115756, 25000000]],
    [25000000, 300, 12, [115741, 115741, 119324, 123026, 126850, 201979, 241539, 33119984]],
    [25000000, 300, 36, [115741, 115741, 115741, 115741, 127592, 199206, 545827, 33264661]],
    [25000000, -500, 12, [115741, 115741, 109771, 104098, 98706, 43879, 29725, 16386894]],
    [25000000, -500, 36, [115741, 115741, 115741, 115741, 97579, 44093, 0, 16580011]],
    [14000000, 0, 12, [64815, 64815, 64815, 64815, 64815, 64815, 64811, 14000000]],
    [14000000, 0, 36, [64815, 64815, 64815, 64815, 64815, 64815, 64811, 14000000]],
    [14000000, 300, 12, [64815, 64815, 66821, 68894, 71036, 113108, 135269, 18547197]],
    [14000000, 300, 36, [64815, 64815, 64815, 64815, 71451, 111555, 305687, 18628220]],
    [14000000, -500, 12, [64815, 64815, 61472, 58295, 55276, 24572, 16652, 9176664]],
    [14000000, -500, 36, [64815, 64815, 64815, 64815, 54644, 24692, 0, 9284806]],
  ] as const;
  const june = "2035-06";
  for (const [capital, annual, interval, expected] of cases) {
    const plan = calculateDynamicPayout(capital, june, shiftMonth(june, 216), annual, 0, [], { interval });
    assert.deepEqual([...([0, 11, 12, 35, 36, 204].map(i => plan.rows[i].scheduledCents)),
      plan.rows[215].paidCents, Number(plan.totalCents)], [...expected], [capital, annual, interval].join("/"));
    assert.equal(plan.rows[215].balanceCents, 0);
    assert.equal(plan.rows[interval].month, shiftMonth(june, interval));
    assert(plan.rows.every((row, i) => row.balanceCents >= 0 && row.paidCents >= 0
      && (i === 0 || i % interval === 0 || row.scheduledCents === plan.rows[i - 1].scheduledCents)));
    assert.equal(plan.totalCents, plan.rows.reduce((sum, row) => sum + BigInt(row.paidCents), 0n));
  }
  const short = calculateDynamicPayout(6021, june, shiftMonth(june, 37), 300, 0, [], { interval: 36 });
  assert.equal(short.rows[36].month, "2038-06");
  assert.equal(short.rows[36].balanceCents, 0);
});

test("HU02-12–14: selective cents, unknown capital, invalid inputs and the legacy ceiling", () => {
  const basis = [{ kind: "funded", cents: 20000000 }, { kind: "unfunded", cents: 5000000 }] as const;
  for (const [f, u, paid, remaining] of [[0, 0, 0, 25000000], [3000, 0, 6000000, 19000000],
    [0, 10000, 5000000, 20000000], [3000, 10000, 11000000, 14000000]]) {
    const split = splitUnionPayout(25000000, basis, f, u, start);
    assert.deepEqual([split.lumpCents, split.planStartCents], [paid, remaining]);
  }
  const unknown = { kind: "unknown", cents: 10000000 } as const;
  const mixed = splitUnionPayout(25000000, [{ ...basis[0], cents: 10000000 }, basis[1], unknown], 3000, 10000, start);
  assert.deepEqual([mixed.lumpCents, mixed.planStartCents, mixed.retained], [8000000, 17000000,
    [{ kind: "funded", cents: 7000000 }, { kind: "unfunded", cents: 0 }, unknown]]);
  assert.equal(splitUnionPayout(25000000, null, 3000, 10000, start).lumpCents, 0);
  assert.equal(splitUnionPayout(5000000, [basis[1]], 0, 10000, start).planStartCents, 0);
  for (const [f, u] of [[-1, 0], [3001, 0], [1.5, 0], [0, -1], [0, 10001]]) {
    assert.throws(() => splitUnionPayout(25000000, basis, f, u, start));
  }
  assert.throws(() => splitUnionPayout(1, [{ kind: "funded", cents: -1 }, { kind: "unknown", cents: 2 }], 3000, 0, start));
  assert.throws(() => splitUnionPayout(24999999, basis, 0, 0, start));
  assert.throws(() => yearly(25000000, 216, 0, 3001));
});

test("NUTZUNG HOLD-01: only a bound proof inside the plan window affects the payout once", () => {
  const end = shiftMonth(start, 216);
  const proof = { scope: "V1-confirmed-capital-tariff", reference: "Synthetisch",
    cost: { documented:true as const, month:start, cents:1000000, includedInReturn:false } };
  const bound = boundPayoutCost(proof, proof.scope);
  assert.equal(bound, proof);
  assert.equal(boundPayoutCost(proof, ""), null);
  assert.equal(boundPayoutCost(proof, "V2"), null);
  assert.equal(boundPayoutCost(proof, proof.scope + "-new-capital"), null);
  assert.equal(payoutCostForPlan(bound, start, end), proof);
  assert.equal(payoutCostForPlan(bound, shiftMonth(start, 1), end), null);
  assert.equal(payoutCostForPlan({ ...proof, cost:{ ...proof.cost, month:end } }, start, end), null);
  const plan = calculateDynamicPayout(10000000,start,end,0,0,[proof.cost]);
  assert.equal(plan.totalCents,9000000n);
  assert.equal(plan.rows.reduce((sum,row)=>sum+row.costCents,0),1000000);
  const included = calculateDynamicPayout(10000000,start,end,0,0,[{ ...proof.cost, includedInReturn:true }]);
  assert.equal(included.totalCents,10000000n);
  assert(included.rows.every(row=>row.costCents===0));
});

test("NUTZUNG HOLD-02: shared payout return parser preserves equivalent values and rejects open or out-of-range values", () => {
  for (const value of ["−2", "-2", "−2,00", "-2.00", " −2 "]) assert.equal(parsePayoutReturn(value),-200);
  for (const value of ["−2,25","-2.25"]) assert.equal(parsePayoutReturn(value),-225);
  for (const value of ["0","0,00","−0","-0.00"]) assert.equal(parsePayoutReturn(value),0);
  for (const value of ["3,50","3.50"]) assert.equal(parsePayoutReturn(value),350);
  assert.equal(parsePayoutReturn("−10"),-1000);
  assert.equal(parsePayoutReturn("15"),1500);
  for (const value of ["", "−", "-", "15,01", "−10.01", "2,555", "2,","+2"]) assert.throws(()=>parsePayoutReturn(value));
});
