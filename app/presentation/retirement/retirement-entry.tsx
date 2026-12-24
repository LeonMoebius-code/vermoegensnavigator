import { DEFAULT_NET_PERSONAL } from "./payout-net-panel";
import { newPremiumIdentity } from "../../domain/retirement/premium-contract";
import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { directGrantRuleContext } from "../../domain/retirement/direct-grant-rules";
import { euro, invalidateGrantReview } from "./direct-grant-adapter";
import { oldRiesterRuleContext } from "../../domain/retirement/old-riester-grant-rules";
import { changeOldMode, changeOldYear, emptyOldDraft, oldContribution, oldRuleId, previewComparison, previewOldGrant,
  type Comparison, type NewScenario, type OldDraft, type OldField, type OldPreview, type NewPreview } from "./old-riester-adapter";
import { RiesterStockPanel, invalidateStockFromB } from "./riester-stock-panel";
import { emptyRiesterJourney, RiesterJourney } from "./riester-journey";
import { RetirementProducts, type ProductFinderStep } from "./retirement-products";
import { emptyProductCriteria, finderProducts, nextProductSelection, type FinderContext, type ProductCriteria, type ProductId } from "./product-finder-data";
import { finderTiming } from "./product-finder-timing";
import { criteriaSummary, evaluateFinder, fitLabels, nextProductCriteria, suggestedProducts } from "./product-finder";
import type { RetirementCapital, CapitalView } from "./retirement-capital";
import { CapitalDevelopmentPanel } from "./capital-development-panel";
import { DEFAULT_CAPITAL_TERMS, type CapitalTerms } from "./capital-development";
import { StressDevelopmentPanel } from "./stress-development-panel";
import { START_STRESS_SETTINGS } from "./stress-development";
import { DEFAULT_PAYOUT, PayoutPanel } from "./payout-panel";
import type { PayoutProofs } from "./payout-basis";
import { analyses, type Analysis } from "./premium-analysis";
import { bindCapitalConfirmations, editCustomerCapital, emptyCustomerPlan, incompleteYearMessage, editMonthlyContribution, paymentYear, revokeCapitalConfirmations, validBirthYear, validContributionYear, type ChangeCustomerPlan, type CustomerPlan } from "./customer-plan-adapter";
import { RetirementAdvisorFunding } from "./retirement-advisor-funding";
import { RetirementSavings } from "./retirement-savings";
import { invalidateAnswer, RetirementInformation, RetirementQuestions } from "./retirement-questions";
import { emptyRetirementAnswers, fundingCheck, type RetirementAnswers } from "./funding-check";
import type { CapitalRun } from "./projection-adapter";
import { DEFAULT_TIMELINE_DRAFT, resolvePremiumTimeline, type TimelineDraft } from "./premium-timeline";
import { PremiumModelPanel, createModelController } from "./premium-model-panel";
import { DEFAULT_PREMIUM_TERMS, currentBoundFunding, effectiveOwnPayments, grantOpeningCurrent, hypothesisBinding, importBoundFunding, matchingFunding, retainHypothesis, selectSavingsFunding, selectScenarioFunding, timedPaymentBasis, type BoundFundingEvidence, type PremiumTerms, type SelectedFunding } from "./premium-plan-adapter";
import { savingsFundingYears } from "./savings-funding";

import { jsonHash } from "../../domain/case/recovery-hash";
import { modelCatalog } from "../../domain/retirement/model-catalog";
import { productChannelAllowed } from "../../domain/retirement/premium-products";
import { readFundingEvidence } from "../../domain/retirement/premium-funding-input";
import { PUBLIC_MODEL_RIGHTS } from "../../domain/retirement/premium-session";
import { PremiumTimelinePanel } from "./premium-timeline-panel";
import { PremiumProductPanel } from "./premium-product-panel";
import { productPathKey, type Configurations, type PremiumWorkspace, type ProductConfiguration } from "./premium-product-configuration";
import { FundingEvidencePanel } from "./premium-funding-evidence-panel";

const emptyFinder = {
  selected: [] as readonly ProductId[],
  answers: emptyProductCriteria,
  mode: "automatic" as "automatic" | "manual",
};

export interface RetirementNavigation { confirmDiscard: () => boolean }
const discardMessage = "Ungespeicherten Altersvorsorgeentwurf verwerfen? Alle Vorsorgeeingaben gehen verloren. Allgemeine Vermögensfälle bleiben erhalten.";
const switchMessage = "Zum Riester-Bestand wechseln? Ihre Eingaben bleiben in dieser Sitzung erhalten. Die aktuelle A4-Vorschau und ihre Modellbestätigungen werden zurückgesetzt.";
const bonusNotice = "Einmalbonus gesondert zu prüfen; in den angezeigten Förderbeträgen nicht enthalten.";
const modelNotice = "Jahresbezogene Modellrechnung, keine individuelle Förderzusage. Einmalbonus gesondert prüfen.";
const monthNames = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
function Help({ children }: { children: ReactNode }) {
  return <details className="retirement-help"><summary>Was bedeutet das?</summary><p>{children}</p></details>;
}

const steps = [
  { id: "a1", label: "A1 Fördercheck", title: "Ihre Situation und Förderung" },
  { id: "a2", label: "A2 Sparen & Förderung", title: "Ihr Beitrag und Ihre Förderung" },
  { id: "a3", label: "A3 Produktvergleich", title: "Produkte für Ihre Altersvorsorge" },
  { id: "a4", label: "A4 Kapitalentwicklung", title: "Ihre mögliche Kapitalentwicklung" },
  { id: "a5", label: "A5 Auszahlung", title: "Ihr Auszahlplan" },
] as const;
type AStep = typeof steps[number]["id"];
type Step = AStep | "choice" | "b1" | "b2" | "b3";


