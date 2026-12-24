import { StockFundingPanel, StockFundingStrategyPanel } from "./riester-stock-funding-panel";
import {
  emptyStockFundingCase,
  emptyStockFundingStrategy,
  stockReceiptScope,
  stockOpeningReceiptScope,
  validStockDay,
  replaceStockAccounts,
  stockRegimeHistory,
  type StockFundingCase,
  type StockFundingStrategy,
} from "../../domain/retirement/riester-stock-funding";
import { StockDecisionContext, StockDecisionEvidence } from "./riester-stock-decision-panel";
import { initialDecision, type DecisionInput } from "../../domain/retirement/riester-stock-decision";
import { useMemo, useState } from "react";
import {
  compareStock,
  stockWays,
  availableOldNewPerson,
  stockTaxScope,
  stockPlanCreditScope,
  stockRoutingScope,
  stockTransferScope,
  stockTransferOwnershipScope,
  stockTransferCostsScope,
  stockFeeScope,
  stockContractProofVersion,
  type StockProofKind,
  type StockTransferCorrection,
  regimeForPersonYear,
  type StockPathInputs,
  type StockWay,
  type StockComparisonInput,
  type DatedBudget,
  type Fee,
} from "../../domain/retirement/riester-stock";
import { jsonHash } from "../../domain/case/recovery-hash";
import { monthIndex, shiftMonth } from "../../domain/retirement/premium-calendar";
import { parseCustomerTotalReturn } from "../../domain/retirement/premium-series";
import type { PersonYearInput } from "../../domain/retirement/premium-entitlement";
import { type StressProfile } from "../../domain/retirement/stress-profiles";
import type { Evidence } from "../../domain/retirement/premium-contract";
import { products } from "./product-finder-data";
import { euro, parseEuroCents } from "./direct-grant-adapter";
import { oldContribution, previewComparison, type OldDraft } from "./old-riester-adapter";
import type { RiesterJourneyDraft } from "./riester-journey";

const titles: Record<StockWay, string> = {
  "1": "Altvertrag fortführen",
  "2": "Nur Förderung umstellen",
  "3": "Kapital übertragen",
  "4A": "Altvertrag beitragsfrei + Neuvertrag",
  "4B": "Alt- und Neuvertrag besparen",
};
type TaxDraft = {
  tranche: string;
  reference: string;
  funded: string;
  unfunded: string;
  contributions: string;
  start: string;
  scope: string;
  capital: number | null;
};
const emptyTax = (): TaxDraft => ({
  tranche: "",
  reference: "",
  funded: "",
  unfunded: "",
  contributions: "",
  start: "",
  scope: "",
  capital: null,
});
type FeeDraft = {
  id: string;
  object: string;
  month: string;
  amount: string;
  included: string;
  contract: "old" | "new";
  phase?: "saving" | "payout";
  reference?: string;
  scope?: string;
  completePhase?: boolean;
};
export type BoundPathProofs = {
  bank?: Evidence;
  exclusion?: Evidence;
  oldPayout?: Evidence;
  paidUp?: Evidence;
  newGuarantee?: Evidence;
  oldCosts?: Evidence;
  newCosts?: Evidence;
  transferAcceptance?: Evidence;
  transferOwnership?: { personId: string; reference: string; scope: string };
  transferCosts?: { reference: string; scope: string };
};
type PathDraft = {
  fundingStrategy: StockFundingStrategy;
  revision: string;
  boundProofs?: BoundPathProofs;
  planCreditReference: string;
  transferReference: string;
  transferOwnerConfirmed?: boolean;
  transferCostsConfirmed?: boolean;
  transferCostsReference?: string;
  oldResidualAnnuity?: "open" | "retained" | "waived";
  oldCostsReference?: string;
  newCostsReference?: string;
  actualTargetId?: string;
  targetReference?: string;
  transferKind: "full" | "partial" | "open";
  transferCorrections: StockTransferCorrection[];
  correctionDate: string;
  correctionReference: string;
  correctionOut: string;
  correctionIn: string;
  correctionKind: "additional" | "reversal";
  transferDate: string;
  transferSource: string;
  transferTarget: string;
  paidUpReference: string;
  newGuaranteeReference: string;
  bankReference: string;
  exclusionReference: string;
  oldPayoutReference: string;
  product: string;
  share: string;
  oldReturn: string;
  newReturn: string;
  newStart: string;
  transferMonth: string;
  transferValue: string;
  sourceFee: string;
  destinationFee: string;
  transferNet: boolean;
  acceptance: string;
  exclusion: StockPathInputs["exclusion"];
  exclusionConfirmed: boolean;
  regime: string;
  regimeConfirmed: boolean;
  regimeElectionDate: string;
  routingFrom: string;
  routingTo: string;
  routingReference: string;
  paidUp: boolean;
  paidUpGuarantee: string;
  bank: string;
  oldForm: string;
  newForm: string;
  oldEnd: string;
  newAge: string;
  oldPayoutConfirmed: boolean;
  factor: string;
  payoutReturn: string;
  oldCostsKnown: boolean;
  newCostsKnown: boolean;
  hardLifetime: boolean;
  newGuaranteeAmount: string;
  newGuaranteeDate: string;
  newGuaranteeConfirmed: boolean;
  oldTax: TaxDraft;
  newTax: TaxDraft;
  transferTax: TaxDraft;
  oldRate: string;
  oldLump: string;
  newLump: string;
  selectiveLump?: boolean;
  fundedLump?: string;
  unfundedLump?: string;
  fees: FeeDraft[];
  oldEquity: string;
  newEquity: string;
};
const defaultPath = (): PathDraft => ({
  fundingStrategy: emptyStockFundingStrategy(),
  revision: "initial",
  boundProofs: {},
  planCreditReference: "",
  transferReference: "",
  transferKind: "open",
  transferCorrections: [],
  correctionDate: "",
  correctionReference: "",
  correctionOut: "",
  correctionIn: "",
  correctionKind: "reversal",
  transferDate: "",
  transferSource: "",
  transferTarget: "",
  paidUpReference: "",
  newGuaranteeReference: "",
  bankReference: "",
  exclusionReference: "",
  oldPayoutReference: "",
  product: "",
  share: "50",
  oldReturn: "",
  newReturn: "",
  newStart: "",
  transferMonth: "",
  transferValue: "",
  sourceFee: "",
  destinationFee: "",
  transferNet: false,
  acceptance: "",
  exclusion: "open",
  exclusionConfirmed: false,
  regime: "",
  regimeConfirmed: false,
  regimeElectionDate: "",
  routingFrom: "",
  routingTo: "",
  routingReference: "",
  paidUp: false,
  paidUpGuarantee: "",
  bank: "",
  oldForm: "open",
  newForm: "open",
  oldEnd: "",
  newAge: "85",
  oldPayoutConfirmed: false,
  factor: "",
  payoutReturn: "",
  oldCostsKnown: false,
  newCostsKnown: false,
  hardLifetime: false,
  newGuaranteeAmount: "",
  newGuaranteeDate: "",
  newGuaranteeConfirmed: false,
  oldTax: emptyTax(),
  newTax: emptyTax(),
  transferTax: emptyTax(),
  oldRate: "",
  oldLump: "0",
  newLump: "0",
  fees: [],
  oldEquity: "",
  newEquity: "",
});
export type StockDraft = {
  decision?: DecisionInput;
  fundingCase: StockFundingCase;
  caseRevision: string;
  receiptRevision: string;
  openingRevision: string;
  contractFocus?: string;
  valueReference: string;
  valueProof?: Evidence;
  guaranteeReference: string;
  guaranteeProof?: Evidence;
  value: string;
  valuationStart: string;
  valueConfirmed: boolean;
  payout: string;
  birthMonth: string;
  annualMonth: string;
  oneOffMonth: string;
  futureMonthly: string;
  futureStart: string;
  futureEnd: string;
  grantMonth: string;
  oldGuarantee: string;
  guaranteeMonth: string;
  guaranteeConfirmed: boolean;
  historyComplete: boolean;
  regimeDate: string;
  regimeType: string;
  regimeEventConfirmed: boolean;
  stressMonth: string;
  stressLoss: string;
  taxRate: string;
  taxMode: string;
  assessment: string;
  otherIncome: string;
  allowance: string;
  deductions: string;
  insurance: string;
  ceiling: string;
  minimum: string;
  existing: string;
  kvRate: string;
  pvRate: string;
  relevant: string;
  paths: Record<StockWay, PathDraft>;
};
export const emptyStockDraft = (): StockDraft => ({
  fundingCase: emptyStockFundingCase(),
  caseRevision: "initial",
  receiptRevision: "initial",
  openingRevision: "initial",
  valueReference: "",
  guaranteeReference: "",
  value: "",
  valuationStart: "",
  valueConfirmed: false,
  payout: "",
  birthMonth: "",
  annualMonth: "",
  oneOffMonth: "",
  futureMonthly: "",
  futureStart: "",
  futureEnd: "",
  grantMonth: "",
  oldGuarantee: "",
  guaranteeMonth: "",
  guaranteeConfirmed: false,
  historyComplete: false,
  regimeDate: "",
  regimeType: "",
  regimeEventConfirmed: false,
  stressMonth: "",
  stressLoss: "",
  taxRate: "",
  taxMode: "quick",
  assessment: "single",
  otherIncome: "",
  allowance: "",
  deductions: "",
  insurance: "open",
  ceiling: "",
  minimum: "",
  existing: "",
  kvRate: "",
  pvRate: "",
  relevant: "",
  paths: Object.fromEntries(stockWays.map((way) => [way, defaultPath()])) as Record<StockWay, PathDraft>,
});
const currency = (cents: number | null | undefined) => (cents == null ? "Offen" : euro(cents));
const formatted = (value: string | undefined) =>
  value === undefined ? "" : String(Number(value) / 100).replace(".", ",");
const rate = (value: string) => {
  try {
    return parseCustomerTotalReturn(value.replace(/^−/, "-"));
  } catch {
    return null;
  }
};
const yearMonth = (s: string) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : "");
const verdict = (s: string) => (s === "yes" ? true : s === "no" ? false : null);
const percent = (value: string) =>
  /^\d{1,3}(?:,\d{1,2})?$/.test(value) && Number(value.replace(",", ".")) <= 100
    ? Math.round(Number(value.replace(",", ".")) * 100)
    : null;
