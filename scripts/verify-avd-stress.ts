import { test } from "node:test";
import assert from "node:assert/strict";
import { monthIndex, valuationMonths, type Timeline } from "../app/domain/retirement/premium-calendar";
import { portfolioRows, type StressEvent } from "../app/domain/retirement/premium-portfolio";
import { euros, outputCents } from "../app/domain/retirement/model-decimal";
import { calculateStressPair, calculateCurve, type CurveRequest, type SavingsInputs } from "../app/domain/retirement/premium-series";
import type { Cashflow } from "../app/domain/retirement/premium-contract";
import { COMFORT_60, COMFORT_100, PRODUCT_IDS, publicScenarioProduct, scenarioPortfolio, scenarioReturns, STRESS_EVIDENCE as evidence,
  withoutLifecycle, type StressProfile } from "../app/domain/retirement/stress-profiles";
import { createPremiumSession, PUBLIC_MODEL_RIGHTS } from "../app/domain/retirement/premium-session";
import { BERLIN_CALENDAR, DEFAULT_INFLATION, reservePrice } from "../app/domain/retirement/premium-price";
import { lossBps, projectStress, stressCalendar } from "../app/presentation/retirement/stress-development";
import { readFundingEvidence } from "../app/domain/retirement/premium-funding-input";
import { DEFAULT_CAPITAL_TERMS, projectCapitalDevelopment } from "../app/presentation/retirement/capital-development";
import { emptyCustomerPlan } from "../app/presentation/retirement/customer-plan-adapter";
import { importBoundFunding, hypothesisBinding } from "../app/presentation/retirement/premium-plan-adapter";
import { DEFAULT_TIMELINE_DRAFT } from "../app/presentation/retirement/premium-timeline";
import { confirmedTransfer, evidenceB, evidenceS, fundingFile, personYear } from "../tests/browser/avd-r88-fixtures";
import { record, reseal, syntheticCatalog } from "../tests/browser/avd-catalog-fixture";
import { reference } from "../app/domain/retirement/identity-contract";
import { modelCatalog } from "../app/domain/retirement/model-catalog";

const zero = { equity: 0, bond: 0, cash: 0, commodity: 0, secured_assets: 0 };
const rates = (equity = 0, bond = 0, secured_assets = 0) => ({ ...scenarioReturns(null, equity, bond),
  annualBps: { ...zero, equity, bond, secured_assets } });
const time = (valuationStart = "2027-01", valuationEnd = "2027-12", payout = "2028-01"): Timeline =>
  ({ valuationStart, valuationEnd, contributions: { kind: "holdings_only" }, finalFundingYear: null,
    payoutStart: { month: payout, evidence: "S", version: payout } });
const pay = (month: string, cents: number): Cashflow =>
  ({ id: month, month, cents, kind: "special", contractId: null, amountEvidence: evidence });
const savings = (timeline: Timeline, openingCents: number, own: readonly Cashflow[] = []): SavingsInputs =>
  ({ caseId: "A4.2 test", openingVersion: "1", openingCents, timeline, own, profiles: [], funding: null });
const shock = (month: string, loss = 4000): StressEvent => ({ id: "once", month, lossBps: loss, evidence });

function request(inputs: SavingsInputs, strategy: StressProfile, stress: StressEvent, returns = rates()): CurveRequest {
  return { id: "A4.2", scenarioVersion: "1", returnEvidence: evidence, perspective: "OHNE_ZULAGEN",
    contractId: null, valueBasis: "nominal", model: { mode: "SCENARIO_PORTFOLIO",
      ...scenarioPortfolio(strategy, inputs.timeline.valuationStart), returns, stress } };
}
function computed(result: ReturnType<typeof calculateCurve>) {
  assert.equal(result.status, "computed", result.status === "O" ? result.reason : undefined);
  return result.value;
}
function pair(inputs: SavingsInputs, strategy: StressProfile, event: StressEvent, returns = rates()) {
  const values = calculateStressPair(inputs, request(inputs, strategy, event, returns), null, null);
  const base = computed(values.base), stress = computed(values.stress);
  return { base, stress, event: stress.rows.find(row => row.month === event.month)?.portfolio?.event, difference: values.endDifferenceCents };
}

