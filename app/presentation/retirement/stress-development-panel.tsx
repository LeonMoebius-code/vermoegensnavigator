import { useId, useMemo, useState, type Ref } from "react";
import { monthIndex } from "../../domain/retirement/premium-calendar";
import { COMFORT_60, COMFORT_100, PRODUCT_IDS, PRODUCT_RETURNS, publicScenarioProduct, withoutLifecycle, type StressProfile } from "../../domain/retirement/stress-profiles";
import type { CapitalTerms } from "./capital-development";
import type { CustomerPlan } from "./customer-plan-adapter";
import { chartMoney, monthLabel, PremiumChart } from "./premium-chart";
import { ownPaymentIssueText, type BoundFundingEvidence, type SelectedFunding, type timedPaymentBasis } from "./premium-plan-adapter";
import { lossBps, projectStress, stressCalendar } from "./stress-development";

type Model = StressProfile["kind"];
type Variant = "default" | "free" | "100" | "60" | "20" | "40";
type Mix = typeof COMFORT_100;
export interface StressSettings {
  readonly model: Model;
  readonly variant: Variant;
  readonly crash: string | null;
  readonly loss: string;
  readonly defensive: string;
  readonly equity: number;
  readonly from: number;
  readonly to: number;
  readonly years: number;
  readonly phase2: number;
  readonly phase3: number;
  readonly fund: Mix;
  readonly secured: number;
  readonly compare: boolean;
}

export const START_STRESS_SETTINGS: StressSettings = {
  model: "equity", variant: "default", crash: null, loss: "-40", defensive: "2,50", equity: 100,
  from: 80, to: 20, years: 10, phase2: 50, phase3: 30, fund: COMFORT_60, secured: 80, compare: false,
};

const products = PRODUCT_IDS.map(id => ({ id, name: publicScenarioProduct(id).name }));
const neutral = [
  ["equity", "100 % Aktien"], ["balanced", "60 % Aktien / 40 % defensiv"],
  ["lifecycle", "Ablaufmanagement"], ["custom", "Freie Aktienquote"],
] as const;
const stressColor = "#a42d48", baseColor = "#073566";
const pct = new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 2 });
const rate = (value: number | null) => value === null ? "Offen" : pct.format(value / 100);
const money = (value: number | null | undefined) => value == null ? "Offen" : chartMoney(value || 0);
const formatMonth = (month: string | null | undefined) => month ? monthLabel(month) : "Offen";

function chosenScenario(s: StressSettings): StressProfile | null {
  const { model, variant, equity, from, to, years, phase2, phase3, fund, secured } = s;
  switch (model) {
    case "equity": case "balanced": return { kind: model };
    case "custom": return { kind: model, equity };
    case "lifecycle": return { kind: model, from, to, years };
    case "basis": return variant === "100" ? { kind: model, before: 100, phase2: 100, phase3: 100 }
      : variant === "free" ? { kind: model, before: equity, phase2, phase3 } : { kind: model, before: equity };
    case "pro": return variant === "free" ? { kind: model, stabilizedEquity: equity } : { kind: model };
    case "garantie": return variant === "default" ? null : { kind: model, equity: variant === "free" ? equity : Number(variant) };
    case "ruv-standard": return { kind: model, equity, caps: variant === "default" };
    case "ruv-individuell": return { kind: model, weights: variant === "free" ? fund : variant === "60" ? COMFORT_60 : COMFORT_100 };
    case "ruv-garantie-80": return { kind: model, weights: variant === "free" ? fund : variant === "60" ? COMFORT_60 : COMFORT_100, securedOpening: secured };
  }
}

const productOptions: Partial<Record<Model, readonly (readonly [Variant, string])[]>> = {
  basis: [["default", "Standard-Lifecycle"], ["100", "Durchgehend 100 % Aktien"], ["free", "Eigene Quoten nach Phase"]],
  pro: [["default", "Ohne Stabilisierung · 100 % Aktien"], ["free", "Stabilisierung als Szenario"]],
  garantie: [["default", "Bitte Szenarioprofil wählen"], ["20", "20 % Aktien als Szenario"], ["40", "40 % Aktien als Szenario"],
    ["60", "60 % Aktien als Szenario"], ["free", "Eigene Aktienquote als Szenario"]],
  "ruv-standard": [["default", "Vereinfachtes Ablaufmanagement"], ["free", "Individuelle konstante Zielquote"]],
  "ruv-individuell": [["default", "Komfortportfolio 100"], ["60", "Komfortportfolio 60"], ["free", "Eigene Anlageklassen"]],
  "ruv-garantie-80": [["default", "Fondsanlage · Komfortportfolio 100"], ["60", "Fondsanlage · Komfortportfolio 60"], ["free", "Fondsanlage · eigene Anlageklassen"]],
};

