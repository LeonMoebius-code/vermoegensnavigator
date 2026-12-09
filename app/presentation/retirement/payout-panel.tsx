import { useId, useMemo, useState, type Dispatch, type FormEvent, type Ref, type SetStateAction } from "react";
import { jsonHash } from "../../domain/case/recovery-hash";
import { requireAvd } from "../../domain/retirement/avd-data";
import { euros, outputCents } from "../../domain/retirement/model-decimal";
import { calculateNeutralPayout } from "../../domain/retirement/neutral-payout";
import { modelIssue, open } from "../../domain/retirement/premium-contract";
import { deflatorFor } from "../../domain/retirement/premium-price";
import { parseCustomerTotalReturn } from "../../domain/retirement/premium-series";
import type { CapitalTerms } from "./capital-development";
import type { CustomerPlan } from "./customer-plan-adapter";
import { chartMoney, monthLabel, PremiumChart } from "./premium-chart";
import { ownPaymentIssueText, type timedPaymentBasis, type BoundFundingEvidence, type SelectedFunding } from "./premium-plan-adapter";
import type { TimelineDraft } from "./premium-timeline";
import { confirmPayoutProof, currentPayoutProofs, payoutCalendar, payoutPrice, payoutSources, projectPayoutBasis,
  recordPayoutProof, type PayoutProof, type PayoutProofs, type PayoutSource } from "./payout-basis";
import type { StressSettings } from "./stress-development";

export type PayoutSettings = {
  source: PayoutSource;
  endAge: string;
  rate: string;
  lump: string;
  valueBasis: CapitalTerms["valueBasis"] | null;
};
export const DEFAULT_PAYOUT: PayoutSettings = { source: "main", endAge: "90", rate: "3,00", lump: "0", valueBasis: null };

const euroInteger = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
function sumMoney(cents: bigint) {
  return euroInteger.formatToParts(cents / 100n).map(part => part.type === "fraction"
    ? String(cents % 100n).padStart(2, "0") : part.value).join("");
}
const pct = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
const ageLabel = (age: number) => `${age} Jahre`;

function notice(reason: string | null) {
  if (reason?.startsWith("OWN_") && reason.endsWith("_OPEN")) return ownPaymentIssueText(reason);
  switch (reason) {
    case "PAYOUT_LUMP_INVALID": return "Geben Sie für das Teilkapital 0 bis 30 % ein.";
    case "TOTAL_RETURN_INVALID": case "TOTAL_RETURN_RANGE":
      return "Geben Sie für die Auszahlungsphase eine Rendite von −10 bis 15 % mit bis zu zwei Nachkommastellen ein.";
    case "PAYOUT_DURATION_INVALID": return "Das Auszahlende muss nach dem Start liegen. Der Modellzeitraum umfasst höchstens 1.200 Monate.";
    case "PAYOUT_START_INVALID": case "INVALID_MONTH": case "PAYOUT_AGE_INVALID":
      return "Prüfen Sie den Auszahlbeginn. Der erste Auszahlungsmonat muss nach dem letzten Sparmonat liegen.";
    case "PAYOUT_PROOF_OPEN": return "Das bestätigte Startkapital ist für diesen Fall und Stichtag offen.";
    case "PAYOUT_SOURCE_OPEN": case "INVALID_STRESS_EVENT": case "STRESS_LOSS_INVALID":
      return "Die gewählte Kapitalquelle ist mit den aktuellen Einstellungen offen. Prüfen Sie die Annahmen in A4.";
    case "PAYOUT_PRICE_OPEN": case "PRICE_FACTOR_OUT_OF_RANGE":
      return "Die Kaufkraft ist mit dieser Preisbasis offen. Prüfen Sie in A4 die Inflation oder wählen Sie Nominal.";
    case "PAYOUT_SCREEN_BLOCKED": return "Die Anzeige der Berechnung ist hier gesperrt.";
    case "balance_out_of_range": return "Ein Betrag liegt außerhalb des darstellbaren Modellbereichs.";
    default: return "Bitte prüfen Sie Zahlungen, Förderzuordnung und Modellannahmen in A2 und A4.";
  }
}

