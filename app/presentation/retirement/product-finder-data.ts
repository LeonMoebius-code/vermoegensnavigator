export type { FinderContext } from "./product-finder-timing";

/** Reviewed public announcement snapshot for A3 display only. */
export const productFinderSourceDate = "2026-12-04";
export const comparisonLimit = 3;

const sources = {
  unionOverview: {
    label: "Union Investment · Produktübersicht",
    url: "https://www.union-investment.de/familien-und-altersvorsorge/fuers-alter-vorsorgen/altersvorsorgedepot",
  },
  unionFaq: {
    label: "Union Investment · Produktfragen (Oktober 2026)",
    url: "https://www.union-investment.de/familien-und-altersvorsorge/fuers-alter-vorsorgen/antworten/was-ist-fuer-das-altersvorsorgedepot-geplant",
  },
  unionContract: {
    label: "Union Investment · Ablauf des Altersvorsorgedepots",
    url: "https://www.union-investment.de/familien-und-altersvorsorge/fuers-alter-vorsorgen/antworten/wie-funktioniert-das-altersvorsorgedepot",
  },
  unionPayout: {
    label: "Union Investment · Auszahlung aus dem Altersvorsorgedepot",
    url: "https://www.union-investment.de/familien-und-altersvorsorge/fuers-alter-vorsorgen/antworten/wie-funktioniert-die-auszahlung-aus-dem-altersvorsorgedepot",
  },
  ruvOverview: {
    label: "R+V · Produktübersicht",
    url: "https://www.ruv.de/altersvorsorge/private-rentenversicherung/altersvorsorgedepot",
  },
  ruvCosts: {
    label: "R+V · Effektivkostengrenze der Standardlösung",
    url: "https://www.ruv.de/newsroom/pressemitteilungen/2026-12-1-altersvorsorge-eltern",
  },
  ruvPress: {
    label: "R+V · Herstellerankündigung (23.10.2026)",
    url: "https://www.ruv.de/newsroom/pressemitteilungen/2026-10-23-altersvorsorge-testimonial",
  },
} as const;

export const productQuestions = [
  {
    key: "protection",
    title: "Beitragsgarantie",
    options: [
      ["open", "Keine Präferenz"],
      ["none", "Keine Präferenz"],
      ["exclude", "Nur Produkte ohne Beitragsgarantie"],
      ["atLeast80", "Mindestens 80 % der Beiträge und Zulagen"],
      ["full", "100 % der Beiträge und Zulagen"],
    ],
  },
  {
    key: "investment",
    title: "Anlagegestaltung",
    options: [
      ["open", "Keine Präferenz"],
      ["model", "Eine fertige Anlagestrategie nutzen"],
      ["weight", "Vorgegebene Anlagebausteine selbst gewichten"],
      ["etf", "Eigene Auswahl aus dem ETF-Angebot"],
    ],
  },
  {
    key: "payout",
    title: "Auszahlung",
    options: [
      ["open", "Keine Präferenz"],
      ["annuity", "Eine lebenslange Rente muss möglich sein"],
      ["payoutPlan", "Ein befristeter Auszahlplan genügt"],
      ["compare", "Beide Auszahlungsarten vergleichen"],
      ["bothOptions", "Beide Optionen müssen im selben Produkt möglich sein"],
      ["plan", "Fondsauszahlplan"],
      ["bothFund", "Rente und Fondsauszahlplan im selben Produkt"],
      ["both", "Rente und Fondsauszahlplan im selben Produkt gewünscht"],
    ],
  },
  {
    key: "scope",
    title: "Umfang der eigenen Gestaltung",
    options: [
      ["open", "Keine Präferenz"],
      ["fund", "Der Fondsanteil genügt"],
      ["whole", "Das gesamte Vertragsvermögen"],
    ],
  },
  {
    key: "stabilization",
    title: "Automatische Risikoreduzierung",
    options: [
      ["open", "Keine Präferenz"],
      ["yes", "Automatisches Ablaufmanagement gewünscht"],
      ["no", "Verzicht auf Ablaufmanagement soll möglich sein"],
    ],
  },
] as const;

