import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { jsonHash } from "../../domain/case/recovery-hash";
import { checkSmallPension, remainingGuaranteeMonths, smallPensionThreshold, transferHybridPools,
  type GuaranteeYears, type HybridPools, type SeparatePayoutCost, type SmallPensionContract, type SmallPensionRate } from "../../domain/retirement/product-payout";
import { parseEuroCents } from "./direct-grant-adapter";
import { chartMoney, monthLabel } from "./premium-chart";
import { confirmAnnuityProof, smallPensionMonthlyRate, type AnnuityProof } from "./payout-basis";
import type { PaymentForm, payoutConditions } from "./payout-advice";
import type { Product } from "./product-finder-data";

const assetLabels = ["Aktien", "Anleihen", "Geldmarkt", "Rohstoffe"];

export function ProductPayoutDetails({ product, form, conditions, guarantee, start, shiftedEnd }: {
  product: Product; form: PaymentForm; conditions: ReturnType<typeof payoutConditions>;
  guarantee: GuaranteeYears; start: string; shiftedEnd: boolean;
}) {
  const ruv = product.provider === "R+V";
  const [death, setDeath] = useState("");
  const rest = /^\d{4}-(0[1-9]|1[0-2])$/.test(death) && death >= "0100-01" && start ? remainingGuaranteeMonths(start, death, guarantee) : null;
  const protection = product.protection;
  return <details className="avd-payout-details">
    <summary>Tarifmerkmale, Voraussetzungen und Todesfall</summary>
    {conditions.length > 0 && <dl className="avd-payout-checks">{conditions.map((condition, i) => <div key={i}>
      <dt>{condition.label}</dt><dd><b>{condition.status === "met" ? "Im gewählten Szenario erfüllt" : condition.status === "open" ? "Prüfung offen" : "Im gewählten Szenario nicht erfüllt"}</b> · {condition.detail}</dd>
    </div>)}</dl>}
    {protection.kind === "guarantee" && <p><b>{protection.level} % Beitragsgarantie am Auszahlbeginn.</b> Die Höhe der späteren Fondsplanraten hängt vom verfügbaren Vermögen ab.</p>}
    {ruv ? <>
      <p>R+V sieht Fondsplan und lebenslange Leibrente vor. Laut FAQ liegt die Wahl der Auszahlform 12 Monate vor Beginn. Die Beraterinformation nennt für den Antrag 6 bis 1 Monate vor Beginn. Die im Einzelfall maßgeblichen Termine sind offen.</p>
      {form === "plan" && <>
        <p>Der Fondsplan läuft in ganzen Jahren und endet im Alter von 85 bis 95. R+V sieht 85 als Voreinstellung vor.{shiftedEnd && " Das Modell legt das Ende auf den Jahrestag des gewählten Auszahlbeginns."}</p>
        <p>{product.id === "ruv-standard" ? "Zwei vorgegebene ETFs, deren Gewichtung angepasst werden kann."
          : product.id === "ruv-individuell" ? "ETF-Auswahl im für den Tarif vorgesehenen Rahmen."
            : "Die Fondsaufteilung folgt beim Übergang der bisherigen Anlage und der zuletzt vereinbarten Beitragsallokation."} Ob ein bereits laufender Fondsplan geändert werden kann, ist offen.</p>
      </>}
      <p>R+V wickelt die Auszahlung über den Gesamtvertrag ab. Die tatsächlichen Auszahlkosten und Abrechnungsdetails sind bis zum Beleg offen.</p>
    </> : <>
      <p>Union bietet bei diesem Produkt intern den Fondsplan an. Eine externe Verrentung kommt vor oder zu Beginn der Auszahlphase bei einem passenden Annahmeangebot und erfüllten Wechselvoraussetzungen in Betracht.</p>
      <p>{product.id === "basis" ? "Der Tarifplan endet mit 85. Die letzte Allokation wird fortgeführt, ihre Gewichte können sich mit den Kursen verschieben. In der Auszahlphase ist keine Änderung durch den Kunden vorgesehen."
        : product.id === "pro" ? "Eine Laufzeitänderung ist vorgesehen. Der genaue Ablauf und das maximale tarifliche Endalter sind offen."
          : "Der Tarifplan endet frühestens mit 85. Das maximale tarifliche Endalter und der konkrete Anlageablauf sind offen."}</p>
      <p>Für neue AVD-Pläne gehört etwaiges Restkapital in die letzte Zahlung. Die konkrete Abrechnung durch Union ist offen. Eine separate Auszahlung ungeförderter Anteile und ihr Zusammenspiel mit den bis zu 30 % Teilkapital sind im Einzelfall zu prüfen.</p>
    </>}
    {form === "annuity" ? <>
      <p>Die garantierte Rente und die unverbindliche Gesamtrente einschließlich Überschüssen können sich unterscheiden. Dynamische Überschussrente und Sofortüberschussrente sind mögliche Varianten.</p>
      <p>Bei Tod innerhalb einer Rentengarantiezeit können die verbleibenden garantierten Raten gezahlt werden. Ohne Garantiezeit oder nach deren Ablauf endet die Zahlung mit dem Tod.</p>
      {guarantee > 0 && <label className="avd-payout-inline">Todesmonat für die Modellprüfung
        <input type="month" value={death} min={start || undefined} onChange={event => setDeath(event.target.value)} />
        {rest !== null && <small data-testid="payout-death">{rest} verbleibende Monatszahlungen nach dem Todesmonat</small>}
      </label>}
    </> : <p>Im Todesfall richtet sich der Bruttoanspruch auf das Restkapital nach dem Vertrag. Eine Rückforderung der Förderung oder eine begünstigte Übertragung an den Ehe- oder Lebenspartner hängt vom Einzelfall ab. Nettoanspruch offen.</p>}
  </details>;
}

