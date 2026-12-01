import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { calculatePersonalFunding, type PersonYearInput } from "../app/domain/retirement/premium-entitlement";
import { fundingRegisterForCase, readFundingEvidence } from "../app/domain/retirement/premium-funding-input";
import { bookingAssignmentReference, claimId, claimVersion, childYearKey, deriveFunding, settlementReference, type Booking } from "../app/domain/retirement/premium-funding";
import { historicalReport, renderPremiumDocument } from "../app/domain/retirement/premium-document";
import { createPremiumSession, PUBLIC_MODEL_RIGHTS, type PremiumDraft } from "../app/domain/retirement/premium-session";
import { modelCatalog } from "../app/domain/retirement/model-catalog";
import { childCard, assessPreference, type Preference } from "../app/domain/retirement/premium-evidence";
import { calculateCurve, productStressDifference, stressEndDifference, type CurveRequest } from "../app/domain/retirement/premium-series";
import { DEFAULT_INFLATION } from "../app/domain/retirement/premium-price";
import { reference } from "../app/domain/retirement/identity-contract";
import { parseStressLoss, productCurves, productPathKey, selectProductOption, tariffFeature } from "../app/presentation/retirement/premium-product-configuration";
import { emptyProductAnswers, preferenceMatches, products } from "../app/presentation/retirement/product-finder-data";
import { allowedChannels, childReversalDossiers, confirmedTransfer, evidenceB as B, evidenceS as S, fundingFile, oldRiesterFundingFile, personYear, syntheticPremiumWorkspace } from "../tests/browser/avd-r88-fixtures";
import { buildPremiumDraft, DEFAULT_PREMIUM_TERMS, effectiveOwnPayments, hypothesisBinding, importBoundFunding, matchingFunding,
  retainHypothesis, selectScenarioFunding, timedPaymentBasis, type BoundFundingEvidence } from "../app/presentation/retirement/premium-plan-adapter";
import { editMonthlyContribution, emptyCustomerPlan } from "../app/presentation/retirement/customer-plan-adapter";
import { DEFAULT_TIMELINE_DRAFT, resolvePremiumTimeline, type TimelineDraft } from "../app/presentation/retirement/premium-timeline";
import { record, reseal } from "../tests/browser/avd-catalog-fixture";

const window = { from: "2027-01", through: "2029-12", lastFundingYear: null };
const allocation = (component: "base" | "child" | "bonus", contractId: string, cents: number, childId: string | null = null) =>
  ({ component, childId, contractId, cents, evidence: B } as const);

test("D2-T25 and FT-16: original 840 EUR aggregate and independently allocated contract events", () => {
  const open = calculatePersonalFunding([personYear()])[0];
  // 2 × 1,200 = 2,400 eligible, 180 + .25 × 1,440 = 540, max child = 300.
  assert.equal(open.ownCents, 240000);
  assert.equal(open.totalCents, 84000);
  assert.notEqual(open.totalCents, 2 * 69000);
  assert.equal(open.status, "S");
  assert.deepEqual(open.claims.map(c => c.amount?.cents), [54000, 30000, 0]);
  assert.ok(open.claims.every(c => c.parts.length === 0));
  const omitted = readFundingEvidence(fundingFile([personYear()]));
  const out = deriveFunding(omitted.register, window);
  assert.deepEqual(out.perspectives.BEDINGT_KOMBINIERT.payments, []);
  assert.ok(out.perspectives.BEDINGT_KOMBINIERT.issues.some(issue => issue.reason === "ALLOCATION_OPEN"));
  assert.throws(() => calculatePersonalFunding([personYear(), personYear({ personId: "other" })]), /CONTRACT_OWNER_CONFLICT/);

  const person = personYear({ allocations: [allocation("base", "V1", 27000), allocation("base", "V2", 27000),
    allocation("child", "V2", 30000, "K")] });
  const first = confirmedTransfer(person, 27000);
  const path = readFundingEvidence({ ...fundingFile([person], [first]), chosenSchedule: { version: "chosen-v1", firstYear: 2027, lastYear: 2027,
    events: [{ personId: "P", year: 2027, component: "base", childId: null, contractId: "V2", month: "2028-09", cents: 27000, confirmedBookingIds: [first.id] },
      { personId: "P", year: 2027, component: "child", childId: "K", contractId: "V2", month: "2028-10", cents: 30000, confirmedBookingIds: [] }] } });
  assert.deepEqual(deriveFunding(path.register, window).perspectives.BEDINGT_KOMBINIERT.payments.map(e => [e.contractId, e.month, e.cents]),
    [["V1", "2028-08", 27000], ["V2", "2028-09", 27000], ["V2", "2028-10", 30000]]);
});

test("D2-T26: § 90 partner path remains separately evidenced and neutral amounts are independent", () => {
  const base = personYear({ year: 2027, personId: "A", ruleVersion: "alt-bestand-2027-checked-20261028", situation: { value: "direct_old", evidence: B },
    children: [], contracts: [{ id: "R", ownCents: 120000, eligibility: B }] });
  const partner = personYear({ personId: "B", situation: { value: "indirect", evidence: B }, partnerPersonId: "A", children: [],
    contracts: [{ id: "N", ownCents: 120000, eligibility: B }] });
  assert.equal(calculatePersonalFunding([base, partner])[1].totalCents, null);
  const checked: PersonYearInput = { ...partner, partnerReview: { value: "old_direct_new_indirect_excluded", evidence: B } };
  assert.equal(calculatePersonalFunding([checked])[0].totalCents, null);
  const result = calculatePersonalFunding([base, checked]);
  assert.equal(result[1].totalCents, 0);
  assert.equal(result[1].status, "B");
  const book = readFundingEvidence(fundingFile([base, checked]));
  assert.equal(deriveFunding(book.register, window).perspectives.OHNE_ZULAGEN.issues.length, 0);
});

test("N1-01 / D2-T24 / D4-T89–T91: transferred child needs a renewed matured selection", () => {
  const a = personYear({ personId: "A", year: 2028, ruleVersion: "estg-2028-v1",
    children: [{ ...personYear().children[0], assignedPerson: { value: "A", evidence: B } }],
    allocations: [allocation("child", "V1", 10000, "K"), allocation("child", "V2", 20000, "K")] });
  const old = calculatePersonalFunding([a])[0].claims[1];
  const ledger = old.parts.map((p, i): Booking => ({ id: "old-" + i, externalId: "statement-old-" + i, claim: claimId(old.key), claimVersion: claimVersion(old),
    kind: "grant", contractId: p.contractId, partId: p.id, allocationId: p.allocationId, month: "2029-06", cents: p.cents,
    bookingVersion: "v1", reverses: null, openingInclusion: null, amountEvidence: B }));
  const a2 = { ...a, children: [{ ...a.children[0], assignedPerson: { value: "B", evidence: B } }] };
  const b = personYear({ personId: "B", year: 2028, ruleVersion: "estg-2028-v1",
    contracts: [{ id: "V3", ownCents: 120000, eligibility: B }, { id: "V4", ownCents: 120000, eligibility: B }],
    children: [{ ...a.children[0], assignedPerson: { value: "B", evidence: B }, supersedesPerson: "A" }],
    allocations: [allocation("child", "V3", 15000, "K"), allocation("child", "V4", 15000, "K")] });
  const first = readFundingEvidence(fundingFile([a], ledger));
  const next = { ...fundingFile([a2, b]), chosenSchedule: { version: "next-v1", firstYear: 2028, lastYear: 2028,
    events: ["V3", "V4"].map(contractId => ({ personId: "B", year: 2028, component: "child", childId: "K", contractId,
      month: "2029-10", cents: 15000, confirmedBookingIds: [] })) } };
  const before = readFundingEvidence(next, first);
  const blocked = deriveFunding(before.register, window);
  assert.deepEqual(blocked.perspectives.BEDINGT_KOMBINIERT.payments, ledger);
  assert.ok(blocked.perspectives.BEDINGT_KOMBINIERT.issues.some(i => i.reason === "AUSGLEICH_OFFEN"));
  const throughJanuary = { ...window, through: "2030-01" };
  for (const month of ["2029-09", "2029-10", "2029-12"]) {
    const reversals = ledger.map(event => ({ ...event, id: "reversal-" + event.id, externalId: "refund-" + event.externalId,
      month, reverses: event.id, cents: -event.cents }));
    const partial = readFundingEvidence({ ...next, bookings: [reversals[0]] }, before);
    const derive = (input: ReturnType<typeof readFundingEvidence>) => deriveFunding(input.register, throughJanuary);
    assert.ok(derive(partial).perspectives.BEDINGT_KOMBINIERT.issues.some(i => i.reason === "AUSGLEICH_OFFEN"));
    const submitted = readFundingEvidence({ ...next, bookings: reversals }, partial);
    const expected = [...ledger, ...reversals];
    const after = derive(submitted);
    assert.deepEqual(after.ledger, expected);
    assert.deepEqual(after.perspectives.BEDINGT_KOMBINIERT.payments, expected);
    assert.equal(expected.reduce((n, e) => n + e.cents, 0), 0);
    assert.ok(after.perspectives.BEDINGT_KOMBINIERT.issues.some(i => i.reason === "CLAIM_REMAINDER_OPEN"));
    assert.notEqual(submitted.register.registerVersion, before.register.registerVersion);
    assert.deepEqual(derive(readFundingEvidence({ ...next, bookings: reversals }, submitted)), after);
    const renew = (selectedMonth: string, version: string) => ({ ...next, chosenSchedule: { ...next.chosenSchedule, version,
      events: next.chosenSchedule.events.map(event => ({ ...event, month: selectedMonth, confirmedBookingIds: expected.map(e => e.id) })) } });
    assert.throws(() => readFundingEvidence(renew(month, "next-v1"), submitted), /SCHEDULE_VERSION_REUSED/);
    for (const tooEarly of ["2029-08", month])
      assert.deepEqual(derive(readFundingEvidence(renew(tooEarly, "early-" + tooEarly), submitted)).perspectives.BEDINGT_KOMBINIERT.payments, expected);
    const renewed = readFundingEvidence(renew("2030-01", "next-v2"), submitted);
    assert.deepEqual(derive(renewed).perspectives.BEDINGT_KOMBINIERT.payments.slice(4).map(e => [e.contractId, e.month, e.cents]),
      [["V3", "2030-01", 15000], ["V4", "2030-01", 15000]]);
    assert.notEqual(renewed.register.registerVersion, submitted.register.registerVersion);
    const successor = calculatePersonalFunding([b])[0].claims[1];
    const actual = successor.parts.map((p, i): Booking => ({ ...ledger[i], id: "new-" + i, externalId: "new-statement-" + i,
      claim: claimId(successor.key), claimVersion: claimVersion(successor), contractId: p.contractId, partId: p.id, allocationId: p.allocationId,
      month: "2030-01", cents: p.cents }));
    assert.deepEqual(derive(readFundingEvidence({ ...next, bookings: actual }, renewed)).perspectives.BEDINGT_KOMBINIERT.payments, [...expected, ...actual]);
  }
  const settlements = ledger.map(e => ({ oldBookingId: e.id, childYearKey: childYearKey(old.key)!, month: "2029-07", evidence: B }));
  const disjoint = readFundingEvidence({ ...next, settlements }, before);
  assert.deepEqual(deriveFunding(disjoint.register, window).perspectives.BEDINGT_KOMBINIERT.payments, ledger);
  const newPlan = { ...next, chosenSchedule: { ...next.chosenSchedule, version: "disjoint-v2",
    events: next.chosenSchedule.events.map(event => ({ ...event,
      confirmedBookingIds: [...ledger.map(e => e.id), ...settlements.map(settlementReference)] })) } };
  assert.equal(deriveFunding(readFundingEvidence(newPlan, disjoint).register, window).perspectives.BEDINGT_KOMBINIERT.payments.length, 4);
});

