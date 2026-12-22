import type { ModelTaxYear } from "../../domain/retirement/model-tax-origin";
import { useId, useMemo, useState, type ReactNode, type Ref } from "react";
import { monthIndex, shiftMonth } from "../../domain/retirement/premium-calendar";
import { COMFORT_60, COMFORT_100, PRODUCT_IDS, PRODUCT_RETURNS, publicScenarioProduct, withoutLifecycle, type StressProfile } from "../../domain/retirement/stress-profiles";
import type { CapitalTerms } from "./capital-development";
import type { CustomerPlan } from "./customer-plan-adapter";
import { chartMoney, monthLabel, PremiumChart } from "./premium-chart";
import { ownPaymentIssueText, type BoundFundingEvidence, type SelectedFunding, type timedPaymentBasis } from "./premium-plan-adapter";
import { chosenScenario, lossBps, projectStress, stressCalendar, type Model, type StressSettings, type Variant } from "./stress-development";

const products = PRODUCT_IDS.map(id => ({ id, name: publicScenarioProduct(id).name }));
const neutral = [
  ["equity", "100 % Aktien"], ["equity80", "80 % Aktien / 20 % defensiv"], ["balanced", "60 % Aktien / 40 % defensiv"], ["equity40", "40 % Aktien / 60 % defensiv"],
  ["lifecycle", "Ablaufmanagement"], ["custom", "Freie Aktienquote"],
] as const;
const stressColor = "#126b83", baseColor = "#376284";
const wholeEuro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 2 });
const rate = (value: number | null) => value === null ? "Offen" : pct.format((value === 0 || Math.abs(value) < .005 ? 0 : value) / 100);
const readRate = (text: string) => {
  const clean = text.trim().replace(",", ".");
  return clean && Number.isFinite(Number(clean)) ? rate(Number(clean)) : "Offen";
};
const money = (value: number | null | undefined) => value == null ? "Offen" : chartMoney(value || 0);
const formatMonth = (month: string | null | undefined) => month ? monthLabel(month) : "Offen";

const productOptions: Partial<Record<Model, readonly (readonly [Variant, string])[]>> = {
  basis: [["default", "Standard-Ablaufmanagement"], ["100", "Durchgehend 100 % Aktien"], ["free", "Eigene Quoten nach Phase"]],
  pro: [["default", "Ohne Stabilisierung · 100 % Aktien"], ["free", "Stabilisierung als Szenario"]],
  garantie: [["default", "Bitte Szenarioprofil wählen"], ["20", "20 % Aktien als Szenario"], ["40", "40 % Aktien als Szenario"],
    ["60", "60 % Aktien als Szenario"], ["free", "Eigene Aktienquote als Szenario"]],
  "ruv-standard": [["default", "Vereinfachtes Ablaufmanagement"], ["free", "Individuelle konstante Zielquote"]],
  "ruv-individuell": [["default", "Komfortportfolio 100"], ["60", "Komfortportfolio 60"], ["free", "Eigene Anlageklassen"]],
  "ruv-garantie-80": [["default", "Fondsanlage · Komfortportfolio 100"], ["60", "Fondsanlage · Komfortportfolio 60"], ["free", "Fondsanlage · eigene Anlageklassen"]],
};

