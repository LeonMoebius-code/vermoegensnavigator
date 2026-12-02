import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  comparisonLimit, costLabel, featureLabels, payoutLabels, preferenceMatches, productFinderSourceDate,
  productPayoutSource, productQuestions, products, productSources, sharedComparisonFacts, type SharedComparisonFact, type ProductAnswers, type ProductId,
} from "./product-finder-data";

type Product = typeof products[number];
export type ProductFinderStep = 0 | 1 | 2 | "cards" | "comparison";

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

function Preferences({ product, answers }: { product: Product; answers: ProductAnswers }) {
  const matches = preferenceMatches(product, answers);
  const rows = [
    ["Schutz", matches.protection],
    ["Anlage", matches.investment],
    ["Auszahlung", matches.payout],
  ] as const;
  const unionCombinationMissing = answers.payout === "both" && product.annuity.status === "absent" && product.plan.kind === "fund";
  return <ul className="retirement-product-facts">
    {rows.map(([label, match]) => match && <li key={label}>{label}: <strong>{featureLabels[match]}</strong>
      {label === "Auszahlung" && unionCombinationMissing && <>. Union sieht hier nur den Fondsauszahlplan vor.</>}
    </li>)}
  </ul>;
}

const investmentHeadlines: Record<ProductId, string> = {
  basis: "Zwei aktive ETFs mit Ablaufmanagement",
  pro: "Weltweiter Aktienfonds",
  garantie: "Aktien und Anleihen mit Sicherung",
  "ruv-standard": "Zwei vorgegebene ETFs",
  "ruv-individuell": "Eigene ETF-Auswahl oder fertiges Portfolio",
  "ruv-garantie-80": "Sicherungsvermögen und ETFs",
};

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
  product: Product; answers: ProductAnswers; advisor: boolean; hasWishes: boolean;
}) {
  const { basis, date, commitment } = product.protection;
  return <div className="avd-product-detail-body">
    <dl>
      <div><dt>Anlage</dt><dd>{product.investment}</dd></div>
      <div><dt>Schutz zum Ablauf</dt><dd>{commitment} Bezugsgröße: {basis}. Zeitpunkt: {date}.</dd></div>
      <div><dt>Vorteil</dt><dd>{product.benefit}</dd></div>
      <div><dt>Risiko</dt><dd>{product.risk}</dd></div>
      <div><dt>Auszahlung</dt><dd><Payouts product={product} /></dd></div>
      <div><dt>Was ist noch offen?</dt><dd>{product.limits}</dd></div>
      {hasWishes && <div><dt>Ihre Wünsche</dt><dd><Preferences product={product} answers={answers} /></dd></div>}
    </dl>
    <div hidden={!advisor}>
      <details className="retirement-help">
        <summary>Fachliche Anlagedetails und Kostenstatus</summary>
        <p>{product.investmentDetails}</p>
        <p>{costLabel(product.costs)}</p>
      </details>
    </div>
    <ul className="retirement-product-facts">
      {productSources(product).map(source => <li key={source.url}><a href={source.url}>{source.label}</a></li>)}
    </ul>
  </div>;
}

function ProductCard({ product, answers, advisor, hasWishes, checked, countId, toggle }: {
  product: Product; answers: ProductAnswers; advisor: boolean; hasWishes: boolean; checked: boolean; countId: string; toggle: () => void;
}) {
  return <article className="retirement-product avd-product-row" data-testid={`product-${product.id}`}>
    <div className="avd-product-identity"><p>{product.provider}</p><h3>{product.name}</h3></div>
    <div className="avd-product-fact"><span>Anlage</span><strong>{investmentHeadlines[product.id]}</strong></div>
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
    {product.plan.kind === "fund" && product.annuity.status === "absent" && <small>Keine Übertragung an einen Versicherer zum Auszahlbeginn.</small>}
    {product.plan.kind === "generic" && <small>Rentenhöhe offen. Ein Fondsauszahlplan ist nicht bestätigt.</small>}
  </>;
}

