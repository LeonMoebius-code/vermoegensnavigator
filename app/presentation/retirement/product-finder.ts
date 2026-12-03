import {
  comparisonLimit, nextProductAnswers, preferenceMatches, productQuestions, products,
  type FeatureStatus, type FinderContext, type Product, type ProductCriteria, type ProductId, type ProductQuestionKey,
} from "./product-finder-data";

type Criterion = { label: string; status: FeatureStatus; detail: string; required: boolean };
type Candidate = { product: Product; criteria: Criterion[] };
const checkRequired = ({ criteria }: Candidate) => criteria.filter(check => check.required);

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
    return { label, required: true, status: "absent", detail: "Der geplante Auszahlbeginn liegt vor dem angekündigten Start der Auszahlphase." };
  }
  if (!rule.months) return null;
  if (!start) return { label, required: true, status: "unknown", detail: product.minimumTerm };
  const monthNumber = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  const fits = monthNumber(payout) - monthNumber(start) >= rule.months;
  return { label, required: true, status: fits ? "supported" : "absent",
    detail: fits ? "Der Plan berücksichtigt die angekündigte Fünfjahresfrist." : "Der Plan unterschreitet die angekündigte Fünfjahresfrist." };
}

function candidateFor(product: Product, answers: ProductCriteria, context: FinderContext): Candidate {
  const match = preferenceMatches(product, answers);
  const criteria: Criterion[] = [];
  if (match.protection) criteria.push({ label: "Schutz", status: match.protection, required: true,
    detail: product.protection.kind === "guarantee"
      ? `${product.protection.basis} zum Auszahlbeginn angekündigt.` : product.protection.commitment });
  if (match.investment) criteria.push({ label: "Anlage", status: match.investment, required: answers.investmentRequired, detail: product.design });
  if (match.payout) criteria.push({ label: "Auszahlung", status: match.payout,
    required: answers.payout === "annuity", detail: answers.payout === "annuity" ? product.annuity.description : product.plan.description });
  if (match.stabilization) criteria.push({ label: "Stabilisierung", status: match.stabilization, required: false, detail: product.management });
  const term = termCheck(product, context);
  if (term) criteria.push(term);
  return { product, criteria };
}

export function finderQuestions(answers: ProductCriteria, context: FinderContext): ProductQuestionKey[] {
  const withoutFollowUps = { ...answers, scope: "" as const, stabilization: "" as const };
  const possible = (criteria: ProductCriteria) => products.filter(product =>
    checkRequired(candidateFor(product, criteria, context)).every(check => check.status !== "absent"));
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
  const hasCriteria = criteriaSummary(answers).length > 0 || candidates.some(candidate =>
    candidate.criteria.some(check => check.label === "Geplanter Auszahlbeginn" && check.status === "absent"));
  const unfit = candidates.filter(candidate => checkRequired(candidate).some(check => check.status === "absent"));
  const viable = candidates.filter(candidate => !unfit.includes(candidate));
  const supported = viable.filter(candidate => checkRequired(candidate).every(check => check.status === "supported"));
  // One alternative leads another only if it confirms all of its wishes and at least one more.
  const wishes = (candidate: Candidate) => candidate.criteria.filter(check => !check.required && check.status === "supported")
    .map(check => check.label);
  const confirmed = supported.map(candidate => ({ candidate, wishes: wishes(candidate) }));
  const hasRequired = candidates.some(candidate => candidate.criteria.some(check => check.required));
  const main = hasCriteria ? confirmed.filter(entry => (hasRequired || entry.wishes.length > 0) && !confirmed.some(other =>
    other.wishes.length > entry.wishes.length && entry.wishes.every(wish => other.wishes.includes(wish))))
    .map(({ candidate }) => candidate) : [];
  return {
    main,
    alternatives: supported.filter(candidate => !main.includes(candidate)),
    review: viable.filter(candidate => !supported.includes(candidate)),
    unfit,
    hasCriteria,
  };
}

export function suggestedProducts(result: ReturnType<typeof evaluateFinder>): readonly ProductId[] {
  return result.main.length <= comparisonLimit ? result.main.map(({ product }) => product.id) : [];
}
