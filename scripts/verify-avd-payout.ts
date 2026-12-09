import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateNeutralPayout } from "../app/domain/retirement/neutral-payout";
import { shiftMonth } from "../app/domain/retirement/premium-calendar";
import { confirmPayoutProof, currentPayoutProofs, payoutCalendar, projectPayoutBasis, recordPayoutProof } from "../app/presentation/retirement/payout-basis";
import { emptyCustomerPlan } from "../app/presentation/retirement/customer-plan-adapter";
import { DEFAULT_CAPITAL_TERMS } from "../app/presentation/retirement/capital-development";
import { DEFAULT_TIMELINE_DRAFT } from "../app/presentation/retirement/premium-timeline";
import { START_STRESS_SETTINGS } from "../app/presentation/retirement/stress-development";
import { timedPaymentBasis, selectScenarioFunding } from "../app/presentation/retirement/premium-plan-adapter";

test("A5.1: monthly cent rates, lump sum, boundaries and settlement", () => {
  const start = "2035-01";
  for (const [capital, duration, rate, lump, expected] of [
    [25000000, 276, 300, 2000, 99989],
    [20000000, 276, 0, 0, 72464],
    [20000000, 276, -200, 0, 56879],
    [25000000, 216, 300, 0, 149433],
    [25000000, 336, 300, 0, 109530],
    [25000000, 276, 300, 0, 124986],
    [0, 276, -1000, 3000, 0],
    [1, 1200, 0, 0, 0],
  ]) {
    const result = calculateNeutralPayout(capital, start, shiftMonth(start, duration), rate, lump);
    assert.equal(result.rateCents, expected);
    assert.equal(result.lumpCents, Math.round(capital * lump / 10000));
    assert.equal(result.planStartCents + result.lumpCents, capital);
    assert.equal(result.rows.length, duration);
    assert.equal(result.rows[0].month, start);
    assert.equal(result.rows.at(-1)?.month, shiftMonth(start, duration - 1));
    assert.equal(result.rows.at(-1)?.balanceCents, 0);
    assert(result.rows.every((row, i) => row.balanceCents >= 0 && row.paidCents >= 0
      && (i === 0 || row.openingCents === result.rows[i - 1].balanceCents)));
    assert.equal(result.totalCents, result.rows.reduce((total, row) => total + BigInt(row.paidCents), BigInt(result.lumpCents)));
    if (rate === 0) assert.equal(result.totalCents, BigInt(capital));
  }
  for (const rate of [-1000, -1, 1, 1500]) {
    const months = 2, cash = 100000;
    const monthly = Math.expm1(Math.log1p(rate / 10000) / 12);
    const expected = Math.round(cash * monthly / -Math.expm1(-months * Math.log1p(monthly)));
    assert.equal(calculateNeutralPayout(cash, start, shiftMonth(start, months), rate, 3000).planStartCents, 70000);
    assert.equal(calculateNeutralPayout(cash, start, shiftMonth(start, months), rate, 0).rateCents, expected);
  }
  for (const [capital, months, rate, lump] of [[NaN, 24, 0, 0], [1, 0, 0, 0], [1, -24, 0, 0], [1, 1201, 0, 0],
    [1, 24, 0, -100], [1, 24, 0, 3001], [1, 24, -1001, 0], [1, 24, 1501, 0]]) {
    assert.throws(() => calculateNeutralPayout(capital, start, shiftMonth(start, months), rate, lump));
  }
});

