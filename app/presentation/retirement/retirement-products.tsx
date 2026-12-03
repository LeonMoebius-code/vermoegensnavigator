import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  comparisonLimit, deathBenefit, featureLabels, payoutLabels, preferenceMatches, productFinderSourceDate,
  productPayoutSource, productQuestions, products, productSources, sharedComparisonFacts, type SharedComparisonFact, type FinderContext, type ProductCriteria, type ProductId, type ProductQuestionKey,
} from "./product-finder-data";

import { criteriaSummary, effectiveProductCriteria, evaluateFinder, finderQuestions, suggestedProducts } from "./product-finder";

type Product = typeof products[number];
export type ProductFinderStep = ProductQuestionKey | "entry" | "cards" | "comparison" | "results";

function Payouts({ product }: { product: Product }) {
  const source = productPayoutSource(product);
  return <>
    <ul className="retirement-product-facts">
      <li><strong>Lebenslange Rente: {payoutLabels[product.annuity.status]}.</strong> {product.annuity.description}</li>
      <li><strong>{product.plan.kind === "fund" ? "Fondsauszahlplan" : "Auszahlplan"}: {payoutLabels[product.plan.status]}.</strong> {product.plan.description}</li>
    </ul>
    <a href={source.url}>Herstellerquelle zur Auszahlung</a>
  </>;
}

function Preferences({ product, answers }: { product: Product; answers: ProductCriteria }) {
  const matches = preferenceMatches(product, answers);
  const rows = [
    ["Schutz", matches.protection],
    ["Anlage", matches.investment],
    ["Auszahlung", matches.payout],
    ["Stabilisierung", matches.stabilization],
  ] as const;
  const unionCombinationMissing = answers.payout === "both" && product.annuity.status === "absent" && product.plan.kind === "fund";
  return <ul className="retirement-product-facts">
    {rows.map(([label, match]) => match && <li key={label}>{label}: <strong>{featureLabels[match]}</strong>
      {label === "Auszahlung" && unionCombinationMissing && <>. Union sieht hier nur den Fondsauszahlplan vor.</>}
    </li>)}
  </ul>;
}

function ProtectionSummary({ product }: { product: Product }) {
  const protection = product.protection;
  if (protection.kind === "none") return <>Keine Beitragsgarantie angekündigt</>;
  if (protection.kind === "target") return <><strong>80 % Wertsicherungsziel</strong><small>Vom Kapital zu Beginn der Stabilisierungsphase. Keine Beitragsgarantie.</small></>;
  if (protection.kind === "guarantee") return <><strong>{protection.basis}</strong><small>Garantie zum Auszahlbeginn angekündigt.</small></>;
  return <>Schutz noch offen</>;
}

function PayoutSummary({ product }: { product: Product }) {
  const annuity = product.annuity.status;
  const plan = product.plan.kind === "fund" ? "Fondsauszahlplan" : "Auszahlplan";
  if (product.plan.status === "public" && annuity === "public") {
    return <><span>Lebenslange Rente oder {plan}</span><small>Beide angekündigt</small></>;
  }
  if (product.plan.status === "public" && annuity === "absent") {
    return <><span>{plan}</span><small>Angekündigt · keine lebenslange Rente</small></>;
  }
  return <><span>{plan}</span><small>{payoutLabels[product.plan.status]}</small><small>Lebenslange Rente: {payoutLabels[annuity]}</small></>;
}

