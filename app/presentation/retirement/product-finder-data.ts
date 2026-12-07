import { publishedProductCatalog } from "../../domain/retirement/published-product-catalog";
import { productChannelAllowed } from "../../domain/retirement/premium-products";
import type { ModelCatalog } from "../../domain/retirement/model-catalog";
import type { PremiumWorkspace } from "./premium-product-configuration";
import { projectFinderProducts } from "./product-finder-catalog";

export type { FinderContext } from "./product-finder-timing";

/** Reviewed public announcement snapshot for A3 display only. */
export const productFinderSourceDate = publishedProductCatalog.catalog.asOf;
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
      ["no", "Verzicht auf automatische Risikoreduzierung soll möglich sein"],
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
  | { kind: "none" | "open" }
  | { kind: "target"; rate: number }
  | { kind: "guarantee"; level: 80 | 100 }
);
type Payout = { status: "public" | "conditional" | "open" | "absent"; description: string };

export type ProductId = "basis" | "pro" | "garantie" | "ruv-standard" | "ruv-individuell" | "ruv-garantie-80";
export type TermRule = {
  earliest?: string; months?: number; durationUnavailable?: boolean;
  payoutAgeMin?: number; payoutAgeMax?: number; entryAgeMin?: number; entryAgeMax?: number;
  launchMonth?: string; launchEntryAgeMin?: number; reviewMinorEntry?: boolean;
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
  manufacturerCost?: string;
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
const displayOrder: readonly ProductId[] = ["basis", "ruv-standard", "pro", "ruv-individuell", "garantie", "ruv-garantie-80"];
const groups = ["Standardlösungen", "Chancenorientierte Lösungen", "Garantielösungen"] as const;
const unavailable = "Nicht verfügbar";
const baseline = displayOrder.map((id, index): Product => {
  const union = !id.startsWith("ruv-");
  return {
    id, name: id, provider: union ? "Union Investment" : "R+V", group: groups[Math.floor(index / 2)],
    investment: unavailable, design: unavailable, allocation: unavailable, management: unavailable, switches: unavailable,
    fundDetails: unavailable, minimumTerm: unavailable, earliestPayout: unavailable, payoutTerm: unavailable,
    risk: "Der Vertragswert kann während der Laufzeit schwanken.",
    weight: "unavailable", etf: "unavailable", model: "unavailable", stabilization: "unavailable",
    canSkipStabilization: "unavailable", etfScope: "whole", protection: noGuarantee,
    annuity: { status: "open", description: unavailable },
    plan: { status: "open", kind: "generic", description: unavailable },
    payoutSource: union ? "unionPayout" : "ruvOverview",
    sources: union ? ["unionOverview", "unionFaq", "unionContract"]
      : id === "ruv-standard" ? ["ruvOverview", "ruvPress", "ruvCosts"] : ["ruvOverview", "ruvPress"],
  };
});
export const products = projectFinderProducts(baseline, publishedProductCatalog);

export function finderProducts(workspace: PremiumWorkspace | null, catalog: ModelCatalog | null): readonly Product[] {
  if (!workspace?.rights.screen.allowed || !catalog
    || workspace.scope === "public" && !productChannelAllowed(catalog, "display")) return products;
  return projectFinderProducts(products, catalog, workspace.paths);
}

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
    && product.plan.status === "public" && product.plan.kind === first.plan.kind && product.plan.description === first.plan.description
    && product.annuity.status === "public" && product.annuity.description === first.annuity.description))
    facts.push("ruv_annuity_or_payout_plan");
  return facts;
}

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