function budgetFor(d: OldDraft, s: StockDraft): DatedBudget[] | null {
  const contribution = oldContribution(d);
  if (contribution.status !== "valid") return null;
  let events: DatedBudget[] = [];
  if (d.mode === "annual") {
    if (!yearMonth(s.annualMonth) || !s.annualMonth.startsWith(String(d.year))) return null;
    events = [{ id: "annual-" + d.year, month: s.annualMonth, cents: contribution.cents }];
  } else {
    const monthly = parseEuroCents(d.monthly)!;
    events = Array.from({ length: Number(d.months) }, (_, i) => ({
      id: "monthly-" + i,
      month: shiftMonth(d.year + "-" + d.startMonth.padStart(2, "0"), i),
      cents: monthly,
    }));
    if (d.hasOneOff) {
      if (!yearMonth(s.oneOffMonth) || !s.oneOffMonth.startsWith(String(d.year))) return null;
      events.push({ id: "oneoff-" + d.year, month: s.oneOffMonth, cents: parseEuroCents(d.oneOff)! });
    }
  }
  if (s.futureMonthly || s.futureStart || s.futureEnd) {
    const monthly = parseEuroCents(s.futureMonthly);
    if (
      monthly === null ||
      !yearMonth(s.futureStart) ||
      !yearMonth(s.futureEnd) ||
      s.futureStart <= d.year + "-12"
    )
      return null;
    const count = monthIndex(s.futureEnd) - monthIndex(s.futureStart) + 1;
    if (count < 1 || count > 1200) return null;
    events.push(
      ...Array.from({ length: count }, (_, i) => ({
        id: "future-" + i,
        month: shiftMonth(s.futureStart, i),
        cents: monthly,
      })),
    );
  }
  if (events.some((e) => !s.valuationStart || e.month < s.valuationStart || !s.payout || e.month >= s.payout))
    return null;
  return events;
}
function personContext(d: OldDraft, personId: string) {
  const result = previewComparison(d);
  const proof = { class: "S" as const, source: "B2-Förderannahmen", version: jsonHash(d) };
  const child = (id: string) => ({
    id,
    benefit: { value: "yes" as const, evidence: proof },
    assignedPerson: { value: personId, evidence: proof },
    supersedesPerson: null,
  });
  const base = (
    regime: "old" | "new",
    children: PersonYearInput["children"],
    scope: PersonYearInput["childScope"],
    oldRiester: unknown,
  ) =>
    availableOldNewPerson({
      personId,
      year: d.year,
      regime,
      evidence: proof,
      children,
      childScope: scope,
      oldRiester,
    });
  const old =
    result.old.status === "calculated"
      ? base(
          "old",
          result.old.input.children.map((c) => child(c.id)),
          proof,
          result.old.input,
        )
      : null;
  // A confirmed direct model may retain its independent base when child
  // assignment is open. Never take the OCR eligibility hint as confirmation.
  const n = d.newScenario;
  const direct =
    d.year >= 2027 &&
    n.year === d.year &&
    n.entitlement === "direct_confirmed" &&
    n.regime === "new_confirmed" &&
    n.contract === "single_eligible_confirmed" &&
    n.transitionConfirmed &&
    n.contributionConfirmed;
  const children = n.children.map((c) =>
    c.contributionYear === d.year && c.status === "eligible_assigned_confirmed"
      ? child(c.id)
      : { id: c.id, benefit: null, assignedPerson: null, supersedesPerson: null },
  );
  const newer = direct
    ? base(
        "new",
        children,
        n.scenarioConfirmed &&
          ((n.childrenStatus === "none_confirmed" && !children.length) ||
            (n.childrenStatus === "list_confirmed" &&
              children.length &&
              children.every((c) => c.assignedPerson)))
          ? proof
          : null,
        null,
      )
    : null;
  return { old, newer };
}
/** Common B1/B2 updates revoke dependent B3 confirmations monotonically.
 * The actual receipt ledger remains history; independent other-year/person
 * facts are retained. Re-entering an old value cannot reactivate a proof. */
export function invalidateStockFromB(
  stock: StockDraft,
  previous: OldDraft,
  next: OldDraft,
  caseId: string,
): StockDraft {
  if (jsonHash(previous) === jsonHash(next)) return stock;
  const oldChildrenChanged =
    jsonHash([previous.children, previous.childrenStatus]) !== jsonHash([next.children, next.childrenStatus]);
  const newChildrenChanged =
    jsonHash([previous.newScenario.children, previous.newScenario.childrenStatus]) !==
    jsonHash([next.newScenario.children, next.newScenario.childrenStatus]);
  const childrenChanged = oldChildrenChanged || newChildrenChanged;
  const partnerChanged = previous.partner !== next.partner;
  const bonusChanged = previous.bonus !== next.bonus;
  const incomeChanged =
    previous.income !== next.income ||
    previous.incomeYear !== next.incomeYear ||
    previous.incomeBasis !== next.incomeBasis;
  const context = personContext(next, caseId);
  const scopeChanged =
    previous.year !== next.year ||
    previous.entitlement !== next.entitlement ||
    previous.contract !== next.contract ||
    previous.regime !== next.regime ||
    previous.evidenceQuality !== next.evidenceQuality ||
    previous.comparisonConfirmed !== next.comparisonConfirmed ||
    jsonHash([
      previous.newScenario.entitlement,
      previous.newScenario.contract,
      previous.newScenario.regime,
      previous.newScenario.contributionConfirmed,
      previous.newScenario.transitionConfirmed,
    ]) !==
      jsonHash([
        next.newScenario.entitlement,
        next.newScenario.contract,
        next.newScenario.regime,
        next.newScenario.contributionConfirmed,
        next.newScenario.transitionConfirmed,
      ]) ||
    jsonHash([
      previous.mode,
      previous.annual,
      previous.monthly,
      previous.months,
      previous.startMonth,
      previous.hasOneOff,
      previous.oneOff,
      previous.quality,
      previous.contributionConfirmed,
    ]) !==
      jsonHash([
        next.mode,
        next.annual,
        next.monthly,
        next.months,
        next.startMonth,
        next.hasOneOff,
        next.oneOff,
        next.quality,
        next.contributionConfirmed,
      ]);
  const accounts = stock.fundingCase.accounts.map((account) => {
    const owner = account.person.personId === caseId;
    const coupled = account.person.partnerPersonId === caseId && account.role === "indirect";
    if ((!owner && !coupled) || (account.person.year !== previous.year && account.person.year !== next.year))
      return account;
    const person = account.person;
    // A year-specific B2 source is optional. Its absence is not evidence that
    // the person has no children. Keep unresolved identities, not stale grants.
    const newSource =
      newChildrenChanged && (!oldChildrenChanged || next.newScenario.childrenStatus !== "unconfirmed");
    const currentSource = newSource ? next.newScenario : next;
    const oldSource = newSource ? previous.newScenario : previous;
    const source = account.person.year === next.year ? (newSource ? context.newer : context.old) : null;
    const explicitRemoval =
      owner &&
      account.person.year === next.year &&
      (currentSource.childrenStatus === "none_confirmed" ||
        (oldSource.children.length > 0 &&
          currentSource.children.length === 0 &&
          currentSource.childrenStatus === "list_confirmed" &&
          previous.year === next.year));
    const enteredIds = currentSource.children
      .filter((c) => c.contributionYear === next.year)
      .map((c) => c.id);
    const unknownChildren = enteredIds.length
      ? enteredIds.map((id) => ({ id, benefit: null, assignedPerson: null, supersedesPerson: null }))
      : person.children.map((c) => ({ ...c, benefit: null, assignedPerson: null }));
    const changedChildren = childrenChanged && owner && account.person.year === next.year;
    const dependent = partnerChanged || childrenChanged || scopeChanged || incomeChanged || bonusChanged;
    if (!dependent) return account;
    return {
      ...account,
      confirmed: "",
      proof: undefined,
      partnerConditions: partnerChanged ? false : account.partnerConditions,
      person: {
        ...person,
        ...(changedChildren
          ? {
              children: explicitRemoval ? [] : (source?.children ?? unknownChildren),
              childScope: source?.childScope ?? null,
            }
          : {}),
        ...(partnerChanged ? { partnerPersonId: null } : {}),
        ...(bonusChanged && owner ? { bonus: { beforeAgeLimit: null, priorReceipt: null } } : {}),
        ...(owner && (incomeChanged || changedChildren || partnerChanged || bonusChanged)
          ? { oldRiester: context.old?.oldRiester ?? null }
          : {}),
      },
    };
  });
  return {
    ...stock,
    caseRevision: crypto.randomUUID(),
    fundingCase: {
      ...replaceStockAccounts(stock.fundingCase, accounts, stock.contractFocus),
      revision: crypto.randomUUID(),
    },
    paths: Object.fromEntries(
      stockWays.map((way) => {
        const bp = { ...(stock.paths[way].boundProofs ?? {}) };
        delete bp.newGuarantee;
        return [
          way,
          {
            ...stock.paths[way],
            boundProofs: bp,
            regimeConfirmed: false,
            newGuaranteeConfirmed: false,
            revision: crypto.randomUUID(),
          },
        ];
      }),
    ) as StockDraft["paths"],
  };
}
function endFor(s: StockDraft, path: PathDraft, product: StockPathInputs["product"]) {
  const age = product === "basis" ? 85 : Number(path.newAge);
  if (!s.birthMonth || !s.payout || !Number.isInteger(age) || age < 85 || age > 120) return "";
  const birthEnd = shiftMonth(s.birthMonth, age * 12);
  if (product?.startsWith("ruv-"))
    return age <= 95
      ? shiftMonth(s.payout, Math.ceil((monthIndex(birthEnd) - monthIndex(s.payout)) / 12) * 12)
      : "";
  return product ? shiftMonth(birthEnd, 1) : birthEnd;
}
function stockCaseProofVersion(
  kind: "value" | "guarantee",
  caseId: string,
  ux: RiesterJourneyDraft,
  s: StockDraft,
  reference: string,
) {
  const receiptIdentity = jsonHash([
    ux.provider,
    ux.product,
    ux.contractYear,
    ux.reported.contractStart ?? "",
    s.receiptRevision,
  ]);
  return kind === "value"
    ? jsonHash([
        "B3-case-value",
        caseId,
        receiptIdentity,
        ux.provider,
        ux.product,
        ux.contractYear,
        s.value || formatted(ux.reported.depotValueCents),
        s.valuationStart,
        s.openingRevision,
        reference,
      ])
    : jsonHash([
        "B3-case-guarantee",
        caseId,
        receiptIdentity,
        ux.provider,
        ux.product,
        ux.contractYear,
        s.oldGuarantee || formatted(ux.reported.reportedGuaranteeCapitalCents),
        s.guaranteeMonth,
        s.payout,
        reference,
      ]);
}