function ProductDetails({ product, answers, advisor, hasWishes }: {
  product: Product; answers: ProductCriteria; advisor: boolean; hasWishes: boolean;
}) {
  const { basis, date, commitment } = product.protection;
  return <div className="avd-product-detail-body">
    <dl>
      <div><dt>Anlage</dt><dd>{product.investment}</dd></div>
      <div><dt>Gestaltung</dt><dd>{product.design}</dd></div>
      <div><dt>Schutz zum Ablauf</dt><dd>{commitment} Bezugsgröße: {basis}. Zeitpunkt: {date}.</dd></div>
      <div><dt>Vorteil</dt><dd>{product.benefit}</dd></div>
      <div><dt>Risiko</dt><dd>{product.risk}</dd></div>
      <div><dt>Auszahlung</dt><dd><Payouts product={product} /></dd></div>
      {productDetailRows.map(([label, field]) => <div key={field}><dt>{label}</dt><dd>{product[field]}</dd></div>)}
      <div><dt>Anlagebausteine</dt><dd>{product.fundDetails}</dd></div>
      <div><dt>Todesfall</dt><dd>{deathBenefit(product)}</dd></div>
      {hasWishes && <div><dt>Ihre Wünsche</dt><dd><Preferences product={product} answers={answers} /></dd></div>}
    </dl>
    <div hidden={!advisor}>
      <details className="retirement-help">
        <summary>Fachliche Anlagedetails und Kostenstatus</summary>
        <p>Endgültige Tarif- und Zertifizierungsunterlagen vor der Beratung prüfen. Vergleichbare Effektivkosten sind für diese Ansicht offen.</p>
      </details>
    </div>
    <ul className="retirement-product-facts">
      {productSources(product).map(source => <li key={source.url}><a href={source.url}>{source.label}</a></li>)}
    </ul>
  </div>;
}

function ProductCard({ product, answers, advisor, hasWishes, checked, countId, toggle }: {
  product: Product; answers: ProductCriteria; advisor: boolean; hasWishes: boolean; checked: boolean; countId: string; toggle: () => void;
}) {
  return <article className="retirement-product avd-product-row" data-testid={`product-${product.id}`}>
    <div className="avd-product-identity"><p>{product.provider}</p><h3>{product.name}</h3></div>
    <div className="avd-product-fact"><span>Anlage</span><div><strong>{product.investment}</strong><small>{product.design}</small></div></div>
    <div className="avd-product-fact"><span>Schutz zum Ablauf</span><div><ProtectionSummary product={product} /></div></div>
    <div className="avd-product-fact"><span>Auszahlung</span><div><PayoutSummary product={product} /></div></div>
    <div className="avd-product-pick">
      <label className="retirement-checkbox">
        <input type="checkbox" checked={checked} aria-describedby={countId} onChange={toggle}
          aria-label={product.name + " für Detailvergleich auswählen"} />Vergleichen
      </label>
    </div>
    <details className="retirement-help avd-product-detail">
      <summary aria-label={`Details und Quellen zu ${product.name}`}>Details</summary>
      <ProductDetails product={product} answers={answers} advisor={advisor} hasWishes={hasWishes} />
    </details>
  </article>;
}

function CompareProtection({ product }: { product: Product }) {
  return <>
    <ProtectionSummary product={product} />
    {product.protection.kind === "target" && <small>Ziel zum Ende der Ansparphase. Der Wert kann unterschritten werden.</small>}
    {product.protection.kind === "guarantee" && <small>{product.protection.level === 80
      ? "Die Garantie gilt erst zum Auszahlbeginn. Der Vertragswert kann vorher schwanken."
      : "Die endgültigen Vertragsbedingungen entscheiden."}</small>}
  </>;
}

function ComparePayout({ product }: { product: Product }) {
  return <>
    <PayoutSummary product={product} />
    {product.plan.kind === "fund" && product.annuity.status === "absent" && <small>Keine Übertragung an einen Versicherer zum Auszahlbeginn innerhalb des Produkts.</small>}
    {product.plan.kind === "generic" && <small>Rentenhöhe offen. Ein Fondsauszahlplan ist nicht bestätigt.</small>}
  </>;
}

const productDetailRows = [
  ["Anlageaufteilung", "allocation"],
  ["Ablaufmanagement", "management"],
  ["Umschichtungen", "switches"],
  ["Mindestvertragslaufzeit", "minimumTerm"],
  ["Auszahlungsdauer", "payoutTerm"],
] as const;