test("FT-12: first entitlement period in 2027, last in 2028, adult child and open benefit year", () => {
  // Synthetic reviewed fact pattern. Two eligible, unmarried recipients in both years.
  // A is awarded Jan–Jun, B Jul–Dec. K turns 18 in July 2028 and child benefit continues.
  const periods = [{ months: "01–06", person: "A" }, { months: "07–12", person: "B" }];
  const p = (year: 2027 | 2028, personId: string, known = true) => {
    const award = year === 2027 ? periods[0] : periods[1];
    const evidence = { ...B, source: year === 2027 ? "synthetic reviewed first period" : "synthetic reviewed last period",
      version: String(year) + "-" + award.person };
    return personYear({ year, personId, ruleVersion: year === 2027 ? "estg-2027-v1" : "estg-2028-v1",
      contracts: [{ id: "V-" + personId, ownCents: 120000, eligibility: B }],
      children: [{ id: "K", benefit: known ? { value: "yes", evidence } : null,
        assignedPerson: known ? { value: award.person, evidence } : null, supersedesPerson: null }],
      allocations: [allocation("base", "V-" + personId, 39000),
        ...(known && award.person === personId ? [allocation("child", "V-" + personId, 30000, "K")] : [])] });
  };
  const people = [p(2027, "A"), p(2027, "B"), p(2028, "A"), p(2028, "B")];
  const child = calculatePersonalFunding(people).flatMap(r => r.claims.filter(c => c.key.component === "child"));
  assert.deepEqual(child.map(c => [c.key.personId, c.key.year, c.regimeVersion, c.amount?.cents]),
    [["A", 2027, "estg-2027-v1", 30000], ["B", 2028, "estg-2028-v1", 30000]]);
  const first = child[0], part = first.parts[0];
  const booked: Booking = { ...confirmedTransfer(people[0], 39000, "V-A"), claim: claimId(first.key), claimVersion: claimVersion(first),
    id: "FT12-B", externalId: "FT12-proof", month: "2028-06", partId: part.id, allocationId: part.allocationId, cents: 30000 };
  const selected = readFundingEvidence({ ...fundingFile(people, [booked]), chosenSchedule: { version: "ft12-2028", firstYear: 2028, lastYear: 2028,
    events: [{ personId: "B", year: 2028, component: "child", childId: "K", contractId: "V-B", month: "2029-06", cents: 30000, confirmedBookingIds: [] }] } });
  const combined = (input: typeof selected) => deriveFunding(input.register, window).perspectives.BEDINGT_KOMBINIERT;
  assert.deepEqual(combined(selected).payments.map(e => [e.contractId, e.month, e.cents, e.amountEvidence.class]),
    [["V-A", "2028-06", 30000, "B"], ["V-B", "2029-06", 30000, "S"]]);
  const open = readFundingEvidence(fundingFile([people[0], people[1], p(2028, "A", false), p(2028, "B", false)]), selected);
  assert.deepEqual(combined(open).payments, [booked]);
  assert.ok(combined(open).issues.some(i => i.reason === "CHILD_YEAR_OPEN"));
  assert.notEqual(open.register.registerVersion, selected.register.registerVersion);
});

test("D2-T19–T21 / D3-T65–T67 / N1-02: B/S replay with disjoint active parts on the same contract", () => {
  const firstPart = allocation("base", "V1", 24000);
  const p = personYear({ children: [], contracts: [{ id: "V1", ownCents: 60000, eligibility: B },
    { id: "V2", ownCents: 60000, eligibility: B }], allocations: [firstPart, allocation("base", "V2", 15000)] });
  const revised = { ...p, allocations: [firstPart, { ...allocation("base", "V2", 10000), part: "posted" },
    { ...allocation("base", "V2", 5000), part: "residual" }] };
  const booked240 = confirmedTransfer(p, 24000, "V1", "2028-08");
  const claim = calculatePersonalFunding([revised])[0].claims[0];
  const bookPart = (index: number, month: string): Booking => {
    const part = claim.parts[index];
    return { ...booked240, id: "booking-" + index, externalId: "evidence-" + index, claimVersion: claimVersion(claim),
      contractId: part.contractId, partId: part.id, allocationId: part.allocationId, cents: part.cents, month };
  };
  const booked100 = bookPart(1, "2028-12"), booked50 = bookPart(2, "2029-02");
  const event = { personId: p.personId, year: 2027, component: "base", childId: null, contractId: "V2" };
  const plan150 = { version: "opening-plan", firstYear: 2027, lastYear: 2027, events: [{ ...event,
    cents: 15000, month: "2028-11", confirmedBookingIds: [booked240.id] }] };
  const stage1 = readFundingEvidence({ ...fundingFile([p], [booked240]), chosenSchedule: plan150 });
  const stage2 = readFundingEvidence({ ...fundingFile([revised], [booked100]), chosenSchedule: plan150 }, stage1);
  const plan50 = { ...plan150, version: "new-plan", events: [{ ...event,
    cents: 5000, month: "2029-01", confirmedBookingIds: [booked240.id, booked100.id] }] };
  assert.throws(() => readFundingEvidence({ ...fundingFile([revised]), chosenSchedule: plan50 }, stage2), /SCHEDULE_PART_OPEN/);
  const chosen50 = { ...plan50, events: [{ ...plan50.events[0], part: "residual" }] };
  const stage3 = readFundingEvidence({ ...fundingFile([revised]), chosenSchedule: chosen50 }, stage2);
  const actual = { ...fundingFile([revised], [booked50]), chosenSchedule: chosen50 };
  const stage4 = readFundingEvidence(actual, stage3);
  const repeat = readFundingEvidence(actual, stage4);
  const results = [stage1, stage2, stage3, stage4, repeat].map(input => deriveFunding(input.register, window).perspectives.BEDINGT_KOMBINIERT);
  assert.deepEqual(results.map(r => r.payments.map(e => [e.amountEvidence.class, e.cents, e.contractId, e.month])), [
    [["B", 24000, "V1", "2028-08"], ["S", 15000, "V2", "2028-11"]],
    [["B", 24000, "V1", "2028-08"], ["B", 10000, "V2", "2028-12"]],
    [["B", 24000, "V1", "2028-08"], ["B", 10000, "V2", "2028-12"], ["S", 5000, "V2", "2029-01"]],
    [["B", 24000, "V1", "2028-08"], ["B", 10000, "V2", "2028-12"], ["B", 5000, "V2", "2029-02"]],
    [["B", 24000, "V1", "2028-08"], ["B", 10000, "V2", "2028-12"], ["B", 5000, "V2", "2029-02"]],
  ]);
  assert.deepEqual(results.map(r => r.issues.map(i => i.reason)), [[], ["CLAIM_REMAINDER_OPEN"], [], [], []]);
  assert.deepEqual(stage4.register.booked, [booked240, booked100, booked50]);
});

test("D2-T30, FT-11 and D3-T84: first proposed bonus cannot recur or equal evidence of prior payment", () => {
  const of = (year: number, prior: "paid" | "not_paid" | null) =>
    personYear({ year, ruleVersion: year === 2027 ? "estg-2027-v1" : "estg-2028-v1",
      bonus: { beforeAgeLimit: { value: "yes", evidence: B }, priorReceipt: prior ? { value: prior, evidence: B } : null } });
  const bonus = (p: ReturnType<typeof calculatePersonalFunding>[number]) => p.claims.find(c => c.key.component === "bonus")!;
  assert.equal(bonus(calculatePersonalFunding([of(2027, null)])[0]).amount, null);
  const next = calculatePersonalFunding([of(2027, "not_paid"), of(2028, "not_paid")]);
  assert.equal(bonus(next[0]).amount?.cents, 20000);
  assert.equal(bonus(next[1]).amount, null);
  const paid = calculatePersonalFunding([of(2027, "not_paid"), of(2028, "paid")]);
  assert.equal(bonus(paid[1]).amount?.cents, 0);
  assert.equal(bonus(paid[0]).key.bonusLifetimeKey, bonus(paid[1]).key.bonusLifetimeKey);
  const future = calculatePersonalFunding([2027, 2028, 2029, 2030, 2031, 2032].map(y => of(y, "not_paid")));
  assert.equal(future.filter(p => bonus(p).amount?.cents === 20000).length, 1);
});

test("FT-08/09: no benefit is distinct from unknown and catalogue goals are unchanged", () => {
  const child = { caseId: "synthetic-case", personId: "P", childId: "K", year: 2027,
    childBenefit: null, assignment: null, contractPath: null, contributionPath: null, inputRevision: "1" };
  assert.equal(childCard(child).status, "O");
  assert.equal(childCard({ ...child, childBenefit: { value: false, evidence: B } }).status, "not_relevant");
});

const scenario = { id: "neutral", scenarioVersion: "v1", valueBasis: "nominal", perspective: "OHNE_ZULAGEN",
  returnEvidence: S, contractId: null, model: { mode: "NEUTRAL", annualBps: 0 } } as const satisfies CurveRequest;
const initial: PremiumDraft = { caseRevision: "case1", price: { mode: "automatic" }, inflation: DEFAULT_INFLATION,
  savings: { caseId: "test-case", openingCents: 100000, openingVersion: "opening-v1", own: [], funding: null, profiles: [],
    timeline: { valuationStart: "2027-01", valuationEnd: "2027-12", contributions: { kind: "holdings_only" }, finalFundingYear: null, payoutStart: null } },
  curves: [scenario] };

function publish(store: ReturnType<typeof createPremiumSession>, draft: PremiumDraft = initial) {
  assert.equal(store.edit(draft.savings.caseId, draft.caseRevision, draft, () => draft).issue, null);
  return store.commit(store.reserve()!)!;
}
function fixed(store: ReturnType<typeof createPremiumSession>) {
  assert.ok(store.commitOperation(store.reserveOperation("fix")!));
}

