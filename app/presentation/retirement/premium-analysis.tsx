import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { monthIndex } from "../../domain/retirement/premium-calendar";
import { euros, signedOutputCents } from "../../domain/retirement/model-decimal";
import { deflatorFor } from "../../domain/retirement/premium-price";
import { productStressDifference } from "../../domain/retirement/premium-series";
import type { Snapshot, Subresult } from "../../domain/retirement/premium-session";
import { products } from "./product-finder-data";
import { parseStressLoss, productPathKey, type PremiumProductPath, type ProductConfiguration, type ProductDraft } from "./premium-product-configuration";
import { chartMoney, monthLabel, PremiumChart, type ChartSeries } from "./premium-chart";

export const analyses = [
  { id: "capital", label: "Kapitalentwicklung" },
  { id: "stress", label: "Dynamischer Stresstest" },
] as const;
export type Analysis = typeof analyses[number]["id"];
type Result = Subresult & { readonly curveId: string };
type Curve = Extract<Subresult["result"], { status: "computed" }>["value"];
const navy = "#06366c", blue = "#207bb9", teal = "#00776d", orange = "#b84e13", purple = "#76499c", red = "#9e2448";
const capitalColors = { opening: "#4e5590", own: blue, grants: purple, positive: teal, negative: red };
const colors = [navy, teal, purple];
const pct = (value: number) => value.toLocaleString("de-DE", { maximumFractionDigits: 2 }) + " %";
const cents = (value: number | null | undefined) => value == null ? "Offen" : chartMoney(value);
const endValue = (curve: Curve | undefined) => curve?.complete && curve.end.status === "computed" ? curve.end.cents : null;
const values = (curve: Curve) => curve.rows.map(row => row.balance.status === "computed" ? row.balance.cents : null);
const curveOf = (item: Subresult | undefined) => item?.result.status === "computed" ? item.result.value : undefined;