export function AnnuityProofForm({ scope, contractId, capital, payout, guarantee, surplus, today, save }: {
  scope: string; contractId: string | null; capital: number | null; payout: string; guarantee: GuaranteeYears;
  surplus: string; today: string; save: (proof: AnnuityProof) => void;
}) {
  const [status, setStatus] = useState("");
  const [smallPension, setSmallPension] = useState("");
  const record = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const get = (name: string) => String(values.get(name) ?? "");
    const proof = confirmAnnuityProof({ scope, contractId: contractId ?? "", today, reference: get("reference"),
      offerDate: get("issue"), validUntil: get("valid"), factor: get("factor"), guaranteed: get("guaranteed"),
      total: get("total"), smallPension: get("small"), smallPensionExact: values.has("small-exact"), attested: values.has("attested") });
    if (proof) save(proof);
    setStatus(proof ? "Rentenbeleg übernommen." : "Prüfen Sie Beleg, Beträge, Angebotsdatum und Gültigkeit.");
  };
  return <details className="avd-payout-details">
    <summary>Rentenfaktor oder individuelles Angebot belegen</summary>
    {scope && capital !== null ? <>
      <p className="avd-note">Vertrag {contractId} · Beginn {monthLabel(payout)} · Verrentungskapital {chartMoney(capital)} · Garantiezeit {guarantee} Jahre · {surplus}</p>
      <form className="avd-payout-proof" onSubmit={record}>
        <label>Beleg zum Rentenangebot<input name="reference" maxLength={140} required /></label>
        <label>Angebotsdatum<input type="date" name="issue" max={today} required /></label>
        <label>Gültig bis<input type="date" name="valid" min={today} required /></label>
        <label>Belegter Faktor je 10.000 €<input name="factor" inputMode="decimal" /></label>
        <label>Garantierte Monatsrente in Euro<input name="guaranteed" inputMode="decimal" /></label>
        <label>Unverbindliche Gesamtrente in Euro<input name="total" inputMode="decimal" /></label>
        <label>Gleichmäßige Verrentung des gesamten Startkapitals für § 93 EStG in Euro pro Monat
          <input name="small" inputMode="decimal" value={smallPension} onChange={event => setSmallPension(event.target.value)} />
        </label>
        {smallPension.trim() && <label className="retirement-checkbox"><input type="checkbox" name="small-exact" />
          Der Monatsbetrag für § 93 EStG ist laut Beleg exakt. Gerundete Beträge bitte mit den Nachkommastellen des Belegs erfassen.</label>}
        <label className="retirement-checkbox"><input type="checkbox" name="attested" required />
          Ich habe Person, Vertrag, Tarif, Beginn, Kapitalbasis und Teilkapital sowie Garantiezeit, Überschussvariante und Gültigkeit anhand des Belegs geprüft.</label>
        <button type="submit" className="secondary">Rentenbeleg übernehmen</button>
      </form>
    </> : <p className="avd-note">Wählen Sie für dieses Produkt das belegte Startkapital als Kapitalquelle und geben Sie den tatsächlichen Auszahlbeginn an.</p>}
    {status && <p role="status">{status}</p>}
  </details>;
}

