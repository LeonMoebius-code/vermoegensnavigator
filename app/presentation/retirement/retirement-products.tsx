import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  comparisonLimit, deathBenefit, emptyProductCriteria, productFinderSourceDate, productPayoutSource, productQuestions,
  products, productSources, sharedComparisonFacts, type SharedComparisonFact, type FinderContext, type Product,
  type ProductCriteria, type ProductId, type ProductQuestionKey,
} from "./product-finder-data";
import { criteriaSummary, evaluateFinder, finderQuestions, fitLabels, type Candidate } from "./product-finder";

export type ProductFinderStep = "entry" | "finder" | "cards" | "comparison";
const featureLabels = { supported: "Ja", absent: "Nein", conditional: "Tarifabhängig", unknown: "Offen", unavailable: "Nicht verfügbar" };
const payoutLabels = { public: "Ja", absent: "Nein", conditional: "Tarifabhängig", open: "Offen" };
const criterionLabels = { requirement: "Muss", wish: "Wunsch", term: "Produktvoraussetzung" };
const unavailableCosts = "Nicht verfügbar";

function ProductCost({ product }: { product: Product }) {
  return <><span>{product.cost ?? unavailableCosts}</span>
    {product.manufacturerCost && <small>Herstellerangabe · {product.manufacturerCost}</small>}
    {product.costNote && <small>{product.costNote}</small>}
  </>;
}

function Guarantee({ product }: { product: Product }) {
  const protection = product.protection;
  if (protection.kind === "open") return <>Offen</>;
  if (protection.kind !== "guarantee") return <>Keine Beitragsgarantie</>;
  return <><strong>{protection.basis}</strong><small>Zum Auszahlbeginn</small></>;
}

function ProtectionTarget({ product }: { product: Product }) {
  if (product.protection.kind !== "target") return <>Kein separates Ziel ausgewiesen</>;
  return <><strong>{new Intl.NumberFormat("de-DE", { style: "percent" }).format(product.protection.rate)} Wertsicherungsziel</strong><small>{product.protection.commitment}</small></>;
}

function PayoutSummary({ product }: { product: Product }) {
  const plan = product.plan.kind === "fund" ? "Fondsauszahlplan" : "Auszahlplan";
  if (product.plan.status !== "public" || !["public", "absent"].includes(product.annuity.status)) {
    return <>{plan} · {payoutLabels[product.plan.status]}<small>Lebenslange Rente · {payoutLabels[product.annuity.status]}</small></>;
  }
  return <>{plan}
    {product.annuity.status === "public" && <> oder lebenslange Rente</>}
    {product.annuity.status === "absent" && <small>Keine lebenslange Rente</small>}
  </>;
}

function PreferenceChecks({ candidate }: { candidate: Candidate }) {
  const checks = candidate.criteria.filter(check => check.kind !== "term" || check.status !== "supported");
  if (!checks.length) return <p>Ohne konkrete Präferenz</p>;
  return <ul className="avd-match-checks">
    {checks.map(check => <li key={check.label}>
      <strong>{check.label} ({criterionLabels[check.kind]}) · {featureLabels[check.status]}</strong>
      {check.status !== "supported" && <small>{check.detail}</small>}
    </li>)}
  </ul>;
}

