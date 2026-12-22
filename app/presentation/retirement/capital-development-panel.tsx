import type { ModelTaxYear } from "../../domain/retirement/model-tax-origin";
import { useId, useMemo, type CSSProperties, type Ref } from "react";
import { AvdError } from "../../domain/retirement/avd-data";
import { CUSTOMER_RETURN, parseCustomerTotalReturn } from "../../domain/retirement/premium-series";
import type { ChangeCustomerPlan, CustomerPlan } from "./customer-plan-adapter";
import { centsInput, editCustomerCapital, editMonthlyContribution, validBirthYear } from "./customer-plan-adapter";
import { type CapitalTerms, projectCapitalDevelopment } from "./capital-development";
import { ownPaymentIssueText, type BoundFundingEvidence, type SelectedFunding, type timedPaymentBasis } from "./premium-plan-adapter";
import type { TimelineDraft } from "./premium-timeline";
import { parseEuroCents } from "./direct-grant-adapter";
import { chartMoney, monthLabel, PremiumChart, type ChartSeries } from "./premium-chart";
import { monthIndex } from "../../domain/retirement/premium-calendar";

const percent = (bps: number) => (bps / 100).toLocaleString("de-DE", { maximumFractionDigits: 2 }) + "\u00a0%";
const colors = { opening: "#536580", own: "#1467a0", grants: "#884c82", growth: "#237b71", loss: "#a42d48", balance: "#073566" };
const money = (value: number | null) => value === null ? "Offen" : chartMoney(value);
const issueText = (issue: string) => {
  if (issue.startsWith("OWN_") && issue.endsWith("_OPEN")) return ownPaymentIssueText(issue);
  switch (issue) {
    case "FUNDING_SELECTION_OPEN":
    case "A2_FUNDING_INCOMPLETE": return "Zulagen sind teilweise oder vollständig offen. Das Modell enthält die bereits berechenbaren Beträge.";
    case "balance_out_of_range": return "Der Betrag liegt außerhalb des darstellbaren Bereichs. Bitte Zahlungsbeträge, Laufzeit und Annahmen prüfen.";
    case "OPENING_INVALID": return "Bitte einen nichtnegativen Anfangsbestand mit höchstens zwei Nachkommastellen eingeben.";
    case "INFLATION_OPEN":
    case "PRICE_FACTOR_OUT_OF_RANGE": return "Bitte eine berechenbare Inflation über −100 % mit höchstens zwei Nachkommastellen eingeben.";
    default: return "Bitte Zahlungszuordnung und Förderangaben in A2 prüfen.";
  }
};

type Projection = Extract<ReturnType<typeof projectCapitalDevelopment>, { status: "computed" }>;