test("A4.2 S01–S07: isolated market loss, zero capital and drifting exposure", () => {
  for (const [equity, drop, loss, remainder] of [[100, 4000, 4000000, 6000000], [60, 4000, 2400000, 7600000],
    [0, 4000, 0, 10000000], [30, 10000, 3000000, 7000000], [30, 0, 0, 10000000]]) {
    const result = pair(savings(time(), 10000000), { kind: "custom", equity }, shock("2027-01", drop));
    assert.equal(result.event?.lossCents, loss);
    assert.equal(result.event?.afterCents, remainder);
    if (!drop) assert.deepEqual(result.base.rows.map(row => row.balance), result.stress.rows.map(row => row.balance));
  }
  const empty = pair(savings(time(), 0), { kind: "equity" }, shock("2027-01")).event!;
  assert.equal(empty.lossCents, 0);
  assert.equal(empty.beforeEquity, null);
  assert.equal(empty.lossShare, null);
  const drift = pair(savings(time(), 10000000), { kind: "balanced" }, shock("2027-01"), rates(600, 250)).event!;
  assert.equal(drift.beforeCents, 10037445);
  assert.equal(drift.exposedCents, 6029205);
  assert.equal(drift.lossCents, 2411682);
  assert.equal(drift.afterCents, 7625763);
  assert.equal(drift.beforeEquity?.toFixed(4), "60.0671");
});

test("A4.2 S08 and S18: common month-end payments and net compounding", () => {
  const dates = time();
  const inputs = savings(dates, 10000000, valuationMonths(dates).map(month => pay(month, 15000)));
  const result = pair(inputs, { kind: "equity" }, shock("2027-06"), rates(600));
  assert.equal(result.event?.beforeCents, 10371732);
  assert.equal(result.event?.lossCents, 4148693);
  assert.equal(result.event?.afterCents, 6223039);
  assert.deepEqual(result.base.end, { status: "computed", cents: 10784898 });
  assert.deepEqual(result.stress.end, { status: "computed", cents: 6513557 });
  assert.equal(result.difference, 4271341);
  assert.deepEqual(result.base.ownPaymentEvents, result.stress.ownPaymentEvents);
  assert.deepEqual(pair(savings(dates, 10000000), { kind: "equity" }, shock("2027-01", 0), rates(600)).base.end,
    { status: "computed", cents: 10600000 });
});

test("A4.2 S09–S15: calendar-anchored HU-03, monthly end actions and individual deviation", () => {
  const s: StressProfile = { kind: "basis", before: 100 };
  const b = (dates: Timeline, month: string, scenario: StressProfile = s) =>
    pair(savings(dates, 40000000), scenario, shock(month));
  const dates = time("2026-01", "2031-12", "2032-01");
  for (const [month, target] of [["2026-12", 100], ["2027-01", 50], ["2027-02", 49.4444], ["2028-07", 40],
    ["2029-12", 30.5556], ["2030-01", 30], ["2030-02", 30], ["2031-12", 30]] as const) {
    const result = b(dates, month);
    assert.equal(result.event?.beforeEquity?.toFixed(4), target.toFixed(4));
    const i = monthIndex(month) - monthIndex(dates.valuationStart);
    const expectedEnd = month >= "2027-01" && month < "2030-01" ? Math.max(30, target - 20 / 36) : target;
    assert.ok(Math.abs((result.stress.rows[i].portfolio?.equityShare ?? 0) - expectedEnd) < 0.0001);
  }
  assert.equal(b(dates, "2027-01", withoutLifecycle(s)!).event?.beforeEquity, 100);
  assert.equal(b(time("2026-01", "2033-12", "2034-01"), "2029-01").event?.beforeEquity, 50);
  const late = b(time("2031-02", "2031-12", "2032-01"), "2031-02");
  assert.equal(late.event?.beforeEquity?.toFixed(4), "30.0000");
  assert.equal(late.base.rows[0].month, "2031-02");
  const calendar = stressCalendar({ ...dates, contributions: { kind: "regular", first: "2026-01", last: "2028-12" } }, "2034-01");
  assert.equal(calendar.defaultMonth, "2029-01");
  assert.equal(calendar.months.at(-1), "2033-12");
  assert.equal(calendar.dates.contributions.kind === "regular" && calendar.dates.contributions.last, "2028-12");
  assert.equal(stressCalendar(time(), "").defaultMonth, "2027-06");
});