export function HybridDetails({ pools, capital, lump, evidence, canRecord, save }: {
  pools: HybridPools | null; capital: number | null; lump: number; evidence: string | null;
  canRecord: boolean; save: (pools: HybridPools, reference: string) => void;
}) {
  const [status, setStatus] = useState("");
  const result = pools && capital !== null ? transferHybridPools(pools, capital, lump) : null;
  const record = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const get = (name: string) => String(values.get(name) ?? "").trim();
    const secured = parseEuroCents(get("secured"));
    const funds = assetLabels.map((_, i) => parseEuroCents(get("fund" + i)));
    const weights = assetLabels.map((_, i) => {
      const input = get("weight" + i);
      return /^\d{1,3}([.,]\d{1,2})?$/.test(input) ? Math.round(Number(input.replace(",", ".")) * 100) : NaN;
    });
    const data = secured !== null && funds.every(value => value !== null) ? { securedCents: secured, fundCents: funds, contributionBps: weights } : null;
    if (!data || capital === null || !transferHybridPools(data, capital, lump) || !get("reference") || !values.has("attested")) {
      setStatus("Die Guthaben müssen dem Startkapital und die Beitragsgewichte zusammen 100 % entsprechen.");
      return;
    }
    save(data, get("reference"));
    setStatus("Belegte Anlageaufteilung übernommen.");
  };
  return <details className="avd-payout-details">
    <summary>Anlageübergang Garantie 80 · {result ? evidence ? "Mit belegten Guthaben" : "A4-Modell" : "Aufteilung offen"}</summary>
    <p>Das bestehende Fondsguthaben bleibt in seiner bisherigen Aufteilung. Das Sicherungsguthaben wird nach der zuletzt vereinbarten Beitragsallokation auf die Fonds verteilt.</p>
    {lump > 0 && <p>Für die Teilentnahme verteilt das Modell den Abzug proportional auf alle Bestände. Die tatsächliche Reihenfolge des Anbieters ist offen.</p>}
    {result ? <dl className="avd-payout-evidence">
      <div><dt>In Fonds überführtes Sicherungsguthaben</dt><dd>{chartMoney(result.transferredCents)}</dd></div>
      {result.fundCents.map((cents, i) => (cents > 0 || i < 2) && <div key={assetLabels[i]}>
        <dt>{assetLabels[i]} nach dem Übergang</dt><dd>{chartMoney(cents)}</dd>
      </div>)}
    </dl> : <p>Die Bruttosimulation bleibt verfügbar. Für die Aufteilung sind passende Guthaben und Beitragsgewichte erforderlich.</p>}
    {evidence && <p className="avd-note">Beleg {evidence} · Beträge nominal</p>}
    {canRecord && <details><summary>Guthaben und Beitragsgewichte belegen</summary>
      <form className="avd-payout-proof" onSubmit={record}>
        <label>Sicherungsguthaben in Euro<input name="secured" inputMode="decimal" required /></label>
        <label>Beleg zur Anlageaufteilung<input name="reference" maxLength={140} required /></label>
        {assetLabels.map((asset, i) => <div className="avd-payout-fund-row" key={asset}>
          <label>{asset} in Euro<input name={"fund" + i} inputMode="decimal" defaultValue={i > 1 ? "0" : undefined} required /></label>
          <label>Beitragsgewicht {asset} in %<input name={"weight" + i} inputMode="decimal" defaultValue={i > 1 ? "0" : undefined} required /></label>
        </div>)}
        <label className="retirement-checkbox"><input type="checkbox" name="attested" required />
          Ich habe die Bestände am Auszahlbeginn und die zuletzt vereinbarten Beitragsgewichte für den gebundenen Vertrag geprüft.</label>
        <button type="submit" className="secondary">Anlageaufteilung übernehmen</button>
      </form>
      {status && <p role="status">{status}</p>}
    </details>}
  </details>;
}

