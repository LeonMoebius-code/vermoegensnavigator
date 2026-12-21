import assert from "node:assert/strict";
import { test } from "node:test";
import {
  annuityTaxBps, consumePayoutContributions, differenceTaxBps, incomeTax2026, oneFifthTax2026,
  remainingPensionAllowance, solidarity2026,
} from "../app/domain/retirement/payout-tax";
import { netPayoutYear, taxPayoutEvents, voluntaryContribution, type PayoutEvent, type TaxMethod } from "../app/domain/retirement/payout-net";
import { calculateDynamicPayout, splitUnionPayout } from "../app/domain/retirement/product-payout";
import { netCashEvents, netCashEventsForOrigin, netOrigin } from "../app/presentation/retirement/payout-net-events";
import { deflatorFor, BERLIN_CALENDAR, reservePrice } from "../app/domain/retirement/premium-price";
import { euros, signedOutputCents } from "../app/domain/retirement/model-decimal";

// Statutory reference cases for §32a and §34 EStG 2026. Amounts in euros.
const tariffCases = [
  ['single', 0, 0, 0, 0, 0, false],
  ['single', 12348, 0, 0, 0, 0, false],
  ['single', 12348.99, 0, 0, 0, 0, false],
  ['single', 12349, 0, 0, 0, 0, false],
  ['single', 17799, 0, 1034, 1034, 0, false],
  ['single', 17800, 0, 1035, 1035, 0, false],
  ['single', 20000, 0, 1570, 1570, 0, false],
  ['single', 26000, 0, 3117, 3117, 0, false],
  ['single', 32000, 0, 4787, 4787, 0, false],
  ['single', 46000, 0, 9171, 9171, 0, false],
  ['single', 69878, 0, 18213, 18213, 0, false],
  ['single', 69879, 0, 18213, 18213, 0, false],
  ['single', 277825, 0, 105550, 105550, 0, false],
  ['single', 277826, 0, 105551, 105551, 0, false],
  ['single', 500000, 0, 205529, 205529, 0, false],
  ['single', 20000, 12000, 1570, 4787, 3217, false],
  ['joint', 40000, 12000, 3140, 6234, 3094, false],
  ['single', 20000, 26000, 1570, 9171, 7601, false],
  ['single', 20000, 6000, 1570, 3117, 1547, false],
  ['single', 10000, 3000, 0, 95, 95, false],
  ['single', 0, 12000, 0, 0, 0, false],
  ['joint', 50001, 12001, 5700, 9002, 3302, false],
  ['single', 60000, 12000, 14233, 19104, 4871, false],
  ['single', 20000, 6000, 1570, 3070, 1500, true],
] as const;

test("A53-06/09: all 24 statutory tariff, splitting and §34 reference cases", () => {
  for (const [assessment, income, extra, before, after, delta, exceptional] of tariffCases) {
    const base = incomeTax2026(Math.round(income * 100), assessment);
    const next = exceptional
      ? oneFifthTax2026(income * 100, extra * 100, assessment)
      : incomeTax2026(Math.round((income + extra) * 100), assessment);
    assert.deepEqual([base, next, next - base], [before * 100, after * 100, delta * 100], String(income));
  }
  assert.equal(oneFifthTax2026(-100000, 11000000, "single"), 1010500);
});

function event(grossCents: number, patch: Partial<PayoutEvent> = {}): PayoutEvent {
  return { id: (patch.month ?? "2041-07") + ":" + (patch.kind ?? "regular"), month: "2041-07",
    kind: "regular", grossCents, fundedCents: grossCents, unfundedCents: 0, unfundedValueCents: 0,
    final: false, method: "difference", ...patch };
}

const assumedTax = { kind: "quick", effectiveBps: 2500 } as const;
const tariff = { kind: "tariff", assessment: "single", otherIncomeCents: 2000000, remainingAllowanceCents: 0,
  additionalDeductionsCents: 0, solidarity: "none", churchBps: 0 } as const satisfies TaxMethod;
const ordinaryBasis = { holding: null, contributionCents: null, annuityAge: null };
const kvdr = { kind: "kvdr" } as const;
const priceRows = (events: PayoutEvent[], tax: TaxMethod = assumedTax) =>
  netPayoutYear(taxPayoutEvents(events, ordinaryBasis), { tax, insurance: kvdr, loss: "open" });

