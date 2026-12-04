import {
  comparisonLimit, nextProductAnswers, preferenceMatches, productQuestions, products,
  type FeatureStatus, type FinderContext, type Product, type ProductCriteria, type ProductId, type ProductQuestionKey,
} from "./product-finder-data";

type Criterion = { label: string; status: FeatureStatus; detail: string; kind: "requirement" | "wish" | "term" };
export type Fit = "full" | "partial" | "review" | "blocked" | "orientation";
export const fitLabels: Record<Fit, string> = {
  full: "Vollständig passend", partial: "Wunschabweichung", review: "Zu prüfen",
  blocked: "Voraussetzung nicht erfüllt", orientation: "Ohne konkrete Präferenz",
};
export type Candidate = { product: Product; criteria: Criterion[]; fit: Fit };
const isExcluded = (criteria: Criterion[]) => criteria.some(check => check.kind !== "wish" && check.status === "absent");
const isOpen = (check: Criterion) => check.status === "conditional" || check.status === "unknown";
const payoutRequired = (payout: ProductCriteria["payout"]) => payout === "annuity" || payout === "bothOptions" || payout === "bothFund";

function preferenceLabel(key: ProductQuestionKey, value: string) {
  const question = productQuestions.find(item => item.key === key);
  return question?.options.find(([option]) => option === value)?.[1];
}

export function criteriaSummary(answers: ProductCriteria, keys: readonly ProductQuestionKey[], includeNeutral = false) {
  return keys.flatMap(key => {
    const value = answers[key];
    const label = preferenceLabel(key, value || "open");
    if (!label || (!includeNeutral && (!value || value === "open" || value === "none"))) return [];
    const required = (key === "investment" || key === "scope") && answers.investmentRequired
      || key === "payout" && payoutRequired(answers.payout)
      || key === "protection" && value !== "" && value !== "open" && value !== "none";
    const title = productQuestions.find(question => question.key === key)?.title;
    return [`${title} · ${label}${required ? " (Muss)" : ""}`];
  });
}

function termChecks(product: Product, { start, payout, firstYearContribution }: FinderContext, hasPreference: boolean): Criterion[] {
  const checks: Criterion[] = [];
  if (product.provider === "R+V" && firstYearContribution !== undefined && firstYearContribution < 12000) {
    checks.push({ label: "Mindestbeitrag", kind: "term", status: "conditional",
      detail: "R+V nennt 120 € jährlich. Prüfen Sie den geplanten Eigenbeitrag im ersten Beitragsjahr." });
  }
  const rule = product.termRule;
  if (!rule) return checks;
  const label = "Geplanter Auszahlbeginn";
  if (!payout) {
    if (hasPreference) checks.push({ label, kind: "term", status: "unknown", detail: product.earliestPayout + " Der geplante Monat ist offen." });
    return checks;
  }
  if (rule.earliest && payout < rule.earliest) {
    return [...checks, { label, kind: "term", status: "absent", detail: "Der geplante Auszahlbeginn liegt vor dem angekündigten Start der Auszahlphase." }];
  }
  if (!rule.months) return checks;
  if (!start) return [...checks, { label, kind: "term", status: "unknown", detail: product.minimumTerm + " Der geplante Sparbeginn ist offen." }];
  const monthNumber = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  const fits = monthNumber(payout) - monthNumber(start) >= rule.months;
  return [...checks, { label, kind: "term", status: fits ? "supported" : "absent",
    detail: fits ? "Der Plan berücksichtigt die angekündigte Fünfjahresfrist." : "Der Plan unterschreitet die angekündigte Fünfjahresfrist." }];
}