test("D2-T36 and X03/X13: same profile and one stress loss without M1 or neutral invalidation", async () => {
  for (const [input, expected] of [["0 %", 0], ["-0 %", 0], ["−0,00 %", 0], ["−40 %", 4000], ["-100 %", 10000]] as const)
    assert.equal(parseStressLoss(input), expected);
  for (const invalid of ["", "-101 %", "40 %", "+40 % Gewinn", "-0,001 %"])
    assert.throws(() => parseStressLoss(invalid), /STRESS_LOSS_INVALID/);
  const ws = syntheticPremiumWorkspace(), catalog = modelCatalog(ws.catalog, "internal"), path = ws.paths[0];
  const key = productPathKey(path), first = selectProductOption(path, 0);
  const draft = (changes = first) => {
    const parameters = productCurves({ paths: [path], configurations: { [key]: changes }, catalog },
      initial.savings.timeline, initial.savings.caseId, scenario, 600);
    return { ...initial, savings: { ...initial.savings, profiles: parameters.profiles }, curves: [scenario, ...parameters.curves] };
  };
  const session = createPremiumSession({ rights: ws.rights, catalog: ws.catalog, scope: "internal" });
  const a = publish(session, draft());
  const b = publish(session, draft({ ...first, stressLoss: "−40 %", stressMonth: "2027-01" }));
  assert.equal(b.subresults[1].original?.subresultId, a.subresults[1].subresultId);
  assert.equal(b.subresults[2].original?.subresultId, a.subresults[2].subresultId);
  const regular = b.subresults[2].result, stress = b.subresults[3].result;
  assert.ok(regular.status === "computed" && stress.status === "computed");
  assert.deepEqual(regular.value.profileIdentity, stress.value.profileIdentity);
  assert.equal(stress.value.rows.filter(row => "portfolio" in row && row.portfolio?.stress).length, 1);

  assert.ok(regular.value.end.status === "computed" && stress.value.end.status === "computed");
  const difference = regular.value.end.cents - stress.value.end.cents;
  assert.notEqual(difference, stress.value.rows[0].portfolio?.stress?.lossCents);
  assert.equal(productStressDifference(b.subresults, stress), difference);
  const prepared = draft({ ...first, stressLoss: "−40 %", stressMonth: "2027-01" });
  const other = calculateCurve(prepared.savings, { ...prepared.curves[2], scenarioVersion: "other" }, null, catalog);
  assert.equal(stressEndDifference(other, stress), null);
  fixed(session);
  const snapshot = session.current()!;
  const csv = new TextDecoder().decode(await renderPremiumDocument("csv", snapshot, snapshot.reservedAt));
  assert.match(csv, /"Unmittelbarer Verlust EUR";"[0-9]+,\d{2}"/);
  assert.ok(csv.includes('"Endwertdifferenz ohne Stress minus mit Stress EUR";"' + (difference / 100).toFixed(2).replace(".", ",") + '"'));
  const pdf = await PDFDocument.load(await renderPremiumDocument("pdf", snapshot, snapshot.reservedAt));
  assert.equal(pdf.getSubject(), snapshot.comparisonRevision);
  const zero = publish(session, draft({ ...first, stressLoss: "0", stressMonth: "2027-01" }));
  const zeroModel = zero.subresults.at(-1)!.result;
  assert.ok(zeroModel.status === "computed" && zeroModel.value.stressEventId);
  assert.notEqual(zeroModel.value.stressEventId, stress.value.stressEventId);
  assert.deepEqual(zeroModel.value.rows.map(row => row.balance), regular.value.rows.map(row => row.balance));
  assert.equal(productStressDifference(zero.subresults, zeroModel), 0);
  const signed = publish(session, draft({ ...first, stressLoss: "-0", stressMonth: "2027-01" }));
  assert.deepEqual(signed.subresults.at(-1)!.result, zeroModel);
  assert.notEqual(zero.comparisonRevision, a.comparisonRevision);
  assert.equal(a.subresults.length, 3);

  const next = publish(session, draft({ ...first, opening: ["40", "60"], version: "weights-v2" }));
  assert.equal(next.subresults[0].original?.subresultId, a.subresults[0].subresultId);
  assert.equal(next.subresults[1].original?.subresultId, a.subresults[1].subresultId);
  assert.equal(next.subresults[2].original, null);
  assert.notDeepEqual(next.subresults[2].result, regular);
});

test("D2-T43: a pending cost or tariff change cannot replace the verified neutral original", () => {
  const ws = syntheticPremiumWorkspace(), path = ws.paths[0], key = productPathKey(path);
  const make = (workspace = ws, configuration = selectProductOption(workspace.paths[0], 0)) => {
    const prepared = productCurves({ paths: workspace.paths, configurations: { [key]: configuration }, catalog: modelCatalog(workspace.catalog, "internal") },
      initial.savings.timeline, initial.savings.caseId, scenario, 600);
    return { ...initial, savings: { ...initial.savings, profiles: prepared.profiles }, curves: [scenario, ...prepared.curves] };
  };
  const store = createPremiumSession({ rights: ws.rights, catalog: ws.catalog, scope: "internal" });
  const draft = make();
  const baseline = publish(store, draft);
  store.edit(initial.savings.caseId, initial.caseRevision, draft, () => draft);
  const reserved = store.reserve()!;
  const catalogChanged = structuredClone(ws.catalog);
  record(catalogChanged, "synthetic-cost-1", "parameter").data.value = { class: "A", value: .042, reason: "Separate cost fixture" };
  store.replaceCatalog(reseal(catalogChanged));
  const updated = store.commit(reserved)!;
  assert.equal(updated.subresults[0].original?.subresultId, baseline.subresults[0].subresultId);
  for (const result of updated.subresults.slice(1).map(s => s.result)) assert.ok(result.status === "O" && result.reason === "PRODUCT_CATALOG_CHANGED");

  store.replaceCatalog(ws.catalog);
  const tariffChanged = structuredClone(ws.catalog);
  record(tariffChanged, "synthetic-tariff-1", "tariff").data.name = "Artificial revised tariff";
  reseal(tariffChanged);
  store.edit(initial.savings.caseId, initial.caseRevision, draft, () => draft);
  const oldTariff = store.reserve()!;
  store.replaceCatalog(tariffChanged);
  const changedTariff = store.commit(oldTariff)!;
  assert.ok(changedTariff.subresults[1].result.status === "O" && changedTariff.subresults[1].result.reason === "PRODUCT_CATALOG_CHANGED");
  assert.equal(changedTariff.subresults[0].original?.subresultId, baseline.subresults[0].subresultId);
  store.replaceCatalog(ws.catalog);

  for (const kind of ["funding", "exposure"] as const) {
    publish(store, draft);
    const old = store.reserve()!;
    const variant = structuredClone(draft);
    if (kind === "funding") {
      variant.curves[1] = { ...variant.curves[1], perspective: "BEDINGT_KOMBINIERT" };
      Object.assign(variant.savings, { funding: readFundingEvidence(fundingFile([personYear()])).register });
    }
    if (kind === "exposure") Object.assign(variant.savings, { profiles: variant.savings.profiles.map(p => ({ ...p,
      positions: p.positions.map(q => ({ ...q, exposure: q.exposure.map(e => ({ ...e, evidence: { ...e.evidence, version: "exposure-v2" } })) })) })) });
    store.edit(initial.savings.caseId, initial.caseRevision, variant, () => variant);
    assert.equal(store.commit(old), null);
    const fresh = store.commit(store.reserve()!)!;
    assert.equal(fresh.subresults[0].original?.subresultId, baseline.subresults[0].subresultId);
    const updated = fresh.subresults[kind === "funding" ? 1 : 2];
    assert.equal(updated.original, null);
    if (kind === "funding") assert.ok(updated.result.status === "computed" && updated.result.value.end.status === "O");
  }
});

test("D2-T46 and D2-T47: real files bind one comparison, reject stale output and preserve archived bytes", async () => {
  const store = createPremiumSession({ rights: allowedChannels, scope: "internal", clock: () => "2026-11-24T12:00:00.000Z" });
  const person = personYear({ children: [], allocations: [allocation("base", "V1", 54000)] });
  const actual = confirmedTransfer(person, 54000, "V1", "2027-08");
  const funded = readFundingEvidence(fundingFile([person], [actual])).register;
  const archivedDraft = { ...initial, savings: { ...initial.savings, funding: funded },
    curves: [{ ...scenario, perspective: "BEDINGT_KOMBINIERT" as const }] };
  const baseline = publish(store, archivedDraft);
  assert.equal(store.reserveOperation("pdf"), null);
  assert.equal(store.reserveOperation("csv"), null);
  fixed(store);
  const oldPDF = store.reserveOperation("pdf")!;
  const oldCSV = store.reserveOperation("csv")!;
  const pdfRun = store.commitDocument(oldPDF);
  const csvRun = store.commitDocument(oldCSV);
  const second = publish(store, archivedDraft);
  assert.notEqual(second.comparisonRevision, baseline.comparisonRevision);
  assert.equal(second.subresults[0].original?.subresultId, baseline.subresults[0].subresultId);
  assert.equal(await pdfRun, null);
  assert.equal(await csvRun, null);
  assert.equal(store.archiveForCase(initial.savings.caseId).length, 0);
  fixed(store);
  const pdf = await store.commitDocument(store.reserveOperation("pdf")!);
  const csv = await store.commitDocument(store.reserveOperation("csv")!);
  assert.ok(pdf && csv);
  const pdfBytes = store.readDocument(pdf.id, initial.savings.caseId)!.bytes;
  const csvBytes = store.readDocument(csv.id, initial.savings.caseId)!.bytes;
  const text = new TextDecoder().decode(csvBytes);
  const doc = await PDFDocument.load(pdfBytes);
  assert.equal(doc.getTitle(), historicalReport);
  assert.equal(doc.getSubject(), second.comparisonRevision);
  assert.equal(doc.getCreationDate()?.toISOString(), pdf.createdAt);
  assert.ok(text.includes(historicalReport) && text.includes(second.comparisonRevision) && text.includes(baseline.comparisonRevision));
  assert.ok(text.includes("Übernommenes Original") && text.includes("1540,00") && text.includes(actual.id));
  const blockedFunding = readFundingEvidence(fundingFile([personYear({
    children: [{ ...personYear().children[0], assignedPerson: null }],
  })])).register;
  const changed = { ...initial, caseRevision: "case2", savings: { ...initial.savings, funding: blockedFunding,
    timeline: { ...initial.savings.timeline, valuationEnd: "2027-11" } },
    curves: [{ ...scenario, perspective: "BEDINGT_KOMBINIERT" as const }] };
  assert.equal(publish(store, changed).complete, false);
  assert.equal(store.reserveOperation("pdf"), null);
  assert.equal(store.reserveOperation("csv"), null);
  assert.deepEqual(store.readDocument(pdf.id, initial.savings.caseId)!.bytes, pdfBytes);
  assert.deepEqual(store.readDocument(csv.id, initial.savings.caseId)!.bytes, csvBytes);
  assert.equal(store.readDocument(pdf.id, "another-case"), null);
  store.replaceRights({ ...allowedChannels, pdf: { allowed: false, version: "revoked" } });
  assert.equal(store.readDocument(pdf.id, initial.savings.caseId), null);
  assert.deepEqual(store.archiveForCase(initial.savings.caseId).map(d => d.channel), ["csv"]);
});

test("D4-T105, X09: download permissions are separate from screen rights and spreadsheet text is escaped", async () => {
  const pub = createPremiumSession({ rights: PUBLIC_MODEL_RIGHTS });
  publish(pub); fixed(pub);
  for (const channel of ["pdf", "csv", "print", "json"] as const) assert.equal(pub.reserveOperation(channel), null);
  const priv = createPremiumSession({ rights: allowedChannels, scope: "internal" });
  publish(priv, { ...initial, curves: [{ ...scenario, label: "=1+1" }] }); fixed(priv);
  const csv = await priv.commitDocument(priv.reserveOperation("csv")!);
  assert.ok(csv);
  assert.ok(new TextDecoder().decode(priv.readDocument(csv.id, initial.savings.caseId)!.bytes).includes('"\'=1+1"'));
});