type Question = typeof productQuestions[number];
export type ProductAnswers = { [Q in Question as Q["key"]]: Q["options"][number][0] | "" };
export const emptyProductAnswers: ProductAnswers = { protection: "", investment: "", payout: "", scope: "", stabilization: "" };

export type ProductCriteria = ProductAnswers & { investmentRequired: boolean };
export const emptyProductCriteria: ProductCriteria = { ...emptyProductAnswers, investmentRequired: false };
export type ProductQuestionKey = Question["key"];

export type FeatureStatus = "supported" | "conditional" | "absent" | "unknown" | "unavailable";
type Protection = { basis: string; date: string; commitment: string } & (
  | { kind: "none" | "target" | "open" }
  | { kind: "guarantee"; level: 80 | 100 }
);
type Payout = { status: "public" | "conditional" | "open" | "absent"; description: string };

export type ProductId = "basis" | "pro" | "garantie" | "ruv-standard" | "ruv-individuell" | "ruv-garantie-80";
export type TermRule = {
  earliest?: string; months?: number; durationUnavailable?: boolean;
  payoutAgeMin?: number; payoutAgeMax?: number; entryAgeMin?: number; entryAgeMax?: number;
  reviewEarlierPayout?: boolean; reviewUpperAgeBoundary?: boolean;
  firstYearMinimumCents?: number; annualMaximumCents?: number;
};
export type Product = {
  id: ProductId;
  provider: "Union Investment" | "R+V";
  name: string;
  group: "Standardlösungen" | "Chancenorientierte Lösungen" | "Garantielösungen";
  investment: string;
  managementApproach?: string;
  etfSelection?: string;
  design: string;
  allocation: string;
  management: string;
  switches: string;
  fundDetails: string;
  weight: FeatureStatus;
  etfScope: "whole" | "fund";
  stabilization: FeatureStatus;
  canSkipStabilization: FeatureStatus;
  model: FeatureStatus;
  etf: FeatureStatus;
  protection: Protection;
  annuity: Payout;
  plan: Payout & { kind: "fund" | "generic" };
  payoutSource: "unionPayout" | "ruvOverview";
  minimumTerm: string;
  earliestPayout: string;
  termRule?: TermRule;
  cost?: string;
  costDetails?: string;
  costNote?: string;
  additionalDetails?: readonly { label: string; value: string }[];
  payoutTerm: string;
  risk: string;
  sources: readonly (keyof typeof sources)[];
};

const noGuarantee = {
  kind: "none",
  basis: "Beiträge und Zulagen",
  date: "Beginn der Auszahlphase",
  commitment: "Keine Beitragsgarantie angekündigt.",
} as const;
const unionPayout = {
  annuity: { status: "absent", description: "Union sieht keine produktinterne lebenslange Rente vor, Für eine lebenslange Rente sind ein separater Anbieterwechsel und dessen Bedingungen vor Auszahlbeginn zu klären." },
  plan: { kind: "fund", status: "public", description: "Union beschreibt monatliche Auszahlungen aus dem Fondsvermögen." },
  payoutSource: "unionPayout",
} as const;
const ruvPayout = {
  annuity: { status: "public", description: "R+V kündigt eine lebenslange Rente an. Die individuelle Rentenhöhe ist offen." },
  plan: { kind: "generic", status: "public", description: "R+V nennt einen Auszahlplan als Wahloption zu Beginn der Auszahlphase. Anlagemechanik im Auszahlplan: Nicht verfügbar." },
  payoutSource: "ruvOverview",
} as const;

const fundsOpen = "Konkrete Fonds, ISINs und laufende Fondskosten (TER) für diesen Tarif noch offen.";
const ruvTerm = "Nicht verfügbar";
const ruvRule = { durationUnavailable: true };
const ruvPayoutTerm = "Auszahlplan mindestens bis zum 85. Geburtstag. Konkretes Höchstalter und Rentenhöhe tariflich zu prüfen.";
const unionTerm = "Nicht verfügbar";
const unionPayoutStart = "Frühestens 2029.";
const ruvPayoutStart = "Nicht verfügbar";
const unionEarliest = "2029-01";
const unionAgeWindow = { payoutAgeMin: 65, payoutAgeMax: 70 };

