import { monthIndex } from "../../domain/retirement/premium-calendar";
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
const isOpen = (check: Criterion) => check.status === "conditional" || check.status === "unknown" || check.status === "unavailable";
const payoutRequired = (payout: ProductCriteria["payout"]) => payout === "annuity" || payout === "bothOptions" || payout === "bothFund";
const hasCustomScope = (investment: ProductCriteria["investment"]) => investment === "etf" || investment === "weight";

function preferenceLabel(key: ProductQuestionKey, value: string) {
  const question = productQuestions.find(item => item.key === key);
  return question?.options.find(([option]) => option === value)?.[1];
}

export function criteriaSummary(answers: ProductCriteria, visibleQuestions: readonly ProductQuestionKey[] = []) {
  const keys: ProductQuestionKey[] = ["protection", "investment", "scope", "payout", "stabilization"];
  return keys.flatMap(key => {
    if (key === "scope" && !hasCustomScope(answers.investment)) return [];
    const value = answers[key];
    const label = preferenceLabel(key, value || "open");
    const neutral = !value || value === "open" || value === "none";
    if (!label || (neutral && !visibleQuestions.includes(key))) return [];
    const required = (key === "investment" || key === "scope") && answers.investmentRequired
      || key === "payout" && payoutRequired(answers.payout)
      || key === "protection" && value !== "" && value !== "open" && value !== "none";
    const title = productQuestions.find(question => question.key === key)?.title;
    return [`${title} · ${label}${required ? " (Muss)" : ""}`];
  });
}

function rangeStatus(low: number, high: number, minimum = -Infinity, maximum = Infinity): FeatureStatus {
  if (low > high) return "unknown";
  if (low >= minimum && high <= maximum) return "supported";
  return high < minimum || low > maximum ? "absent" : "unknown";
}