function modelNote(s: StressSettings) {
  switch (s.model) {
    case "basis": return s.variant === "100" ? "Durchgehende Aktienanlage als individuelle Abweichung."
      : "Bis fünf Jahre vor Auszahlung gilt die Zuflussquote. Danach erfolgt die erste Umschichtung und über 36 Monate die monatliche Anpassung. In den letzten 24 Monaten wird die Schlussquote monatlich wiederhergestellt.";
    case "pro": return s.variant === "free"
      ? "Die gewählte Quote gilt in den letzten zehn Jahren. Das Wertsicherungsziel von 80 % zu Beginn der Stabilisierung zuzüglich weiterer Sparraten ist ein Zielwert. Der Marktwert kann darunter liegen."
      : "Durchgehende Aktienanlage ohne optionale Stabilisierung.";
    case "garantie": return "Die Aktienquote ist eine Szenarioannahme. Union steuert die Aufteilung dynamisch.";
    case "ruv-standard": return s.variant === "free" ? "Frei modellierte Aktien- und Anleihenaufteilung."
      : "Vereinfachtes Stufenmodell mit Obergrenzen von 50 % und 30 % ab fünf bzw. zwei Jahren vor Auszahlung. Die Anfangsquote ist eine Modellannahme.";
    case "ruv-individuell": return "Modell nach Anlageklassen mit jährlicher Anpassung an die gewählten Zielgewichte.";
    case "ruv-garantie-80": return "80 % der Zuflüsse gehen modellhaft ins Sicherungsvermögen und 20 % in die Fondsanlage. Beide Bestände entwickeln sich getrennt. Nur die Fondspositionen werden jährlich umgeschichtet. Tarifliche Beitragskosten und Überschüsse sind im Modell offen.";
    default: return "Produktneutrales Modellbeispiel zur Wirkung eines einmaligen Aktienmarktschocks.";
  }
}

type Projection = Extract<ReturnType<typeof projectStress>, { status: "computed" }>;
type Curve = Projection["base"];
const balanceAt = (curve: Curve, month?: string) => {
  const row = month ? curve.rows.find(item => item.month === month) : curve.rows.at(-1);
  return row?.balance.status === "computed" ? row.balance.cents : null;
};
const eventAt = (curve: Curve, month: string) => curve.rows.find(row => row.month === month)?.portfolio?.event;

function stressIssue(reason: string) {
  if (reason.startsWith("OWN_") && reason.endsWith("_OPEN")) return ownPaymentIssueText(reason);
  if (reason === "INVALID_STRESS_EVENT" || reason === "STRESS_LOSS_INVALID") return "Bitte einen Crashmonat vor Auszahlbeginn und einen Verlust von 0 bis 100 % eingeben.";
  if (reason === "SCENARIO_ALLOCATION_SUM") return "Die gewählten Anlageklassen müssen zusammen 100 % ergeben.";
  if (reason.startsWith("SCENARIO_")) return "Bitte die gewählten Modellquoten und den Zeitraum prüfen.";
  if (reason === "INVALID_MONTH" || reason === "STRESS_PAYOUT_BEFORE_SAVINGS_END" || reason === "INVALID_VALUATION_WINDOW")
    return "Bitte einen gültigen Auszahlbeginn nach dem letzten Sparmonat innerhalb des Modellzeitraums wählen.";
  if (reason === "TOTAL_RETURN_INVALID" || reason === "TOTAL_RETURN_RANGE") return "Bitte die Nettorendite zwischen −10 und 15 % eingeben.";
  if (reason === "EXPOSURE_OPEN") return "Die Aktienexponierung einer relevanten Position ist offen.";
  return "Kapitalverlauf offen. Bitte Zahlungsplan und Modellannahmen prüfen.";
}