function Metric({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return <div className="avd-metric"><dt>{label}</dt><dd>{value}</dd>{detail && <dd className="avd-metric-detail">{detail}</dd>}</div>;
}

export function priceValue(curve: Curve, amount: number, month: string) {
  return curve.price ? signedOutputCents(deflatorFor(curve.price)(euros(amount), month), month) : amount;
}

function basisLabel(curve: Curve) {
  return curve.price ? `Kaufkraft in Preisen von ${monthLabel(curve.price.referenceMonth)} · ${pct(curve.price.inflation.bps / 100)} Inflation p. a.`
    : "Nominale Eurobeträge";
}

function openNotice(reason?: string) {
  switch (reason) {
    case "PRODUCT_PROFILE_OPEN": return "Ein gültiges Anlageprofil fehlt.";
    case "INVALID_WEIGHTS": return "Die Anlagegewichte müssen zusammen 100 % ergeben.";
    case "STRESS_LOSS_INVALID": return "Bitte einen Aktienmarktverlust von 0 bis −100 % eingeben.";
    case "STRESS_MONTH_OPEN":
    case "INVALID_MONTH": return "Bitte einen Ereignismonat im Bewertungszeitraum eingeben.";
    case "EXPOSURE_OPEN": return "Die Aktienexponierung im Ereignismonat ist unbelegt.";
    case "UNTERDECKUNG": return "Im Zahlungsplan kann ein Abgang nicht gedeckt werden.";
    case "FUNDING_SELECTION_OPEN": return "Förderzuflüsse und Vertragszuordnung sind noch zu klären.";
    case "A2_FUNDING_INCOMPLETE": return "Einzelne Zulagen sind in A2 noch offen. Die Vorschau zeigt den berechenbaren Teil.";
    default: return "Ein vollständiger Wert ist offen. Bitte Plan, Tarifdaten und Nachweise prüfen.";
  }
}

function Capital({ results, controls, options }: { results: readonly Result[]; controls: ReactNode; options: ReactNode }) {
  const [offset, setOffset] = useState(0);
  const edit = <aside className="avd-analysis-rail avd-capital-assumptions" aria-label="Kapitalentwicklung einstellen">
    <h3>Modellannahmen</h3>{controls}{options}
  </aside>;
  if (!results.length) return edit;
  const neutral = results.map(curveOf).filter(c => c?.modelMode === "NEUTRAL");
  const primary = neutral[0];
  const scenarios = neutral.filter(c => c!.fundingPerspective === primary?.fundingPerspective);
  const active = scenarios.find(c => Number(c!.curveId.split(":").at(-1)) === offset) ?? primary;
  if (!active) return <><p className="avd-open" role="status">{openNotice(results[0]?.result.status === "O" ? results[0].result.reason : undefined)}</p>{edit}</>;
  const row = active.rows.at(-1)!;
  const end = endValue(active);
  const opening = priceValue(active, active.openingCents, active.rows[0].month);
  const partial = active.specifiedEnd.status === "computed" ? active.specifiedEnd.cents : null;
  const grantLabel = active.end.status === "O" && active.end.reason === "A2_FUNDING_INCOMPLETE"
    ? "Berechenbare Zulagen" : "Zulagen im Modell";
  const growth = partial === null ? null : partial - opening - row.ownCents - row.grantCents;
  const build = [
    { label: "Anfangsbestand", value: opening, color: capitalColors.opening },
    { label: "Eigenbeiträge", value: row.ownCents, color: capitalColors.own },
    { label: grantLabel, value: row.grantCents, color: capitalColors.grants },
    { label: "Wertentwicklung", value: growth, color: growth !== null && growth < 0 ? capitalColors.negative : capitalColors.positive },
  ];
  const composition = end !== null && end > 0 && build.every(item => item.value !== null && item.value >= 0);
  const inputParts = active.rows.map(r => {
    if (r.balance.status !== "computed") return null;
    const principal = opening + r.ownCents;
    return { principal, funded: principal + r.grantCents, end: r.balance.cents, own: r.ownCents, grant: r.grantCents };
  });
  const funded = active.fundingPerspective !== "OHNE_ZULAGEN";
  const chart: ChartSeries[] = [
    { label: "Anfangsbestand", color: capitalColors.opening, values: inputParts.map(r => r ? opening : null),
      band: { from: inputParts.map(r => r ? 0 : null), to: inputParts.map(r => r ? opening : null) } },
    { label: "Eigenbeiträge", color: capitalColors.own, values: inputParts.map(r => r?.own ?? null),
      band: { from: inputParts.map(r => r ? opening : null), to: inputParts.map(r => r?.principal ?? null) } },
    ...(funded ? [{ label: grantLabel, color: capitalColors.grants, values: inputParts.map(r => r?.grant ?? null),
      band: { from: inputParts.map(r => r?.principal ?? null), to: inputParts.map(r => r?.funded ?? null) } }] : []),
    { label: "Wertentwicklung positiv", color: capitalColors.positive,
      values: inputParts.map(r => r ? Math.max(0, r.end - r.funded) : null),
      band: { from: inputParts.map(r => r?.funded ?? null), to: inputParts.map(r => r ? Math.max(r.funded, r.end) : null) } },
    { label: "Wertentwicklung negativ", color: capitalColors.negative,
      values: inputParts.map(r => r ? Math.min(0, r.end - r.funded) : null),
      band: { from: inputParts.map(r => r?.funded ?? null), to: inputParts.map(r => r ? Math.min(r.funded, r.end) : null) } },
  ];
  // Keep one series per funding perspective and a separate ETF gross reference.
  for (const [i, c] of scenarios.entries()) {
    if (!c) continue;
    const chosen = c === active;
    chart.push({ label: pct(Number(c.marketBasis) / 100) + (chosen ? " · gewählt" : ""), color: chosen ? navy : [blue, teal, purple][i],
      values: values(c), dashed: !chosen });
  }
  for (const c of results.map(curveOf)) {
    if (!c || Number(c.curveId.split(":").at(-1)) !== offset) continue;
    if (c.modelMode === "ETF_BRUTTO") chart.push({ label: "ETF-Bruttoreferenz", color: orange, dashed: true, values: values(c) });
    if (c.modelMode === "NEUTRAL" && c.fundingPerspective !== active.fundingPerspective) chart.push({
      label: c.fundingPerspective === "NUR_BELEGTE_HISTORIE" ? "Belegte Förderbuchungen" : "Ohne Zulagen",
      color: c.fundingPerspective === "NUR_BELEGTE_HISTORIE" ? teal : purple, dashed: true, values: values(c),
    });
  }
  return <>
    <div className="avd-capital-result avd-result-band" aria-live="polite">
      <dl className="avd-headline-result"><Metric label={`Kapital zum Bewertungsende · ${monthLabel(row.month)}`} value={cents(end)} detail={basisLabel(active)} />
        {end === null && partial !== null && <Metric label="Berechenbarer Teil" value={cents(partial)} detail="Weitere Förder- oder Zahlungsbestandteile offen" />}
      </dl>
      {partial !== null && <div className="avd-capital-build"><h3>Kapitalaufbau{end === null ? " · berechenbarer Teil" : ""}</h3>
        <dl>{build.map(item => <div key={item.label} style={{ "--avd-part": item.color } as CSSProperties}>
          <dt>{item.label}</dt><dd>{item.label === "Zulagen im Modell" && !funded ? "Ohne Zulagen" : cents(item.value)}</dd>
        </div>)}</dl>
        {composition && <div className="avd-composition" aria-hidden="true">{build.map(item => <span key={item.label}
          style={{ flexGrow: item.value ?? 0, background: item.color }} />)}</div>}
      </div>}
    </div>
    {end === null && <p role="status" className="avd-open">{openNotice(active.end.status === "O" ? active.end.reason : undefined)}</p>}
    <div className="avd-analysis-desk avd-capital-desk">
      <div className="avd-capital-plot">
        <PremiumChart title="Kapitalverlauf nach Szenario" months={active.rows.map(r => r.month)} series={chart} />
        <div className="avd-scenario-dock">
          <div className="avd-scenarios" role="group" aria-label="Renditeszenarien anzeigen">
            {scenarios.map(c => c && <button type="button" key={c.curveId} aria-pressed={c === active} onClick={() => setOffset(Number(c.curveId.split(":").at(-1)))}>
              <span>{pct(Number(c.marketBasis) / 100)} p. a.</span><strong>{cents(endValue(c))}</strong>
            </button>)}
          </div>
          <p className="avd-note">Drei Renditeannahmen ohne Eintrittswahrscheinlichkeit.</p>
        </div>
      </div>
      {edit}
    </div>
  </>;
}

function Allocation({ paths, product, portfolios, months, selected, inspect, eventMonth }: {
  paths: readonly PremiumProductPath[]; product: ProductDraft; portfolios: readonly (Curve | undefined)[];
  months: readonly string[]; selected: number | null; inspect: (index: number | null) => void; eventMonth?: string;
}) {
  const lines: ChartSeries[] = [];
  paths.forEach((path, i) => {
    const curve = portfolios[i], configuration = product.configurations[productPathKey(path)];
    const template = configuration && path.options[configuration.option]?.profile;
    if (!curve || !template) return;
    // Weight by the asset class the model actually assigns to each position.
    // This describes month-end holdings, distinct from look-through stress exposure.
    const equity = template.positions.flatMap((position, j) => position.assetClass === "equity" ? [j] : []);
    if (paths.length === 1) {
      const classes = [...new Set(template.positions.map(position => position.assetClass))];
      const names = { equity: "Aktien", bond: "Anleihen", cash: "Liquidität", commodity: "Rohstoffe", secured_assets: "Sicherungsvermögen" };
      const actual = curve.rows.map(row => {
        const weights = "portfolio" in row ? row.portfolio?.actualWeights : null;
        if (!weights || weights.some(v => v === null)) return null;
        return classes.map(asset => template.positions.reduce((sum, position, j) => position.assetClass === asset ? sum + weights[j]! / 100 : sum, 0));
      });
      classes.forEach((asset, j) => {
        const from = actual.map(row => row ? row.slice(0, j).reduce((sum, w) => sum + w, 0) : null);
        lines.push({ label: names[asset] + " · Ist", color: [blue, teal, purple, orange, red][j], values: actual.map(row => row?.[j] ?? null),
          band: { from, to: actual.map((row, k) => row ? row[j] + from[k]! : null) } });
      });
    }
    if (!equity.length) return;
    const name = paths.length > 1 ? products.find(p => p.id === path.selection)?.name + " · " : "";
    const weight = (row: Curve["rows"][number], target: boolean) => {
      const p = "portfolio" in row ? row.portfolio : null;
      const weights = target ? p?.targetWeightsBps : p?.actualWeights;
      if (!weights || equity.some(j => weights[j] == null)) return null;
      const value = equity.reduce((sum, j) => sum + weights[j]!, 0);
      return value / 100;
    };
    if (paths.length !== 1) lines.push({ label: name + "Aktienbausteine · Ist", color: colors[i], values: curve.rows.map(row => weight(row, false)) });
    lines.push({ label: name + "Aktienbausteine · Ziel", color: colors[i], dashed: true, values: curve.rows.map(row => weight(row, true)) });
  });
  if (!lines.length) return <p className="avd-note">Für die gewählte Modellgrundlage liegt kein darstellbarer Verlauf der Aktienbausteine vor.</p>;
  return <PremiumChart title={paths.length === 1 ? "Anlageaufteilung und Aktienziel am Monatsende" : "Gewicht der Aktienbausteine am Monatsende"} months={months} series={lines} isPercent compact
    selected={selected} inspect={inspect} eventMonth={eventMonth} />;
}

function Stress({ results, product, payoutMonth, changeConfiguration }: {
  results: readonly Result[]; product: ProductDraft | null; payoutMonth: string; changeConfiguration: (key: string, value: ProductConfiguration | null) => void;
}) {
  const id = useId();
  const [key, setKey] = useState("");
  const [inspected, inspect] = useState<number | null>(null);
  const path = product?.paths.find(p => productPathKey(p) === key) ?? product?.paths[0];
  if (!path || !product) return <p className="avd-open" role="status">Stresstest offen. Für die gewählten Produkte fehlt ein freigegebener Tarifpfad mit Anlageprofil. Die neutrale Kapitalentwicklung bleibt verfügbar.</p>;
  const pathKey = productPathKey(path), configuration = product.configurations[pathKey];
  const baseItem = results.find(x => x.curveId === pathKey + ":M2");
  const stressItem = results.find(x => x.curveId === pathKey + ":M2:stress");
  const base = curveOf(baseItem), stressed = curveOf(stressItem);
  const stress = stressed?.rows.find(row => "portfolio" in row && row.portfolio?.stress)?.portfolio?.stress;
  const months = (base ?? results.map(curveOf).find(curve => curve?.modelMode === "NEUTRAL"))?.rows.map(row => row.month) ?? [];
  const event = configuration?.stressMonth ?? "";
  const index = months.indexOf(event);
  const markerMonth = (month: string) => {
    if (!configuration) return;
    changeConfiguration(pathKey, { ...configuration, stressMonth: month });
  };
  let loss: number | null = null;
  try { if (configuration?.stressLoss) loss = parseStressLoss(configuration.stressLoss); }
  catch { /* The editable value stays visible while the model is open. */ }
  const before = stress && stressed && index >= 0 ? priceValue(stressed, stress.postMarketCents, event) : null;
  const after = stress && stressed && index >= 0 ? priceValue(stressed, stress.postMarketCents - stress.lossCents, event) : null;
  const exposed = stress && stressed && index >= 0 ? priceValue(stressed, stress.exposedCents, event) : null;
  const immediate = stress && stressed && index >= 0 ? priceValue(stressed, stress.lossCents, event) : null;
  const exposure = stress && stress.postMarketCents > 0 ? 100 * stress.exposedCents / stress.postMarketCents : null;
  const effect = stress && stress.postMarketCents > 0 ? -100 * stress.lossCents / stress.postMarketCents : null;
  const diff = stressItem ? productStressDifference(results, stressItem.result) : null;
  const baseEnd = endValue(base);
  const reason = stressItem?.result.status === "O" ? stressItem.result.reason : baseItem?.result.status === "O" ? baseItem.result.reason : null;
  const window = base ? payoutMonth : "";
  const controls = <aside className="avd-analysis-rail avd-stress-controls" aria-label="Stresstest einstellen">
      <h3>Stressannahmen</h3>
      <label htmlFor={id + "-product"}>Anlageprofil im Stresstest<select id={id + "-product"} value={pathKey} onChange={e => { setKey(e.target.value); inspect(null); }}>
        {product.paths.map(option => <option key={productPathKey(option)} value={productPathKey(option)}>{product.catalog.get(option.product.tariff, "stress choice").data.name}</option>)}
      </select></label>
      {configuration && <>
        <label>Aktienmarktverlust in %<input inputMode="decimal" value={configuration.stressLoss} placeholder="z. B. −30"
          aria-invalid={Boolean(configuration.stressLoss && loss === null)}
          onChange={e => changeConfiguration(pathKey, { ...configuration, stressLoss: e.target.value })} />
          <input type="range" min={-100} max={0} step={1} aria-label="Aktienmarktverlust einstellen"
            aria-valuetext={loss === null ? "Offen" : pct(-loss / 100)}
            value={loss === null ? 0 : -loss / 100} onChange={e => changeConfiguration(pathKey, { ...configuration, stressLoss: e.target.value })} /></label>
        <label>Crashmonat<input type="month" min={months[0]} max={months.at(-1)} value={event} aria-invalid={Boolean(event && months.length && index < 0)}
          onChange={e => markerMonth(e.target.value)} />
          {months.length > 0 && <input type="range" min={0} max={months.length - 1} aria-label="Crashmonat einstellen"
            aria-valuetext={index >= 0 ? monthLabel(event) : "Offen"} value={index < 0 ? Math.floor(months.length / 2) : index}
            onChange={e => markerMonth(months[Number(e.target.value)])} />}</label>
      </>}
    </aside>;
  const normalSeries = base ? values(base) : [];
  const stressSeries = stressed ? values(stressed) : [];
  return <div className="avd-analysis-desk avd-stress-desk">
    <div className="avd-stress-main">
      {reason && <p role="status" className="avd-open">{openNotice(reason)}</p>}
      {!reason && !stress && <p className="avd-open" role="status">{configuration ? "Bitte Monatsdatum und Marktverlust festlegen. Auch ein Stress von 0 % ist prüfbar." : "Bitte ein gültiges, gemeinsames Anlageprofil hinterlegen."}</p>}
      {stress && stressed && <div className="avd-stress-summary avd-result-band" aria-live="polite">
        <dl className="avd-headline-result avd-stress-headline">
          <Metric label="Langfristige Endwertdifferenz" value={cents(diff === null ? null : -diff)}
            detail={diff !== null && baseEnd !== null && baseEnd > 0 ? pct(-100 * diff / baseEnd) + " des Endwerts ohne Crash" : null} />
        </dl>
        <dl className="avd-effect-chain" aria-label="Wirkungskette des Stressereignisses">
          <Metric label="Aktienmarktverlust" value={loss === null ? "Offen" : pct(loss === 0 ? 0 : -loss / 100)} />
          <Metric label="Tatsächliche Aktienexponierung" value={exposure === null ? "Offen" : pct(exposure)} detail={exposed === null ? null : cents(exposed)} />
          <Metric label="Sofortverlust im Portfolio" value={immediate === null ? "Offen" : cents(-immediate)} detail={effect === null ? null : pct(effect === 0 ? 0 : effect)} />
        </dl>
        <p className="avd-stress-endvalues">Endwert ohne Crash <b>{cents(baseEnd)}</b><span>Endwert mit Crash <b>{cents(endValue(stressed))}</b></span><small>{basisLabel(stressed)}</small></p>
      </div>}
      {base && <div className="avd-linked-plots" aria-label="Kapital und Anlageprofil auf derselben Monatsachse">
        <PremiumChart title="Kapital mit und ohne Crash" months={months} selected={inspected} inspect={inspect} eventMonth={event}
          moveEvent={configuration ? markerMonth : undefined}
          series={[
            { label: "Ohne Crash", color: navy, values: normalSeries, dashed: true },
            ...(stressed ? [
              { label: "Mit Crash", color: orange, values: stressSeries },
              { label: "Abstand zum Verlauf ohne Crash", color: orange,
                values: normalSeries.map((v, i) => v === null || stressSeries[i] == null ? null : v - stressSeries[i]!),
                band: { from: stressSeries, to: normalSeries } },
            ] : []),
          ]} />
        <Allocation paths={[path]} product={product} portfolios={[base]} months={months} selected={inspected} inspect={inspect} eventMonth={event} />
      </div>}
    </div>
    {controls}
    {stress && <p className="avd-note avd-desk-foot">Der Soforteffekt liegt nach der normalen Monatsrendite und vor Kosten, Zahlungen und Monatsendaktionen. Kapital beim Ereignis ohne Crash {cents(before)}, unmittelbar danach {cents(after)}.
      {window && index >= 0 && <> Ereignis {Math.abs(monthIndex(window) - monthIndex(event))} Monate {event <= window ? "bis zum" : "nach dem"} angenommenen Auszahlbeginn {monthLabel(window)}.</>}
    </p>}
  </div>;
}

export function PremiumAnalysis({ analysis, snapshot, curveIds, controls, capitalOptions, product, payoutMonth, changeConfiguration }: {
  analysis: Analysis; snapshot: Snapshot | null; curveIds: readonly string[]; controls: ReactNode; capitalOptions: ReactNode; product: ProductDraft | null; payoutMonth: string;
  changeConfiguration: (key: string, value: ProductConfiguration | null) => void;
}) {
  const results = snapshot?.subresults.map((item, i) => ({ ...item, curveId: curveIds[i] })) ?? [];
  if (analysis === "stress") return <Stress results={results} product={product} payoutMonth={payoutMonth} changeConfiguration={changeConfiguration} />;
  return <Capital results={results} controls={controls} options={capitalOptions} />;
}