test("A53-01/05/12/15/16: explicit zero, unknown origin and insurance, and partial tax results", () => {
  assert.equal(priceRows([event(100000)]).rows[0].netCents, 75000);
  const unknown = priceRows([event(100000, { fundedCents: 70000 })]);
  assert.equal(unknown.rows[0].unknownCents, 30000);
  assert.equal(unknown.rows[0].netCents, null);
  const taxable = taxPayoutEvents([event(100000)], ordinaryBasis);
  assert.equal(netPayoutYear(taxable, { tax: assumedTax, insurance: { kind: "private" }, loss: "open" }).rows[0].netCents, 75000);
  const open = netPayoutYear(taxable, { tax: assumedTax, insurance: { kind: "open" }, loss: "open" }).rows[0];
  assert.deepEqual([open.contribution, open.afterIncomeTax, open.netCents], [null, 75000, null]);
  const invalid = priceRows([event(100000, { fundedCents: 100001 })]);
  assert.equal(invalid.taxableCents, null);
  assert.equal(priceRows([]).rows.length, 0);
});

test("A53-02/03/04: mixed capital, 12/62 and age-fixed annuity yield", () => {
  const capital = event(100000, { fundedCents: 70000, unfundedCents: 30000, unfundedValueCents: 30000, final: true });
  const held = { context: "new", taxStart: "2027-02", birth: "1968-01" } as const;
  const normal = taxPayoutEvents([{ ...capital, month: "2035-09" }], {
    ...ordinaryBasis, contributionCents: 20000, holding: held,
  });
  assert.equal(normal[0].taxableCents, 80000);
  const half = taxPayoutEvents([capital], { ...ordinaryBasis, contributionCents: 20000, holding: held });
  assert.equal(half[0].taxableCents, 75000);
  assert.equal(netPayoutYear(half, { tax: assumedTax, insurance: kvdr, loss: "open" }).rows[0].netCents, 81250);
  const rent = event(100000, { method: "annuity", fundedCents: 0, unfundedCents: 100000 });
  const periods = taxPayoutEvents([rent, { ...rent, month: "2062-01" }], { ...ordinaryBasis, annuityAge: 67 });
  assert.deepEqual(periods.map(row => row.taxableCents), [17000, 17000]);
  assert.deepEqual([65, 66, 67, 68, 96, 97, 121].map(annuityTaxBps), [1800, 1800, 1700, 1600, 200, 100, null]);
});

test("A53-07/08/09/X04: July start, annual tax, closing top-up and ordinary vs qualified capital", () => {
  const months = Array.from({ length: 6 }, (_, index) => event(100000, { month: `2041-${index + 7 < 10 ? "0" : ""}${index + 7}` }));
  const partial = event(2000000, { month: "2041-07", kind: "lump" });
  const year = priceRows([partial, ...months], tariff);
  assert.equal(year.taxableCents, 2600000);
  assert.equal(year.regularTaxCents, 154700);
  assert.equal(year.rows.at(-1)?.additionalTax, 605400);
  assert.equal(year.rows.reduce((sum, row) => sum + row.additionalTax!, 0), 760100);
  const following = priceRows(Array.from({ length: 12 }, () => event(100000)), tariff);
  assert.equal(following.regularTaxCents, 321700);
  const exceptional = priceRows([event(600000, { kind: "settlement" })], tariff);
  assert.equal(exceptional.rows.length, 1);
  assert.equal(exceptional.rows[0].additionalTax, 150000);
  assert.equal(priceRows([event(600000, { kind: "lump" })], tariff).rows[0].additionalTax, 154700);
  assert.equal(priceRows([event(600000, { kind: "settlement" })]).rows[0].additionalTax, 150000);

  const plan = calculateDynamicPayout(200000, "2041-07", "2041-08", 1000, 2000);
  const cashflow = { start: "2041-07", capitalCents: plan.capitalCents, lumpCents: plan.lumpCents,
    plan, annuityCents: null, settlement: false };
  const flow = netCashEvents(cashflow, netOrigin(cashflow, 0).positions, 2041).events;
  assert.deepEqual(flow.map(row => row.kind), ["lump", "regular", "closing"]);
  assert.equal(flow.reduce((sum, row) => sum + row.grossCents, 0), Number(plan.totalCents));
  const merged = priceRows(flow, tariff);
  const total = merged.rows.reduce((sum, row) => sum + row.additionalTax!, 0);
  assert.equal(total, incomeTax2026(2000000 + Number(plan.totalCents), "single") - 157000);
});