const productEntries: Record<ProductId, Product> = {
  basis: {
    ...unionPayout,
    cost: "Ca. 0,65 %",
    costDetails: "Herstellerplanung: 0,55 % Verwaltungsvergütung p. a., kein Ausgabeaufschlag. Der gesetzliche Deckel für Standardlösungen beträgt 1 % p. a.",
    id: "basis", provider: "Union Investment", name: "UniVorsorge Basis", group: "Standardlösungen",
    investment: "Zwei aktive ETFs für globale Aktien und Anleihen",
    managementApproach: "Aktiv (beide ETFs)",
    design: "Lebenszyklusmodell oder eigene Gewichtung",
    allocation: "Die Aktienquote ist wählbar und kann bis zu 100 % betragen.",
    management: "Im Lebenszyklusmodell sinkt die Aktienquote fünf Jahre vor dem Auszahlbeginn auf 50 % und zwei Jahre vorher auf 30 %.",
    switches: "Gewichtung der vorgegebenen ETFs anpassbar. Tarifliche Grenzen und Konditionen noch offen.",
    fundDetails: fundsOpen,
    model: "supported", weight: "supported", etf: "absent", etfScope: "whole",
    stabilization: "supported", canSkipStabilization: "supported", protection: noGuarantee,
    minimumTerm: unionTerm, earliestPayout: unionPayoutStart, termRule: { ...unionAgeWindow, earliest: unionEarliest },
    payoutTerm: "Fondsauszahlplan bis zum 85. Geburtstag. Konkrete Anpassungsregeln offen.",
    risk: "Beide Bausteine schwanken. Das Ablaufmanagement sichert keinen Mindestbetrag.",
    sources: ["unionOverview", "unionFaq", "unionContract"],
  },
  pro: {
    ...unionPayout,
    id: "pro", provider: "Union Investment", name: "UniVorsorge Pro", group: "Chancenorientierte Lösungen",
    investment: "Aktiver globaler Aktienfonds mit Orientierung am MSCI ACWI",
    managementApproach: "Aktiv",
    design: "Aktienstrategie mit Stabilisierungsphase",
    allocation: "Aktienorientiert vor der Stabilisierungsphase. Konkrete Quoten während der Stabilisierung offen.",
    management: "Stabilisierung ab zehn Jahren vor Auszahlbeginn angekündigt. Angaben zur Abwahl: Nicht verfügbar.",
    switches: "Fondsanlage wird gesteuert. Eine eigene Fondsauswahl ist nicht vorgesehen.",
    fundDetails: fundsOpen,
    model: "supported", weight: "absent", etf: "absent", etfScope: "whole",
    stabilization: "supported", canSkipStabilization: "unavailable",
    protection: {
      kind: "target",
      basis: "80 % des Kapitals zu Beginn der Stabilisierungsphase",
      date: "Ziel für das Ende der Ansparphase",
      commitment: "80-%-Wertsicherungsziel ohne Beitragsgarantie. Der Zielwert kann unterschritten werden.",
    },
    minimumTerm: unionTerm, earliestPayout: unionPayoutStart, termRule: { ...unionAgeWindow, earliest: unionEarliest },
    payoutTerm: "Fondsauszahlplan mindestens bis zum 85. Geburtstag. Konkretes Endalter tariflich zu prüfen.",
    risk: "Aktienverluste und eine Unterschreitung des Wertsicherungsziels sind möglich.",
    sources: ["unionFaq", "unionOverview", "unionContract"],
  },
  garantie: {
    ...unionPayout,
    id: "garantie", provider: "Union Investment", name: "UniVorsorge Garantie", group: "Garantielösungen",
    investment: "Weltweites Aktien- und Anleihenportfolio",
    design: "Automatische Anlagesteuerung für die Beitragsgarantie",
    allocation: "Die Anlage wird auf die Stichtagsgarantie ausgerichtet. Konkrete Aktienquote offen.",
    management: "Sicherungssteuerung für den vollen Beitragserhalt zum Stichtag. Kein separates Wertsicherungsziel ausgewiesen.",
    switches: "Anbieter steuert die Anlage. Eine eigene Fondsauswahl ist nicht vorgesehen.",
    fundDetails: fundsOpen,
    model: "supported", weight: "absent", etf: "absent", etfScope: "whole",
    stabilization: "absent", canSkipStabilization: "absent",
    protection: {
      kind: "guarantee", level: 100,
      basis: "100 % der eingezahlten Beiträge und Zulagen", date: "Beginn der Auszahlphase",
      commitment: "Beitragserhaltungszusage laut Ankündigung. Maßgeblich sind die endgültigen Vertragsbedingungen.",
    },
    minimumTerm: "Fünf Jahre bis zur Auszahlphase.", earliestPayout: "Frühestens 2029 und nach fünf Jahren Vertragslaufzeit.",
    termRule: { ...unionAgeWindow, earliest: unionEarliest, months: 60 },
    payoutTerm: "Fondsauszahlplan mindestens bis zum 85. Geburtstag. Konkretes Endalter tariflich zu prüfen.",
    risk: "Marktschwankungen vor dem Stichtag und begrenzter Spielraum für die Aktienanlage.",
    sources: ["unionOverview", "unionFaq", "unionContract"],
  },
  "ruv-standard": {
    ...ruvPayout,
    cost: "Nicht verfügbar",
    costNote: "Gesetzlicher Kostendeckel: 1 % p. a.",
    id: "ruv-standard", provider: "R+V", name: "R+V-AltersvorsorgeDepot standard", group: "Standardlösungen",
    investment: "Zwei vorgegebene ETFs",
    design: "Eigene Gewichtung vorgegebener ETFs",
    allocation: "Die Aufteilung zwischen den zwei vorgegebenen ETFs ist wählbar. Startgewichte offen.",
    management: "Umsetzung und Abwahl des Ablaufmanagements: Nicht verfügbar.",
    switches: "Aufteilung anpassbar. Häufigkeit und Konditionen für Änderungen tariflich zu prüfen.",
    fundDetails: fundsOpen,
    model: "supported", weight: "supported", etf: "absent", etfScope: "whole",
    stabilization: "unknown", canSkipStabilization: "unknown", protection: noGuarantee,
    minimumTerm: ruvTerm, termRule: ruvRule, earliestPayout: ruvPayoutStart, payoutTerm: ruvPayoutTerm,
    risk: "Marktbedingte Verluste bleiben möglich. Die Fondsauswahl ist vorgegeben.",
    sources: ["ruvOverview", "ruvPress", "ruvCosts"],
  },
  "ruv-individuell": {
    ...ruvPayout,
    id: "ruv-individuell", provider: "R+V", name: "R+V-AltersvorsorgeDepot individuell", group: "Chancenorientierte Lösungen",
    investment: "Elf aktive und passive ETFs",
    managementApproach: "Aktiv und passiv", etfSelection: "3 aktive und 8 passive ETFs",
    design: "Eigene ETF-Auswahl oder fertiges Komfortportfolio",
    allocation: "Aktien, Anleihen, Rohstoffe und Geldmarkt. Gewichte selbst bestimmen oder ein Komfortportfolio wählen.",
    management: "Komfortportfolios angekündigt. Angaben zur automatischen Risikoreduzierung: Nicht verfügbar.",
    switches: "ETF-Auswahl und Aufteilung anpassbar. Häufigkeit und Konditionen tariflich zu prüfen.",
    fundDetails: "Drei aktive und acht passive ETFs angekündigt. Fondsliste, ISINs, TER und Gewichte der Komfortportfolios: Nicht verfügbar.",
    model: "supported", weight: "supported", etf: "supported", etfScope: "whole",
    stabilization: "unknown", canSkipStabilization: "unknown", protection: noGuarantee,
    minimumTerm: ruvTerm, termRule: ruvRule, earliestPayout: ruvPayoutStart, payoutTerm: ruvPayoutTerm,
    risk: "Marktverluste bleiben möglich. Das Risiko hängt von Auswahl und Aufteilung der ETFs ab.",
    sources: ["ruvPress", "ruvOverview"],
  },
  "ruv-garantie-80": {
    ...ruvPayout,
    id: "ruv-garantie-80", provider: "R+V", name: "R+V-AltersvorsorgeGarantie 80", group: "Garantielösungen",
    investment: "Sicherungsvermögen und ETF-Anlage",
    design: "Aufteilung im ETF-Teil anpassbar. Freie ETF-Auswahl tarifabhängig.",
    allocation: "Neue Beiträge fließen in Sicherungsvermögen und ETF-Anlage. Eine feste Aufteilung des gesamten Vertragsvermögens ist offen.",
    management: "Das Sicherungsvermögen stützt die Stichtagsgarantie. Genaue Sicherungssteuerung offen.",
    switches: "Die Aufteilung im ETF-Teil ist anpassbar. Auswahlumfang und Konditionen tariflich zu prüfen.",
    fundDetails: fundsOpen,
    model: "unknown", weight: "conditional", etf: "conditional", etfScope: "fund",
    stabilization: "unknown", canSkipStabilization: "unknown",
    protection: {
      kind: "guarantee", level: 80,
      basis: "80 % der eingezahlten Beiträge und Zulagen", date: "Beginn der Auszahlphase",
      commitment: "Stichtagsgarantie laut Ankündigung. Der Vertragswert kann während der Laufzeit schwanken. Ein jederzeitiger 80-%-Depotboden ist nicht zugesagt.",
    },
    minimumTerm: ruvTerm, termRule: ruvRule, earliestPayout: ruvPayoutStart, payoutTerm: ruvPayoutTerm,
    risk: "Nur der ETF-Anteil nimmt unmittelbar an der ETF-Entwicklung teil. Der Vertragswert kann bis zum Stichtag schwanken.",
    sources: ["ruvPress", "ruvOverview"],
  },
};

