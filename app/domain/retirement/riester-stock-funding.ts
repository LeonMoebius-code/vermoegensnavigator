import { jsonHash } from "../case/recovery-hash";
import { calculatePersonalFunding, type PersonYearInput } from "./premium-entitlement";
import {
  claimId,
  claimVersion,
  deriveFunding,
  type Booking,
  type Claim,
  type ClaimKey,
  type ClaimPart,
  type FundingRegister,
  type Hypothesis,
} from "./premium-funding";
import { open, type Evidence, type Open } from "./premium-contract";
import { allocateCharge } from "./payout-net";
import { isAmount } from "./payout-tax";
import {
  regimeForPersonYear,
  selectFundingContracts,
  type RegimeEvent,
  type StockWay,
  type DatedBudget,
} from "./riester-stock";

export type FundingContract = {
  id: string;
  start: string | null;
  /** Contract class is not the eligibility outcome of the two-contract test. */
  kind?: "altzertg" | "ordinary" | "open";
  continuation?: "regular" | "open";
  eligible: boolean | null;
  ownCents: number | null;
  requestedOn: string | null;
  application: "yes" | "no" | "open";
};

export type StockFundingAccount = {
  person: PersonYearInput;
  role: "direct" | "indirect" | "ineligible" | "open";
  historyComplete: boolean;
  regimeEvents: RegimeEvent[];
  contracts: FundingContract[];
  creditMonth: string | null;
  confirmed: string;
  partnerConditions: boolean;
  proof?: { reference: string; scope: string };
};

export type StockGrantBooking = {
  id: string;
  personId: string;
  year: number;
  component: "base" | "child" | "bonus";
  childId: string | null;
  claimContract: string;
  receiver: string;
  month: string;
  cents: number | null;
  reference: string;
  includedInOpening: boolean;
  scope: string;
  openingScope?: string;
  planCreditScope?: string;
  reverses?: string | null;
  /** Separate, actually documented receipt assignment, never a scenario assumption. */
  assignment?: {
    source: string;
    destination: string;
    effectiveMonth: string;
    kind: "full" | "partial";
    reference: string;
    scope: string;
  };
};

export type StockOwnPayment = {
  scope?: string;
  openingScope?: string;
  id: string;
  personId: string;
  contractId: string;
  month: string;
  cents: number | null;
  reference: string;
  includedInOpening: boolean;
};

export type StockFundingCase = {
  revision: string;
  accounts: StockFundingAccount[];
  bookings: StockGrantBooking[];
  ownPayments: StockOwnPayment[];
};

export type StockFundingStrategy = {
  /** These are hypothetical, alternative contract applications, not facts. */
  newApplications: {
    personId: string;
    year: number;
    application: FundingContract["application"];
    requestedOn: string | null;
    eligible: boolean | null;
  }[];
  oldApplications: {
    year: number;
    application: FundingContract["application"];
    requestedOn: string | null;
  }[];
  modelCreditMonth: string | null;
  planCredits?: { bookingId: string; reference: string; scope: string }[];
  /** Explicitly agreed allocation exception, scoped to this strategy. */
  routing: { from: string; to: "old" | "new"; reference: string; scope: string }[];
};

export const emptyStockFundingCase = (): StockFundingCase => ({
  revision: "initial",
  accounts: [],
  bookings: [],
  ownPayments: [],
});
export const emptyStockFundingStrategy = (): StockFundingStrategy => ({
  newApplications: [],
  oldApplications: [],
  modelCreditMonth: null,
  routing: [],
});

type FundingTransfer = { accepted: boolean | null; month: string } | null;
const monthValid = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const validStockDay = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
const rule = (year: number, regime: "new" | "old"): PersonYearInput["ruleVersion"] | null =>
  year === 2027
    ? regime === "new"
      ? "estg-2027-v1"
      : "alt-bestand-2027-checked-20261028"
    : year === 2028
      ? regime === "new"
        ? "estg-2028-v1"
        : "alt-bestand-2028-checked-20261028"
      : year === 2026 && regime === "old"
        ? "alt-2026-checked-20261028"
        : null;