export function termChecks(product: Product, context: FinderContext, hasPreference: boolean): Criterion[] {
  const { start, existingContract, payout, birth, payoutAge, timingIssue, firstYearContribution, fullContributionYear } = context;
  const checks: Criterion[] = [];
  const add = (label: string, status: FeatureStatus, detail: string) => {
    checks.push({ label, kind: "term", status, detail });
  };
  if (timingIssue) add("Geplanter Auszahlbeginn", "unknown", timingIssue);
  const rule = product.termRule;
  if (!rule) return checks;

  const startMonth = start ? monthIndex(start) : null;
  if (rule.launchMonth && !existingContract && (startMonth !== null || hasPreference)) {
    const status = startMonth === null ? "unknown" : rangeStatus(startMonth, startMonth, monthIndex(rule.launchMonth));
    add("Frühester Vertragsbeginn", status, status === "absent"
      ? "Der geplante Neuabschluss liegt vor der Markteinführung."
      : status === "unknown" ? "Der geplante Beginn des Neuvertrags ist offen."
        : "Der geplante Neuabschluss liegt ab der Markteinführung.");
  }

  const validContribution = typeof firstYearContribution === "number"
    && Number.isSafeInteger(firstYearContribution) && firstYearContribution >= 0;
  if (rule.firstYearMinimumCents !== undefined) {
    if (!validContribution && hasPreference) {
      add("Tariflicher Mindestbeitrag", "unknown", "Der Eigenbeitrag für das erste Beitragsjahr ist offen.");
    } else if (validContribution && firstYearContribution < rule.firstYearMinimumCents) {
      add("Tariflicher Mindestbeitrag", fullContributionYear ? "absent" : "conditional",
        "Den Mindestbeitrag anhand der eindeutig zugeordneten Eigenbeiträge des Beitragsjahrs prüfen.");
    }
  }
  if (rule.annualMaximumCents !== undefined) {
    if (!validContribution && hasPreference) {
      add("Tariflicher Höchstbeitrag", "unknown", "Der Eigenbeitrag für das erste Beitragsjahr ist offen.");
    } else if (validContribution && firstYearContribution > rule.annualMaximumCents) {
      add("Tariflicher Höchstbeitrag", "absent", "Die geplanten Eigenbeiträge überschreiten den tariflichen Jahreshöchstbeitrag.");
    }
  }

  if (rule.durationUnavailable && hasPreference) {
    add("Mindestvertragslaufzeit", "unavailable", "Nicht verfügbar");
  }
  const payoutRange = typeof payout === "string" ? [payout, payout] as const : payout;
  const payoutMonths = payoutRange ? [monthIndex(payoutRange[0]), monthIndex(payoutRange[1])] as const : null;
  if (rule.earliest && (payoutMonths || hasPreference)) {
    const status = payoutMonths ? rangeStatus(payoutMonths[0], payoutMonths[1], monthIndex(rule.earliest)) : "unknown";
    add("Frühester Auszahlungstermin", status, status === "absent"
      ? "Der geplante Auszahlbeginn liegt vor dem frühesten regulären Auszahlbeginn."
      : product.earliestPayout);
  }
  if (rule.months && (payoutMonths || hasPreference)) {
    const status = startMonth !== null && payoutMonths
      ? rangeStatus(payoutMonths[0] - startMonth, payoutMonths[1] - startMonth, rule.months) : "unknown";
    add("Mindestvertragslaufzeit", status, startMonth === null
      ? "Der maßgebliche Vertragsbeginn ist offen." : product.minimumTerm);
  }
  if (rule.payoutAgeMin !== undefined || rule.payoutAgeMax !== undefined) {
    if (!payoutMonths && !timingIssue && hasPreference && !rule.earliest && !rule.months) {
      add("Geplanter Auszahlbeginn", "unknown", "Der geplante Auszahlbeginn ist offen.");
    }
    if (payoutMonths) {
      const [low, high] = payoutMonths;
      const min = (rule.payoutAgeMin ?? -Infinity) * 12, max = (rule.payoutAgeMax ?? Infinity) * 12;
      const ages = payoutAge !== undefined ? [payoutAge * 12, payoutAge * 12]
        : birth ? [low - monthIndex(birth[1]), high - monthIndex(birth[0])] : null;
      const status = !ages || (rule.reviewEarlierPayout && ages[0] < min)
        || (rule.reviewUpperAgeBoundary && ages[0] <= max && ages[1] >= max)
        ? "unknown" : rangeStatus(ages[0], ages[1], min, max);
      if (hasPreference || status === "absent") add("Alter bei Auszahlbeginn", status,
        status === "absent" ? "Das Alter bei Auszahlbeginn liegt außerhalb des angekündigten Altersfensters."
          : "Das Alter bei Auszahlbeginn anhand des Geburts- und Auszahlmonats prüfen.");
    }
  }
  if (rule.entryAgeMin !== undefined || rule.entryAgeMax !== undefined || rule.reviewMinorEntry) {
    // The dates are only known to the month. A birthday in the contract month may come after signing.
    const ages = start && birth ? [
      monthIndex(start) - monthIndex(birth[1]) - (start.slice(5) === birth[1].slice(5) ? 1 : 0),
      monthIndex(start) - monthIndex(birth[0]),
    ] as const : null;
    if (rule.entryAgeMin !== undefined || rule.entryAgeMax !== undefined) {
      const status = ages ? rangeStatus(...ages, (rule.entryAgeMin ?? -Infinity) * 12, (rule.entryAgeMax ?? Infinity) * 12 + 11) : "unknown";
      if (hasPreference || status === "absent") add("Eintrittsalter", status, "Das tarifliche Eintrittsalter ist am Vertragsbeginn maßgeblich.");
    }
    if (ages && ages[0] < 18 * 12 && rule.reviewMinorEntry) {
      const launchMinimum = rule.launchMonth === start ? rule.launchEntryAgeMin : undefined;
      add("Abschluss für Minderjährige", launchMinimum !== undefined ? rangeStatus(...ages, launchMinimum * 12) : "unknown",
        launchMinimum !== undefined ? `Zum Produktstart ist der Abschluss erst ab ${launchMinimum} möglich.`
          : "Ob ein Abschluss für Minderjährige möglich ist, ist für diesen Tarif und Termin offen.");
    }
  }
  return checks;
}