function CapitalPlot({ result, birthYear, birthMonth }: { result: Projection; birthYear: string; birthMonth: string }) {
  const { points, scenarios, without, issue, price, otherValue } = result;
  const end = points.at(-1)!;
  const noGrant = without?.at(-1)?.balance ?? null;
  const advantage = noGrant === null || end.balance === null ? null : end.balance - noGrant;
  const parts = [
    { key: "opening", label: "Anfangsbestand", color: colors.opening },
    { key: "own", label: "Eigenbeiträge", color: colors.own },
    { key: "grants", label: issue ? "Berechenbare Zulagen" : "Staatliche Zulagen", color: colors.grants },
    { key: "growth", label: "Wertentwicklung", color: end.growth !== null && end.growth < 0 ? colors.loss : colors.growth },
  ] as const;
  const before = points.map(p => p.opening + p.own + p.grants);
  const balance = points.map(p => p.balance);
  const series: ChartSeries[] = [
    { label: `Hauptszenario · ${percent(result.rate)}`, color: colors.balance, values: balance, primary: true },
    { ...parts[0], values: points.map(p => p.opening), band: { from: points.map(() => 0), to: points.map(p => p.opening) } },
    { ...parts[1], values: points.map(p => p.own), band: { from: points.map(p => p.opening), to: points.map(p => p.opening + p.own) } },
    { ...parts[2], values: points.map(p => p.grants), band: { from: points.map(p => p.opening + p.own), to: before } },
    { ...parts[3], color: "#90cbbc", values: points.map(p => p.growth), band: { from: before, to: balance, side: "positive" } },
    { label: "Wertverlust", color: colors.loss, values: [], band: { from: before, to: balance, side: "negative" }, detail: false },
    ...scenarios.map((scenario, i) => ({ label: percent(scenario.rate), dashed: true, dashPattern: i === 0 ? "4 3" : "10 4",
      color: i === 0 ? "#935020" : "#08706e", values: scenario.points?.map(p => p.balance) ?? [] })),
    ...(without ? [{ label: "Ohne Zulagen", color: "#536275", dashed: true, dashPattern: "2 4",
      endTestId: "capital-without", values: without.map(p => p.balance) }] : []),
  ];
  const ageAt = (month: string, opening: boolean) => {
    if (!birthYear || !validBirthYear(birthYear, points[0].month)) return null;
    const observed = monthIndex(month) - Number(opening);
    const calendarMonth = observed % 12 + 1;
    if (!birthMonth && calendarMonth !== 12) return null;
    const age = Math.floor(observed / 12) - Number(birthYear) - Number(calendarMonth < Number(birthMonth));
    return age >= 0 ? age : null;
  };
  const priceLabel = (basis: NonNullable<Projection["price"]>) =>
    `In Preisen von ${monthLabel(basis.referenceMonth)} · ${percent(basis.inflation.bps)} Inflation p. a.`;
  const hasLoss = points.some(p => p.growth !== null && p.growth < 0);
  return <div className="avd-development-results" data-testid="capital-development-results">
    <div className="avd-development-valuation" aria-live="polite">
      <div className="avd-development-headline">
        <span>{issue ? "Berechenbares Kapital" : "Modelliertes Endkapital"} · {monthLabel(end.month)}</span>
        <strong data-testid="capital-end">{money(end.balance)}</strong>
        <small>{price ? priceLabel(price) : `Nominal · ${percent(result.rate)} Rendite p. a.`}</small>
      </div>
      <div className="avd-development-reference">
        <span>{otherValue.basis === "real" ? "Heutige Kaufkraft" : "Nominalwert"}</span>
        <strong data-testid="capital-other-basis">{money(otherValue.cents)}</strong>
        {otherValue.price && <small>{priceLabel(otherValue.price)}</small>}
      </div>
    </div>
    <PremiumChart title="Kapitalverlauf" months={points.map(p => p.month)} series={series}
      annual={{ axisLabel: price ? "Kapital in € · heutige Kaufkraft" : "Kapital in € · nominal", age: ageAt }} />
    <dl className="avd-development-parts">{parts.map(part => <div key={part.key} style={{ "--avd-part": part.color } as CSSProperties}>
      <dt>{part.label}</dt><dd data-testid={`capital-${part.key}`}>{money(end[part.key])}</dd>
      {part.key === "growth" && hasLoss && <small className="avd-development-loss-key">Schraffur zeigt Wertverlust</small>}
    </div>)}</dl>
    {result.modelOrigin && <details className="avd-development-extra"><summary>Steuerliche Herkunft im Modell</summary>
      <dl className="avd-development-parts">{([["funded","Gefördert"],["unfunded","Ungefördert"],["unknown","Offen"]] as const).map(([key,label]) =>
        <div key={key}><dt>{label}</dt><dd data-testid={"capital-origin-"+key}>{money(result.modelOrigin![key])}</dd></div>)}</dl>
      <p className="avd-note">Einschließlich Wertentwicklung. Bei eindeutiger unmittelbarer Förderberechtigung werden eigene Modellbeiträge bis 1.800 € pro Beitragsjahr anteilig als gefördert angenommen. Unklare Zahlungen und Anfangsbestände bleiben offen. Keine Vertrags- oder Beitragsnachweise.</p>
    </details>}
    {advantage !== null && <div className="avd-development-advantage">
      <span>{issue ? "Berechenbarer Kapitalvorteil" : "Kapitalvorteil"} durch Zulagen inkl. Wertentwicklung</span>
      <strong data-testid="capital-advantage">{money(advantage)}</strong>
    </div>}
    {issue && <p className="avd-open" role="status">{issueText(issue)}</p>}
  </div>;
}