function toInput(caseId: string, ux: RiesterJourneyDraft, d: OldDraft, s: StockDraft): StockComparisonInput {
  const budget = budgetFor(d, s);
  const receiptIdentity = jsonHash([
    ux.provider,
    ux.product,
    ux.contractYear,
    ux.reported.contractStart ?? "",
    s.receiptRevision,
  ]);
  const { old, newer } = personContext(d, caseId);
  const reported = parseEuroCents(s.value || formatted(ux.reported.depotValueCents));
  const guarantee = parseEuroCents(s.oldGuarantee || formatted(ux.reported.reportedGuaranteeCapitalCents));
  const paths = stockWays.map((way) => {
    const p = s.paths[way];
    const bp = p.boundProofs ?? {};
    const product = products.find((product) => product.id === p.product)?.id ?? null;
    const main = s.fundingCase.accounts.find((a) => a.person.personId === caseId && a.person.year === d.year);
    const history = s.fundingCase.accounts.filter(
      (a) => a.person.personId === caseId && a.person.year <= d.year,
    );
    const archive = s.fundingCase.regimeHistory ?? [];
    const actual =
      main || archive.some((h) => h.personId === caseId)
        ? stockRegimeHistory(
            history,
            caseId,
            d.year,
            archive,
            main?.historyComplete ?? false,
            stockReceiptScope(caseId, receiptIdentity, s.valuationStart),
          )
        : regimeForPersonYear(
            d.year,
            s.historyComplete,
            s.regimeDate && (s.regimeType === "new-contract" || s.regimeType === "irrevocable-election")
              ? [{ date: s.regimeDate, type: s.regimeType, confirmed: s.regimeEventConfirmed }]
              : [],
          );
    const laterNew = way !== "1" && way !== "2" && p.newStart && Number(p.newStart.slice(0, 4)) > d.year;
    const regime =
      way === "1"
        ? actual
        : way === "2" &&
            (!validStockDay(p.regimeElectionDate) || Number(p.regimeElectionDate.slice(0, 4)) > d.year)
          ? actual
          : laterNew
            ? actual
            : "new";
    const oldGuarantee =
      guarantee !== null && s.guaranteeConfirmed && s.guaranteeProof
        ? { value: guarantee, evidence: s.guaranteeProof }
        : null;
    const paidUp = parseEuroCents(p.paidUpGuarantee);
    const annualBps = rate(p.payoutReturn);
    const stressProfile = (selected: StockPathInputs["product"], value: string): StressProfile | null => {
      const bps = percent(value);
      if (bps === null) return null;
      const equity = bps / 100;
      switch (selected) {
        case "basis":
          return { kind: "basis", before: equity };
        case "pro":
          return { kind: "pro", stabilizedEquity: equity };
        case "garantie":
          return { kind: "garantie", equity };
        case "ruv-standard":
          return { kind: "ruv-standard", equity, caps: true };
        case "ruv-individuell":
          return { kind: "ruv-individuell", weights: [equity, 100 - equity, 0, 0] };
        case "ruv-garantie-80":
          return { kind: "ruv-garantie-80", weights: [equity, 100 - equity, 0, 0], securedOpening: 80 };
        default:
          return { kind: "custom", equity };
      }
    };
    const taxProof = (t: TaxDraft, contract: "old" | "new" | "transfer") =>
      t.scope && t.capital !== null
        ? {
            fundedCents: parseEuroCents(t.funded),
            unfundedCents: parseEuroCents(t.unfunded),
            contributionCents: parseEuroCents(t.contributions),
            holding:
              t.start && s.birthMonth
                ? {
                    taxStart: t.start,
                    birth: s.birthMonth,
                    context: contract === "old" ? ("verified-legacy" as const) : ("new" as const),
                  }
                : null,
            scope: t.scope,
            capitalCents: t.capital,
            confirmed: true,
            trancheCents: parseEuroCents(t.tranche) ?? undefined,
            reference: t.reference,
          }
        : null;
    const result: StockPathInputs = {
      way,
      product,
      fundingStrategy: p.fundingStrategy,
      actualTargetId: p.actualTargetId,
      targetReference: p.targetReference,
      revision: p.revision,
      oldShareBps: percent(p.share) ?? -1,
      oldNetBps: rate(p.oldReturn),
      newGrossBps: rate(p.newReturn),
      newStart: p.newStart,
      transfer:
        way === "3"
          ? {
              month: p.transferMonth,
              valueCents: parseEuroCents(p.transferValue),
              sourceFeeCents: parseEuroCents(p.sourceFee),
              destinationFeeCents: parseEuroCents(p.destinationFee),
              netValue: p.transferNet,
              accepted:
                p.transferReference.trim() &&
                p.transferSource.trim() &&
                p.transferTarget.trim() &&
                p.transferSource !== p.transferTarget &&
                validStockDay(p.transferDate) &&
                p.transferDate.slice(0, 7) === p.transferMonth &&
                p.transferKind !== "open"
                  ? verdict(p.acceptance)
                  : null,
              reference: p.transferReference,
              sourceContract: p.transferSource,
              targetContract: p.transferTarget,
              date: p.transferDate,
              kind: p.transferKind,
              corrections: p.transferCorrections,
              ...(p.transferCostsConfirmed && bp.transferCosts ? { costProof: bp.transferCosts } : {}),
              ...(p.transferOwnerConfirmed && bp.transferOwnership
                ? { ownership: bp.transferOwnership }
                : {}),
            }
          : null,
      exclusion: p.exclusion,
      exclusionConfirmed: p.exclusionConfirmed && Boolean(p.exclusionReference.trim()),
      exclusionEvidence: p.exclusionConfirmed ? bp.exclusion : undefined,
      fees: p.fees.map(
        (f) =>
          ({
            id: f.id,
            object: f.object || null,
            month: f.month,
            cents: parseEuroCents(f.amount),
            included: verdict(f.included),
            contract: f.contract,
            phase: f.phase,
            reference: f.reference,
            scope: f.scope,
            completePhase: f.completePhase,
          }) satisfies Fee,
      ),
      oldCostsKnown: p.oldCostsKnown && Boolean(p.oldCostsReference?.trim()),
      oldCostsEvidence: p.oldCostsKnown ? bp.oldCosts : undefined,
      newCostsKnown: p.newCostsKnown && Boolean(p.newCostsReference?.trim()),
      newCostsEvidence: p.newCostsKnown ? bp.newCosts : undefined,
      transferAcceptanceEvidence: verdict(p.acceptance) !== null ? bp.transferAcceptance : undefined,
      paidUpTermsKnown: p.paidUp && Boolean(p.paidUpReference.trim()),
      paidUpEvidence: p.paidUp ? bp.paidUp : undefined,
      regime,
      regimeElectionDate: p.regimeElectionDate,
      newRegimeConfirmed:
        way === "1"
          ? actual === "new"
          : p.regimeConfirmed && (way !== "2" || validStockDay(p.regimeElectionDate)),
      oldPayout: {
        form: p.oldForm as "open" | "plan" | "annuity",
        endExclusive: p.oldEnd,
        annualBps,
        factorCents: null,
        reportedRateCents: parseEuroCents(p.oldRate),
        lumpBps: percent(p.oldLump),
      },
      newPayout: {
        form: p.newForm as "open" | "plan" | "annuity",
        endExclusive: endFor(s, p, product),
        annualBps,
        factorCents: parseEuroCents(p.factor),
        lumpBps: percent(p.newLump),
        selectiveLump: p.selectiveLump === true,
        fundedLumpBps: p.selectiveLump ? percent(p.fundedLump ?? "") : null,
        unfundedLumpBps: p.selectiveLump ? percent(p.unfundedLump ?? "") : null,
      },
      oldGuarantee,
      oldGuaranteeMonth: s.guaranteeMonth,
      oldGuaranteeAfterPaidUp:
        paidUp !== null && p.paidUp && p.paidUpReference.trim() && bp.paidUp
          ? { value: paidUp, evidence: bp.paidUp }
          : null,
      newGuaranteeProof:
        p.newGuaranteeConfirmed &&
        p.newGuaranteeReference.trim() &&
        parseEuroCents(p.newGuaranteeAmount) !== null &&
        bp.newGuarantee
          ? { value: parseEuroCents(p.newGuaranteeAmount)!, evidence: bp.newGuarantee }
          : null,
      newGuaranteeMonth: p.newGuaranteeDate,
      hardLifetime: p.hardLifetime,
      bankAvailable: p.bankReference.trim() ? verdict(p.bank) : null,
      bankEvidence: verdict(p.bank) !== null ? bp.bank : undefined,
      oldPayoutConfirmed: p.oldPayoutConfirmed && Boolean(p.oldPayoutReference.trim()),
      oldPayoutEvidence: p.oldPayoutConfirmed ? bp.oldPayout : undefined,
      oldResidualAnnuity: p.oldResidualAnnuity ?? "open",
      oldTax: taxProof(p.oldTax, "old"),
      newTax: taxProof(p.newTax, "new"),
      transferTax: taxProof(p.transferTax, "transfer"),
      oldProfile: stressProfile(null, p.oldEquity),
      newProfile: product ? stressProfile(product, p.newEquity) : null,
    };
    return result;
  });
  return {
    caseId,
    decision: s.decision,
    fundingCase: s.fundingCase,
    caseRevision: s.caseRevision,
    receiptIdentity,
    openingRevision: s.openingRevision,
    contractFocus: s.contractFocus,
    provider: ux.provider,
    oldProduct: ux.product,
    oldOpening:
      reported !== null && s.valuationStart
        ? {
            value: reported,
            evidence:
              s.valueConfirmed && s.valueProof
                ? s.valueProof
                : {
                    class: "S",
                    source: "Bestandswert als Modellannahme",
                    version: jsonHash([reported, s.valuationStart]),
                  },
          }
        : null,
    valuationStart: s.valuationStart,
    payoutStart: s.payout,
    birthMonth: s.birthMonth,
    budget,
    person: newer,
    oldFunding: old,
    grantMonth: s.grantMonth || null,
    paths,
    stress:
      s.stressMonth && percent(s.stressLoss) !== null && percent(s.stressLoss)! > 0
        ? { month: s.stressMonth, lossBps: percent(s.stressLoss)! }
        : null,
    tax:
      s.taxMode === "tariff"
        ? {
            kind: "tariff",
            assessment: s.assessment === "joint" ? "joint" : "single",
            otherIncomeCents: parseEuroCents(s.otherIncome),
            remainingAllowanceCents: parseEuroCents(s.allowance),
            additionalDeductionsCents: parseEuroCents(s.deductions),
            solidarity: "open",
            churchBps: null,
          }
        : { kind: "quick", effectiveBps: percent(s.taxRate) },
    insurance:
      s.insurance === "voluntary"
        ? {
            kind: "voluntary",
            ceilingCents: parseEuroCents(s.ceiling),
            minimumCents: parseEuroCents(s.minimum),
            existingCents: parseEuroCents(s.existing),
            healthBps: percent(s.kvRate),
            careBps: percent(s.pvRate),
            relevantBps: percent(s.relevant),
          }
        : { kind: s.insurance === "private" ? "private" : s.insurance === "kvdr" ? "kvdr" : "open" },
  };
}

function candidatePathForProof(
  p: PathDraft,
  path: StockPathInputs,
  kind: StockProofKind,
): StockPathInputs {
  if (kind === "paidUp") {
    const paidUp = parseEuroCents(p.paidUpGuarantee);
    return {
      ...path,
      oldGuaranteeAfterPaidUp:
        paidUp !== null ? { value: paidUp, evidence: { class: "B", source: p.paidUpReference, version: "" } } : null,
    };
  }
  if (kind === "newGuarantee") {
    const amount = parseEuroCents(p.newGuaranteeAmount);
    return {
      ...path,
      newGuaranteeProof:
        amount !== null
          ? { value: amount, evidence: { class: "B", source: p.newGuaranteeReference, version: "" } }
          : null,
    };
  }
  if (kind === "oldCosts") return { ...path, oldCostsKnown: Boolean(p.oldCostsReference?.trim()) };
  if (kind === "newCosts") return { ...path, newCostsKnown: Boolean(p.newCostsReference?.trim()) };
  if (kind === "transferAcceptance" && path.transfer) {
    return { ...path, transfer: { ...path.transfer, accepted: verdict(p.acceptance) } };
  }
  return path;
}

function bindExplicitPathProofs(
  caseId: string,
  ux: RiesterJourneyDraft,
  d: OldDraft,
  stock: StockDraft,
  way: StockWay,
  patch: Partial<PathDraft>,
): StockDraft {
  const p = stock.paths[way];
  const input = toInput(caseId, ux, d, stock);
  const path = input.paths.find((x) => x.way === way)!;
  const bp: BoundPathProofs = { ...(p.boundProofs ?? {}) };
  const mkEvidence = (kind: StockProofKind, reference: string): Evidence => ({
    class: "B",
    source: reference,
    version: stockContractProofVersion(input, candidatePathForProof(p, path, kind), kind, reference),
  });
  if ("bank" in patch) {
    if (verdict(p.bank) !== null && p.bankReference.trim()) bp.bank = mkEvidence("bank", p.bankReference);
    else delete bp.bank;
  }
  if ("acceptance" in patch) {
    if (verdict(p.acceptance) !== null && path.transfer && path.transfer.accepted !== null)
      bp.transferAcceptance = mkEvidence("transferAcceptance", p.transferReference);
    else delete bp.transferAcceptance;
  }
  if ("exclusionConfirmed" in patch) {
    if (p.exclusionConfirmed && p.exclusionReference.trim())
      bp.exclusion = mkEvidence("exclusion", p.exclusionReference);
    else delete bp.exclusion;
  }
  if ("oldPayoutConfirmed" in patch) {
    if (p.oldPayoutConfirmed && p.oldPayoutReference.trim())
      bp.oldPayout = mkEvidence("oldPayout", p.oldPayoutReference);
    else delete bp.oldPayout;
  }
  if ("paidUp" in patch) {
    if (p.paidUp && p.paidUpReference.trim()) bp.paidUp = mkEvidence("paidUp", p.paidUpReference);
    else delete bp.paidUp;
  }
  if ("newGuaranteeConfirmed" in patch) {
    if (p.newGuaranteeConfirmed && p.newGuaranteeReference.trim() && parseEuroCents(p.newGuaranteeAmount) !== null)
      bp.newGuarantee = mkEvidence("newGuarantee", p.newGuaranteeReference);
    else delete bp.newGuarantee;
  }
  if ("oldCostsKnown" in patch) {
    if (p.oldCostsKnown && p.oldCostsReference?.trim())
      bp.oldCosts = mkEvidence("oldCosts", p.oldCostsReference);
    else delete bp.oldCosts;
  }
  if ("newCostsKnown" in patch) {
    if (p.newCostsKnown && p.newCostsReference?.trim())
      bp.newCosts = mkEvidence("newCosts", p.newCostsReference);
    else delete bp.newCosts;
  }
  if ("transferOwnerConfirmed" in patch) {
    if (p.transferOwnerConfirmed && path.transfer?.reference?.trim())
      bp.transferOwnership = {
        personId: caseId,
        reference: path.transfer.reference,
        scope: stockTransferOwnershipScope(input, path, path.transfer),
      };
    else delete bp.transferOwnership;
  }
  if ("transferCostsConfirmed" in patch) {
    if (p.transferCostsConfirmed && path.transfer && p.transferCostsReference?.trim()) {
      const ref = p.transferCostsReference;
      bp.transferCosts = {
        reference: ref,
        scope: stockTransferCostsScope(input, path, {
          ...path.transfer,
          costProof: { reference: ref, scope: "" },
        }),
      };
    } else delete bp.transferCosts;
  }
  return { ...stock, paths: { ...stock.paths, [way]: { ...p, boundProofs: bp } } };
}