function ProductDetails({ product, advisor }: { product: Product; advisor: boolean }) {
  const payoutSource = productPayoutSource(product);
  return <div className="avd-product-detail-body">
    <dl>
      <div><dt>Anlagebausteine</dt><dd>{product.fundDetails}</dd></div>
      <div><dt>Todesfall und Vererbbarkeit</dt><dd>{deathBenefit(product)}</dd></div>
      <div><dt>Risiko und Tarifbesonderheiten</dt><dd>{product.risk}</dd></div>
      {product.provider === "Union Investment" && product.protection.kind !== "target"
        && <div><dt>Ablaufmanagement</dt><dd>{product.management}</dd></div>}
      <div><dt>Mindestvertragslaufzeit</dt><dd>{product.minimumTerm}</dd></div>
      {product.costDetails && <div><dt>Kostenbestandteile</dt><dd>{product.costDetails}</dd></div>}
      {product.additionalDetails?.map(({ label, value }) => <div key={label + value}><dt>{label}</dt><dd>{value}</dd></div>)}
      <div><dt>Auszahlungsbedingungen</dt><dd>{product.annuity.description} {product.plan.description}</dd></div>
      {product.protection.kind === "guarantee" && <div><dt>Garantiestichtag</dt><dd>{product.protection.commitment}</dd></div>}
    </dl>
    {advisor && <details className="retirement-help">
      <summary>Fachliche Anlagedetails und Kostenstatus</summary>
      <p>Endgültige Tarif- und Zertifizierungsunterlagen vor der Beratung prüfen.</p>
    </details>}
    <details className="retirement-help">
      <summary>Herstellerquellen</summary>
      <ul className="retirement-product-facts">
        {productSources(product).map(source => <li key={source.url}><a href={source.url}>{source.label}</a></li>)}
        <li><a href={payoutSource.url}>Herstellerquelle zur Auszahlung</a></li>
      </ul>
    </details>
  </div>;
}

function FitLabel({ candidate }: { candidate: Candidate }) {
  const hasEvidence = candidate.criteria.some(check => check.kind !== "term" && check.status === "supported");
  return <span className="avd-fit-label" data-fit={candidate.fit}>
    {candidate.fit === "partial" && hasEvidence ? "Teilweise passend" : fitLabels[candidate.fit]}
  </span>;
}

function ProductCard({ candidate, advisor, checked, countId, showFit, toggle }: {
  candidate: Candidate; advisor: boolean; checked: boolean; countId: string; showFit: boolean; toggle: () => void;
}) {
  const { product } = candidate;
  return <article className="retirement-product avd-product-row" data-testid={`product-${product.id}`}>
    <div className="avd-product-identity"><p>{product.provider}</p><h3>{product.name}</h3>
      {showFit && <FitLabel candidate={candidate} />}
    </div>
    <div className="avd-product-fact"><span>Anlage &amp; Gestaltung</span><div><strong>{product.investment}</strong><small>{product.design}</small></div></div>
    <div className="avd-product-fact"><span>Beitragsgarantie &amp; Wertsicherung</span><div>
      <Guarantee product={product} />
      {product.protection.kind === "target" && <div className="avd-value-target"><ProtectionTarget product={product} /></div>}
    </div></div>
    <div className="avd-product-fact"><span>Auszahlung</span><div><PayoutSummary product={product} /></div></div>
    <div className="avd-product-fact avd-cost-status"><span>Effektivkosten p. a.</span><div><ProductCost product={product} /></div></div>
    <div className="avd-product-pick">
      <label className="retirement-checkbox">
        <input type="checkbox" checked={checked} aria-describedby={countId} onChange={toggle}
          aria-label={`${product.name} auswählen`} />{checked ? "Ausgewählt" : "Produkt auswählen"}
      </label>
    </div>
    {showFit && candidate.criteria.length > 0 && <details className="retirement-help avd-product-match">
      <summary>Wunschabgleich</summary><PreferenceChecks candidate={candidate} />
    </details>}
    <details className="retirement-help avd-product-detail">
      <summary aria-label={`Details und Quellen zu ${product.name}`}>Details</summary>
      <ProductDetails product={product} advisor={advisor} />
    </details>
  </article>;
}