const sumMoney = (values: readonly number[]) => {
  const total = values.reduce((sum, value) => sum + BigInt(value), 0n);
  return total <= BigInt(Number.MAX_SAFE_INTEGER) && total >= 0n ? Number(total) : null;
};
const accountKey = (account: StockFundingAccount) => jsonHash([account.person.personId, account.person.year]);
export function stockAccountScope(account: StockFundingAccount) {
  const { proof: _proof, ...data } = account;
  return jsonHash(data);
}
function accountEvidence(account: StockFundingAccount): Evidence & { class: "B" | "S" } {
  const verified = account.proof?.reference.trim() && account.proof.scope === stockAccountScope(account);
  return {
    class: verified ? "B" : "S",
    source: verified ? account.proof!.reference : "B3-Förderannahme",
    version: stockAccountScope(account),
  };
}
const modelEvidence = (account: StockFundingAccount): Evidence & { class: "S" } => ({
  class: "S",
  source: "B3-Fördermodell",
  version: stockAccountScope(account),
});

/** Actual booking scope belongs to the case, never the alternative road. */
export function stockReceiptScope(caseId: string, contractIdentity: unknown, _from: string) {
  return jsonHash(["B3-booking-context-v3", caseId, contractIdentity]);
}
export function stockOpeningReceiptScope(receiptScope: string, from: string, revision: string) {
  return jsonHash(["B3-opening-inclusion", receiptScope, from, revision]);
}

/** Compatibility for the directly supplied synthetic historical calculation. */
export function stockFundingBinding(
  accounts: readonly StockFundingAccount[],
  transfer: FundingTransfer,
  start: string,
) {
  return jsonHash([accounts, transfer, start]);
}

/** Deterministically project actual common facts into one strategy. No mutation. */
export function deriveStockAccounts(
  funding: StockFundingCase,
  strategy: StockFundingStrategy | undefined,
  caseId: string,
  way: StockWay,
  newStart: string,
  newRegimeConfirmed: boolean,
  allocation: readonly (DatedBudget & { old: number; new: number })[],
  electionDate?: string,
  actualScope?: string,
): StockFundingAccount[] {
  const added = way === "3" || way === "4A" || way === "4B";
  return funding.accounts.map((account) => {
    const { person } = account;
    const owner = person.personId === caseId;
    const year = String(person.year);
    const inYear = allocation.filter((event) => event.month.startsWith(year));
    const actualPayment = (id: string) =>
      funding.ownPayments.filter(
        (event) =>
          event.personId === person.personId && event.contractId === id && event.month.startsWith(year),
      );
    const contributions = (contract: FundingContract) => {
      const extras = actualPayment(contract.id);
      if (
        extras.some(
          (event) =>
            !isAmount(event.cents) ||
            !monthValid(event.month) ||
            !event.reference.trim() ||
            (actualScope !== undefined && event.scope !== actualScope) ||
            funding.ownPayments.filter((e) => e.reference === event.reference || e.id === event.id).length !==
              1,
        ) ||
        !isAmount(contract.ownCents)
      )
        return null;
      const modeled =
        owner && (contract.id === "old" || contract.id === "new")
          ? inYear.map((event) => event[contract.id as "old" | "new"])
          : [];
      return sumMoney([contract.ownCents, ...extras.map((event) => event.cents!), ...modeled]);
    };
    const contracts = account.contracts
      .filter((contract) => contract.id !== "new")
      .map((contract) => {
        const hypothetical =
          owner && contract.id === "old" && contract.application === "open"
            ? strategy?.oldApplications.find((a) => a.year === person.year)
            : undefined;
        return {
          ...contract,
          ownCents: contributions(contract),
          ...(hypothetical
            ? { application: hypothetical.application, requestedOn: hypothetical.requestedOn }
            : {}),
        };
      });
    if (owner && added && newStart && newStart.slice(0, 4) <= year) {
      const target = strategy?.newApplications.find((a) => a.personId === caseId && a.year === person.year);
      const newContract: FundingContract = {
        id: "new",
        start: newStart + "-01",
        kind: "altzertg",
        continuation: "regular",
        eligible: target?.eligible ?? null,
        ownCents: 0,
        application: target?.application ?? "open",
        requestedOn: target?.requestedOn ?? null,
      };
      contracts.push({ ...newContract, ownCents: contributions(newContract) });
    }
    const regimeEvents = [...account.regimeEvents];
    if (owner && way === "2" && newRegimeConfirmed && electionDate && validStockDay(electionDate))
      regimeEvents.push({
        date: electionDate,
        type: "irrevocable-election",
        confirmed: true,
      });
    const creditMonth = strategy?.modelCreditMonth ?? account.creditMonth;
    return {
      ...account,
      contracts,
      regimeEvents,
      // Scenario-derived amounts never elevate the underlying account to B.
      proof:
        jsonHash(contracts) === jsonHash(account.contracts) &&
        jsonHash(regimeEvents) === jsonHash(account.regimeEvents) &&
        creditMonth === account.creditMonth
          ? account.proof
          : undefined,
      creditMonth: creditMonth && inYear.some((event) => event.month > creditMonth) ? null : creditMonth,
    };
  });
}

