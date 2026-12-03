import {
  comparisonLimit, nextProductAnswers, preferenceMatches, productQuestions, products,
  type FeatureStatus, type FinderContext, type Product, type ProductCriteria, type ProductId, type ProductQuestionKey,
} from "./product-finder-data";

type Criterion = { label: string; status: FeatureStatus; detail: string; kind: "requirement" | "wish" | "term" };
type Candidate = { product: Product; criteria: Criterion[] };
const isExcluded = ({ criteria }: Candidate) => criteria.some(check => check.kind !== "wish" && check.status === "absent");

export function preferenceLabel(key: ProductQuestionKey, value: string) {
  const question = productQuestions.find(item => item.key === key);
  return question?.options.find(([option]) => option === value)?.[1];
}

export function criteriaSummary(answers: ProductCriteria) {
  return productQuestions.flatMap(({ key }) => {
    const value = answers[key];
    const label = value && value !== "open" && value !== "none" && preferenceLabel(key, value);
    return label ? [key === "investment" && answers.investmentRequired ? `${label} (Muss)` : label] : [];
  });
}

function termCheck(product: Product, { start, payout }: FinderContext): Criterion | null {
  const rule = product.termRule;
  if (!payout) return null;
  const label = "Geplanter Auszahlbeginn";
  if (!rule) return null;
  if (rule.earliest && payout < rule.earliest) {
    return { label, kind: "term", status: "absent", detail: "Der geplante Auszahlbeginn liegt vor dem angekündigten Start der Auszahlphase." };
  }
  if (!rule.months) return null;
  if (!start) return { label, kind: "term", status: "unknown", detail: product.minimumTerm };
  const monthNumber = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  const fits = monthNumber(payout) - monthNumber(start) >= rule.months;
  return { label, kind: "term", status: fits ? "supported" : "absent",
    detail: fits ? "Der Plan berücksichtigt die angekündigte Fünfjahresfrist." : "Der Plan unterschreitet die angekündigte Fünfjahresfrist." };
}

function candidateFor(product: Product, answers: ProductCriteria, context: FinderContext): Candidate {
  const match = preferenceMatches(product, answers);
  const criteria: Criterion[] = [];
  if (match.protection) criteria.push({ label: "Schutz", status: match.protection, kind: "requirement",
    detail: product.protection.kind === "guarantee"
      ? `${product.protection.basis} zum Auszahlbeginn angekündigt.` : product.protection.commitment });
  if (match.investment) criteria.push({ label: "Anlage", status: match.investment, kind: answers.investmentRequired ? "requirement" : "wish", detail: product.design });
  if (match.payout) criteria.push({ label: "Auszahlung", status: match.payout,
    kind: answers.payout === "annuity" ? "requirement" : "wish", detail: answers.payout === "annuity" ? product.annuity.description : product.plan.description });
  if (match.stabilization) criteria.push({ label: "Stabilisierung", status: match.stabilization, kind: "wish", detail: product.management });
  const term = termCheck(product, context);
  if (term) criteria.push(term);
  return { product, criteria };
}

export function finderQuestions(answers: ProductCriteria, context: FinderContext): ProductQuestionKey[] {
  const withoutFollowUps = { ...answers, scope: "" as const, stabilization: "" as const };
  const possible = (criteria: ProductCriteria) => products.filter(product =>
    !isExcluded(candidateFor(product, criteria, context)));
  const keys: ProductQuestionKey[] = ["protection", "investment", "payout"];
  if ((answers.investment === "etf" || answers.investment === "weight") && possible(withoutFollowUps).some(product =>
    product.etfScope === "fund" && preferenceMatches(product, withoutFollowUps).investment !== "absent")) keys.push("scope");
  const remaining = possible({ ...answers, stabilization: "" });
  const stabilizationDiffers = remaining.some(product => product.stabilization === "supported" || product.canSkipStabilization === "supported")
    && new Set(remaining.map(product => `${product.stabilization}/${product.canSkipStabilization}`)).size > 1;
  if (stabilizationDiffers) keys.push("stabilization");
  return keys;
}

export function effectiveProductCriteria(answers: ProductCriteria, context: FinderContext): ProductCriteria {
  const keys = finderQuestions(answers, context);
  return { ...answers, scope: keys.includes("scope") ? answers.scope : "", stabilization: keys.includes("stabilization") ? answers.stabilization : "" };
}

export function nextProductCriteria(input: ProductCriteria, current: ProductCriteria): ProductCriteria | null {
  const answers = nextProductAnswers(input, current);
  if (!answers || typeof input.investmentRequired !== "boolean") return null;
  const sameInvestment = answers.investment === current.investment;
  const investmentRequired = Boolean(sameInvestment && answers.investment && answers.investment !== "open" && input.investmentRequired);
  if (answers === current && investmentRequired === current.investmentRequired) return current;
  return { ...answers, investmentRequired, scope: sameInvestment ? answers.scope : "" };
}

export function evaluateFinder(input: ProductCriteria, context: FinderContext) {
  const answers = effectiveProductCriteria(input, context);
  const candidates = products.map(product => candidateFor(product, answers, context));
  const hasRequirements = candidates.some(candidate => candidate.criteria.some(check => check.kind === "requirement"));
  const hasWishes = candidates.some(candidate => candidate.criteria.some(check => check.kind === "wish"));
  const hasCriteria = hasRequirements || hasWishes || candidates.some(candidate =>
    candidate.criteria.some(check => check.kind === "term" && check.status !== "supported"));
  const unfit = candidates.filter(isExcluded);
  const viable = candidates.filter(candidate => !unfit.includes(candidate));
  const review = viable.filter(candidate => candidate.criteria.some(check => check.status === "conditional" || check.status === "unknown"));
  const supported = viable.filter(candidate => !review.includes(candidate));
  const eligible = supported.map(candidate => ({
    candidate,
    wishes: candidate.criteria.filter(check => check.kind === "wish" && check.status === "supported").map(check => check.label),
  })).filter(({ wishes }) => hasWishes ? wishes.length > 0 : hasRequirements);

  // One alternative leads another only if it confirms all of its wishes and at least one more.
  const main = eligible.filter(entry => !eligible.some(other =>
    other.wishes.length > entry.wishes.length && entry.wishes.every(wish => other.wishes.includes(wish))))
    .map(({ candidate }) => candidate);
  return {
    main,
    alternatives: supported.filter(candidate => !main.includes(candidate)),
    review,
    unfit,
    hasCriteria,
  };
}

export function suggestedProducts(result: ReturnType<typeof evaluateFinder>): readonly ProductId[] {
  return result.main.length <= comparisonLimit ? result.main.map(({ product }) => product.id) : [];
}