test("A4.2 S16–S17: split inflows, immediate versus closing exposure and fund-only rebalance", () => {
  const dates = time("2027-01", "2027-02", "2027-03");
  const months = valuationMonths(dates);
  const strategy = (weights: typeof COMFORT_100) => scenarioPortfolio({ kind: "ruv-garantie-80", weights, securedOpening: 80 }, months[0]).profile;
  const payments = new Map(months.map(month => [month, [pay(month, 15000)]]));
  const calculate = (returns: ReturnType<typeof rates>, stress: StressEvent | null) => {
    const result = portfolioRows({ months, timeline: dates, profile: strategy(COMFORT_100), opening: 0n,
      returns, stress, payments, costs: { mode: "gross" }, cashflowOrders: [] }).at(-1)!.outcome;
    assert.equal(result.status, "computed");
    return result;
  };
  const noCrash = calculate(rates(), null), crash = calculate(rates(), shock("2027-02"));
  assert.deepEqual(noCrash.positionCents.slice(0, 2), [24000, 6000]);
  assert.deepEqual(crash.positionCents.slice(0, 2), [24000, 4800]);
  assert.equal(crash.stress?.lossCents, 1200);
  assert.equal(crash.stressValuation?.beforeEquity, 20);
  assert.equal(crash.stressValuation?.afterEquity?.toFixed(2), "13.04");
  assert.equal(crash.equityShare?.toFixed(2), "16.67");
  assert.equal(outputCents(crash.total, "end"), 28800);
  const ranked = calculate(rates(600, 0, 250), shock("2027-02"));
  assert.equal(ranked.stress?.postMarketCents, 15039);
  assert.equal(ranked.stress?.lossCents, 1206);
  assert.deepEqual(ranked.positionCents.slice(0, 2), [24025, 4809]);
  assert.equal(outputCents(ranked.total, "end"), 28833);
  const year = time(), times = valuationMonths(year);
  const real = portfolioRows({ months: times, timeline: year, profile: strategy(COMFORT_60), opening: euros(10000000),
    returns: rates(), stress: shock("2027-12"), payments: new Map(), costs: { mode: "gross" }, cashflowOrders: [] }).at(-1)!.outcome;
  assert.equal(real.status, "computed");
  assert.deepEqual(real.positionCents.slice(0, 3), [8000000, 912000, 608000]);
});

test("A4.2 S19–S24: cost contracts, missing exposure, no guarantee floor and invalid event", () => {
  const inputs = savings(time(), 10000000);
  const standard = pair(inputs, { kind: "ruv-standard", equity: 100, caps: false }, shock("2027-05", 0), rates(600));
  assert.deepEqual(standard.base.end, { status: "computed", cents: 10522620 });
  const a = syntheticCatalog();
  const testCost = record(a, "synthetic-cost-1", "parameter");
  Object.assign(testCost.data, { value: { ...testCost.data.value, value: .0073 } });
  reseal(a);
  const product = reference(record(a, "synthetic-product-1", "product")), tariff = reference(record(a, "synthetic-tariff-1", "tariff"));
  const m1: CurveRequest = { ...request(inputs, { kind: "equity" }, shock("2027-06")), model: {
    mode: "M1", annualBps: 600, product: { product, tariff },
    cost: { mode: "K1", cost: reference(record(a, "synthetic-k1-m1-1", "cost")), scenario: null },
  } };
  assert.deepEqual(computed(calculateCurve(inputs, m1, null, modelCatalog(a, "internal"))).end, { status: "computed", cents: 10527000 });
  const command = request(inputs, { kind: "equity" }, shock("2027-01"));
  assert.equal(command.model.mode, "SCENARIO_PORTFOLIO");
  const profile = { ...command.model.profile, positions: command.model.profile.positions.map(item => ({ ...item, exposure: [] })) };
  const missing = computed(calculateCurve(inputs, { ...command, model: { ...command.model, profile } }, null, null));
  assert.equal(missing.end.status === "O" && missing.end.reason, "EXPOSURE_OPEN");
  const pro = pair(inputs, { kind: "pro", stabilizedEquity: 100 }, shock("2027-01", 9000));
  const guarantee = pair(inputs, { kind: "garantie", equity: 100 }, shock("2027-01", 9000));
  assert.equal(pro.event?.afterCents, 1000000);
  assert.equal(guarantee.stress.rows[0].balance.status === "computed" && guarantee.stress.rows[0].balance.cents < 1000000, true);
  for (const event of [shock("2028-01"), shock("2027-01", 10001)]) {
    const invalid = calculateStressPair(inputs, request(inputs, { kind: "equity" }, event), null, null);
    assert.equal(invalid.stress.status === "O" && invalid.stress.reason, "INVALID_STRESS_EVENT");
    assert.equal(invalid.endDifferenceCents, null);
  }
  assert.throws(() => lossBps("-100,01"), /STRESS_LOSS_INVALID/);
});