/** Check the history independently of annual application/eligibility. */
function historyFor(accounts: readonly StockFundingAccount[], current: StockFundingAccount) {
  const history = accounts.filter(
    (entry) => entry.person.personId === current.person.personId && entry.person.year <= current.person.year,
  );
  const known = new Map<string, FundingContract>();
  let complete = current.historyComplete;
  const events = history.flatMap((entry) => entry.regimeEvents);
  for (const account of history)
    for (const contract of account.contracts) {
      const previous = known.get(contract.id);
      // Production explicitly supplies the contract type. Older synthetic callers
      // use the legacy all-pension-contract fixture shape.
      const kind = contract.kind ?? "altzertg";
      if (previous && (previous.start !== contract.start || (previous.kind ?? "altzertg") !== kind))
        complete = false;
      known.set(contract.id, contract);
      if (kind === "ordinary") continue;
      if (!contract.start || !validStockDay(contract.start)) {
        complete = false;
        events.push({ date: "", type: "new-contract", confirmed: false });
      } else if (contract.start >= "2027-01-01") {
        events.push({ date: contract.start, type: "new-contract", confirmed: kind === "altzertg" });
      }
      if (contract.continuation === "open") complete = false;
    }
  return { contracts: [...known.values()], events, complete };
}

function prepareAccounts(accounts: readonly StockFundingAccount[], issues: Open[]) {
  // A malformed or duplicated account cannot invalidate unrelated persons.
  const keyCounts = new Map<string, number>();
  const owners = new Map<string, Set<string>>();
  for (const account of accounts) {
    keyCounts.set(accountKey(account), (keyCounts.get(accountKey(account)) ?? 0) + 1);
    for (const contract of account.contracts) {
      const set = owners.get(contract.id) ?? new Set<string>();
      set.add(account.person.personId);
      owners.set(contract.id, set);
    }
  }
  const prepared = accounts
    .filter((account) => {
      const conflict =
        keyCounts.get(accountKey(account)) !== 1 ||
        !account.person.personId.trim() ||
        !Number.isInteger(account.person.year) ||
        account.person.year < 2026 ||
        account.person.year > 2028 ||
        account.person.children.some((c) => !c.id.trim()) ||
        new Set(account.person.children.map((c) => c.id)).size !== account.person.children.length ||
        account.contracts.some((contract) => owners.get(contract.id)!.size !== 1);
      if (conflict) issues.push(open("B3_PERSON_CONTRACT_CONFLICT", accountKey(account)));
      return !conflict;
    })
    .map((account) => {
      const p = account.person;
      const year = p.year;
      const history = historyFor(accounts, account);
      const regime = regimeForPersonYear(year, history.complete, history.events);
      const scope =
        account.confirmed.trim() &&
        account.historyComplete &&
        account.contracts.every(
          (contract) =>
            contract.kind === "ordinary" ||
            (contract.application !== "open" &&
              (contract.application === "no" ||
                (contract.requestedOn !== null && validStockDay(contract.requestedOn))) &&
              contract.start !== null &&
              contract.start.slice(0, 4) <= String(year) &&
              isAmount(contract.ownCents)),
        );
      const selection =
        scope && history.complete
          ? selectFundingContracts(
              account.contracts.map((contract) => ({
                ...contract,
                requestedOn: contract.application === "yes" ? contract.requestedOn : null,
              })),
              account.role === "indirect" ? "indirect" : "direct",
              history.contracts,
            )
          : null;
      const safeSelection =
        selection && sumMoney(selection.selected.map((contract) => contract.ownCents!)) !== null
          ? selection
          : null;
      const evidence = accountEvidence(account);
      const contracts =
        safeSelection?.selected.map((contract) => ({
          id: contract.id,
          ownCents: contract.ownCents!,
          eligibility: evidence,
        })) ?? [];
      const newRule = regime && rule(year, regime);
      if (!newRule || !safeSelection || account.role === "open")
        issues.push(open("B3_PERSON_YEAR_OPEN", accountKey(account)));
      const person: PersonYearInput = {
        ...p,
        ruleVersion: newRule ?? p.ruleVersion,
        contracts,
        allocations: [],
        situation:
          newRule && safeSelection && account.role !== "open" && account.role !== "indirect"
            ? {
                value:
                  account.role === "direct" ? (regime === "new" ? "direct_new" : "direct_old") : "ineligible",
                evidence,
              }
            : null,
        contractScope: newRule && safeSelection ? evidence : null,
      };
      return { account, selection: safeSelection, regime, person };
    });
  for (const entry of prepared) {
    const { account, person } = entry;
    if (account.role !== "indirect" || !entry.selection || !entry.regime || !account.partnerConditions)
      continue;
    const partner = prepared.find(
      (other) =>
        other.person.personId === person.partnerPersonId &&
        other.person.year === person.year &&
        other.account.role === "direct" &&
        other.person.partnerPersonId === person.personId &&
        other.person.situation,
    );
    if (
      !partner ||
      accounts.filter((a) => a.person.year === person.year && a.person.partnerPersonId === person.personId)
        .length !== 1 ||
      accounts.filter(
        (a) => a.person.year === person.year && a.person.partnerPersonId === partner.person.personId,
      ).length !== 1
    ) {
      issues.push(open("B3_PARTNER_LINK_OPEN", accountKey(account)));
      continue;
    }
    const evidence = accountEvidence(account);
    entry.person = { ...person, situation: { value: "indirect", evidence } };
    if (entry.regime === "new" && partner.regime === "old") {
      // A modeled exclusion is S, never upgraded by the pairing itself.
      const source = accountEvidence(partner.account);
      entry.person = {
        ...entry.person,
        partnerReview: {
          value: "old_direct_new_indirect_excluded",
          evidence: {
            class: evidence.class === "B" && source.class === "B" ? "B" : "S",
            source: "B3-§90-Abs2-S7",
            version: jsonHash([evidence, source]),
          },
        },
      };
    }
  }
  return prepared;
}