test("A53-X01: contribution basis consumed exactly once, including the loss on closing across years", () => {
  assert.deepEqual(consumePayoutContributions(300000, 3000000, 2000000, false),
    { usedCents: 200000, differenceCents: 100000, remainingCents: 1800000 });
  assert.deepEqual(consumePayoutContributions(2700000, 2700000, 1800000, true),
    { usedCents: 1800000, differenceCents: 900000, remainingCents: 0 });
  const first = event(200000, { month: "2037-12", fundedCents: 0, unfundedCents: 200000, unfundedValueCents: 2000000 });
  const last = event(1800000, { month: "2038-01", fundedCents: 0, unfundedCents: 1800000, unfundedValueCents: 1800000, final: true });
  const tax = taxPayoutEvents([first, last], { ...ordinaryBasis, contributionCents: 3000000,
    holding: { taxStart: "2027-01", birth: "1970-01", context: "new" } });
  assert.deepEqual(tax.map(row => [row.usedCents, row.differenceCents, row.remainingCents, row.taxableCents]), [
    [200000, 0, 2800000, 0], [2800000, -1000000, 0, -1000000],
  ]);
  assert.equal(netPayoutYear([tax[1]], { tax: tariff, insurance: kvdr, loss: "open" }).rows[0].netCents, null);
  assert.equal(netPayoutYear(tax, { tax: tariff, insurance: kvdr, loss: "ignore" }).taxableCents, 0);
  assert.equal(netPayoutYear([tax[1]], { tax: tariff, insurance: kvdr, loss: "offset" }).rows[0].additionalTax, -157000);
  assert.equal(consumePayoutContributions(0, 0, 1800000, true), null);
  assert.equal(consumePayoutContributions(10000, null, 20000, false), null);
  assert.equal(consumePayoutContributions(10000, 10001, 20000, true), null);
  assert.deepEqual(consumePayoutContributions(1, 2, 1, false), { usedCents: 0, differenceCents: 1, remainingCents: 1 });
  assert.deepEqual(consumePayoutContributions(1, 1, 1, true), { usedCents: 1, differenceCents: 0, remainingCents: 0 });
});

test("A53-X02: precise and imprecise dates, ongoing qualification and uncertain transfers", () => {
  const held = { taxStart: "2027-07-14", birth: "1977-07-15", context: "new" } as const;
  assert.equal(differenceTaxBps("2039-07-14", held), 10000);
  assert.equal(differenceTaxBps("2039-07-15", held), 5000);
  assert.equal(differenceTaxBps("2039-07", held), null);
  assert.equal(differenceTaxBps("2039-08", held), 5000);
  assert.equal(differenceTaxBps("2039-06", held), 10000);
  assert.equal(differenceTaxBps("2039-07-14", { ...held, taxStart: "2027-06" }), 10000);
  assert.equal(differenceTaxBps("2039-07-15", { ...held, taxStart: "2027-06" }), 5000);
  assert.equal(differenceTaxBps("2039-08", null), null);
  const leap = { ...held, taxStart: "2027-01-01", birth: "1980-02-29" };
  assert.equal(differenceTaxBps("2042-02-28", leap), 10000);
  assert.equal(differenceTaxBps("2042-03-01", leap), 5000);
  assert.equal(differenceTaxBps("2038-12", { ...held, birth: "" }), 10000);
  assert.equal(differenceTaxBps("2039-08", { ...held, taxStart: "2009-01" }), null);
});

test("A53-X03: lump and lifetime annuity, no taxable event at conversion or fictitious end", () => {
  const base = { start: "2041-07", capitalCents: 10000000, lumpCents: 3000000, plan: null, annuityCents: 35000, settlement: false,
    positions: [{ kind: "unfunded", cents: 10000000 }] } as const;
  const { events } = netCashEvents(base, netOrigin(base, null).positions, 2041);
  assert.deepEqual(events.map(row => row.method), ["difference", ...Array(6).fill("annuity")]);
  assert.equal(events[0].unfundedValueCents, 10000000);
  assert.equal(events[0].final, false);
  assert.equal(netCashEvents(base, netOrigin(base, null).positions, 2090).events.filter(row => row.kind === "regular").length, 12);
});

test("A53-13/14: remaining ceiling, minimum contribution and voluntary one-offs", () => {
  const voluntary = { kind: "voluntary", ceilingCents: 581250, minimumCents: 120000, existingCents: 570000,
    relevantBps: 10000, healthBps: 1750, careBps: 250 } as const;
  assert.equal(voluntaryContribution(100000, voluntary), 2250);
  assert.equal(voluntaryContribution(100000, { ...voluntary, existingCents: 581250 }), 0);
  assert.equal(voluntaryContribution(80000, { ...voluntary, existingCents: 50000 }), 2000);
  assert.equal(voluntaryContribution(100000, { ...voluntary, careBps: null }), null);
  assert.equal(voluntaryContribution(-100000, voluntary), null);
  const special = taxPayoutEvents([event(100000, { kind: "lump" })], ordinaryBasis);
  assert.equal(netPayoutYear(special, { tax: assumedTax, insurance: voluntary, loss: "open" }).rows[0].contribution, null);
  assert.equal(netPayoutYear(special, { tax: assumedTax, insurance: voluntary, loss: "open",
    specialContributions: { [special[0].id]: 5500 } }).rows[0].netCents, 69500);
});