/** The entire draft lives here; unmount discards it. */
export const RetirementEntry = forwardRef<RetirementNavigation, {
  workspace?: PremiumWorkspace;
  referenceCapital?: { View: ComponentType<React.ComponentProps<typeof RetirementCapital>>; calculate: (plan: CustomerPlan) => CapitalRun };
}>(function RetirementEntry({ workspace, referenceCapital }, ref) {
  const catalog = useMemo(() => workspace ? modelCatalog(workspace.catalog, "internal") : null, [workspace?.catalog]);
  const allowedWorkspace = workspace && catalog && (workspace.scope === "internal" || productChannelAllowed(catalog, "display")) ? workspace : null;
  const availableProducts = useMemo(() => finderProducts(allowedWorkspace, catalog), [allowedWorkspace, catalog]);
  const [step, setStep] = useState<Step>("choice");
  const [advisor, setAdvisor] = useState(false);
  const [plan, setPlan] = useState(emptyCustomerPlan);
  const [premiumId, setPremiumId] = useState(() => newPremiumIdentity());
  const [premiumRevision, setPremiumRevision] = useState(() => newPremiumIdentity());
  const [premiumController, setPremiumController] = useState(() => createModelController(allowedWorkspace));
  const [configurations, setConfigurations] = useState<Configurations>({});
  const [premiumTiming, setPremiumTiming] = useState<TimelineDraft>(DEFAULT_TIMELINE_DRAFT);
  const currentTiming = useRef(premiumTiming);
  const [analysis, setAnalysis] = useState<Analysis>("capital");
  const [showEvidence, setShowEvidence] = useState(false);
  const [payoutSettings, setPayoutSettings] = useState(DEFAULT_PAYOUT);
  const [netPersonal, setNetPersonal] = useState(DEFAULT_NET_PERSONAL);
  const [netDetailsOpen, setNetDetailsOpen] = useState(false);
  const [payoutProofs, setPayoutProofs] = useState<PayoutProofs | null>(null);
  const [capitalTerms, setCapitalTerms] = useState(DEFAULT_CAPITAL_TERMS);
  const [stressSettings, setStressSettings] = useState(START_STRESS_SETTINGS);
  const [tariffStress, setTariffStress] = useState<boolean | null>(null);
  const changeCapitalTerms = (terms: CapitalTerms) => { setCapitalTerms(terms); setDirty(true); };
  const [premiumTerms, setPremiumTerms] = useState<PremiumTerms>(DEFAULT_PREMIUM_TERMS);
  const [fundingState, setFundingState] = useState<{ manual: SelectedFunding | null; dossier: BoundFundingEvidence | null }>(
    { manual: null, dossier: null });
  const latestFunding = useRef(fundingState);
  const { manual: premiumFunding, dossier: fundingEvidence } = fundingState;
  const updateFundingState = (next: typeof fundingState) => {
    if (next.manual === latestFunding.current.manual && next.dossier === latestFunding.current.dossier) return;
    latestFunding.current = next;
    setFundingState(next);
  };
  const currentPlan = useRef(plan);
  const paymentInputRevision = useRef(0);
  const [answers, setAnswers] = useState(() => ({ ...emptyRetirementAnswers(), year: paymentYear(plan.capital.start) }));
  const currentAnswers = useRef(answers);
  const [childEndYears, setChildEndYears] = useState<Readonly<Record<number, string>>>({});
  const [taxRate, setTaxRate] = useState("");
  const [yearFocus, setYearFocus] = useState(0);
  const [productFinder, setProductFinder] = useState(emptyFinder);
  const currentFinder = useRef(productFinder);
  const activePaths = allowedWorkspace?.rights.screen.allowed
    ? allowedWorkspace.paths.filter(path => productFinder.selected.includes(path.selection)) : [];
  const premiumProducts = catalog && activePaths.length ? { catalog, paths: activePaths, configurations } : null;
  const changePremiumConfiguration = (key: string, next: ProductConfiguration | null) => {
    premiumController.session.invalidate();
    setConfigurations(prior => {
      const own = { ...prior };
      const before = own[key];
      if (!next) delete own[key];
      else {
        const profileContent = ({ stressLoss: _loss, stressMonth: _month, version: _version, ...profile }: ProductConfiguration) => profile;
        const sameProfile = before && jsonHash(profileContent(before)) === jsonHash(profileContent(next));
        own[key] = { ...next, version: sameProfile ? before.version : newPremiumIdentity() };
      }
      return own;
    });
    setPremiumRevision(newPremiumIdentity());
    setDirty(true);
  };
  const [productStep, setProductStep] = useState<ProductFinderStep>("entry");
  const [result, setResult] = useState<CapitalRun | null>(null);
  const [refresh, setRefresh] = useState<"none" | "calculated" | "products" | "inputs">("none");
  const [capitalView, setCapitalView] = useState<CapitalView>("neutral");
  const [bDraft, setBDraft] = useState(emptyOldDraft);
  const [bJourney, setBJourney] = useState(emptyRiesterJourney);
  const [bPreview, setBPreview] = useState<Comparison | null>(null);
  const [dirty, setDirty] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);

  const invalidateResult = (cause: "products" | "inputs") => {
    setResult(null);
    setRefresh(status => status === "none" ? "none" : cause);
  };
  const retainFunding = (next: CustomerPlan, timing: TimelineDraft) => {
    const active = timedPaymentBasis(next, timing);
    const { manual, dossier } = latestFunding.current;
    updateFundingState({
      manual: active.effective && active.payments.status === "valid" && timing.mode !== "holdings_only"
        ? matchingFunding(active.effective, manual, active.timeline) : null,
      dossier: retainHypothesis(next, timing, dossier),
    });
  };
  const storePlan = (next: CustomerPlan) => {
    premiumController.session.invalidate();
    currentPlan.current = next;
    paymentInputRevision.current++;
    setPlan(next);
    setPremiumRevision(newPremiumIdentity());
    retainFunding(next, currentTiming.current);
  };
  const storeAnswers = (next: RetirementAnswers) => {
    currentAnswers.current = next;
    setAnswers(next);
  };
  // Event handlers commit one edit against the latest draft. The ref is updated
  // before React renders, so another edit or calculation in the same batch sees it.
  const updatePlan = (edit: Parameters<ChangeCustomerPlan>[0], keepAnswers = false) => {
    const prior = currentPlan.current, next = bindCapitalConfirmations(prior, edit(prior));
    if (JSON.stringify(prior) === JSON.stringify(next)) return;
    if (!keepAnswers && next.capital.start !== prior.capital.start) {
      const year = paymentYear(next.capital.start);
      if (year !== currentAnswers.current.year) storeAnswers({
        ...emptyRetirementAnswers(), year,
      });
    }
    if (JSON.stringify([next.capital, next.contribution]) !== JSON.stringify([prior.capital, prior.contribution])
      || validBirthYear(next.birthYear, next.capital.start) !== validBirthYear(prior.birthYear, prior.capital.start))
      invalidateResult("inputs");
    storePlan(next);
    setDirty(true);
  };
  const yearIsBound = () => validContributionYear(currentAnswers.current.year)
    && currentAnswers.current.year === paymentYear(currentPlan.current.capital.start);
  const navigateA = (target: AStep) => {
    if (target !== "a1" && !yearIsBound()) {
      setStep("a1");
      setYearFocus(request => request + 1);
      return;
    }
    if (target === "a2") initializeSavingsTiming();
    if (target === "a4") { setAnalysis("capital"); setShowEvidence(false); }
    setStep(target);
  };
  const changeSituation = (current: CustomerPlan, next: CustomerPlan, affectsCalendarOrValidity = false): CustomerPlan => {
    // A1 provides no payments to the neutral model. Its legal context only
    // binds a separately enabled grant hypothesis, while the calendar and
    // a blocking input error affect the whole calculation.
    if (!current.capital.grantEnabled && !affectsCalendarOrValidity) return next;
    return revokeCapitalConfirmations(next, ["confirmed", "grantConfirmed"]);
  };
  const answer = <K extends keyof RetirementAnswers>(key: K, value: RetirementAnswers[K]) => {
    const prior = currentAnswers.current;
    if (prior[key] === value) return;
    const newYear = key === "year" && validContributionYear(String(value))
      && value !== paymentYear(currentPlan.current.capital.start);
    const next = { ...(newYear ? emptyRetirementAnswers() : prior), [key]: value };
    if (key === "employment") {
      next.occupationalCondition = ""; next.under67 = ""; next.household = ""; next.partner = ""; next.partnerContribution = "";
      if (value === next.additionalEmployment) {
        next.additionalEmployment = ""; next.additionalCondition = ""; next.additionalUnder67 = "";
      }
    }
    if (key === "additionalEmployment") { next.additionalCondition = ""; next.additionalUnder67 = ""; }
    if (key === "household") { next.partner = ""; next.assignedChildren = ""; }
    if (key === "household" || key === "partner") next.partnerContribution = "";
    if (key === "childBenefit") next.assignedChildren = "";
    if (newYear || key === "childBenefit" || key === "assignedChildren" || key === "household") setChildEndYears({});
    storeAnswers(next);
    updatePlan(current => {
      let p = invalidateAnswer(current, key);
      if (key === "childBenefit") p = { ...p, children: value === "yes" ? "yes" : value === "no" ? "no" : "unknown" };
      if (key === "year" && validContributionYear(next.year)) {
        const month = paymentYear(p.capital.start) ? p.capital.start.slice(5) : "01";
        p = editCustomerCapital(p, { ...p.capital, start: `${next.year}-${month}` });
      }
      return changeSituation(current, p, key === "year");
    });
    if (key === "year") invalidateResult("inputs");
    premiumController.session.invalidate();
    paymentInputRevision.current++;
    setPremiumRevision(newPremiumIdentity());
    setDirty(true);
  };
  const changeBirth = (value: string) => {
    if (currentPlan.current.birthYear === value) return;
    storeAnswers({ ...currentAnswers.current, birthdayAfterJanuaryFirst: "", under67: "", additionalUnder67: "" });
    updatePlan(p => {
      const validityChanged = validBirthYear(p.birthYear, p.capital.start) !== validBirthYear(value, p.capital.start);
      return changeSituation(p, { ...p, birthYear: value, evidence: invalidateGrantReview(p.evidence) }, validityChanged);
    });
  };
  const storeProductFinder = (next: typeof productFinder) => {
    currentFinder.current = next;
    setProductFinder(next);
  };
  const changeFinder = (next: typeof productFinder) => {
    const current = currentFinder.current;
    const removed = allowedWorkspace?.paths.filter(path =>
      current.selected.includes(path.selection) && !next.selected.includes(path.selection)).map(productPathKey) ?? [];
    if (removed.length) setConfigurations(prior => {
      if (!removed.some(key => Object.hasOwn(prior, key))) return prior;
      const retained = { ...prior };
      for (const key of removed) delete retained[key];
      return retained;
    });
    if (current.selected.some(id => !next.selected.includes(id))) {
      setStressSettings(prior => current.selected.some(id => prior.model === id && !next.selected.includes(id))
        ? { ...prior, model: "equity", variant: "default", compare: false } : prior);
      setTariffStress(null);
    }
    storeProductFinder(next);
    if (next.selected === current.selected && next.answers === current.answers) return;
    storePlan(revokeCapitalConfirmations(currentPlan.current));
    invalidateResult("products");
    setDirty(true);
  };
  const toggleProduct = (id: ProductId) => {
    const current = currentFinder.current, selected = current.selected;
    const next = nextProductSelection(selected.includes(id) ? selected.filter(candidate => candidate !== id) : [...selected, id], selected);
    if (!next) return false;
    if (next !== selected) changeFinder({ ...current, selected: next, mode: "manual" });
    return true;
  };
  const suggestedSelection = (answers: ProductCriteria, selected: readonly ProductId[], context: FinderContext) =>
    nextProductSelection(suggestedProducts(evaluateFinder(answers, context, availableProducts)), selected) ?? selected;
  const changeProductAnswers = (input: ProductCriteria) => {
    const current = currentFinder.current;
    const answers = nextProductCriteria(input, current.answers);
    if (!answers || answers === current.answers) return;
    const selected = current.mode === "automatic" ? suggestedSelection(answers, current.selected, finderContext) : current.selected;
    changeFinder({ ...current, answers, selected });
  };
  const applyProductSuggestion = () => {
    const current = currentFinder.current;
    const selected = suggestedSelection(current.answers, current.selected, finderContext);
    changeFinder({ ...current, selected, mode: "automatic" });
  };
  const updateB = (next: OldDraft) => {
    setBJourney(ux => ({
      ...ux, ...(next.year !== bDraft.year || next.contract !== bDraft.contract || next.regime !== bDraft.regime ? { payout: "" as const } : {}),
      stock: invalidateStockFromB(ux.stock, bDraft, next, premiumId),
    }));
    setBDraft(next); setDirty(true); setBPreview(null);
  };
  const enterB = () => {
    const p = currentPlan.current;
    if (p.capital.confirmed && !window.confirm(switchMessage)) return;
    storePlan(revokeCapitalConfirmations(p));
    invalidateResult("inputs");
    setBPreview(null);
    setStep("b1");
  };
  const changeTiming = (value: TimelineDraft) => {
    if (jsonHash(currentTiming.current) === jsonHash(value)) return;
    premiumController.session.invalidate();
    currentTiming.current = value;
    paymentInputRevision.current++;
    setPremiumTiming(value); setPremiumRevision(newPremiumIdentity()); setDirty(true);
    retainFunding(currentPlan.current, value);
    try {
      const t = resolvePremiumTimeline(currentPlan.current, value, null);
      if (t.contributions.kind === "regular" && value.mode === "end_age") {
        const end = t.contributions.last;
        updatePlan(p => editCustomerCapital(p, { ...p.capital, end }));
      }
    } catch (error) { if (!(error instanceof Error) || error.name !== "AvdError") throw error; }
  };
  const initializeSavingsTiming = () => {
    const timing = currentTiming.current, plan = currentPlan.current;
    if (timing.mode !== "dated" || timing.directEnd || !validContributionYear(plan.birthYear)
      || Number(plan.birthYear) + Number(timing.endAge) <= Number(paymentYear(plan.capital.start))) return;
    changeTiming({ ...timing, mode: "end_age", birthMonth: timing.birthMonth || "1",
      birthMonthAssumed: !timing.birthMonth || Boolean(timing.birthMonthAssumed) });
  };
  const changeSavingsStart = (start: string) => {
    const year = paymentYear(start);
    if (year && year !== currentAnswers.current.year) storeAnswers({ ...currentAnswers.current, year });
    updatePlan(p => editCustomerCapital(p, { ...p.capital, start }), true);
  };
  const configureProducts = (showPreference: boolean) => premiumProducts && <PremiumProductPanel
    paths={activePaths} catalog={premiumProducts.catalog} values={configurations} change={changePremiumConfiguration} payoutMonth={premiumTiming.payoutMonth}
    setPayoutMonth={payoutMonth => changeTiming({ ...premiumTiming, payoutMonth })} advisor={advisor} showPreference={showPreference} />;
  const confirmDiscard = () => !dirty || window.confirm(discardMessage);
  useImperativeHandle(ref, () => ({ confirmDiscard }), [dirty]);
  useEffect(() => { title.current?.focus(); }, [step]);
  useEffect(() => {
    premiumController.session.replaceCatalog(allowedWorkspace?.catalog ?? null);
    premiumController.session.replaceRights(allowedWorkspace?.rights ?? PUBLIC_MODEL_RIGHTS);
  }, [allowedWorkspace, premiumController]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const restart = () => {
    if (!confirmDiscard()) return;
    setDirty(false); setStep("choice"); setAdvisor(false);
    currentTiming.current = DEFAULT_TIMELINE_DRAFT;
    setPremiumId(newPremiumIdentity()); setPremiumController(createModelController(allowedWorkspace)); setConfigurations({}); setPremiumTerms(DEFAULT_PREMIUM_TERMS); setPremiumTiming(DEFAULT_TIMELINE_DRAFT); updateFundingState({ manual: null, dossier: null });
    setBDraft(emptyOldDraft()); setBPreview(null); setBJourney(emptyRiesterJourney());
    storeProductFinder(emptyFinder); setProductStep("entry");
    setResult(null); setRefresh("none"); setCapitalView("neutral");
    setCapitalTerms(DEFAULT_CAPITAL_TERMS); setStressSettings(START_STRESS_SETTINGS); setTariffStress(null); setAnalysis("capital");
    const fresh = emptyCustomerPlan();
    storePlan(fresh); storeAnswers({ ...emptyRetirementAnswers(), year: paymentYear(fresh.capital.start) });
    setChildEndYears({}); setTaxRate("");
    setYearFocus(0); setPayoutSettings(DEFAULT_PAYOUT); setNetPersonal(DEFAULT_NET_PERSONAL); setNetDetailsOpen(false); setPayoutProofs(null); setShowEvidence(false);
  };

  const guided = steps.find(s => s.id === step);
  const activePaymentBasis = useMemo(() => timedPaymentBasis(plan, premiumTiming), [plan, premiumTiming]);
  const ownBasis = useMemo(() => activePaymentBasis.timeline && activePaymentBasis.payments.status === "valid"
    ? effectiveOwnPayments(plan, activePaymentBasis.timeline, fundingEvidence) : null, [plan, activePaymentBasis, fundingEvidence]);
  const previewBlocked = Boolean(ownBasis?.issue || fundingEvidence?.data.grantConflicts.length
    || fundingEvidence && activePaymentBasis.timeline && !grantOpeningCurrent(plan, activePaymentBasis.timeline, fundingEvidence))
    || (!activePaymentBasis.timeline && (Boolean(fundingEvidence) || premiumTiming.mode !== "dated"));
  const dossierChoice = hypothesisBinding(plan, activePaymentBasis.timeline, fundingEvidence);
  const dossierActive = Boolean(dossierChoice && dossierChoice === fundingEvidence?.activation);
  const payments = activePaymentBasis.payments;
  const multipleContracts = answers.otherContract || plan.evidence.contract === "multiple";
  const existingContract = Boolean(fundingEvidence) || multipleContracts || plan.evidence.regime === "old";
  const finderContext = useMemo(() => finderTiming(plan, premiumTiming, existingContract),
    [plan, premiumTiming, existingContract]);
  // Timeline edits recheck automatic matches against the stored wishes.
  useEffect(() => {
    const current = currentFinder.current;
    if (current.mode !== "automatic") return;
    const selected = suggestedSelection(current.answers, current.selected, finderContext);
    if (selected !== current.selected) changeFinder({ ...current, selected });
  }, [finderContext, availableProducts]);
  const finderPreferences = criteriaSummary(productFinder.answers);
  const selectedFinderConflicts = step === "a4" && productFinder.mode === "manual"
    ? evaluateFinder(productFinder.answers, finderContext, availableProducts).candidates.filter(candidate =>
      productFinder.selected.includes(candidate.product.id) && candidate.fit !== "full" && candidate.fit !== "orientation")
    : [];
  const activeSelection = activePaymentBasis.effective && premiumTiming.mode !== "holdings_only" && !multipleContracts
    ? matchingFunding(activePaymentBasis.effective, premiumFunding, activePaymentBasis.timeline) : null;
  const check = fundingCheck(answers, plan.birthYear, paymentYear(plan.capital.start));
  const savingsYears = useMemo(() => !fundingEvidence && activePaymentBasis.timeline && ownBasis?.events
    ? savingsFundingYears(activePaymentBasis.timeline, ownBasis.events, { ...answers, otherContract: multipleContracts },
      plan.birthYear, premiumTiming.birthMonth, childEndYears, plan.evidence)
    : [], [activePaymentBasis, ownBasis, answers, plan.birthYear, premiumTiming.birthMonth, childEndYears, plan.evidence, fundingEvidence, multipleContracts]);
  const taxYears = useMemo(() => existingContract || plan.funding === "special" ? [] : savingsYears.map(year => ({
    year: year.year, own: year.own, status: year.check.status,
    eligibleModel: Boolean(year.check.rule && !year.check.otherContract && !year.eligibilityDenied),
  })), [savingsYears, existingContract, plan.funding]);
  const autoSelection = useMemo(() => activePaymentBasis.effective && activePaymentBasis.timeline
    ? selectSavingsFunding(activePaymentBasis.effective, premiumId, activePaymentBasis.timeline, savingsYears) : null,
  [activePaymentBasis, premiumId, savingsYears]);
  const capitalFundingOpen = premiumTiming.mode !== "holdings_only" && !fundingEvidence
    && (existingContract || savingsYears.some(year => year.check.rule && year.amounts?.total == null));
  const screenAllowed = allowedWorkspace?.rights.screen.allowed ?? PUBLIC_MODEL_RIGHTS.screen.allowed;
  const tariffAvailable = Boolean(premiumProducts && activePaths.some(path => configurations[productPathKey(path)]));
  const capitalSelection = useMemo(() => activeSelection && activePaymentBasis.effective && activePaymentBasis.timeline
    ? selectSavingsFunding(activePaymentBasis.effective, premiumId, activePaymentBasis.timeline, savingsYears, activeSelection) ?? activeSelection
    : autoSelection, [activeSelection, activePaymentBasis, premiumId, savingsYears, autoSelection]);
  const chooseScenarioBooking = (month: string | null) => {
    const timing = currentTiming.current, { manual, dossier } = latestFunding.current;
    const current = currentPlan.current, liveAnswers = currentAnswers.current;
    if (dossier || liveAnswers.otherContract) return false;
    const active = timedPaymentBasis(current, timing);
    if (month === (manual?.bookingMonth ?? null)) return true;
    const choice = month === null || !active.effective || !active.timeline || timing.mode === "holdings_only" ? null
      : selectScenarioFunding(active.effective, premiumId, month, active.timeline,
        fundingCheck(liveAnswers, current.birthYear, paymentYear(current.capital.start)).childCount);
    if (month !== null && !choice) return false;
    premiumController.session.invalidate();
    paymentInputRevision.current++;
    updateFundingState({ manual: choice, dossier: null }); setPremiumRevision(newPremiumIdentity()); setDirty(true);
    return true;
  };
  const chooseDossierHypothesis = () => {
    const { dossier } = latestFunding.current;
    const plan = currentPlan.current;
    const choice = hypothesisBinding(plan, timedPaymentBasis(plan, currentTiming.current).timeline, dossier);
    if (!choice || !dossier || choice === dossier.activation) return;
    premiumController.session.invalidate();
    paymentInputRevision.current++;
    updateFundingState({ manual: null, dossier: { ...dossier, activation: choice } });
    setPremiumRevision(newPremiumIdentity());
    setDirty(true);
  };
  const bindDossier = () => {
    const revision = paymentInputRevision.current;
    return (payload: unknown) => {
      if (revision !== paymentInputRevision.current) return false;
      const before = latestFunding.current.dossier;
      const data = readFundingEvidence(payload, before?.data);
      const imported = importBoundFunding(currentPlan.current, currentTiming.current, data, before);
      if (imported === before) return true;
      paymentInputRevision.current++;
      updateFundingState({ dossier: imported, manual: null });
      if (before?.data.register.registerVersion !== imported.data.register.registerVersion
        || before.boundOwnYearConflicts !== imported.boundOwnYearConflicts) {
        premiumController.session.invalidate();
        setPremiumRevision(newPremiumIdentity());
      }
      setDirty(true);
      return true;
    };
  };
  const nextSavings = () => {
    if (!yearIsBound() || timedPaymentBasis(currentPlan.current, currentTiming.current).payments.status !== "valid") return false;
    navigateA("a3");
    return true;
  };
  const ReferenceCapital = referenceCapital?.View;
  const monthError = payments.status === "invalid_input" && payments.field === "monthly" ? payments.message : null;
  return <div className={`tool-view retirement-view retirement-ux2${guided ? " avd-workspace" : ""}`} data-retirement-stage={step}>
    {guided ? <div className="avd-workbar avd-journey-toolbar">
      <button className="retirement-route-back" onClick={() => setStep("choice")}><span aria-hidden="true">‹</span> A/B-Auswahl</button>
      <nav className="retirement-steps retirement-guided-nav" aria-label="Altersvorsorge-Schritte">
        {steps.map(item => <button key={item.id} aria-current={step === item.id ? "step" : undefined} onClick={() => navigateA(item.id)}>{item.label}</button>)}
      </nav>
      <div className="avd-segment" role="group" aria-label="Beratungsansicht">
        <button type="button" aria-pressed={!advisor} onClick={() => setAdvisor(false)}>Kundenansicht</button>
        <button type="button" aria-pressed={advisor} onClick={() => setAdvisor(true)}>Berateransicht</button>
      </div>
    </div> : null}
    {step !== "a4" && step !== "a5" && <header className="retirement-journey-header">
      <h1 ref={title} tabIndex={-1}>{guided?.title ?? (step === "choice" ? "Altersvorsorge" : step === "b1" ? "B1 – Bestandsaufnahme" : step==="b3"?"B3 – Riester-Bestandsvertragsanalyse":"B2 – Fördervergleich")}</h1>
      <p className="retirement-session-note">Flüchtige Vorschau · Nur synthetische Daten verwenden · Eingaben werden nicht gespeichert</p>
    </header>}
    {step === "choice" ? <>
      <div className="retirement-cards retirement-entry-cards">
        <section className="panel">
          <h2>Neue Altersvorsorge planen</h2>
          <p>Fördervoraussetzungen klären, Beiträge planen und Anlagealternativen vergleichen.</p>
          <button className="primary" onClick={() => setStep("a1")}>Neue Altersvorsorge planen</button>
        </section>
        <section className="panel">
          <h2>Bestehende Riester-Rente prüfen</h2>
          <p>Den bestehenden Vertrag einordnen und die alte mit der neuen Förderung vergleichen.</p>
          <button className="primary" onClick={enterB}>B – Bestehende Riester-Rente prüfen</button>
        </section>
      </div>
      <details className="retirement-help"><summary>Was ist ein Altersvorsorgedepot?</summary><RetirementInformation /></details>
      <p className="retirement-session-note-detail">Beim Neuladen oder Verlassen verfällt der Entwurf. Es gibt keine automatische Wiederherstellung.</p>
    </> : step==="b3"? <RiesterStockPanel ux={bJourney} draft={bDraft} caseId={premiumId} change={next=>{setBJourney(next);setDirty(true);}} back={()=>setStep("b2")}/> : step === "b1" || step === "b2" ? <>
      <p className="retirement-notice">{modelNotice} {bonusNotice}</p>
      <RiesterJourney ux={bJourney} draft={bDraft} step={step} preview={bPreview}
        change={(next, dirty = true) => { setBJourney(next); if (dirty) setDirty(true); }}
        update={updateB} navigate={next => { setBPreview(null); setStep(next); }}>
        <OldRiesterView draft={bDraft} step={step} preview={bPreview}
          navigate={next => { setBPreview(null); setStep(next); }} update={updateB} show={setBPreview} />
      </RiesterJourney>
    </> : <>

      {step === "a1" ? <RetirementQuestions answers={answers} check={check} plan={plan} change={answer}
        birth={changeBirth} yearFocus={yearFocus} next={() => navigateA("a2")} riester={enterB} />
      : step === "a2" ? <>
        <RetirementSavings plan={plan} timing={premiumTiming} basis={activePaymentBasis} own={ownBasis}
          years={savingsYears} answers={answers} dossier={Boolean(fundingEvidence)} assessed={activeSelection?.bookingMonth ?? null} advisor={advisor}
          childEndYears={childEndYears} tax={taxRate} change={updatePlan} changeTiming={changeTiming}
          changeStart={changeSavingsStart} changeAnswer={answer}
          changeBirth={value => { changeBirth(value); initializeSavingsTiming(); }}
          changeTax={value => { setTaxRate(value); setDirty(true); }}
          changeChildEnd={(child, value) => {
            setChildEndYears(prior => ({ ...prior, [child]: value }));
            premiumController.session.invalidate(); setPremiumRevision(newPremiumIdentity()); setDirty(true);
          }}
          back={() => navigateA("a1")} next={nextSavings} />
        <div className="retirement-customer avd-savings-advisor" hidden={!advisor}>
          <PremiumTimelinePanel plan={plan} draft={premiumTiming} change={changeTiming} sharedSchedule />
          <RetirementAdvisorFunding plan={plan} change={updatePlan} timing={premiumTiming}
            basis={activePaymentBasis} own={ownBasis} boundFunding={fundingEvidence} modeled={check.status !== "open"}
            childAnswerKnown={answers.childBenefit === "yes" || answers.childBenefit === "no"} modeledChildCount={check.childCount}
            fundingSelection={activeSelection?.bookingMonth ?? null} chooseFunding={chooseScenarioBooking} />
          {advisor && <FundingEvidencePanel value={fundingEvidence}
            isCurrent={!ownBasis?.issue && currentBoundFunding(plan, activePaymentBasis.timeline, fundingEvidence)}
            ownIssue={ownBasis?.issue ?? null} hypothesisActive={dossierActive} canChoose={Boolean(dossierChoice)}
            choose={chooseDossierHypothesis} bind={bindDossier} />}
        </div>
      </>
      : step === "a3" ? <RetirementProducts selected={productFinder.selected} toggleSelection={toggleProduct} answers={productFinder.answers}
        changeAnswers={changeProductAnswers} context={finderContext} availableProducts={availableProducts} step={productStep} navigate={setProductStep} advisor={advisor}
        selectionMode={productFinder.mode} applySuggestion={applyProductSuggestion}
        configuration={configureProducts(true)} back={() => navigateA("a2")} next={() => navigateA("a4")} /> : step === "a5" ?
        <PayoutPanel key={premiumId} headingRef={title} plan={plan} basis={activePaymentBasis} timing={premiumTiming}
          setPayout={payoutMonth => changeTiming({ ...premiumTiming, payoutMonth })} settings={payoutSettings}
          change={settings => { setPayoutSettings(settings); setDirty(true); }} terms={capitalTerms} stressSettings={stressSettings}
          selection={capitalSelection} caseId={premiumId} caseRevision={premiumRevision} fundingEvidence={fundingEvidence}
          fundingOpen={capitalFundingOpen} taxYears={taxYears} screenAllowed={screenAllowed} existingContract={existingContract} previewBlocked={previewBlocked}
          multipleContracts={multipleContracts} advisor={advisor} proofs={payoutProofs}
          finderContext={finderContext} selectedProducts={productFinder.selected}
          changeProofs={update => { setPayoutProofs(update); setDirty(true); }}
          netPersonal={netPersonal} setNetPersonal={setNetPersonal} netDetailsOpen={netDetailsOpen} setNetDetailsOpen={setNetDetailsOpen}
          editCapital={() => navigateA("a4")} editStress={() => { navigateA("a4"); setAnalysis("stress"); setTariffStress(false); }} />
        : <>
        {!referenceCapital && <div className="avd-analysis-topbar avd-development-nav">
          <nav className="avd-analysis-nav" aria-label="Finanzanalysen">
            {analyses.map(item => <button type="button" key={item.id} aria-current={!showEvidence && analysis === item.id ? "page" : undefined}
              onClick={() => { setShowEvidence(false); setAnalysis(item.id); }}>{item.label}</button>)}
          </nav>
          <p className="retirement-session-note">Vorschau · Nur synthetische Eingaben · Keine Speicherung</p>
        </div>}
        {!referenceCapital && analysis === "capital" && !showEvidence ? <>
          <CapitalDevelopmentPanel headingRef={title} plan={plan} change={updatePlan} timing={premiumTiming} changeTiming={changeTiming}
            basis={activePaymentBasis} caseId={premiumId} selection={capitalSelection} fundingEvidence={fundingEvidence}
            fundingOpen={capitalFundingOpen} taxYears={taxYears}
            terms={capitalTerms} changeTerms={changeCapitalTerms}
            screenAllowed={screenAllowed}
            paymentIssue={ownBasis?.issue ?? null} usesDossier={Boolean(ownBasis?.usesDossier)} advisor={advisor}
            editFunding={() => navigateA("a2")} />
          <div className="avd-payout-entry">
            <button type="button" className="primary" onClick={() => navigateA("a5")}>Weiter zur Auszahlung</button>
            <button type="button" className="secondary" onClick={() => setShowEvidence(true)}>Modellnachweise</button>
          </div>
          <details className="retirement-help avd-payout-timing">
            <summary>Sparende und Auszahlbeginn</summary>
            <label>Angenommener Auszahlbeginn<input type="month" value={premiumTiming.payoutMonth}
              onChange={event => changeTiming({ ...premiumTiming, payoutMonth: event.target.value })} /></label>
          </details>
        </> : !referenceCapital && analysis === "stress" && !(tariffAvailable && tariffStress !== false) ?
          <StressDevelopmentPanel headingRef={title} settings={stressSettings} change={settings => { setStressSettings(settings); setDirty(true); }}
            terms={capitalTerms} changeTerms={changeCapitalTerms} basis={activePaymentBasis} plan={plan} caseId={premiumId}
            selection={capitalSelection} fundingEvidence={fundingEvidence} fundingOpen={capitalFundingOpen} taxYears={taxYears}
            existingContract={existingContract} screenAllowed={screenAllowed} selectedProducts={productFinder.selected} payout={premiumTiming.payoutMonth}
            setPayout={payoutMonth => changeTiming({ ...premiumTiming, payoutMonth })}
            birthMonth={premiumTiming.birthMonthAssumed ? "" : premiumTiming.birthMonth} editPlan={() => setAnalysis("capital")}
            legacy={tariffAvailable ? () => setTariffStress(true) : undefined} /> : <>
        {!referenceCapital && analysis === "stress" && tariffAvailable && <button type="button" className="secondary"
          onClick={() => setTariffStress(false)}>Öffentliche Stresstest-Szenarien öffnen</button>}
        <PremiumModelPanel analysisOverride={referenceCapital ? undefined : analysis} headingRef={title} plan={plan} caseId={premiumId} caseRevision={premiumRevision} controller={premiumController}
          timing={premiumTiming} terms={premiumTerms} selection={activeSelection ?? autoSelection} fundingEvidence={fundingEvidence} product={premiumProducts}
          configure={configureProducts(false)} workspace={allowedWorkspace}
          showDocuments={Boolean(allowedWorkspace)} editFunding={() => navigateA("a2")} advisor={advisor} evidenceOnly={showEvidence}
          changeConfiguration={changePremiumConfiguration}
          editPlan={<>
            {premiumTiming.mode !== "holdings_only" && <aside className="avd-plan-rate avd-range-field" aria-label="Aktueller Beratungsstand">
              <label htmlFor="avd-monthly-rate">Monatsrate in Euro</label>
              <input id="avd-monthly-rate" inputMode="decimal" value={plan.capital.monthly} aria-invalid={Boolean(monthError)}
                aria-describedby={monthError ? "avd-monthly-error" : undefined}
                onChange={event => { const monthly = event.target.value; updatePlan(p => editMonthlyContribution(p, { ...p.capital, monthly })); }} />
              <input type="range" aria-label="Monatsrate im Kapitalmodell einstellen" min={0}
                max={Math.max(570, payments.status === "valid" ? payments.monthly / 100 : 0)} step={5}
                value={payments.status === "valid" ? payments.monthly / 100 : 0}
                aria-valuetext={payments.status === "valid" ? euro(payments.monthly) : "Offen"}
                onChange={event => { const monthly = event.target.value; updatePlan(p => editMonthlyContribution(p, { ...p.capital, monthly })); }} />
              {monthError && <small id="avd-monthly-error" role="status">{monthError}</small>}
              {ownBasis?.usesDossier || ownBasis?.issue
                ? <small>{ownBasis?.issue ? "Beitragsentwurf · wirksame Eigenzahlungen offen." : "Beitragsentwurf · aktuell gelten die datierten Vertragszahlungen."}</small>
                : payments.status === "valid" && <small>{euro(payments.monthly)} mtl. · {euro(payments.total)} im ersten Beitragsjahr</small>}
            </aside>}
            <PremiumTimelinePanel compact plan={plan} draft={premiumTiming} change={changeTiming}
              changeEnd={end => updatePlan(p => editCustomerCapital(p, { ...p.capital, end }))} />
          </>}
          change={terms => { premiumController.session.invalidate(); setPremiumTerms(terms); setDirty(true); }} />
        {ReferenceCapital && referenceCapital && <div className="avd-legacy-model">
          <h2>Separate Modellvorschau mit Anlageklassen</h2>
          {(premiumTiming.mode === "holdings_only" || ownBasis?.usesDossier || ownBasis?.booked.length) && <p className="avd-note">
            Diese getrennte Vorschau verwendet den regulären Beitragsentwurf. A2 und die Kapitalentwicklung darüber verwenden die wirksame Zahlungsgrundlage.
          </p>}
          {previewBlocked && <p className="avd-open" role="status">Die Anlageklassen-Vorschau ist gesperrt, bis die Zahlungsgrundlage geklärt ist.</p>}
          <ReferenceCapital plan={plan} change={updatePlan} result={previewBlocked ? null : result} blocked={previewBlocked}
            stale={refresh === "products" ? "Produktwahl oder Orientierung geändert. Die bisherige Vorschau ist veraltet. Bestätigen Sie Ihre Modellannahmen für eine neue Berechnung."
              : refresh === "inputs" ? "Die bisherige Vorschau ist veraltet. Berechnen Sie die Kapitalentwicklung mit den aktuellen Angaben erneut." : null}
            view={capitalView} setView={setCapitalView} selected={productFinder.selected}
            calculate={() => {
              const next: CapitalRun = yearIsBound() ? referenceCapital.calculate(currentPlan.current)
                : { status: "invalid_input", field: "start", message: incompleteYearMessage };
              setResult(next);
              if (next.status === "responses" && next.responses.every(response => response.status === "calculated" || response.status === "partial"))
                setRefresh("calculated");
              setDirty(true);
              return next;
            }} />
        </div>}
        </>}
        {selectedFinderConflicts.length > 0 && <p className="avd-note">
          Manuelle Auswahl · {selectedFinderConflicts.map(({ product, fit }) => `${product.name}: ${fitLabels[fit]}`).join(" · ")}
        </p>}
        {(finderPreferences.length > 0 || productFinder.selected.length > 0) && <details className="retirement-help avd-finder-handoff">
          <summary>Produktwünsche aus A3</summary>
          {finderPreferences.length > 0 && <ul>{finderPreferences.map(preference => <li key={preference}>{preference}</li>)}</ul>}
          {productFinder.selected.length > 0 && <p>Übernommen: {availableProducts.filter(product => productFinder.selected.includes(product.id)).map(product => product.name).join(", ")}</p>}
          <button onClick={() => navigateA("a3")}>Zur Produktfindung</button>
        </details>}
      </>}
    </>}
    {step !== "choice" && <button className="secondary retirement-restart" onClick={restart}>Neue Berechnung starten</button>}
  </div>;
});