function modelNote(s: StressSettings) {
  switch (s.model) {
    case "basis": return s.variant === "100" ? "Durchgehende Aktienanlage als individuelle Modellannahme."
      : "Laut Herstellerankündigung setzt der Standardpfad auf aktive Quoniam-ETFs. Im Modell gilt bis fünf Jahre vor Auszahlung die Zuflussquote. Danach erfolgt die erste Umschichtung und über 36 Monate die monatliche Anpassung. In den letzten 24 Monaten wird die Schlussquote monatlich wiederhergestellt.";
    case "pro": return s.variant === "free"
      ? "Laut Herstellerankündigung lässt sich das Wertsicherungsziel in den letzten zehn Jahren an- und ausschalten. Die 80 % sind ein Zielwert. Die gewählte Aktienquote bildet ein Stressszenario ab."
      : "Ohne Stabilisierung investiert Union in den globalen Aktienfonds. Das Szenario setzt durchgehende Aktienexposition an. Die tatsächliche Aktienexposition des Fonds kann von der Fondsquote abweichen.";
    case "garantie": return "Laut Herstellerankündigung prüft Union die Aufteilung börsentäglich je Depot (iCPPI). Im Stressvergleich gilt die gewählte Aktienquote als Szenarioannahme. Die Garantie gilt am Auszahlbeginn für Beiträge und Zulagen.";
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

function StressResults({ result, savingsEnd, scenario, moveCrash, birthYear, birthMonth }: {
  result: Projection; savingsEnd: string | null; scenario: StressProfile;
  moveCrash: (month: string) => void; birthYear: string; birthMonth: string;
}) {
  const { base, stressed, month, stress, compare, payout, endDifferenceCents } = result;
  const [selected, inspect] = useState<number | null>(null);
  const eventRow = stressed.rows.find(row => row.month === month);
  const event = eventRow?.portfolio?.event;
  const months = base.rows.map(row => row.month);
  const age = (value: string) => {
    if (!/^\d{4}$/.test(birthYear) || !birthMonth && !value.endsWith("-12")) return null;
    const years = Number(value.slice(0, 4)) - Number(birthYear) - Number(Number(value.slice(5)) < Number(birthMonth));
    return years < 0 ? null : years;
  };
  const displayEnd = (curve: Curve) => curve.end.status === "computed" ? curve.end.cents : null;
  const amount = (curve: Curve) => curve.rows.map(row => row.balance.status === "computed" ? row.balance.cents : null);
  const equity = (curve: Curve) => curve.rows.map(row => row.portfolio?.equityShare ?? null);
  const baseEquity = equity(base), stressedEquity = equity(stressed);
  const altCurve = compare?.stress.status === "computed" ? compare.stress.value : null;
  const altBase = compare?.base.status === "computed" ? compare.base.value : null;
  const altEvent = altCurve && eventAt(altCurve, month);
  const eventAge = age(month);
  const referenceEnd = displayEnd(base), stressEnd = displayEnd(stressed);
  const altReferenceEnd = altBase ? displayEnd(altBase) : null, altStressEnd = altCurve ? displayEnd(altCurve) : null;
  const difference = (value: number | null, reference: number | null) => value === null || reference === null ? null : value - reference;
  const endChange = endDifferenceCents === null ? null : -endDifferenceCents;
  const endRate = referenceEnd && endChange !== null ? endChange / referenceEnd * 100 : null;
  const pools = stressed.rows.at(-1)?.portfolio?.fundPools;
  const beforeShare = event?.beforeEquity ?? null;
  const lossShare = event?.lossShare ?? null;
  const afterStockShare = beforeShare === null || lossShare === null ? null : Math.max(0, beforeShare - lossShare);
  const comparator = comparisonNames(scenario);
  const shortQuota = scenario.kind === "equity" || scenario.kind === "balanced" || scenario.kind === "custom" ||
    scenario.kind === "garantie" || (scenario.kind === "pro" && scenario.stabilizedEquity === undefined);

  return <div className="avd-stress-results">
    <dl className="avd-stress-kpis avd-stress-end" aria-label="Kapital bei Auszahlbeginn">
      <Metric label="Mit Crash" metric="end-impact" cents={stressEnd} />
      <Metric label="Ohne Crash" metric="end-base" cents={referenceEnd} />
      <Metric label="Kapitaldifferenz" metric="end-difference" cents={endChange}>
        {endRate !== null && <small>{rate(endRate)}</small>}
      </Metric>
    </dl>
    <p className="avd-note avd-stress-period">Modellkapital vor Auszahlung {formatMonth(payout)}
      {savingsEnd ? ` · Letzter Sparmonat ${formatMonth(savingsEnd)}` : " · Bestandsprojektion"}
      {result.opening ? ` · Anfangsbestand ${money(result.opening)}` : ""}</p>
    <section className="avd-stress-impact" aria-label="Unmittelbare Wirkung">
      <h2>Wirkung im {formatMonth(month)}{eventAge !== null && <small> · {eventAge} Jahre</small>}</h2>
      <dl className="avd-effect-chain" aria-label="Wirkungskette des Stressereignisses">
        <div><dt>Aktienmarkt</dt><dd data-loss={stress.lossBps > 0}>{rate(-stress.lossBps / 100)}</dd></div><span aria-hidden="true">×</span>
        <div><dt>Aktienquote vor Crash</dt><dd data-testid="stress-equity-before">{rate(beforeShare)}</dd></div><span aria-hidden="true">=</span>
        <div><dt>Verlust des Gesamtvermögens</dt><dd data-loss={Boolean(lossShare)}>{rate(lossShare === null ? null : -lossShare)}</dd></div>
      </dl>
      <dl className="avd-stress-kpis avd-stress-cash">
        <Metric label="Direkt vorher" metric="before" cents={event?.beforeCents} />
        <Metric label="Sofortverlust" metric="loss" cents={event ? -event.lossCents : null} />
        <Metric label="Direkt danach" metric="after" cents={event?.afterCents} />
      </dl>
      {event && beforeShare !== null && afterStockShare !== null && lossShare !== null && <div className="avd-stress-allocation">
        <div className="avd-stress-allocation-bar" aria-hidden="true">
          <span data-part="stock" style={{ flexBasis: `${afterStockShare}%` }} />
          <span data-part="rest" style={{ flexBasis: `${Math.max(0, 100 - beforeShare)}%` }} />
          <span data-part="loss" style={{ flexBasis: `${lossShare}%` }} />
        </div>
        <p>Aufteilung gemessen am Vermögen vor dem Crash</p>
        <ul aria-label="Vermögensaufteilung bezogen auf den Stand vor dem Crash">
          <li data-part="stock">Verbleibende Aktien <b>{rate(afterStockShare)}</b></li>
          <li data-part="rest">Andere Anlagen <b>{rate(Math.max(0, 100 - beforeShare))}</b></li>
          {lossShare > 0 && <li data-part="loss">Verlust <b>{rate(lossShare)}</b></li>}
        </ul>
      </div>}
      {eventRow?.balance.status === "O" && <p className="avd-open" role="status">{stressIssue(eventRow.balance.reason)}</p>}
    </section>
    {result.guarantee && <aside className="avd-stress-guarantee" aria-label="Garantie am Stichtag">
      <strong>Beitragsgarantie bei Auszahlbeginn {formatMonth(payout)}</strong>
      <span>{pct.format(result.guarantee.rate)} der maßgeblichen Einzahlungen und Zulagen</span>
      <b>{result.guarantee.cents === null ? "Betrag offen" : money(result.guarantee.cents)}</b>
      <small>{result.guarantee.cents === null ? "Die Garantiebasis ist unvollständig. " : ""}
        Die Stichtagsgarantie ist separat vom modellierten Marktwert ausgewiesen.</small>
    </aside>}
    {stressed.rows.at(-1)?.modelOrigin && <details className="avd-payout-details">
      <summary>Steuerliche Herkunft bei Auszahlbeginn (Modell)</summary>
      <dl className="avd-payout-evidence">{([["funded","Gefördert"],["unfunded","Ungefördert"],["unknown","Offen"]] as const).map(([part,label]) =>
        <div key={part}><dt>{label}</dt><dd data-testid={"stress-origin-"+part}>{money(stressed.rows.at(-1)?.modelOrigin?.[part])}</dd></div>)}</dl>
      <p className="avd-note">Mit Crash und Wertentwicklung. Keine Vertragsnachweise.</p>
    </details>}
    {pools && <details className="avd-stress-pools">
      <summary>Sicherungsvermögen und Fondsanlage bei Auszahlbeginn</summary>
      <dl>
        <div><dt>Sicherungsvermögen mit Crash</dt><dd>{money(pools.securedCents)}</dd></div>
        <div><dt>Fondsanlage mit Crash</dt><dd>{money(pools.fundCents)}</dd></div>
      </dl>
      <p>Der Fondsbestand kann neben Aktien weitere Anlageklassen enthalten. Die Aktienquote zeigt den Aktienanteil am gesamten Vermögen.</p>
    </details>}
    <div className="avd-linked-plots avd-stress-plots">
      <PremiumChart title="Kapital mit und ohne Crash" months={months} selected={selected} inspect={inspect}
        monthly={{
          axisLabel: stressed.price ? `Kaufkraft · Preise von ${monthLabel(stressed.price.referenceMonth)}` : "Kapital in Euro",
          age, capitalComparison: true,
          describeLinked: index => `. Aktienquote am Monatsende ohne Crash ${rate(baseEquity[index])}, mit Crash ${rate(stressedEquity[index])}`,
        }} eventMonth={month} moveEvent={moveCrash} series={[
          { label: "Ohne Crash", color: baseColor, values: amount(base), dashed: true },
          { label: "Mit Crash", color: stressColor, values: amount(stressed), primary: true,
            jump: event ? { month, before: event.beforeCents, after: event.afterCents } : undefined },
        ]} />
      <PremiumChart title="Tatsächliche Aktienquote am Monatsende" months={months} selected={selected} inspect={inspect}
        compact={shortQuota} isPercent monthly={{
          axisLabel: beforeShare === null ? "Aktienquote vor Crash offen · Linien zeigen Monatsendwerte"
            : `${rate(beforeShare)} direkt vor dem Crash · Linien zeigen Monatsendwerte`,
          age, secondary: true, eventValue: beforeShare, phases: result.phases,
        }} eventMonth={month} series={[
          { label: "Ohne Crash", color: baseColor, values: baseEquity, dashed: true },
          { label: "Mit Crash", color: stressColor, values: stressedEquity, primary: true },
        ]} />
    </div>
    <details className="avd-stress-month-end"><summary>Bestand und Aktienquote im Crashmonat</summary>
      <dl>
        <div><dt>Aktienquote sofort nach Crash</dt><dd>{rate(event?.afterEquity ?? null)}</dd></div>
        <div><dt>Monatsendbestand</dt><dd>{money(balanceAt(stressed, month))}</dd></div>
        <div><dt>Aktienquote am Monatsende</dt><dd>{rate(eventRow?.portfolio?.equityShare ?? null)}</dd></div>
      </dl>
    </details>
    {compare && comparator && <section className="avd-stress-comparison" aria-label={comparator.title}>
      <div className="avd-table-scroll" tabIndex={0} role="region" aria-label="Vergleichswerte">
        <table className="avd-stress-compare">
          <caption>{comparator.title}</caption>
          <thead><tr><th scope="col">Strategie</th><th scope="col">Sofortverlust</th><th scope="col">Kapital ohne Crash</th>
            <th scope="col">Kapital mit Crash</th><th scope="col">Differenz zur eigenen Referenz</th></tr></thead>
          <tbody><tr><th scope="row">{comparator.main}</th><td>{money(event ? -event.lossCents : null)}</td>
            <td>{money(referenceEnd)}</td><td>{money(stressEnd)}</td><td>{money(endChange)}</td></tr>
          <tr><th scope="row">{comparator.alternate}</th><td>{money(altEvent ? -altEvent.lossCents : null)}</td>
            <td>{money(altReferenceEnd)}</td><td>{money(altStressEnd)}</td>
            <td>{money(compare.endDifferenceCents === null ? null : -compare.endDifferenceCents)}</td></tr></tbody>
          <tfoot><tr><th scope="row">Kapitaldifferenz der Strategien (erste minus zweite)</th><td></td>
            <td>{money(difference(referenceEnd, altReferenceEnd))}</td><td>{money(difference(stressEnd, altStressEnd))}</td><td></td></tr></tfoot>
        </table>
      </div>
      <p className="avd-note">Eine geringere Aktienquote kann den Sofortverlust verringern. Die Endwerte mit und ohne Crash zeigen, wie sich die Strategien unter diesen Annahmen wirtschaftlich unterscheiden.</p>
    </section>}
    {result.fundingIssue && <p className="avd-note" role="status">Die Förderung ist teilweise oder vollständig offen. Die Grafik enthält die bereits berechenbaren Zahlungen.</p>}
  </div>;
}

function Metric({ label, metric, cents, children }: { label: string; metric: string; cents?: number | null; children?: ReactNode }) {
  return <div data-loss={cents != null && cents < 0}>
    <dt>{label}</dt>
    <dd><span data-testid={`stress-${metric}`} data-cents={cents ?? undefined}>{cents == null ? "Offen" : wholeEuro.format((cents === 0 ? 0 : cents) / 100)}</span>
      {children}</dd>
  </div>;
}

function comparisonNames(scenario: StressProfile) {
  switch (scenario.kind) {
    case "lifecycle": return { title: "Ablaufmanagement im Vergleich", main: "Mit Ablaufmanagement",
      alternate: `Ohne · konstante Zielquote ${rate(scenario.from)}` };
    case "basis": return { title: "Ablaufmanagement im Vergleich", main: "Mit Basis-Sicherungsphasen",
      alternate: `Ohne · ${rate(scenario.before)} Aktienquote der Zuflüsse` };
    case "pro": return { title: "Stabilisierung im Vergleich", main: "Mit Szenario-Stabilisierung",
      alternate: "Ohne · durchgehend 100 % Aktien" };
    case "ruv-standard": return { title: "Ablaufmanagement im Vergleich", main: "Mit gestaffelten Obergrenzen",
      alternate: `Ohne · konstante Zielquote ${rate(scenario.equity)}` };
    default: return null;
  }
}

export function StressDevelopmentPanel({ settings, change, terms, changeTerms, headingRef, basis, plan, caseId, selection, fundingEvidence,
  fundingOpen, taxYears, existingContract, screenAllowed, selectedProducts, payout, setPayout, birthMonth, editPlan, legacy }: {
  settings: StressSettings; change: (settings: StressSettings) => void; terms: CapitalTerms; changeTerms: (terms: CapitalTerms) => void;
  headingRef: Ref<HTMLHeadingElement>; basis: ReturnType<typeof timedPaymentBasis>; plan: CustomerPlan; caseId: string;
  selection: SelectedFunding | null; fundingEvidence: BoundFundingEvidence | null; fundingOpen: boolean; taxYears: readonly ModelTaxYear[]; existingContract: boolean;
  screenAllowed: boolean; selectedProducts: readonly string[]; payout: string; setPayout: (month: string) => void; birthMonth: string;
  editPlan: () => void; legacy?: () => void;
}) {
  const id = useId();
  const { model, variant } = settings;
  const modelOptions = productOptions[model];
  const productMode = model === "product-open" || Boolean(modelOptions);
  const scenario = useMemo(() => chosenScenario(settings), [settings]);
  const calendar = useMemo(() => {
    if (!basis.timeline) return null;
    try { return stressCalendar(basis.timeline, payout); }
    catch { return null; }
  }, [basis.timeline, payout]);
  const result = useMemo(() => screenAllowed && basis.timeline && basis.payments.status === "valid" && scenario
    ? projectStress({ plan, caseId, terms, timeline: basis.timeline, explicitPayout: payout, selection, fundingEvidence, fundingOpen,
      existingContract, taxYears, scenario, defensiveReturn: settings.defensive, crashMonth: settings.crash, marketLoss: settings.loss,
      compare: settings.compare, now: new Date().toISOString() }) : null,
  [screenAllowed, basis, scenario, plan, caseId, terms, payout, selection, fundingEvidence, fundingOpen, taxYears, existingContract, settings]);
  const update = <K extends keyof StressSettings>(key: K, value: StressSettings[K]) => change({ ...settings, [key]: value });
  const month = settings.crash ?? calendar?.defaultMonth ?? "";
  const monthAt = calendar?.months.indexOf(month) ?? -1;
  let crashBps: number | null;
  try { crashBps = lossBps(settings.loss); } catch { crashBps = null; }
  const monthSlider = (value: string) => { if (calendar) update("crash", calendar.months[Number(value)]); };
  const allowEquity = model === "custom" || model === "basis" && variant !== "100" || model === "ruv-standard"
    || (model === "pro" || model === "garantie") && variant === "free";
  const setVariant = (next: Variant) => change({ ...settings, variant: next, compare: false,
    equity: (model === "pro" || model === "garantie") && next === "free" ? NaN : settings.equity });
  const selectModel = (next: Model) => change({ ...settings, model: next, variant: "default",
    equity: next === "custom" ? 60 : 100, compare: false,
    comparisons: (next === "product-open" || Boolean(productOptions[next])) === productMode ? settings.comparisons : [] });
  const comparisonProfiles = settings.comparisons ?? [];
  const scenarioKey = (profile: StressProfile) => JSON.stringify(profile);
  const variants = scenario ? [scenario, ...comparisonProfiles.filter(profile => scenarioKey(profile) !== scenarioKey(scenario) && PRODUCT_IDS.some(id => id === profile.kind) === productMode)].slice(0,3) : [];
  const comparisonResults = useMemo(() => screenAllowed && basis.timeline && basis.payments.status === "valid" && variants.length > 1
    ? variants.map(profile => ({ profile, result: projectStress({ plan, caseId, terms, timeline: basis.timeline!, explicitPayout: payout,
      selection, fundingEvidence, fundingOpen, taxYears, existingContract, scenario: profile, defensiveReturn: settings.defensive,
      crashMonth: settings.crash, marketLoss: settings.loss, compare: false, now: new Date().toISOString() }) })) : [],
    [screenAllowed,basis,plan,caseId,terms,payout,selection,fundingEvidence,fundingOpen,taxYears,existingContract,settings,scenario]);
  const presets = calendar ? [
    { label: "Früh", value: calendar.months[Math.min(calendar.months.length - 1, Math.max(0, Math.floor(calendar.months.length * .2)))] },
    { label: "5 Jahre vorher", value: monthIndex(calendar.dates.payoutStart!.month) - monthIndex(calendar.months[0]) >= 60
      ? shiftMonth(calendar.dates.payoutStart!.month, -60) : "" },
    { label: "Kurz vor Auszahlung", value: calendar.months.at(-1)! },
  ].filter((item, index, entries) => calendar.months.includes(item.value) && entries.findIndex(entry => entry.value === item.value) === index) : [];
  const numberControl = (key: "equity" | "from" | "to" | "years" | "phase2" | "phase3" | "secured", label: string,
    step = 1, min = 0, max = 100) => <label>{label}<input type="number" step={step} min={min} max={max}
      value={Number.isNaN(settings[key]) ? "" : settings[key]} onChange={event => update(key, event.target.valueAsNumber)} /></label>;
  const orderedProducts = [...products.filter(item => selectedProducts.includes(item.id)), ...products.filter(item => !selectedProducts.includes(item.id))];
  const failure = result?.status === "O" ? stressIssue(result.reason)
    : !screenAllowed ? "Die Anzeige der Berechnung ist hier gesperrt."
      : model === "product-open" ? "Wählen Sie ein Produkt für den Stresstest."
      : !scenario ? variant === "free" ? "Legen Sie die angenommene Aktienquote für dieses Szenario fest."
        : "Wählen Sie eine Annahme für die Aktienquote."
      : basis.issue ?? (basis.payments.status === "invalid_input" ? basis.payments.message : "Bitte den Sparplan prüfen.");

  const profileName = (profile: StressProfile) => {
    if (profile.kind === "equity") return "100 % Aktien";
    if (profile.kind === "balanced") return "60 % Aktien";
    if (profile.kind === "custom") return `${profile.equity} % Aktien`;
    if (profile.kind === "lifecycle") return `Ablaufmanagement · ${profile.from} auf ${profile.to} %`;
    const product = publicScenarioProduct(profile.kind);
    const parameters = profile.kind === "basis" ? `${profile.before} % vor Sicherungsphase`
      : profile.kind === "pro" ? profile.stabilizedEquity === undefined ? "Ohne Stabilisierung" : `${profile.stabilizedEquity} % nach Stabilisierung`
      : profile.kind === "garantie" || profile.kind === "ruv-standard" ? `${profile.equity} % Aktien` : "weights" in profile ? profile.weights.join(" / ") + " %" : "";
    return product.name + " · " + parameters;
  };
  const showCompare = scenario && withoutLifecycle(scenario);
  const ownCents = result?.status === "computed" ? result.base.ownPaymentEvents.reduce((sum, item) => sum + item.cents, 0) : null;
  const grantCents = result?.status === "computed" ? result.base.grantEvents.reduce((sum, item) => sum + item.cents, 0) : null;
  const price = result?.status === "computed" ? result.base.price : null;
  const costBps = result?.status === "computed" ? result.costBps : null;

  return <section className="panel avd-development avd-stress-development" aria-labelledby={id}>
    <header className="avd-development-header">
      <div><h1 ref={headingRef} id={id} tabIndex={-1}>Dynamischer Stresstest</h1>
        <p>Wie wirkt ein Börsencrash auf Ihr Altersvorsorgevermögen?</p></div>
      <div className="avd-segment" role="group" aria-label="Wertbasis">
        <button type="button" aria-pressed={terms.valueBasis === "nominal"} onClick={() => changeTerms({ ...terms, valueBasis: "nominal" })}>Nominal</button>
        <button type="button" aria-pressed={terms.valueBasis === "real"} onClick={() => changeTerms({ ...terms, valueBasis: "real" })}>Kaufkraft</button>
      </div>
      <a className="avd-stress-settings-link" href={`#${id}-settings`}>Stressannahmen bearbeiten</a>
    </header>
    <div className="avd-development-grid avd-stress-grid">
      {result?.status === "computed" && scenario ? <StressResults key={`${model}/${variant}/${result.base.rows[0].month}/${result.payout}`}
        result={result} scenario={scenario} savingsEnd={basis.timeline?.contributions.kind === "regular" ? basis.timeline.contributions.last : null}
        birthYear={plan.birthYear} birthMonth={birthMonth} moveCrash={value => update("crash", value)} />
        : <div className="avd-development-empty" role="status"><strong>Stresstest offen</strong><p>{failure}</p></div>}
      <aside id={`${id}-settings`} className="avd-development-controls avd-stress-settings" aria-label="Stresstest einstellen">
        <h2>Stressannahmen</h2>
        <div className="avd-segment avd-stress-modes" role="group" aria-label="Art des Stresstests">
          <button type="button" aria-pressed={!productMode} onClick={() => { if (productMode) selectModel("equity"); }}>Allgemeiner Stresstest</button>
          <button type="button" aria-pressed={productMode} onClick={() => { if (!productMode) selectModel("product-open"); }}>Produktszenario</button>
        </div>
        {productMode ? <label>Produkt im Stresstest<select value={model} onChange={event => selectModel(event.target.value as Model)}>
          <option value="product-open">Produkt wählen</option>
          {orderedProducts.map(item =>
            <option key={item.id} value={item.id}>{item.name}{selectedProducts.includes(item.id) ? " · aus A3" : ""}</option>)}
        </select></label> : <label>Anlagekonzept im Stresstest<select value={model} onChange={event => selectModel(event.target.value as Model)}>
          {neutral.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select></label>}
        {modelOptions && <label>Modellvariante<select value={variant} onChange={event => setVariant(event.target.value as Variant)}>
          {modelOptions.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select></label>}
        <div className="avd-stress-control-group">
        <label>Crashmonat<input value={month} type="month" min={calendar?.months[0]} max={calendar?.months.at(-1)}
          aria-invalid={Boolean(calendar && monthAt < 0)} onChange={event => update("crash", event.target.value)} /></label>
        {calendar && <input type="range" min={0} max={calendar.months.length - 1} value={Math.max(0, monthAt)}
          aria-label="Crashmonat einstellen" aria-valuetext={formatMonth(month)} onChange={event => monthSlider(event.target.value)} />}
        {monthAt < 0 && calendar && <button type="button" className="secondary" onClick={() => update("crash", null)}>Standardmonat einsetzen</button>}
        {presets.length > 1 && <div className="avd-stress-presets" role="group" aria-label="Crashzeitpunkt schnell wählen">
          {presets.map(item => <button key={item.value} type="button" className="secondary" aria-pressed={month === item.value}
            title={monthLabel(item.value)} onClick={() => update("crash", item.value)}>{item.label}</button>)}
        </div>}
        </div>
        <div className="avd-stress-control-group">
        <label>Aktienmarktverlust in %<input inputMode="decimal" value={settings.loss} aria-invalid={crashBps === null}
          onChange={event => update("loss", event.target.value)} /></label>
        <input type="range" min={0} max={100} value={crashBps === null ? 40 : crashBps / 100}
          aria-label="Aktienmarktverlust einstellen" aria-valuetext={crashBps === null ? "Offen" : rate(-crashBps / 100)}
          onChange={event => update("loss", String(-Number(event.target.value)))} />
        <div className="avd-stress-presets" role="group" aria-label="Verlustschnellwahl">{[20, 30, 40, 50].map(value =>
          <button type="button" className="secondary" key={value} aria-pressed={crashBps === value * 100}
            onClick={() => update("loss", String(-value))}>{rate(-value)}</button>)}</div>
        </div>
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
        {model === "lifecycle" && <details className="avd-development-extra">
          <summary>Ablaufmanagement einstellen</summary>
          {numberControl("from", "Aktienquote zu Beginn in %")}{numberControl("to", "Aktienquote am Ende in %")}
          {numberControl("years", "Jahre vor der Auszahlung", 1, 1, 50)}
        </details>}
        {variant === "free" && (model === "ruv-individuell" || model === "ruv-garantie-80") &&
          ["Aktien", "Anleihen", "Geldmarkt", "Rohstoffe"].map((label, index) =>
            <label key={label}>{label} in %<input type="number" min={0} max={100} step={1}
              value={Number.isNaN(settings.fund[index]) ? "" : settings.fund[index]} onChange={event => {
                const fund: [number, number, number, number] = [...settings.fund];
                fund[index] = event.target.valueAsNumber;
                update("fund", fund);
              }} /></label>)}
        {showCompare && <label className="retirement-checkbox avd-stress-comparison-toggle">
          <input type="checkbox" checked={settings.compare} onChange={event => update("compare", event.target.checked)} />
          <span>{model === "pro" ? "Ohne Stabilisierung vergleichen" : "Ohne Ablaufmanagement vergleichen"}</span>
        </label>}
        {model !== "product-open" && <div className="avd-stress-basis">
          {modelOptions ? <>
            <strong>Bruttomodellrendite · Kostenabzug</strong>
            <p>Aktien {rate(PRODUCT_RETURNS.equity / 100)} · Anleihen {rate(PRODUCT_RETURNS.bond / 100)} p. a.
              {costBps !== null && ` · Effektivkosten (Modellwert) ${rate(costBps / 100)} p. a.`}</p>
          </> : <>
            <strong>Nettomodellrendite · wie in A4.1</strong>
            <p>Aktien {readRate(terms.netReturn)}{model !== "equity" && ` · defensiv ${readRate(settings.defensive)}`} p. a.</p>
          </>}
          {price && <p>Kaufkraft in Preisen von {formatMonth(price.referenceMonth)} · Inflation {readRate(terms.inflationText ?? String(terms.inflation / 100))} p. a.</p>}
        </div>}
        <details className="avd-development-extra"><summary>Weitere Modellannahmen</summary>
          {modelOptions && <p>{modelNote(settings)}
            {(model === "ruv-individuell" || model === "ruv-garantie-80") && ` Brutto p. a. für Geldmarkt ${rate(PRODUCT_RETURNS.cash / 100)} und Rohstoffe ${rate(PRODUCT_RETURNS.commodity / 100)}.`}
            {model === "ruv-garantie-80" && ` Sicherungsvermögen ${rate(PRODUCT_RETURNS.secured_assets / 100)} brutto p. a.`}</p>}
          {!productMode && <><label>Aktienrendite netto p. a. in %<input inputMode="decimal" value={terms.netReturn}
            onChange={event => changeTerms({ ...terms, netReturn: event.target.value })} /></label>
            {model !== "equity" && <label>Defensive Rendite netto p. a. in %<input inputMode="decimal" value={settings.defensive}
              onChange={event => update("defensive", event.target.value)} /></label>}</>}
          {ownCents !== null && <p>Einzahlungen im Modellzeitraum {money(ownCents)} · darin keine Zulagen.
            {grantCents !== null && ` Zulagen im Modell ${money(grantCents)}. Beträge nominal.`}</p>}
          {model === "ruv-garantie-80" && numberControl("secured", "Angenommener Sicherungsanteil im Anfangsbestand in %")}
          {terms.valueBasis === "real" && <label>Inflation p. a. in %<input inputMode="decimal"
            value={terms.inflationText ?? String(terms.inflation / 100).replace(".", ",")}
            onChange={event => changeTerms({ ...terms, inflationText: event.target.value })} /></label>}
        </details>
        <label>Angenommener Auszahlbeginn<input type="month" value={payout || calendar?.dates.payoutStart?.month || ""}
          onChange={event => setPayout(event.target.value)} /></label>
        <small>{payout ? "Modelltermin unabhängig vom vertraglichen Auszahlbeginn."
          : "Modellannahme: Monat nach dem Bewertungsende."}</small>
        <button type="button" className="avd-savings-link" onClick={editPlan}>Sparplan in A4.1 bearbeiten</button>
        {legacy && <button type="button" className="secondary" onClick={legacy}>Freigegebenes Tarifprofil öffnen</button>}
      </aside>
    </div>
    {screenAllowed && scenario && <details className="avd-optional-comparison">
      <summary>Bis zu drei Anlagekonzepte vergleichen</summary>
      <p className="avd-note">Aktuelles Profil vormerken und anschließend ein anderes Profil einstellen. Alle Varianten verwenden denselben Crashmonat, Marktverlust, Zahlungsplan und dieselbe Wertbasis. Allgemeine Netto- und produktspezifische Bruttomodelle bleiben getrennt.</p>
      <div className="avd-compare-toolbar">
        <button type="button" className="secondary" disabled={comparisonProfiles.length >= 2 || comparisonProfiles.some(profile => scenarioKey(profile) === scenarioKey(scenario))}
          onClick={() => update("comparisons", [...comparisonProfiles, scenario])}>Aktuelles Profil vormerken</button>
        {comparisonProfiles.map((profile,i) => <button key={i} type="button" className="secondary"
          onClick={() => update("comparisons", comparisonProfiles.filter((_,index) => index !== i))}>{profileName(profile)} entfernen</button>)}
      </div>
      {comparisonResults.length > 1 && <div className="avd-table-scroll" tabIndex={0} role="region" aria-label="Anlagekonzeptvergleich">
        <table className="avd-stress-compare" data-testid="stress-profile-comparison">
          <thead><tr><th scope="col">Anlagekonzept</th><th scope="col">Ohne Crash</th><th scope="col">Mit Crash</th><th scope="col">Differenz</th><th scope="col">Sofortverlust</th><th scope="col">Garantie am Stichtag</th></tr></thead>
          <tbody>{comparisonResults.map(({profile,result: comparison},i) => {
            const computed = comparison.status === "computed" ? comparison : null;
            const event = computed && eventAt(computed.stressed,computed.month);
            return <tr key={i}><th scope="row">{profileName(profile)}{i === 0 && <small> · Aktuell</small>}</th>
              <td>{money(computed?.base.specifiedEnd.status === "computed" ? computed.base.specifiedEnd.cents : null)}</td>
              <td>{money(computed?.stressed.specifiedEnd.status === "computed" ? computed.stressed.specifiedEnd.cents : null)}</td>
              <td>{money(computed?.endDifferenceCents == null ? null : -computed.endDifferenceCents)}</td>
              <td>{money(event ? -event.lossCents : null)}</td>
              <td>{computed?.guarantee ? money(computed.guarantee.cents) : "Nicht angesetzt"}</td></tr>;
          })}</tbody>
        </table>
      </div>}
    </details>}
    <p className="avd-note">Der einmalige Crash betrifft nur den Aktienanteil. Danach gelten die gewählten Modellrenditen weiter.</p>
  </section>;
}