test("HU02: voluntary contributions and income tax each use their own basis", () => {
  const insurance = { kind: "voluntary", ceilingCents: 581250, minimumCents: 120000, existingCents: 570000,
    relevantBps: 10000, healthBps: 1750, careBps: 250 } as const;
  const payments = [event(100000, { fundedCents: 70000 }),
    event(8000000, { kind: "lump", fundedCents: 3000000, unfundedCents: 5000000, contributionClosingOpen: true })];
  const openTax = taxPayoutEvents(payments, ordinaryBasis);
  const options = { tax: assumedTax, insurance, loss: "open" } as const;
  const open = netPayoutYear(openTax, { ...options, specialContributions: { [payments[1].id]: 5500 } });
  assert.deepEqual(open.rows.map(row => [row.additionalTax, row.contribution, row.netCents]),
    [[null, 2250, null], [null, 5500, null]]);

  const taxed = taxPayoutEvents([event(100000), event(100000, { kind: "lump" })], ordinaryBasis);
  const openInsurance = netPayoutYear(taxed, { ...options, insurance: { ...insurance, relevantBps: null } });
  assert.deepEqual(openInsurance.rows.map(row => [row.additionalTax, row.contribution, row.netCents]),
    [[25000, null, null], [25000, null, null]]);
});

test("A53-X05: §9a bound per person, explicit deductions, surcharges and unmodeled contexts", () => {
  assert.deepEqual([remainingPensionAllowance(5000, 10200), remainingPensionAllowance(9000, 3000),
    remainingPensionAllowance(100000, 0)], [5000, 3000, 0]);
  assert.deepEqual([2035000, 2100000, 3000000, 5000000].map(value => solidarity2026(value, "single")), [0, 7735, 114835, 275000]);
  assert.equal(solidarity2026(4070000, "joint"), 0);
  const payout = event(1200000);
  const noSurcharges = priceRows([payout], tariff);
  const open = priceRows([payout], { ...tariff, solidarity: "open", churchBps: null });
  assert.equal(noSurcharges.rows[0].netCents, 878300);
  assert.deepEqual([open.rows[0].afterIncomeTax, open.rows[0].netCents], [878300, null]);
  assert.equal(priceRows([payout], { ...tariff, additionalDeductionsCents: 10000 }).rows[0].additionalTax, 318900);
  assert.equal(priceRows([payout], { ...tariff, churchBps: 800 }).rows[0].surcharge, 25736);
  assert.equal(priceRows([payout], { ...tariff, additionalSurchargeCents: 1500 }).rows[0].surcharge, 1500);
  const proofOnly = netPayoutYear(taxPayoutEvents([event(100000), event(900000, { kind: "lump", fundedCents: 0 })], ordinaryBasis),
    { tax: assumedTax, insurance: kvdr, loss: "open", annualTaxableProof: 400000 });
  assert.equal(proofOnly.annual?.taxCents, 100000);
  assert.equal(proofOnly.annualSurcharge, 0);
  assert.ok(proofOnly.rows.every(row => row.additionalTax === null && row.netCents === null));
});

test("A53-18: use the existing deflator after calculating nominal taxes and assign one-offs once", () => {
  const payouts = [event(100000), event(250000, { kind: "closing", month: "2041-12" })];
  const result = priceRows(payouts, tariff);
  const annualTax = result.rows.reduce((sum, row) => sum + (row.additionalTax ?? 0), 0);
  const price = reservePrice({ mode: "automatic" }, BERLIN_CALENDAR, "2041-01-15T12:00:00.000Z", { bps: 200, evidence: { class: "S", version: "test-inflation", source: "Test" } });
  const deflate = deflatorFor(price);
  const real = result.rows.map(row => signedOutputCents(deflate(euros(row.netCents!), row.month), row.month));
  assert.ok(real[0] < result.rows[0].netCents! && real[1] < result.rows[1].netCents!);
  assert.equal(priceRows(payouts, tariff).rows.reduce((sum, row) => sum + row.additionalTax!, 0), annualTax);
});

test("A53 HOLD-01: an event proof cannot replace 1,000 euros of documented funded benefits with zero", () => {
  const rows = taxPayoutEvents([event(100000, { kind: "lump" })], ordinaryBasis);
  const options = { tax: assumedTax, insurance: kvdr, loss: "open" } as const;
  const conflict = netPayoutYear(rows, { ...options, taxableProof: { [rows[0].id]: 0 } });
  assert.deepEqual([conflict.taxableCents, conflict.rows[0].netCents], [null, null]);
  assert.equal(netPayoutYear(rows, options).rows[0].netCents, 75000);
});