test("D2-T58–T61, D3-T85 and FT-17–19: hard tariff evidence is time and scope bound", () => {
  const ws = syntheticPremiumWorkspace();
  const source = reference(record(ws.catalog, "synthetic-algorithm", "source"));
  const date = "2027-12-31";
  const fact = (tariff: typeof ws.paths[0]["product"]["tariff"], criterion: "fund_plan" | "life_annuity" | "value_protection_only" | "contribution_guarantee", dateRef = date) =>
    ({ criterion, established: true, date: dateRef, source, tariff });
  const productFor = (kind: "contribution_guarantee" | "value_protection_target", rate: number, basis: "own_and_grants" | "dated_value") => {
    const raw = structuredClone(ws.catalog);
    const item = record(raw, "synthetic-product-1", "product");
    const example = record(raw, "synthetic-fixed-fee", "parameter");
    const { hash: _, ...rest } = example;
    const parameter = { ...rest, id: "synthetic-guarantee", hash: "", citations: [{ source, locator: "Fixture evidence" }],
      data: { ...example.data, unit: "ratio" as const, value: { class: "B" as const, value: rate, reason: "Fixture guarantee ratio" } } };
    raw.records.push(parameter);
    raw.current.push(reference(parameter));
    item.citations.push({ source, locator: "Fixture guarantee evidence" });
    item.data.guarantee = { kind, rate: reference(parameter), basis, appliesAt: "contract_maturity", referenceDate: kind === "value_protection_target" ? date : null, evidence: source };
    const parsed = reseal(raw);
    const tariff = reference(record(parsed, "synthetic-tariff-1", "tariff"));
    return { m: modelCatalog(parsed, "internal"), path: { ...ws.paths[0], facts: [fact(tariff, "contribution_guarantee")], product: {
      product: reference(record(parsed, "synthetic-product-1", "product")), tariff,
    } } };
  };
  const guarantee = productFor("contribution_guarantee", 1, "own_and_grants");
  const pro = productFor("value_protection_target", .8, "dated_value");
  const guarantee80 = productFor("contribution_guarantee", .8, "own_and_grants");
  const request: Preference = { id: "pref", criterion: "exclude_guarantee", answer: "explicit_requirement", hardness: "explicit_hard",
    revision: "p1", stichtag: date, requirementBasis: "own_and_grants", requiredScope: "contribution_guarantee" };
  const assess = (p: Preference, path: typeof ws.paths[0], model: ReturnType<typeof modelCatalog>,
    current = path.product.tariff.hash) => assessPreference(p, {
    preferenceId: p.id, preferenceRevision: p.revision, tariffId: path.product.tariff.id, productId: path.product.product.id,
    tariffVersion: path.product.tariff.hash, comparisonRevision: "cmp", stichtag: p.stichtag,
    requirementBasis: p.requirementBasis, requiredScope: p.requiredScope, feature: tariffFeature(path, model, p), bankChannel: "open",
  }, current);
  assert.equal(assess({ ...request, answer: "none_required", hardness: "soft" }, guarantee.path, guarantee.m).status, "orientation");
  assert.equal(assess(request, guarantee.path, guarantee.m).status, "B_MISMATCH");
  assert.equal(assess({ ...request, hardness: "revoked", revision: "p2" }, guarantee.path, guarantee.m).status, "orientation");
  const minimum = { ...request, criterion: "minimum_guarantee" as const };
  assert.equal(assess(minimum, pro.path, pro.m).status, "O");
  assert.equal(assess(minimum, { ...pro.path, facts: [fact(pro.path.product.tariff, "value_protection_only")] }, pro.m).status, "B_MISMATCH");
  assert.equal(assess(minimum, guarantee80.path, guarantee80.m).status, "B_MATCH");
  assert.equal(assess(minimum, guarantee80.path, guarantee80.m, "another-tariff-hash").status, "O");
  assert.equal(assess({ ...minimum, stichtag: "2028-12-31" }, guarantee80.path, guarantee80.m).status, "O");
  const payout = { ...request, criterion: "both_payouts_same_tariff" as const, requiredScope: "same_tariff", requirementBasis: "fund_plan_and_life_annuity" };
  const tariff = guarantee.path.product.tariff;
  const incomplete = { ...guarantee.path, facts: [fact(tariff, "life_annuity")] };
  assert.equal(assess({ ...payout, answer: "compare", hardness: "soft" }, incomplete, guarantee.m).status, "orientation");
  assert.equal(assess(payout, incomplete, guarantee.m).status, "O");
  const complete = { ...guarantee.path, facts: [fact(tariff, "life_annuity"), fact(tariff, "fund_plan")] };
  const paths = assess(payout, complete, guarantee.m);
  assert.equal(paths.status, "B_MATCH");
  assert.equal(paths.bankChannel, "open");
  assert.equal(assess(payout, { ...complete, facts: [fact(tariff, "life_annuity"), fact(tariff, "fund_plan", "2026-12-31")] }, guarantee.m).status, "O");
  assert.equal(assess(minimum, { ...guarantee80.path, facts: guarantee.path.facts }, guarantee80.m).status, "O");
  assert.equal(assess(minimum, { ...guarantee80.path, facts: [{ ...guarantee80.path.facts[0], source: { ...source, hash: "stale" } }] }, guarantee80.m).status, "O");
  assert.equal(assess(payout, { ...complete, facts: [fact(tariff, "life_annuity"), fact(guarantee80.path.product.tariff, "fund_plan")] }, guarantee.m).status, "O");
  assert.equal(preferenceMatches(products.find(p => p.id === "garantie")!, { ...emptyProductAnswers, protection: "none" }).protection, null);
  assert.equal(calculateCurve(initial.savings, scenario, null, null).status, "computed");
});

test("R90-N4: disjoint B/S own events, overlap gating, and immutable payment identities", () => {
  const plan = emptyCustomerPlan();
  const regular = DEFAULT_TIMELINE_DRAFT;
  const holdings: TimelineDraft = { ...regular, mode: "holdings_only" };
  const p = personYear({ children: [], contracts: [{ id: "V1", ownCents: 15000, eligibility: B }] });
  const source = fundingFile([p]);
  const recorded = { id: "posted-90", contractId: "V1", kind: "regular", month: "2027-08", cents: 9000, amountEvidence: B };
  const scenario = { id: "planned-60", contractId: "V1", kind: "regular", month: "2027-10", cents: 6000, amountEvidence: S };
  const data = readFundingEvidence({ ...source, ownPayments: [recorded, scenario] });
  const basis = importBoundFunding(plan, regular, data, null);
  const own = (changed = plan, timing = regular, bound = basis) =>
    effectiveOwnPayments(changed, resolvePremiumTimeline(changed, timing, null), bound);
  assert.deepEqual(own().events, [recorded, scenario]);
  assert.deepEqual(own(plan, holdings).events, [recorded]);
  const ws = syntheticPremiumWorkspace(), path = ws.paths[0];
  const catalog = modelCatalog(ws.catalog, "internal");
  const product = { paths: ws.paths, catalog, configurations: { [productPathKey(path)]: selectProductOption(path, 0) } };
  const date = resolvePremiumTimeline(plan, holdings, null);
  const draft = buildPremiumDraft(plan, "n4-m1-m2", "revision-1", DEFAULT_PREMIUM_TERMS, null, date, basis, product);
  const result = publish(createPremiumSession({ catalog: ws.catalog, rights: ws.rights, scope: "internal" }), draft);
  const models = result.subresults.flatMap(item => item.result.status === "computed" ? [item.result.value] : []);
  for (const mode of ["NEUTRAL", "M1", "M2"]) {
    const model = models.find(item => item.modelMode === mode);
    assert.ok(model, mode);
    assert.deepEqual(model.ownPaymentEvents, [recorded], mode);
  }
  const revised = editMonthlyContribution(plan, { ...plan.capital, monthly: "125" });
  assert.equal(own(revised).issue, "OWN_PLAN_OVERLAP_OPEN");
  assert.equal(own(revised).events, null);
  assert.deepEqual(own(revised, holdings).events, [recorded]);

  const conflictData = readFundingEvidence({ ...source, ownPayments: [recorded, { ...scenario, month: recorded.month }] });
  assert.equal(own(plan, regular, importBoundFunding(plan, regular, conflictData, null)).issue, "OWN_PLAN_OVERLAP_OPEN");
  const sameMonthDifferentContract = readFundingEvidence({ ...source, personYears: [{ ...p, contracts: [
    { id: "V1", ownCents: 9000, eligibility: B }, { id: "V2", ownCents: 6000, eligibility: B },
  ] }], ownPayments: [recorded, { ...scenario, contractId: "V2", month: recorded.month }] });
  assert.equal(own(plan, regular, importBoundFunding(plan, regular, sameMonthDifferentContract, null)).events?.length, 2);

  const laterDossier = readFundingEvidence({ ...source, personYears: [], ownPayments: null }, data);
  assert.deepEqual(laterDossier.bookedOwnPayments, [recorded]);
  assert.throws(() => readFundingEvidence({ ...source, ownPayments: [
    { ...recorded, amountEvidence: S }, scenario,
  ] }, data), /IDENTITY_COLLISION/);
  const startBooked = { ...recorded, month: plan.capital.start };
  const withOpening = readFundingEvidence({ ...source, ownPayments: [startBooked, scenario], opening: {
    id: "included-opening", composition: "known", includedBookingIds: [], includedOwnPaymentIds: [startBooked.id],
  } });
  const withBalance = { ...plan, capital: { ...plan.capital, initial: "1000" } };
  const opened = importBoundFunding(withBalance, regular, withOpening, null);
  assert.deepEqual(own(withBalance, regular, opened).events, [scenario]);
  assert.deepEqual(opened.data.bookedOwnPayments, [startBooked]);
});

test("R90-N4: a payment revision rejects the prior operation and leaves booked remainder open", async () => {
  const plan = emptyCustomerPlan();
  const timing = DEFAULT_TIMELINE_DRAFT;
  const timeline = resolvePremiumTimeline(plan, timing, null);
  const p = personYear({ children: [], contracts: [{ id: "V1", ownCents: 15000, eligibility: B }],
    allocations: [allocation("base", "V1", 7500)] });
  const booked = confirmedTransfer(p, 2500, "V1", "2027-07");
  const source = fundingFile([p]);
  const chosenSchedule = { version: "n4-schedule", firstYear: 2027, lastYear: 2027,
    events: [{ personId: p.personId, year: p.year, component: "base", childId: null, contractId: "V1",
      month: "2027-10", cents: 7500, confirmedBookingIds: [] }] };
  const initial = readFundingEvidence({ ...source, chosenSchedule });
  const bound = importBoundFunding(plan, timing, initial, null);
  assert.ok(bound.activation);
  const update = readFundingEvidence({ ...source, chosenSchedule, bookings: [booked] }, initial);
  assert.equal(importBoundFunding(plan, timing, update, bound).activation, null);
  const store = createPremiumSession({ rights: allowedChannels, scope: "internal" });
  const make = (revision: string, draft = plan, evidence = bound) =>
    buildPremiumDraft(draft, "n4", revision, DEFAULT_PREMIUM_TERMS, null, timeline, evidence);
  assert.equal(store.edit("n4", "old", null, () => make("old")).issue, null);
  const snapshot = store.commit(store.reserve()!)!;
  assert.equal(snapshot.complete, true);
  const fixed = store.commitOperation(store.reserveOperation("fix")!);
  assert.ok(fixed);
  const operation = store.reserveOperation("csv");
  assert.ok(operation);
  const revised = editMonthlyContribution(plan, { ...plan.capital, monthly: "125" });
  assert.equal(retainHypothesis(revised, timing, bound)?.activation, null);
  store.edit("n4", "changed", null, () => make("changed", revised));
  assert.equal(await store.commitDocument(operation), null);
  assert.equal(store.reserveOperation("csv"), null);
  const pending = importBoundFunding(plan, timing, update, bound);
  const model = make("pending", plan, pending);
  const projection = deriveFunding(model.savings.funding!, { from: timeline.valuationStart, through: timeline.valuationEnd, lastFundingYear: null });
  assert.deepEqual(projection.perspectives.BEDINGT_KOMBINIERT.payments.map(event => event.cents), [2500]);
  assert.ok(projection.perspectives.BEDINGT_KOMBINIERT.issues.some(issue => issue.reason === "CLAIM_REMAINDER_OPEN"));
});

const n5Dated = DEFAULT_TIMELINE_DRAFT;
const n5Age: TimelineDraft = { ...n5Dated, mode: "end_age", endAge: "48", birthMonth: "1" };
const n5Holdings: TimelineDraft = { ...n5Dated, mode: "holdings_only" };
const n5Default = emptyCustomerPlan();
const n5Plan = { ...n5Default, birthYear: "1980", capital: { ...n5Default.capital, initial: "1000", end: "2027-12" } };
const n5Person = personYear({ children: [], contracts: [{ id: "V1", ownCents: 15000, eligibility: B }],
  allocations: [allocation("base", "V1", 7500)] });