const comparisonRows: readonly {
  title: string; sharedFacts?: readonly SharedComparisonFact[]; wishesOnly?: boolean;
  content: (product: Product, answers: ProductCriteria) => ReactNode;
}[] = [
  { title: "Anlage und ETF-Auswahl", content: product => <>
    <strong>{product.investment}</strong><small>{product.design}</small>
    <small>Eigene ETF-Auswahl: {product.etf === "supported" ? "Angekündigt" : featureLabels[product.etf]}</small>
  </> },
  { title: "Schutz zum Ablauf", sharedFacts: ["no_announced_contribution_guarantee"], content: product => <CompareProtection product={product} /> },
  { title: "Auszahlungsarten", sharedFacts: ["union_fund_payout_without_annuity", "ruv_annuity_or_payout_plan"],
    content: product => <ComparePayout product={product} /> },
  { title: "Vorteile und Risiken", content: product => <><p><strong>Vorteil</strong> {product.benefit}</p><p><strong>Risiko</strong> {product.risk}</p></> },
  ...productDetailRows.map(([title, field]) => ({ title, content: (product: Product) => product[field] })),
  { title: "Abgleich mit Ihren Wünschen", wishesOnly: true, content: (product, answers) => <Preferences product={product} answers={answers} /> },
];

const manufacturerSources = [...new Map(products.flatMap(product => [...productSources(product), productPayoutSource(product)])
  .map(source => [source.url, source])).values()];

function MarketStatus() {
  return <div className="avd-market-status">
    <strong>Herstellerangaben geprüft am <time dateTime={productFinderSourceDate}>{productFinderSourceDate.split("-").reverse().join(".")}</time></strong>
    <span>Produkte angekündigt · Verfügbarkeit bei der Bank offen · Vergleichbare Effektivkosten offen</span>
    <details className="retirement-help">
      <summary>Quellen</summary>
      <ul className="retirement-product-facts">
        {manufacturerSources.map(source => <li key={source.url}><a href={source.url}>{source.label}</a></li>)}
      </ul>
    </details>
  </div>;
}

function ProductComparison({ selected, answers, advisor, hasWishes, toggle }: {
  selected: readonly Product[]; answers: ProductCriteria; advisor: boolean; hasWishes: boolean; toggle: (product: Product) => void;
}) {
  const [differences, setDifferences] = useState(false);
  const sharedFacts = sharedComparisonFacts(selected);
  const rows = comparisonRows.filter(row => !row.wishesOnly || hasWishes).map(row => ({
    ...row, shared: row.sharedFacts?.some(fact => sharedFacts.includes(fact)),
  }));
  return <div className="retirement-product-matrix avd-direct-compare" data-columns={selected.length}>
    <MarketStatus />
    {selected.length >= 2 && <label className="retirement-checkbox avd-difference-toggle"><input type="checkbox" checked={differences}
      onChange={e => setDifferences(e.target.checked)} />Nur Unterschiede anzeigen</label>}
    {selected.length > 0 && <ul className="retirement-product-columns retirement-product-selection" aria-label="Gewählte Alternativen">
      {selected.map(product => <li key={product.id}>
        <strong>{product.name}</strong>
        <button aria-label={`${product.name} abwählen`} onClick={() => toggle(product)}>Abwählen</button>
      </li>)}
    </ul>}
    {selected.length >= 2 && <>
      {rows.filter(row => !differences || !row.shared).map(row => <section key={row.title} className="retirement-product-row">
        <h3>{row.title}</h3>
        {row.shared ? <div className="avd-compare-common">{row.content(selected[0], answers)}</div>
          : <dl className="retirement-product-columns">
            {selected.map(product => <div key={product.id}>
              <dt>{product.name}</dt><dd>{row.content(product, answers)}</dd>
            </div>)}
          </dl>}
      </section>)}
      {differences && sharedFacts.length > 0 && <div className="avd-shared-facts">
        <h3>Das haben die Produkte gemeinsam</h3>
        <ul>{rows.filter(row => row.shared).map(row => <li key={row.title}>{row.content(selected[0], answers)}</li>)}</ul>
      </div>}
      <div className="retirement-product-columns avd-compare-sources">
        {selected.map(product => <details className="retirement-help" key={product.id}>
          <summary>Details und Quellen · {product.name}</summary>
          <ProductDetails product={product} answers={answers} advisor={advisor} hasWishes={hasWishes} />
        </details>)}
      </div>
    </>}
  </div>;
}