type RelatedPensionDraft = {
  id: number;
  reference: string;
  basis: "plan" | "exact" | "rounded";
  capital: string;
  months: string;
  monthly: string;
};

const emptyRelatedPension = (id: number): RelatedPensionDraft => ({
  id, reference: "", basis: "plan", capital: "", months: "", monthly: "",
});

function relatedPensionRate(draft: RelatedPensionDraft): SmallPensionRate | null {
  if (draft.basis === "plan") {
    const capitalCents = parseEuroCents(draft.capital);
    const months = /^\d{1,4}$/.test(draft.months) ? Number(draft.months) : 0;
    return capitalCents !== null && months >= 1 && months <= 1200 ? { capitalCents, months } : null;
  }
  return smallPensionMonthlyRate(draft.monthly, draft.basis === "exact");
}

export type SettlementEligibility = { scope: string; identity: string; eligible: boolean };

function SmallPensionComparison({ current, threshold, newRegime, hasDate, form, capitalConfirmed, conditionsMet,
  comparisonScope, onSettlement }: {
  current: Omit<SmallPensionContract, "contractId"> & { contractId: string | null };
  threshold: ReturnType<typeof smallPensionThreshold>; newRegime: boolean; hasDate: boolean;
  form: PaymentForm; capitalConfirmed: boolean; conditionsMet: boolean;
  comparisonScope: string; onSettlement: (value: SettlementEligibility) => void;
}) {
  const id = useId();
  const nextRow = useRef(2);
  const [coverage, setCoverage] = useState<"open" | "none" | "aggregate">("open");
  const [rows, setRows] = useState(() => [emptyRelatedPension(1)]);
  const updateRow = (rowId: number, patch: Partial<RelatedPensionDraft>) =>
    setRows(prior => prior.map(row => row.id === rowId ? { ...row, ...patch } : row));
  const related = coverage === "aggregate" ? rows.map(row => ({
    personId: current.personId, provider: current.provider, funded: true, contractId: row.reference, rate: relatedPensionRate(row),
  })) : [];
  const result = current.contractId && coverage !== "open" ? checkSmallPension(
    { ...current, contractId: current.contractId }, related, true, newRegime, threshold?.cents ?? null) : null;
  const eligible = Boolean(hasDate && newRegime && conditionsMet && result?.coverageKnown
    && (result.comparison === "equal" || result.comparison === "below"));
  const identity = jsonHash([comparisonScope, threshold?.cents, current.rate, coverage, related]);
  useLayoutEffect(() => onSettlement({ scope: comparisonScope, identity, eligible }), [comparisonScope, identity, eligible, onSettlement]);
  const rounded = [current, ...related].some(({ rate }) => rate && "monthlyCents" in rate && rate.roundingCents !== undefined);
  return <>
    {newRegime && hasDate && <div className="avd-payout-proof">
      <label><span id={id}>Weitere geförderte Verträge bei {current.provider}</span><select aria-labelledby={id} value={coverage}
        disabled={!current.contractId} onChange={event => {
          const value = event.target.value as typeof coverage;
          setCoverage(value);
          if (value !== "aggregate") setRows([emptyRelatedPension(nextRow.current++)]);
        }}>
        <option value="open">Ungeklärt</option><option value="none">Geprüft, keine weiteren</option>
        <option value="aggregate">Geprüft, weitere vorhanden</option>
      </select></label>
      {!current.contractId && <p className="avd-note">Für die Mehrvertragsprüfung ist die Referenz des betrachteten Vertrags erforderlich.</p>}
      {coverage === "aggregate" && <>
        <p className="avd-note">Berücksichtigen Sie alle weiteren geförderten Verträge dieser Person bei {current.provider}.</p>
        {rows.map((row, i) => <div className="avd-payout-fund-row" key={row.id}>
          <label>Vertragsreferenz weiterer Vertrag {i + 1}
            <input maxLength={100} value={row.reference} onChange={event => {
              const reference = event.target.value;
              updateRow(row.id, { reference, ...(reference.trim() === row.reference.trim()
                ? {} : { capital: "", months: "", monthly: "" }) });
            }} /></label>
          <label><span id={`${id}-basis-${row.id}`}>Bemessungsgrundlage weiterer Vertrag {i + 1}</span>
            <select aria-labelledby={`${id}-basis-${row.id}`} value={row.basis} onChange={event => updateRow(row.id, {
              basis: event.target.value as RelatedPensionDraft["basis"], monthly: "", capital: "", months: "",
            })}>
              <option value="plan">Startkapital und Planmonate</option>
              <option value="exact">Exakter Monatsbetrag</option>
              <option value="rounded">Gerundeter Monatsbetrag</option>
            </select></label>
          {row.basis === "plan" ? <>
            <label>Startkapital weiterer Vertrag {i + 1} in Euro
              <input inputMode="decimal" value={row.capital} onChange={event => updateRow(row.id, { capital: event.target.value })} /></label>
            <label>Planmonate weiterer Vertrag {i + 1}
              <input inputMode="numeric" value={row.months} onChange={event => updateRow(row.id, { months: event.target.value })} /></label>
          </> : <label><span id={`${id}-monthly-${row.id}`}>Monatsbetrag weiterer Vertrag {i + 1} in Euro</span>
            <input aria-labelledby={`${id}-monthly-${row.id}`} aria-describedby={row.basis === "rounded" ? `${id}-precision-${row.id}` : undefined}
              inputMode="decimal" value={row.monthly} onChange={event => updateRow(row.id, { monthly: event.target.value })} />
            {row.basis === "rounded" && <small id={`${id}-precision-${row.id}`}>Nachkommastellen wie im Beleg eingeben, etwa 22, 21,9 oder 21,94.</small>}
          </label>}
          {rows.length > 1 && <button type="button" className="avd-savings-link"
            onClick={() => setRows(prior => prior.filter(item => item.id !== row.id))}>Weiteren Vertrag {i + 1} entfernen</button>}
        </div>)}
        <button type="button" className="avd-savings-link" onClick={() => {
          const row = emptyRelatedPension(nextRow.current++);
          setRows(prior => [...prior, row]);
        }}>Weiteren Vertrag hinzufügen</button>
      </>}
    </div>}
    <p data-testid="payout-small-result">{!newRegime ? "Anwendbares Vertragsregime offen oder Bestandsregime."
      : form === "annuity" && !current.rate ? "Die belegte gleichmäßige Verrentung des gesamten Startkapitals ist offen."
        : !threshold ? "Die maßgebliche Grenze für das Auszahljahr ist offen."
          : !result?.coverageKnown ? "Mehrvertragsprüfung offen. Prüfen Sie die Vertragsreferenzen und vollständigen Bemessungsgrundlagen."
            : result.comparison === null ? "Grenzentscheidung mit gerundeten Monatsbeträgen offen."
              : `${rounded ? "Rund " : ""}${chartMoney(result.cents)} je Monat · ${result.comparison === "equal" ? "genau auf der Grenze"
                : result.comparison === "below" ? "unter der Grenze" : "über der Grenze"} von ${chartMoney(threshold.cents)}${threshold.model ? " (Modell)" : ""}.`}</p>
    <p>{!capitalConfirmed ? "Startkapital aus Modellrechnung oder offen. " : ""}
      {!conditionsMet ? "Vertragsvoraussetzungen noch zu prüfen. " : ""}Eine Abfindung setzt die Zulässigkeit im Einzelfall und eine entsprechende Vereinbarung mit dem Anbieter voraus.</p>
  </>;
}