function PayoutChart({ result, convert, calendar, basisLabel }: {
  result: ReturnType<typeof calculateNeutralPayout>;
  convert: (cents: number, month: string) => number;
  calendar: ReturnType<typeof payoutCalendar>; basisLabel: string;
}) {
  const [selected, inspect] = useState<number | null>(null);
  const months = [calendar.valuationEnd, ...result.rows.map(row => row.month)];
  return <div className="avd-linked-plots avd-payout-plot">
    <PremiumChart title="Verbleibendes Kapital" months={months} selected={selected} inspect={inspect}
      monthly={{ axisLabel: basisLabel, openingLabel: "Planstart",
        age: month => calendar.age(month === calendar.valuationEnd ? calendar.payout : month) }}
      series={[
        { label: "Restkapital", color: "#126b83", primary: true,
          values: [convert(result.planStartCents, calendar.payout), ...result.rows.map(row => convert(row.balanceCents, row.month))] },
        { label: "Auszahlung im Monat", color: "#126b83", tooltipOnly: true,
          values: [null, ...result.rows.map(row => convert(row.paidCents, row.month))] },
      ]} />
  </div>;
}

function ProofForm({ payout, binding, contractId, save, changeContract }: {
  payout: string; binding: string; contractId: string | null; save: (proof: PayoutProof) => void;
  changeContract: (() => void) | null;
}) {
  const id = useId();
  const [kind, setKind] = useState<PayoutProof["kind"]>("confirmed");
  const [status, setStatus] = useState("");
  const [contractDraft, setContractDraft] = useState("");
  const record = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const get = (name: string) => String(values.get(name) ?? "");
    const proof = confirmPayoutProof({ kind, payout, month: get("month"), amount: get("amount"),
      reference: get("reference"), contractId: get("contract"), attested: values.has("attested"),
      funded: get("funded"), unfunded: get("unfunded") }, binding, contractId);
    if (!proof) {
      setStatus(contractId !== null && get("contract").trim() !== contractId
        ? "Der Beleg muss zum gebundenen Vertrag gehören."
        : "Prüfen Sie Betrag, Bezugsmonat und Belegzuordnung. Belegte Teilbeträge dürfen zusammen höchstens dem Gesamtbetrag entsprechen.");
      return;
    }
    save(proof);
    form.reset();
    setContractDraft("");
    setStatus("Belegwert für den aktuellen Fall und Stichtag übernommen.");
  };
  return <details className="avd-payout-details">
    <summary>Vertrags- oder Angebotswert belegen</summary>
    {binding ? <form className="avd-payout-proof" onSubmit={record}>
      <label><span id={id + "-kind"}>Wertart</span><select aria-labelledby={id + "-kind"} value={kind} onChange={event => setKind(event.target.value === "minimum" ? "minimum" : "confirmed")}>
        <option value="confirmed">Bestätigtes Startkapital</option><option value="minimum">Belegte Mindestleistung</option>
      </select></label>
      <label>Betrag in Euro<input name="amount" inputMode="decimal" required /></label>
      <label>Bezugsmonat<input type="month" name="month" required /></label>
      <label>Vertragsreferenz<input name="contract" value={contractId ?? contractDraft} readOnly={contractId !== null}
        onChange={event => setContractDraft(event.target.value)} maxLength={100} required /></label>
      {changeContract && <button type="button" className="secondary" onClick={event => {
        changeContract();
        event.currentTarget.form?.reset();
        setContractDraft("");
        setStatus("Erfassen Sie die Belege für den neuen Vertrag.");
      }}>Vertrag wechseln und Belegwerte entfernen</button>}
      <label>Belegreferenz<input name="reference" maxLength={140} required /></label>
      {kind === "confirmed" && <details>
        <summary>Belegte Kapitalanteile (optional)</summary>
        <label>Gefördertes Kapital in Euro<input name="funded" inputMode="decimal" /></label>
        <label>Ungefördertes Kapital in Euro<input name="unfunded" inputMode="decimal" /></label>
      </details>}
      <label className="retirement-checkbox"><input type="checkbox" name="attested" required />
        Ich habe den Beleg für die Person, den Vertrag und den Auszahlbeginn geprüft.</label>
      <button type="submit" className="secondary">Belegwert übernehmen</button>
    </form> : <p className="avd-note">Für einen Belegwert brauchen Sie einen ausdrücklich angegebenen Auszahlbeginn und eine geklärte Vertragsgrundlage.</p>}
    {status && <p role="status">{status}</p>}
  </details>;
}

