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
  type StockReceiptCoverage,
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
  /** Derived read-only archival facts; never part of editable account evidence. */
  regimeHistory?: readonly StockRegimeProof[];
  regimeContext?: string;
  archiveContext?: string;
};

export type StockOwnershipCorrection = Readonly<{
  id: string;
  contractId: string;
  owner: string | null;
  previousOwners: readonly string[];
  reference: string;
  scope: string;
  context?: string;
  revoked?: boolean;
}>;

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
  ownershipScope?: string;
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
  ownershipScope?: string;
  kind?: "actual" | "model";
  eligible?: boolean | null;
  reverses?: string;
  contributionYear?: number;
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

export function stockBookingOwnershipScope(entry: StockGrantBooking) {
  return jsonHash([
    entry.scope,
    entry.personId,
    entry.year,
    entry.claimContract,
    entry.receiver,
    entry.month,
    entry.id,
    entry.reference,
  ]);
}
export function stockOwnOwnershipScope(entry: StockOwnPayment) {
  return jsonHash([entry.scope, entry.personId, entry.contractId, entry.month, entry.id, entry.reference]);
}
const isProvenStockAccount = (a: StockFundingAccount) =>
  Boolean(a.proof?.reference.trim() && a.proof.scope === stockAccountScope(a));

function archivedContractEntries(
  funding: Pick<StockFundingCase, "accountHistory">,
  contractId: string,
  context?: string,
) {
  return (funding.accountHistory ?? []).flatMap((a) => {
    if (!isProvenStockAccount(a)) return [];
    if (contractId === "old" && a.archiveContext && context && a.archiveContext !== context) return [];
    return a.contracts.filter((c) => c.id === contractId).map((c) => ({ a, c }));
  });
}

export function stockContractOwnershipScope(
  funding: Pick<StockFundingCase, "accounts" | "accountHistory">,
  contractId: string,
  context?: string,
) {
  const activeOwners = funding.accounts
    .flatMap((a) =>
      a.contracts
        .filter((c) => c.id === contractId)
        .map((c) => [a.person.personId, a.person.year, c.id, c.start ?? null, c.kind ?? "altzertg"]),
    )
    .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
  const archivedProven = archivedContractEntries(funding, contractId, context)
    .map(({ a, c }) => [
      a.person.personId,
      a.person.year,
      a.proof!.reference,
      a.proof!.scope,
      c.id,
      c.start ?? null,
      c.kind ?? "altzertg",
    ])
    .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
  return jsonHash([
    "B3-contract-ownership-v1",
    contractId,
    contractId === "old" ? (context ?? null) : null,
    activeOwners,
    archivedProven,
  ]);
}

export function stockContractOwnership(
  funding: Pick<StockFundingCase, "accounts" | "accountHistory" | "ownershipCorrections">,
  contractId: string,
  personId: string,
  context?: string,
) {
  const activeForeign = funding.accounts.some(
    (a) => a.person.personId !== personId && a.contracts.some((c) => c.id === contractId),
  );
  const archived = archivedContractEntries(funding, contractId, context);
  const archivedForeign = [
    ...new Set(archived.filter(({ a }) => a.person.personId !== personId).map(({ a }) => a.person.personId)),
  ].sort();
  const currentScope = stockContractOwnershipScope(funding, contractId, context);
  const hasValidCorrection = (funding.ownershipCorrections ?? []).some(
    (corr) =>
      !corr.revoked &&
      corr.contractId === contractId &&
      corr.owner === personId &&
      Boolean(corr.reference.trim()) &&
      (contractId !== "old" || !corr.context || !context || corr.context === context) &&
      corr.scope === currentScope &&
      archivedForeign.every((owner) => corr.previousOwners.includes(owner)),
  );
  return {
    activeForeign,
    archivedForeign,
    resolved: archivedForeign.length > 0 && !activeForeign && hasValidCorrection,
    conflicted: activeForeign || (archivedForeign.length > 0 && !hasValidCorrection),
  };
}