function candidateFor(product: Product, answers: ProductCriteria, context: FinderContext): Candidate {
  const match = preferenceMatches(product, answers);
  const criteria: Criterion[] = [];
  if (match.protection) criteria.push({ label: "Beitragsgarantie", status: match.protection, kind: "requirement",
    detail: product.protection.kind === "guarantee"
      ? `${product.protection.basis} zum Auszahlbeginn.` : product.protection.commitment });
  if (match.investment) criteria.push({ label: "Anlagegestaltung", status: match.investment, kind: answers.investmentRequired ? "requirement" : "wish",
    detail: answers.scope === "whole" && product.etfScope === "fund" ? "Eigene Gestaltung nur im Fondsanteil." : product.design });
  if (match.payout) criteria.push({ label: "Auszahlung", status: match.payout,
    kind: payoutRequired(answers.payout) ? "requirement" : "wish",
    detail: answers.payout === "annuity" ? product.annuity.description
      : answers.payout === "both" || answers.payout === "bothOptions" || answers.payout === "bothFund"
        ? `${product.annuity.description} ${product.plan.description}` : product.plan.description });
  if (match.stabilization) criteria.push({ label: "Risikoreduzierung", status: match.stabilization, kind: "wish", detail: product.management });
  const hasPreference = criteria.length > 0;
  criteria.push(...termChecks(product, context, hasPreference));
  const fit = isExcluded(criteria) ? "blocked" : criteria.some(isOpen) ? "review"
    : criteria.some(check => check.status === "absent") ? "partial" : hasPreference ? "full" : "orientation";
  return { product, criteria, fit };
}

export function finderQuestions(answers: ProductCriteria, context: FinderContext): ProductQuestionKey[] {
  const withoutFollowUps = { ...answers, scope: "" as const, stabilization: "" as const };
  const possible = (criteria: ProductCriteria) => products.filter(product =>
    candidateFor(product, criteria, context).fit !== "blocked");
  const keys: ProductQuestionKey[] = ["protection", "investment"];
  if ((answers.investment === "etf" || answers.investment === "weight") && possible(withoutFollowUps).some(product =>
    product.etfScope === "fund" && preferenceMatches(product, withoutFollowUps).investment !== "absent")) keys.push("scope");
  keys.push("payout");
  const remaining = possible({ ...withoutFollowUps, scope: keys.includes("scope") ? answers.scope : "" });
  const stabilizationDiffers = remaining.some(product => product.stabilization === "supported" || product.canSkipStabilization === "supported")
    && new Set(remaining.map(product => `${product.stabilization}/${product.canSkipStabilization}`)).size > 1;
  if (stabilizationDiffers) keys.push("stabilization");
  return keys;
}

export function effectiveProductCriteria(answers: ProductCriteria, context: FinderContext): ProductCriteria {
  const keys = finderQuestions(answers, context);
  const scope = keys.includes("scope") ? answers.scope : "";
  const stabilization = keys.includes("stabilization") ? answers.stabilization : "";
  return scope === answers.scope && stabilization === answers.stabilization ? answers : { ...answers, scope, stabilization };
}

export function nextProductCriteria(input: ProductCriteria, current: ProductCriteria, context: FinderContext): ProductCriteria | null {
  const answers = nextProductAnswers(input, current);
  if (!answers || typeof input.investmentRequired !== "boolean") return null;
  const sameInvestment = answers.investment === current.investment;
  const investmentRequired = sameInvestment && answers.investment !== "" && answers.investment !== "open" && input.investmentRequired;
  if (answers === current && investmentRequired === current.investmentRequired) return effectiveProductCriteria(current, context);
  const next = { ...answers, protection: answers.protection === "none" ? "open" as const : answers.protection,
    investmentRequired, scope: sameInvestment ? answers.scope : "" as const };
  return effectiveProductCriteria(next, context);
}

export function evaluateFinder(input: ProductCriteria, context: FinderContext) {
  const answers = effectiveProductCriteria(input, context);
  const candidates = products.map(product => candidateFor(product, answers, context));
  const hasPreference = candidates.some(candidate => candidate.criteria.some(check => check.kind !== "term"));
  return {
    candidates,
    hasPreference,
    main: candidates.filter(candidate => candidate.fit === "full"),
    alternatives: candidates.filter(candidate => candidate.fit === "partial" || candidate.fit === "orientation"),
    review: candidates.filter(candidate => candidate.fit === "review"),
    unfit: candidates.filter(candidate => candidate.fit === "blocked"),
    hasCriteria: candidates.some(candidate => candidate.fit !== "orientation"),
  };
}

export function suggestedProducts(result: ReturnType<typeof evaluateFinder>): readonly ProductId[] {
  return result.main.length <= comparisonLimit ? result.main.map(({ product }) => product.id) : [];
}