const childChoices = [["unconfirmed", "Unklar / noch nicht bestätigt"], ["none_confirmed", "Vollständig geprüft: keine einzubeziehenden Kinder"],
  ["list_confirmed", "Vollständige Liste – jedes Kind einzeln bestätigen"], ["conflicting", "Widersprüchlich – fachlich klären"]] as const;
const assignments = [["assignment_unconfirmed", "Zuordnung noch nicht bestätigt"], ["eligibility_unconfirmed", "Förderfähigkeit ungeklärt"],
  ["eligible_assigned_confirmed", "Förderfähigkeit und Personenzuordnung für Jahr und Regime bestätigt"], ["conflicting_assignment", "Zuordnung widersprüchlich"]] as const;
const statusText = (p: OldPreview | NewPreview) => p.status === "calculated" ? "Berechnet" :
  `${p.status === "review_required" ? "Fachlich prüfen" : p.status === "unsupported" ? "Derzeit nicht unterstützt (keine Aussage über gesetzlichen Anspruch)" : "Eingabe korrigieren"}: ${p.message}`;
function GrantAmounts({ preview, name }: { preview: OldPreview | NewPreview; name: "old" | "new" }) {
  if (preview.status !== "calculated") return <p role="alert" data-testid={`${name}-status`}>{statusText(preview)}</p>;
  return <section data-testid={`${name}-result`}>
    <p>Modellierte Jahreszulagen {preview.result.contributionYear}, ohne Einmalbonus. Keine tatsächlich gebuchte Zulage.</p>
    <dl>
      <dt>Eigener Jahresbeitrag</dt><dd data-testid={`${name}-own`}>{euro(preview.annualCents)}</dd>
      {"minimumOwnContributionCents" in preview.result && <>
        <dt>Modellierter erforderlicher Jahres-Mindesteigenbeitrag</dt><dd data-testid="old-minimum">{euro(preview.result.minimumOwnContributionCents)}</dd>
        <dt>Deckungsstatus</dt><dd data-testid="old-fulfillment">{preview.result.fulfillment.status} · {preview.result.fulfillment.status === "full" ? "voll" : preview.result.fulfillment.status === "reduced" ? "gekürzt" : "null"}</dd>
      </>}
      <dt>Grundzulage</dt><dd data-testid={`${name}-base`}>{euro(preview.result.baseGrantCents)}</dd>
      {preview.result.childGrants.map((c, i) => <div key={c.childId}><dt>Kinderzulage Kind {i + 1}</dt><dd data-testid={`${name}-child`}>{euro(c.grantCents)}</dd></div>)}
      <dt>Summe Kinderzulagen</dt><dd data-testid={`${name}-children`}>{euro(preview.result.childrenGrantCents)}</dd>
      <dt>Summe modellierte Grund- und Kinderzulagen ohne Bonus</dt><dd data-testid={`${name}-total`}>{euro(preview.result.totalGrantCents)}</dd>
    </dl>
  </section>;
}