test("A53 HOLD-01: evidence of a positive taxable total preserves the loss choice", () => {
  const closing = event(100000, { kind: "closing", fundedCents: 70000, unfundedCents: 30000,
    unfundedValueCents: 30000, final: true });
  const basis = { ...ordinaryBasis, contributionCents: 50000,
    holding: { context: "new", taxStart: "2030-01", birth: "1968-01" } } as const;
  const rows = taxPayoutEvents([closing], basis);
  assert.equal(rows[0].differenceCents, -20000);
  for (const proof of [{ taxableProof: { [closing.id]: 50000 } }, { annualTaxableProof: 50000 }]) {
    const options = { tax: tariff, insurance: kvdr, ...proof };
    const open = netPayoutYear(rows, { ...options, loss: "open" });
    assert.deepEqual([open.taxableCents, open.rows[0].additionalTax, open.annual], [null, null, null]);
    const ignored = netPayoutYear(rows, { ...options, loss: "ignore" });
    const offset = netPayoutYear(rows, { ...options, loss: "offset" });
    assert.equal(ignored.taxableCents, 70000);
    assert.equal(ignored.annual?.taxCents ?? ignored.rows[0].additionalTax, 17400);
    assert.equal(offset.taxableCents, 50000);
    assert.equal(offset.annual?.taxCents ?? offset.rows[0].additionalTax, 12400);
    assert.equal(netPayoutYear(rows, { ...options, tax: assumedTax, loss: "offset" }).taxableCents, null);
    const noHolding = taxPayoutEvents([closing], { ...basis, holding: null });
    assert.equal(netPayoutYear(noHolding, { ...options, loss: "ignore" }).taxableCents, 70000);
    assert.equal(netPayoutYear(noHolding, { ...options, loss: "offset" }).taxableCents, null);
  }
});

test("A53 HOLD-01: annual and running totals preserve documented portions and fill genuinely open portions", () => {
  const first = event(100000);
  const second = event(100000, { month: "2041-08", documentedFundedCents: 0, documentedUnfundedCents: 0 });
  const rows = taxPayoutEvents([first, second], ordinaryBasis);
  const options = { tax: assumedTax, insurance: kvdr, loss: "open" } as const;
  for (const proof of [{ taxableProof: { regular: 90000 } }, { annualTaxableProof: 90000 }]) {
    const result = netPayoutYear(rows, { ...options, ...proof });
    assert.equal(result.taxableCents, null);
    assert.equal(result.proofConflict, true);
  }
  const reconciled = netPayoutYear(rows, { ...options, taxableProof: { regular: 125000 } });
  assert.equal(reconciled.taxableCents, 125000);
  assert.deepEqual(reconciled.rows.map(row => row.additionalTax), [25000, 6250]);
  const zero = netPayoutYear(rows, { ...options, taxableProof: { [second.id]: 0 } });
  assert.deepEqual(zero.rows.map(row => row.netCents), [75000, 100000]);
  const missing = taxPayoutEvents([first, event(100000, { kind: "closing", fundedCents: 70000, unfundedCents: 30000,
    unfundedValueCents: 30000, final: true })], ordinaryBasis);
  assert.equal(netPayoutYear(missing, { ...options, annualTaxableProof: 180000 }).annual, null);
});

test("A53 HOLD-01 follow-up A: the funded and unfunded annuity amounts jointly fix both proof limits", () => {
  const rent = event(100000, { method: "annuity", fundedCents: 70000, unfundedCents: 30000 });
  const rows = taxPayoutEvents([rent], { ...ordinaryBasis, annuityAge: 67 });
  const options = { tax: assumedTax, insurance: { kind: "private" }, loss: "open" } as const;
  assert.equal(netPayoutYear(rows, options).rows[0].netCents, 81225);
  for (const proof of [
    (value: number) => ({ taxableProof: { [rent.id]: value } }),
    (value: number) => ({ taxableProof: { regular: value } }),
    (value: number) => ({ annualTaxableProof: value }),
  ]) {
    for (const value of [70000, 75099, 75101, 100000]) {
      const result = netPayoutYear(rows, { ...options, ...proof(value) });
      assert.equal(result.taxableCents, null, String(value));
      assert.equal(result.proofConflict, true);
    }
    const result = netPayoutYear(rows, { ...options, ...proof(75100) });
    assert.equal(result.taxableCents, 75100);
    assert.equal(result.annual?.taxCents ?? result.rows[0].additionalTax, 18775);
  }
});