test("A4.2 S27–S28: price basis keeps exposure and single-event identity; scenario cannot enter document session", () => {
  const inputs = savings(time(), 10000000);
  const command = request(inputs, { kind: "equity" }, shock("2027-06"), rates(600));
  const price = reservePrice({ mode: "automatic" }, BERLIN_CALENDAR, "2026-12-07T10:00:00.000Z", DEFAULT_INFLATION);
  const nominal = computed(calculateStressPair(inputs, command, null, null).stress);
  const real = computed(calculateStressPair(inputs, { ...command, valueBasis: "real" }, price, null).stress);
  const e = real.rows[5].portfolio?.event;
  assert.equal(e?.beforeEquity, nominal.rows[5].portfolio?.event?.beforeEquity);
  assert.equal(e?.lossShare?.toFixed(4), "40.0000");
  assert.equal(e?.lossCents, Math.round(nominal.rows[5].portfolio!.event!.lossCents / 1.02 ** .5));
  assert.deepEqual(real.rows.filter(row => row.portfolio?.event).map(row => row.month), ["2027-06"]);
  const store = createPremiumSession({ rights: PUBLIC_MODEL_RIGHTS });
  const edit = store.edit(inputs.caseId, "one", null, () => ({ caseRevision: "one", savings: inputs, curves: [command],
    price: { mode: "automatic" }, inflation: DEFAULT_INFLATION }));
  assert.equal(edit.issue?.reason, "COMPARISON_CONTEXT_OPEN");
  assert.equal(store.reserve(), null);
});

test("A4.2 R+V caps preserve a lower allocation; six public scenarios bind approved project costs", () => {
  const dates = time("2027-01", "2032-12", "2033-01");
  const inputs = savings(dates, 10000000);
  for (const [month, limit] of [["2027-12", 90], ["2028-01", 50], ["2030-12", 50], ["2031-01", 30]] as const) {
    assert.equal(pair(inputs, { kind: "ruv-standard", equity: 90, caps: true }, shock(month)).event?.beforeEquity?.toFixed(4), limit.toFixed(4));
    assert.equal(pair(inputs, { kind: "ruv-standard", equity: 20, caps: true }, shock(month)).event?.beforeEquity?.toFixed(4), "20.0000");
  }
  assert.deepEqual(PRODUCT_IDS.map(id => Math.round(publicScenarioProduct(id).costBps)), [65, 150, 150, 73, 107, 119]);
  assert.deepEqual(PRODUCT_IDS.map(id => publicScenarioProduct(id).guaranteeRate), [null, null, 1, null, null, .8]);
});