const comparisonRows: readonly {
  title: string; sharedFacts?: readonly SharedComparisonFact[]; wishesOnly?: boolean;
  content: (candidate: Candidate) => ReactNode;
}[] = [
  { title: "Anlage & Gestaltung", content: ({ product }) => <>{product.investment}<small>{product.design}</small></> },
  { title: "Managementansatz", content: ({ product }) => product.managementApproach ?? "Offen" },
  { title: "Eigene Gewichtung", content: ({ product }) => <>{featureLabels[product.weight]}
    {product.etfScope === "fund" && <small>Nur im ETF-Anteil</small>}</> },
  { title: "Freie ETF-Auswahl", content: ({ product }) => <>{featureLabels[product.etf]}
    {product.etfSelection && <small>{product.etfSelection}</small>}
    {product.etfScope === "fund" && <small>Nur im ETF-Anteil.</small>}</> },
  { title: "Anlageaufteilung", content: ({ product }) => product.allocation },
  { title: "Beitragsgarantie", sharedFacts: ["no_announced_contribution_guarantee"], content: ({ product }) => <>
    <Guarantee product={product} />
    {product.protection.kind === "guarantee" && <small>{product.protection.commitment}</small>}
  </> },
  { title: "Wertsicherungsziel", content: ({ product }) => <ProtectionTarget product={product} /> },
  { title: "Effektivkosten p. a.", content: ({ product }) => <ProductCost product={product} /> },
  { title: "Ablaufmanagement", content: ({ product }) => product.management },
  { title: "Umschichtungen", content: ({ product }) => product.switches },
  { title: "Lebenslange Rente", sharedFacts: ["union_fund_payout_without_annuity", "ruv_annuity_or_payout_plan"],
    content: ({ product }) => <>{payoutLabels[product.annuity.status]}<small>{product.annuity.description}</small></> },
  { title: "Auszahlplan", sharedFacts: ["union_fund_payout_without_annuity", "ruv_annuity_or_payout_plan"],
    content: ({ product }) => <>{product.plan.kind === "fund" && product.plan.status === "public" ? "Ja, fondsgebunden" : payoutLabels[product.plan.status]}
      <small>{product.plan.description}</small></> },
  { title: "Auszahlungsdauer", content: ({ product }) => product.payoutTerm },
  { title: "Mindestvertragslaufzeit", content: ({ product }) => product.minimumTerm },
  { title: "Frühester Auszahlungstermin", content: ({ product }) => product.earliestPayout },
  { title: "Abgleich mit Ihren Wünschen", wishesOnly: true, content: candidate => <>
    <FitLabel candidate={candidate} /><PreferenceChecks candidate={candidate} />
  </> },
];

const manufacturerSources = [...new Map(
  products.flatMap(product => [...productSources(product), productPayoutSource(product)])
    .map(source => [source.url, source])
).values()];

function MarketStatus() {
  return <footer className="avd-market-status">
    <strong>Herstellerstand <time dateTime={productFinderSourceDate}>{productFinderSourceDate.split("-").reverse().join(".")}</time></strong>
    <span>Produktmerkmale vorläufig. Verfügbarkeit und Vertriebsfreigabe bei der Bank sind offen. Die Auswahl dient der Orientierung.</span>
    <details className="retirement-help">
      <summary>Quellen</summary>
      <ul className="retirement-product-facts">
        {manufacturerSources.map(source => <li key={source.url}><a href={source.url}>{source.label}</a></li>)}
      </ul>
    </details>
  </footer>;
}

function ProductComparison({ selected, advisor, showFit, toggle }: {
  selected: readonly Candidate[]; advisor: boolean; showFit: boolean; toggle: (product: Product) => void;
}) {
  const [differences, setDifferences] = useState(false);
  const sharedFacts = sharedComparisonFacts(selected.map(({ product }) => product));
  const rows = comparisonRows.filter(row => !row.wishesOnly || showFit).map(row => ({
    ...row, shared: row.sharedFacts?.some(fact => sharedFacts.includes(fact)),
  }));
  return <div className="retirement-product-matrix avd-direct-compare" data-columns={selected.length}>
    {selected.length >= 2 && <label className="retirement-checkbox avd-difference-toggle"><input type="checkbox" checked={differences}
      onChange={event => setDifferences(event.target.checked)} />Nur Unterschiede anzeigen</label>}
    {selected.length > 0 && <ul className="retirement-product-columns retirement-product-selection" aria-label="Gewählte Alternativen">
      {selected.map(({ product }) => <li key={product.id}>
        <strong>{product.name}</strong>
        <button aria-label={`${product.name} abwählen`} onClick={() => toggle(product)}>Abwählen</button>
      </li>)}
    </ul>}
    {selected.length >= 2 && <>
      {rows.filter(row => !differences || !row.shared).map(row => <section key={row.title} className="retirement-product-row">
        <h3>{row.title}</h3>
        {row.shared ? <div className="avd-compare-common">{row.content(selected[0])}</div>
          : <dl className="retirement-product-columns">
            {selected.map(candidate => <div key={candidate.product.id}>
              <dt>{candidate.product.name}</dt><dd>{row.content(candidate)}</dd>
            </div>)}
          </dl>}
      </section>)}
      {differences && sharedFacts.length > 0 && <details className="avd-shared-facts retirement-help">
        <summary>Gemeinsame Merkmale ansehen</summary>
        <ul>{rows.filter(row => row.shared).map(row => <li key={row.title}><strong>{row.title}</strong> {row.content(selected[0])}</li>)}</ul>
      </details>}
      <div className="retirement-product-columns avd-compare-sources">
        {selected.map(candidate => <details className="retirement-help" key={candidate.product.id}>
          <summary>Details und Quellen · {candidate.product.name}</summary>
          <ProductDetails product={candidate.product} advisor={advisor} />
        </details>)}
      </div>
    </>}
  </div>;
}