const n5Booked = { ...fundingFile([n5Person]).ownPayments[0], month: "2027-08", kind: "regular" };
const n5Schedule = { version: "funding-v1", firstYear: 2027, lastYear: 2027, events: [{
  personId: "P", year: 2027, component: "base", childId: null, contractId: "V1", month: "2027-10", cents: 7500, confirmedBookingIds: [],
}] };
const n5File = { ...fundingFile([n5Person]), ownPayments: [n5Booked], chosenSchedule: n5Schedule };
const n5Dates = (timing = n5Dated, plan = n5Plan) => resolvePremiumTimeline(plan, timing, null);
const n5Own = (bound: BoundFundingEvidence, timing = n5Dated, plan = n5Plan) => effectiveOwnPayments(plan, n5Dates(timing, plan), bound);
const n5Import = (input: unknown, previous: BoundFundingEvidence | null = null, timing = n5Dated, plan = n5Plan) =>
  importBoundFunding(plan, timing, readFundingEvidence(input, previous?.data), previous);
const n5Choose = (bound: BoundFundingEvidence, timing = n5Dated) =>
  ({ ...bound, activation: hypothesisBinding(n5Plan, n5Dates(timing), bound) });
const n5Draft = (revision: string, evidence: BoundFundingEvidence, timing = n5Dated) =>
  buildPremiumDraft(n5Plan, "n5", revision, { ...DEFAULT_PREMIUM_TERMS, totalReturn: "0" }, null, n5Dates(timing), evidence);
const n5Neutral = (snapshot: ReturnType<typeof publish>, side: "BEDINGT_KOMBINIERT" | "NUR_BELEGTE_HISTORIE") =>
  snapshot.subresults.flatMap(({result}) => result.status === "computed" ? [result.value] : [])
    .find(curve => curve.curveId === "NEUTRAL:" + side + ":0");

test("R90-N5 A/D: reconcile the merged annual ledger, preserve the booked partial and recover only on a sound basis", async () => {
  const store = createPremiumSession({ rights: allowedChannels, scope: "internal" });
  const initial = n5Import(n5File);
  const prior = publish(store, n5Draft("initial", initial));
  const complete = n5Neutral(prior, "BEDINGT_KOMBINIERT")!;
  assert.deepEqual(complete.end, { status: "computed", cents: 122500 });
  assert.deepEqual(complete.ownPaymentEvents, [n5Booked]);
  assert.deepEqual(complete.grantEvents.map(e => [e.contractId, e.month, e.cents]), [["V1", "2027-10", 7500]]);
  assert.ok(store.commitOperation(store.reserveOperation("fix")!));
  const document = await store.commitDocument(store.reserveOperation("pdf")!);
  assert.ok(document);
  const bytes = store.readDocument(document.id, "n5")!.bytes;
  const stale = store.reserveOperation("csv");
  assert.ok(stale);

  const conflicting = { ...n5File, ownPayments: [{ ...n5Booked, id: "new-plan", month: "2027-10", amountEvidence: S }] };
  let bound = n5Import(conflicting, initial);
  for (const timing of [n5Dated, n5Age, { ...n5Holdings, valuationEnd: "2027-06" }, n5Dated]) {
    const retained = retainHypothesis(n5Plan, timing, bound)!;
    bound = n5Import(conflicting, retained, timing);
    assert.deepEqual(bound.data.bookedOwnPayments, [n5Booked]);
    assert.equal(n5Own(bound, timing).issue, "OWN_CONTRACT_YEAR_OPEN");
    assert.equal(n5Choose(bound, timing).activation, null);
    const open = publish(store, n5Draft("open-" + timing.mode, bound, timing));
    assert.equal(open.complete, false);
    assert.equal(store.reserveOperation("fix"), null);
    assert.equal(store.reserveOperation("pdf"), null);
    const history = n5Neutral(open, "NUR_BELEGTE_HISTORIE");
    if (timing.mode === "holdings_only") assert.equal(history, undefined);
    else {
      assert.deepEqual(history?.ownPaymentEvents, [n5Booked]);
      assert.deepEqual(history?.end, { status: "computed", cents: 115000 });
    }
  }
  assert.equal(await store.commitDocument(stale), null);
  assert.deepEqual(store.readDocument(document.id, "n5")!.bytes, bytes);
  const workspace = syntheticPremiumWorkspace(), path = workspace.paths[0];
  const product = { paths: workspace.paths, catalog: modelCatalog(workspace.catalog, "internal"),
    configurations: { [productPathKey(path)]: selectProductOption(path, 0) } };
  const affected = buildPremiumDraft(n5Plan, "n5", "open-product", DEFAULT_PREMIUM_TERMS, null, n5Dates(), bound, product);
  for (const mode of ["M1", "M2"]) {
    const curve = affected.curves.find(curve => curve.model.mode === mode);
    assert.equal(curve?.blocked?.reason, "OWN_CONTRACT_YEAR_OPEN");
  }

  const corrected = n5Import({ ...n5File, ownPayments: [] }, bound);
  assert.deepEqual(n5Own(corrected).events, [n5Booked]);
  assert.equal(corrected.activation, null);
  const reopened = publish(store, n5Draft("proof", n5Choose(corrected)));
  assert.ok(reopened.complete);
  assert.notEqual(reopened.comparisonRevision, prior.comparisonRevision);
  assert.deepEqual(n5Neutral(reopened, "BEDINGT_KOMBINIERT")?.end, { status: "computed", cents: 122500 });
});

test("R90-N5 A: identity, contract, person and year are distinct from modeled months", () => {
  const implicit = n5Import({ ...n5File, ownPayments: null });
  assert.equal(n5Own(implicit).issue, "OWN_CONTRACT_YEAR_OPEN"); // The draft's 1,200 EUR cannot support a 150 EUR dossier basis.
  assert.equal(implicit.activation, null);
  const matching = personYear({ children: [], contracts: [{ id: "V1", ownCents: 120000, eligibility: B }] });
  const legacy = n5Import({ ...fundingFile([matching]), ownPayments: null });
  assert.equal(n5Own(legacy).events?.reduce((sum, event) => sum + event.cents, 0), 120000);

  const first = { ...n5Booked, cents: 9000 };
  const plan = { ...n5Booked, id: "disjoint-60", month: "2027-10", cents: 6000, amountEvidence: S };
  const person90 = { ...n5Person, contracts: [{ id: "V1", ownCents: 9000, eligibility: B }],
    allocations: [allocation("base", "V1", 4500)] };
  const previous = n5Import({ ...fundingFile([person90]), ownPayments: [first] });
  const compatible = n5Import({ ...n5File, ownPayments: [plan] }, previous);
  assert.deepEqual(n5Own(compatible).events, [first, plan]);
  const equivalent = { ...n5File, ownPayments: [plan, first] };
  const canonical = n5Import(equivalent, compatible);
  assert.equal(n5Import({ ...equivalent, ownPayments: [first, plan, first] }, canonical), canonical);
  assert.equal(n5Own(n5Import({ ...equivalent, ownPayments: [first, { ...plan, month: first.month }] }, canonical)).issue,
    "OWN_PLAN_OVERLAP_OPEN");
  assert.throws(() => n5Import({ ...equivalent, ownPayments: [{ ...first, cents: 9001 }, plan] }, canonical), /IDENTITY_COLLISION/);
  const shorter = { ...n5Plan, capital: { ...n5Plan.capital, end: "2027-09" } };
  const extended = { ...n5Dated, valuationEnd: "2027-12" };
  assert.equal(n5Own(n5Import(equivalent, null, extended, shorter), extended, shorter).issue, "OWN_CONTRACT_YEAR_OPEN");
  const owner = { ...n5Person, personId: "other" };
  assert.equal(n5Own(n5Import({ ...fundingFile([owner]), ownPayments: [n5Booked] }, n5Import(n5File))).issue, "OWN_CONTRACT_YEAR_OPEN");

  const other = personYear({ year: 2028, ruleVersion: "estg-2028-v1", children: [], contracts: [{ id: "V2", ownCents: 6000, eligibility: B }] });
  const grant = confirmedTransfer(n5Person, 7500, "V1", "2028-08");
  const laterOwn = { ...plan, contractId: "V2", month: "2028-10", kind: "special" };
  const separate = { ...fundingFile([person90, other]), ownPayments: [laterOwn] };
  const earlier = n5Import({ ...n5File, bookings: [grant] });
  const shifted = n5Import(separate, n5Import({ ...fundingFile([person90]), ownPayments: [first] }));
  assert.deepEqual(n5Own(shifted).events, [first]); // October 2028 is outside the modeled window.
  assert.deepEqual(n5Own(shifted, { ...n5Dated, valuationEnd: "2028-12" }).events, [first, laterOwn]);
  const historical = deriveFunding(earlier.data.register, { from: "2028-01", through: "2028-12", lastFundingYear: null });
  assert.deepEqual(historical.perspectives.NUR_BELEGTE_HISTORIE.payments.map(e => [e.contractId, e.month, e.cents]),
    [["V1", "2028-08", 7500]]);
  const sameContractNextYear = { ...other, contracts: [{ id: "V1", ownCents: 6000, eligibility: B }] };
  assert.equal(n5Own(n5Import({ ...fundingFile([person90, sameContractNextYear]),
    ownPayments: [{ ...laterOwn, contractId: "V1" }] }, previous)).issue, null);
});

test("R90-N5 B/D: opening evidence stays bound independently of valuation and reimports", () => {
  const january = { ...n5Booked, month: "2027-01" };
  const proof = (id: string, ...includedOwnPaymentIds: string[]) =>
    ({ id, composition: "known", includedBookingIds: [], includedOwnPaymentIds });
  const invalid = { ...n5File, opening: proof("future", n5Booked.id) };
  let bound = n5Import(invalid, null, n5Holdings);
  for (const end of ["2027-12", "2027-06", "2027-12"]) {
    const timing = { ...n5Holdings, valuationEnd: end };
    bound = n5Import(invalid, bound, timing);
    assert.equal(n5Own(bound, timing).issue, "OWN_OPENING_OVERLAP_OPEN");
    assert.throws(() => n5Draft("invalid-" + end, bound, timing), /OWN_OPENING_OVERLAP_OPEN/);
  }
  const documented = n5Import({ ...n5File, opening: proof("excluded") }, bound, n5Holdings);
  assert.deepEqual(n5Own(documented, { ...n5Holdings, valuationEnd: "2027-06" }).events, []);
  assert.deepEqual(n5Own(documented, n5Holdings).events, [n5Booked]);

  const jan = { ...n5File, ownPayments: [january], opening: proof("start", january.id) };
  const start = n5Import(jan);
  assert.deepEqual(n5Own(start).events, []);
  assert.deepEqual(start.data.bookedOwnPayments, [january]);
  const startsLater = { ...n5Plan, capital: { ...n5Plan.capital, start: "2027-02" } };
  const laterProof = n5Import({ ...jan, opening: proof("preceding", january.id) }, start, n5Dated, startsLater);
  assert.deepEqual(n5Own(laterProof, n5Dated, startsLater).events, []);
  assert.deepEqual(laterProof.data.bookedOwnPayments, [january]);
  const zero = { ...n5Plan, capital: { ...n5Plan.capital, initial: "0" } };
  assert.equal(n5Own(n5Import(jan, null, n5Dated, zero), n5Dated, zero).issue, "OWN_OPENING_OVERLAP_OPEN");
  const edited = { ...n5Plan, capital: { ...n5Plan.capital, initial: "1100" } };
  assert.equal(n5Own(n5Import(jan, start, n5Dated, edited), n5Dated, edited).issue, "OWN_OPENING_OVERLAP_OPEN");
  const replaced = n5Import({ ...jan, opening: proof("new-start", january.id) }, start, n5Dated, edited);
  assert.deepEqual(n5Own(replaced, n5Dated, edited).events, []);
  const replay = n5Import(jan, replaced, n5Dated, edited);
  assert.equal(n5Own(replay, n5Dated, edited).issue, "OWN_OPENING_OVERLAP_OPEN");
  assert.throws(() => n5Import({ ...jan, opening: proof("start") }, replaced), /OWN_OPENING_VERSION_REUSED/);

  const wrong = { ...january, id: "foreign", contractId: "NOT-IN-DOSSIER", cents: 9000 };
  const foreign = n5Import({ ...jan, ownPayments: [january, wrong], opening: proof("foreign", wrong.id) });
  assert.equal(n5Own(foreign).issue, "OWN_OPENING_OVERLAP_OPEN");
  assert.equal(foreign.data.bookedOwnPayments.find(e => e.id === wrong.id)?.contractId, "NOT-IN-DOSSIER");
  for (const refs of [["unknown"], [january.id, january.id]]) {
    assert.throws(() => n5Import({ ...jan, opening: proof("bad-reference", ...refs) }), /OWN_OPENING_REFERENCE_OPEN/);
  }
});