export type SharedComparisonFact = "no_announced_contribution_guarantee" | "union_fund_payout_without_annuity" | "ruv_annuity_or_payout_plan";

/** Only explicit, reviewed public facts are comparable. Open text, costs and
 * preference results are not evidence of equivalent tariff conditions. */
export function sharedComparisonFacts(selected: readonly Product[]): readonly SharedComparisonFact[] {
  if (selected.length < 2) return [];
  const first = selected[0];
  const facts: SharedComparisonFact[] = [];
  if (selected.every(product => product.protection.kind === "none"
    && product.protection.basis === noGuarantee.basis && product.protection.date === noGuarantee.date
    && product.protection.commitment === noGuarantee.commitment)) facts.push("no_announced_contribution_guarantee");
  if (selected.every(product => product.provider === "Union Investment" && product.payoutSource === "unionPayout"
    && product.plan.status === "public" && product.plan.kind === "fund" && product.plan.description === first.plan.description
    && product.annuity.status === "absent" && product.annuity.description === first.annuity.description))
    facts.push("union_fund_payout_without_annuity");
  if (selected.every(product => product.provider === "R+V" && product.payoutSource === "ruvOverview"
    && product.plan.status === "public" && product.plan.kind === "generic" && product.plan.description === first.plan.description
    && product.annuity.status === "public" && product.annuity.description === first.annuity.description))
    facts.push("ruv_annuity_or_payout_plan");
  return facts;
}