const questionHelp: Record<ProductQuestionKey, (answers: ProductCriteria) => string> = {
  protection: ({ protection }) => protection === "exclude" ? "Produkte mit Beitragsgarantie werden ausgeschlossen."
    : protection === "atLeast80" || protection === "full"
      ? "Die Garantie gilt für Beiträge und Zulagen zum Auszahlbeginn. Das Vertragsvermögen kann vorher schwanken."
      : "Eine Beitragsgarantie schützt Beiträge und Zulagen zu einem vereinbarten Stichtag.",
  investment: ({ investment }) => investment === "weight" ? "Sie legen die Anteile der vorgegebenen Bausteine fest."
    : investment === "etf" ? "Sie stellen die Anlage aus mehreren verfügbaren ETFs zusammen."
    : "Sie können eine fertige Strategie nutzen oder die Anlage selbst gestalten.",
  payout: ({ payout }) => payout === "compare" ? "Rente und Auszahlplan dürfen aus unterschiedlichen Produkten stammen. Der Vergleichswunsch allein löst keine Vorauswahl aus."
    : payout === "annuity" ? "Ein Produkt ohne lebenslange Rente erfüllt diese Voraussetzung nicht."
    : payout === "payoutPlan" || payout === "plan" ? "Eine Verrentung ist freiwillig. Der Plan wird als Wunsch abgeglichen."
    : payout === "bothOptions" || payout === "bothFund" ? "Die Wahl zwischen Rente und Auszahlplan muss innerhalb desselben Produkts möglich sein."
    : payout === "both" ? "Sie wünschen sich eine lebenslange Rente und einen Fondsauszahlplan im selben Produkt."
    : "Eine Rente läuft lebenslang. Ein Auszahlplan zahlt Guthaben über einen begrenzten Zeitraum aus.",
  scope: () => "Bei Produkten mit Sicherungsvermögen kann die eigene Gestaltung auf den Fondsanteil begrenzt sein.",
  stabilization: ({ stabilization }) => stabilization === "no"
    ? "Bei Standarddepots kann eine abweichende Anlagequote vereinbart werden."
    : "Ein Lebenszyklusmodell kann die Aktienquote vor der Auszahlung senken. Ein Wertsicherungsziel kann unterschritten werden. Eine Beitragsgarantie gilt zum Stichtag.",
};