test("R90-N5 C: identical dates do not retain either hypothesis after a change of plan type", () => {
  assert.deepEqual(n5Dates().contributions, n5Dates(n5Age).contributions);
  const original = n5Import(n5File);
  assert.ok(original.activation);
  assert.equal(retainHypothesis(n5Plan, { ...n5Dated }, original), original);
  assert.equal(n5Import(n5File, original), original);
  const off = retainHypothesis(n5Plan, n5Age, original)!;
  assert.equal(off.activation, null);
  assert.equal(n5Import(n5File, off, n5Age).activation, null);
  assert.equal(retainHypothesis(n5Plan, n5Dated, off)?.activation, null);
  const fresh = n5Choose(off, n5Age);
  assert.ok(fresh.activation);
  for (const timing of [n5Dated, n5Holdings]) assert.equal(retainHypothesis(n5Plan, timing, fresh)?.activation, null);
  const confirmed = { ...n5Plan, funding: "checked" as const, children: "no" as const, evidence: { ...n5Plan.evidence,
    year: 2027, entitlement: "direct_confirmed" as const, regime: "new_confirmed" as const, contract: "single_eligible_confirmed" as const,
    childrenStatus: "none_confirmed" as const, contributionConfirmed: true } };
  const active = timedPaymentBasis(confirmed, n5Dated);
  const manual = selectScenarioFunding(active.effective!, "n5-manual", "2027-10", active.timeline!);
  assert.ok(manual);
  assert.equal(matchingFunding(active.effective!, manual, active.timeline), manual);
  assert.equal(matchingFunding(active.effective!, manual, n5Dates(n5Age, confirmed)), null);
});

test("R90-N6 K01/K04-K07: disputed annual evidence survives omissions and needs an evidenced resolution", async () => {
  const second = { ...n5Booked, id: "second-posted", month: "2027-09" };
  const other = personYear({ personId: "Q", children: [], contracts: [{ id: "V2", ownCents: 15000, eligibility: B }],
    allocations: [allocation("base", "V2", 7500)] });
  const alternative = { ...fundingFile([other]), ownPayments: [{ ...second, id: "draft-v2", contractId: "V2", amountEvidence: S }],
    chosenSchedule: { ...n5File.chosenSchedule, version: "alternate-v2", events: n5File.chosenSchedule.events.map(event =>
      ({ ...event, personId: "Q", contractId: "V2" })) } };
  const corrected = personYear({ ...n5Person, contracts: [{ id: "V1", ownCents: 30000, eligibility: B }],
    allocations: [allocation("base", "V1", 15000)] });
  const proof = { ...fundingFile([corrected]), ownPayments: [], chosenSchedule: {
    ...n5File.chosenSchedule, version: "corrected-v1", events: n5File.chosenSchedule.events.map(event => ({ ...event, cents: 15000 })),
  } };
  const store = createPremiumSession({ rights: allowedChannels, scope: "internal" });
  const initial = n5Import(n5File);
  publish(store, n5Draft("n6-initial", initial));
  assert.ok(store.commitOperation(store.reserveOperation("fix")!));
  const pdf = (await store.commitDocument(store.reserveOperation("pdf")!))!;
  const csv = (await store.commitDocument(store.reserveOperation("csv")!))!;
  const bytes = [pdf, csv].map(file => store.readDocument(file.id, "n5")!.bytes);
  const stale = store.reserveOperation("pdf")!;
  const conflict = n5Import({ ...n5File, ownPayments: [second] }, initial);

  const timings = [n5Dated, { ...n5Holdings, valuationEnd: "2027-06" }, n5Age,
    { ...n5Holdings, valuationEnd: "2027-08" }, n5Dated];
  for (const reverse of [false, true]) {
    let bound = conflict;
    for (const [index, timing] of (reverse ? [...timings].reverse() : timings).entries()) {
      const next = index % 2 ? { ...alternative, personYears: [], ownPayments: null, chosenSchedule: null } : alternative;
      bound = n5Import(next, retainHypothesis(n5Plan, timing, bound), timing);
      assert.equal(n5Own(bound, timing).issue, "OWN_CONTRACT_YEAR_OPEN");
      assert.deepEqual(bound.data.bookedOwnPayments, [n5Booked, second]);
      assert.equal(bound.activation, null);
      assert.equal(n5Choose(bound, timing).activation, null);
      assert.equal(publish(store, n5Draft("open-" + reverse + index, bound, timing)).complete, false);
      for (const operation of ["fix", "csv", "pdf"] as const) assert.equal(store.reserveOperation(operation), null);
    }
    for (const dossier of [{ ...n5File, ownPayments: null }, { ...n5File, ownPayments: null }, { ...proof,
      personYears: [{ ...corrected, contractScope: S }] }]) {
      // A matching amount alone cannot resolve a recorded discrepancy.
      bound = n5Import({ ...dossier, chosenSchedule: null }, bound);
      assert.equal(bound.data.openOwnYears.get(JSON.stringify(["V1", 2027]))?.reason, "OWN_CONTRACT_YEAR_OPEN");
      assert.equal(n5Own(bound).events, null);
    }
    bound = n5Import({ ...proof, chosenSchedule: null }, bound);
    assert.equal(n5Own(bound).issue, null);
    bound = n5Import(proof, bound);
    assert.ok(bound.activation);
    const fixed = publish(store, n5Draft("n6-recovery", bound));
    assert.equal(fixed.complete, true);
    assert.deepEqual(n5Neutral(fixed, "BEDINGT_KOMBINIERT")?.end, { status: "computed", cents: 145000 });
  }
  assert.equal(await store.commitDocument(stale), null);
  assert.deepEqual([pdf, csv].map(file => store.readDocument(file.id, "n5")!.bytes), bytes);
});

test("R90-N6 K02/K03/K04: equivalent imports have one identity across permutations and abbreviated proof lists", () => {
  const others = ["V2", "V3"].map(contract => personYear({ ...n5Person, personId: contract, children: [],
    contracts: [{ id: contract, ownCents: 15000, eligibility: B }], allocations: [allocation("base", contract, 7500)] }));
  const people = [n5Person, ...others];
  const bookings = others.map((person, index) => confirmedTransfer(person, 7500, person.personId, index ? "2027-07" : "2027-06"));
  const own = [n5Booked, ...fundingFile(others).ownPayments.map(event => ({ ...event, month: "2027-08" }))];
  const raw = { ...fundingFile(people, bookings), ownPayments: own, chosenSchedule: n5File.chosenSchedule };
  const first = n5Import(raw);
  assert.ok(first.activation);
  const permutations = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const order of permutations) {
    const permutation = { ...raw, personYears: order.map(i => people[i]), ownPayments: order.map(i => own[i]),
      bookings: order[0] === 0 ? bookings : [...bookings].reverse() };
    assert.equal(n5Import(permutation).data.register.registerVersion, first.data.register.registerVersion);
    assert.equal(n5Import(permutation, first), first);
    assert.equal(n5Import({ ...permutation, bookings: [], ownPayments: [] }, first), first);
  }
  const newMetadata = calculatePersonalFunding([personYear({ ...n5Person, personId: "unattached", children: [] })])[0].claims;
  const extended = n5Import({ ...raw, historicClaims: newMetadata }, first);
  assert.equal(extended.data.register.registerVersion, first.data.register.registerVersion);
  assert.equal(extended.activation, first.activation);
  assert.ok(extended.data.register.claims.length > first.data.register.claims.length);

  const changed = n5Import({ ...raw, bookings: [...bookings, { ...bookings[0], id: "documented-addition",
    externalId: "another-statement", cents: 0 }] }, first);
  assert.equal(changed.activation, null);
  assert.equal(n5Import(raw, changed).activation, null);
  const withPayout = { ...n5Dated, payoutMonth: "2029-01", endAge: "99" };
  assert.equal(retainHypothesis(n5Plan, withPayout, first), first);
  const edited = { ...n5Plan, capital: { ...n5Plan.capital, initial: "1100" } };
  assert.equal(retainHypothesis(edited, n5Dated, first)?.activation, null);
  assert.equal(n5Import(raw, retainHypothesis(edited, n5Dated, first), n5Dated, edited).activation, null);
  const result = publish(createPremiumSession({ rights: allowedChannels, scope: "internal" }), n5Draft("permuted", first));
  assert.deepEqual(n5Neutral(result, "BEDINGT_KOMBINIERT")?.end, { status: "computed", cents: 167500 });
});

test("R90-N6 K02: contract and part permutations preserve identities and v1 booking references", () => {
  const split = personYear({ ...n5Person, contracts: [{ id: "V2", ownCents: 6000, eligibility: B },
    { id: "V1", ownCents: 9000, eligibility: B }], allocations: [allocation("base", "V2", 3000), allocation("base", "V1", 4500)] });
  const canonicalBooking = confirmedTransfer(split, 4500, "V1", "2027-08");
  const legacyClaim = calculatePersonalFunding([split], true)[0].claims[0];
  const legacyBooking = { ...canonicalBooking, claimVersion: claimVersion(legacyClaim) };
  assert.notEqual(legacyBooking.claimVersion, canonicalBooking.claimVersion);
  const source = fundingFile([split], [legacyBooking]);
  const data = readFundingEvidence(source);
  assert.equal(data.register.booked[0].claimVersion, legacyBooking.claimVersion);
  assert.equal(deriveFunding(data.register, window).perspectives.NUR_BELEGTE_HISTORIE.payments[0].id, legacyBooking.id);
  const reversed = { ...split, contracts: [...split.contracts].reverse(), allocations: [...split.allocations].reverse() };
  assert.equal(readFundingEvidence({ ...source, personYears: [reversed] }, data), data);
  const canonicalSource = fundingFile([split], [canonicalBooking]);
  assert.equal(readFundingEvidence(canonicalSource).register.registerVersion,
    readFundingEvidence({ ...canonicalSource, personYears: [reversed] }).register.registerVersion);
});