function OldRiesterView({ draft: d, step, preview, update, navigate, show }: {
  draft: OldDraft; step: "b1" | "b2"; preview: Comparison | null;
  update: (next: OldDraft) => void; navigate: (next: "choice" | "b1" | "b2") => void; show: (next: Comparison) => void;
}) {
  const prefix = useId(), result = useRef<HTMLDivElement>(null);
  const id = (key: string) => `${prefix}-${key}`;
  const errorField = preview?.old.status !== "calculated" ? preview?.old.field : undefined;
  const change = <K extends OldField>(key: K, value: OldDraft[K]) => update({ ...d, [key]: value,
    ...(key !== "evidenceQuality" ? { evidenceQuality: "unconfirmed" as const } : {}), comparisonConfirmed: false });
  const changeContribution = <K extends OldField>(key: K, value: OldDraft[K]) => update({ ...d, [key]: value,
    contributionConfirmed: false, evidenceQuality: "unconfirmed", comparisonConfirmed: false,
    newScenario: { ...d.newScenario, contributionConfirmed: false } });
  const newChange = <K extends keyof NewScenario>(key: K, value: NewScenario[K]) => update({ ...d,
    newScenario: { ...d.newScenario, [key]: value, ...(key !== "scenarioConfirmed" ? { scenarioConfirmed: false } : {}) }, comparisonConfirmed: false });
  const select = (key: OldField, label: string, choices: readonly (readonly [string, string])[]) => <>
    <label htmlFor={id(key)}>{label}</label><select id={id(key)} value={String(d[key])}
      aria-invalid={errorField === key} aria-describedby={errorField === key ? id("error") : undefined}
      onChange={e => change(key, e.target.value as never)}>{choices.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
  </>;
  const newSelect = (key: "entitlement" | "regime" | "contract" | "childrenStatus", label: string, choices: readonly (readonly [string, string])[]) => <>
    <label htmlFor={id(`new-${key}`)}>{label}</label><select id={id(`new-${key}`)} value={d.newScenario[key]}
      onChange={e => {
        if (key === "childrenStatus") {
          const value = e.target.value as NewScenario["childrenStatus"];
          update({ ...d, comparisonConfirmed: false, newScenario: { ...d.newScenario, childrenStatus: value, scenarioConfirmed: false,
            children: value === "none_confirmed" ? [] : d.newScenario.children } });
        } else newChange(key, e.target.value as never);
      }}>{choices.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
  </>;
  const amount = oldContribution(d), rules = oldRiesterRuleContext(oldRuleId(d.year));
  const newRules = d.year === 2027 || d.year === 2028 ? directGrantRuleContext(d.year === 2027 ? "estg-2027-v1" : "estg-2028-v1") : null;
  const calculateB = () => {
    const next: Comparison = step === "b2" ? previewComparison(d) : { old: previewOldGrant(d), newer: { status: "review_required", message: "Neues Szenario separat prüfen." } };
    show(next);
    requestAnimationFrame(() => {
      if (next.old.status !== "calculated" && next.old.field && step === "b1") document.getElementById(id(next.old.field))?.focus();
      else result.current?.focus();
    });
  };
  return <>
    <p>Eine bestimmte Person · Beitragsjahr {d.year} · Alt-Regel: {oldRuleId(d.year) || "ungeprüft"}.</p>
    {step === "b1" ? <section className="panel retirement-form" aria-label="Alt-Riester-Nachweise">
      <p>Nachweise für diese Person, dieses Jahr und diesen Alt-Regelstand vorgelagert prüfen. Keine Namen, Belege oder Vertragsnummern eingeben.</p>
      <label htmlFor={id("year")}>Alt-Beitragsjahr</label><select id={id("year")} value={d.year} onChange={e => update(changeOldYear(d, Number(e.target.value)))}>
        {[2026, 2027, 2028].map(year => <option key={year} value={year}>{year} – {oldRuleId(year)}</option>)}
      </select>
      <p>Jahreswechsel entzieht alle zeitbezogenen Bestätigungen, auch Kinder-, Partner-, Bonus- und Beitragsstatus.</p>
      {select("entitlement", "Alt-unmittelbare Berechtigung", [["unconfirmed", "Unklar / unbestätigt"], ["direct_old_confirmed", "Unmittelbare Altberechtigung für Person und Jahr nachgewiesen"], ["conflicting", "Widersprüchlich"], ["timeline_unconfirmed", "Unterjähriger Berechtigungsverlauf offen"], ["indirect", "Mittelbar berechtigt"], ["ineligible", "Nicht berechtigt"]])}
      <Help>Beruf, Alter, Einkommen und ein bestehender Vertrag beweisen die Berechtigung nicht. Mittelbare Berechtigung und ungeklärte Statuswechsel benötigen eine eigene Fachprüfung.</Help>
      {select("regime", "Alt-Regime und Bestandsschutz", [["unconfirmed", "Unklar / unbestätigt"],
        [d.year === 2026 ? "old_2026_confirmed" : "old_protected_confirmed", d.year === 2026 ? "Alt-Regelkontext 2026 bestätigt" : "Altbestand bestätigt: kein wirksamer Förderwechsel / auslösender Neuvertrag"],
        ["conflicting", "Bestand / Übergang widersprüchlich"], ["new_confirmed", "Tatsächlich neues Förderregime bestätigt"]])}
      {select("contract", "Alt-Vertragskontext", [["unconfirmed", "Unklar / unbestätigt"], ["single_private_eligible_confirmed", "Genau ein eigener förderfähiger privater Ansparvertrag; sämtliche weiteren aktiven/ruhenden/übertragenen/beendeten Verträge mitgeprüft"],
        ["transition_unconfirmed", "Vertragsübergang ungeklärt"], ["conflicting", "Verträge widersprüchlich"], ["multiple", "Mehrere relevante Verträge, auch ruhend"], ["multiple_and_new_regime", "Mehrverträge mit neuem Regime"], ["housing", "Wohn-Riester"], ["occupational", "Betriebliche Altersversorgung"], ["ineligible", "Nicht förderfähiger Vertrag"]])}
      <label htmlFor={id("income")}>Maßgeblicher RV-Vorjahresbetrag in Euro</label>
      <input id={id("income")} inputMode="decimal" value={d.income} onChange={e => change("income", e.target.value)} aria-invalid={errorField === "income"} aria-describedby={errorField === "income" ? id("error") : undefined} />
      <label htmlFor={id("incomeYear")}>Nachgewiesenes RV-Bemessungsjahr (t−1)</label>
      <select id={id("incomeYear")} value={d.incomeYear} onChange={e => change("incomeYear", e.target.value)}><option value="">Ausdrücklich auswählen</option>{[2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}</select>
      {select("incomeBasis", "Qualität der RV-Bemessung", [["unconfirmed", "Unklar / unbestätigt"], ["simple_domestic_prior_rv_confirmed", `Einfache inländische RV-Basis ${d.year - 1} einschließlich Betrag ausdrücklich nachgewiesen`], ["conflicting", "Aktuelles Brutto / widersprüchliche Jahresgrundlage"], ["special", "Sonderbemessung / gemischte Bemessungsarten"]])}
      <Help>Nur die maßgeblichen inländischen RV-Einnahmen des Vorjahres. Aktuelles Brutto ist kein Ersatz. Ein nachgewiesener Betrag 0,00 € ist möglich; leer bleibt unbekannt.</Help>
      {select("partner", "Alt-Partnerstatus", [["unconfirmed", "Unklar / unbestätigt"], ["none_relevant_confirmed", "Kein relevanter mittelbarer Partner bestätigt"], ["direct_independent_confirmed", "Partner eigenständig unmittelbar berechtigt; Kinderzuordnung geklärt"], ["conflicting", "Partnerstatus widersprüchlich"], ["indirect_included", "Mittelbar abhängige Partnerkonstellation"], ["indirect_new_direct_old", "Mittelbar neu / unmittelbar Altbestand"]])}
      {select("bonus", "Alt-Berufseinsteigerbonus", [["unconfirmed", "Erstanspruch / Bonushistorie unklar"], ["age_excluded_confirmed", "Bonus am maßgeblichen Jahresbeginn altersbedingt ausgeschlossen und nachgewiesen"], ["history_no_current_confirmed", "Erstanspruch / Verbrauchshistorie belegt; in diesem Jahr kein Bonus"], ["conflicting", "Bonushistorie widersprüchlich"], ["current_year_confirmed", "Erstmaliger Bonus in diesem Jahr bestätigt"]])}
      <Help>Ein offener oder aktueller Altbonus sperrt auch die gewöhnliche Zulage: Er beeinflusst den Mindesteigenbeitrag. Keine automatische Freigabe aus einem Geburtsdatum.</Help>
      <label htmlFor={id("childrenStatus")}>Vollständige Alt-Kinderliste</label>
      <select id={id("childrenStatus")} value={d.childrenStatus} onChange={e => {
        const value = e.target.value as OldDraft["childrenStatus"];
        update({ ...d, childrenStatus: value, children: value === "none_confirmed" ? [] : d.children, evidenceQuality: "unconfirmed", comparisonConfirmed: false });
      }}>{childChoices.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
      <Help>Altbestand: erster maßgeblicher Kindergeld-Anspruchszeitraum. 2028 Elternzuordnung separat nach den neuen geschlechtsneutralen Regeln prüfen. Keine feste Altersgrenze von 18 Jahren, keine Übernahme aus A oder dem neuen Szenario.</Help>
      {d.childrenStatus === "list_confirmed" && <fieldset id={id("children")} tabIndex={-1}><legend>Alt-Kinder für {d.year} / {oldRuleId(d.year)}</legend>
        {d.children.map((c, i) => <div key={c.id} className="retirement-child">
          <label htmlFor={id(`birth-${c.id}`)}>Alt-Kind {i + 1}: Geburtsjahr</label><input id={id(`birth-${c.id}`)} inputMode="numeric" value={c.birthYear} onChange={e => change("children", d.children.map(x => x.id === c.id ? { ...x, birthYear: e.target.value, assignment: "assignment_unconfirmed" } : x))} />
          <label htmlFor={id(`child-${c.id}`)}>Alt-Kind {i + 1}: Förderfähigkeit und Zuordnung {d.year}</label><select id={id(`child-${c.id}`)} value={c.assignment} onChange={e => change("children", d.children.map(x => x.id === c.id ? { ...x, assignment: e.target.value as typeof x.assignment } : x))}>{assignments.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
          <button onClick={() => change("children", d.children.filter(x => x.id !== c.id))}>Alt-Kind {i + 1} entfernen</button>
        </div>)}
        <button onClick={() => change("children", [...d.children, { id: crypto.randomUUID(), birthYear: "", contributionYear: d.year, ruleContext: oldRuleId(d.year), assignment: "assignment_unconfirmed" }])}>Alt-Kind hinzufügen</button>
      </fieldset>}
      {select("correction", "Alt-Korrekturstatus", [["unconfirmed", "Unklar / unbestätigt"], ["none_confirmed", "Kein offener Korrektur- oder Rückforderungsfall bestätigt"], ["conflicting", "Korrektursachverhalt widersprüchlich"], ["retrospective", "Rückwirkende Korrektur / Rückforderung"]])}
      <p>Vertrags-/Übertragungswerte, Garantien, Kosten und gebuchte Zulagen sind spätere separat zu prüfende Schritte und werden hier nicht benötigt.</p>
    </section> : <section className="panel retirement-form" aria-label="Neues hypothetisches Vergleichsszenario">
      <p className="retirement-notice"><strong>Zwei alternative Fördermodelle; keine Wechselprüfung oder Empfehlung.</strong> Der reale Altstatus bleibt erhalten. Das neue Modell gilt nur unter separat fachlich geprüften hypothetischen Voraussetzungen; ein tatsächlicher Wechsel wird weder bestätigt noch ausgelöst.</p>
      <p>Alt-Nachweise und eigene Kinderzuordnung in B1 prüfen. Gleiche Person und gleiches Beitragsjahr {d.year}; die Regeln sind alternativ, kein paralleler Anspruch.</p>
      {d.year === 2026 ? <p>Für 2026 nicht unterstützt: kein neues Fördermodell und keine Vergleichsdifferenz.</p> : <>
        {newSelect("entitlement", "Neu-Szenario: unmittelbare Berechtigung", [["unconfirmed", "Unklar / unbestätigt"], ["direct_confirmed", "Neue unmittelbare Berechtigung für dieselbe Person im Szenario fachlich bestätigt"], ["indirect", "Mittelbare Berechtigung"], ["ineligible", "Nicht berechtigt"]])}
        {newSelect("regime", "Neu-Szenario: Förderregime", [["unconfirmed", "Unklar / unbestätigt"], ["new_confirmed", `Neues Regime ${d.year} für diese alternative Szenariokonstellation fachlich bestätigt`], ["old", "Im Szenario weiter altes Regime"]])}
        {newSelect("contract", "Neu-Szenario: Vertragskontext", [["unconfirmed", "Unklar / unbestätigt"], ["single_eligible_confirmed", "Genau ein eigener förderfähiger Vertrag im neuen Szenario fachlich bestätigt"], ["transition_unconfirmed", "Übergangszuordnung ungeklärt"], ["multiple", "Mehrere relevante Verträge"]])}
        <label className="retirement-checkbox"><input type="checkbox" checked={d.newScenario.transitionConfirmed} onChange={e => newChange("transitionConfirmed", e.target.checked)} />Vertrags- und Übergangsannahme einschließlich des im Szenario wirksamen Regimeübergangs eigenständig fachlich geprüft; keine Aussage über die tatsächliche Wechselmöglichkeit des Altvertrags.</label>
        {newSelect("childrenStatus", "Neu-Szenario: vollständige Kinderzuordnung", childChoices)}
        <Help>Je Kind eigene Prüfung nach dem neuen Recht: 2028 letzter maßgeblicher Kindergeld-Anspruchszeitraum und geschlechtsneutrale Elternzuordnung. Altzuordnung wird niemals kopiert. Alle Voraussetzungen gelten nur für dieses alternative Szenario.</Help>
        {d.newScenario.childrenStatus === "list_confirmed" && <fieldset><legend>Neue Kinderzuordnung {d.year}</legend>
          {d.newScenario.children.map((c, i) => <div key={c.id} className="retirement-child"><label htmlFor={id(`new-child-${c.id}`)}>Neu-Kind {i + 1}: Förderfähigkeit und Zuordnung {d.year}</label>
            <select id={id(`new-child-${c.id}`)} value={c.status} onChange={e => newChange("children", d.newScenario.children.map(x => x.id === c.id ? { ...x, status: e.target.value as typeof x.status } : x))}>{assignments.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
            <button onClick={() => newChange("children", d.newScenario.children.filter(x => x.id !== c.id))}>Neu-Kind {i + 1} entfernen</button></div>)}
          <button onClick={() => newChange("children", [...d.newScenario.children, { id: crypto.randomUUID(), contributionYear: d.year, status: "assignment_unconfirmed" }])}>Neu-Kind hinzufügen</button>
        </fieldset>}
        <label className="retirement-checkbox"><input type="checkbox" checked={d.newScenario.contributionConfirmed} onChange={e => newChange("contributionConfirmed", e.target.checked)} />Derselbe angezeigte Jahres-Eigenbeitrag ist für Person, Jahr und Vertrag im neuen Szenario eigenständig als förderfähig bestätigt.</label>
        <label className="retirement-checkbox"><input type="checkbox" checked={d.newScenario.scenarioConfirmed} onChange={e => newChange("scenarioConfirmed", e.target.checked)} />Alle Voraussetzungen der hypothetischen neuen Standardkonstellation wurden vorgelagert fachlich geprüft. Eine bloße Wunschannahme oder Alt-Bestätigung reicht nicht.</label>
      </>}
    </section>}
    <section className="panel retirement-form" aria-label="Gemeinsamer Jahres-Eigenbeitrag">
      <h2>{step === "b2" ? "Gleicher eigener Jahresbeitrag in beiden Modellen" : "Förderfähiger Jahres-Eigenbeitrag"}</h2>
      <label htmlFor={id("mode")}>B-Beitragsmodus</label><select id={id("mode")} value={d.mode} onChange={e => update(changeOldMode(d, e.target.value as OldDraft["mode"]))}><option value="annual">Jahresbeitrag</option><option value="monthly">Monatsbeitrag</option></select>
      <p>Moduswechsel leert die Beitragsfelder. Bitte neu eingeben und bestätigen.</p>
      {d.mode === "annual" ? <><label htmlFor={id("annual")}>B-Jahres-Eigenbeitrag in Euro</label><input id={id("annual")} inputMode="decimal" value={d.annual} aria-invalid={errorField === "annual"} aria-describedby={errorField === "annual" ? id("error") : undefined} onChange={e => changeContribution("annual", e.target.value)} /></> : <>
        <label htmlFor={id("monthly")}>B-Monatlicher Eigenbeitrag in Euro</label><input id={id("monthly")} inputMode="decimal" value={d.monthly} onChange={e => changeContribution("monthly", e.target.value)} />
        <label htmlFor={id("startMonth")}>B-Startmonat {d.year}</label><select id={id("startMonth")} value={d.startMonth} onChange={e => update({ ...d, startMonth: e.target.value, months: "", contributionConfirmed: false, evidenceQuality: "unconfirmed", comparisonConfirmed: false, newScenario: { ...d.newScenario, contributionConfirmed: false } })}><option value="">Bitte wählen</option>{monthNames.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
        <label htmlFor={id("months")}>B-Beitragswirksame Monatsanzahl</label><select id={id("months")} value={d.months} onChange={e => changeContribution("months", e.target.value)}><option value="">Bitte wählen</option>{Array.from({ length: d.startMonth ? 13 - Number(d.startMonth) : 0 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
        <label className="retirement-checkbox"><input type="checkbox" checked={d.hasOneOff} onChange={e => changeContribution("hasOneOff", e.target.checked)} />B: Zusätzlicher einmaliger Eigenbeitrag</label>
        {d.hasOneOff && <><label htmlFor={id("oneOff")}>B-Einmaliger Eigenbeitrag in Euro</label><input id={id("oneOff")} inputMode="decimal" value={d.oneOff} onChange={e => changeContribution("oneOff", e.target.value)} /></>}
      </>}
      <div className="retirement-annual" aria-live="polite">{amount.status === "valid" ? <><strong>Jahres-Eigenbeitrag: {euro(amount.cents)}</strong>{d.mode === "monthly" && <p>{euro(amount.terms[0])} × {amount.terms[1]} Monatsraten + {euro(amount.terms[2])} einmalig</p>}</> : amount.message}</div>
      <label htmlFor={id("quality")}>B-Beitragsstand</label><select id={id("quality")} value={d.quality} onChange={e => changeContribution("quality", e.target.value as OldDraft["quality"])}><option value="unconfirmed">Bitte ausdrücklich wählen</option><option value="planned">Geplante förderfähige Eigenbeiträge</option><option value="actual">Tatsächlich gezahlte förderfähige Eigenbeiträge</option><option value="conflicting">Widersprüchlich</option><option value="ineligible">Nicht förderfähig</option></select>
      <label className="retirement-checkbox"><input id={id("contributionConfirmed")} type="checkbox" checked={d.contributionConfirmed} onChange={e => change("contributionConfirmed", e.target.checked)} />B: Jahres-Eigenbeitrag für Person, Altvertrag und Beitragsjahr ausdrücklich bestätigt; nur eigene Zahlungen, keine Zulagen, Erträge oder Überträge.</label>
      <Help>Tatsächlich gezahlt und geplant sind alternative Beitragsqualitäten; sie werden nicht addiert. Oktober erlaubt höchstens drei ausdrücklich gewählte Monatsraten. Ein positiver Beitrag unter 60 € kann im unmittelbaren Altstandard eine Teilzulage ergeben.</Help>
      {select("evidenceQuality", "Alt-Gesamtbestätigung der Nachweise", [["unconfirmed", "Noch nicht vollständig bestätigt"], ["confirmed", "Alle Pflichtbelege liegen vor; keine offenen / widersprüchlichen Nachweise oder Korrektur-/Rückforderungsfälle"], ["conflicting", "Nachweise widersprüchlich / noch offen"]])}
      {step === "b2" && <><label className="retirement-checkbox"><input type="checkbox" checked={d.comparisonConfirmed} onChange={e => update({ ...d, comparisonConfirmed: e.target.checked })} />Vergleichsbasis bestätigt: dieselbe Person, dasselbe Jahr und derselbe eigene Jahresbeitrag in beiden getrennten Fördermodellen; unterschiedliche Rechtsannahmen, kein gemeinsamer Anspruch.</label><p>Über 6.840 € ist ausschließlich das neue Modell gesperrt. Keine stille Kappung. Alle Beträge und die Differenz bleiben ohne Einmalbonus.</p></>}
      <button className="primary" onClick={calculateB}>{step === "b1" ? "Alt-Fördervorschau prüfen" : "Getrennte Fördermodelle prüfen"}</button>
    </section>
    <div className="retirement-result" ref={result} tabIndex={-1} aria-live="polite" aria-atomic="true" id={id("error")}>
      {preview ? <>
        <div className={step === "b2" ? "retirement-comparison" : ""}>
          <section className="panel"><h2>Altes Riester-System bei bestätigtem Altbestand</h2><p>{d.quality === "planned" ? "Geplante" : d.quality === "actual" ? "Tatsächlich gezahlte" : "Unbestätigte"} Eigenbeiträge.</p><GrantAmounts preview={preview.old} name="old" /></section>
          {step === "b2" && <section className="panel"><h2>Neues System unter getrennten hypothetischen Voraussetzungen</h2><GrantAmounts preview={preview.newer} name="new" /></section>}
        </div>
        {step === "b2" && (preview.deltaCents !== undefined ? <section className="panel"><h2>Differenz der modellierten Jahreszulagen unter unterschiedlichen Annahmen</h2><p>Neu − Alt, ohne Einmalbonus</p><strong data-testid="comparison-delta">{preview.deltaCents < 0 ? "−" : preview.deltaCents > 0 ? "+" : ""}{euro(Math.abs(preview.deltaCents))}</strong></section>
          : <p role="status" data-testid="comparison-incomplete">Vergleich unvollständig: zwei berechnete Seiten und ausdrücklich bestätigte Vergleichsbasis erforderlich. Keine numerische Differenz.</p>)}
      </> : <p role="status" data-testid="old-empty">Bestätigungen und aktueller Beitrag erforderlich. Keine aktuellen Förderbeträge; Vorschau bewusst neu prüfen.</p>}
    </div>
    <details className="retirement-help"><summary>Regelstand, Quellen und Modellgrenzen</summary>
      <p>Jahresbezogene Modellrechnung; keine individuelle Förderzusage. Ohne Bonus, Steuern, Kosten, Rendite, Vertragswerte oder Wechselentscheidung.</p>
      {[rules, ...(step === "b2" ? [newRules] : [])].map((r, i) => r && <section key={r.id}><p>{i === 0 ? "Alt" : "Neu"}: {r.id} · Beitragsjahr {r.contributionYear} · Geprüft am {r.checkedOn} · {r.calculationVersion}</p><ul>{r.sources.map(s => <li key={s}><a href={s} target="_blank" rel="noreferrer">{s}</a></li>)}</ul></section>)}
      <p>Halbcent und divergierende Faktor-/Prozentlesarten bleiben Fachprüfstatus ohne Förderzahl. Partnerabhängigkeit, Mehrverträge, Bonusjahr, Sonderbemessung und rückwirkende Korrekturen brauchen getrennte Fachprüfung. Diese Oberfläche bescheinigt keinen realen Regimewechsel.</p>
    </details>
  </>;
}