test("A53 HOLD-01 follow-up B: only genuinely unknown origin can supplement an annuity", () => {
  const rent = event(100000, { method: "annuity", fundedCents: 70000, unfundedCents: 20000 });
  const assumption = { ...rent, fundedCents: 80000, documentedFundedCents: 70000, documentedUnfundedCents: 20000 };
  const options = { tax: assumedTax, insurance: kvdr, loss: "open" } as const;
  for (const payment of [rent, assumption]) {
    const rows = taxPayoutEvents([payment], { ...ordinaryBasis, annuityAge: 67 });
    for (const [proof, expected] of [[70000, null], [73399, null], [73400, 73400],
      [80000, 80000], [83400, 83400], [83401, null], [100000, null]] as const) {
      const result = netPayoutYear(rows, { ...options, taxableProof: { regular: proof } });
      assert.equal(result.taxableCents, expected, String(proof));
    }
  }
  const fullyKnown = { ...rent, fundedCents: 70000, unfundedCents: 30000 };
  const second = { ...rent, id: "2041-08:regular", month: "2041-08" };
  const mixedMonths = taxPayoutEvents([fullyKnown, second], { ...ordinaryBasis, annuityAge: 67 });
  const result = netPayoutYear(mixedMonths, { ...options, taxableProof: { regular: 155100 } });
  assert.deepEqual(result.rows.map(row => row.additionalTax), [18775, 20000]);
  const ageOpen = taxPayoutEvents([rent], ordinaryBasis);
  for (const [proof, expected] of [[70199, null], [80000, 80000], [91801, null]] as const) {
    assert.equal(netPayoutYear(ageOpen, { ...options, taxableProof: { regular: proof } }).taxableCents, expected);
  }
});

test("A53 HOLD-01 follow-up C: known capital gains, half inclusion and contribution returns limit proof", () => {
  const first = event(100000, { kind: "lump", fundedCents: 70000, unfundedCents: 20000, unfundedValueCents: 60000 });
  const regular = event(100000, { fundedCents: 70000, unfundedCents: 30000, unfundedValueCents: 40000 });
  const last = event(120000, { kind: "closing", fundedCents: 110000, unfundedCents: 10000, unfundedValueCents: 10000, final: true });
  const basis = { ...ordinaryBasis, contributionCents: 45000,
    holding: { taxStart: "2027-01", birth: "1968-01", context: "new" } } as const;
  const rows = taxPayoutEvents([first, regular, last], basis);
  assert.deepEqual(rows.map(row => [row.usedCents, row.remainingCents, row.differenceCents]), [
    [15000, 30000, 5000], [22500, 7500, 7500], [7500, 0, 2500],
  ]);
  const options = { tax: assumedTax, insurance: kvdr, loss: "open" } as const;
  assert.equal(netPayoutYear(rows, { ...options, taxableProof: { [first.id]: 80000 } }).taxableCents, 265000);
  for (const value of [70000, 82501, 100000]) {
    assert.equal(netPayoutYear(rows, { ...options, taxableProof: { [first.id]: value } }).taxableCents, null);
  }
  const yearly = netPayoutYear(rows, { ...options, annualTaxableProof: 265000 });
  assert.equal(yearly.annual?.taxCents, 66250);
  assert.ok(yearly.rows.every(row => row.additionalTax === null));
  assert.equal(netPayoutYear(rows, { ...options, annualTaxableProof: 267501 }).annual, null);
  assert.equal(netPayoutYear(rows, { ...options, taxableProof: { regular: 77500, [first.id]: 80000 } }).taxableCents, null);

  const capital = event(100000, { kind: "closing", fundedCents: 70000, unfundedCents: 30000, unfundedValueCents: 30000, final: true });
  for (const [contributionCents, taxStart, expected] of [
    [20000, "2027-01", 75000], [20000, "2035-01", 80000], [30000, "2027-01", 70000],
  ] as const) {
    const closing = taxPayoutEvents([capital], { ...basis, contributionCents, holding: { ...basis.holding, taxStart } });
    for (const offset of [-1, 0, 1]) {
      assert.equal(netPayoutYear(closing, { ...options, taxableProof: { [capital.id]: expected + offset } }).taxableCents,
        offset === 0 ? expected : null);
    }
  }
  const contributionsOpen = taxPayoutEvents([regular], { ...basis, contributionCents: null });
  assert.equal(netPayoutYear(contributionsOpen, { ...options, taxableProof: { regular: 85000 } }).taxableCents, 85000);
  assert.equal(netPayoutYear(contributionsOpen, { ...options, taxableProof: { regular: 85001 } }).taxableCents, null);
});