function reconcileStockProofs(
  caseId: string,
  ux: RiesterJourneyDraft,
  d: OldDraft,
  stock: StockDraft,
): StockDraft {
  const input = toInput(caseId, ux, d, stock);
  let valueConfirmed = stock.valueConfirmed;
  let valueProof = stock.valueProof;
  if (
    !valueConfirmed ||
    !valueProof ||
    !stock.valueReference.trim() ||
    valueProof.source !== stock.valueReference ||
    valueProof.version !== stockCaseProofVersion("value", caseId, ux, stock, valueProof.source)
  ) {
    valueConfirmed = false;
    valueProof = undefined;
  }
  let guaranteeConfirmed = stock.guaranteeConfirmed;
  let guaranteeProof = stock.guaranteeProof;
  if (
    !guaranteeConfirmed ||
    !guaranteeProof ||
    !stock.guaranteeReference.trim() ||
    guaranteeProof.source !== stock.guaranteeReference ||
    guaranteeProof.version !== stockCaseProofVersion("guarantee", caseId, ux, stock, guaranteeProof.source)
  ) {
    guaranteeConfirmed = false;
    guaranteeProof = undefined;
  }
  const paths = Object.fromEntries(
    stockWays.map((way) => {
      const p = stock.paths[way];
      const path = input.paths.find((x) => x.way === way)!;
      const bp: BoundPathProofs = { ...(p.boundProofs ?? {}) };
      const checkKind = (kind: StockProofKind, active: boolean, reference: string) => {
        const stored = bp[kind];
        if (
          !active ||
          !stored ||
          !reference.trim() ||
          stored.class !== "B" ||
          stored.source !== reference ||
          stored.version !== stockContractProofVersion(input, candidatePathForProof(p, path, kind), kind, reference)
        ) {
          delete bp[kind];
          return false;
        }
        return true;
      };
      const bankValid = checkKind("bank", verdict(p.bank) !== null, p.bankReference);
      const exclusionValid = checkKind("exclusion", p.exclusionConfirmed, p.exclusionReference);
      const oldPayoutValid = checkKind("oldPayout", p.oldPayoutConfirmed, p.oldPayoutReference);
      const paidUpValid = checkKind("paidUp", p.paidUp, p.paidUpReference);
      const newGuaranteeValid = checkKind(
        "newGuarantee",
        p.newGuaranteeConfirmed && parseEuroCents(p.newGuaranteeAmount) !== null,
        p.newGuaranteeReference,
      );
      const oldCostsValid = checkKind("oldCosts", p.oldCostsKnown, p.oldCostsReference ?? "");
      const newCostsValid = checkKind("newCosts", p.newCostsKnown, p.newCostsReference ?? "");
      const acceptanceValid = checkKind(
        "transferAcceptance",
        verdict(p.acceptance) !== null && path.transfer !== null && path.transfer.accepted !== null,
        p.transferReference,
      );
      let transferOwnerConfirmed = Boolean(p.transferOwnerConfirmed);
      if (
        !transferOwnerConfirmed ||
        !bp.transferOwnership ||
        !path.transfer ||
        !path.transfer.reference?.trim() ||
        bp.transferOwnership.personId !== caseId ||
        bp.transferOwnership.reference !== path.transfer.reference ||
        bp.transferOwnership.scope !== stockTransferOwnershipScope(input, path, path.transfer)
      ) {
        delete bp.transferOwnership;
        transferOwnerConfirmed = false;
      }
      let transferCostsConfirmed = Boolean(p.transferCostsConfirmed);
      if (
        !transferCostsConfirmed ||
        !bp.transferCosts ||
        !path.transfer ||
        !p.transferCostsReference?.trim() ||
        bp.transferCosts.reference !== p.transferCostsReference ||
        bp.transferCosts.scope !==
          stockTransferCostsScope(input, path, {
            ...path.transfer,
            costProof: { reference: p.transferCostsReference, scope: "" },
          })
      ) {
        delete bp.transferCosts;
        transferCostsConfirmed = false;
      }
      const fees = p.fees.map((f, idx) =>
        f.scope && f.scope !== stockFeeScope(input, path, path.fees[idx])
          ? { ...f, scope: undefined }
          : f,
      );
      const transferScope = path.transfer
        ? stockTransferScope(input.caseId, input.receiptIdentity, path.transfer)
        : "";
      const transferCorrections = p.transferCorrections.map((c) =>
        c.scope !== "stale" && c.scope !== transferScope ? { ...c, scope: "stale" } : c,
      );
      const routing = p.fundingStrategy.routing.map((r) =>
        r.scope !== "stale" && r.scope !== stockRoutingScope(input, path) ? { ...r, scope: "stale" } : r,
      );
      const planCredits = p.fundingStrategy.planCredits?.map((pc) =>
        pc.scope !== "stale" && pc.scope !== stockPlanCreditScope(input, path)
          ? { ...pc, scope: "stale" }
          : pc,
      );
      return [
        way,
        {
          ...p,
          boundProofs: bp,
          bank: bankValid ? p.bank : "",
          exclusionConfirmed: exclusionValid,
          oldPayoutConfirmed: oldPayoutValid,
          paidUp: paidUpValid,
          newGuaranteeConfirmed: newGuaranteeValid,
          oldCostsKnown: oldCostsValid,
          newCostsKnown: newCostsValid,
          acceptance: acceptanceValid ? p.acceptance : "",
          transferOwnerConfirmed,
          transferCostsConfirmed,
          fees,
          transferCorrections,
          fundingStrategy: {
            ...p.fundingStrategy,
            routing,
            ...(planCredits !== undefined ? { planCredits } : {}),
          },
        },
      ];
    }),
  ) as StockDraft["paths"];
  return { ...stock, valueConfirmed, valueProof, guaranteeConfirmed, guaranteeProof, paths };
}