export function correctStockContractOwnership(
  funding: StockFundingCase,
  contractId: string,
  owner: string | null,
  reference: string,
  context?: string,
): StockFundingCase {
  if (!contractId.trim() || !reference.trim()) return funding;
  const archived = archivedContractEntries(funding, contractId, context);
  const archivedOwners = [...new Set(archived.map(({ a }) => a.person.personId))].sort();
  const existing = funding.ownershipCorrections ?? [];
  if (
    existing.some((c) => c.reference === reference) ||
    archived.some(({ a }) => a.proof?.reference === reference)
  )
    return funding;
  const hasForeignArchived = archivedOwners.some((o) => o !== owner);
  const hasActiveConflict = funding.accounts.some(
    (a) => a.person.personId !== owner && a.contracts.some((c) => c.id === contractId),
  );
  if (!hasForeignArchived || hasActiveConflict) return funding;
  const entry = {
    contractId,
    owner,
    previousOwners: archivedOwners.filter((o) => o !== owner),
    reference,
    scope: stockContractOwnershipScope(funding, contractId, context),
    ...(contractId === "old" && context ? { context } : {}),
  };
  const correction: StockOwnershipCorrection = Object.freeze({
    ...entry,
    id: jsonHash(["B3-ownership-correction", entry]),
  });
  return { ...funding, ownershipCorrections: [...existing, correction] };
}

export function openStockOwnershipConflicts(
  funding: Pick<
    StockFundingCase,
    "accounts" | "accountHistory" | "ownershipCorrections" | "ownPayments" | "bookings"
  >,
  context?: string,
  caseId?: string,
) {
  const byContract = new Map<string, Set<string>>();
  const addOwner = (contractId: string, personId: string) => {
    if (!contractId || !personId) return;
    const set = byContract.get(contractId) ?? new Set<string>();
    set.add(personId);
    byContract.set(contractId, set);
  };
  for (const a of funding.accounts) {
    for (const c of a.contracts) addOwner(c.id, a.person.personId);
  }
  for (const a of funding.accountHistory ?? []) {
    if (!isProvenStockAccount(a)) continue;
    for (const c of a.contracts) {
      if (c.id === "old" && a.archiveContext && context && a.archiveContext !== context) continue;
      addOwner(c.id, a.person.personId);
    }
  }
  for (const e of funding.ownPayments ?? []) {
    if (e.kind !== "model") addOwner(e.contractId, e.personId);
  }
  for (const b of funding.bookings ?? []) {
    addOwner(b.claimContract, b.personId);
    addOwner(b.receiver, b.personId);
  }
  const conflicts: { contractId: string; owners: string[] }[] = [];
  for (const [contractId, ownersSet] of byContract.entries()) {
    const owners = [...ownersSet].sort();
    const hasArchivedForeignForCase = Boolean(
      caseId && stockContractOwnership(funding, contractId, caseId, context).archivedForeign.length > 0,
    );
    if (owners.length < 2 && !hasArchivedForeignForCase) continue;
    const anyResolved = caseId
      ? stockContractOwnership(funding, contractId, caseId, context).resolved
      : owners.some((o) => stockContractOwnership(funding, contractId, o, context).resolved);
    if (!anyResolved) conflicts.push({ contractId, owners });
  }
  return conflicts.sort((a, b) => a.contractId.localeCompare(b.contractId));
}