test("A53 HOLD-01 follow-up C: an annual total with an independent taxable loss still needs an explicit loss choice", () => {
  const rent = event(100000, { method: "annuity", fundedCents: 70000, unfundedCents: 30000 });
  const lump = event(40000, { kind: "lump", fundedCents: 0 });
  const closing = event(100000, { kind: "closing", fundedCents: 70000, unfundedCents: 30000,
    unfundedValueCents: 30000, final: true });
  const rows = taxPayoutEvents([lump, rent, closing], { contributionCents: 50000, annuityAge: 67,
    holding: { taxStart: "2035-01", birth: "1968-01", context: "new" } });
  const options = { tax: tariff, insurance: kvdr };
  assert.equal(netPayoutYear(rows, { ...options, annualTaxableProof: 140100, loss: "open" }).annual, null);
  assert.equal(netPayoutYear(rows, { ...options, annualTaxableProof: 140100, loss: "ignore" }).taxableCents, 160100);
  const accepted = netPayoutYear(rows, { ...options, annualTaxableProof: 140100, loss: "offset" });
  assert.equal(accepted.taxableCents, 140100);
  assert.ok(accepted.rows.every(row => row.additionalTax === null));
  for (const value of [125099, 165101]) {
    assert.equal(netPayoutYear(rows, { ...options, annualTaxableProof: value, loss: "offset" }).annual, null);
  }

  const assumedClosing = { ...closing, documentedFundedCents: 70000, documentedUnfundedCents: 20000,
    documentedUnfundedValueCents: 20000 };
  const assumed = taxPayoutEvents([assumedClosing], { contributionCents: 25000, annuityAge: null,
    holding: { taxStart: "2035-01", birth: "1968-01", context: "new" } });
  assert.equal(netPayoutYear(assumed, { ...options, annualTaxableProof: 75000, loss: "open" }).annual, null);
  assert.equal(netPayoutYear(assumed, { ...options, annualTaxableProof: 75000, loss: "ignore" }).taxableCents, 80000);
  assert.equal(netPayoutYear(assumed, { ...options, annualTaxableProof: 75000, loss: "offset" }).taxableCents, 75000);
});

test("HU02-15–17: selective lump attribution and documented final accounts carry through A5.3 once", () => {
  const start = "2041-07";
  const capitalCents = 25000000;
  const positions = [{ kind: "funded", cents: 20000000 }, { kind: "unfunded", cents: 5000000 }] as const;
  const selective = splitUnionPayout(capitalCents, positions, 3000, 10000, start);
  const plan = calculateDynamicPayout(capitalCents, start, "2059-07", 0, 0, [], { interval: 36, selective });
  const cashflow = { start, capitalCents, lumpCents: selective.lumpCents, positions, selective, plan,
    annuityCents: null, settlement: false };
  const withoutProof = netCashEvents(cashflow, positions, 2041);
  const withProof = netCashEvents(cashflow, positions, 2041, true);
  const [unresolved, ...rows] = withoutProof.events;
  assert.equal(withoutProof.events.filter(row => row.kind === "lump").length, 1);
  assert.equal(withoutProof.events.reduce((sum, row) => sum + BigInt(row.grossCents), 0n), plan.totalCents);
  assert.deepEqual([unresolved.fundedCents, unresolved.unfundedCents, unresolved.final], [6000000, 5000000, false]);
  assert(rows.every(row => row.unfundedCents === 0 && row.fundedCents === row.grossCents));
  const options = { tax: assumedTax, insurance: { kind: "private" }, loss: "open" } as const;
  const holding = { context: "new", taxStart: "2027-01-02", birth: "1974-01-02" } as const;
  const taxBasis = { holding, annuityAge: null, contributionCents: 4000000 };
  const open = taxPayoutEvents([unresolved], taxBasis);
  assert.equal(open[0].taxableCents, null);
  assert.equal(netPayoutYear(open, { ...options, taxableProof: { [unresolved.id]: 6500000 } }).taxableCents, null);
  const [lump] = withProof.events;
  assert.equal(lump.final, true);
  const half = netPayoutYear(taxPayoutEvents([lump], taxBasis), options);
  assert.equal(half.taxableCents, 6500000);
  assert.equal(half.rows[0].additionalTax, 1625000);
  assert.equal(half.rows[0].netCents, 9375000);
  const full = netPayoutYear(taxPayoutEvents([lump], { ...taxBasis, holding: { ...holding, taxStart: "2035-01" } }), options);
  assert.equal(full.taxableCents, 7000000);
  assert.equal(full.rows[0].additionalTax, 1750000);
  assert.equal(taxPayoutEvents([lump], { ...taxBasis, contributionCents: null })[0].taxableCents, null);

  const lossBasis = { ...taxBasis, contributionCents: 6000000 };
  assert.equal(taxPayoutEvents([unresolved], lossBasis)[0].differenceCents, null);
  assert.equal(taxPayoutEvents([lump], lossBasis)[0].differenceCents, -1000000);
  const lossOpen = netPayoutYear(taxPayoutEvents([lump], lossBasis), options);
  assert.equal(lossOpen.rows[0].netCents, null);
  assert.equal(netPayoutYear(taxPayoutEvents([lump], lossBasis), { ...options, loss: "ignore" }).taxableCents, 6000000);

  const only = splitUnionPayout(5000000, [positions[1]], 0, 10000, start);
  const onlyCashflow = { ...cashflow, capitalCents: 5000000, lumpCents: 5000000, selective: only, plan: null };
  const [onlyEvent] = netCashEvents(onlyCashflow, [positions[1]], 2041).events;
  assert.equal(onlyEvent.grossCents, 5000000);
  assert.equal(onlyEvent.final, false);
});