const comparisonRows: readonly {
  title: string; sharedFacts?: readonly SharedComparisonFact[]; wishesOnly?: boolean;
  content: (product: Product, answers: ProductAnswers) => ReactNode;
}[] = [
  { title: "Anlage und ETF-Auswahl", content: product => <>
    <strong>{investmentHeadlines[product.id]}</strong>
    <small>Eigene ETF-Auswahl: {product.etf === "supported" ? "Angekündigt" : featureLabels[product.etf]}</small>
  </> },
  { title: "Schutz zum Ablauf", sharedFacts: ["no_announced_contribution_guarantee"], content: product => <CompareProtection product={product} /> },
  { title: "Auszahlungsarten", sharedFacts: ["union_fund_payout_without_annuity", "ruv_annuity_or_payout_plan"],
    content: product => <ComparePayout product={product} /> },
  { title: "Vorteile und Risiken", content: product => <><p><strong>Vorteil</strong> {product.benefit}</p><p><strong>Risiko</strong> {product.risk}</p></> },
  { title: "Was ist noch offen?", content: product => product.limits },
  { title: "Abgleich mit Ihren Wünschen", wishesOnly: true, content: (product, answers) => <Preferences product={product} answers={answers} /> },
];

const manufacturerSources = [...new Map(products.flatMap(product => [...productSources(product), productPayoutSource(product)])
  .map(source => [source.url, source])).values()];

function MarketStatus() {
  return <div className="avd-market-status">
    <strong>Herstellerangaben vom <time dateTime={productFinderSourceDate}>{productFinderSourceDate.split("-").reverse().join(".")}</time></strong>
    <span>Produkte angekündigt · Verfügbarkeit bei der Bank offen · Tarifkosten noch nicht öffentlich bekannt</span>
    <details className="retirement-help">
      <summary>Quellen</summary>
      <ul className="retirement-product-facts">
        {manufacturerSources.map(source => <li key={source.url}><a href={source.url}>{source.label}</a></li>)}
      </ul>
    </details>
  </div>;
}