test("A5.1: price basis does not alter nominal capital and grant cashflows carry their own value development", () => {
  const plan = emptyCustomerPlan();
  const draft = { ...plan, birthYear: "1968", funding: "checked" as const, children: "no" as const, capital: { ...plan.capital, start: "2027-01", end: "2027-12", initial: "1000", monthly: "100" },
    evidence: { ...plan.evidence, regime: "new_confirmed" as const, entitlement: "direct_confirmed" as const,
      year: 2027, contract: "single_eligible_confirmed" as const, contributionConfirmed: true, childrenStatus: "none_confirmed" as const } };
  const timing = { ...DEFAULT_TIMELINE_DRAFT, payoutMonth: "2035-01" };
  const { timeline } = timedPaymentBasis(draft, timing);
  assert(timeline);
  const calendar = payoutCalendar(timeline, timing, draft.birthYear);
  const selection = selectScenarioFunding(draft, "test-person", "2027-12", timeline);
  assert(selection);
  const input = {
    plan: draft, caseId: "test-person", caseRevision: "rev", timeline, calendar, selection,
    fundingEvidence: null, fundingOpen: false, stressSettings: START_STRESS_SETTINGS, existingContract: false,
    now: "2026-12-09T12:00:00Z", source: "main" as const,
  };
  const terms = { ...DEFAULT_CAPITAL_TERMS, compareWithout: true };
  const model = projectPayoutBasis({ ...input, terms });
  const real = projectPayoutBasis({ ...input, terms: { ...terms, valueBasis: "real" } });
  assert.equal(model.status, "computed");
  assert.equal(real.status, "computed");
  assert.equal(real.nominalCents, model.nominalCents);
  assert.equal(model.provenance.valuationEnd, "2034-12");
  assert.equal(model.provenance.payments.filter(payment => payment.kind === "regular").length, 12);
  assert.equal(model.provenance.taxCapital[1].cents, null);
  const grants = model.provenance.payments.filter(payment => payment.attribution === "funded");
  assert(grants.length > 0);
  assert.equal(model.provenance.taxCapital[0].cents,
    Math.round(grants.reduce((total, event) => total + event.cents, 0) * 1.06 ** 7));
  assert.equal(model.provenance.taxCapital.reduce((total, part) => total + (part.cents ?? 0), 0), model.nominalCents);
  const without = projectPayoutBasis({ ...input, terms, source: "without" });
  assert.equal(without.status, "computed");
  assert.equal(without.provenance.taxCapital[1].cents, null);
  assert.equal(without.provenance.payments.filter(event => event.kind === "grant").length, 0);
});

test("A5.1: a dated minimum remains distinct from confirmed capital and documented tax positions", () => {
  const common = { payout: "2035-01", month: "2035-01", contractId: "V1", reference: "Synthetischer Beleg",
    attested: true, funded: "", unfunded: "" };
  const minimum = confirmPayoutProof({ ...common, kind: "minimum", amount: "100000" }, "binding");
  assert(minimum);
  const model = calculateNeutralPayout(9500000, common.payout, "2058-01", 300, 0);
  assert.equal(model.capitalCents, 9500000);
  assert.equal(minimum.cents, 10000000);
  assert.equal(minimum.taxCapital, null);
  assert.equal(confirmPayoutProof({ ...common, kind: "confirmed", amount: "99000", attested: false }, "binding"), null);
  assert.equal(confirmPayoutProof({ ...common, kind: "confirmed", amount: "99000", month: "2034-12" }, "binding"), null);
  const confirmed = confirmPayoutProof({ ...common, kind: "confirmed", amount: "99000", funded: "9000", unfunded: "10000" }, "binding");
  assert.deepEqual(confirmed?.taxCapital?.map(position => position.cents), [900000, 1000000, 8000000]);
});

test("A5.1 HOLD-01: a single contractual scope governs both proof kinds and every mutation", () => {
  const scope = { payout: "2035-01", binding: "case-and-revision", contractId: null };
  const draft = { payout: scope.payout, month: scope.payout, reference: "Synthetischer Beleg",
    attested: true, funded: "", unfunded: "" };
  const minimum = confirmPayoutProof({ ...draft, kind: "minimum", amount: "100000", contractId: " V1 " }, scope.binding);
  const foreign = confirmPayoutProof({ ...draft, kind: "confirmed", amount: "99000", contractId: "V2" }, scope.binding);
  assert(minimum && foreign);
  for (const [first, second] of [[minimum, foreign], [foreign, minimum]]) {
    const recorded = recordPayoutProof(null, scope, first);
    assert(recorded);
    assert.equal(recorded.contractId, first.contractId);
    assert.equal(recordPayoutProof(recorded, scope, second), recorded);
    assert.equal(currentPayoutProofs({ ...recorded, [second.kind]: second }, scope), null);
  }
  assert.equal(confirmPayoutProof({ ...draft, kind: "confirmed", amount: "99000", contractId: "V2" }, scope.binding, "V1"), null);
  assert.equal(recordPayoutProof(null, { ...scope, contractId: "V1" }, foreign), null);

  const first = recordPayoutProof(null, scope, minimum);
  assert(first);
  const confirmed = { ...foreign, contractId: minimum.contractId };
  const both = recordPayoutProof(first, scope, confirmed);
  assert(both);
  assert.equal(both.minimum, minimum);
  assert.equal(both.confirmed, confirmed);
  const empty = { ...both, minimum: undefined, confirmed: undefined };
  assert.equal(recordPayoutProof(empty, scope, foreign), empty);
  assert.equal(recordPayoutProof(null, scope, foreign)?.contractId, "V2");

  for (const changed of [{ ...scope, binding: "next-revision" }, { ...scope, payout: "2035-02" }, { ...scope, contractId: "V2" }]) {
    assert.equal(currentPayoutProofs(both, changed), null);
    assert.equal(recordPayoutProof(both, changed, minimum), both);
  }
});