function StressResults({ result, savingsEnd, moveCrash, birthYear, birthMonth }: { result: Projection; savingsEnd: string | null;
  moveCrash: (month: string) => void; birthYear: string; birthMonth: string }) {
  const { base, stressed, month, stress, compare, payout, endDifferenceCents } = result;
  const [selected, inspect] = useState<number | null>(null);
  const event = eventAt(stressed, month);
  const eventIssue = stressed.rows.find(row => row.month === month)?.balance;
  const months = base.rows.map(row => row.month);
  const age = (value: string) => {
    if (!/^\d{4}$/.test(birthYear) || !birthMonth && !value.endsWith("-12")) return null;
    const years = Number(value.slice(0, 4)) - Number(birthYear) - Number(Number(value.slice(5)) < Number(birthMonth));
    return years < 0 ? null : years;
  };
  const displayEnd = (curve: Curve) => curve.end.status === "computed" ? curve.end.cents : null;
  const amount = (curve: Curve) => curve.rows.map(row => row.balance.status === "computed" ? row.balance.cents : null);
  const equity = (curve: Curve) => curve.rows.map(row => row.portfolio?.equityShare ?? null);
  const altCurve = compare?.stress.status === "computed" ? compare.stress.value : null;
  const altEvent = altCurve && eventAt(altCurve, month);
  const eventAge = age(month);
  return <div className="avd-stress-results">
    <dl className="avd-stress-kpis" aria-label="Kapital bei Auszahlbeginn">
      <div><dt>Ohne Crash</dt><dd data-testid="stress-end-base">{money(displayEnd(base))}</dd></div>
      <div><dt>Mit Crash</dt><dd data-testid="stress-end-impact">{money(displayEnd(stressed))}</dd></div>
      <div><dt>Kapitaldifferenz</dt><dd data-testid="stress-end-difference">{money(endDifferenceCents === null ? null : -endDifferenceCents)}</dd></div>
    </dl>
    <p className="avd-note">Modellkapital vor Auszahlung {formatMonth(payout)}
      {savingsEnd ? ` · Letzter Sparmonat ${formatMonth(savingsEnd)}` : " · Bestandsprojektion"}
      {result.opening ? ` · Anfangsbestand ${money(result.opening)}` : ""}</p>
    <section className="avd-stress-impact" aria-label="Unmittelbare Wirkung">
      <div className="avd-stress-kicker">Wirkung im {formatMonth(month)}{eventAge !== null && ` · ${eventAge} Jahre`}</div>
      <dl className="avd-effect-chain" aria-label="Wirkungskette des Stressereignisses">
        <div><dt>Aktienmarkt</dt><dd>{rate(-stress.lossBps / 100)}</dd></div><span aria-hidden="true">×</span>
        <div><dt>Tatsächliche Aktienquote</dt><dd data-testid="stress-equity-before">{rate(event?.beforeEquity ?? null)}</dd></div><span aria-hidden="true">=</span>
        <div><dt>Verlust des Gesamtvermögens</dt><dd>{rate(event?.lossShare == null ? null : -event.lossShare)}</dd></div>
      </dl>
      <dl className="avd-stress-kpis avd-stress-cash">
        <div><dt>Direkt vorher</dt><dd data-testid="stress-before">{money(event?.beforeCents)}</dd></div>
        <div><dt>Sofortverlust</dt><dd data-testid="stress-loss">{money(event ? -event.lossCents : null)}</dd></div>
        <div><dt>Direkt danach</dt><dd data-testid="stress-after">{money(event?.afterCents)}</dd></div>
      </dl>
      <p className="avd-note">Aktienquote nach dem Crash {rate(event?.afterEquity ?? null)} · Monatsendbestand {money(balanceAt(stressed, month))} · Aktienquote am Monatsende {rate(stressed.rows.find(row => row.month === month)?.portfolio?.equityShare ?? null)}</p>
      {eventIssue?.status === "O" && <p className="avd-open" role="status">{stressIssue(eventIssue.reason)}</p>}
    </section>
    <div className="avd-linked-plots avd-stress-plots">
      <PremiumChart title="Kapital mit und ohne Crash" months={months} selected={selected} inspect={inspect}
        monthly={{ axisLabel: stressed.price ? `Kaufkraft · Preise von ${monthLabel(stressed.price.referenceMonth)}` : "Kapital in Euro", age }}
        eventMonth={month} moveEvent={moveCrash} series={[
          { label: "Ohne Crash", color: baseColor, values: amount(base), dashed: true },
          { label: "Mit Crash", color: stressColor, values: amount(stressed), primary: true,
            jump: event ? { month, before: event.beforeCents, after: event.afterCents } : undefined },
        ]} />
      <PremiumChart title="Tatsächliche Aktienquote am Monatsende" months={months} selected={selected} inspect={inspect}
        compact isPercent monthly={{ axisLabel: "Anteil am modellierten Vermögen", age }} eventMonth={month} series={[
          { label: "Ohne Crash", color: baseColor, values: equity(base), dashed: true },
          { label: "Mit Crash", color: stressColor, values: equity(stressed), primary: true },
        ]} />
    </div>
    {result.guarantee && <p className="avd-note avd-stress-guarantee"><strong>Beitragsgarantie bei Auszahlbeginn {formatMonth(payout)}</strong><br />
      {pct.format(result.guarantee.rate)} der maßgeblichen Einzahlungen und Zulagen
      {result.guarantee.cents === null ? " · Betrag offen, soweit die Garantiebasis unvollständig ist." : ` · modellhafte Bezugsgröße ${money(result.guarantee.cents)}.`}
      {" "}Die vereinfachte Marktwertrechnung und der garantierte Betrag verwenden unterschiedliche Grundlagen.</p>}
    {compare && <div className="avd-table-scroll"><table className="avd-stress-compare">
      <caption>Ablaufmanagement im Vergleich</caption>
      <thead><tr><th scope="col">Modell</th><th scope="col">Sofortverlust</th><th scope="col">Kapital mit Crash</th><th scope="col">Differenz zur eigenen Referenz</th></tr></thead>
      <tbody><tr><th scope="row">Mit</th><td>{money(event ? -event.lossCents : null)}</td><td>{money(displayEnd(stressed))}</td>
        <td>{money(endDifferenceCents === null ? null : -endDifferenceCents)}</td></tr>
      <tr><th scope="row">Ohne</th><td>{money(altEvent ? -altEvent.lossCents : null)}</td>
        <td>{money(altCurve ? displayEnd(altCurve) : null)}</td><td>{money(compare.endDifferenceCents === null ? null : -compare.endDifferenceCents)}</td></tr></tbody>
    </table></div>}
    {result.fundingIssue && <p className="avd-note" role="status">Die Förderung ist teilweise oder vollständig offen. Die Grafik enthält die bereits berechenbaren Zahlungen.</p>}
  </div>;
}