export function PayoutPanel({ headingRef, plan, basis, timing, setPayout, settings, change, terms, stressSettings, selection,
  caseId, caseRevision, fundingEvidence, fundingOpen, screenAllowed, existingContract, previewBlocked, multipleContracts,
  advisor, proofs, changeProofs, editCapital, editStress }: {
  headingRef: Ref<HTMLHeadingElement>; plan: CustomerPlan; basis: ReturnType<typeof timedPaymentBasis>; timing: TimelineDraft;
  setPayout: (month: string) => void; settings: PayoutSettings; change: (settings: PayoutSettings) => void; terms: CapitalTerms;
  stressSettings: StressSettings; selection: SelectedFunding | null; caseId: string; caseRevision: string;
  fundingEvidence: BoundFundingEvidence | null; fundingOpen: boolean; screenAllowed: boolean; existingContract: boolean;
  previewBlocked: boolean; multipleContracts: boolean; advisor: boolean; proofs: PayoutProofs | null;
  changeProofs: Dispatch<SetStateAction<PayoutProofs | null>>;
  editCapital: () => void; editStress: () => void;
}) {
  const id = useId();
  const valueBasis = settings.valueBasis ?? terms.valueBasis;
  const source = settings.source;
  const usesStress = source === "reference" || source === "stress" || source === "alternateReference" || source === "alternateStress";
  const update = <K extends keyof PayoutSettings>(key: K, value: PayoutSettings[K]) => change({ ...settings, [key]: value });
  const calendarResult = useMemo(() => {
    if (!basis.timeline) return null;
    try { return { status: "computed" as const, value: payoutCalendar(basis.timeline, timing, plan.birthYear) }; }
    catch (error) { return modelIssue(error); }
  }, [basis.timeline, timing, plan.birthYear]);
  const calendar = calendarResult?.status === "computed" ? calendarResult.value : null;
  const people = new Set(fundingEvidence?.data.people.map(person => person.personId));
  const contracts = new Set([...fundingEvidence?.data.documentedYears.keys() ?? []].map(key => (JSON.parse(key) as [string, number])[0]));
  const contractId = [...contracts][0] ?? null;
  const personId = [...people][0] ?? caseId;
  const binding = screenAllowed && !previewBlocked && !multipleContracts && people.size <= 1 && contracts.size <= 1
    && basis.payments.status === "valid" && calendar && !calendar.assumedDate
    ? jsonHash([caseId, caseRevision, personId, contractId, plan.evidence.regime, calendar.payout]) : "";
  const proofScope = { binding, contractId, payout: calendar?.payout ?? "" };
  const currentProofs = currentPayoutProofs(proofs, proofScope);
  const minimum = currentProofs?.minimum ?? null;
  const confirmed = currentProofs?.confirmed ?? null;
  const now = useMemo(() => new Date().toISOString(), [caseId, caseRevision, terms]);
  const modelSource = source === "confirmed" ? "main" : source;
  const projection = useMemo(() => screenAllowed && basis.timeline && calendar && basis.payments.status === "valid" && !previewBlocked
    ? projectPayoutBasis({ plan, caseId, caseRevision, terms, timeline: basis.timeline, calendar, selection, fundingEvidence,
      fundingOpen, stressSettings, existingContract, now, source: modelSource }) : null,
  [screenAllowed, basis, calendar, previewBlocked, plan, caseId, caseRevision, terms, selection, fundingEvidence, fundingOpen,
    stressSettings, existingContract, now, modelSource]);
  const model = projection?.status === "computed" ? projection : null;
  const capital = source === "confirmed" ? confirmed?.cents ?? null : model?.nominalCents ?? null;
  const taxCapital = source === "confirmed" ? confirmed?.taxCapital : model?.provenance.taxCapital;
  const parsed = useMemo(() => {
    try {
      const rateBps = parseCustomerTotalReturn(settings.rate.trim().replace(/^−/, "-"));
      requireAvd(/^-?\d{1,2}(?:[.,]\d{1,2})?$/.test(settings.lump), "PAYOUT_LUMP_INVALID", "lump");
      const lumpBps = Math.round(Number(settings.lump.replace(",", ".")) * 100);
      requireAvd(lumpBps >= 0 && lumpBps <= 3000, "PAYOUT_LUMP_INVALID", "lump");
      return { status: "computed" as const, rateBps, lumpBps };
    } catch (error) { return modelIssue(error); }
  }, [settings.rate, settings.lump]);
  const startingAge = calendar?.age(calendar.payout) ?? null;
  const endAge = /^\d{1,4}$/.test(settings.endAge) ? Number(settings.endAge) : null;
  const durationIssue = calendar && (endAge === null || startingAge === null || endAge <= startingAge || endAge > startingAge + 100);
  const display = useMemo(() => {
    if (!screenAllowed || !calendar || capital === null || parsed.status !== "computed" || endAge === null || durationIssue) return null;
    try {
      const result = calculateNeutralPayout(capital, calendar.payout, calendar.endAtAge(endAge), parsed.rateBps, parsed.lumpBps);
      let price = null;
      if (valueBasis === "real") {
        try { price = model?.price ?? payoutPrice(terms, now); }
        catch (error) { modelIssue(error); return open("PAYOUT_PRICE_OPEN", "price"); }
      }
      const deflate = price ? deflatorFor(price) : null;
      const convert = (cents: number, month: string) => deflate ? outputCents(deflate(euros(cents), month), month) : cents;
      // Validate every projected display value before formatting or rendering a chart.
      convert(capital, calendar.payout);
      for (const row of result.rows) {
        convert(row.balanceCents, row.month);
        convert(row.paidCents, row.month);
      }
      return { status: "computed" as const, result, price, convert };
    } catch (error) { return modelIssue(error); }
  }, [screenAllowed, calendar, capital, parsed, endAge, durationIssue, valueBasis, terms, now, model?.price]);
  const result = display?.status === "computed" ? display.result : null;
  const problem = !screenAllowed ? "PAYOUT_SCREEN_BLOCKED"
    : calendarResult?.status === "O" ? calendarResult.reason
      : capital === null ? source === "confirmed" ? "PAYOUT_PROOF_OPEN" : projection?.status === "O" ? projection.reason : null
        : parsed.status === "O" ? parsed.reason : durationIssue ? "PAYOUT_DURATION_INVALID" : display?.status === "O" ? display.reason : null;
  const optionVisible = (value: PayoutSource) => value === source || value === "main" || value === "reference" || value === "stress"
    || value === "lower" && terms.scenarios || value === "higher" && terms.scenarios || value === "without" && terms.compareWithout
    || (value === "alternateReference" || value === "alternateStress") && stressSettings.compare || value === "confirmed" && Boolean(confirmed);
  const caption = display?.status === "computed" && display.price
    ? `In Preisen von ${monthLabel(display.price.referenceMonth)} · ${pct.format(display.price.inflation.bps / 100)} % Inflation p. a.`
    : "Nominale Beträge zum jeweiligen Zeitpunkt";
  const firstRate = result && calendar && display?.status === "computed"
    ? chartMoney(valueBasis === "real" ? display.convert(result.rows[0].paidCents, calendar.payout) : result.rateCents) : null;
  const lastMonth = result?.rows.at(-1)?.month;
  const fundsOpen = source !== "confirmed" && model?.provenance.fundingOpen;
  const proofValue = (kind: PayoutProof["kind"], current: PayoutProof | null) => current && screenAllowed
    ? <>{chartMoney(current.cents)} · {monthLabel(current.month)}{advisor && <>
      <small>Vertrag {current.contractId} · {current.evidence.source}</small>
      <button type="button" className="avd-savings-link" onClick={() => changeProofs(prior => {
        const active = currentPayoutProofs(prior, proofScope);
        return active && active[kind] === current ? { ...active, [kind]: undefined } : prior;
      })}>Belegwert entfernen</button>
    </>}</> : proofs?.[kind] && screenAllowed ? "Erneut für den aktuellen Fall und Stichtag prüfen" : "Offen";

  return <section className="panel avd-development avd-payout" aria-labelledby={id}>
    <header className="avd-development-header">
      <div><h1 ref={headingRef} id={id} tabIndex={-1}>Ihr Auszahlplan</h1>
        <p className="retirement-session-note">Vorschau · Nur synthetische Eingaben · Keine Speicherung</p></div>
      <div className="avd-segment" role="group" aria-label="Wertbasis">
        <button type="button" aria-pressed={valueBasis === "nominal"} onClick={() => update("valueBasis", "nominal")}>Nominal</button>
        <button type="button" aria-pressed={valueBasis === "real"} onClick={() => update("valueBasis", "real")}>Kaufkraft</button>
      </div>
    </header>
    <div className="avd-development-grid avd-payout-grid">
      <div className="avd-payout-main">
        {result && calendar && lastMonth && display?.status === "computed" ? <>
          <div className="avd-payout-result">
            <div className="avd-payout-hero" aria-live="polite">
              <span>{valueBasis === "real" ? "Erste Monatszahlung in Kaufkraft" : "Monatliche Modellrate"} vor Steuern</span>
              <strong data-testid="payout-rate">{firstRate}</strong>
              <small>{fundsOpen ? "Modellrate auf Basis der berechenbaren Zahlungen · Zulagen offen" : source === "confirmed" ? "Neutrale Projektion aus bestätigtem Kapital" : "Neutrale Projektion aus Modellkapital"}</small>
            </div>
            <dl className="avd-payout-metrics">
              <div><dt>Auszahlbeginn</dt><dd>{monthLabel(calendar.payout)} · {ageLabel(startingAge!)}</dd>
                <small>{calendar.assumedDate ? "Modelltermin nach dem Spar- oder Bewertungsende" : "Gewählter Modelltermin"}{calendar.assumedAge ? " · Alter geschätzt" : ""}</small></div>
              <div><dt>Letzter Planmonat</dt><dd>{monthLabel(lastMonth)} · {ageLabel(calendar.age(lastMonth))}</dd>
                <small>{result.rows.length} Monate bis zum {endAge}. Geburtstag</small></div>
              {result.lumpCents > 0 && <div><dt>Einmalige Auszahlung</dt><dd data-testid="payout-lump">{chartMoney(display.convert(result.lumpCents, calendar.payout))}</dd></div>}
              <div><dt>Kapital für Monatszahlungen</dt><dd data-testid="payout-start-capital">{chartMoney(display.convert(result.planStartCents, calendar.payout))}</dd></div>
            </dl>
          </div>
          <PayoutChart key={`${calendar.payout}:${lastMonth}:${source}`} result={result} calendar={calendar} convert={display.convert} basisLabel={caption} />
          <p className="avd-note avd-payout-total"><span>Nominale Auszahlungen insgesamt{result.lumpCents > 0 ? " einschließlich Teilkapital" : ""}</span>
            <b data-testid="payout-total">{sumMoney(result.totalCents)}</b></p>
        </> : <div className="avd-development-empty" role="status">
          <strong>Monatliche Auszahlung offen</strong><p>{!problem && basis.issue ? basis.issue : notice(problem)}</p>
        </div>}
        {screenAllowed && <details className="avd-payout-details">
          <summary>Kapitalherkunft und Belegstatus</summary>
          <dl className="avd-payout-evidence">
            <div><dt>Nominales Modellkapital</dt><dd data-testid="payout-model-capital">{model ? chartMoney(model.nominalCents) : "Offen"}
              {calendar && <small>Stand {monthLabel(calendar.valuationEnd)}{calendar.savingsEnd ? ` · Sparende ${monthLabel(calendar.savingsEnd)}` : ""}</small>}
              {model && <small>{payoutSources.find(([value]) => value === modelSource)?.[1]} · {model.assumptions}</small>}
              {model && <small>{model.provenance.perspective === "OHNE_ZULAGEN" ? "Ohne angesetzte Zulagen"
                : model.provenance.perspective === "NUR_BELEGTE_HISTORIE" ? "Belegte Förderbuchungen"
                  : "Mit belegter oder modellierter Förderung"}{model.provenance.fundingOpen ? " · Förderstand teilweise offen" : ""}</small>}
            </dd></div>
            <div><dt>Belegte Mindestleistung</dt><dd>{proofValue("minimum", minimum)}</dd></div>
            <div><dt>Bestätigtes Startkapital</dt><dd>{proofValue("confirmed", confirmed)}</dd></div>
          </dl>
          <p className="avd-note">{taxCapital?.some(part => part.kind === "unknown" && part.cents === 0)
            ? "Kapitalherkunft im gewählten Pfad zugeordnet. Die steuerlichen Beitragsgrundlagen bleiben gesondert zu prüfen."
            : "Steuerliche Herkunft teilweise oder vollständig offen. Die Bruttoauszahlung ist davon unabhängig."}</p>
          {taxCapital?.some(part => part.kind !== "unknown" && part.cents !== null) && <dl className="avd-payout-evidence">
            {taxCapital.map(part => <div key={part.kind}>
              <dt>{part.kind === "funded" ? source === "confirmed" ? "Geförderter Kapitalanteil laut Beleg" : "Kapital aus zugeordneten Zulagen"
                : part.kind === "unfunded" ? "Ungeförderter Kapitalanteil" : "Kapital mit offener Zuordnung"}</dt>
              <dd>{part.cents === null ? "Offen" : chartMoney(part.cents)}</dd>
            </div>)}
          </dl>}
        </details>}
        {advisor && screenAllowed && <ProofForm key={binding} payout={proofScope.payout} binding={binding}
          contractId={contractId ?? currentProofs?.contractId ?? null}
          save={proof => changeProofs(prior => recordPayoutProof(prior, proofScope, proof))}
          changeContract={contractId === null && currentProofs
            ? () => changeProofs(prior => prior === currentProofs ? null : prior) : null} />}
      </div>
      <aside className="avd-development-controls avd-payout-controls" aria-label="Auszahlplan einstellen">
        <h2>Auszahlplan einstellen</h2>
        <label><span id={id + "-source"}>Kapitalquelle</span><select aria-labelledby={id + "-source"} value={source} onChange={event => update("source", event.target.value as PayoutSource)}>
          {payoutSources.filter(([value]) => optionVisible(value)).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
        </select></label>
        <button type="button" className="avd-savings-link" onClick={usesStress ? editStress : editCapital}>
          {usesStress ? "Stresstest in A4 öffnen" : "Sparplan in A4 öffnen"}</button>
        <label>Angenommener Auszahlbeginn<input type="month" value={timing.payoutMonth || calendar?.payout || ""}
          aria-invalid={calendarResult?.status === "O"} onChange={event => setPayout(event.target.value)} /></label>
        <label>Auszahlende mit Lebensalter<input inputMode="numeric" value={settings.endAge}
          aria-invalid={Boolean(durationIssue)} onChange={event => update("endAge", event.target.value)} /></label>
        <label><span id={id + "-rate"}>Auszahlungsrendite in % p. a.</span><input inputMode="decimal" value={settings.rate}
          aria-labelledby={id + "-rate"} aria-describedby={id + "-costs"}
          aria-invalid={parsed.status === "O" && parsed.path === "totalReturn"} onChange={event => update("rate", event.target.value)} />
          <small id={id + "-costs"}>Nach Produkt- und Anlagekosten, vor Steuern.</small></label>
        <label>Teilkapital zu Beginn in %<input inputMode="decimal" value={settings.lump}
          aria-invalid={parsed.status === "O" && parsed.path === "lump"} onChange={event => update("lump", event.target.value)} /></label>
        <input type="range" min={0} max={30} step={1} aria-label="Teilkapital einstellen"
          aria-valuetext={parsed.status === "computed" ? `${pct.format(parsed.lumpBps / 100)} %` : "Offen"}
          value={parsed.status === "computed" ? parsed.lumpBps / 100 : 0} onChange={event => update("lump", event.target.value)} />
      </aside>
    </div>
  </section>;
}