export function RiesterStockPanel({
  ux,
  draft,
  caseId,
  change,
  back,
}: {
  ux: RiesterJourneyDraft;
  draft: OldDraft;
  caseId: string;
  change: (next: RiesterJourneyDraft) => void;
  back: () => void;
}) {
  const s = ux.stock;
  const [advisor, setAdvisor] = useState(false);
  const [history, setHistory] = useState<
    readonly {
      revision: string;
      D: string;
      reason: string;
      scope: readonly StockWay[];
      roles: Record<string, string | undefined>;
      paths: readonly { way: StockWay; U: string; R: string; reasons: string[] }[];
      snapshot: StockComparisonInput;
    }[]
  >([]);
  const input = useMemo(() => toInput(caseId, ux, draft, s), [caseId, ux, draft, s]);
  const result = useMemo(() => compareStock(input), [input]);
  const update = (patch: Partial<StockDraft>) => {
    const substantive = Object.keys(patch).some((key) => key !== "decision");
    let next: StockDraft = {
      ...s,
      ...patch,
      ...(substantive ? { caseRevision: crypto.randomUUID() } : {}),
    };
    if ("valueConfirmed" in patch) {
      next = {
        ...next,
        valueProof:
          patch.valueConfirmed && next.valueReference.trim()
            ? {
                class: "B",
                source: next.valueReference,
                version: stockCaseProofVersion("value", caseId, ux, next, next.valueReference),
              }
            : undefined,
      };
    }
    if ("guaranteeConfirmed" in patch) {
      next = {
        ...next,
        guaranteeProof:
          patch.guaranteeConfirmed && next.guaranteeReference.trim()
            ? {
                class: "B",
                source: next.guaranteeReference,
                version: stockCaseProofVersion("guarantee", caseId, ux, next, next.guaranteeReference),
              }
            : undefined,
      };
    }
    change({ ...ux, stock: reconcileStockProofs(caseId, ux, draft, next) });
  };
  const pathUpdate = (way: StockWay, patch: Partial<PathDraft>) => {
    const substantive = Object.keys(patch).some(
      (key) =>
        ![
          "oldTax",
          "newTax",
          "transferTax",
          "routingFrom",
          "routingTo",
          "routingReference",
          "planCreditReference",
        ].includes(key),
    );
    if (
      Object.keys(patch).some((k) =>
        ["newStart", "product", "transferMonth", "transferKind", "share"].includes(k),
      )
    ) {
      patch = {
        ...patch,
        fundingStrategy: {
          ...s.paths[way].fundingStrategy,
          routing: s.paths[way].fundingStrategy.routing.map((r) => ({ ...r, scope: "stale" })),
        },
      };
    }
    if (
      Object.keys(patch).some((k) =>
        [
          "product",
          "newStart",
          "actualTargetId",
          "targetReference",
          "transferSource",
          "transferTarget",
        ].includes(k),
      )
    ) {
      patch = {
        ...patch,
        fees: s.paths[way].fees.map((f) => ({ ...f, scope: undefined })),
        oldCostsKnown: false,
        newCostsKnown: false,
        transferOwnerConfirmed: false,
        transferCostsConfirmed: false,
      };
    }
    if (
      Object.keys(patch).some((k) =>
        [
          "transferMonth",
          "transferValue",
          "sourceFee",
          "destinationFee",
          "transferNet",
          "transferReference",
          "transferDate",
          "transferSource",
          "transferTarget",
          "transferKind",
          "acceptance",
        ].includes(k),
      )
    ) {
      patch = {
        ...patch,
        transferOwnerConfirmed: false,
        transferCostsConfirmed: false,
        transferCorrections: s.paths[way].transferCorrections.map((c) => ({ ...c, scope: "stale" })),
      };
    }
    const candidate: StockDraft = {
      ...s,
      paths: {
        ...s.paths,
        [way]: {
          ...s.paths[way],
          ...patch,
          ...(substantive ? { revision: crypto.randomUUID() } : {}),
        },
      },
    };
    const bound = bindExplicitPathProofs(caseId, ux, draft, candidate, way, patch);
    change({ ...ux, stock: reconcileStockProofs(caseId, ux, draft, bound) });
  };
  const field = (key: keyof StockDraft, title: string, type = "text", placeholder = "") => (
    <label>
      {title}
      <input
        type={type}
        value={String(s[key])}
        placeholder={placeholder}
        onChange={(e) =>
          update({
            [key]: e.target.value,
            ...(["value", "valuationStart", "valueReference"].includes(key)
              ? { valueConfirmed: false, openingRevision: crypto.randomUUID() }
              : {}),
            ...(["oldGuarantee", "guaranteeMonth", "payout", "guaranteeReference"].includes(key)
              ? { guaranteeConfirmed: false }
              : {}),
            ...(["regimeDate", "regimeType"].includes(key)
              ? { regimeEventConfirmed: false, historyComplete: false }
              : {}),
            ...(["valuationStart", "payout", "birthMonth"].includes(key)
              ? {
                  paths: Object.fromEntries(
                    stockWays.map((w) => [
                      w,
                      {
                        ...s.paths[w],
                        oldPayoutConfirmed: false,
                        paidUp: false,
                        newGuaranteeConfirmed: false,
                        acceptance: "",
                        transferOwnerConfirmed: false,
                        transferCostsConfirmed: false,
                        oldCostsKnown: false,
                        newCostsKnown: false,
                        fees: s.paths[w].fees.map((f) => ({ ...f, scope: undefined })),
                        exclusionConfirmed: false,
                        bank: "",
                      },
                    ]),
                  ) as StockDraft["paths"],
                }
              : {}),
          })
        }
      />
    </label>
  );
  const option = (
    way: StockWay,
    key: keyof PathDraft,
    title: string,
    options: readonly (readonly [string, string])[],
  ) => (
    <label>
      {title}
      <select
        value={String(s.paths[way][key] ?? "")}
        onChange={(e) =>
          pathUpdate(way, {
            [key]: e.target.value,
            ...([
              "product",
              "newStart",
              "transferMonth",
              "transferValue",
              "sourceFee",
              "destinationFee",
            ].includes(key)
              ? {
                  acceptance: "",
                  exclusionConfirmed: false,
                  bank: "",
                  newCostsKnown: false,
                  newGuaranteeConfirmed: false,
                  regimeConfirmed: false,
                }
              : {}),
            ...(key === "actualTargetId" || key === "product"
              ? {
                  targetReference: "",
                  acceptance: "",
                  newGuaranteeConfirmed: false,
                  exclusionConfirmed: false,
                }
              : {}),
            ...(key === "oldForm" || key === "oldResidualAnnuity" ? { oldPayoutConfirmed: false } : {}),
            ...(key === "exclusion" ? { exclusionConfirmed: false } : {}),
            ...(key === "transferKind" ? { acceptance: "" } : {}),
          })
        }
      >
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  const pathField = (way: StockWay, key: keyof PathDraft, title: string, type = "text") => (
    <label>
      {title}
      <input
        type={type}
        value={String(s.paths[way][key] ?? "")}
        onChange={(e) =>
          pathUpdate(way, {
            [key]: e.target.value,
            ...([
              "newStart",
              "transferMonth",
              "transferValue",
              "sourceFee",
              "destinationFee",
              "transferReference",
              "transferDate",
              "transferSource",
              "transferTarget",
            ].includes(key)
              ? {
                  acceptance: "",
                  exclusionConfirmed: false,
                  bank: "",
                  newGuaranteeConfirmed: false,
                  regimeConfirmed: false,
                }
              : {}),
            ...([
              "oldForm",
              "oldEnd",
              "oldRate",
              "oldLump",
              "paidUpGuarantee",
              "oldPayoutReference",
              "paidUpReference",
            ].includes(key)
              ? { oldPayoutConfirmed: false, paidUp: false }
              : {}),
            ...([
              "newGuaranteeAmount",
              "newGuaranteeDate",
              "newStart",
              "share",
              "newReturn",
              "newGuaranteeReference",
            ].includes(key)
              ? { newGuaranteeConfirmed: false }
              : {}),
            ...(key === "targetReference"
              ? { acceptance: "", newGuaranteeConfirmed: false, exclusionConfirmed: false }
              : {}),
            ...(key === "newStart" ? { targetReference: "" } : {}),
            ...(key === "transferCostsReference" ? { transferCostsConfirmed: false } : {}),
            ...(key === "oldCostsReference" ? { oldCostsKnown: false } : {}),
            ...(key === "newCostsReference" ? { newCostsKnown: false } : {}),
            ...(key === "bankReference" ? { bank: "" } : {}),
            ...(key === "exclusionReference" ? { exclusionConfirmed: false } : {}),
            ...(key === "regimeElectionDate" ? { regimeConfirmed: false } : {}),
          })
        }
      />
    </label>
  );
  const check = (way: StockWay, key: keyof PathDraft, title: string) => (
    <label className="retirement-checkbox">
      <input
        type="checkbox"
        checked={Boolean(s.paths[way][key])}
        onChange={(e) =>
          pathUpdate(way, {
            [key]: e.target.checked,
            ...(key === "transferNet" ? { acceptance: "", exclusionConfirmed: false } : {}),
          })
        }
      />
      {title}
    </label>
  );
  const yn = [
    ["", "Offen"],
    ["yes", "Ja, konkret bestätigt"],
    ["no", "Nein, konkret belegt"],
  ] as const;
  const form = [
    ["open", "Noch offen"],
    ["plan", "Befristeten Plan modellieren"],
    ["annuity", "Lebenslange Rente modellieren"],
  ] as const;
  const taxDetails = (
    way: StockWay,
    contract: "old" | "new" | "transfer",
    capital: number | null | undefined,
  ) => {
    const key = contract === "old" ? "oldTax" : contract === "transfer" ? "transferTax" : "newTax",
      t = s.paths[way][key];
    const capitalContract = contract === "old" ? "old" : "new";
    const path = input.paths.find((p) => p.way === way)!;
    const valid = capital != null && t.scope === stockTaxScope(input, path, capitalContract, capital);
    const taxField = (
      k: keyof Pick<TaxDraft, "funded" | "unfunded" | "contributions" | "start" | "tranche" | "reference">,
      label: string,
      type = "text",
    ) => (
      <label>
        {label}
        <input
          type={type}
          value={t[k]}
          onChange={(e) =>
            pathUpdate(way, { [key]: { ...t, [k]: e.target.value, scope: "", capital: null } })
          }
        />
      </label>
    );
    return (
      <details className="retirement-help">
        <summary>
          Steuerherkunft{" "}
          {contract === "old"
            ? "Altvertrag"
            : contract === "transfer"
              ? "Übertragene Tranche"
              : "Neue Beiträge / Zulagen"}{" "}
          · {valid ? "gebundener Modellnachweis" : "offen"}
        </summary>
        <p>
          Nur Beträge mit eigenständigem synthetischem Nachweis für genau das Startkapital {currency(capital)}
          . Nicht zugeordnetes Kapital bleibt offen, auch bei Garantieauffüllung.
        </p>
        {way === "3" && (
          <>
            {taxField("tranche", "Tranche: belegter Kapitalwert am Auszahlstichtag in Euro")}
            {taxField("reference", "Synthetische Nachweiskennung")}
          </>
        )}
        {taxField("funded", "Geförderter Kapitalanteil in Euro")}
        {taxField("unfunded", "Ungeförderter Kapitalanteil in Euro")}
        {taxField("contributions", "Belegte verbleibende ungeförderte Beitragsbasis in Euro")}
        {taxField("start", "Belegter steuerlicher Vertragsbeginn", "month")}
        <button
          disabled={
            capital == null ||
            (way === "3" &&
              (!t.reference.trim() ||
                parseEuroCents(t.tranche) === null ||
                (parseEuroCents(t.tranche) ?? 0) > capital ||
                (parseEuroCents(t.funded) ?? 0) + (parseEuroCents(t.unfunded) ?? 0) >
                  (parseEuroCents(t.tranche) ?? 0))) ||
            [t.funded, t.unfunded].every((v) => parseEuroCents(v) === null) ||
            (parseEuroCents(t.funded) ?? 0) + (parseEuroCents(t.unfunded) ?? 0) > capital
          }
          onClick={() => {
            if (capital != null)
              pathUpdate(way, {
                [key]: { ...t, capital, scope: stockTaxScope(input, path, capitalContract, capital) },
              });
          }}
        >
          Synthetischen Herkunftsnachweis für diesen Modellstand binden
        </button>
        {t.scope && !valid && (
          <p role="status">Die Berechnungsgrundlage hat sich geändert. Nachweis bitte erneut prüfen.</p>
        )}
      </details>
    );
  };
  return (
    <section className="retirement-riester-journey">
      <nav className="retirement-steps" aria-label="Altersvorsorge-Schritte">
        <button onClick={back}>B1/B2 Vertrags- und Förderangaben</button>
        <button aria-current="step">B3 Bestandsvertragsanalyse</button>
      </nav>
      <div className="avd-segment" role="group" aria-label="Beratungsansicht B3">
        <button aria-pressed={!advisor} onClick={() => setAdvisor(false)}>
          Kundenansicht
        </button>
        <button aria-pressed={advisor} onClick={() => setAdvisor(true)}>
          Berateransicht
        </button>
      </div>
      <section className="panel retirement-form" aria-label="Gemeinsame Vergleichsgrundlagen">
        <h2>Gemeinsame Vergleichsgrundlagen</h2>
        <p>
          {ux.provider || "Anbieter offen"} · {ux.product || "Produkt offen"} · Beitragsjahr {draft.year}
        </p>
        <p>
          Wir untersuchen fünf getrennte Wege mit demselben datierten Eigenaufwand. Alle Modellwerte sind
          nominal und keine Anbieterzusage.
        </p>
        {ux.reported.depotValueCents && (
          <p>
            Depotwert laut Unterlage: {currency(Number(ux.reported.depotValueCents))} · Wertstichtag separat
            prüfen.
          </p>
        )}
        <div className="b3-field-grid">
          {field(
            "value",
            "Bestandswert in Euro (Modellgrundlage)",
            "text",
            formatted(ux.reported.depotValueCents),
          )}
          {field("valuationStart", "Stichtag des Bestandswerts und Modellstart", "month")}
          {field("payout", "Geplanter Auszahlbeginn", "month", ux.reported.contractPayoutStart?.slice(0, 7))}
          {field("birthMonth", "Geburtsmonat für Auszahltermin", "month", ux.reported.birthDate?.slice(0, 7))}
        </div>
        {advisor && (
          <>
            {field("valueReference", "Synthetische Belegkennung Bestandswert")}
            <label className="retirement-checkbox">
              <input
                type="checkbox"
                checked={s.valueConfirmed}
                onChange={(e) => update({ valueConfirmed: e.target.checked })}
              />
              Wert und Stichtag im synthetischen Vertrag belegt
            </label>
          </>
        )}
        <p>
          Eigener Jahresbeitrag aus B1:{" "}
          {oldContribution(draft).status === "valid"
            ? currency((oldContribution(draft) as { cents: number }).cents)
            : "Offen"}
        </p>
        <div className="b3-field-grid">
          {draft.mode === "annual"
            ? field("annualMonth", "Zahlungsmonat des Jahresbeitrags", "month")
            : draft.hasOneOff
              ? field("oneOffMonth", "Zahlungsmonat des Einmalbeitrags", "month")
              : null}
          {field("grantMonth", "Modelldatum Zulagengutschrift (optional)", "month")}
        </div>
        {!s.fundingCase.accounts.some(
          (a) => a.person.personId === caseId && a.person.year === draft.year,
        ) && (
          <details className="retirement-help">
            <summary>Tatsächlicher Förderregimeverlauf</summary>
            <p>
              Maßgeblich ist die Person, nicht allein der Altvertrag. Ein wirksamer Neuabschluss oder eine
              unwiderrufliche Erklärung wird ab dem betreffenden Beitragsjahr berücksichtigt.
            </p>
            <div className="b3-field-grid">
              <label>
                Bereits wirksames Ereignis
                <select
                  value={s.regimeType}
                  onChange={(e) =>
                    update({
                      regimeType: e.target.value,
                      regimeEventConfirmed: false,
                      historyComplete: false,
                    })
                  }
                >
                  <option value="">Offen / keines</option>
                  <option value="new-contract">Neuabschluss</option>
                  <option value="irrevocable-election">Unwiderrufliche Erklärung</option>
                </select>
              </label>
              {s.regimeType && field("regimeDate", "Wirksames Datum laut synthetischem Beleg", "date")}
            </div>
            {s.regimeType && (
              <label className="retirement-checkbox">
                <input
                  type="checkbox"
                  checked={s.regimeEventConfirmed}
                  onChange={(e) => update({ regimeEventConfirmed: e.target.checked })}
                />
                Wirksamkeit des Ereignisses als Modellannahme geprüft (S)
              </label>
            )}
            <label className="retirement-checkbox">
              <input
                type="checkbox"
                checked={s.historyComplete}
                onChange={(e) => update({ historyComplete: e.target.checked })}
              />
              Alle relevanten früheren Verträge und Erklärungen der Person für das Beitragsjahr geprüft
            </label>
            <p>Fehlende Historie bleibt offen. Modellierte Wechselwege sind davon getrennt.</p>
          </details>
        )}
        <details className="retirement-help">
          <summary>Weitere Sparjahre und Garantie</summary>
          <div className="b3-field-grid">
            {field("futureMonthly", "Monatsbeitrag ab Folgejahr in Euro")}
            {field("futureStart", "Beginn weiterer Beiträge", "month")}
            {field("futureEnd", "Letzte weitere Rate", "month")}
            {field(
              "oldGuarantee",
              "Altgarantie in Euro",
              "text",
              formatted(ux.reported.reportedGuaranteeCapitalCents),
            )}
            {field("guaranteeMonth", "Garantietermin", "month")}
            {field("guaranteeReference", "Synthetische Belegkennung Altgarantie")}
          </div>
          <label className="retirement-checkbox">
            <input
              type="checkbox"
              checked={s.guaranteeConfirmed}
              onChange={(e) => update({ guaranteeConfirmed: e.target.checked })}
            />
            Individuelle Altgarantie zum konkreten Termin synthetisch belegt
          </label>
        </details>
        {!input.budget && (
          <p role="status">
            Die zeitliche Zahlungsbasis ist noch offen. Ein Jahresbetrag allein ist kein datierter Geldfluss.
          </p>
        )}
      </section>
      <details className="panel retirement-help">
        <summary>Gemeinsames alternatives Stressszenario</summary>
        <p>
          Getrennte Portfoliomodelle mit identischen Zahlungen und demselben Crashmonat. Produktbezogene
          Arbeitswerte nach A4.2, keine individuelle Fondsallokationszusage.
        </p>
        <div className="b3-field-grid">
          {field("stressMonth", "Crashmonat", "month")}
          {field("stressLoss", "Aktienverlust in % als positive Zahl")}
        </div>
      </details>
      <details className="panel retirement-help">
        <summary>Gemeinsame Steuer- und Krankenversicherungsannahmen</summary>
        <p>
          Gilt für dieselbe Person und alle betrachteten Zahlungen eines Kalenderjahres. Die Herkunft je
          Vertrag wird getrennt nachgewiesen. Keine Prognose späterer Steuersätze.
        </p>
        <div className="b3-field-grid">
          <label>
            Berechnungstiefe
            <select value={s.taxMode} onChange={(e) => update({ taxMode: e.target.value })}>
              <option value="quick">Effektiver Modellsteuersatz</option>
              <option value="tariff">Einkommensteuertarif 2026 als Modell</option>
            </select>
          </label>
          {s.taxMode === "quick" ? (
            field("taxRate", "Effektiver Steuersatz in %")
          ) : (
            <>
              <label>
                Veranlagung
                <select value={s.assessment} onChange={(e) => update({ assessment: e.target.value })}>
                  <option value="single">Einzel</option>
                  <option value="joint">Zusammen</option>
                </select>
              </label>
              {field("otherIncome", "Übriges zu versteuerndes Jahreseinkommen in Euro")}
              {field("allowance", "Verbleibender Pauschbetrag in Euro")}
              {field("deductions", "Weitere Abzüge in Euro")}
              <p>Soli und Kirchensteuer bleiben in dieser Modellstufe offen.</p>
            </>
          )}
          <label>
            Versicherungsstatus
            <select value={s.insurance} onChange={(e) => update({ insurance: e.target.value })}>
              <option value="open">Offen</option>
              <option value="private">Privat</option>
              <option value="kvdr">KVdR</option>
              <option value="voluntary">Freiwillige GKV</option>
            </select>
          </label>
          {s.insurance === "voluntary" && (
            <>
              {field("ceiling", "Monatliche Beitragsbemessungsgrenze in Euro")}
              {field("minimum", "Mindestbemessung in Euro")}
              {field("existing", "Übrige beitragspflichtige monatliche Einnahmen in Euro")}
              {field("relevant", "Beitragsrelevanter Anteil in %")}
              {field("kvRate", "KV inkl. Zusatzbeitrag in %")}
              {field("pvRate", "PV in %")}
            </>
          )}
        </div>
      </details>
      {advisor && (
        <StockFundingPanel
          caseId={caseId}
          year={draft.year}
          initialPerson={input.oldFunding ?? input.person}
          value={s.fundingCase}
          oldStart={ux.reported.contractStart ?? ""}
          initialHistory={{
            complete: s.historyComplete,
            events:
              s.regimeDate && (s.regimeType === "new-contract" || s.regimeType === "irrevocable-election")
                ? [{ date: s.regimeDate, type: s.regimeType, confirmed: s.regimeEventConfirmed }]
                : [],
          }}
          receiptScope={stockReceiptScope(caseId, input.receiptIdentity, input.valuationStart)}
          openingScope={stockOpeningReceiptScope(
            stockReceiptScope(caseId, input.receiptIdentity, input.valuationStart),
            input.valuationStart,
            s.openingRevision,
          )}
          contractFocus={s.contractFocus}
          change={(fundingCase) => {
            const factsFor = (f: StockFundingCase, ids: Set<string>) =>
              f.accounts
                .flatMap((a) =>
                  a.contracts
                    .filter((c) => ids.has(c.id))
                    .map((c) => [a.person.personId, a.person.year, c.id, c.start ?? null, c.kind ?? "altzertg"]),
                )
                .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
            const allCaseFacts = (f: StockFundingCase) =>
              f.accounts
                .filter((a) => a.person.personId === caseId)
                .flatMap((a) =>
                  a.contracts.map((c) => [a.person.year, c.id, c.start ?? null, c.kind ?? "altzertg"]),
                )
                .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
            const caseContractsChanged =
              jsonHash(allCaseFacts(fundingCase)) !== jsonHash(allCaseFacts(s.fundingCase));
            const paths = Object.fromEntries(
              stockWays.map((w) => {
                const pw = s.paths[w];
                const relevantIds = new Set(
                  ["old", pw.actualTargetId, pw.transferSource, pw.transferTarget].filter(
                    (x): x is string => Boolean(x),
                  ),
                );
                const wayContractsChanged =
                  caseContractsChanged ||
                  jsonHash(factsFor(fundingCase, relevantIds)) !==
                    jsonHash(factsFor(s.fundingCase, relevantIds));
                return [
                  w,
                  wayContractsChanged ? { ...pw, targetReference: "" } : pw,
                ];
              }),
            ) as StockDraft["paths"];
            update({
              fundingCase: { ...fundingCase, revision: crypto.randomUUID() },
              paths,
            });
          }}
        />
      )}
      <StockDecisionContext value={s.decision} change={(decision) => update({ decision })} />
      <section className="panel" aria-label="Entscheidungsstand">
        <h2>
          {result.D === "vorrangig_zu_pruefen"
            ? "Belegter Prüfvorrang"
            : result.D === "gleichrangige_optionen"
              ? "Gleichrangig zu prüfende Wege"
              : result.D === "nur_bedingte_pruefreihenfolge"
                ? "Reihenfolge der nächsten Prüfhandlungen"
                : "Noch keine belastbare Priorität"}
        </h2>
        <p>
          {result.reason} Umfang: {result.scope.join(", ")}.
        </p>
        {advisor && (
          <>
            <button
              disabled={history.some((h) => h.revision === result.revision)}
              onClick={() =>
                setHistory((prior) => [
                  ...prior,
                  {
                    revision: result.revision,
                    D: result.D,
                    reason: result.reason,
                    scope: [...result.scope],
                    roles: { ...result.roles },
                    snapshot: structuredClone(input),
                    paths: result.paths.map((p) => ({ way: p.way, U: p.U, R: p.R, reasons: [...p.reasons] })),
                  },
                ])
              }
            >
              Aktuellen Prüfstand im Arbeitsspeicher festhalten
            </button>
            {history.length > 0 && (
              <details>
                <summary>Festgehaltene Prüfstände dieser Ansicht</summary>
                {history.map((h) => (
                  <section key={h.revision}>
                    <p>
                      {h.revision.slice(0, 12)} ·{" "}
                      {h.revision === result.revision ? "aktuell" : "historisch / veraltet"} · {h.D} · Umfang{" "}
                      {h.scope.join(", ")}
                    </p>
                    <p>{h.reason}</p>
                    <ul>
                      {h.paths.map((p) => (
                        <li key={p.way}>
                          {p.way} · {p.U} · {p.R} · {h.roles[p.way]}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </details>
            )}
          </>
        )}
      </section>
      <div className="retirement-riester-grid b3-way-grid">
        {result.paths.map((r) => {
          const w = r.way,
            p = s.paths[w],
            added = w === "3" || w === "4A" || w === "4B";
          const data = "total" in r ? r : null;
          return (
            <article className="panel retirement-riester-card" key={w} data-testid={"b3-way-" + w}>
              <div className="eyebrow">Weg {w}</div>
              <h2>{titles[w]}</h2>
              <p role="status">
                <strong>
                  {r.U === "bestaetigt_durchfuehrbar"
                    ? "Voraussetzungen für diesen Weg geprüft"
                    : r.U === "ausgeschlossen"
                      ? "Für diesen Weg ausgeschlossen"
                      : r.U === "nicht_untersucht"
                        ? "Nicht fachlich untersucht"
                        : "Voraussetzungen noch offen"}
                </strong>{" "}
                · {result.roles[w]}
              </p>
              <dl className="retirement-riester-facts">
                <div>
                  <dt>Altbestand am Auszahlbeginn (Modell)</dt>
                  <dd data-testid={"b3-old-" + w}>{currency(data?.oldBalance)}</dd>
                </div>
                {added && (
                  <div>
                    <dt>Neuvertrag am Auszahlbeginn (Modell)</dt>
                    <dd data-testid={"b3-new-" + w}>{currency(data?.newBalance)}</dd>
                  </div>
                )}
                <div>
                  <dt>Gesamt vor Auszahlbeginn</dt>
                  <dd data-testid={"b3-total-" + w}>{currency(data?.total)}</dd>
                </div>
                <div>
                  <dt>Eigenbeiträge Alt / Neu (Budget und zugeordnete Zusatz-Eigenzahlungen)</dt>
                  <dd>{input.budget ? currency(data?.ownOld) + " / " + currency(data?.ownNew) : "Offen"}</dd>
                </div>
                {s.fundingCase.ownPayments.length > 0 && (
                  <div>
                    <dt>Zusatz-Eigenzahlungen / Gesamteigenaufwand</dt>
                    <dd>
                      {currency(data?.extraOwn)} / {currency(data?.totalOwn)}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Bekannte modellierte Jahreszulage</dt>
                  <dd>{currency(data?.knownGrants)}</dd>
                </div>
                {data?.newCurve?.rows.at(-1) && "modelOrigin" in data.newCurve.rows.at(-1)! && (
                  <div>
                    <dt>Herkunft Neu (S-Modell, keine Beitragsbasis)</dt>
                    <dd>
                      {(() => {
                        const row = data.newCurve!.rows.at(-1)!;
                        return "modelOrigin" in row && row.modelOrigin
                          ? currency(row.modelOrigin.funded) +
                              " gefördert / " +
                              currency(row.modelOrigin.unfunded) +
                              " ungefördert / " +
                              currency(row.modelOrigin.unknown) +
                              " offen"
                          : "Offen";
                      })()}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Monatsleistung zu Beginn, Alt / Neu</dt>
                  <dd>
                    {currency(data?.oldPay?.rate)} / {currency(data?.newPay?.rate)}
                  </dd>
                </div>
                <div>
                  <dt>Planmonate Alt / Neu</dt>
                  <dd>
                    {data?.oldPay?.plan?.rows.length ?? "Offen"} /{" "}
                    {data?.newPay?.plan?.rows.length ?? "Offen"}
                  </dd>
                </div>
                <div>
                  <dt>Garantieauffüllung Alt / Neu (Modell)</dt>
                  <dd>
                    {currency(
                      data?.oldStart != null && data.oldBalance != null
                        ? data.oldStart - data.oldBalance
                        : null,
                    )}{" "}
                    /{" "}
                    {currency(
                      data?.newStart != null && data.newBalance != null
                        ? data.newStart - data.newBalance
                        : null,
                    )}
                  </dd>
                </div>
                {data?.net?.[0] && (
                  <>
                    <div>
                      <dt>Zusätzliche Einkommensteuer {data.net[0].year} (gemeinsam)</dt>
                      <dd>
                        {currency(
                          data.net[0].rows.every((r) => r.additionalTax !== null)
                            ? data.net[0].rows.reduce((sum, r) => sum + r.additionalTax!, 0)
                            : null,
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Zusätzliche KV/PV {data.net[0].year} (gemeinsam)</dt>
                      <dd>
                        {currency(
                          data.net[0].rows.every((r) => r.contribution !== null)
                            ? data.net[0].rows.reduce((sum, r) => sum + r.contribution!, 0)
                            : null,
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Netto im ersten Kalenderjahr der Auszahlung</dt>
                      <dd>
                        {currency(
                          data.net[0].rows.every((r) => r.netCents !== null)
                            ? data.net[0].rows.reduce((sum, r) => sum + r.netCents!, 0)
                            : null,
                        )}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              {data?.laterGrants.length ? (
                <p>
                  Spätere Zulagengutschriften:{" "}
                  {data.laterGrants
                    .map(
                      (g) =>
                        currency(g.cents) +
                        " · " +
                        g.month +
                        " · " +
                        g.contractId +
                        " · " +
                        (g.amountEvidence.class === "B" ? "belegt" : "angenommen"),
                    )
                    .join("; ")}
                  . Nicht im Startkapital. Davon dem Neu-Restplan mit Beleg zugeordnet:{" "}
                  {currency(data.planCredits?.reduce((a, c) => a + c.cents, 0))}. Sonstige Verwendung offen.
                </p>
              ) : null}
              {input.stress && (
                <details className="retirement-help">
                  <summary>Portfolio-Stress · Alt / Neu</summary>
                  <p>
                    Ohne Krise: {currency(data?.oldCurve?.stress?.base)} /{" "}
                    {currency(data?.newCurve?.stress?.base)}.
                  </p>
                  <p>
                    Mit Krise: {currency(data?.oldCurve?.stress?.stressed)} /{" "}
                    {currency(data?.newCurve?.stress?.stressed)}.
                  </p>
                  {pathField(w, "oldEquity", "Modellierte Aktienquote Alt in %")}
                  {added &&
                    pathField(w, "newEquity", "Modellierte Aktien-/Fondsquote Neu in % (je nach Szenario)")}
                  <p>Quoten sind Modellannahmen, keine Aussage zum tatsächlichen Aktienanteil eines Fonds.</p>
                </details>
              )}
              <details className="retirement-help">
                <summary>Weg individuell untersuchen</summary>
                <div className="retirement-form">
                  {added && (
                    <>
                      {option(w, "product", "AVD-Zielprodukt", [
                        ["", "Noch offen"],
                        ...products.map((product) => [product.id, product.name] as const),
                      ])}
                      {pathField(w, "newStart", "Beginn Neuvertrag", "month")}
                      {option(w, "actualTargetId", "Tatsächlicher Zielvertrag (falls vorhanden)", [
                        ["", "Nur Modellvertrag"],
                        ...Array.from(
                          new Set(
                            s.fundingCase.accounts
                              .filter((a) => a.person.personId === caseId)
                              .flatMap((a) => a.contracts.filter((c) => c.id !== "old").map((c) => c.id)),
                          ),
                        ).map((id) => [id, id] as const),
                      ])}
                      {p.actualTargetId &&
                        pathField(w, "targetReference", "Synthetische Belegkennung Zielvertragsidentität")}
                      {pathField(w, "newReturn", "Brutto-Modellrendite Neuvertrag in % (K1-Kosten separat)")}
                      {(p.product === "garantie" || p.product === "ruv-garantie-80") && (
                        <>
                          {pathField(w, "newGuaranteeAmount", "Belegte Zielgarantie in Euro")}
                          {pathField(w, "newGuaranteeDate", "Wirksamer Garantietermin", "month")}
                          {pathField(w, "newGuaranteeReference", "Synthetische Belegkennung Zielgarantie")}
                          {check(
                            w,
                            "newGuaranteeConfirmed",
                            "Individuelle Zielgarantie und zugrunde liegende Vertragsbedingungen synthetisch belegt",
                          )}
                        </>
                      )}
                    </>
                  )}
                  {w === "1" && (
                    <p>
                      Wirksames personenbezogenes Förderregime:{" "}
                      {input.paths.find((x) => x.way === "1")?.regime === "old"
                        ? "Altregime"
                        : input.paths.find((x) => x.way === "1")?.regime === "new"
                          ? "Neues Regime"
                          : "offen"}
                    </p>
                  )}
                  {w === "2" &&
                    pathField(
                      w,
                      "regimeElectionDate",
                      "Modelliertes Datum der unwiderruflichen Erklärung",
                      "date",
                    )}
                  {w !== "1" &&
                    check(
                      w,
                      "regimeConfirmed",
                      "Wirksamen bzw. für diesen Weg modellierten Regimewechsel und Jahresbezug geprüft",
                    )}
                  {pathField(w, "oldReturn", "Netto-Modellrendite Altvertrag in %")}
                  {w === "4B" && pathField(w, "share", "Anteil jeder Eigenrate im Altvertrag in %")}
                  {w === "4A" && (
                    <>
                      {pathField(w, "paidUpReference", "Synthetische Belegkennung Beitragsfreistellung")}
                      {check(w, "paidUp", "Freistellungsbedingungen synthetisch individuell belegt")}
                      {pathField(w, "paidUpGuarantee", "Belegte Garantie nach Freistellung in Euro")}
                    </>
                  )}
                  {w === "3" && (
                    <>
                      {pathField(w, "transferMonth", "Übertragungsmonat", "month")}
                      {pathField(w, "transferValue", "Tatsächlicher Übertragungswert in Euro")}
                      {check(w, "transferNet", "Übertragungswert bereits nach beiden Wechselkosten")}
                      {pathField(w, "sourceFee", "Separat belegte Abgebergebühr in Euro")}
                      {pathField(w, "destinationFee", "Separat belegte Empfängergebühr in Euro")}
                      {pathField(
                        w,
                        "transferCostsReference",
                        "Synthetische Belegkennung beide Wechselgebühren",
                      )}
                      {check(
                        w,
                        "transferCostsConfirmed",
                        "Vollständige Abgeber- und Empfängergebühren einschließlich Nullbetrag geprüft",
                      )}
                      <p>
                        Wechselgebühren:{" "}
                        {data?.transferCostsVerified
                          ? "B – vollständig belegt"
                          : "O – tatsächliche Kostenbasis offen"}
                      </p>
                      {pathField(w, "transferDate", "Belegtes Übertragungsdatum", "date")}
                      {pathField(w, "transferSource", "Synthetische Referenz Abgebervertrag")}
                      {pathField(w, "transferTarget", "Synthetische Referenz Zielvertrag")}
                      {option(w, "transferKind", "Übertragungsumfang", [
                        ["open", "Offen"],
                        ["full", "Vollständig"],
                        ["partial", "Teilweise"],
                      ])}
                      {pathField(w, "transferReference", "Eigenständiger synthetischer Übertragungsbeleg")}
                      {option(w, "acceptance", "Konkrete Annahme durch Zielanbieter", yn)}
                      {check(
                        w,
                        "transferOwnerConfirmed",
                        "Abgeber old und Zielvertrag gehören nach diesem konkreten Übertragsbeleg demselben Vertragsinhaber",
                      )}
                      <p>
                        Übertragsidentität:{" "}
                        {data?.transferOwnershipVerified
                          ? "B – Vertragsinhaber und Zuordnung bestätigt"
                          : "Offen – keine tatsächliche Korrekturfreigabe"}
                      </p>
                      {option(w, "exclusion", "Bestandssachverhalt zum konkreten Union-Transfer", [
                        ["open", "Unbekannt"],
                        ["none", "Keiner der drei"],
                        ["housing", "Wohn-Riester-Kapitalentnahme"],
                        ["divorce", "Versorgungsausgleich"],
                        ["death", "Eingegangener Todesfallübertrag"],
                      ])}
                      {pathField(w, "exclusionReference", "Synthetische Referenz konkreter Ausschluss")}
                      {check(w, "exclusionConfirmed", "Einschlägigen konkreten Negativbeleg geprüft")}
                      {advisor && (
                        <details className="retirement-help">
                          <summary>Belegte Übertragskorrektur</summary>
                          {pathField(w, "correctionDate", "Tatsächliches Korrekturdatum", "date")}
                          {pathField(w, "correctionReference", "Eigenständiger synthetischer Korrekturbeleg")}
                          {option(w, "correctionKind", "Korrekturart", [
                            ["reversal", "Rückbuchung"],
                            ["additional", "Zusätzlicher Übertrag"],
                          ])}
                          {pathField(w, "correctionOut", "Korrekturbetrag Abgang in Euro")}
                          {pathField(w, "correctionIn", "Korrekturbetrag Zugang in Euro")}
                          <button
                            disabled={
                              !validStockDay(p.correctionDate) ||
                              !p.correctionReference.trim() ||
                              parseEuroCents(p.correctionOut) === null ||
                              parseEuroCents(p.correctionIn) === null ||
                              input.paths.find((x) => x.way === w)?.transfer?.accepted !== true ||
                              !data?.transferOwnershipVerified ||
                              !data?.transferCostsVerified
                            }
                            onClick={() => {
                              const transfer = input.paths.find((x) => x.way === w)!.transfer!;
                              pathUpdate(w, {
                                transferCorrections: [
                                  ...p.transferCorrections,
                                  {
                                    id: crypto.randomUUID(),
                                    date: p.correctionDate,
                                    reference: p.correctionReference,
                                    kind: p.correctionKind,
                                    outCents: parseEuroCents(p.correctionOut),
                                    inCents: parseEuroCents(p.correctionIn),
                                    scope: stockTransferScope(input.caseId, input.receiptIdentity, transfer),
                                  },
                                ],
                              });
                            }}
                          >
                            Korrektur mit konkretem Übertrag verbinden
                          </button>
                          {p.transferCorrections.map((c) => (
                            <p key={c.id}>
                              {c.date} · {c.kind === "reversal" ? "Rückbuchung" : "Zusätzlicher Übertrag"} ·{" "}
                              {currency(c.outCents)} / {currency(c.inCents)} · {c.reference}
                              <button
                                onClick={() =>
                                  pathUpdate(w, {
                                    transferCorrections: p.transferCorrections.filter((x) => x.id !== c.id),
                                  })
                                }
                              >
                                Korrektur entfernen
                              </button>
                            </p>
                          ))}
                          {data?.transferCorrections?.open && (
                            <p role="status">Abgleich der Übertragskorrektur offen.</p>
                          )}
                        </details>
                      )}
                      <p>
                        Altgarantie laut individuellem Beleg:{" "}
                        {currency(input.paths.find((x) => x.way === w)?.oldGuarantee?.value)}. Keine Übernahme
                        als Übertragungswert.
                      </p>
                      <p>
                        Abgang: {currency(data?.transfer?.out)} · Zugang: {currency(data?.transfer?.in)}. Kein
                        neuer Eigenbeitrag.
                      </p>
                    </>
                  )}
                  <details className="retirement-help">
                    <summary>Gesondert belegte Kostenereignisse</summary>
                    <p>
                      Gleicher Gebührengegenstand und Monat nur einmal. Wechselgebühren werden im Übertrag
                      geprüft. Bereits dort oder in Rendite/K1 enthaltene Kosten nicht erneut abziehen.
                      Individuelle vollständige K2-Kostenmechanik ohne freigegebenen Nachweis offen.
                    </p>
                    {p.fees.map((fee, i) => (
                      <div key={fee.id} className="b3-field-grid">
                        {(["object", "month", "amount"] as const).map((key) => (
                          <label key={key}>
                            {key === "object"
                              ? "Gebührengegenstand (synthetische Referenz)"
                              : key === "month"
                                ? "Belastungsmonat"
                                : "Betrag in Euro"}
                            <input
                              type={key === "month" ? "month" : "text"}
                              value={fee[key]}
                              onChange={(e) =>
                                pathUpdate(w, {
                                  fees: p.fees.map((f, n) =>
                                    n === i ? { ...f, [key]: e.target.value, scope: undefined } : f,
                                  ),
                                })
                              }
                            />
                          </label>
                        ))}
                        <label>
                          Bereits enthalten
                          <select
                            value={fee.included}
                            onChange={(e) =>
                              pathUpdate(w, {
                                fees: p.fees.map((f, n) =>
                                  n === i ? { ...f, included: e.target.value, scope: undefined } : f,
                                ),
                              })
                            }
                          >
                            {yn.map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Belasteter Vertrag
                          <select
                            value={fee.contract}
                            onChange={(e) =>
                              pathUpdate(w, {
                                fees: p.fees.map((f, n) =>
                                  n === i
                                    ? { ...f, contract: e.target.value as "old" | "new", scope: undefined }
                                    : f,
                                ),
                              })
                            }
                          >
                            <option value="old">Alt</option>
                            {added && <option value="new">Neu</option>}
                          </select>
                        </label>
                        <label>
                          Kostenphase
                          <select
                            value={fee.phase ?? ""}
                            onChange={(e) =>
                              pathUpdate(w, {
                                fees: p.fees.map((f, n) =>
                                  n === i
                                    ? { ...f, phase: e.target.value as FeeDraft["phase"], scope: undefined }
                                    : f,
                                ),
                              })
                            }
                          >
                            <option value="">Offen</option>
                            <option value="saving">Ansparphase</option>
                            <option value="payout">Auszahlphase</option>
                          </select>
                        </label>
                        <label>
                          Konkrete Kostenbelegkennung
                          <input
                            value={fee.reference ?? ""}
                            onChange={(e) =>
                              pathUpdate(w, {
                                fees: p.fees.map((f, n) =>
                                  n === i ? { ...f, reference: e.target.value, scope: undefined } : f,
                                ),
                              })
                            }
                          />
                        </label>
                        <label className="retirement-checkbox">
                          <input
                            type="checkbox"
                            checked={fee.completePhase === true}
                            onChange={(e) =>
                              pathUpdate(w, {
                                fees: p.fees.map((f, n) =>
                                  n === i ? { ...f, completePhase: e.target.checked, scope: undefined } : f,
                                ),
                              })
                            }
                          />
                          Vollständiger Beleg dieser Kostenphase (auch bei 0 €)
                        </label>
                        <button
                          disabled={
                            !fee.reference?.trim() ||
                            !fee.phase ||
                            !fee.object ||
                            !fee.month ||
                            parseEuroCents(fee.amount) === null ||
                            !fee.included
                          }
                          onClick={() => {
                            const path = input.paths.find((x) => x.way === w)!;
                            const fact = path.fees.find((f) => f.id === fee.id)!;
                            pathUpdate(w, {
                              fees: p.fees.map((f, n) =>
                                n === i ? { ...f, scope: stockFeeScope(input, path, fact) } : f,
                              ),
                            });
                          }}
                        >
                          Kostenbeleg an Vertrag und Phase binden
                        </button>
                        <p>
                          {data?.feeEvidence?.known.some((f) => f.id === fee.id)
                            ? "B – Kostenbeleg gültig"
                            : data?.feeEvidence?.validIds.includes(fee.id)
                              ? "B – gleicher Gebührengegenstand einmal berücksichtigt"
                              : "O – Kostenbeleg offen oder widersprüchlich"}
                        </p>
                        <button onClick={() => pathUpdate(w, { fees: p.fees.filter((_, n) => n !== i) })}>
                          Kostenereignis entfernen
                        </button>
                      </div>
                    ))}
                    <p>
                      Separat belegte, nicht enthaltene Kosten:{" "}
                      {data?.feeEvidence?.known.length ? currency(data.feeEvidence.additional) : "Offen"}.{" "}
                      {data?.feeEvidence?.open ? "Weitere Kosten offen." : ""}
                    </p>
                    <button
                      onClick={() =>
                        pathUpdate(w, {
                          fees: [
                            ...p.fees,
                            {
                              id: crypto.randomUUID(),
                              object: "",
                              month: "",
                              amount: "",
                              included: "",
                              contract: "old",
                            },
                          ],
                        })
                      }
                    >
                      Belegtes Kostenereignis ergänzen
                    </button>
                  </details>
                  {advisor && added && (
                    <details className="retirement-help">
                      <summary>Abweichende belegte Zahlungszuordnung</summary>
                      {pathField(w, "routingFrom", "Abweichende Zuordnung ab Monat", "month")}
                      {option(w, "routingTo", "Ziel der abweichenden Zahlung", [
                        ["", "Offen"],
                        ["old", "Altvertrag"],
                        ["new", "Neuvertrag"],
                      ])}
                      {pathField(w, "routingReference", "Vereinbarung / synthetischer Zahlungsbeleg")}
                      <button
                        disabled={
                          !yearMonth(p.routingFrom) ||
                          !p.routingReference.trim() ||
                          !["old", "new"].includes(p.routingTo)
                        }
                        onClick={() =>
                          pathUpdate(w, {
                            fundingStrategy: {
                              ...p.fundingStrategy,
                              routing: [
                                ...p.fundingStrategy.routing.filter((r) => r.from !== p.routingFrom),
                                {
                                  from: p.routingFrom,
                                  to: p.routingTo as "old" | "new",
                                  reference: p.routingReference,
                                  scope: stockRoutingScope(
                                    input,
                                    input.paths.find((x) => x.way === w)!,
                                  ),
                                },
                              ],
                            },
                          })
                        }
                      >
                        Abweichende Zuordnung binden
                      </button>
                      {p.fundingStrategy.routing.map((r) => (
                        <p key={r.from}>
                          {r.from} · {r.to} ·{" "}
                          {r.scope ===
                          stockRoutingScope(
                            input,
                            input.paths.find((x) => x.way === w)!,
                          )
                            ? "gebunden"
                            : "veraltet"}
                          <button
                            onClick={() =>
                              pathUpdate(w, {
                                fundingStrategy: {
                                  ...p.fundingStrategy,
                                  routing: p.fundingStrategy.routing.filter((x) => x.from !== r.from),
                                },
                              })
                            }
                          >
                            Zuordnung entfernen
                          </button>
                        </p>
                      ))}
                    </details>
                  )}
                  {advisor && data && (
                    <details className="retirement-help">
                      <summary>Datierte Eigenzahlungen dieses Wegs</summary>
                      <ul data-testid={"b3-allocation-" + w}>
                        {data.allocation.map((e) => (
                          <li key={e.id}>
                            {e.month} · Alt {currency(e.old)} · Neu {currency(e.new)}
                            {e.extra ? " · Zusatzannahme (S)" : ""}
                          </li>
                        ))}
                        {data.actualOwnRecords.map((e) => (
                          <li key={e.id}>
                            {e.month} ·{" "}
                            {e.role === "old" ? "Alt" : e.role === "new" ? "Neu" : "Anderer belegter Vertrag"}{" "}
                            · {currency(e.signedCents)} · {e.reverses ? "Rückbuchung" : "Eigenzahlung (B)"}
                            {e.includedInOpening ? " · im Anfangsbestand enthalten" : ""} · {e.reference}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {advisor && (
                    <StockFundingStrategyPanel
                      caseId={caseId}
                      accounts={s.fundingCase.accounts}
                      added={added}
                      value={p.fundingStrategy}
                      result={data?.annualFunding ?? null}
                      change={(fundingStrategy) => pathUpdate(w, { fundingStrategy })}
                    />
                  )}
                  {advisor && added && data?.laterGrants.some((g) => g.amountEvidence.class === "B") && (
                    <details className="retirement-help">
                      <summary>Späte tatsächliche Gutschrift dem Restplan zuordnen</summary>
                      {pathField(
                        w,
                        "planCreditReference",
                        "Synthetischer Nachweis der Verwendung im Restplan",
                      )}
                      {data.laterGrants
                        .filter((g) => g.amountEvidence.class === "B")
                        .map((g) => (
                          <p key={g.id}>
                            {g.month} · {g.contractId} · {currency(g.cents)}
                            <button
                              disabled={
                                !p.planCreditReference.trim() ||
                                !(
                                  g.contractId === "new" ||
                                  (g.contractId === p.transferTarget && p.acceptance === "yes")
                                )
                              }
                              onClick={() =>
                                pathUpdate(w, {
                                  fundingStrategy: {
                                    ...p.fundingStrategy,
                                    planCredits: [
                                      ...(p.fundingStrategy.planCredits ?? []).filter(
                                        (x) => x.bookingId !== g.id,
                                      ),
                                      {
                                        bookingId: g.id,
                                        reference: p.planCreditReference,
                                        scope: stockPlanCreditScope(
                                          input,
                                          input.paths.find((x) => x.way === w)!,
                                        ),
                                      },
                                    ],
                                  },
                                })
                              }
                            >
                              Verwendung binden
                            </button>
                          </p>
                        ))}
                    </details>
                  )}
                  <h3>Auszahlung getrennt prüfen</h3>
                  {check(w, "hardLifetime", "Lebenslange Leistung im Zielvertrag ist zwingend")}
                  {w !== "3" && (
                    <>
                      {option(w, "oldForm", "Auszahlform Altvertrag", form)}
                      {pathField(w, "oldEnd", "Ende Altplan (exklusiver Folgemonat)", "month")}
                      {p.oldForm === "annuity" && pathField(w, "oldRate", "Belegte Alt-Monatsrente in Euro")}
                      {p.oldForm === "plan" &&
                        pathField(w, "oldLump", "Teilkapital im Altmodell in % (max. 30)")}{" "}
                      {p.oldForm === "plan" &&
                        option(w, "oldResidualAnnuity", "Restverrentung des individuellen Altplans", [
                          ["open", "Offen"],
                          ["retained", "Restverrentung belegt"],
                          ["waived", "Individuelle Abwahl belegt"],
                        ])}
                      {pathField(w, "oldPayoutReference", "Synthetische Belegkennung Alt-Auszahlrecht")}
                      {p.oldForm === "plan" && (
                        <p>
                          Restverrentung:{" "}
                          {data?.oldResidualAnnuity === "retained"
                            ? "B – vorgesehen"
                            : data?.oldResidualAnnuity === "waived"
                              ? "B – individuell abgewählt"
                              : "O – nicht individuell belegt"}
                        </p>
                      )}
                      {check(
                        w,
                        "oldPayoutConfirmed",
                        "Altplan / Abwahl der Restverrentung synthetisch individuell belegt",
                      )}
                    </>
                  )}
                  {added && (
                    <>
                      {option(w, "newForm", "Auszahlform Neuvertrag", form)}
                      {pathField(w, "newAge", "Plan bis Alter (Basis fest bis 85)")}
                      {p.newForm === "annuity" && pathField(w, "factor", "Modellrentenfaktor pro 10.000 €")}
                      {pathField(w, "newLump", "Teilkapital im Neu-Modell in % (max. 30)")}
                      {p.product && !p.product.startsWith("ruv-") && (
                        <>
                          {check(
                            w,
                            "selectiveLump",
                            "Getrennte Teilentnahme geförderter und ungeförderter Anteile",
                          )}
                          {p.selectiveLump && (
                            <>
                              {pathField(w, "fundedLump", "Geförderter Anteil in % (max. 30)")}
                              {pathField(w, "unfundedLump", "Ungeförderter Anteil in % (max. 100)")}
                            </>
                          )}
                        </>
                      )}
                    </>
                  )}
                  {pathField(w, "payoutReturn", "Netto-Modellrendite in der Auszahlung in %")}
                  {advisor && (
                    <>
                      {w !== "3" && taxDetails(w, "old", data?.oldStart)}
                      {w === "3" && taxDetails(w, "transfer", data?.newStart)}
                      {added && taxDetails(w, "new", data?.newStart)}
                      {pathField(w, "bankReference", "Belegkennung konkreter Vertriebsweg")}
                      {option(w, "bank", "Konkreter Vertriebsweg verfügbar", yn)}
                      {pathField(w, "oldCostsReference", "Synthetische Belegkennung Altvertragskosten")}
                      {check(w, "oldCostsKnown", "Altvertragskosten gesondert geprüft")}
                      {added && (
                        <>
                          {pathField(w, "newCostsReference", "Synthetische Belegkennung Neuvertragskosten")}
                          {check(w, "newCostsKnown", "Neuvertragskosten gesondert geprüft")}
                        </>
                      )}
                    </>
                  )}
                </div>
              </details>
              <details className="retirement-help">
                <summary>Offene Bedingungen und Grenzen</summary>
                <ul>
                  {r.reasons.map((reason, i) => (
                    <li key={i}>{reason}</li>
                  ))}
                </ul>
                {advisor && (
                  <>
                    <StockDecisionEvidence
                      key={w}
                      value={s.decision ?? initialDecision()}
                      way={w}
                      scope={r.scope}
                      change={(decision) => update({ decision })}
                    />
                    <p>
                      Revision {r.revision.slice(0, 12)} · R: {r.R} · nominal · keine individuelle Freigabe.
                    </p>
                  </>
                )}
              </details>
            </article>
          );
        })}
      </div>
      <p>
        Fehlende steuerliche Herkunft oder Restbeitragsgrundlage lässt die betroffenen Nettoanteile offen;
        unabhängig bestimmbare Brutto- und KV/PV-Werte bleiben erhalten.
      </p>
    </section>
  );
}