function FinderInputs({ answers, keys, change }: {
  answers: ProductCriteria; keys: readonly ProductQuestionKey[]; change: (answers: ProductCriteria) => void;
}) {
  const prefix = useId();
  return <div className="avd-finder-inputs">
    <h3>Ihre Wünsche</h3>
    {keys.map(key => {
      const question = productQuestions.find(item => item.key === key)!;
      const id = `${prefix}-${key}`;
      const value = answers[key];
      const choice = value === "none" ? "open" : value === "plan" ? "payoutPlan"
        : value === "bothFund" ? "bothOptions" : value || "open";
      const secondary = key === "payout" && (choice === "payoutPlan" || choice === "bothOptions");
      return <div className="avd-finder-field" key={key} data-follow-up={key === "scope" || undefined}>
        <label htmlFor={id}>{question.title}</label>
        <select id={id} value={choice} aria-describedby={`${id}-help`}
          onChange={event => change({ ...answers, [key]: event.target.value === "open" ? "" : event.target.value })}>
          {question.options.filter(([option]) => option === "both" ? value === "both" : !["none", "plan", "bothFund"].includes(option))
            .map(([option, label]) => <option key={option} value={option}>{label}</option>)}
        </select>
        <small id={`${id}-help`}>{questionHelp[key](answers)}</small>
        {key === "investment" && value && value !== "open" && <label className="retirement-checkbox avd-finder-required">
          <input type="checkbox" checked={answers.investmentRequired}
            onChange={event => change({ ...answers, investmentRequired: event.target.checked })} />
          Diese Anlagegestaltung ist Voraussetzung
        </label>}
        {secondary && <label className="retirement-checkbox avd-finder-required">
          <input type="checkbox" checked={value === "plan" || value === "bothFund"}
            onChange={event => change({ ...answers, payout: event.target.checked
              ? choice === "bothOptions" ? "bothFund" : "plan" : choice })} />
          Der Auszahlplan {choice === "bothOptions" ? "muss" : "soll"} fondsgebunden sein
        </label>}
      </div>;
    })}
    <button className="secondary" onClick={() => change(emptyProductCriteria)}>Wünsche zurücksetzen</button>
  </div>;
}

type FinderResult = ReturnType<typeof evaluateFinder>;
const payoutComparisonNotes = {
  annuity: "Für eine lebenslange Rente gibt es unter den passenden Produkten keine bestätigte Vergleichsalternative.",
  plan: "Für einen Auszahlplan gibt es unter den passenden Produkten keine bestätigte Vergleichsalternative.",
  both: "Für beide Auszahlungsarten fehlen derzeit bestätigte Vergleichsalternativen.",
  alternative: "Ein passendes Produkt bietet beide Auszahlungsarten. Ein zweites passendes Produkt für den Direktvergleich fehlt.",
};

function FinderSummary({ result, answers, context, openMatrix }: {
  result: FinderResult; answers: ProductCriteria; context: FinderContext; openMatrix: () => void;
}) {
  const partial = result.alternatives.filter(candidate => candidate.fit === "partial"
    && candidate.criteria.some(check => check.kind !== "term" && check.status === "supported"));
  const highlights = result.main.length ? result.main : partial;
  const remainingPartials = result.alternatives.filter(candidate => candidate.fit === "partial" && !highlights.includes(candidate)).length;
  return <aside className="avd-finder-summary" aria-label="Produktauswertung">
    <h3>Produktauswertung</h3>
    {context.payoutSource === "model" && context.payout && <p>Modellierter Auszahlbeginn{" "}
      {typeof context.payout === "string" ? context.payout.slice(5) + "/" + context.payout.slice(0, 4)
        : context.payout[0].slice(0, 4)}. Grundlage ist das Sparende aus A2.</p>}
    <div aria-live="polite" aria-atomic="true">
      <p className="avd-finder-outcome">{result.main.length ? `${result.main.length} vollständig passend`
        : result.hasPreference ? "Keine vollständige Übereinstimmung" : "Ohne konkrete Präferenz"}</p>
      {!result.hasPreference && <p>{answers.payout === "compare"
        ? "Die Übersicht zeigt lebenslange Rente und Auszahlplan je Produkt."
        : "Wählen Sie, was Ihnen wichtig ist. Sie können auch direkt alle sechs Produkte ansehen."}</p>}
      {result.payoutComparisonGap && <p>{payoutComparisonNotes[result.payoutComparisonGap]}</p>}
      {highlights.length > 0 && <ul className="avd-finder-highlights">
        {highlights.map(candidate => <li key={candidate.product.id}><strong>{candidate.product.name}</strong><FitLabel candidate={candidate} /></li>)}
      </ul>}
      {result.main.length > comparisonLimit && <p>Wählen Sie bis zu drei der gleichwertigen Treffer selbst aus.</p>}
      {(result.review.length > 0 || result.unfit.length > 0 || remainingPartials > 0) && <p className="avd-finder-totals">
        {remainingPartials > 0 && <span>{remainingPartials} mit Wunschabweichung</span>}
        {result.review.length > 0 && <span>{result.review.length} zu prüfen</span>}
        {result.unfit.length > 0 && <span>{result.unfit.length} mit nicht erfüllter Voraussetzung</span>}
      </p>}
    </div>
    <button className="primary" onClick={openMatrix}>Zur Produktübersicht <span aria-hidden="true">→</span></button>
  </aside>;
}