const displayOrder: readonly ProductId[] = ["basis", "ruv-standard", "pro", "ruv-individuell", "garantie", "ruv-garantie-80"];
export const products = displayOrder.map(id => productEntries[id]);

export function productSources(product: Product) {
  return product.sources.map(key => sources[key]);
}

export function productPayoutSource(product: Product) {
  return sources[product.payoutSource];
}

export function deathBenefit(product: Product) {
  return product.provider === "Union Investment"
    ? "Offenes Depotguthaben ist grundsätzlich vererbbar. Ob die Förderung erhalten bleibt, hängt vom Empfänger und dem Übertragungsweg ab."
    : "Vor Auszahlbeginn ist eine Leistung an Bezugsberechtigte vorgesehen. Bei Rentenzahlung richten sich weitere Todesfallleistungen nach der Vereinbarung.";
}

const payoutMatch: Record<Payout["status"], FeatureStatus> = {
  public: "supported",
  conditional: "conditional",
  open: "unknown",
  absent: "absent",
};

function ownData(value: unknown, key: PropertyKey): unknown {
  if (value === null || typeof value !== "object") return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && Object.hasOwn(descriptor, "value") ? descriptor.value : undefined;
}

function readAnswer<Q extends Question>(answers: unknown, question: Q): Q["options"][number][0] | "" | undefined {
  if (Array.isArray(answers)) return undefined;
  const value = ownData(answers, question.key);
  if (value === "") return "";
  return question.options.find(([option]) => value === option)?.[0];
}