export function SmallPensionDetails({ product, personId, contractId, payout, capital, months, annuityRate, form, newRegime,
  capitalConfirmed, conditionsMet, comparisonScope, onSettlement }: {
  product: Product; personId: string; contractId: string | null; payout: string; capital: number | null; comparisonScope: string;
  months: number | null; annuityRate: SmallPensionRate | null; form: PaymentForm; newRegime: boolean; capitalConfirmed: boolean; conditionsMet: boolean; onSettlement: (value: SettlementEligibility) => void;
}) {
  const [assumption, setAssumption] = useState("");
  const assumedCents = assumption.trim() ? parseEuroCents(assumption) : null;
  const year = Number(payout.slice(0, 4));
  const threshold = assumption.trim() && assumedCents === null ? null : smallPensionThreshold(year, assumedCents);
  const rate = form === "annuity" ? annuityRate : capital !== null && months ? { capitalCents: capital, months } : null;
  // Only the threshold assumption survives a change of contract or basis within the same year.
  return <details className="avd-payout-details">
    <summary>Kleinbetragsrente prüfen</summary>
    <p>Maßgeblich sind 1,5 % der monatlichen Bezugsgröße im Jahr des Auszahlbeginns und das gesamte Startkapital vor Teilentnahme. Die Grenze wird mit dem ungerundeten Monatsbetrag verglichen. Weitere geförderte Verträge derselben Person bei {product.provider} werden einbezogen.</p>
    {year === 2027 && !assumption && <p>61,95 € als Modellreferenz für 2027, Stand 9. Dezember 2026.</p>}
    {newRegime && payout && <div className="avd-payout-proof">
      <label>Angenommene Monatsgrenze {year} in Euro (optional)<input inputMode="decimal" value={assumption}
        aria-invalid={Boolean(assumption) && assumedCents === null} onChange={event => setAssumption(event.target.value)} /></label>
    </div>}
    <SmallPensionComparison key={comparisonScope} current={{ contractId, personId, provider: product.provider, funded: true, rate }}
      threshold={threshold} newRegime={newRegime} hasDate={Boolean(payout)} form={form} capitalConfirmed={capitalConfirmed}
      conditionsMet={conditionsMet} comparisonScope={comparisonScope} onSettlement={onSettlement} />
    {newRegime && <p>Teilt der Anbieter eine Kleinbetragsrentenabfindung mit, kann der Vertragspartner innerhalb von vier Wochen nach der Mitteilung den Auszahlbeginn auf den 1. Januar des Folgejahres verschieben (§ 1 Abs. 1 Satz 1 Nr. 4 AltZertG).</p>}
  </details>;
}