test("A4.2 HOLD-01: recorded special payment enters both paths at its actual month and only within the model", () => {
  const draft = emptyCustomerPlan();
  const plan = { ...draft, capital: { ...draft.capital, start: "2027-01", end: "2029-12", monthly: "0" } };
  const timeline: Timeline = { valuationStart: "2027-01", valuationEnd: "2029-12", paymentMode: "dated",
    contributions: { kind: "regular", first: "2027-01", last: "2029-12" }, finalFundingYear: null, payoutStart: null };
  const original = personYear({ children: [], contracts: [{ id: "V1", ownCents: 120000, eligibility: evidenceB }],
    allocations: [{ component: "base", contractId: "V1", childId: null, cents: 39000, evidence: evidenceB }] });
  const special = personYear({ ...original, year: 2031, allocations: [], contracts: [{ id: "V1", ownCents: 70000, eligibility: evidenceB }] });
  const border = personYear({ ...original, year: 2034, allocations: [], contracts: [{ id: "V1", ownCents: 20000, eligibility: evidenceB }] });
  const excluded = personYear({ ...original, year: 2035, allocations: [], contracts: [{ id: "V1", ownCents: 90000, eligibility: evidenceB }] });
  const grant = confirmedTransfer(original, 39000, "V1", "2031-02");
  const dossier = fundingFile([original, special, border, excluded], [grant]);
  const records = dossier.ownPayments.map((item, index) => ({ ...item, month: ["2027-01", "2031-02", "2034-12", "2035-01"][index],
    kind: index === 0 ? "regular" : "special", amountEvidence: index === 0 ? evidenceS : evidenceB }));
  const withEvidence = (ownPayments: typeof records) => importBoundFunding(plan, DEFAULT_TIMELINE_DRAFT,
    readFundingEvidence({ ...dossier, ownPayments }), null);
  const binding = withEvidence(records);
  const run = (explicitPayout: string, crashMonth: string, fundingEvidence = binding) =>
    projectStress({ plan, caseId: "HOLD-01", terms: { ...DEFAULT_CAPITAL_TERMS, netReturn: "0" }, timeline,
      explicitPayout, selection: null, fundingEvidence, fundingOpen: false, scenario: { kind: "equity" },
      defensiveReturn: "0", crashMonth, marketLoss: "-40", compare: false, existingContract: true, now: "2026-12-08T10:00:00.000Z" });
  const checkLong = () => {
    const result = run("2035-01", "2031-02");
    assert.equal(result.status, "computed");
    for (const [curve, after, end] of [[result.base, 229000, 249000], [result.stressed, 181000, 201000]] as const) {
      const ordered = [...curve.ownPaymentEvents].sort((a, b) => a.month.localeCompare(b.month));
      assert.deepEqual(ordered.map(e => [e.id, e.month, e.kind, e.cents]), [
        ["P-V1-2027", "2027-01", "regular", 120000], ["P-V1-2031", "2031-02", "special", 70000],
        ["P-V1-2034", "2034-12", "special", 20000],
      ]);
      assert.deepEqual(curve.grantEvents.map(e => [e.id, e.month, e.cents]), [[grant.id, "2031-02", 39000]]);
      const feb = curve.rows.find(row => row.month === "2031-02");
      assert.deepEqual(feb?.balance, { status: "computed", cents: after });
      assert.deepEqual(curve.specifiedEnd, { status: "computed", cents: end });
    }
  };
  checkLong();
  const shortened = run("2031-02", "2031-01");
  assert.equal(shortened.status, "computed");
  for (const [curve, expected] of [[shortened.base, 120000], [shortened.stressed, 72000]] as const) {
    assert.equal(curve.rows.at(-1)?.month, "2031-01");
    assert.deepEqual(curve.ownPaymentEvents.map(e => e.id), ["P-V1-2027"]);
    assert.deepEqual(curve.grantEvents, []);
    assert.deepEqual(curve.specifiedEnd, { status: "computed", cents: expected });
  }
  checkLong();

  const wrongTerm = withEvidence(records.map(event => event.month === "2031-02"
    ? { ...event, kind: "regular", amountEvidence: evidenceS } : event));
  const blocked = run("2035-01", "2031-02", wrongTerm);
  assert.equal(blocked.status === "O" && blocked.reason, "OWN_CONTRACT_YEAR_OPEN");

  const schedule = { version: "late-grant-booking", firstYear: 2027, lastYear: 2027, events: [{
    personId: original.personId, year: 2027, component: "base", childId: null, contractId: "V1", month: "2031-02", cents: 39000,
    confirmedBookingIds: [],
  }] };
  const assumed = importBoundFunding(plan, DEFAULT_TIMELINE_DRAFT, readFundingEvidence({
    ...fundingFile([original]), chosenSchedule: schedule, ownPayments: [records[0]],
  }), null);
  assert.ok(assumed.activation);
  assert.equal(assumed.activation, hypothesisBinding(plan, timeline, assumed));
  const approved = run("2035-01", "2031-02", assumed);
  assert.equal(approved.status === "computed" && approved.base.grantEvents[0]?.month, "2031-02");
  const revoked = run("2035-01", "2031-02", { ...assumed, activation: null });
  assert.equal(revoked.status === "computed" && revoked.base.grantEvents.length, 0);
});

