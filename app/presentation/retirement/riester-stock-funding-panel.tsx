import { useState } from "react";
import { jsonHash } from "../../domain/case/recovery-hash";
import { availableOldNewPerson } from "../../domain/retirement/riester-stock";
import type { PersonYearInput } from "../../domain/retirement/premium-entitlement";
import {
  stockAccountScope,
  bindStockRegimeHistory,
  stockBookingOwnershipScope,
  stockOwnOwnershipScope,
  stockOwnYear,
  correctStockRegimeHistory,
  currentStockRegimeProofs,
  replaceStockAccounts,
  resolveStockChildConflict,
  openStockChildConflicts,
  correctStockContractOwnership,
  openStockOwnershipConflicts,
  type FundingContract,
  type StockFundingAccount,
  type StockFundingCase,
  type StockFundingStrategy,
  type StockGrantBooking,
  type StockOwnPayment,
} from "../../domain/retirement/riester-stock-funding";
import type { OldRiesterGrantInput } from "../../domain/retirement/old-riester-grant-contract";
import { oldRuleId } from "./old-riester-adapter";
import { euro, parseEuroCents } from "./direct-grant-adapter";

const model = { class: "S", source: "B3-Fallannahme", version: "b3-case-v2" } as const;
const choices = [
  ["open", "Offen"],
  ["direct", "Unmittelbar"],
  ["indirect", "Mittelbar"],
  ["ineligible", "Nicht berechtigt"],
] as const;
const applications = [
  ["open", "Unklar"],
  ["yes", "Beantragt"],
  ["no", "Nicht beantragt"],
] as const;
const booleanOptions = [
  ["", "Offen"],
  ["yes", "Ja"],
  ["no", "Nein"],
] as const;
const bool = (s: string) => (s === "yes" ? true : s === "no" ? false : null);
const display = (n: number | null | undefined) => (n == null ? "" : String(n / 100).replace(".", ","));
const selects = (list: readonly (readonly [string, string])[]) =>
  list.map(([v, l]) => (
    <option key={v} value={v}>
      {l}
    </option>
  ));
const years = [
  ["2026", "2026"],
  ["2027", "2027"],
  ["2028", "2028"],
] as const;
const newContract = (id: string, start: string): FundingContract => ({
  id,
  start: start || null,
  kind: "altzertg",
  continuation: "regular",
  ownCents: 0,
  eligible: null,
  requestedOn: null,
  application: "open",
});
const ownerLabel = (id: string) => (id === "old" ? "Alt" : id === "new" ? "Neu" : id);

function emptyOldSource(p: PersonYearInput): OldRiesterGrantInput {
  return {
    contributionYear: p.year,
    ruleContext: oldRuleId(p.year),
    entitlement: "unconfirmed",
    regime: "unconfirmed",
    contract: "unconfirmed",
    incomeBasis: "unconfirmed",
    priorYearIncomeCents: null,
    incomeYear: p.year - 1,
    partner: "unconfirmed",
    bonus: "unconfirmed",
    childrenStatus: "unconfirmed",
    children: [],
    eligibleOwnContributionCents: null,
    contributionQuality: "unconfirmed",
    evidenceQuality: "unconfirmed",
    pendingEvidence: [],
    correction: "unconfirmed",
  };
}

type FundingResult = {
  selection: {
    personId: string;
    year: number;
    regime: string | null;
    selected: string[] | null;
    excluded: string[];
  }[];
  results: {
    personId: string;
    year: number;
    totalCents: number | null;
    claims: {
      key: { component: string; childId: string | null };
      amount: { cents: number; evidence?: { class: string } } | null;
      parts: readonly { contractId: string; cents: number }[];
    }[];
  }[];
  payments: readonly {
    id: string;
    month: string;
    contractId: string | null;
    cents: number;
    amountEvidence: { class: string };
  }[];
  issues: readonly { reason: string; path: string }[];
};

type Props = {
  caseId: string;
  year: number;
  initialPerson: PersonYearInput | null;
  value: StockFundingCase;
  oldStart: string;
  initialHistory: { complete: boolean; events: StockFundingAccount["regimeEvents"] };
  receiptScope: string;
  openingScope: string;
  contractFocus?: string;
  change: (value: StockFundingCase) => void;
};

/** One editor for every actual case fact. Strategy-specific applications live
 * in a separate editor and do not write the common accounts. */