type ReceiptAssignment = Readonly<{
  bookingId: string;
  originalClaim: string;
  originalContract: string;
  receiver: string;
  month: string;
  reference: string;
  scope: string;
}>;

function receiptLedger(
  bookings: readonly StockGrantBooking[],
  scope: string,
  from: string,
  claims: readonly Claim[],
  transfer: FundingTransfer,
  legacy: boolean,
  actualAccounts: readonly StockFundingAccount[],
  openingScope: string,
) {
  const history: Claim[] = [];
  const events: Booking[] = [];
  const assignments: ReceiptAssignment[] = [];
  const conflicts = new Set<string>();
  const issues: Open[] = [];
  const duplicates = new Set(
    bookings
      .filter((b, i) => bookings.findIndex((x) => x.id === b.id || x.reference === b.reference) !== i)
      .flatMap((b) => bookings.filter((x) => x.id === b.id || x.reference === b.reference).map((x) => x.id)),
  );
  const keyFor = (entry: StockGrantBooking): ClaimKey => ({
    personId: entry.personId,
    year: entry.year,
    component: entry.component,
    childId: entry.childId,
    bonusLifetimeKey: entry.component === "bonus" ? jsonHash([entry.personId, "entry-bonus"]) : null,
  });
  const currentFor = (entry: StockGrantBooking) =>
    claims.find((c) => claimId(c.key) === claimId(keyFor(entry)));
  const receipts = new Map<
    string,
    { event: Booking; claim: Claim; part: ClaimPart; source: StockGrantBooking }
  >();
  const reversed = new Map<string, bigint>();
  const sourceKey = (entry: StockGrantBooking) => claimId(keyFor(entry));
  const reject = (entry: StockGrantBooking) => {
    conflicts.add(sourceKey(entry));
    issues.push(open("B3_BOOKING_CONFLICT", entry.id));
  };
  const redirect = (entry: StockGrantBooking) =>
    entry.receiver === entry.claimContract ||
    (entry.assignment?.scope === scope &&
      entry.assignment.reference.trim() &&
      entry.assignment.source === entry.claimContract &&
      entry.assignment.destination === entry.receiver &&
      monthValid(entry.assignment.effectiveMonth) &&
      entry.assignment.effectiveMonth <= entry.month) ||
    // Directly supplied legacy synthetic fixture with an actually accepted full transfer.
    (legacy &&
      transfer?.accepted === true &&
      entry.claimContract === "old" &&
      entry.receiver === "new" &&
      entry.month >= transfer.month);
  const owns = (entry: StockGrantBooking, id: string, claim: boolean) =>
    actualAccounts.some(
      (a) =>
        a.person.personId === entry.personId &&
        (!claim || a.person.year === entry.year) &&
        a.contracts.some((c) => c.id === id && c.kind !== "ordinary"),
    );
  const valid = (entry: StockGrantBooking) =>
    (legacy || (owns(entry, entry.claimContract, true) && owns(entry, entry.receiver, false))) &&
    entry.scope === scope &&
    entry.reference.trim() &&
    entry.id &&
    entry.personId &&
    Number.isInteger(entry.year) &&
    entry.year >= 2026 &&
    entry.year <= 2028 &&
    (entry.component === "child" ? Boolean(entry.childId) : entry.childId === null) &&
    monthValid(entry.month) &&
    Number(entry.month.slice(0, 4)) >= entry.year &&
    typeof entry.cents === "number" &&
    Number.isSafeInteger(entry.cents) &&
    entry.cents !== 0 &&
    !duplicates.has(entry.id) &&
    redirect(entry);
  const ordered = [...bookings].sort(
    (a, b) =>
      a.month.localeCompare(b.month) ||
      Number(a.cents! < 0) - Number(b.cents! < 0) ||
      a.id.localeCompare(b.id),
  );
  for (const entry of ordered) {
    if (!valid(entry)) {
      reject(entry);
      continue;
    }
    const evidence = { class: "B" as const, source: entry.reference, version: jsonHash(entry) };
    const current = currentFor(entry);
    const openingValid =
      entry.includedInOpening && entry.month <= from && (legacy || entry.openingScope === openingScope);
    if (entry.includedInOpening && !openingValid) issues.push(open("B3_OPENING_INCLUSION_OPEN", entry.id));
    if (entry.cents! > 0) {
      if (entry.reverses) {
        reject(entry);
        continue;
      }
      // The immutable historical claim/part describe the actual receipt, not
      // the currently modeled claim. Its source allocation is kept separately.
      const partId = jsonHash([
        "B3-receipt-part",
        sourceKey(entry),
        entry.claimContract,
        entry.receiver,
        entry.id,
      ]);
      const part: ClaimPart = {
        id: partId,
        contractId: entry.receiver,
        allocationId: partId,
        allocationVersion: evidence.version,
        cents: entry.cents!,
        evidence,
      };
      const historical: Claim = {
        key: keyFor(entry),
        claimRevision: jsonHash(["B3-receipt", entry.id, entry.scope]),
        regimeVersion: "B3-historical-receipt",
        sourceVersion: evidence.version,
        amount: null,
        eligibility: null,
        parts: [part],
        supersedes: null,
        reconciliationGroup: null,
      };
      if (entry.receiver !== entry.claimContract)
        assignments.push(
          Object.freeze({
            bookingId: entry.id,
            originalClaim: sourceKey(entry),
            originalContract: entry.claimContract,
            receiver: entry.receiver,
            month: entry.month,
            reference: entry.assignment?.reference ?? entry.reference,
            scope,
          }),
        );
      const event: Booking = {
        id: entry.id,
        externalId: entry.id,
        kind: "grant",
        month: entry.month,
        cents: entry.cents!,
        contractId: entry.receiver,
        claim: sourceKey(entry),
        claimVersion: claimVersion(historical),
        partId,
        allocationId: partId,
        bookingVersion: evidence.version,
        reverses: null,
        openingInclusion: openingValid ? openingScope : null,
        amountEvidence: evidence,
      };
      history.push(historical);
      events.push(event);
      receipts.set(entry.id, { event, claim: historical, part, source: entry });
      // Documented payment remains history even if the currently modeled
      // entitlement or recipient differs. It cannot authorize a second grant.
      if (!current || !current.parts.some((p) => p.contractId === entry.claimContract))
        issues.push(open("B3_BOOKING_COVERAGE_OPEN", entry.id));
    } else {
      const original = entry.reverses && receipts.get(entry.reverses);
      const debit = -BigInt(entry.cents!);
      if (
        !original ||
        original.event.claim !== sourceKey(entry) ||
        original.event.contractId !== entry.receiver ||
        original.source.claimContract !== entry.claimContract ||
        original.event.month > entry.month ||
        (reversed.get(original.event.id) ?? 0n) + debit > BigInt(original.event.cents)
      ) {
        reject(entry);
        continue;
      }
      reversed.set(original.event.id, (reversed.get(original.event.id) ?? 0n) + debit);
      events.push({
        ...original.event,
        id: entry.id,
        externalId: entry.id,
        month: entry.month,
        cents: entry.cents!,
        bookingVersion: evidence.version,
        reverses: original.event.id,
        openingInclusion: openingValid ? openingScope : null,
        amountEvidence: evidence,
      });
    }
  }
  // An overbooked original part is not silently reconciled with scenario
  // entitlements; known receipt facts stay independent, model remainder O.
  for (const claim of claims) {
    const id = claimId(claim.key);
    const related = events.filter((event) => event.claim === id);
    if (
      claim.amount &&
      related.reduce((total, event) => total + BigInt(event.cents), 0n) > BigInt(claim.amount.cents)
    ) {
      conflicts.add(id);
      issues.push(open("B3_BOOKING_COVERAGE_OPEN", id));
    }
  }
  return { history, events, assignments, issues, conflicts };
}