/** One ledger; a model scenario is not a booked payment, and reversal identity must match. */
export function stockOwnLedger(funding: StockFundingCase, scope?: string, contractContext?: string) {
  const valid: StockOwnPayment[] = [],
    invalid: StockOwnPayment[] = [];
  const remaining = new Map<string, number>();
  for (const e of [...funding.ownPayments].sort(
    (a, b) => a.month.localeCompare(b.month) || Number(Boolean(a.reverses)) - Number(Boolean(b.reverses)),
  )) {
    const model = e.kind === "model";
    const accounts = funding.accounts.filter(
      (a) => a.person.personId === e.personId && a.person.year === stockOwnYear(e),
    );
    const contracts = accounts.flatMap((a) => a.contracts.filter((c) => c.id === e.contractId));
    const ownership = stockContractOwnership(funding, e.contractId, e.personId, contractContext);
    const archivedOwnBadStart =
      contracts.length === 0 &&
      archivedContractEntries(funding, e.contractId, contractContext).some(
        ({ a, c }) =>
          a.person.personId === e.personId &&
          a.person.year === stockOwnYear(e) &&
          (!c.start || c.start.slice(0, 7) > e.month),
      );
    const prior = valid.find((p) => p.id === e.reverses);
    const validCorrection =
      !e.reverses ||
      Boolean(
        prior &&
        prior.kind !== "model" &&
        !prior.reverses &&
        prior.personId === e.personId &&
        prior.contractId === e.contractId &&
        prior.month <= e.month &&
        stockOwnYear(prior) === stockOwnYear(e) &&
        e.cents !== null &&
        e.cents > 0 &&
        e.cents <= (remaining.get(prior.id) ?? 0) &&
        !e.includedInOpening &&
        prior.eligible === e.eligible,
      );
    if (
      !isAmount(e.cents) ||
      e.cents === 0 ||
      !monthValid(e.month) ||
      !e.reference.trim() ||
      (!e.reverses && stockOwnYear(e) !== Number(e.month.slice(0, 4))) ||
      (scope !== undefined && scope !== e.scope) ||
      funding.ownPayments.filter((x) => x.id === e.id || x.reference === e.reference).length !== 1 ||
      (model
        ? e.contractId !== "route" || !!e.reverses || e.includedInOpening
        : ownership.conflicted ||
          archivedOwnBadStart ||
          (contracts.length === 1
            ? !contracts[0].start || contracts[0].start.slice(0, 7) > e.month
            : contracts.length !== 0 || e.ownershipScope !== stockOwnOwnershipScope(e))) ||
      !validCorrection
    ) {
      invalid.push(e);
      continue;
    }
    valid.push(e);
    if (e.reverses) remaining.set(e.reverses, remaining.get(e.reverses)! - e.cents);
    else remaining.set(e.id, e.cents);
  }
  return { valid, invalid };
}
export const stockOwnYear = (e: StockOwnPayment) => e.contributionYear ?? Number(e.month.slice(0, 4));
export const stockOwnSigned = (e: StockOwnPayment) => (e.reverses ? -1 : 1) * e.cents!;