export function RetirementProducts({ selected, toggleSelection, answers, changeAnswers, context, step, navigate, advisor,
  configuration, selectionMode, applySuggestion, availableProducts, back, next }: {
  selected: readonly ProductId[];
  toggleSelection: (id: ProductId) => boolean;
  answers: ProductCriteria;
  changeAnswers: (answers: ProductCriteria) => void;
  context: FinderContext;
  availableProducts: readonly Product[];
  step: ProductFinderStep;
  navigate: (step: ProductFinderStep) => void;
  advisor: boolean;
  configuration: ReactNode;
  selectionMode: "automatic" | "manual";
  applySuggestion: () => void;
  back: () => void;
  next: () => void;
}) {
  const prefix = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);
  const [refused, setRefused] = useState("");
  const questionKeys = finderQuestions(answers, context, availableProducts);
  const result = evaluateFinder(answers, context, availableProducts);
  const countId = `${prefix}-count`;
  const selectedProducts = result.candidates.filter(({ product }) => selected.includes(product.id));
  const summary = criteriaSummary(answers, questionKeys);
  const finderUsed = result.hasPreference || answers.payout === "compare";
  useEffect(() => {
    if (moveFocus.current) {
      heading.current?.focus();
      moveFocus.current = false;
    }
  }, [step]);

  function move(target: ProductFinderStep) {
    moveFocus.current = true;
    setRefused("");
    navigate(target);
  }

  function toggle(product: Product) {
    if (!toggleSelection(product.id)) {
      setRefused(`${product.name} wurde nicht ausgewählt. Wählen Sie zuerst ein anderes Produkt ab.`);
      return;
    }
    if (step === "comparison") heading.current?.focus();
    setRefused("");
  }

  const countText = selected.length === 0 ? "0 Produkte ausgewählt."
    : selected.length === 1 ? "Ein Produkt ausgewählt." : `${selected.length} von höchstens ${comparisonLimit} Produkten ausgewählt.`;
  const titles = { entry: "Wie möchten Sie starten?", finder: "Passendes Produkt finden",
    cards: "Sechs Produkte im Überblick", comparison: "Ihre Produkte im Vergleich" };

  return <div className="retirement-products avd-a3">
    <section aria-labelledby={`${prefix}-products`}>
      <div className="avd-product-header">
        <h2 ref={heading} tabIndex={-1} id={`${prefix}-products`}>{titles[step]}</h2>
        {step !== "entry" && <div className="retirement-product-actions">
          {step === "comparison" && <button onClick={() => move("cards")}>Zurück zur Produktauswahl</button>}
          {step === "cards" && <button onClick={() => move("finder")}>{finderUsed ? "Wünsche ändern" : "Passendes Produkt finden"}</button>}
          <button onClick={() => move("entry")}>A3-Einstieg</button>
        </div>}
      </div>
      {step === "entry" ? <div className="avd-finder-entries">
        <button aria-label="Passendes Produkt finden" onClick={() => move("finder")}>
          <strong>Passendes Produkt finden</strong><span>Ihre Wünsche eingeben und sofort sehen, welche Produkte dazu passen.</span>
          <b>Finder öffnen <span aria-hidden="true">→</span></b>
        </button>
        <button aria-label="Produkte vergleichen" onClick={() => move("cards")}>
          <strong>Produkte vergleichen</strong><span>Alle sechs Produkte im Überblick und bis zu drei im Direktvergleich.</span>
          <b>Produktübersicht öffnen <span aria-hidden="true">→</span></b>
        </button>
      </div> : <>
        {step === "finder" ? <div className="avd-finder-layout">
          <FinderInputs answers={answers} keys={questionKeys} change={changeAnswers} />
          <FinderSummary result={result} answers={answers} context={context} openMatrix={() => move("cards")} />
        </div> : finderUsed && <details className="retirement-help avd-product-wishes">
          <summary>Ihre Wünsche</summary>
          <ul className="retirement-product-facts">{summary.map(label => <li key={label}>{label}</li>)}</ul>
          <button onClick={() => move("finder")}>Wünsche direkt ändern</button>
        </details>}
        {step !== "finder" && result.payoutComparisonGap && <p className="avd-note">{payoutComparisonNotes[result.payoutComparisonGap]}</p>}
        {context.firstYearContribution !== undefined && context.firstYearContribution < 12000 && <p className="avd-note">
          Die geplanten Eigenbeiträge im ersten Beitragsjahr liegen unter 120 €. Die Fördervoraussetzung und die tatsächlichen Eigenbeiträge sind gesondert zu prüfen.
        </p>}
        {selectionMode === "manual" && <div className="avd-manual-selection">
          <span>Manuelle Auswahl{selected.length > 0 && ". Ihre Auswahl bleibt bei Änderungen erhalten."}</span>
          <button onClick={applySuggestion}>Zur automatischen Auswahl</button>
          {selectedProducts.some(candidate => !["full", "orientation"].includes(candidate.fit)) &&
            <ul className="retirement-product-facts">{selectedProducts.filter(candidate => !["full", "orientation"].includes(candidate.fit))
              .map(candidate => <li key={candidate.product.id}>{candidate.product.name} · <FitLabel candidate={candidate} /></li>)}</ul>}
        </div>}
        <div className="avd-product-command">
          <div className="retirement-product-toolbar">
            <p id={countId} role="status" aria-atomic="true">{countText}
              {selectionMode === "automatic" && selected.length > 0 && " Automatisch vorausgewählt."}
              {refused && ` ${refused}`}
            </p>
            {step !== "comparison" && <button className={step === "cards" ? "primary" : "secondary"}
              disabled={selected.length < 2} aria-describedby={countId} onClick={() => move("comparison")}>Direktvergleich öffnen</button>}
          </div>
        </div>
        {step === "comparison" && <ProductComparison selected={selectedProducts} advisor={advisor} showFit={result.hasCriteria} toggle={toggle} />}
        {step === "cards" && <div className="avd-product-sheet">
          <div className="avd-product-column-headings" aria-hidden="true">
            <span>Produkt</span><span>Anlage &amp; Gestaltung</span><span>Beitragsgarantie &amp; Wertsicherung</span>
            <span>Auszahlung</span><span>Effektivkosten p. a.</span><span>Auswahl</span>
          </div>
          <div className="retirement-product-grid avd-product-overview">
            {[...new Set(result.candidates.map(({ product }) => product.group))].map(group => <section key={group} aria-label={group}>
              <p className="avd-product-group">{group}</p>
              {result.candidates.filter(({ product }) => product.group === group).map(candidate => <ProductCard key={candidate.product.id}
                candidate={candidate} advisor={advisor} showFit={result.hasCriteria}
                checked={selected.includes(candidate.product.id)} countId={countId} toggle={() => toggle(candidate.product)} />)}
            </section>)}
          </div>
        </div>}
        {(step === "cards" || step === "comparison") && configuration}
        <MarketStatus />
      </>}
      <div className="retirement-product-actions avd-a3-footer">
        {(step === "entry" || step === "cards") && <button onClick={back}>Zurück zu Sparen &amp; Förderung</button>}
        <button className={step === "entry" ? "secondary" : "primary"} onClick={next}>Weiter zur Kapitalentwicklung</button>
      </div>
    </section>
  </div>;
}