export function annualStockFunding(
  accounts: readonly StockFundingAccount[],
  bookings: readonly StockGrantBooking[],
  transfer: FundingTransfer,
  from: string,
  through: string,
  revision: string,
  actualScope?: string,
  actualAccounts: readonly StockFundingAccount[] = accounts,
  actualOpeningScope?: string,
) {
  const issues: Open[] = [];
  const prepared = prepareAccounts(accounts, issues);
  const people = prepared.map((entry) => entry.person);
  const initial = calculatePersonalFunding(people, false, true);
  const allocated = people.map((person) => {
    const claims = initial.find(
      (result) => result.personId === person.personId && result.year === person.year,
    )!.claims;
    const weights =
      person.situation?.value === "indirect"
        ? person.contracts.map(() => 1)
        : person.contracts.map((c) => c.ownCents);
    const allocations = claims.flatMap((claim) =>
      claim.amount && sumMoney(weights)
        ? allocateCharge(claim.amount.cents, weights).flatMap((cents, i) =>
            cents
              ? [
                  {
                    component: claim.key.component,
                    childId: claim.key.childId,
                    contractId: person.contracts[i].id,
                    cents,
                    evidence: {
                      class: claim.amount!.evidence.class === "B" ? ("B" as const) : ("S" as const),
                      source: "B3-§87",
                      version: jsonHash([claim.key, weights]),
                    },
                  },
                ]
              : [],
          )
        : [],
    );
    return { ...person, allocations };
  });
  const results = calculatePersonalFunding(allocated, false, true);
  const claims = results.flatMap((result) => result.claims);
  const scope = actualScope ?? stockFundingBinding(accounts, transfer, from);
  const openingScope = actualOpeningScope ?? scope;
  const receipts = receiptLedger(
    bookings,
    scope,
    from,
    claims,
    transfer,
    actualScope === undefined,
    actualAccounts,
    openingScope,
  );
  const hypotheses: Hypothesis[] = claims.flatMap((claim) => {
    const account = accounts.find(
      (a) => a.person.personId === claim.key.personId && a.person.year === claim.key.year,
    )!;
    const month = account.creditMonth;
    const id = claimId(claim.key);
    // Actual receipts cannot be overwritten by an assumed alternative. Only a
    // separately documented remainder may subsequently be projected.
    if (
      !month ||
      !monthValid(month) ||
      Number(month.slice(0, 4)) < claim.key.year ||
      receipts.conflicts.has(id) ||
      bookings.some(
        (b) =>
          claimId({
            ...claim.key,
            personId: b.personId,
            year: b.year,
            component: b.component,
            childId: b.childId,
            bonusLifetimeKey: b.component === "bonus" ? jsonHash([b.personId, "entry-bonus"]) : null,
          }) === id,
      )
    )
      return [];
    return claim.parts.map((part) => ({
      id: jsonHash([revision, part.id, month]),
      kind: "grant" as const,
      month,
      cents: part.cents,
      contractId: part.contractId,
      amountEvidence: modelEvidence(account),
      claim: id,
      claimVersion: claimVersion(claim),
      partId: part.id,
      allocationId: part.allocationId,
      allocationVersion: part.allocationVersion,
      hypothesisVersion: revision,
      scheduleRevision: revision,
      confirmedBookingIds: [],
    }));
  });
  const register: FundingRegister = {
    registerVersion: revision,
    claims: [...claims, ...receipts.history],
    activeClaimVersions: claims.map(claimVersion),
    booked: receipts.events,
    opening: {
      id: openingScope,
      composition: receipts.issues.some((i) => i.reason === "B3_OPENING_INCLUSION_OPEN") ? "open" : "known",
      includedBookingIds: receipts.events.filter((event) => event.openingInclusion).map((event) => event.id),
    },
    hypothesis: accounts.length
      ? {
          version: revision,
          scheduleRevision: revision,
          firstYear: Math.min(...accounts.map((a) => a.person.year)),
          lastYear: Math.max(...accounts.map((a) => a.person.year)),
          events: hypotheses,
        }
      : null,
    claimIssues: [...issues, ...results.flatMap((result) => result.issues), ...receipts.issues],
    disjointSettlements: [],
  };
  const ledger = deriveFunding(register, { from, through, lastFundingYear: Number(through.slice(0, 4)) });
  return {
    register,
    claims,
    results,
    selection: prepared.map((entry) => ({
      personId: entry.person.personId,
      year: entry.person.year,
      regime: entry.regime,
      selected: entry.selection?.selected.map((c) => c.id) ?? null,
      excluded: entry.selection?.excluded ?? [],
    })),
    later: ledger.outsideValuation.filter((event) => event.month > through),
    payments: ledger.perspectives.BEDINGT_KOMBINIERT.payments,
    scope,
    issues: ledger.perspectives.BEDINGT_KOMBINIERT.issues,
    assignments: receipts.assignments,
  };
}