export type StockRegimeProof = Readonly<{
  id: string;
  personId: string;
  eventId: string;
  event: RegimeEvent;
  contractId: string | null;
  reference: string;
  sourceScope: string;
  replaces: string | null;
  effective: boolean;
}>;
export type StockChildConflict = {
  childId: string;
  year: number;
  owners: string[];
  resolution?: { reference: string; owner: string | null; scope: string };
};
export type StockFundingCase = {
  revision: string;
  accounts: StockFundingAccount[];
  bookings: StockGrantBooking[];
  ownPayments: StockOwnPayment[];
  /** Personal historical proofs survive account edits and contract focus changes. */
  regimeHistory?: StockRegimeProof[];
  childConflicts?: StockChildConflict[];
  accountHistory?: StockFundingAccount[];
  ownershipCorrections?: StockOwnershipCorrection[];
  archivedBookings?: StockGrantBooking[];
  archivedOwnPayments?: StockOwnPayment[];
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
  regimeHistory: [],
  childConflicts: [],
  accountHistory: [],
  ownershipCorrections: [],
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
  const {
    proof: _proof,
    regimeHistory: _history,
    regimeContext: _context,
    archiveContext: _archiveContext,
    ...data
  } = account;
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

const regimeEventId = (e: RegimeEvent) => e.id ?? jsonHash([e.type, e.date]);
const regimeContractId = (id: string, context?: string) =>
  "contract:" + id + (id === "old" && context ? ":" + context : "");
const archivedEvents = (account: StockFundingAccount, context?: string) => [
  ...account.regimeEvents
    .filter((e) => e.confirmed && validStockDay(e.date) && e.date >= "2027-01-01")
    .map((event) => ({ event, eventId: regimeEventId(event), contractId: null as string | null })),
  ...account.contracts
    .filter((c) => c.kind === "altzertg" && c.start && validStockDay(c.start) && c.start >= "2027-01-01")
    .map((c) => ({
      event: { date: c.start!, type: "new-contract" as const, confirmed: true },
      eventId: regimeContractId(c.id, context),
      contractId: c.id,
    })),
];
export function currentStockRegimeProofs(history: readonly StockRegimeProof[]) {
  return history.filter((entry) => !history.some((other) => other.replaces === entry.id));
}
/** Only the explicit, scope-bound account proof can establish real history.
 * A scenario checkmark or the calculation of a new route never archives B. */
export function bindStockRegimeHistory(
  funding: StockFundingCase,
  account: StockFundingAccount,
  context?: string,
) {
  if (!account.proof?.reference.trim() || account.proof.scope !== stockAccountScope(account)) return funding;
  const history = funding.regimeHistory ?? [];
  const appended = archivedEvents(account, context).flatMap(({ event, eventId, contractId }) => {
    if (history.some((h) => h.personId === account.person.personId && h.eventId === eventId)) return [];
    const entry = {
      personId: account.person.personId,
      eventId,
      event,
      contractId,
      reference: account.proof!.reference,
      sourceScope: account.proof!.scope,
      replaces: null,
      effective: true,
    };
    return [{ ...entry, id: jsonHash(["B3-regime-proof", entry]) }];
  });
  return { ...funding, regimeHistory: [...history, ...appended] };
}
/** A correction is its own actual proof, not overwriting the old date or
 * proof. An erroneous election may be evidenced as ineffective. */
export function correctStockRegimeHistory(
  funding: StockFundingCase,
  id: string,
  reference: string,
  date: string | null,
) {
  const history = funding.regimeHistory ?? [];
  const prior = currentStockRegimeProofs(history).find((h) => h.id === id);
  if (
    !prior ||
    !reference.trim() ||
    history.some((h) => h.reference === reference) ||
    (date !== null && (!validStockDay(date) || date < "2027-01-01"))
  )
    return funding;
  const entry = {
    personId: prior.personId,
    eventId: prior.eventId,
    contractId: prior.contractId,
    event: { ...prior.event, date: date ?? prior.event.date, confirmed: date !== null },
    reference,
    sourceScope: jsonHash([prior.id, prior.sourceScope, reference, date]),
    replaces: prior.id,
    effective: date !== null,
  };
  return {
    ...funding,
    regimeHistory: [...history, { ...entry, id: jsonHash(["B3-regime-correction", entry]) }],
  };
}
export function stockRegimeHistory(
  accounts: readonly StockFundingAccount[],
  personId: string,
  year: number,
  history: readonly StockRegimeProof[],
  complete: boolean,
  context?: string,
) {
  const entries = currentStockRegimeProofs(history).filter((h) => h.personId === personId);
  const regimeEvents = accounts
    .filter((a) => a.person.personId === personId && a.person.year <= year)
    .flatMap((a) => a.regimeEvents.map((event) => ({ event, eventId: regimeEventId(event) })));
  const contractEvents = accounts
    .filter((a) => a.person.personId === personId && a.person.year <= year)
    .flatMap((a) =>
      a.contracts.map((c) => ({
        kind: c.kind ?? "altzertg",
        event: {
          date: c.start ?? "",
          type: "new-contract" as const,
          confirmed: c.kind === "altzertg" || c.kind === undefined,
        },
        eventId: regimeContractId(c.id, context ?? a.regimeContext),
      })),
    );
  const regimeConflicts = regimeEvents.some((m) =>
    entries.some(
      (p) =>
        p.eventId === m.eventId &&
        (p.effective !== m.event.confirmed ||
          p.event.date !== m.event.date ||
          p.event.type !== m.event.type) &&
        (p.event.date.slice(0, 4) <= String(year) ||
          !validStockDay(m.event.date) ||
          m.event.date.slice(0, 4) <= String(year)),
    ),
  );
  // Do NOT filter out ordinary contracts before matching bound proofs: changing
  // a proven altzertg contract's kind to ordinary without a documented correction
  // is a material historical conflict.
  const contractConflicts = contractEvents.some((m) =>
    entries.some((p) => {
      if (p.eventId !== m.eventId) return false;
      if (m.kind === "ordinary") {
        return p.effective === true && p.event.date.slice(0, 4) <= String(year);
      }
      return (
        (p.effective !== m.event.confirmed ||
          p.event.date !== m.event.date ||
          p.event.type !== m.event.type) &&
        (p.event.date.slice(0, 4) <= String(year) ||
          !validStockDay(m.event.date) ||
          m.event.date.slice(0, 4) <= String(year))
      );
    }),
  );
  // Removing the editable row leaves the independently bound historical fact.
  // Contradictory replacement of the same identity is a material conflict.
  if ((regimeConflicts || contractConflicts) && year >= 2027) return null;
  return regimeForPersonYear(year, complete, [
    ...entries.filter((p) => p.effective).map((p) => p.event),
    ...regimeEvents.filter((m) => !entries.some((p) => p.eventId === m.eventId)).map((m) => m.event),
    ...contractEvents
      .filter((m) => m.kind !== "ordinary" && !entries.some((p) => p.eventId === m.eventId))
      .map((m) => m.event),
  ]);
}
function childConflictScope(accounts: readonly StockFundingAccount[], year: number, id: string) {
  return jsonHash([
    accounts
      .filter((a) => a.person.year === year)
      .map((a) => [a.person.personId, Boolean(a.person.childScope)])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    accounts
      .filter((a) => a.person.year === year)
      .flatMap((a) => a.person.children.filter((c) => c.id === id).map((c) => [a.person.personId, c]))
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  ]);
}
function childOwners(accounts: readonly StockFundingAccount[]) {
  const groups = new Map<string, { year: number; childId: string; owners: Set<string> }>();
  for (const a of accounts)
    for (const c of a.person.children) {
      if (c.benefit?.value !== "yes" || !c.assignedPerson) continue;
      const key = jsonHash([a.person.year, c.id]);
      const g = groups.get(key) ?? { year: a.person.year, childId: c.id, owners: new Set<string>() };
      g.owners.add(c.assignedPerson.value);
      groups.set(key, g);
    }
  return [...groups.values()];
}
/** Preserve old conflict identity independently of the current list. Removing
 * a child is not a settlement; a later reappearance is evaluated again. */
export function replaceStockAccounts(
  funding: StockFundingCase,
  accounts: StockFundingAccount[],
  archiveContext?: string,
): StockFundingCase {
  const prior = funding.childConflicts ?? [];
  const byKey = new Map(prior.map((c) => [jsonHash([c.year, c.childId]), { ...c }]));
  for (const g of [...childOwners(funding.accounts), ...childOwners(accounts)]) {
    if (g.owners.size < 2) continue;
    const key = jsonHash([g.year, g.childId]);
    const existing = byKey.get(key);
    byKey.set(key, {
      year: g.year,
      childId: g.childId,
      owners: [...new Set([...(existing?.owners ?? []), ...g.owners])].sort(),
    });
  }
  for (const c of byKey.values()) {
    if (
      c.resolution &&
      childConflictScope(funding.accounts, c.year, c.childId) !==
        childConflictScope(accounts, c.year, c.childId)
    )
      c.resolution = undefined;
  }
  const snapshots = funding.accounts
    .filter(
      (a) =>
        isProvenStockAccount(a) &&
        !accounts.some((b) => accountKey(a) === accountKey(b) && jsonHash(a) === jsonHash(b)),
    )
    .map((a) => (archiveContext && !a.archiveContext ? { ...a, archiveContext } : a));
  const history = [...(funding.accountHistory ?? []), ...snapshots].filter(
    (a, i, all) => all.findIndex((b) => jsonHash(a) === jsonHash(b)) === i,
  );
  const ownershipCorrections = (funding.ownershipCorrections ?? []).map((corr) => {
    const foreignReappeared = accounts.some(
      (a) => a.person.personId !== corr.owner && a.contracts.some((c) => c.id === corr.contractId),
    );
    return foreignReappeared && !corr.revoked ? Object.freeze({ ...corr, revoked: true }) : corr;
  });
  return {
    ...funding,
    accounts,
    childConflicts: [...byKey.values()],
    accountHistory: history,
    ownershipCorrections,
  };
}
export function resolveStockChildConflict(
  funding: StockFundingCase,
  year: number,
  childId: string,
  reference: string,
  owner: string | null,
) {
  const c = funding.childConflicts?.find((c) => c.year === year && c.childId === childId);
  if (!c || !reference.trim()) return funding;
  const yearAccounts = funding.accounts.filter((a) => a.person.year === year);
  const requiredOwners = new Set([...c.owners, ...(owner === null ? [] : [owner])]);
  for (const personId of requiredOwners) {
    const account = yearAccounts.find((a) => a.person.personId === personId);
    if (!account || !account.person.childScope) return funding;
    const rec = account.person.children.find((child) => child.id === childId);
    if (!rec) return funding;
    if (
      owner === null
        ? rec.benefit?.value !== "no"
        : rec.benefit?.value !== "yes" || rec.assignedPerson?.value !== owner
    )
      return funding;
  }
  const records = yearAccounts.flatMap((a) =>
    a.person.children.filter((child) => child.id === childId).map((child) => ({ a, child })),
  );
  if (
    !records.length ||
    records.some(({ a, child }) =>
      !a.person.childScope ||
      (owner === null
        ? child.benefit?.value !== "no"
        : child.benefit?.value !== "yes" || child.assignedPerson?.value !== owner),
    )
  )
    return funding;
  return {
    ...funding,
    childConflicts: funding.childConflicts!.map((x) =>
      x === c
        ? {
            ...x,
            resolution: { reference, owner, scope: childConflictScope(funding.accounts, year, childId) },
          }
        : x,
    ),
  };
}
export function openStockChildConflicts(funding: StockFundingCase) {
  return (funding.childConflicts ?? [])
    .filter(
      (c) => !c.resolution || c.resolution.scope !== childConflictScope(funding.accounts, c.year, c.childId),
    )
    .map((c) => jsonHash([c.childId, c.year]));
}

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
  actualTargetId?: string,
  contractContext?: string,
): StockFundingAccount[] {
  const ledger = stockOwnLedger(funding, actualScope, contractContext);
  const added = way === "3" || way === "4A" || way === "4B";
  return funding.accounts.map((account) => {
    const { person } = account;
    const owner = person.personId === caseId;
    const year = String(person.year);
    const inYear = allocation.filter((event) => event.month.startsWith(year));
    const contributions = (contract: FundingContract) => {
      const match = (e: StockOwnPayment) =>
        e.kind !== "model" &&
        e.personId === person.personId &&
        e.contractId === contract.id &&
        stockOwnYear(e) === person.year;
      const extras = ledger.valid.filter(match);
      const role =
        contract.id === "old"
          ? "old"
          : contract.id === actualTargetId || contract.id === "new"
            ? "new"
            : null;
      if (
        ledger.invalid.some(match) ||
        extras.some((e) => e.eligible === null) ||
        !isAmount(contract.ownCents) ||
        (owner && role && inYear.some((e) => e[role] > 0 && e.fundingEligible === null))
      )
        return null;
      const modeled =
        owner && role ? inYear.filter((e) => e.fundingEligible !== false).map((e) => e[role]) : [];
      const modeledTotal = sumMoney(modeled);
      if (modeledTotal === null) return null;
      const value =
        BigInt(contract.ownCents) +
        extras.filter((e) => e.eligible !== false).reduce((n, e) => n + BigInt(stockOwnSigned(e)), 0n) +
        BigInt(modeledTotal);
      return value >= 0n && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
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
    if (
      owner &&
      added &&
      newStart &&
      newStart.slice(0, 4) <= year &&
      !contracts.some((c) => c.id === actualTargetId)
    ) {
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
      regimeHistory: funding.regimeHistory,
      regimeContext: actualScope,
      // Scenario-derived amounts never elevate the underlying account to B.
      proof:
        jsonHash(contracts) === jsonHash(account.contracts) &&
        jsonHash(regimeEvents) === jsonHash(account.regimeEvents) &&
        creditMonth === account.creditMonth
          ? account.proof
          : undefined,
      creditMonth:
        creditMonth &&
        (inYear.some((event) => event.month > creditMonth) ||
          ledger.valid.some(
            (e) =>
              e.kind !== "model" &&
              e.personId === person.personId &&
              stockOwnYear(e) === person.year &&
              e.eligible !== false &&
              e.month > creditMonth,
          ))
          ? null
          : creditMonth,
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
  for (const entry of currentStockRegimeProofs(current.regimeHistory ?? [])) {
    if (
      entry.personId !== current.person.personId ||
      !entry.contractId
    )
      continue;
    const id =
      entry.contractId === "old" && entry.eventId !== regimeContractId("old", current.regimeContext)
        ? entry.eventId
        : entry.contractId;
    const prior = known.get(id);
    if (!entry.effective) {
      if (
        prior &&
        (prior.kind ?? "altzertg") !== "ordinary" &&
        (!prior.start || (prior.start >= "2027-01-01" && prior.start <= String(current.person.year) + "-12-31"))
      )
        complete = false;
      continue;
    }
    if (entry.event.date > String(current.person.year) + "-12-31") continue;
    if (prior && (prior.start !== entry.event.date || (prior.kind ?? "altzertg") !== "altzertg"))
      complete = false;
    if (!prior)
      known.set(id, {
        id,
        start: entry.event.date,
        kind: "altzertg",
        continuation: "regular",
        eligible: false,
        ownCents: 0,
        requestedOn: null,
        application: "no",
      });
  }
  return { contracts: [...known.values()], events, complete };
}

function prepareAccounts(
  accounts: readonly StockFundingAccount[],
  issues: Open[],
  fundingArchive?: Pick<StockFundingCase, "accounts" | "accountHistory" | "ownershipCorrections">,
  contractContext?: string,
) {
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
        account.contracts.some(
          (contract) =>
            owners.get(contract.id)!.size !== 1 ||
            Boolean(
              fundingArchive &&
                stockContractOwnership(fundingArchive, contract.id, account.person.personId, contractContext)
                  .conflicted,
            ),
        );
      if (conflict) issues.push(open("B3_PERSON_CONTRACT_CONFLICT", accountKey(account)));
      return !conflict;
    })
    .map((account) => {
      const p = account.person;
      const year = p.year;
      const history = historyFor(accounts, account);
      const archive = account.regimeHistory ?? [];
      const regime = archive.length
        ? stockRegimeHistory(accounts, p.personId, year, archive, history.complete, account.regimeContext)
        : regimeForPersonYear(year, history.complete, history.events);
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
  fundingArchive?: Pick<StockFundingCase, "accounts" | "accountHistory" | "ownershipCorrections">,
  contractContext?: string,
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
  const owns = (entry: StockGrantBooking, id: string, claim: boolean) => {
    if (
      fundingArchive &&
      stockContractOwnership(fundingArchive, id, entry.personId, contractContext).conflicted
    )
      return false;
    const matches = actualAccounts.flatMap((a) =>
      a.contracts.filter((c) => c.id === id).map((c) => ({ a, c })),
    );
    if (matches.some(({ a }) => a.person.personId !== entry.personId)) return false;
    return (
      matches.some(
        ({ a, c }) =>
          (!claim || a.person.year === entry.year) &&
          c.kind !== "ordinary" &&
          (!c.start || c.start.slice(0, 7) <= entry.month),
      ) ||
      (entry.ownershipScope === stockBookingOwnershipScope(entry) &&
        !matches.some(
          ({ a, c }) =>
            (!claim || a.person.year === entry.year) &&
            (c.kind === "ordinary" || (!!c.start && c.start.slice(0, 7) > entry.month)),
        ))
    );
  };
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
  // Reconcile on the original contract, not the current cash recipient.
  // The actual booking has immutable historical identity; coverage is a
  // separate projection which is revalidated against every current strategy.
  const coverage: StockReceiptCoverage[] = [];
  const covered = new Map<string, number>();
  for (const claim of claims) {
    const id = claimId(claim.key);
    const related = [...receipts.values()].filter((r) => r.event.claim === id);
    if (!related.length) continue;
    const parts = new Map(claim.parts.map((p) => [p.contractId, p]));
    const sums = new Map<string, bigint>();
    for (const r of related) {
      const part = parts.get(r.source.claimContract);
      const net = BigInt(r.event.cents) - (reversed.get(r.event.id) ?? 0n);
      if (!part || !claim.amount || !claim.eligibility) {
        conflicts.add(id);
        issues.push(open("B3_BOOKING_COVERAGE_OPEN", r.event.id));
        continue;
      }
      sums.set(part.id, (sums.get(part.id) ?? 0n) + net);
      coverage.push({
        bookingId: r.event.id,
        bookingVersion: r.event.bookingVersion,
        sourceClaimVersion: r.event.claimVersion,
        targetClaimVersion: claimVersion(claim),
        sourceContract: r.source.claimContract,
        partId: part.id,
        allocationVersion: part.allocationVersion,
      });
    }
    for (const part of claim.parts) {
      const paid = sums.get(part.id) ?? 0n;
      if (paid > BigInt(part.cents)) {
        conflicts.add(id);
        issues.push(open("B3_BOOKING_COVERAGE_OPEN", id));
      } else covered.set(part.id, Number(paid));
    }
  }
  return { history, events, assignments, issues, conflicts, coverage, covered };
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
  historicalChildConflicts: readonly string[] = [],
  fundingArchive?: Pick<StockFundingCase, "accounts" | "accountHistory" | "ownershipCorrections">,
  contractContext?: string,
) {
  const issues: Open[] = [];
  const prepared = prepareAccounts(accounts, issues, fundingArchive, contractContext);
  const people = prepared.map((entry) => entry.person);
  const initial = calculatePersonalFunding(people, false, true, historicalChildConflicts);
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
  const results = calculatePersonalFunding(allocated, false, true, historicalChildConflicts);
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
    fundingArchive,
    contractContext,
  );
  const hypotheses: Hypothesis[] = claims.flatMap((claim) => {
    const account = accounts.find(
      (a) => a.person.personId === claim.key.personId && a.person.year === claim.key.year,
    )!;
    const month = account.creditMonth;
    const id = claimId(claim.key);
    const related = receipts.events.filter((event) => event.claim === id);
    if (
      !month ||
      !monthValid(month) ||
      Number(month.slice(0, 4)) < claim.key.year ||
      receipts.conflicts.has(id) ||
      related.some((event) => event.month > month || (event.cents < 0 && event.month === month))
    )
      return [];
    // The part amounts remain identical. Only disjoint outstanding amounts
    // are modeled, with the full set of actual booking identities bound.
    const childIds =
      claim.key.childId === null
        ? related.map((e) => e.id)
        : receipts.events
            .filter((e) =>
              receipts.history.some(
                (c) =>
                  claimVersion(c) === e.claimVersion &&
                  c.key.childId === claim.key.childId &&
                  c.key.year === claim.key.year,
              ),
            )
            .map((e) => e.id);
    return claim.parts.flatMap((part) => {
      const remainder = part.cents - (receipts.covered.get(part.id) ?? 0);
      if (remainder <= 0) return [];
      return [
        {
          id: jsonHash([revision, part.id, month, remainder, childIds]),
          kind: "grant" as const,
          month,
          cents: remainder,
          contractId: part.contractId,
          amountEvidence: modelEvidence(account),
          claim: id,
          claimVersion: claimVersion(claim),
          partId: part.id,
          allocationId: part.allocationId,
          allocationVersion: part.allocationVersion,
          hypothesisVersion: revision,
          scheduleRevision: revision,
          confirmedBookingIds: childIds,
        },
      ];
    });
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
    stockReceiptCoverage: receipts.coverage,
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