function candidateFor(product: Product, answers: ProductCriteria, context: FinderContext): Candidate {
  const match = preferenceMatches(product, answers);
  const criteria: Criterion[] = [];
  if (match.protection) criteria.push({ label: "Beitragsgarantie", status: match.protection, kind: "requirement",
    detail: product.protection.kind === "guarantee"
      ? `${product.protection.basis} zum Auszahlbeginn.` : product.protection.commitment });
  if (match.investment) criteria.push({ label: "Anlagegestaltung", status: match.investment, kind: answers.investmentRequired ? "requirement" : "wish",
    detail: hasCustomScope(answers.investment) && answers.scope === "whole" && product.etfScope === "fund"
      ? "Eigene Gestaltung nur im Fondsanteil." : product.design });
  if (match.payout) criteria.push({ label: "Auszahlung", status: match.payout,
    kind: payoutRequired(answers.payout) ? "requirement" : "wish",
    detail: answers.payout === "annuity" ? product.annuity.description
      : answers.payout === "both" || answers.payout === "bothOptions" || answers.payout === "bothFund"
        ? `${product.annuity.description} ${product.plan.description}` : product.plan.description });
  if (match.stabilization) criteria.push({ label: "Risikoreduzierung", status: match.stabilization, kind: "wish", detail: product.management });
  const hasPreference = criteria.length > 0;
  criteria.push(...termChecks(product, context, hasPreference));
  const wishMiss = criteria.some(check => check.kind === "wish" && check.status === "absent");
  const needsReview = criteria.some(check => isOpen(check) && (check.kind !== "term" || !wishMiss));
  const fit = isExcluded(criteria) ? "blocked" : needsReview ? "review"
    : wishMiss ? "partial" : hasPreference ? "full" : "orientation";
  return { product, criteria, fit };
}

export function finderQuestions(answers: ProductCriteria, context: FinderContext, availableProducts: readonly Product[] = products): ProductQuestionKey[] {
  const withoutFollowUps = { ...answers, scope: "" as const, stabilization: "" as const };
  const possible = (criteria: ProductCriteria) => availableProducts.filter(product =>
    candidateFor(product, criteria, context).fit !== "blocked");
  const keys: ProductQuestionKey[] = ["protection", "investment"];
  if (hasCustomScope(answers.investment) && possible(withoutFollowUps).some(product =>
    product.etfScope === "fund" && preferenceMatches(product, withoutFollowUps).investment !== "absent")) keys.push("scope");
  keys.push("payout");
  const remaining = possible({ ...answers, stabilization: "" });
  const stabilizationDiffers = remaining.some(product => product.stabilization === "supported" || product.canSkipStabilization === "supported")
    && new Set(remaining.map(product => `${product.stabilization}/${product.canSkipStabilization}`)).size > 1;
  if (stabilizationDiffers) keys.push("stabilization");
  return keys;
}

export function nextProductCriteria(input: ProductCriteria, current: ProductCriteria): ProductCriteria | null {
  const answers = nextProductAnswers(input, current);
  if (!answers || typeof input.investmentRequired !== "boolean") return null;
  const sameInvestment = answers.investment === current.investment;
  const investmentRequired = sameInvestment && answers.investment !== "" && answers.investment !== "open" && input.investmentRequired;
  const scope = hasCustomScope(answers.investment) ? answers.scope : "";
  if (answers === current && investmentRequired === current.investmentRequired && scope === current.scope) return current;
  return { ...answers, protection: answers.protection === "none" ? "open" : answers.protection, investmentRequired, scope };
}

export function evaluateFinder(answers: ProductCriteria, context: FinderContext, availableProducts: readonly Product[] = products) {
  const candidates = availableProducts.map(product => candidateFor(product, answers, context));
  const hasPreference = candidates.some(candidate => candidate.criteria.some(check => check.kind !== "term"));
  const main = candidates.filter(candidate => candidate.fit === "full");
  return {
    candidates,
    hasPreference,
    main,
    alternatives: candidates.filter(candidate => candidate.fit === "partial" || candidate.fit === "orientation"),
    review: candidates.filter(candidate => candidate.fit === "review"),
    unfit: candidates.filter(candidate => candidate.fit === "blocked"),
    hasCriteria: candidates.some(candidate => candidate.fit !== "orientation"),
    payoutComparisonGap: answers.payout === "compare" ? comparisonGap(
      hasPreference ? main : candidates.filter(({ product }) =>
        termChecks(product, context, true).every(check => check.status === "supported")),
    ) : null,
  };
}

function comparisonGap(candidates: readonly Candidate[]): "both" | "annuity" | "plan" | "alternative" | null {
  const annuities = candidates.filter(({ product }) => product.annuity.status === "public");
  const plans = candidates.filter(({ product }) => product.plan.status === "public");
  if (annuities.length === 0 && plans.length === 0) return "both";
  if (annuities.length === 0) return "annuity";
  if (plans.length === 0) return "plan";
  return annuities.some(annuity => plans.some(plan => plan !== annuity)) ? null : "alternative";
}

export function suggestedProducts(result: ReturnType<typeof evaluateFinder>): readonly ProductId[] {
  return result.main.length <= comparisonLimit ? result.main.map(({ product }) => product.id) : [];
}