function ProductComparison({ selected, answers, advisor, hasWishes, toggle }: {
  selected: readonly Product[]; answers: ProductAnswers; advisor: boolean; hasWishes: boolean; toggle: (product: Product) => void;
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

export function RetirementProducts({ selected, toggleSelection, answers, changeAnswers, step, navigate, advisor, configuration, back, next }: {
  selected: readonly ProductId[];
  toggleSelection: (id: ProductId) => boolean;
  answers: ProductAnswers;
  changeAnswers: (answers: ProductAnswers) => void;
  step: ProductFinderStep;
  navigate: (step: ProductFinderStep) => void;
  advisor: boolean;
  configuration: ReactNode;
  back: () => void;
  next: () => void;
}) {
  const prefix = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);
  const [refused, setRefused] = useState("");
  const question = typeof step === "number" ? productQuestions[step] : null;
  const countId = `${prefix}-count`;
  const selectedProducts = products.filter(product => selected.includes(product.id));
  const hasWishes = answers.protection === "atLeast80" || answers.protection === "full"
    || Boolean(answers.investment && answers.investment !== "open") || Boolean(answers.payout && answers.payout !== "open");
  useEffect(() => {
    if (moveFocus.current) {
      heading.current?.focus();
      moveFocus.current = false;
    }
  }, [step]);

  function move(next: ProductFinderStep) {
    moveFocus.current = true;
    setRefused("");
    navigate(next);
  }

  function toggle(product: Product) {
    if (!toggleSelection(product.id)) {
      setRefused(`${product.name} wurde nicht ausgewählt. Wählen Sie zuerst ein anderes Produkt ab.`);
      return;
    }
    // The focused control disappears after removing a column.
    if (step === "comparison") heading.current?.focus();
    setRefused("");
  }

  const countText = selected.length < 2
    ? (step === "comparison" ? "Zur Produktauswahl und mindestens zwei Produkte wählen." : "Wählen Sie zwei oder drei Produkte für den Direktvergleich.")
    : `${selected.length} von höchstens ${comparisonLimit} Produkten ausgewählt.`;

  return <div className="retirement-products">
    {question && typeof step === "number" ? <section className="panel retirement-product-question">
      <p className="avd-kicker">Ihre Wünsche · {step + 1} von {productQuestions.length}</p>
      <h2 ref={heading} tabIndex={-1} id={`${prefix}-question`}>{question.title}</h2>
      <fieldset aria-labelledby={`${prefix}-question`}>
        {question.options.map(([value, label]) => <label key={value} className="retirement-checkbox">
          <input type="radio" name={`${prefix}-${question.key}`} value={value} checked={answers[question.key] === value}
            onChange={() => changeAnswers({ ...answers, [question.key]: value })} />
          {label}
        </label>)}
      </fieldset>
      <div className="retirement-product-actions">
        {step > 0 && <button onClick={() => move(step === 2 ? 1 : 0)}>Zurück</button>}
        {step < 2
          ? <button className="primary" onClick={() => move(step === 0 ? 1 : 2)}>Weiter</button>
          : <button className="primary" onClick={() => move("cards")}>Produkte anzeigen</button>}
        {step < 2 && <button className="secondary" onClick={() => move("cards")}>Alle Produkte ansehen</button>}
      </div>
    </section> : <>
      <section aria-labelledby={`${prefix}-products`}>
        <div className="avd-product-header">
          <h2 ref={heading} tabIndex={-1} id={`${prefix}-products`}>{step === "comparison" ? "Ihre Produkte im Vergleich" : "Sechs Produkte im Überblick"}</h2>
          <div className="retirement-product-actions">
            {step === "comparison" ? <button onClick={() => move("cards")}>Zurück zur Produktauswahl</button>
              : <button onClick={() => move(0)}>{Object.values(answers).some(Boolean) ? "Wünsche ändern" : "Wünsche angeben"}</button>}
          </div>
        </div>
        <div className="avd-product-command">
          {step === "cards" && Object.values(answers).some(Boolean) && <details className="retirement-help avd-product-wishes">
            <summary>Ihre Wünsche</summary><dl className="retirement-product-answers">
              {productQuestions.map(item => <div key={item.key}><dt>{item.title}</dt>
                <dd>{item.options.find(([value]) => value === answers[item.key])?.[1] ?? "Keine Angabe"}</dd></div>)}
            </dl>
          </details>}
          <div className="retirement-product-toolbar">
            <p id={countId} role="status" aria-atomic="true">{selected.length < 2 && selected.length > 0 && "Ein Produkt ausgewählt. "}{countText}{refused && ` ${refused}`}</p>
            {step === "cards" && <button className="primary" disabled={selected.length < 2} aria-describedby={countId}
              onClick={() => move("comparison")}>Direktvergleich öffnen</button>}
          </div>
        </div>
        {step === "comparison" ? <ProductComparison selected={selectedProducts} answers={answers} advisor={advisor} hasWishes={hasWishes} toggle={toggle} />
          : <div className="avd-product-sheet">
            <MarketStatus />
            <div className="avd-product-column-headings" aria-hidden="true"><span>Produkt</span><span>Anlage</span><span>Schutz zum Ablauf</span><span>Auszahlung</span><span>Auswahl</span></div>
            <div className="retirement-product-grid avd-product-overview">{products.map(product => <ProductCard key={product.id}
              product={product} answers={answers} advisor={advisor} hasWishes={hasWishes} checked={selected.includes(product.id)} countId={countId} toggle={() => toggle(product)} />)}</div>
          </div>}
        {configuration}
        <div className="retirement-product-actions">
          {step === "cards" && <button onClick={back}>Zurück zu Sparen & Förderung</button>}
          <button className="primary" onClick={next}>Weiter zur Kapitalentwicklung</button>
        </div>
      </section>
    </>}
  </div>;
}