export function StressDevelopmentPanel({ settings, change, terms, changeTerms, headingRef, basis, plan, caseId, selection, fundingEvidence,
  fundingOpen, existingContract, screenAllowed, selectedProducts, payout, setPayout, birthMonth, editPlan, legacy }: {
  settings: StressSettings; change: (settings: StressSettings) => void; terms: CapitalTerms; changeTerms: (terms: CapitalTerms) => void;
  headingRef: Ref<HTMLHeadingElement>; basis: ReturnType<typeof timedPaymentBasis>; plan: CustomerPlan; caseId: string;
  selection: SelectedFunding | null; fundingEvidence: BoundFundingEvidence | null; fundingOpen: boolean; existingContract: boolean;
  screenAllowed: boolean; selectedProducts: readonly string[]; payout: string; setPayout: (month: string) => void; birthMonth: string;
  editPlan: () => void; legacy?: () => void;
}) {
  const id = useId();
  const { model, variant } = settings;
  const modelOptions = productOptions[model];
  const scenario = useMemo(() => chosenScenario(settings), [settings]);
  const calendar = useMemo(() => {
    if (!basis.timeline) return null;
    try { return stressCalendar(basis.timeline, payout); }
    catch { return null; }
  }, [basis.timeline, payout]);
  const result = useMemo(() => screenAllowed && basis.timeline && basis.payments.status === "valid" && scenario
    ? projectStress({ plan, caseId, terms, timeline: basis.timeline, explicitPayout: payout, selection, fundingEvidence, fundingOpen,
      existingContract, scenario, defensiveReturn: settings.defensive, crashMonth: settings.crash, marketLoss: settings.loss,
      compare: settings.compare, now: new Date().toISOString() }) : null,
  [screenAllowed, basis, scenario, plan, caseId, terms, payout, selection, fundingEvidence, fundingOpen, existingContract, settings]);
  const update = <K extends keyof StressSettings>(key: K, value: StressSettings[K]) => change({ ...settings, [key]: value });
  const month = settings.crash ?? calendar?.defaultMonth ?? "";
  const monthAt = calendar?.months.indexOf(month) ?? -1;
  let crashBps: number | null;
  try { crashBps = lossBps(settings.loss); } catch { crashBps = null; }
  const monthSlider = (value: string) => { if (calendar) update("crash", calendar.months[Number(value)]); };
  const allowEquity = model === "custom" || model === "basis" && variant !== "100" || model === "ruv-standard"
    || (model === "pro" || model === "garantie") && variant === "free";
  const setVariant = (next: Variant) => change({ ...settings, variant: next, compare: false,
    equity: model === "pro" || model === "garantie" ? 50 : settings.equity });
  const numberControl = (key: "equity" | "from" | "to" | "years" | "phase2" | "phase3" | "secured", label: string,
    step = 1, min = 0, max = 100) => <label>{label}<input type="number" step={step} min={min} max={max}
      value={Number.isNaN(settings[key]) ? "" : settings[key]} onChange={event => update(key, event.target.valueAsNumber)} /></label>;
  const orderedProducts = [...products.filter(item => selectedProducts.includes(item.id)), ...products.filter(item => !selectedProducts.includes(item.id))];
  const failure = result?.status === "O" ? stressIssue(result.reason)
    : !screenAllowed ? "Die Anzeige der Berechnung ist hier gesperrt." : !scenario ? "Bitte ein Szenarioprofil wählen."
      : basis.issue ?? (basis.payments.status === "invalid_input" ? basis.payments.message : "Bitte den Sparplan prüfen.");

  return <section className="panel avd-development avd-stress-development" aria-labelledby={id}>
    <header className="avd-development-header">
      <div><h1 ref={headingRef} id={id} tabIndex={-1}>Dynamischer Stresstest</h1>
        <p>Was bedeutet ein Aktienmarktverlust für Ihr Altersvorsorgevermögen?</p></div>
      <div className="avd-segment" role="group" aria-label="Wertbasis">
        <button type="button" aria-pressed={terms.valueBasis === "nominal"} onClick={() => changeTerms({ ...terms, valueBasis: "nominal" })}>Nominal</button>
        <button type="button" aria-pressed={terms.valueBasis === "real"} onClick={() => changeTerms({ ...terms, valueBasis: "real" })}>Kaufkraft</button>
      </div>
    </header>
    <div className="avd-development-grid avd-stress-grid">
      {result?.status === "computed" ? <StressResults key={result.base.rows[0].month + result.payout}
        result={result} savingsEnd={basis.timeline?.contributions.kind === "regular" ? basis.timeline.contributions.last : null}
        birthYear={plan.birthYear} birthMonth={birthMonth} moveCrash={value => update("crash", value)} />
        : <div className="avd-development-empty" role="status"><strong>Stresstest offen</strong><p>{failure}</p></div>}
      <aside className="avd-development-controls avd-stress-settings" aria-label="Stresstest einstellen">
        <h2>Stressannahmen</h2>
        <label>Anlagekonzept im Stresstest<select value={model} onChange={event => {
          const next = event.target.value as Model;
          change({ ...settings, model: next, variant: "default", equity: next === "custom" ? 60 : 100, compare: false });
        }}>
          <optgroup label="Produktneutral">{neutral.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</optgroup>
          <optgroup label="Produktszenarien">{orderedProducts.map(item =>
            <option key={item.id} value={item.id}>{item.name}{selectedProducts.includes(item.id) ? " · aus A3" : ""}</option>)}</optgroup>
        </select></label>
        {modelOptions && <label>Modellvariante<select value={variant} onChange={event => setVariant(event.target.value as Variant)}>
          {modelOptions.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select></label>}
        <label>Crashmonat<input value={month} type="month" min={calendar?.months[0]} max={calendar?.months.at(-1)}
          aria-invalid={Boolean(calendar && monthAt < 0)} onChange={event => update("crash", event.target.value)} /></label>
        {calendar && <input type="range" min={0} max={calendar.months.length - 1} value={Math.max(0, monthAt)}
          aria-label="Crashmonat einstellen" aria-valuetext={formatMonth(month)} onChange={event => monthSlider(event.target.value)} />}
        {monthAt < 0 && calendar && <button type="button" className="secondary" onClick={() => update("crash", null)}>Standardmonat einsetzen</button>}
        <label>Aktienmarktverlust in %<input inputMode="decimal" value={settings.loss} aria-invalid={crashBps === null}
          onChange={event => update("loss", event.target.value)} /></label>
        <input type="range" min={0} max={100} value={crashBps === null ? 40 : crashBps / 100}
          aria-label="Aktienmarktverlust einstellen" aria-valuetext={crashBps === null ? "Offen" : rate(-crashBps / 100)}
          onChange={event => update("loss", String(-Number(event.target.value)))} />
        <div className="avd-stress-presets" role="group" aria-label="Verlustschnellwahl">{[20, 30, 40, 50].map(value =>
          <button type="button" className="secondary" key={value} aria-pressed={crashBps === value * 100}
            onClick={() => update("loss", String(-value))}>{rate(-value)}</button>)}</div>
        {allowEquity && numberControl("equity", model === "pro" ? "Angenommene Aktienquote während Stabilisierung in %" :
          model === "basis" ? "Aktienquote der Zuflüsse vor der Sicherungsphase in %" :
          model === "ruv-standard" && variant === "default" ? "Angenommene Anfangsquote Aktien in %" : "Aktienquote in %",
        model === "basis" ? 5 : 1)}
        {model === "custom" && <input type="range" aria-label="Aktienquote einstellen" min={0} max={100}
          value={Number.isFinite(settings.equity) ? settings.equity : 60}
          onChange={event => update("equity", Number(event.target.value))} />}
        {model === "basis" && variant === "free" && <>
          {numberControl("phase2", "Aktienquote zu Beginn der Sicherungsphase in %", 5)}
          {numberControl("phase3", "Aktienquote in den letzten zwei Jahren in %", 5)}
        </>}
        {model === "lifecycle" && <>
          {numberControl("from", "Aktienquote zu Beginn in %")}{numberControl("to", "Aktienquote am Ende in %")}
          {numberControl("years", "Jahre vor der Auszahlung", 1, 1, 50)}
        </>}
        {variant === "free" && (model === "ruv-individuell" || model === "ruv-garantie-80") &&
          ["Aktien", "Anleihen", "Geldmarkt", "Rohstoffe"].map((label, index) =>
            <label key={label}>{label} in %<input type="number" min={0} max={100} step={1}
              value={Number.isNaN(settings.fund[index]) ? "" : settings.fund[index]} onChange={event => {
                const fund: [number, number, number, number] = [...settings.fund];
                fund[index] = event.target.valueAsNumber;
                update("fund", fund);
              }} /></label>)}
        {scenario && withoutLifecycle(scenario) && <label className="retirement-checkbox"><input type="checkbox" checked={settings.compare}
          onChange={event => update("compare", event.target.checked)} />Ohne Ablaufmanagement vergleichen</label>}
        <details className="avd-development-extra"><summary>Weitere Modellannahmen</summary>
          {modelOptions ? <p>Bruttorenditen p. a. · Aktien {rate(PRODUCT_RETURNS.equity / 100)} · Anleihen {rate(PRODUCT_RETURNS.bond / 100)}
            {(model === "ruv-individuell" || model === "ruv-garantie-80") && ` · Geldmarkt ${rate(PRODUCT_RETURNS.cash / 100)} · Rohstoffe ${rate(PRODUCT_RETURNS.commodity / 100)}`}
            {model === "ruv-garantie-80" && ` · Sicherungsvermögen ${rate(PRODUCT_RETURNS.secured_assets / 100)}`}.
            {result?.status === "computed" && result.costBps !== null && ` Effektivkosten-Arbeitswert ${rate(result.costBps / 100)} p. a.`}</p>
          : <><label>Aktienrendite netto p. a. in %<input inputMode="decimal" value={terms.netReturn}
            onChange={event => changeTerms({ ...terms, netReturn: event.target.value })} /></label>
            {model !== "equity" && <label>Defensive Rendite netto p. a. in %<input inputMode="decimal" value={settings.defensive}
              onChange={event => update("defensive", event.target.value)} /></label>}</>}
          {model === "ruv-garantie-80" && numberControl("secured", "Angenommener Sicherungsanteil im Anfangsbestand in %")}
          {terms.valueBasis === "real" && <label>Inflation p. a. in %<input inputMode="decimal"
            value={terms.inflationText ?? String(terms.inflation / 100).replace(".", ",")}
            onChange={event => changeTerms({ ...terms, inflationText: event.target.value })} /></label>}
        </details>
        <label>Angenommener Auszahlbeginn<input type="month" value={payout || calendar?.dates.payoutStart?.month || ""}
          onChange={event => setPayout(event.target.value)} /></label>
        {!payout && <small>Der Monat nach dem Bewertungsende gilt als Modellannahme.</small>}
        <button type="button" className="avd-savings-link" onClick={editPlan}>Sparplan in A4.1 bearbeiten</button>
        {legacy && <button type="button" className="secondary" onClick={legacy}>Freigegebenes Tarifprofil öffnen</button>}
      </aside>
    </div>
    <p className="avd-note">{modelNote(settings)} Der einmalige Schock wirkt auf Aktien. Danach gelten die gewählten Modellrenditen weiter.</p>
  </section>;
}