type FinderResult = ReturnType<typeof evaluateFinder>;
const criterionLabels = { requirement: "Muss", wish: "Wunsch", term: "Produktvoraussetzung" } as const;

function FinderGroup({ title, candidates, selected, toggle, countId, collapsed = false }: {
  title: string; candidates: FinderResult["main"]; selected: readonly ProductId[];
  toggle: (product: Product) => void; countId: string; collapsed?: boolean;
}) {
  if (!candidates.length) return null;
  const content = <div className="avd-finder-results">{candidates.map(({ product, criteria }) => <article key={product.id}>
    <h4>{product.name}</h4>
    <p>{product.benefit}</p>
    {criteria.length > 0 && <ul className="retirement-product-facts">{criteria.map(({ label, detail, status, kind }) =>
      <li key={label}><strong>{label} ({criterionLabels[kind]}) · {featureLabels[status]}:</strong> {detail}</li>)}</ul>}
    <p><strong>Einschränkung:</strong> {product.risk}</p>
    <label className="retirement-checkbox"><input type="checkbox" checked={selected.includes(product.id)}
      aria-describedby={countId} aria-label={`${product.name} übernehmen`} onChange={() => toggle(product)} />Übernehmen</label>
  </article>)}</div>;
  return collapsed ? <details className="retirement-help avd-finder-group"><summary>{title} ({candidates.length})</summary>{content}</details>
    : <section className="avd-finder-group"><h3>{title}</h3>{content}</section>;
}