export function CapitalDevelopmentPanel({ headingRef, plan, change, timing, changeTiming, basis, caseId, selection, fundingEvidence,
  fundingOpen, taxYears, terms, changeTerms, paymentIssue, usesDossier, screenAllowed, advisor, editFunding }: {
  headingRef: Ref<HTMLHeadingElement>; plan: CustomerPlan; change: ChangeCustomerPlan; timing: TimelineDraft;
  changeTiming: (draft: TimelineDraft) => void; basis: ReturnType<typeof timedPaymentBasis>; caseId: string;
  selection: SelectedFunding | null; fundingEvidence: BoundFundingEvidence | null; fundingOpen: boolean; taxYears: readonly ModelTaxYear[]; terms: CapitalTerms;
  changeTerms: (terms: CapitalTerms) => void; paymentIssue: string | null; usesDossier: boolean;
  screenAllowed: boolean; advisor: boolean; editFunding: () => void;
}) {
  const id = useId();
  const { capital } = plan;
  const { payments, timeline } = basis;
  const error = payments.status === "invalid_input" ? payments : null;
  const result = useMemo(() => screenAllowed && timeline && payments.status === "valid"
    ? projectCapitalDevelopment(plan, caseId, terms, timeline, selection, fundingEvidence, fundingOpen, new Date().toISOString(), taxYears) : null,
  [screenAllowed, plan, caseId, terms, timeline, selection, fundingEvidence, fundingOpen, taxYears, payments]);
  const holdings = timing.mode === "holdings_only", usingAge = timing.mode === "end_age";
  const setField = (key: "monthly" | "end" | "initial" | "oneOff" | "oneOffMonth", value: string) => change(p => {
    const next = { ...p.capital, [key]: value };
    return key === "monthly" ? editMonthlyContribution(p, next) : editCustomerCapital(p, next);
  });
  const monthly = payments.status === "valid" ? payments.monthly : parseEuroCents(capital.monthly) ?? 0;
  let rate: number | null = null;
  try { rate = parseCustomerTotalReturn(terms.netReturn); }
  catch (error) { if (!(error instanceof AvdError)) throw error; }
  const problem = result?.status === "O" ? result.reason : null;
  const canUseAge = Boolean(plan.birthYear && validBirthYear(plan.birthYear, capital.start));
  const toggleOneOff = () => change(p => editCustomerCapital(p, { ...p.capital,
    oneOffEnabled: !p.capital.oneOffEnabled, oneOff: p.capital.oneOff || "0", oneOffMonth: p.capital.oneOffMonth || p.capital.start }));
  return <section className="panel avd-development" aria-labelledby={id + "-heading"}>
    <header className="avd-development-header">
      <h1 id={id + "-heading"} ref={headingRef} tabIndex={-1}>Kapitalentwicklung</h1>
      <div className="avd-segment" role="group" aria-label="Wertbasis">
        <button type="button" aria-pressed={terms.valueBasis === "nominal"} onClick={() => changeTerms({ ...terms, valueBasis: "nominal" })}>Nominal</button>
        <button type="button" aria-pressed={terms.valueBasis === "real"} onClick={() => changeTerms({ ...terms, valueBasis: "real" })}>Kaufkraft</button>
      </div>
    </header>
    <div className="avd-development-grid">
      {result?.status === "computed" ? <CapitalPlot result={result} birthYear={plan.birthYear}
        birthMonth={timing.birthMonthAssumed ? "" : timing.birthMonth} /> : <div className="avd-development-empty" role="status">
        <strong>Endkapital offen</strong>
        <p>{!screenAllowed ? "Die Anzeige der Berechnung ist hier gesperrt." : rate === null ? "Bitte eine Rendite von −10 bis 15 % mit höchstens zwei Nachkommastellen eingeben."
          : paymentIssue ? ownPaymentIssueText(paymentIssue) : error?.message ?? (problem ? issueText(problem) : "Bitte den Sparplan prüfen.")}</p>
      </div>}
      <aside className="avd-development-controls" aria-label="Sparplan und Annahmen">
        <h2>Sparplan und Annahmen</h2>
        {!holdings && <div className="avd-development-slider">
          <label htmlFor={id + "-monthly"}>Monatsrate in Euro</label>
          <input id={id + "-monthly"} inputMode="decimal" value={plan.contribution && payments.status === "valid" ? centsInput(monthly) : capital.monthly}
            aria-invalid={error?.field === "monthly"} onChange={e => setField("monthly", e.target.value)} />
          <input type="range" min={0} max={Math.max(57000, monthly)} step={1} value={monthly}
            aria-label="Monatsrate im Kapitalmodell einstellen" aria-valuetext={money(monthly)}
            onKeyDown={e => {
              const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
              if (!direction) return;
              e.preventDefault();
              setField("monthly", centsInput(Math.max(0, Math.min(Math.max(57000, monthly), monthly + 500 * direction))));
            }}
            onChange={e => setField("monthly", centsInput(Number(e.target.value)))} />
          {usesDossier && <small>Für das Kapital gelten aktuell die datierten Vertragszahlungen.</small>}
        </div>}
        <div className="avd-development-slider">
          <label htmlFor={id + "-rate"}>Nettomodellrendite in %</label>
          <input id={id + "-rate"} inputMode="decimal" value={terms.netReturn} aria-invalid={rate === null}
            onChange={e => changeTerms({ ...terms, netReturn: e.target.value })} />
          <input type="range" min={CUSTOMER_RETURN.minBps} max={CUSTOMER_RETURN.maxBps} step={1} value={rate ?? 600}
            aria-label="Nettomodellrendite einstellen" aria-valuetext={rate === null ? "Offen" : percent(rate)}
            onKeyDown={e => {
              const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
              if (!direction) return;
              e.preventDefault();
              const next = Math.min(CUSTOMER_RETURN.maxBps, Math.max(CUSTOMER_RETURN.minBps, (rate ?? 600) + 50 * direction));
              changeTerms({ ...terms, netReturn: String(next / 100).replace(".", ",") });
            }}
            onChange={e => changeTerms({ ...terms, netReturn: String(Number(e.target.value) / 100).replace(".", ",") })} />
          <small>Pro Jahr, nach Produkt- und Anlagekosten, vor Steuern.</small>
        </div>
        {usingAge ? <>
          <label>Spar-Endalter<input inputMode="numeric" value={timing.endAge} aria-invalid={!timeline}
            onChange={e => changeTiming({ ...timing, endAge: e.target.value })} /></label>
          {timeline?.contributions.kind === "regular" && <small>Letzter Sparmonat {monthLabel(timeline.contributions.last)}</small>}
          {!timeline && timing.override && <button className="avd-savings-link" type="button" onClick={() => changeTiming({ ...timing, override: null })}>Abgeleitetes Sparende verwenden</button>}
        </> : holdings ? <label>Kapital bewerten bis Monat<input type="month" value={timing.valuationEnd || capital.end}
            aria-invalid={error?.field === "end"} onChange={e => changeTiming({ ...timing, valuationEnd: e.target.value })} /></label>
          : <label>Letzter Sparmonat<input type="month" value={capital.end} aria-invalid={error?.field === "end"}
              onChange={e => setField("end", e.target.value)} /></label>}
        {canUseAge && !holdings && <button type="button" className="avd-savings-link" onClick={() => changeTiming({
          ...timing, mode: usingAge ? "dated" : "end_age", directEnd: usingAge, birthMonth: timing.birthMonth || "1",
          birthMonthAssumed: !timing.birthMonth || Boolean(timing.birthMonthAssumed), override: null,
        })}>{usingAge ? "Sparmonat direkt festlegen" : "Sparende aus Alter ableiten"}</button>}
        <details open={capital.oneOffEnabled || capital.initial !== "0" || undefined} className="avd-development-extra">
          <summary>Anfangsbestand und Einmalzahlung</summary>
          <label>Anfangsbestand in Euro<input inputMode="decimal" value={capital.initial} aria-invalid={problem === "OPENING_INVALID"}
            onChange={e => setField("initial", e.target.value)} /></label>
          {capital.oneOffEnabled && <>
            <label>Einmalzahlung in Euro<input inputMode="decimal" value={capital.oneOff} aria-invalid={error?.field === "oneOff"}
              onChange={e => setField("oneOff", e.target.value)} /></label>
            <label>Monat der Einmalzahlung<input type="month" value={capital.oneOffMonth} aria-invalid={error?.field === "oneOffMonth"}
              onChange={e => setField("oneOffMonth", e.target.value)} /></label>
          </>}
          <button type="button" className="avd-savings-link" onClick={toggleOneOff}>
            {capital.oneOffEnabled ? "Einmalzahlung entfernen" : "+ Einmalzahlung ergänzen"}
          </button>
        </details>
        {terms.valueBasis === "real" && <label>Inflation in % pro Jahr
          <input inputMode="decimal" value={terms.inflationText ?? String(terms.inflation / 100).replace(".", ",")}
            aria-invalid={problem === "INFLATION_OPEN" || problem === "PRICE_FACTOR_OUT_OF_RANGE"}
            onChange={e => changeTerms({ ...terms, inflationText: e.target.value })} />
        </label>}
        <div className="avd-development-options">
          <label className="retirement-checkbox"><input type="checkbox" checked={terms.scenarios}
            onChange={e => changeTerms({ ...terms, scenarios: e.target.checked })} />Renditespanne von ±3 Prozentpunkten</label>
          <label className="retirement-checkbox"><input type="checkbox" checked={terms.compareWithout}
            onChange={e => changeTerms({ ...terms, compareWithout: e.target.checked })} />Vergleich ohne Zulagen</label>
        </div>
        {(advisor || error || paymentIssue || (result?.status === "computed" && result.issue)) &&
          <button type="button" className="avd-savings-link" onClick={editFunding}>{advisor ? "Zahlungen und Förderung in A2 prüfen" : "Zum Sparplan in A2"}</button>}
      </aside>
    </div>
  </section>;
}