test("HU02 HOLD-01: an estimated unfunded share has no contribution basis from another pool", () => {
  const start = "2041-01", capitalCents = 25000000;
  const positions = [{ kind: "funded", cents: 10000000 }, { kind: "unfunded", cents: 5000000 },
    { kind: "unknown", cents: 10000000 }] as const;
  const selective = splitUnionPayout(capitalCents, positions, 3000, 10000, start);
  assert.deepEqual([selective.lumpCents, selective.planStartCents], [8000000, 17000000]);
  const plan = calculateDynamicPayout(capitalCents, start, "2059-01", 0, 0, [], { interval: 12, selective });
  const cashflow = { start, capitalCents, lumpCents: selective.lumpCents, positions, selective, plan,
    annuityCents: null, settlement: false };
  const holding = { context: "new", taxStart: "2027-01-02", birth: "1974-01-02" } as const;
  const estimate = (share: number | null, confirmedClosing: boolean, contributionCents = 4000000) => {
    const { events } = netCashEventsForOrigin(cashflow, netOrigin(cashflow, share), share, 2041, confirmedClosing);
    assert.equal(events.filter(row => row.kind === "lump").length, 1);
    assert.equal(events.reduce((total, row) => total + BigInt(row.grossCents), 0n), plan.totalCents);
    return taxPayoutEvents(events, { holding, annuityAge: null, contributionCents });
  };
  const insurance = { kind: "voluntary", ceilingCents: 581250, minimumCents: 120000, existingCents: 570000,
    relevantBps: 10000, healthBps: 1750, careBps: 250 } as const;
  const year = (rows: ReturnType<typeof estimate>) => rows.filter(row => row.month.startsWith("2041-"));
  const options = { tax: assumedTax, insurance, loss: "open", specialContributions: { [start + ":lump"]: 5500 } } as const;
  assert.equal(estimate(10000, false)[0].differenceCents, null);
  for (const share of [null, 5000, 10000]) {
    const [lump, ...regular] = estimate(share, true);
    assert.deepEqual([lump.fundedCents, lump.unfundedCents, lump.usedCents, lump.differenceCents, lump.taxableCents],
      [3000000, 5000000, 4000000, 1000000, 3500000]);
    assert(regular.every(row => row.unfundedCents === 0 && row.unknownCents > 0 && row.usedCents === null
      && row.differenceCents === null && row.taxableCents === null));
    const rows = year([lump, ...regular]);
    const net = netPayoutYear(rows, options);
    assert.equal(net.taxableCents, null);
    assert(net.rows.every(row => row.netCents === null && row.additionalTax === null
      && row.contribution === (row.kind === "regular" ? 2250 : 5500)));
    assert.equal(netPayoutYear(rows, { ...options, taxableProof: { [lump.id]: 3400000 } }).proofConflict, true);
    const proven = netPayoutYear(rows, { ...options, annualTaxableProof: 4000000 });
    assert.equal(proven.annual?.taxCents, 1000000);
  }
  const funded = netPayoutYear(year(estimate(0, true)), options);
  assert.equal(funded.taxableCents, 4444448);
  assert.equal(funded.rows.at(-1)?.netCents, 7119500);
  const lossRows = year(estimate(10000, true, 6000000));
  assert.equal(lossRows[0].differenceCents, -1000000);
  assert.equal(netPayoutYear(lossRows, options).taxableCents, null);
  assert.equal(netPayoutYear(lossRows, { ...options, loss: "ignore" }).taxableCents, null);
});