export function RetirementProducts({ selected, toggleSelection, answers, changeAnswers, context, step, navigate, advisor,
  configuration, selectionMode, applySuggestion, back, next }: {
  selected: readonly ProductId[];
  toggleSelection: (id: ProductId) => boolean;
  answers: ProductCriteria;
  changeAnswers: (answers: ProductCriteria) => void;
  context: FinderContext;
  step: ProductFinderStep;
  navigate: (step: ProductFinderStep) => void;
  advisor: boolean;
  configuration: ReactNode;
  selectionMode: "untouched" | "automatic" | "manual";
  applySuggestion: (replaceManual?: boolean) => void;
  back: () => void;
  next: () => void;
}) {
  const prefix = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);
  const [refused, setRefused] = useState("");
  const question = productQuestions.find(item => item.key === step);
  const questionKeys = finderQuestions(answers, context);
  const currentQuestion = questionKeys.indexOf(step as ProductQuestionKey);
  const retainedAnswers = effectiveProductCriteria(answers, context);
  const countId = `${prefix}-count`;
  const selectedProducts = products.filter(product => selected.includes(product.id));
  const summary = criteriaSummary(retainedAnswers);
  const hasWishes = summary.length > 0;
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

  function showResults() {
    applySuggestion();
    move("results");
  }

  function toggle(product: Product) {
    if (!toggleSelection(product.id)) {
      setRefused(`${product.name} wurde nicht ausgewählt. Wählen Sie zuerst ein anderes Produkt ab.`);
      return;
    }
    if (step === "comparison") heading.current?.focus();
    setRefused("");
  }

  const countText = selected.length < 2
    ? (step === "comparison" ? "Zur Produktauswahl und mindestens zwei Produkte wählen." : "Wählen Sie zwei oder drei Produkte für den Direktvergleich.")
    : `${selected.length} von höchstens ${comparisonLimit} Produkten ausgewählt.`;
  const result = evaluateFinder(answers, context);
  const proposed = suggestedProducts(result);
  const groups = { selected, toggle, countId };

  return <div className="retirement-products">
    {step === "entry" ? <section aria-labelledby={`${prefix}-entry`}>
      <h2 ref={heading} tabIndex={-1} id={`${prefix}-entry`}>Wie möchten Sie starten?</h2>
      <div className="avd-finder-entries">
        <button aria-label="Passendes Produkt finden" onClick={() => move("protection")}><strong>Passendes Produkt finden</strong><span>Wünsche angeben und begründete Vorschläge erhalten</span><span aria-hidden="true">→</span></button>
        <button aria-label="Produkte direkt vergleichen" onClick={() => move("cards")}><strong>Produkte direkt vergleichen</strong><span>Alle sechs Produkte ansehen und selbst auswählen</span><span aria-hidden="true">→</span></button>
      </div>
      <MarketStatus />
      <div className="retirement-product-actions">
        <button onClick={back}>Zurück zu Sparen & Förderung</button>
        <button onClick={next}>Weiter zur Kapitalentwicklung</button>
      </div>
    </section> : question ? <section className="panel retirement-product-question">
      <h2 ref={heading} tabIndex={-1} id={`${prefix}-question`}>{question.title}</h2>
      <fieldset aria-labelledby={`${prefix}-question`}>
        {question.options.map(([value, label]) => <label key={value} className="retirement-checkbox">
          <input type="radio" name={`${prefix}-${question.key}`} value={value} checked={answers[question.key] === value}
            onChange={() => changeAnswers({ ...answers, [question.key]: value })} />
          {label}
        </label>)}
      </fieldset>
      {question.key === "investment" && answers.investment && answers.investment !== "open" && <label className="retirement-checkbox avd-finder-required">
        <input type="checkbox" checked={answers.investmentRequired}
          onChange={event => changeAnswers({ ...answers, investmentRequired: event.target.checked })} />
        Diese Anlagegestaltung ist Voraussetzung
      </label>}
      {question.key === "scope" && <p className="avd-note">Wenn der Umfang offen bleibt, kann auch ein gestaltbarer Fondsanteil berücksichtigt werden.</p>}
      {question.key === "stabilization" && <p className="avd-note">Hier geht es um eine Senkung des Anlagerisikos vor der Auszahlung, etwa durch ein Lebenszyklusmodell.</p>}
      <div className="retirement-product-actions">
        <button onClick={() => move(questionKeys[currentQuestion - 1] ?? "entry")}>Zurück</button>
        {currentQuestion >= 0 && questionKeys[currentQuestion + 1]
          ? <button className="primary" onClick={() => move(questionKeys[currentQuestion + 1])}>Weiter</button>
          : <button className="primary" onClick={showResults}>Ergebnis anzeigen</button>}
        <button className="secondary" onClick={() => move("cards")}>Alle Produkte ansehen</button>
      </div>
    </section> : <>
      <section aria-labelledby={`${prefix}-products`}>
        <div className="avd-product-header">
          <h2 ref={heading} tabIndex={-1} id={`${prefix}-products`}>{step === "comparison" ? "Ihre Produkte im Vergleich"
            : step === "results" ? "Ergebnis der Produktfindung" : "Sechs Produkte im Überblick"}</h2>
          <div className="retirement-product-actions">
            {step === "comparison" ? <button onClick={() => move("cards")}>Zurück zur Produktauswahl</button> : <>
              <button onClick={() => move("protection")}>{hasWishes ? "Wünsche ändern" : "Passendes Produkt finden"}</button>
              {step === "results" && <button onClick={() => move("cards")}>Alle sechs Produkte ansehen</button>}
              {step === "cards" && (hasWishes || selectionMode === "automatic") && <button onClick={showResults}>Finder-Ergebnis</button>}
            </>}
            <button onClick={() => move("entry")}>A3-Einstieg</button>
          </div>
        </div>
        <div className="avd-product-command">
          {step !== "comparison" && hasWishes && <details className="retirement-help avd-product-wishes">
            <summary>Ihre Wünsche</summary><ul className="retirement-product-facts">
              {summary.map(label => <li key={label}>{label}</li>)}
            </ul>
          </details>}
          <div className="retirement-product-toolbar">
            <p id={countId} role="status" aria-atomic="true">{selected.length === 1 && "Ein Produkt ausgewählt. "}{countText}{refused && ` ${refused}`}</p>
            {step !== "comparison" && <button className="primary" disabled={selected.length < 2} aria-describedby={countId}
              onClick={() => move("comparison")}>Direktvergleich öffnen</button>}
            {step === "results" && selected.length > 0 && <button className="primary" onClick={next}>Weiter zur Kapitalentwicklung</button>}
          </div>
        </div>
        {step === "comparison" ? <ProductComparison selected={selectedProducts} answers={retainedAnswers} advisor={advisor} hasWishes={hasWishes} toggle={toggle} />
          : step === "results" ? <>
            <MarketStatus />
            <p className="avd-note">Qualitative Orientierung anhand der Herstellerankündigungen. Für eine Anlageempfehlung sind Geeignetheit und endgültige Tarifbedingungen separat zu prüfen.</p>
            {context.firstYearContribution !== undefined && context.firstYearContribution < 12000 && <p className="avd-note">
              Die geplanten Eigenbeiträge im ersten Beitragsjahr liegen unter 120 €. R+V nennt diesen jährlichen Mindestbetrag. Prüfen Sie diesen Punkt bei R+V-Alternativen.
            </p>}
            {result.hasCriteria && result.main.length === 0 && <p className="avd-note">
              Kein belegter Haupttreffer für diese Kombination. Prüfen Sie die offenen Merkmale oder passen Sie Ihre Wünsche an.
            </p>}
            {!result.hasCriteria && <p className="avd-note">Ohne Auswahlkriterien stehen die Produkte gleichwertig zur Orientierung.</p>}
            {result.main.length > comparisonLimit && <p className="avd-note">Mehr als drei passende Produkte. Wählen Sie selbst bis zu drei zur Übernahme aus.</p>}
            {selectionMode === "manual" && <p className="avd-note avd-manual-selection">Ihre manuelle Auswahl bleibt bestehen. Prüfen Sie sie anhand des aktuellen Ergebnisses.
              {proposed.length > 0 && <button onClick={() => applySuggestion(true)}>Vorschlag übernehmen</button>}
            </p>}
            {selectionMode === "automatic" && proposed.length > 0 && <p className="avd-note">Die vorgeschlagene Auswahl ist vorausgewählt und kann geändert werden.</p>}
            <FinderGroup title={result.main.length > 1 ? "Passende Alternativen" : "Passendes Produkt"} candidates={result.main} {...groups} />
            <FinderGroup title={result.hasCriteria ? "Weitere Alternativen" : "Produkte im Überblick"} candidates={result.alternatives} {...groups} collapsed={result.main.length > 0} />
            <FinderGroup title="Prüfbedürftige Alternativen" candidates={result.review} {...groups} />
            <FinderGroup title="Muss-Kriterien oder Produktvoraussetzungen nicht erfüllt" candidates={result.unfit} {...groups} collapsed />
          </> : <div className="avd-product-sheet">
            <MarketStatus />
            <div className="avd-product-column-headings" aria-hidden="true"><span>Produkt</span><span>Anlage & Gestaltung</span><span>Schutz zum Ablauf</span><span>Auszahlung</span><span>Auswahl</span></div>
            <div className="retirement-product-grid avd-product-overview">
              {[...new Set(products.map(product => product.group))].map(group => <section key={group} aria-label={group}>
                <p className="avd-product-group">{group}</p>
                {products.filter(product => product.group === group).map(product => <ProductCard key={product.id}
                  product={product} answers={retainedAnswers} advisor={advisor} hasWishes={hasWishes}
                  checked={selected.includes(product.id)} countId={countId} toggle={() => toggle(product)} />)}
              </section>)}
            </div>
          </div>}
        {configuration}
        <div className="retirement-product-actions">
          {step === "cards" && <button onClick={back}>Zurück zu Sparen & Förderung</button>}
          {(step !== "results" || selected.length === 0) && <button className="primary" onClick={next}>Weiter zur Kapitalentwicklung</button>}
        </div>
      </section>
    </>}
  </div>;
}