test("R90-N6 K01/K05: an ambiguous opening cannot be cleared by a grant-only opening or valuation truncation", () => {
  const bad = { id: "n6-future", composition: "known", includedBookingIds: [], includedOwnPaymentIds: [n5Booked.id] };
  const start = n5Import({ ...n5File, opening: bad });
  const omitted = n5Import({ ...n5File, opening: { id: "n6-grant-only", composition: "known", includedBookingIds: [] } }, start);
  const pending = n5Import({ ...n5File, opening: { id: "n6-unverified", composition: "open", includedBookingIds: [] } }, omitted);
  for (const bound of [start, omitted, pending, n5Import(n5File, pending)]) {
    for (const timing of [n5Age, n5Holdings, { ...n5Holdings, valuationEnd: "2027-06" }, n5Dated]) {
      assert.equal(n5Own(bound, timing).issue, "OWN_OPENING_OVERLAP_OPEN");
      assert.equal(n5Choose(bound, timing).activation, null);
    }
  }
  const resolved = n5Import({ ...n5File, opening: { ...bad, id: "n6-grounded", includedOwnPaymentIds: [] } }, pending);
  assert.deepEqual(n5Own(resolved).events, [n5Booked]);
  assert.equal(resolved.activation, null);
  assert.ok(n5Choose(resolved).activation);
});

test("R90-N6 K01/K05: omitted successors and truncated windows cannot clear an unallocated grant reversal", () => {
  const files = childReversalDossiers();
  const plan = { ...n5Plan, capital: { ...n5Plan.capital, start: "2030-01", end: "2030-12" } };
  const importForPlan = (input: unknown, previous: BoundFundingEvidence | null = null) => n5Import(input, previous, n5Dated, plan);
  const initial = importForPlan(files.before);
  assert.ok(initial.activation);
  const pending = importForPlan(files.pending, initial);
  assert.ok(pending.data.grantConflicts.some(issue => issue.reason === "BOOKING_ALLOCATION_OPEN"));
  const omitted = importForPlan({ ...files.pending, personYears: [], bookings: [], ownPayments: [], chosenSchedule: null }, pending);
  const store = createPremiumSession({ rights: allowedChannels, scope: "internal" });
  for (const timing of [n5Dated, { ...n5Holdings, valuationEnd: "2030-01" }]) {
    const timeline = n5Dates(timing, plan);
    const draft = buildPremiumDraft(plan, "r90-n6", "grant-reversal", DEFAULT_PREMIUM_TERMS, null, timeline, omitted);
    assert.equal(publish(store, draft).complete, false);
    assert.ok(omitted.data.grantConflicts.some(issue => issue.path === files.supplemental.id));
    assert.equal(store.reserveOperation("pdf"), null);
  }
  assert.ok(importForPlan(files.corrected, omitted).activation);
});

test("R90-N6 K01/K04: a missing plan cannot settle an overlapping draft; a one-off date is material", () => {
  const scenario = { ...n5Booked, id: "duplicate-planned-occurrence", amountEvidence: S };
  const overlap = n5Import({ ...n5File, ownPayments: [n5Booked, scenario] });
  assert.equal(n5Own(overlap).issue, "OWN_PLAN_OVERLAP_OPEN");
  let pending = overlap;
  for (const input of [{ ...n5File, ownPayments: null }, { ...n5File, ownPayments: null }]) {
    pending = n5Import(input, pending);
    assert.equal(n5Own(pending).events, null);
    assert.equal(n5Choose(pending).activation, null);
  }
  const resolved = n5Import({ ...n5File, ownPayments: [] }, pending);
  assert.equal(n5Own(resolved).issue, null);
  assert.ok(n5Choose(resolved).activation);

  const withSpecial = { ...n5Plan, capital: { ...n5Plan.capital, oneOffEnabled: true, oneOff: "25", oneOffMonth: "2027-04" } };
  const before = n5Import(n5File, null, n5Dated, withSpecial);
  const edited = { ...withSpecial, capital: { ...withSpecial.capital, oneOffMonth: "2027-05" } };
  assert.ok(before.activation);
  assert.equal(retainHypothesis(edited, n5Dated, before)?.activation, null);
});

test("R90-N7 K01/K03/K05/K07: omitted, empty, shortened and corrected annual evidence", () => {
  const actual = { ...n5Booked, cents: 9000, month: "2027-03" };
  const planned = { ...actual, id: "planned-60", cents: 6000, month: "2027-10", amountEvidence: S };
  const mixed = { ...n5File, ownPayments: [actual, planned] };
  const initial = n5Import(mixed);
  const key = JSON.stringify(["V1", 2027]);
  const store = createPremiumSession({ rights: allowedChannels, scope: "internal" });
  assert.deepEqual(n5Neutral(publish(store, n5Draft("initial-mixed", initial)), "BEDINGT_KOMBINIERT")?.end,
    { status: "computed", cents: 122500 });
  assert.equal(n5Import({ ...mixed, ownPayments: [planned] }, initial), initial);
  const { ownPayments: _omitted, ...withoutCalendar } = mixed;
  assert.throws(() => n5Import(withoutCalendar, initial), /unknown_or_missing_field/);
  const variantInputs = [
    { ...mixed, ownPayments: null }, { ...mixed, ownPayments: [] }, { ...mixed, ownPayments: [actual] },
    { ...mixed, personYears: [], ownPayments: [], chosenSchedule: null },
    { ...mixed, personYears: [], ownPayments: null, chosenSchedule: null },
    { ...mixed, ownPayments: [{ ...planned, cents: 5000 }] },
  ];
  for (const [index, input] of variantInputs.entries()) {
    let bound = n5Import(input, initial);
    assert.equal(bound.data.openOwnYears.get(key)?.personId, "P");
    for (const [step, timing] of [n5Dated, n5Age, { ...n5Holdings, valuationEnd: "2027-02" }, n5Dated].entries()) {
      bound = n5Import(input, retainHypothesis(n5Plan, timing, bound), timing);
      assert.equal(n5Own(bound, timing).issue, "OWN_CONTRACT_YEAR_OPEN");
      assert.deepEqual(bound.data.bookedOwnPayments, [actual]);
      assert.equal(n5Choose(bound, timing).activation, null);
      const state = publish(store, n5Draft(`incomplete-${index}-${step}`, bound, timing));
      assert.equal(state.complete, false);
      assert.deepEqual(n5Neutral(state, "NUR_BELEGTE_HISTORIE")?.end,
        step === 2 ? undefined : { status: "computed", cents: 109000 });
      for (const operation of ["fix", "csv", "pdf"] as const) assert.equal(store.reserveOperation(operation), null);
    }

    const nextActual = { ...planned, id: "posted-60", amountEvidence: B };
    bound = n5Import({ ...mixed, ownPayments: [nextActual], personYears: [], chosenSchedule: null }, bound);
    assert.equal(n5Own(bound).issue, "OWN_CONTRACT_YEAR_OPEN");
    bound = n5Import({ ...mixed, ownPayments: null }, bound);
    assert.equal(n5Own(bound).issue, "OWN_CONTRACT_YEAR_OPEN");
    bound = n5Import({ ...mixed, ownPayments: [], personYears: [{ ...n5Person, contractScope: S }] }, bound);
    assert.equal(n5Own(bound).issue, "OWN_CONTRACT_YEAR_OPEN");
    const explicit = { ...mixed, ownPayments: [], chosenSchedule: { ...n5Schedule, version: "annual-confirmed" } };
    bound = n5Import(explicit, bound);
    assert.equal(n5Own(bound).issue, null);
    assert.deepEqual(bound.data.bookedOwnPayments.map(e => e.id).sort(), [actual.id, nextActual.id].sort());
    assert.ok(bound.activation);
    const corrected = publish(store, n5Draft("corrected-" + index, bound));
    assert.deepEqual(n5Neutral(corrected, "BEDINGT_KOMBINIERT")?.end, { status: "computed", cents: 122500 });
    assert.ok(store.reserveOperation("fix"));
  }

  const completeHistory = n5Import(n5File);
  const omittedBookedOnly = n5Import({ ...n5File, personYears: [], chosenSchedule: null, ownPayments: [] }, completeHistory);
  assert.equal(n5Own(omittedBookedOnly).issue, null);
  assert.deepEqual(n5Own(omittedBookedOnly).booked, [n5Booked]);

  const plannedOnly = n5Import({ ...mixed, ownPayments: [{ ...planned, cents: 15000 }] });
  assert.ok(plannedOnly.activation);
  assert.equal(n5Own(n5Import({ ...mixed, ownPayments: [] }, plannedOnly)).issue, "OWN_CONTRACT_YEAR_OPEN");
  const omittedPlanOnly = n5Import({ ...mixed, personYears: [], ownPayments: [], chosenSchedule: null }, plannedOnly);
  assert.equal(n5Own(omittedPlanOnly).issue, null);
  assert.equal(omittedPlanOnly.activation, null);
});

test("R90-N7 K01/K04/K05/K07: contractual dates stay open independently of calendar arithmetic", () => {
  const plan = { ...n5Plan, capital: { ...n5Plan.capital, end: "2027-06" } };
  const timing = { ...n5Dated, valuationEnd: "2027-12" };
  const actual = { ...n5Booked, id: "term-booked", cents: 9000, month: "2027-04" };
  const late = { ...actual, id: "term-planned", cents: 6000, month: "2027-07", amountEvidence: S };
  const source = { ...n5File, ownPayments: [actual, late] };
  const initial = n5Import(source, null, timing, plan);
  const key = JSON.stringify(["V1", 2027]);
  assert.equal(initial.data.openOwnYears.has(key), false);
  assert.deepEqual(initial.boundOwnYearConflicts.get(key), { personId: "P", requiresCalendar: true });
  assert.equal(n5Own(initial, timing, plan).issue, "OWN_CONTRACT_YEAR_OPEN");
  const stores = [null, [], [late]];
  for (const ownPayments of stores) {
    let bound = n5Import({ ...source, personYears: [], ownPayments, chosenSchedule: null }, initial, n5Holdings, plan);
    assert.equal(n5Own(bound, n5Holdings, plan).issue, "OWN_CONTRACT_YEAR_OPEN");
    assert.deepEqual(bound.boundOwnYearConflicts.get(key), { personId: "P", requiresCalendar: true });
    const moved = { ...late, month: "2027-05" };
    bound = n5Import({ ...source, personYears: [{ ...n5Person, contractScope: S }], ownPayments: [moved] }, bound, timing, plan);
    assert.equal(n5Own(bound, timing, plan).issue, "OWN_CONTRACT_YEAR_OPEN");
    bound = n5Import({ ...source, ownPayments: [moved] }, bound, n5Holdings, plan);
    assert.equal(n5Own(bound, n5Holdings, plan).issue, "OWN_CONTRACT_YEAR_OPEN");
    const corrected = n5Import({ ...source, ownPayments: [moved],
      chosenSchedule: { ...n5Schedule, version: "term-corrected" } }, bound, timing, plan);
    assert.equal(corrected.boundOwnYearConflicts.size, 0);
    assert.deepEqual(n5Own(corrected, timing, plan).events, [actual, moved]);
    const snapshot = publish(createPremiumSession({ rights: allowedChannels, scope: "internal" }),
      buildPremiumDraft(plan, "term", "corrected", { ...DEFAULT_PREMIUM_TERMS, totalReturn: "0" }, null, n5Dates(timing, plan), corrected));
    assert.deepEqual(n5Neutral(snapshot, "BEDINGT_KOMBINIERT")?.end, { status: "computed", cents: 122500 });
  }
  const changedTerm = retainHypothesis(n5Plan, n5Dated, initial)!;
  assert.equal(n5Own(changedTerm).issue, "OWN_CONTRACT_YEAR_OPEN");
  const renewed = n5Import(source, changedTerm);
  assert.equal(n5Own(renewed).issue, null);
  assert.equal(renewed.activation, null);
  assert.ok(n5Choose(renewed).activation);
});