export function nextProductAnswers(input: unknown, current: ProductAnswers): ProductAnswers | null {
  const protection = readAnswer(input, productQuestions[0]);
  const investment = readAnswer(input, productQuestions[1]);
  const payout = readAnswer(input, productQuestions[2]);
  const scope = readAnswer(input, productQuestions[3]);
  const stabilization = readAnswer(input, productQuestions[4]);
  if (protection === undefined || investment === undefined || payout === undefined || scope === undefined || stabilization === undefined) return null;
  if (current.protection === protection && current.investment === investment && current.payout === payout
    && current.scope === scope && current.stabilization === stabilization) return current;
  return { protection, investment, payout, scope, stabilization };
}

/** Reject a malformed selection as a whole. Keep valid selections in display order. */
export function nextProductSelection(input: unknown, current: readonly ProductId[]): readonly ProductId[] | null {
  if (!Array.isArray(input) || input.length > comparisonLimit) return null;
  const ids = new Set<ProductId>();
  for (let index = 0; index < input.length; index++) {
    const value = ownData(input, index);
    const id = displayOrder.find(candidate => candidate === value);
    if (id === undefined || ids.has(id)) return null;
    ids.add(id);
  }
  const next = displayOrder.filter(id => ids.has(id));
  return next.length === current.length && next.every(id => current.includes(id)) ? current : next;
}

export function preferenceMatches(product: Product, answers: unknown) {
  const investment = readAnswer(answers, productQuestions[1]);
  const scope = readAnswer(answers, productQuestions[3]);
  const stabilization = readAnswer(answers, productQuestions[4]);
  const customization = investment === "etf" ? product.etf : product.weight;
  return {
    protection: protectionMatch(product.protection, readAnswer(answers, productQuestions[0])),
    investment: investment === "model" ? product.model : investment === "etf" || investment === "weight"
      ? scope === "whole" && product.etfScope === "fund" ? "absent" as const : customization
      : investment === undefined ? "unknown" as const : null,
    payout: payoutPreference(product, readAnswer(answers, productQuestions[2])),
    stabilization: stabilization === "yes" ? product.stabilization : stabilization === "no" ? product.canSkipStabilization : null,
  };
}

function protectionMatch(protection: Product["protection"], preference: ProductAnswers["protection"] | undefined): FeatureStatus | null {
  if (preference === "" || preference === "open" || preference === "none") return null;
  if (preference === "exclude") return protection.kind === "open" ? "unknown"
    : protection.kind === "guarantee" ? "absent" : "supported";
  if (preference !== "atLeast80" && preference !== "full") return "unknown";
  if (protection.kind === "open") return "unknown";
  if (protection.kind !== "guarantee") return "absent";
  return preference === "atLeast80" || (preference === "full" && protection.level === 100) ? "supported" : "absent";
}

function payoutPreference(product: Product, preference: ProductAnswers["payout"] | undefined): FeatureStatus | null {
  if (preference === "" || preference === "open" || preference === "compare") return null;
  if (preference === undefined) return "unknown";
  const annuity = payoutMatch[product.annuity.status];
  if (preference === "annuity") return annuity;
  const plan = payoutMatch[product.plan.status];
  if (preference === "payoutPlan") return plan;
  const fundPlan = product.plan.kind === "fund" || plan === "absent" ? plan : "unknown";
  if (preference === "plan") return fundPlan;
  const second = preference === "bothOptions" ? plan : fundPlan;
  if (annuity === "absent" || second === "absent") return "absent";
  if (annuity === "unknown" || second === "unknown") return "unknown";
  return annuity === "conditional" || second === "conditional" ? "conditional" : "supported";
}