export function SeparateCostDetails({ start, last, current, save }: {
  start: string; last: string; current: { reference: string; cost: SeparatePayoutCost } | null;
  save: (input: { reference: string; cost: SeparatePayoutCost } | null) => void;
}) {
  const [status, setStatus] = useState("");
  const record = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const get = (name: string) => String(values.get(name) ?? "").trim();
    const month = get("month"), cents = parseEuroCents(get("cost")), reference = get("reference");
    if (cents === null || !reference || month < start || month > last || !values.has("attested")) {
      setStatus("Prüfen Sie Betrag, Fundstelle und Monat des belegten Kostenereignisses.");
      return;
    }
    save({ reference, cost: { documented: true, cents, month, includedInReturn: values.has("included") } });
    setStatus("Belegte Kosten übernommen.");
  };
  return <details className="avd-payout-details">
    <summary>Einmalige Auszahlkosten belegen</summary>
    {current && <p className="avd-note">{chartMoney(current.cost.cents)} · {monthLabel(current.cost.month)} · {current.reference}
      <button type="button" className="avd-savings-link" onClick={() => { save(null); setStatus(""); }}>Kostenbeleg entfernen</button></p>}
    <form className="avd-payout-proof" onSubmit={record}>
      <label>Belegte Auszahlkosten in Euro<input name="cost" inputMode="decimal" required /></label>
      <label>Kostenmonat<input name="month" type="month" min={start} max={last} required /></label>
      <label>Beleg zu den Auszahlkosten<input name="reference" maxLength={140} required /></label>
      <label className="retirement-checkbox"><input type="checkbox" name="included" />Die Kosten sind bereits in der Rendite enthalten.</label>
      <label className="retirement-checkbox"><input type="checkbox" name="attested" required />Ich habe diesen einmaligen Abzug für den gebundenen Vertrag geprüft.</label>
      <button type="submit" className="secondary">Kostenbeleg übernehmen</button>
    </form>
    {status && <p role="status">{status}</p>}
  </details>;
}