export function StockFundingPanel({
  caseId,
  year,
  initialPerson,
  value,
  oldStart,
  initialHistory,
  receiptScope,
  openingScope,
  contractFocus,
  change,
}: Props) {
  const { accounts, bookings, ownPayments } = value;
  const [reference, setReference] = useState("");
  const [booking, setBooking] = useState({
    personId: caseId,
    year: String(year),
    component: "base" as StockGrantBooking["component"],
    childId: "",
    claimContract: "old",
    receiver: "old",
    month: "",
    amount: "",
    includedInOpening: false,
    reverses: "",
    assignmentMonth: "",
    assignmentKind: "full" as "full" | "partial",
    assignmentReference: "",
  });
  const [payment, setPayment] = useState({
    personId: caseId,
    kind: "actual" as "actual" | "model",
    eligible: "yes",
    reverses: "",
    contractId: "old",
    month: "",
    amount: "",
    reference: "",
    includedInOpening: false,
  });
  const [historyCorrection, setHistoryCorrection] = useState({
    id: "",
    date: "",
    reference: "",
    ineffective: false,
  });
  const [childResolution, setChildResolution] = useState({ key: "", owner: "", reference: "" });
  const [ownershipResolution, setOwnershipResolution] = useState({
    contractId: "",
    owner: "",
    reference: "",
  });
  const [historyMessage, setHistoryMessage] = useState("");
  const setAccounts = (next: StockFundingAccount[]) =>
    change(replaceStockAccounts(value, next, contractFocus));
  const put = (index: number, patch: Partial<StockFundingAccount>, bind = false) =>
    setAccounts(
      accounts.map((account, i) =>
        i === index
          ? { ...account, ...patch, ...(!bind ? { confirmed: "", proof: undefined } : {}) }
          : account,
      ),
    );
  const add = () => {
    if (accounts.length >= 36) return;
    const source =
      initialPerson ??
      availableOldNewPerson({
        personId: caseId,
        year,
        regime: "new",
        evidence: model,
        children: [],
        childScope: null,
        oldRiester: null,
      });
    const mainExists = accounts.some((a) => a.person.personId === caseId && a.person.year === year);
    const person = mainExists
      ? {
          ...source,
          personId: "partner",
          partnerPersonId: caseId,
          children: [],
          childScope: null,
          oldRiester: null,
          bonus: { beforeAgeLimit: null, priorReceipt: null },
        }
      : source;
    setAccounts([
      ...accounts,
      {
        person: { ...person, contracts: [], allocations: [] },
        role: mainExists ? "open" : initialPerson?.situation ? "direct" : "open",
        historyComplete: mainExists ? false : initialHistory.complete,
        regimeEvents: mainExists ? [] : initialHistory.events,
        confirmed: "",
        partnerConditions: false,
        creditMonth: null,
        contracts: mainExists
          ? [newContract("partner-" + crypto.randomUUID(), "")]
          : [newContract("old", oldStart)],
      },
    ]);
  };
  const personOptions = [
    [caseId, "Vertragsinhaber"],
    ["partner", "Partner"],
  ] as const;
  const contractsFor = (personId: string, contributionYear?: number) =>
    [
      ...new Set(
        accounts
          .filter(
            (a) =>
              a.person.personId === personId &&
              (contributionYear === undefined || a.person.year === contributionYear),
          )
          .flatMap((a) => a.contracts.map((c) => c.id)),
      ),
    ].map((id) => [id, ownerLabel(id)] as const);
  return (
    <details className="retirement-help" data-testid="b3-common-funding">
      <summary>Personenjahre, Vertragsauswahl und Zulagenbuchungen</summary>
      <p>
        Gemeinsame Fallgrundlage aller fünf Wege. Tatsächliche Verträge, Personen und Buchungen werden einmal
        erfasst. Modellierte Neuverträge und alternative Anträge stehen im jeweiligen Weg. Nur geprüfte
        Beitragsjahre 2026–2028.
      </p>
      {(value.regimeHistory?.length ?? 0) > 0 && (
        <details className="retirement-help">
          <summary>Historisch gebundene Regimeereignisse und Korrekturen</summary>
          <ul>
            {value.regimeHistory!.map((h) => (
              <li key={h.id}>
                {h.personId === caseId ? "Vertragsinhaber" : "Partner"} · {h.event.date} · {h.reference} ·{" "}
                {currentStockRegimeProofs(value.regimeHistory!).some((x) => x.id === h.id)
                  ? h.effective
                    ? "Wirksam (B)"
                    : "Nachweis unwirksam (B)"
                  : "Historisch / korrigiert"}
              </li>
            ))}
          </ul>
          <div className="b3-field-grid">
            <label>
              Historischen Wechsel korrigieren
              <select
                value={historyCorrection.id}
                onChange={(e) => setHistoryCorrection({ ...historyCorrection, id: e.target.value })}
              >
                {selects([
                  ["", "Auswählen"],
                  ...currentStockRegimeProofs(value.regimeHistory!).map(
                    (h) => [h.id, h.event.date + " · " + h.reference] as const,
                  ),
                ])}
              </select>
            </label>
            <label>
              Belegtes korrigiertes Wirksamkeitsdatum
              <input
                type="date"
                value={historyCorrection.date}
                onChange={(e) => setHistoryCorrection({ ...historyCorrection, date: e.target.value })}
              />
            </label>
            <label className="retirement-checkbox">
              <input
                type="checkbox"
                checked={historyCorrection.ineffective}
                onChange={(e) =>
                  setHistoryCorrection({ ...historyCorrection, ineffective: e.target.checked })
                }
              />
              Ursprüngliches Ereignis nachweislich unwirksam
            </label>
            <label>
              Eigenständiger synthetischer Korrekturbeleg Regime
              <input
                value={historyCorrection.reference}
                onChange={(e) => setHistoryCorrection({ ...historyCorrection, reference: e.target.value })}
              />
            </label>
            <button
              disabled={
                !historyCorrection.id ||
                !historyCorrection.reference.trim() ||
                (!historyCorrection.ineffective && !historyCorrection.date)
              }
              onClick={() => {
                const next = correctStockRegimeHistory(
                  value,
                  historyCorrection.id,
                  historyCorrection.reference,
                  historyCorrection.ineffective ? null : historyCorrection.date,
                );
                if (next === value) {
                  setHistoryMessage("Regimekorrektur nicht gültig.");
                  return;
                }
                const prior = value.regimeHistory!.find((h) => h.id === historyCorrection.id)!;
                // Do not change unrelated accounts. Bring the editable counterpart of
                // this exact event into agreement; contract data remain individually reviewed.
                const revised = next.accounts.map((a) =>
                  a.person.personId !== prior.personId
                    ? a
                    : {
                        ...a,
                        confirmed: "",
                        proof: undefined,
                        regimeEvents: a.regimeEvents.flatMap((e) =>
                          (e.id ?? jsonHash([e.type, e.date])) !== prior.eventId
                            ? [e]
                            : historyCorrection.ineffective
                              ? []
                              : [{ ...e, date: historyCorrection.date, confirmed: true }],
                        ),
                      },
                );
                change(replaceStockAccounts(next, revised, contractFocus));
                setHistoryCorrection({ id: "", reference: "", date: "", ineffective: false });
                setHistoryMessage("Korrekturbeleg gebunden; betroffene Förderkonten erneut prüfen.");
              }}
            >
              Historischen Regimebeleg korrigieren
            </button>
          </div>
        </details>
      )}
      {(value.childConflicts?.length ?? 0) > 0 && (
        <details className="retirement-help">
          <summary>Historische Kinderzuordnungskonflikte</summary>
          <ul>
            {value.childConflicts!.map((c) => (
              <li key={jsonHash([c.year, c.childId])}>
                {c.year} · {c.childId} ·{" "}
                {openStockChildConflicts(value).includes(jsonHash([c.childId, c.year]))
                  ? "Zuordnungskonflikt offen"
                  : "Korrektur gebunden"}
              </li>
            ))}
          </ul>
          <label>
            Strittiges Kind und Jahr
            <select
              value={childResolution.key}
              onChange={(e) => setChildResolution({ ...childResolution, key: e.target.value })}
            >
              {selects([
                ["", "Auswählen"],
                ...value.childConflicts!.map(
                  (c) => [jsonHash([c.year, c.childId]), c.year + " · " + c.childId] as const,
                ),
              ])}
            </select>
          </label>
          <label>
            Belegte endgültige Zuordnung
            <select
              value={childResolution.owner}
              onChange={(e) => setChildResolution({ ...childResolution, owner: e.target.value })}
            >
              {selects([["", "Auswählen"], ["none", "Kein Kindergeldanspruch"], ...personOptions])}
            </select>
          </label>
          <label>
            Eigenständiger synthetischer Korrekturbeleg Kind
            <input
              value={childResolution.reference}
              onChange={(e) => setChildResolution({ ...childResolution, reference: e.target.value })}
            />
          </label>
          <button
            disabled={!childResolution.key || !childResolution.owner || !childResolution.reference.trim()}
            onClick={() => {
              const c = value.childConflicts!.find(
                (x) => jsonHash([x.year, x.childId]) === childResolution.key,
              )!;
              const next = resolveStockChildConflict(
                value,
                c.year,
                c.childId,
                childResolution.reference,
                childResolution.owner === "none" ? null : childResolution.owner,
              );
              if (next === value) {
                setHistoryMessage("Zuordnung weiterhin widersprüchlich oder nicht nachgewiesen.");
                return;
              }
              change(next);
              setChildResolution({ key: "", owner: "", reference: "" });
              setHistoryMessage("Kinderzuordnungskorrektur gebunden.");
            }}
          >
            Kinderkonflikt mit Beleg auflösen
          </button>
        </details>
      )}
      {(openStockOwnershipConflicts(value, contractFocus, caseId).length > 0 ||
        (value.ownershipCorrections?.length ?? 0) > 0) && (
        <details className="retirement-help">
          <summary>Historische Vertragseigentümerkonflikte</summary>
          <ul>
            {openStockOwnershipConflicts(value, contractFocus, caseId).map((c) => (
              <li key={c.contractId}>
                {c.contractId} · {c.owners.map(ownerLabel).join(", ")} · Eigentümerkonflikt offen
              </li>
            ))}
            {(value.ownershipCorrections ?? []).map((corr) => (
              <li key={corr.id}>
                {corr.contractId} · {corr.owner ? ownerLabel(corr.owner) : "Kein zugeordneter Inhaber"} ·{" "}
                {corr.reference} · {corr.revoked ? "widerrufen / erneut strittig" : "Korrektur gebunden"}
              </li>
            ))}
          </ul>
          <label>
            Strittige Vertragsreferenz
            <select
              value={ownershipResolution.contractId}
              onChange={(e) =>
                setOwnershipResolution({ ...ownershipResolution, contractId: e.target.value })
              }
            >
              {selects([
                ["", "Auswählen"],
                ...openStockOwnershipConflicts(value, contractFocus, caseId).map(
                  (c) => [c.contractId, c.contractId] as const,
                ),
              ])}
            </select>
          </label>
          <label>
            Belegter tatsächlicher Vertragsinhaber
            <select
              value={ownershipResolution.owner}
              onChange={(e) => setOwnershipResolution({ ...ownershipResolution, owner: e.target.value })}
            >
              {selects([["", "Auswählen"], ["none", "Kein zugeordneter Inhaber"], ...personOptions])}
            </select>
          </label>
          <label>
            Eigenständiger synthetischer Eigentümer-Korrekturbeleg
            <input
              value={ownershipResolution.reference}
              onChange={(e) =>
                setOwnershipResolution({ ...ownershipResolution, reference: e.target.value })
              }
            />
          </label>
          <button
            disabled={
              !ownershipResolution.contractId ||
              !ownershipResolution.owner ||
              !ownershipResolution.reference.trim()
            }
            onClick={() => {
              const next = correctStockContractOwnership(
                value,
                ownershipResolution.contractId,
                ownershipResolution.owner === "none" ? null : ownershipResolution.owner,
                ownershipResolution.reference,
                contractFocus,
              );
              if (next === value) {
                setHistoryMessage("Eigentümerkonflikt weiterhin aktiv oder nicht eindeutig nachgewiesen.");
                return;
              }
              change(next);
              setOwnershipResolution({ contractId: "", owner: "", reference: "" });
              setHistoryMessage("Eigentümerkorrektur gebunden.");
            }}
          >
            Eigentümerkonflikt mit Beleg korrigieren
          </button>
        </details>
      )}
      {historyMessage && <p role="status">{historyMessage}</p>}
      {accounts.map((account, i) => {
        const p = account.person;
        const source = (p.oldRiester as OldRiesterGrantInput | null) ?? emptyOldSource(p);
        const person = (patch: Partial<PersonYearInput>) => put(i, { person: { ...p, ...patch } });
        const old = (patch: Partial<OldRiesterGrantInput>) =>
          person({ oldRiester: { ...source, evidenceQuality: "unconfirmed", ...patch } });
        const contract = (j: number, patch: Partial<FundingContract>) =>
          put(i, { contracts: account.contracts.map((c, k) => (k === j ? { ...c, ...patch } : c)) });
        const changeChildren = (children: PersonYearInput["children"]) =>
          person({
            children,
            childScope: null,
            oldRiester: {
              ...source,
              childrenStatus: "unconfirmed",
              children: source.children
                .filter((detail) => children.some((c) => c.id === detail.id))
                .map((detail) => ({
                  ...detail,
                  assignment: children.some(
                    (c) =>
                      c.id === detail.id &&
                      c.benefit?.value === "yes" &&
                      c.assignedPerson?.value === p.personId,
                  )
                    ? "eligible_assigned_confirmed"
                    : "assignment_unconfirmed",
                })),
            },
          });
        return (
          <section className="panel" key={i} data-testid={"b3-common-account-" + i}>
            <h4>Förderkonto {i + 1}</h4>
            <div className="b3-field-grid">
              <label>
                Person
                <select
                  value={p.personId}
                  onChange={(e) =>
                    put(i, {
                      person: {
                        ...p,
                        personId: e.target.value,
                        children: [],
                        childScope: null,
                        oldRiester: null,
                        partnerPersonId: null,
                        bonus: { beforeAgeLimit: null, priorReceipt: null },
                      },
                      contracts: [],
                      historyComplete: false,
                      regimeEvents: [],
                      role: "open",
                      partnerConditions: false,
                    })
                  }
                >
                  {selects(personOptions)}
                </select>
              </label>
              <label>
                Beitragsjahr
                <select
                  value={p.year}
                  onChange={(e) => {
                    const nextYear = Number(e.target.value);
                    put(i, {
                      person: {
                        ...p,
                        year: nextYear,
                        childScope: null,
                        children: [],
                        oldRiester: null,
                        ruleVersion:
                          nextYear === 2026
                            ? "alt-2026-checked-20261028"
                            : nextYear === 2027
                              ? "estg-2027-v1"
                              : "estg-2028-v1",
                        bonus: { beforeAgeLimit: null, priorReceipt: null },
                        partnerPersonId: null,
                      },
                      historyComplete: false,
                      role: "open",
                      partnerConditions: false,
                      contracts: account.contracts.map((c) => ({
                        ...c,
                        ownCents: null,
                        application: "open",
                        requestedOn: null,
                      })),
                    });
                  }}
                >
                  {selects(years)}
                </select>
              </label>
              <label>
                Berechtigungsart
                <select
                  value={account.role}
                  onChange={(e) =>
                    put(i, {
                      role: e.target.value as StockFundingAccount["role"],
                    })
                  }
                >
                  {selects(choices)}
                </select>
              </label>
              <label>
                Gekoppelter Partner
                <select
                  value={p.partnerPersonId ?? ""}
                  onChange={(e) => person({ partnerPersonId: e.target.value || null })}
                >
                  {selects([
                    ["", "Offen / nicht relevant"],
                    ...personOptions.filter(([id]) => id !== p.personId),
                  ])}
                </select>
              </label>
              <label>
                Modell-Gutschrift im Beitrags- oder Folgejahr
                <input
                  type="month"
                  value={account.creditMonth ?? ""}
                  onChange={(e) => put(i, { creditMonth: e.target.value || null })}
                />
              </label>
            </div>
            <label className="retirement-checkbox">
              <input
                type="checkbox"
                checked={account.partnerConditions}
                onChange={(e) => put(i, { partnerConditions: e.target.checked })}
              />
              Bei mittelbarer Förderung sind alle persönlichen Ehe-/Wohnsitz-/Vertragsbedingungen dieses
              Jahres geprüft
            </label>
            <label className="retirement-checkbox">
              <input
                type="checkbox"
                checked={account.historyComplete}
                onChange={(e) => put(i, { historyComplete: e.target.checked })}
              />
              Vollständige Vertrags- und Wechselhistorie bis zum Beitragsjahr geprüft
            </label>
            {account.regimeEvents.map((event, j) => (
              <div className="b3-field-grid" key={j}>
                <label>
                  Datum wirksamer Erklärung / Neuabschluss
                  <input
                    type="date"
                    value={event.date}
                    onChange={(e) =>
                      put(i, {
                        regimeEvents: account.regimeEvents.map((v, k) =>
                          k === j ? { ...v, date: e.target.value, confirmed: false } : v,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Regimeereignis
                  <select
                    value={event.type}
                    onChange={(e) =>
                      put(i, {
                        regimeEvents: account.regimeEvents.map((v, k) =>
                          k === j ? { ...v, type: e.target.value as typeof event.type, confirmed: false } : v,
                        ),
                      })
                    }
                  >
                    {selects([
                      ["irrevocable-election", "Unwiderrufliche Erklärung"],
                      ["new-contract", "Wirksamer Neuvertrag"],
                    ])}
                  </select>
                </label>
                <label className="retirement-checkbox">
                  <input
                    type="checkbox"
                    checked={event.confirmed}
                    onChange={(e) =>
                      put(i, {
                        regimeEvents: account.regimeEvents.map((v, k) =>
                          k === j ? { ...v, confirmed: e.target.checked } : v,
                        ),
                      })
                    }
                  />
                  Ereignis als Fallgrundlage angenommen (S)
                </label>
                <button
                  onClick={() => put(i, { regimeEvents: account.regimeEvents.filter((_, k) => k !== j) })}
                >
                  Entfernen
                </button>
              </div>
            ))}
            <button
              onClick={() =>
                put(i, {
                  regimeEvents: [
                    ...account.regimeEvents,
                    { id: crypto.randomUUID(), date: "", type: "irrevocable-election", confirmed: false },
                  ],
                })
              }
            >
              Regimeereignis ergänzen
            </button>
            <h4>Bestehende Verträge und tatsächliche Anträge</h4>
            {account.contracts.map((c, j) => (
              <div className="b3-field-grid" key={j}>
                <label>
                  Vertrag
                  <select
                    value={c.id === "old" ? "old" : "other"}
                    onChange={(e) =>
                      contract(j, { id: e.target.value === "old" ? "old" : "other-" + crypto.randomUUID() })
                    }
                  >
                    {selects([
                      ["other", "Weiterer eigenständiger Vertrag"],
                      ...(p.personId === caseId ? [["old", "Betrachteter Altvertrag"]] : []),
                    ] as [string, string][])}
                  </select>
                </label>
                <label>
                  Vertragsreferenz
                  <input
                    value={c.id}
                    readOnly={c.id === "old"}
                    onChange={(e) => contract(j, { id: e.target.value })}
                  />
                </label>
                <label>
                  Vertragsbeginn
                  <input
                    type="date"
                    value={c.start ?? ""}
                    onChange={(e) => contract(j, { start: e.target.value || null })}
                  />
                </label>
                <label>
                  Vertragsart (§82 Abs. 5)
                  <select
                    value={c.kind ?? "open"}
                    onChange={(e) => contract(j, { kind: e.target.value as FundingContract["kind"] })}
                  >
                    {selects([
                      ["open", "Nicht geklärt"],
                      ["altzertg", "Einschlägiger Altersvorsorgevertrag"],
                      ["ordinary", "Gewöhnlicher Sparvertrag"],
                    ])}
                  </select>
                </label>
                <label>
                  Fortbestand / Ersatz
                  <select
                    value={c.continuation ?? "regular"}
                    onChange={(e) =>
                      contract(j, { continuation: e.target.value as FundingContract["continuation"] })
                    }
                  >
                    {selects([
                      ["regular", "Keine ungeklärte Ersatz-/Beendigungskonstellation"],
                      ["open", "Klärung erforderlich"],
                    ])}
                  </select>
                </label>
                <label>
                  Förderfähiger Vertragskontext
                  <select
                    value={c.eligible === null ? "" : c.eligible ? "yes" : "no"}
                    onChange={(e) => contract(j, { eligible: bool(e.target.value) })}
                  >
                    {selects(booleanOptions)}
                  </select>
                </label>
                <label>
                  {c.id === "old"
                    ? "Historische Jahresbeiträge vor Modellbeginn (nicht im gemeinsamen Budget), Euro"
                    : "Weitere förderfähige Jahresbeiträge (nicht in der datierten Zahlungsliste), Euro"}
                  <input
                    value={display(c.ownCents)}
                    onChange={(e) => contract(j, { ownCents: parseEuroCents(e.target.value) })}
                  />
                </label>
                <label>
                  Zulageantrag
                  <select
                    value={c.application}
                    onChange={(e) =>
                      contract(j, {
                        application: e.target.value as FundingContract["application"],
                        requestedOn: null,
                      })
                    }
                  >
                    {selects(applications)}
                  </select>
                </label>
                {c.application === "yes" && (
                  <label>
                    Antragsdatum
                    <input
                      type="date"
                      value={c.requestedOn ?? ""}
                      onChange={(e) => contract(j, { requestedOn: e.target.value || null })}
                    />
                  </label>
                )}
                <button onClick={() => put(i, { contracts: account.contracts.filter((_, k) => k !== j) })}>
                  Vertrag entfernen
                </button>
              </div>
            ))}
            <button
              disabled={account.contracts.length >= 10}
              onClick={() =>
                put(i, {
                  contracts: [...account.contracts, newContract("other-" + crypto.randomUUID(), "")],
                })
              }
            >
              Weiteren Vertrag ergänzen
            </button>

            <h4>Kinderzuordnung für {p.year}</h4>
            <label className="retirement-checkbox">
              <input
                type="checkbox"
                checked={p.childScope !== null}
                onChange={(e) =>
                  person({
                    childScope: e.target.checked ? model : null,
                    oldRiester: {
                      ...source,
                      childrenStatus: e.target.checked ? "complete_confirmed" : "unconfirmed",
                    },
                  })
                }
              />
              Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft
            </label>
            {p.children.map((c, j) => (
              <div className="b3-field-grid" key={j}>
                <label>
                  Technische Kind-Referenz (bei Partner identisch)
                  <input
                    value={c.id}
                    onChange={(e) =>
                      changeChildren(
                        p.children.map((x, k) =>
                          k === j ? { ...x, id: e.target.value, benefit: null, assignedPerson: null } : x,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  Kindergeld und Zuordnung
                  <select
                    value={c.benefit?.value === "no" ? "no" : (c.assignedPerson?.value ?? "")}
                    onChange={(e) =>
                      changeChildren(
                        p.children.map((x, k) =>
                          k === j
                            ? {
                                ...x,
                                benefit: e.target.value
                                  ? { value: e.target.value === "no" ? "no" : "yes", evidence: model }
                                  : null,
                                assignedPerson:
                                  e.target.value && e.target.value !== "no"
                                    ? { value: e.target.value, evidence: model }
                                    : null,
                              }
                            : x,
                        ),
                      )
                    }
                  >
                    {selects([
                      ["", "Offen"],
                      [p.personId, "Diesem Elternteil zugeordnet"],
                      ...personOptions
                        .filter(([id]) => id !== p.personId)
                        .map(([id]) => [id, "Anderem Elternteil zugeordnet"] as const),
                      ["no", "Kein Kindergeldanspruch"],
                    ])}
                  </select>
                </label>
                <label>
                  Geburtsjahr (Altregime)
                  <input
                    type="number"
                    value={source.children.find((x) => x.id === c.id)?.birthYear ?? ""}
                    onChange={(e) =>
                      old({
                        children: [
                          ...source.children.filter((x) => x.id !== c.id),
                          {
                            id: c.id,
                            birthYear: Number(e.target.value),
                            contributionYear: p.year,
                            ruleContext: oldRuleId(p.year),
                            assignment:
                              c.benefit?.value === "yes" && c.assignedPerson?.value === p.personId
                                ? "eligible_assigned_confirmed"
                                : "assignment_unconfirmed",
                          },
                        ],
                      })
                    }
                  />
                </label>
                <button onClick={() => changeChildren(p.children.filter((_, k) => k !== j))}>
                  Kind entfernen
                </button>
              </div>
            ))}
            <button
              disabled={p.children.length >= 25}
              onClick={() =>
                changeChildren([
                  ...p.children,
                  {
                    id: "kind-" + crypto.randomUUID(),
                    benefit: null,
                    assignedPerson: null,
                    supersedesPerson: null,
                  },
                ])
              }
            >
              Kind ergänzen
            </button>
            <label>
              Einmalbonus
              <select
                value={
                  p.bonus.beforeAgeLimit?.value === "no"
                    ? "no"
                    : p.bonus.priorReceipt?.value === "paid"
                      ? "paid"
                      : p.bonus.beforeAgeLimit?.value === "yes" && p.bonus.priorReceipt?.value === "not_paid"
                        ? "yes"
                        : ""
                }
                onChange={(e) =>
                  person({
                    bonus:
                      e.target.value === "no"
                        ? { beforeAgeLimit: { value: "no", evidence: model }, priorReceipt: null }
                        : e.target.value === "paid"
                          ? { beforeAgeLimit: null, priorReceipt: { value: "paid", evidence: model } }
                          : e.target.value === "yes"
                            ? {
                                beforeAgeLimit: { value: "yes", evidence: model },
                                priorReceipt: { value: "not_paid", evidence: model },
                              }
                            : { beforeAgeLimit: null, priorReceipt: null },
                    oldRiester: {
                      ...source,
                      bonus:
                        e.target.value === "no"
                          ? "age_excluded_confirmed"
                          : e.target.value === "paid"
                            ? "history_no_current_confirmed"
                            : e.target.value === "yes"
                              ? "current_year_confirmed"
                              : "unconfirmed",
                    },
                  })
                }
              >
                {selects([
                  ["", "Offen"],
                  ["no", "Altersbedingung nicht erfüllt"],
                  ["paid", "Bereits erhalten"],
                  ["yes", "Altersbedingung erfüllt, noch nicht erhalten"],
                ])}
              </select>
            </label>
            <details>
              <summary>Geprüfte Altregimegrundlage</summary>
              <p>
                Die Eingabe des Vorjahreseinkommens bestätigt weder Berechtigung noch Partner-, Kinder-,
                Vertrags- oder Bonusstatus.
              </p>
              <div className="b3-field-grid">
                <label>
                  Vorjahresbrutto in Euro
                  <input
                    value={display(source.priorYearIncomeCents)}
                    onChange={(e) =>
                      old({
                        priorYearIncomeCents: parseEuroCents(e.target.value),
                        incomeBasis: "unconfirmed",
                        evidenceQuality: "unconfirmed",
                      })
                    }
                  />
                </label>
                <label>
                  Maßgebliches Einkommensjahr
                  <input
                    type="number"
                    value={source.incomeYear}
                    onChange={(e) =>
                      old({ incomeYear: Number(e.target.value), evidenceQuality: "unconfirmed" })
                    }
                  />
                </label>
                <label>
                  Einkommensbasis
                  <select
                    value={source.incomeBasis}
                    onChange={(e) =>
                      old({ incomeBasis: e.target.value as OldRiesterGrantInput["incomeBasis"] })
                    }
                  >
                    {selects([
                      ["unconfirmed", "Offen"],
                      ["simple_domestic_prior_rv_confirmed", "Einfache Vorjahres-RV-Basis geprüft"],
                      ["special", "Sonderbemessung"],
                    ])}
                  </select>
                </label>
                <label>
                  Altregelstatus
                  <select
                    value={source.regime}
                    onChange={(e) => old({ regime: e.target.value as OldRiesterGrantInput["regime"] })}
                  >
                    {selects([
                      ["unconfirmed", "Offen"],
                      ["old_2026_confirmed", "Altregel 2026"],
                      ["old_protected_confirmed", "Geschütztes Altregime"],
                    ])}
                  </select>
                </label>
                <label>
                  Altberechtigung
                  <select
                    value={source.entitlement}
                    onChange={(e) =>
                      old({ entitlement: e.target.value as OldRiesterGrantInput["entitlement"] })
                    }
                  >
                    {selects([
                      ["unconfirmed", "Offen"],
                      ["direct_old_confirmed", "Unmittelbar alt"],
                      ["indirect", "Mittelbar alt"],
                    ])}
                  </select>
                </label>
                <label>
                  Altvertragsumfang
                  <select
                    value={source.contract}
                    onChange={(e) => old({ contract: e.target.value as OldRiesterGrantInput["contract"] })}
                  >
                    {selects([
                      ["unconfirmed", "Offen"],
                      ["single_private_eligible_confirmed", "Ein relevanter privater Vertrag"],
                      ["multiple", "Mehrere einschlägige Verträge"],
                    ])}
                  </select>
                </label>
                <label>
                  Alt-Partnerkontext
                  <select
                    value={source.partner}
                    onChange={(e) => old({ partner: e.target.value as OldRiesterGrantInput["partner"] })}
                  >
                    {selects([
                      ["unconfirmed", "Offen"],
                      ["none_relevant_confirmed", "Kein relevanter Partner"],
                      ["direct_independent_confirmed", "Beide unmittelbar, getrennt"],
                      ["indirect_included", "Mittelbarer Partner"],
                      ["indirect_new_direct_old", "Mittelbar neu / unmittelbar alt"],
                    ])}
                  </select>
                </label>
                <label>
                  Beitragsgrundlage
                  <select
                    value={source.contributionQuality}
                    onChange={(e) =>
                      old({
                        contributionQuality: e.target.value as OldRiesterGrantInput["contributionQuality"],
                      })
                    }
                  >
                    {selects([
                      ["unconfirmed", "Offen"],
                      ["actual_confirmed", "Tatsächlich"],
                      ["planned_confirmed", "Modelliert"],
                    ])}
                  </select>
                </label>
                <label>
                  Korrekturkontext
                  <select
                    value={source.correction}
                    onChange={(e) =>
                      old({ correction: e.target.value as OldRiesterGrantInput["correction"] })
                    }
                  >
                    {selects([
                      ["unconfirmed", "Offen"],
                      ["none_confirmed", "Kein offener Korrekturfall"],
                      ["retrospective", "Rückwirkende Sonderprüfung"],
                    ])}
                  </select>
                </label>
              </div>
              <label className="retirement-checkbox">
                <input
                  type="checkbox"
                  checked={source.evidenceQuality === "confirmed"}
                  onChange={(e) => old({ evidenceQuality: e.target.checked ? "confirmed" : "unconfirmed" })}
                />
                Einzelne ausgewählte Voraussetzungen als Modellgrundlage geprüft (S)
              </label>
            </details>
            <label>
              Prüfbeleg vollständiges Förderkonto (synthetische Referenz)
              <input
                value={account.confirmed}
                onChange={(e) => put(i, { confirmed: e.target.value, proof: undefined }, true)}
              />
            </label>
            <button
              disabled={!account.confirmed.trim()}
              onClick={() => {
                const bound = {
                  ...account,
                  proof: { reference: account.confirmed, scope: stockAccountScope(account) },
                };
                change(
                  bindStockRegimeHistory(
                    replaceStockAccounts(
                      value,
                      accounts.map((a, j) => (j === i ? bound : a)),
                      contractFocus,
                    ),
                    bound,
                    receiptScope,
                  ),
                );
              }}
            >
              Konkreten synthetischen Kontobeleg an diesen Stand binden
            </button>
            <p>
              Fallgrundlage:{" "}
              {account.proof?.scope === stockAccountScope(account)
                ? "B – gebundener synthetischer Nachweis"
                : "S – Annahme / offene Felder"}
              . Abgeleitete Modellbeiträge bleiben S.
            </p>
            <button onClick={() => setAccounts(accounts.filter((_, j) => j !== i))}>
              Förderkonto entfernen
            </button>
          </section>
        );
      })}
      <button onClick={add} disabled={accounts.length >= 36}>
        Personenjahr erfassen
      </button>

      {accounts.length > 0 && (
        <>
          <h4>Zusätzliche Eigenzahlungen außerhalb des gemeinsamen Budgets</h4>
          <div className="b3-field-grid">
            <label>
              Grundlage Zusatz-Eigenzahlung
              <select
                value={payment.kind}
                onChange={(e) =>
                  setPayment({
                    ...payment,
                    kind: e.target.value as "actual" | "model",
                    personId: caseId,
                    contractId: e.target.value === "model" ? "route" : "old",
                    includedInOpening: false,
                    reverses: "",
                  })
                }
              >
                <option value="actual">Tatsächlich belegt</option>
                <option value="model">Modelliert außerhalb Budget</option>
              </select>
            </label>
            <label>
              Förderfähigkeit der Zusatz-Eigenzahlung
              <select
                value={payment.eligible}
                onChange={(e) => setPayment({ ...payment, eligible: e.target.value })}
              >
                <option value="yes">Förderfähig</option>
                <option value="no">Nicht förderfähig</option>
                <option value="open">Offen</option>
              </select>
            </label>
            {payment.kind === "actual" && (
              <label>
                Eigenzahlung korrigieren
                <select
                  value={payment.reverses}
                  onChange={(e) => {
                    const prior = ownPayments.find((x) => x.id === e.target.value);
                    setPayment({
                      ...payment,
                      reverses: e.target.value,
                      ...(prior
                        ? {
                            personId: prior.personId,
                            contractId: prior.contractId,
                            eligible:
                              prior.eligible === false ? "no" : prior.eligible === null ? "open" : "yes",
                            includedInOpening: false,
                          }
                        : {}),
                    });
                  }}
                >
                  <option value="">Neue Zahlung</option>
                  {ownPayments
                    .filter((e) => e.kind !== "model" && !e.reverses)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.reference}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label>
              Person Eigenzahlung
              <select
                value={payment.personId}
                disabled={payment.kind === "model" || Boolean(payment.reverses)}
                onChange={(e) => setPayment({ ...payment, personId: e.target.value, contractId: "" })}
              >
                {selects(personOptions)}
              </select>
            </label>
            <label>
              Vertrag Eigenzahlung
              <select
                value={payment.contractId}
                disabled={payment.kind === "model" || Boolean(payment.reverses)}
                onChange={(e) => setPayment({ ...payment, contractId: e.target.value })}
              >
                {selects([
                  ["", "Auswählen"],
                  ["route", "Wegbezogene Aufteilung (S)"],
                  ...contractsFor(payment.personId),
                ])}
              </select>
            </label>
            <label>
              Monat Eigenzahlung
              <input
                type="month"
                value={payment.month}
                onChange={(e) => setPayment({ ...payment, month: e.target.value })}
              />
            </label>
            <label>
              Betrag Eigenzahlung in Euro
              <input
                value={payment.amount}
                onChange={(e) => setPayment({ ...payment, amount: e.target.value })}
              />
            </label>
            <label>
              Belegkennung Eigenzahlung
              <input
                value={payment.reference}
                onChange={(e) => setPayment({ ...payment, reference: e.target.value })}
              />
            </label>
          </div>
          <label className="retirement-checkbox">
            <input
              type="checkbox"
              checked={payment.includedInOpening}
              disabled={payment.kind === "model" || Boolean(payment.reverses)}
              onChange={(e) => setPayment({ ...payment, includedInOpening: e.target.checked })}
            />
            Bereits im Anfangsbestand enthalten
          </label>
          <button
            disabled={
              !payment.contractId ||
              !payment.month ||
              !payment.reference.trim() ||
              parseEuroCents(payment.amount) === null
            }
            onClick={() => {
              const entry: StockOwnPayment = {
                id: jsonHash([payment.reference, payment.personId, payment.contractId, payment.month]),
                kind: payment.kind,
                eligible: payment.eligible === "yes" ? true : payment.eligible === "no" ? false : null,
                reverses: payment.reverses || undefined,
                contributionYear: payment.reverses
                  ? stockOwnYear(ownPayments.find((e) => e.id === payment.reverses)!)
                  : Number(payment.month.slice(0, 4)),
                personId: payment.personId,
                contractId: payment.contractId,
                month: payment.month,
                reference: payment.reference,
                cents: parseEuroCents(payment.amount),
                includedInOpening: payment.includedInOpening,
                scope: receiptScope,
                openingScope: payment.includedInOpening ? openingScope : undefined,
              };
              if (
                entry.kind !== "model" &&
                accounts.some(
                  (a) =>
                    a.person.personId === entry.personId &&
                    a.person.year === stockOwnYear(entry) &&
                    a.contracts.some(
                      (c) => c.id === entry.contractId && !!c.start && c.start.slice(0, 7) <= entry.month,
                    ),
                )
              )
                entry.ownershipScope = stockOwnOwnershipScope(entry);
              change({ ...value, ownPayments: [...ownPayments, entry] });
              setPayment({ ...payment, reference: "", amount: "", reverses: "" });
            }}
          >
            Zusätzliche Eigenzahlung erfassen
          </button>
          {ownPayments.map((entry, i) => (
            <p key={i}>
              {entry.month} · Beitragsjahr {stockOwnYear(entry)} ·{" "}
              {entry.kind === "model" ? "S – Modell" : entry.reverses ? "B – Rückbuchung" : "B – Beleg"} ·{" "}
              {ownerLabel(entry.contractId)} · {entry.cents === null ? "Offen" : euro(entry.cents)}
              {entry.kind === "model" && (
                <button
                  onClick={() => change({ ...value, ownPayments: ownPayments.filter((_, j) => j !== i) })}
                >
                  Eigenzahlung entfernen
                </button>
              )}
            </p>
          ))}

          <h4>Tatsächliche Zulagengutschriften und Korrekturbuchungen</h4>
          <p>
            Ein Buchungsbeleg hat eine unveränderliche Empfängerzuordnung. Eine spätere alternative Strategie
            kann ihn nicht umleiten.
          </p>
          <div className="b3-field-grid">
            <label>
              Person der Buchung
              <select
                value={booking.personId}
                onChange={(e) =>
                  setBooking({ ...booking, personId: e.target.value, claimContract: "", receiver: "" })
                }
              >
                {selects(personOptions)}
              </select>
            </label>
            <label>
              Beitragsjahr Buchung
              <select
                value={booking.year}
                onChange={(e) =>
                  setBooking({ ...booking, year: e.target.value, claimContract: "", receiver: "" })
                }
              >
                {selects(years)}
              </select>
            </label>
            <label>
              Zulagenkomponente
              <select
                value={booking.component}
                onChange={(e) =>
                  setBooking({ ...booking, component: e.target.value as typeof booking.component })
                }
              >
                {selects([
                  ["base", "Grundzulage"],
                  ["child", "Kinderzulage"],
                  ["bonus", "Bonus"],
                ])}
              </select>
            </label>
            {booking.component === "child" && (
              <label>
                Kind-Referenz Buchung
                <input
                  value={booking.childId}
                  onChange={(e) => setBooking({ ...booking, childId: e.target.value })}
                />
              </label>
            )}
            <label>
              Anspruchsvertrag
              <select
                value={booking.claimContract}
                onChange={(e) => setBooking({ ...booking, claimContract: e.target.value })}
              >
                {selects([["", "Auswählen"], ...contractsFor(booking.personId, Number(booking.year))])}
              </select>
            </label>
            <label>
              Tatsächlicher Empfängervertrag
              <select
                value={booking.receiver}
                onChange={(e) => setBooking({ ...booking, receiver: e.target.value })}
              >
                {selects([["", "Auswählen"], ...contractsFor(booking.personId)])}
              </select>
            </label>
            <label>
              Gutschriftmonat
              <input
                type="month"
                value={booking.month}
                onChange={(e) => setBooking({ ...booking, month: e.target.value })}
              />
            </label>
            <label>
              Betrag in Euro
              <input
                value={booking.amount}
                onChange={(e) => setBooking({ ...booking, amount: e.target.value })}
              />
            </label>
            <label>
              Belegkennung Gutschrift
              <input value={reference} onChange={(e) => setReference(e.target.value)} />
            </label>
            <label>
              Korrektur / Rückbuchung
              <select
                value={booking.reverses}
                onChange={(e) => setBooking({ ...booking, reverses: e.target.value })}
              >
                {selects([
                  ["", "Positive Gutschrift"],
                  ...bookings
                    .filter((b) => (b.cents ?? 0) > 0)
                    .map((b) => [b.id, "Rückbuchung " + b.reference] as const),
                ])}
              </select>
            </label>
            {booking.receiver !== booking.claimContract && (
              <>
                <label>
                  Belegtes Datum der Empfängeränderung
                  <input
                    type="month"
                    value={booking.assignmentMonth}
                    onChange={(e) => setBooking({ ...booking, assignmentMonth: e.target.value })}
                  />
                </label>
                <label>
                  Übertragsart der Empfängeränderung
                  <select
                    value={booking.assignmentKind}
                    onChange={(e) =>
                      setBooking({ ...booking, assignmentKind: e.target.value as "full" | "partial" })
                    }
                  >
                    {selects([
                      ["full", "Vollständig"],
                      ["partial", "Teilweise"],
                    ])}
                  </select>
                </label>
                <label>
                  Eigenständiger Beleg zur Empfängeränderung
                  <input
                    value={booking.assignmentReference}
                    onChange={(e) => setBooking({ ...booking, assignmentReference: e.target.value })}
                  />
                </label>
              </>
            )}
          </div>
          <label className="retirement-checkbox">
            <input
              type="checkbox"
              checked={booking.includedInOpening}
              onChange={(e) => setBooking({ ...booking, includedInOpening: e.target.checked })}
            />
            Gutschrift bereits im bestätigten Anfangsbestand enthalten
          </label>
          <button
            disabled={
              !receiptScope ||
              !reference.trim() ||
              !booking.month ||
              !booking.claimContract ||
              !booking.receiver ||
              parseEuroCents(booking.amount) === null ||
              (booking.receiver !== booking.claimContract &&
                (!booking.assignmentMonth || !booking.assignmentReference.trim()))
            }
            onClick={() => {
              const cents = parseEuroCents(booking.amount);
              const entry: StockGrantBooking = {
                id: jsonHash([
                  reference,
                  booking.personId,
                  booking.year,
                  booking.component,
                  booking.childId,
                  booking.receiver,
                  booking.month,
                ]),
                personId: booking.personId,
                year: Number(booking.year),
                component: booking.component,
                childId: booking.component === "child" ? booking.childId : null,
                claimContract: booking.claimContract,
                receiver: booking.receiver,
                month: booking.month,
                cents: cents === null ? null : booking.reverses ? -cents : cents,
                reference,
                includedInOpening: booking.includedInOpening,
                openingScope: booking.includedInOpening ? openingScope : undefined,
                scope: receiptScope,
                reverses: booking.reverses || null,
                ...(booking.receiver !== booking.claimContract
                  ? {
                      assignment: {
                        source: booking.claimContract,
                        destination: booking.receiver,
                        effectiveMonth: booking.assignmentMonth,
                        kind: booking.assignmentKind,
                        reference: booking.assignmentReference,
                        scope: receiptScope,
                      },
                    }
                  : {}),
              };
              if (
                accounts.some(
                  (a) =>
                    a.person.personId === entry.personId &&
                    a.person.year === entry.year &&
                    a.contracts.some(
                      (c) =>
                        c.id === entry.claimContract &&
                        c.kind !== "ordinary" &&
                        !!c.start &&
                        c.start.slice(0, 7) <= entry.month,
                    ),
                ) &&
                accounts.some(
                  (a) =>
                    a.person.personId === entry.personId &&
                    a.contracts.some(
                      (c) =>
                        c.id === entry.receiver &&
                        c.kind !== "ordinary" &&
                        !!c.start &&
                        c.start.slice(0, 7) <= entry.month,
                    ),
                )
              )
                entry.ownershipScope = stockBookingOwnershipScope(entry);
              change({ ...value, bookings: [...bookings, entry] });
              setReference("");
            }}
          >
            Gebuchte Zulage mit Beleg binden
          </button>
          {bookings.map((b, i) => (
            <p key={i}>
              {b.month} · {b.cents === null ? "Offen" : euro(b.cents)} · Empfänger {ownerLabel(b.receiver)}·{" "}
              {b.scope === receiptScope ? "Quellenkontext gebunden" : "veraltet"} ·{" "}
              {b.includedInOpening && b.openingScope !== openingScope
                ? "Anfangsbestandsnachweis veraltet · "
                : ""}
              {b.reference}
              {(!b.ownershipScope ||
                bookings.some((x, j) => j < i && (x.id === b.id || x.reference === b.reference))) && (
                <button onClick={() => change({ ...value, bookings: bookings.filter((_, j) => j !== i) })}>
                  Fehlerhaften Erfassungseintrag entfernen
                </button>
              )}
            </p>
          ))}
        </>
      )}
    </details>
  );
}

export function StockFundingStrategyPanel({
  caseId,
  accounts,
  added,
  value,
  change,
  result,
}: {
  caseId: string;
  accounts: readonly StockFundingAccount[];
  added: boolean;
  value: StockFundingStrategy;
  change: (value: StockFundingStrategy) => void;
  result: FundingResult | null;
}) {
  return (
    <details className="retirement-help">
      <summary>Modellierte Anträge und Förderergebnis dieses Wegs</summary>
      <p>
        Basis sind die gemeinsamen Förderkonten. Nur künftige Anträge und der Modell-Gutschriftstermin werden
        hier abweichend untersucht.
      </p>
      {accounts
        .filter((a) => a.person.personId === caseId)
        .map((account) => {
          const year = account.person.year;
          const old = value.oldApplications.find((a) => a.year === year) ?? {
            year,
            application: "open" as const,
            requestedOn: null,
          };
          const target = value.newApplications.find((a) => a.year === year && a.personId === caseId) ?? {
            personId: caseId,
            year,
            application: "open" as const,
            requestedOn: null,
            eligible: null,
          };
          const updateTarget = (patch: Partial<typeof target>) =>
            change({
              ...value,
              newApplications: [
                ...value.newApplications.filter((a) => a.year !== year || a.personId !== caseId),
                { ...target, ...patch },
              ],
            });
          const updateOld = (patch: Partial<typeof old>) =>
            change({
              ...value,
              oldApplications: [
                ...value.oldApplications.filter((a) => a.year !== year),
                { ...old, ...patch },
              ],
            });
          return (
            <div key={year} className="b3-field-grid">
              <h4>{year}</h4>
              {account.contracts.some((c) => c.id === "old" && c.application === "open") && (
                <>
                  <label>
                    Altvertrag – modellierter Zulageantrag
                    <select
                      value={old.application}
                      onChange={(e) =>
                        updateOld({
                          application: e.target.value as FundingContract["application"],
                          requestedOn: null,
                        })
                      }
                    >
                      {selects(applications)}
                    </select>
                  </label>
                  {old.application === "yes" && (
                    <label>
                      Altvertrag – modelliertes Antragsdatum
                      <input
                        type="date"
                        value={old.requestedOn ?? ""}
                        onChange={(e) => updateOld({ requestedOn: e.target.value || null })}
                      />
                    </label>
                  )}
                </>
              )}
              {added && (
                <>
                  <label>
                    Neuvertrag – förderfähiger Modellkontext
                    <select
                      value={target.eligible === null ? "" : target.eligible ? "yes" : "no"}
                      onChange={(e) => updateTarget({ eligible: bool(e.target.value) })}
                    >
                      {selects(booleanOptions)}
                    </select>
                  </label>
                  <label>
                    Neuvertrag – modellierter Zulageantrag
                    <select
                      value={target.application}
                      onChange={(e) =>
                        updateTarget({
                          application: e.target.value as FundingContract["application"],
                          requestedOn: null,
                        })
                      }
                    >
                      {selects(applications)}
                    </select>
                  </label>
                  {target.application === "yes" && (
                    <label>
                      Neuvertrag – modelliertes Antragsdatum
                      <input
                        type="date"
                        value={target.requestedOn ?? ""}
                        onChange={(e) => updateTarget({ requestedOn: e.target.value || null })}
                      />
                    </label>
                  )}
                </>
              )}
            </div>
          );
        })}
      <label>
        Abweichender Modell-Gutschriftmonat
        <input
          type="month"
          value={value.modelCreditMonth ?? ""}
          onChange={(e) => change({ ...value, modelCreditMonth: e.target.value || null })}
        />
      </label>
      {!result && accounts.length > 0 && <p>Personenanspruch: Offen</p>}
      {result?.selection.map((s) => (
        <p key={s.personId + s.year}>
          {s.personId === caseId ? "Vertragsinhaber" : "Partner"} · {s.year} · Regime {s.regime ?? "offen"}·
          ausgewählte Verträge: {s.selected?.map(ownerLabel).join(", ") || "Offen"} · §82 ausgeschlossene
          Neuabschlüsse: {s.excluded.length}
        </p>
      ))}
      {result?.results.map((output) => (
        <section key={output.personId + output.year}>
          <p>
            {output.personId === caseId ? "Vertragsinhaber" : "Partner"} · {output.year}
          </p>
          <p>Personenanspruch: {output.totalCents === null ? "Offen" : euro(output.totalCents)}</p>
          <ul>
            {output.claims.map((claim, j) => (
              <li key={j}>
                {claim.key.component}
                {claim.key.childId ? " " + claim.key.childId : ""}:{" "}
                {claim.amount ? euro(claim.amount.cents) : "Offen"}
                {claim.parts.map((part) => " · " + part.contractId + ": " + euro(part.cents))}{" "}
                {claim.amount?.evidence && <small>({claim.amount.evidence.class})</small>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {result?.payments.map((p) => (
        <p key={p.id}>
          {p.amountEvidence.class === "B" ? "Belegte Gutschrift" : "Modellgutschrift"} · {p.month} ·{" "}
          {p.contractId} · {euro(p.cents)}
        </p>
      ))}
      {result?.issues.length ? (
        <p role="status">Förderabgleich teilweise offen ({result.issues.length} Prüfhinweise).</p>
      ) : null}
    </details>
  );
}