test("R90-N7 K02/K03/K04/K06: nested Alt-Riester facts and schedule permutations keep fixed documents", async () => {
  const file = oldRiesterFundingFile(), [person] = file.personYears;
  const initial = n5Import(file);
  const store = createPremiumSession({ rights: allowedChannels, scope: "internal" });
  const draft = n5Draft("unchanged-old-riester", initial);
  const snapshot = publish(store, draft);
  assert.deepEqual(initial.data.people[0].claims.map(c => c.amount?.cents), [17500, 18500, 30000, 0]);
  assert.deepEqual(n5Neutral(snapshot, "BEDINGT_KOMBINIERT")?.end, { status: "computed", cents: 216000 });
  const fixed = store.commitOperation(store.reserveOperation("fix")!);
  assert.ok(fixed);
  const historic = await Promise.all((["pdf", "csv"] as const).map(operation => store.commitDocument(store.reserveOperation(operation)!)));
  assert.ok(historic.every(Boolean));
  const variants = [
    { ...person, oldRiester: { ...person.oldRiester, children: [...person.oldRiester.children].reverse() } },
    { ...person, children: [...person.children].reverse() },
    { ...person, allocations: [...person.allocations].reverse() },
  ];
  for (const [index, equivalent] of variants.entries()) {
    const upload = { ...file, personYears: [equivalent], ownPayments: index % 2 ? file.ownPayments : [],
      chosenSchedule: { ...file.chosenSchedule, events: [...file.chosenSchedule.events].reverse() } };
    assert.equal(n5Import(upload, initial), initial);
    assert.equal(n5Import({ ...upload, ownPayments: file.ownPayments }).data.register.registerVersion, initial.data.register.registerVersion);
  }
  assert.ok(store.reserveOperation("pdf"));
  assert.ok(store.reserveOperation("csv"));
  const stale = store.reserveOperation("csv")!;
  const altered = { ...person, oldRiester: { ...person.oldRiester, children: person.oldRiester.children.map((child, index) =>
    index === 0 ? { ...child, birthYear: 2006 } : child) } }; // A changed fact with the same statutory amount.
  const changed = n5Import({ ...file, personYears: [altered] }, initial);
  assert.notEqual(changed.data.register.registerVersion, initial.data.register.registerVersion);
  assert.equal(changed.activation, null);
  assert.equal(publish(store, n5Draft("changed-old-riester", changed)).complete, false);
  assert.equal(await store.commitDocument(stale), null);
  assert.equal(store.reserveOperation("pdf"), null);
  for (const file of historic) assert.ok(store.readDocument(file!.id, "n5"));

  const unresolved = { ...person, oldRiester: { ...person.oldRiester, pendingEvidence: ["income", "children"] } };
  const pending = n5Import({ ...file, chosenSchedule: null, personYears: [unresolved] });
  const retry = n5Import({ ...file, chosenSchedule: null, personYears: [{ ...unresolved, oldRiester: {
    ...unresolved.oldRiester, pendingEvidence: ["children", "income"],
  } }] }, pending);
  assert.equal(retry, pending);
  assert.equal(retry.data.people[0].totalCents, null);
});

test("R90-N7 K02/K03: legacy references and position weights retain their own semantics", () => {
  const file = oldRiesterFundingFile(), [original] = file.personYears;
  const child = original.allocations.find(part => part.childId === "K1")!;
  const person = { ...original, allocations: [...original.allocations.filter(part => part !== child),
    { ...child, cents: 10000, part: "actual" }, { ...child, cents: 8500, part: "rest" }] };
  const unordered = { ...person, children: [...person.children].reverse(),
    oldRiester: { ...person.oldRiester, children: [...person.oldRiester.children].reverse() } };
  for (const era of [true, "n6"] as const) {
    const legacy = calculatePersonalFunding([unordered], era)[0].claims.find(claim => claim.key.childId === "K1")!;
    const part = legacy.parts.find(part => part.cents === 10000)!;
    const selected = { ...confirmedTransfer(person, 10000, "Alt", "2027-09"), claim: claimId(legacy.key), claimVersion: claimVersion(legacy),
      partId: part.id, allocationId: part.allocationId,
      allocation: { kind: "weights" as const, weightsBps: [8000, 2000], evidence: B } };
    const assignment = { bookingId: selected.id, bookingVersion: selected.bookingVersion, sourceClaimVersion: selected.claimVersion,
      claimVersion: claimVersion(legacy), partId: part.id, allocationId: part.allocationId, allocationVersion: part.allocationVersion,
      effectiveMonth: "2027-09", evidence: B };
    const refs = [selected.id, bookingAssignmentReference(assignment)];
    const schedule = { ...file.chosenSchedule, events: file.chosenSchedule.events.map(event => event.childId === "K1"
      ? { ...event, part: "rest", cents: 8500, confirmedBookingIds: refs } : event) };
    const raw = { ...file, personYears: [unordered], bookings: [selected], bookingAssignments: [assignment], chosenSchedule: schedule };
    const initial = n5Import(raw);
    assert.ok(initial.activation);
    assert.deepEqual(initial.data.register.booked, [selected]);
    assert.ok(initial.data.register.claims.some(c => claimVersion(c) === selected.claimVersion));
    assert.ok(initial.data.register.claimAliases?.some(([from, to]) => from === selected.claimVersion && to !== from));
    const replay = { ...raw, personYears: [person], bookings: [], bookingAssignments: [], chosenSchedule: { ...schedule,
      events: schedule.events.map(event => ({ ...event, confirmedBookingIds: [...event.confirmedBookingIds].reverse() })).reverse() } };
    assert.equal(n5Import(replay, initial), initial);
    const weightsChanged = { ...raw, bookings: [{ ...selected, allocation: { ...selected.allocation, weightsBps: [2000, 8000] } }] };
    assert.notEqual(n5Import(weightsChanged).data.register.registerVersion, initial.data.register.registerVersion);
    assert.throws(() => n5Import(weightsChanged, initial), /IDENTITY_COLLISION/);
  }
});

test("R90-N7 K01/K07: a legacy draft gap survives a shorter import and needs its own verified basis", () => {
  const legacy = { ...n5File, ownPayments: null };
  const wrong = { ...n5Plan, capital: { ...n5Plan.capital, monthly: "10" } };
  const correct = { ...n5Plan, capital: { ...n5Plan.capital, monthly: "12,50" } };
  const initial = n5Import(legacy, null, n5Dated, wrong);
  assert.deepEqual(initial.boundOwnYearConflicts.get(JSON.stringify(["V1", 2027])),
    { personId: "P", requiresCalendar: false });
  const partial = n5Import({ ...legacy, personYears: [], chosenSchedule: null }, initial, n5Holdings, wrong);
  assert.equal(n5Own(partial, n5Holdings, wrong).issue, "OWN_CONTRACT_YEAR_OPEN");
  const unverified = { ...legacy, personYears: [{ ...n5Person, contractScope: S }] };
  const pending = n5Import(unverified, partial, n5Dated, correct);
  assert.equal(n5Own(pending, n5Dated, correct).issue, "OWN_CONTRACT_YEAR_OPEN");
  const fresh = { ...legacy, chosenSchedule: { ...n5Schedule, version: "legacy-verified" } };
  const resolved = n5Import(fresh, pending, n5Dated, correct);
  assert.equal(n5Own(resolved, n5Dated, correct).issue, null);
  assert.ok(resolved.activation);
  const draft = buildPremiumDraft(correct, "legacy", "verified", { ...DEFAULT_PREMIUM_TERMS, totalReturn: "0" },
    null, n5Dates(n5Dated, correct), resolved);
  assert.deepEqual(n5Neutral(publish(createPremiumSession({ rights: allowedChannels, scope: "internal" }), draft), "BEDINGT_KOMBINIERT")?.end,
    { status: "computed", cents: 122500 });
});

test("R90-N8: only the same person, contract and contribution year can use a posted payment", () => {
  const zero = { ...n5Plan, capital: { ...n5Plan.capital, monthly: "0" } };
  const source = n5Import(n5File, null, n5Dated, zero);
  const assess = (person: typeof n5Person, previous = source, timing = n5Dated) =>
    n5Import({ ...fundingFile([person]), ownPayments: null }, previous, timing, zero);
  const matched = assess(n5Person);
  assert.equal(n5Own(matched, n5Dated, zero).issue, null);
  assert.deepEqual(n5Own(matched, n5Dated, zero).booked, [n5Booked]);
  const otherContract = { ...n5Person, contracts: [{ ...n5Person.contracts[0], id: "V2" }],
    allocations: [allocation("base", "V2", 7500)] };
  for (const person of [otherContract, { ...n5Person, personId: "Q" },
    { ...n5Person, year: 2028, ruleVersion: "estg-2028-v1" as const }]) {
    const disputed = assess(person);
    assert.equal(n5Own(disputed, n5Dated, zero).issue, "OWN_CONTRACT_YEAR_OPEN");
    assert.deepEqual(n5Own(disputed, n5Dated, zero).booked, [n5Booked]);
    const replay = assess(person, disputed, n5Holdings);
    assert.equal(n5Own(assess(person, replay), n5Dated, zero).issue, "OWN_CONTRACT_YEAR_OPEN");
  }
  const ambiguous = n5Import({ ...fundingFile([otherContract]), ownPayments: null }, source, n5Dated,
    { ...zero, capital: { ...zero.capital, monthly: "12,50" } });
  assert.equal(ambiguous.boundOwnYearConflicts.has(JSON.stringify(["V2", 2027])), true);
  const firstInHoldings = assess(otherContract, source, n5Holdings);
  const omit = n5Import({ ...n5File, ownPayments: [] }, firstInHoldings, n5Dated, zero);
  assert.equal(n5Own(omit, n5Dated, zero).issue, "OWN_CONTRACT_YEAR_OPEN");
  assert.throws(() => readFundingEvidence(fundingFile([n5Person, { ...n5Person, personId: "Q" }])), /CONTRACT_OWNER_CONFLICT/);
  const changedOwner = { ...n5Person, personId: "Q" };
  assert.throws(() => readFundingEvidence(fundingFile([changedOwner]), source.data), /CONTRACT_OWNER_CONFLICT/);
  const uncertain = n5Import({ ...n5File, personYears: [{ ...n5Person, contractScope: S }] });
  const wrongOwner = assess(changedOwner, uncertain);
  assert.equal(wrongOwner.data.bookedOwnOwners.has(n5Booked.id), false);
  assert.equal(n5Own(wrongOwner, n5Dated, zero).issue, "OWN_CONTRACT_YEAR_OPEN");
  assert.equal(n5Own(assess(n5Person, wrongOwner), n5Dated, zero).issue, null);
});

test("R90-N8: outstanding years compete for an A2 draft, withdrawn pure projections do not", () => {
  const zero = { ...n5Plan, capital: { ...n5Plan.capital, monthly: "0" } };
  const monthly = { ...zero, capital: { ...zero.capital, monthly: "12,50" } };
  const next = personYear({ ...n5Person, contracts: [{ ...n5Person.contracts[0], id: "V2" }],
    allocations: [allocation("base", "V2", 7500)] });
  const target = { ...fundingFile([next]), ownPayments: null };
  const unproved = n5Import({ ...n5File, ownPayments: null }, null, n5Dated, zero);
  const uncertain = n5Import(target, unproved, n5Dated, monthly);
  assert.equal(uncertain.boundOwnYearConflicts.size, 2);
  assert.equal(n5Import({ ...n5File, ownPayments: null }, uncertain, n5Dated, monthly).boundOwnYearConflicts.size, 2);
  const projected = n5Import({ ...n5File, ownPayments: [{ ...n5Booked, amountEvidence: S }] });
  const sole = n5Import(target, projected, n5Dated, monthly);
  const result = n5Own(sole, n5Dated, monthly);
  assert.equal(result.issue, null);
  assert.equal(result.planned.reduce((sum, event) => sum + event.cents, 0), 15000);
  assert.deepEqual(result.booked, []);
});