test("A4.2 POLISH Q06: neutral reference matches every A4.1 month and visible checkpoint", () => {
  const draft = emptyCustomerPlan();
  const plan = { ...draft, capital: { ...draft.capital, start: "2027-01", end: "2028-12", monthly: "150", initial: "100000" } };
  const timeline: Timeline = { valuationStart: "2027-01", valuationEnd: "2031-12", paymentMode: "dated",
    contributions: { kind: "regular", first: "2027-01", last: "2028-12" }, finalFundingYear: null, payoutStart: null };
  const person = personYear({ children: [], contracts: [{ id: "V1", ownCents: 120000, eligibility: evidenceB }],
    allocations: [{ component: "base", contractId: "V1", childId: null, cents: 39000, evidence: evidenceB }] });
  const special = personYear({ ...person, year: 2030, allocations: [],
    contracts: [{ id: "V1", ownCents: 70000, eligibility: evidenceB }] });
  const transfer = confirmedTransfer(person, 39000, "V1", "2029-03");
  const dossier = fundingFile([person, special], [transfer]);
  const funding = importBoundFunding(plan, DEFAULT_TIMELINE_DRAFT, readFundingEvidence({ ...dossier,
    ownPayments: dossier.ownPayments.map((item, index) => ({ ...item, month: index === 0 ? "2027-01" : "2030-02",
      kind: index === 0 ? "regular" : "special", amountEvidence: index === 0 ? evidenceS : evidenceB })),
  }), null);
  const scope = "Q06", now = "2026-12-08T10:00:00.000Z";
  for (const netReturn of ["0", "6", "-3"]) for (const valueBasis of ["nominal", "real"] as const) {
    const terms = { ...DEFAULT_CAPITAL_TERMS, netReturn, valueBasis };
    const capital = projectCapitalDevelopment(plan, scope, terms, timeline, null, funding, false, now);
    assert.equal(capital.status, "computed");
    const run = (crashMonth: string, marketLoss: string, explicitPayout = "") =>
      projectStress({ plan, caseId: scope, terms, timeline, explicitPayout, selection: null, fundingEvidence: funding,
        fundingOpen: false, scenario: { kind: "equity" }, defensiveReturn: "2.5", crashMonth, marketLoss,
        compare: false, existingContract: true, now });
    const monthly = capital.monthly.map(row => [row.month, row.balance, row.ownCents, row.grantCents]);
    for (const result of [run("2027-01", "-100"), run("2030-02", "-40"), run("2031-12", "0")]) {
      assert.equal(result.status, "computed");
      assert.deepEqual(result.base.rows.map(row => [row.month, row.balance, row.ownCents, row.grantCents]), monthly);
      assert.equal(result.opening, capital.points[0].balance);
      const byMonth = new Map<string, number | null>(result.base.rows.map(({ month, balance }) =>
        [month, balance.status === "computed" ? balance.cents : null]));
      for (const point of capital.points.slice(1)) assert.equal(byMonth.get(point.month), point.balance);
      assert.equal(result.base.ownPaymentEvents.some(event => event.month === "2027-01" && event.kind === "regular"), true);
      assert.equal(result.base.ownPaymentEvents.some(event => event.month === "2030-02" && event.kind === "special"), true);
      assert.equal(result.base.grantEvents.some(event => event.month === "2029-03"), true);
      assert.equal(result.base.ownPaymentEvents.some(event => event.month > "2028-12" && event.kind === "regular"), false);
      if (valueBasis === "nominal" && netReturn === "0") {
        assert.deepEqual(result.base.rows.map(row => row.balance.status === "computed" ? row.balance.cents : null),
          result.base.rows.map(row => 10_000_000 + 120_000 + (row.month >= "2029-03" ? 39_000 : 0) + (row.month >= "2030-02" ? 70_000 : 0)));
      }
    }
    const shorter = run("2027-01", "0", "2029-12");
    assert.equal(shorter.status, "computed");
    assert.equal(shorter.base.rows.at(-1)?.month, "2029-11");
    assert.equal(shorter.base.ownPaymentEvents.some(event => event.month === "2030-02"), false);
  }
});
