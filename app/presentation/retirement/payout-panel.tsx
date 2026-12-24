import { PayoutComparison, type Strategy } from "./payout-comparison";
import type { ModelTaxYear } from "../../domain/retirement/model-tax-origin";
import { useEffect, useId, useMemo, useState, type Dispatch, type FormEvent, type Ref, type SetStateAction } from "react";
import { jsonHash } from "../../domain/case/recovery-hash";
import { requireAvd } from "../../domain/retirement/avd-data";
import { euros, outputCents, signedOutputCents } from "../../domain/retirement/model-decimal";
import { monthIndex } from "../../domain/retirement/premium-calendar";
import { calculateDynamicPayout, calculateModelAnnuity, payoutSplit, splitUnionPayout, type PlanPayout } from "../../domain/retirement/product-payout";
import { publishedProductCatalog } from "../../domain/retirement/published-product-catalog";
import { calculateNeutralPayout } from "../../domain/retirement/neutral-payout";
import { modelIssue, open } from "../../domain/retirement/premium-contract";
import { BERLIN_CALENDAR, deflatorFor } from "../../domain/retirement/premium-price";
import type { CapitalTerms } from "./capital-development";
import type { CustomerPlan } from "./customer-plan-adapter";
import { chartMoney, monthLabel, PremiumChart } from "./premium-chart";
import { ownPaymentIssueText, type timedPaymentBasis, type BoundFundingEvidence, type SelectedFunding } from "./premium-plan-adapter";
import type { TimelineDraft } from "./premium-timeline";
import { parseEuroCents } from "./direct-grant-adapter";
import { AnnuityProofForm, HybridDetails, ProductPayoutDetails, SeparateCostDetails, SmallPensionDetails, type SettlementEligibility } from "./payout-advice-details";
import { DEFAULT_PRODUCT_PAYOUT, matchesProductPlan, modeledHybridPools, parsePayoutReturn, payoutConditions, payoutProducts, productPlanEnd, type ProductPayoutSettings } from "./payout-advice";
import type { ProductId } from "./product-finder-data";
import type { FinderContext } from "./product-finder-timing";
import { effectiveGuaranteeCapital, activeAnnuityProof, annuityProofScope, boundPayoutCost, confirmPayoutProof, currentPayoutProofs, payoutCalendar, payoutCostForPlan, payoutPrice, payoutSources, projectPayoutBasis,
  recordPayoutProof, type PayoutProof, type PayoutProofs, type PayoutSource } from "./payout-basis";
import { PayoutNetPanel, type NetPersonal } from "./payout-net-panel";
import type { StressSettings } from "./stress-development";

export type PayoutSettings = ProductPayoutSettings & {
  source: PayoutSource;
  endAge: string;
  endAgeEdited: boolean;
  rate: string;
  lump: string;
  fundedLump: string;
  unfundedLump: string;
  valueBasis: CapitalTerms["valueBasis"] | null;
};
export const DEFAULT_PAYOUT: PayoutSettings = { ...DEFAULT_PRODUCT_PAYOUT, source: "main", endAge: "90", endAgeEdited: false, rate: "3,00", lump: "0", fundedLump: "0", unfundedLump: "0", valueBasis: null };

const euroInteger = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
function sumMoney(cents: bigint) {
  return euroInteger.formatToParts(cents / 100n).map(part => part.type === "fraction"
    ? String(cents % 100n).padStart(2, "0") : part.value).join("");
}
const pct = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
const ageLabel = (age: number) => `${age} Jahre`;
const offerDay = new Intl.DateTimeFormat("sv-SE", { timeZone: BERLIN_CALENDAR.timeZone, dateStyle: "short" });

function lumpPercent(value: string, max: number, path: string) {
  requireAvd(/^\d{1,3}(?:[.,]\d{1,2})?$/.test(value), "PAYOUT_LUMP_INVALID", path);
  const bps = Math.round(Number(value.replace(",", ".")) * 100);
  requireAvd(bps <= max, "PAYOUT_LUMP_INVALID", path);
  return bps;
}

function notice(reason: string | null) {
  if (reason?.startsWith("OWN_") && reason.endsWith("_OPEN")) return ownPaymentIssueText(reason);
  switch (reason) {
    case "PAYOUT_UNION_LUMP_INVALID": return "Geben Sie 0 bis 30 % des geförderten und 0 bis 100 % des ungeförderten Kapitals ein.";
    case "PAYOUT_ORIGIN_INVALID": return "Prüfen Sie die Zuordnung der Kapitalanteile.";
    case "PAYOUT_LUMP_INVALID": return "Geben Sie für das Teilkapital 0 bis 30 % ein.";
    case "TOTAL_RETURN_INVALID": case "TOTAL_RETURN_RANGE":
      return "Geben Sie für die Auszahlungsphase eine Rendite von −10 bis 15 % mit bis zu zwei Nachkommastellen ein.";
    case "PAYOUT_DURATION_INVALID": return "Das Auszahlende muss nach dem Start liegen. Der Modellzeitraum umfasst höchstens 1.200 Monate.";
    case "PAYOUT_START_INVALID": case "INVALID_MONTH": case "PAYOUT_AGE_INVALID":
      return "Prüfen Sie den Auszahlbeginn. Der erste Auszahlungsmonat muss nach dem letzten Sparmonat liegen.";
    case "PAYOUT_FACTOR_OPEN": return "Geben Sie einen gültigen Modellfaktor ein. Null ist möglich.";
    case "PAYOUT_PROOF_OPEN": return "Das bestätigte Startkapital ist für diesen Fall und Stichtag offen.";
    case "PAYOUT_SOURCE_OPEN": case "INVALID_STRESS_EVENT": case "STRESS_LOSS_INVALID":
      return "Die gewählte Kapitalquelle ist mit den aktuellen Einstellungen offen. Prüfen Sie die Annahmen in A4.";
    case "PAYOUT_PRICE_OPEN": case "PRICE_FACTOR_OUT_OF_RANGE":
      return "Die Kaufkraft ist mit dieser Preisbasis offen. Prüfen Sie in A4 die Inflation oder wählen Sie Nominal.";
    case "PAYOUT_SCREEN_BLOCKED": return "Die Anzeige der Berechnung ist hier gesperrt.";
    case "balance_out_of_range": return "Ein Betrag liegt außerhalb des darstellbaren Modellbereichs.";
    default: return "Bitte prüfen Sie Zahlungen, Förderzuordnung und Modellannahmen in A2 und A4.";
  }
}

function PayoutChart({ result, convert, calendar, basisLabel, dynamic }: {
  result: PlanPayout; dynamic: boolean;
  convert: (cents: number, month: string) => number;
  calendar: ReturnType<typeof payoutCalendar>; basisLabel: string;
}) {
  const [selected, inspect] = useState<number | null>(null);
  const months = [calendar.valuationEnd, ...result.rows.map(row => row.month)];
  const finalExtra = (row: PlanPayout["rows"][number], i: number) => "finalExtraCents" in row ? row.finalExtraCents as number
    : i === result.rows.length-1 ? Math.max(0,row.paidCents-result.rateCents) : 0;
  const paid = [null, ...result.rows.map((row,i) => convert(row.paidCents-finalExtra(row,i), row.month))];
  const last = result.rows.at(-1)!;
  const closing = finalExtra(last,result.rows.length-1);
  const monthly = { axisLabel: basisLabel, openingLabel: "Planstart",
    age: (month: string) => calendar.age(month === calendar.valuationEnd ? calendar.payout : month) };
  return <div className={`avd-linked-plots avd-payout-plot${dynamic ? " avd-payout-dynamic" : ""}`}>
    <PremiumChart title="Monatliche Bruttoauszahlung" months={months} selected={selected} inspect={inspect}
      monthly={monthly}
      series={[{ label: "Auszahlung im Monat", color: "#126b83", primary: true, values: paid }]} />
    {closing > 0 && <p className="avd-note">Zusätzliche Schlusszahlung {monthLabel(last.month)}: <b>{chartMoney(convert(closing,last.month))}</b></p>}
    <PremiumChart title="Verbleibendes Kapital" months={months} selected={selected} inspect={inspect}
      compact monthly={monthly}
      series={[
        { label: "Restkapital", color: "#376284", primary: true,
          values: [convert(result.planStartCents, calendar.payout), ...result.rows.map(row => convert(row.balanceCents, row.month))] },
        { label: "Auszahlung im Monat", color: "#126b83", tooltipOnly: true, values: [null, ...result.rows.map(row => convert(row.paidCents,row.month))] },
      ]} />
  </div>;
}

function ProofForm({ payout, binding, contractId, productId, save, changeContract }: {
  productId?: ProductId; payout: string; binding: string; contractId: string | null; save: (proof: PayoutProof) => void;
  changeContract: (() => void) | null;
}) {
  const id = useId();
  const [kind, setKind] = useState<PayoutProof["kind"]>("confirmed");
  const [status, setStatus] = useState("");
  const [contractDraft, setContractDraft] = useState("");
  const record = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const get = (name: string) => String(values.get(name) ?? "");
    const start = get("contract-start"), earlierStatutoryPension = get("earlier-pension");
    const contractTerms = productId && (start || earlierStatutoryPension) ? { start, earlierStatutoryPension } : undefined;
    if (contractTerms && ((start && (start < "2027-01" || start >= payout)) || (earlierStatutoryPension && earlierStatutoryPension > payout))) {
      setStatus("Prüfen Sie Vertragsbeginn und Beginn der gesetzlichen Altersleistung.");
      return;
    }
    const proof = confirmPayoutProof({ kind, payout, month: get("month"), amount: get("amount"), productId, contractTerms,
      reference: get("reference"), contractId: get("contract"), attested: values.has("attested"),
      funded: get("funded"), unfunded: get("unfunded") }, binding, contractId);
    if (!proof) {
      setStatus(contractId !== null && get("contract").trim() !== contractId
        ? "Der Beleg muss zum gebundenen Vertrag gehören."
        : "Prüfen Sie Betrag, Bezugsmonat und Belegzuordnung. Belegte Teilbeträge dürfen zusammen höchstens dem Gesamtbetrag entsprechen.");
      return;
    }
    save(proof);
    form.reset();
    setContractDraft("");
    setStatus("Belegwert für den aktuellen Fall und Stichtag übernommen.");
  };
  return <details className="avd-payout-details">
    <summary>Vertrags- oder Angebotswert belegen</summary>
    {binding ? <form className="avd-payout-proof" onSubmit={record}>
      <label><span id={id + "-kind"}>Wertart</span><select aria-labelledby={id + "-kind"} value={kind} onChange={event => setKind(event.target.value === "minimum" ? "minimum" : "confirmed")}>
        <option value="confirmed">Bestätigtes Startkapital</option><option value="minimum">Belegte Mindestleistung</option>
      </select></label>
      <label>Betrag in Euro<input name="amount" inputMode="decimal" required /></label>
      <label>Bezugsmonat<input type="month" name="month" required /></label>
      <label>Vertragsreferenz<input name="contract" value={contractId ?? contractDraft} readOnly={contractId !== null}
        onChange={event => setContractDraft(event.target.value)} maxLength={100} required /></label>
      {changeContract && <button type="button" className="secondary" onClick={event => {
        changeContract();
        event.currentTarget.form?.reset();
        setContractDraft("");
        setStatus("Erfassen Sie die Belege für den neuen Vertrag.");
      }}>Vertrag wechseln und Belegwerte entfernen</button>}
      <label>Belegreferenz<input name="reference" maxLength={140} required /></label>
      {kind === "confirmed" && <details>
        <summary>Belegte Kapitalanteile (optional)</summary>
        <label>Gefördertes Kapital in Euro<input name="funded" inputMode="decimal" /></label>
        <label>Ungefördertes Kapital in Euro<input name="unfunded" inputMode="decimal" /></label>
      </details>}
      {productId && kind === "confirmed" && <details>
        <summary>Belegte Voraussetzungen (optional)</summary>
        <label>Abschlussmonat im neuen AVD-Tarif<input type="month" name="contract-start" min="2027-01" /></label>
        <label>Beginn einer gesetzlichen Altersleistung vor dem 65. Geburtstag<input type="month" name="earlier-pension" /></label>
      </details>}
      <label className="retirement-checkbox"><input type="checkbox" name="attested" required />
        Ich habe den Beleg für die Person, den Vertrag und den Auszahlbeginn geprüft.</label>
      <button type="submit" className="secondary">Belegwert übernehmen</button>
    </form> : <p className="avd-note">Für einen Belegwert brauchen Sie einen ausdrücklich angegebenen Auszahlbeginn und eine geklärte Vertragsgrundlage.</p>}
    {status && <p role="status">{status}</p>}
  </details>;
}

export function PayoutPanel({ headingRef, plan, basis, timing, setPayout, settings, change, terms, stressSettings, selection,
  caseId, caseRevision, fundingEvidence, fundingOpen, taxYears, screenAllowed, existingContract, previewBlocked, multipleContracts,
  advisor, proofs, changeProofs, editCapital, editStress, finderContext, selectedProducts, netPersonal, setNetPersonal, netDetailsOpen, setNetDetailsOpen }: {
  headingRef: Ref<HTMLHeadingElement>; plan: CustomerPlan; basis: ReturnType<typeof timedPaymentBasis>; timing: TimelineDraft;
  setPayout: (month: string) => void; settings: PayoutSettings; change: (settings: PayoutSettings) => void; terms: CapitalTerms;
  stressSettings: StressSettings; selection: SelectedFunding | null; caseId: string; caseRevision: string;
  fundingEvidence: BoundFundingEvidence | null; fundingOpen: boolean; taxYears: readonly ModelTaxYear[]; screenAllowed: boolean; existingContract: boolean;
  previewBlocked: boolean; multipleContracts: boolean; advisor: boolean; proofs: PayoutProofs | null;
  changeProofs: Dispatch<SetStateAction<PayoutProofs | null>>;
  netPersonal: NetPersonal; setNetPersonal: Dispatch<SetStateAction<NetPersonal>>;
  netDetailsOpen: boolean; setNetDetailsOpen: (open:boolean)=>void;
  editCapital: () => void; editStress: () => void; finderContext: FinderContext; selectedProducts: readonly ProductId[];
}) {
  const id = useId();

  const [comparisonStrategies, setComparisonStrategies] = useState<Strategy[]>([]);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [settlementEligibility, setSettlementEligibility] = useState<SettlementEligibility | null>(null);
  const valueBasis = settings.valueBasis ?? terms.valueBasis;
  const source = settings.source;
  const product = screenAllowed ? payoutProducts.find(item => item.id === settings.product) : undefined;
  const ruv = product?.provider === "R+V";
  const annuity = product?.annuity.status === "public" && settings.form === "annuity";
  const union = product?.provider === "Union Investment";
  const dynamic = Boolean((union || ruv) && !annuity);
  const interval = union && product.id !== "basis" ? 36 : 12;
  const tariff = product ? publishedProductCatalog.catalog.current.find(ref => ref.kind === "tariff" && ref.id === product.id + "-planung")?.hash ?? null : null;
  const usesStress = source === "reference" || source === "stress" || source === "alternateReference" || source === "alternateStress";
  const update = <K extends keyof PayoutSettings>(key: K, value: PayoutSettings[K]) => change({ ...settings, [key]: value });
  const calendarResult = useMemo(() => {
    if (!basis.timeline) return null;
    try { return { status: "computed" as const, value: payoutCalendar(basis.timeline, timing, plan.birthYear) }; }
    catch (error) { return modelIssue(error); }
  }, [basis.timeline, timing, plan.birthYear]);
  const calendar = calendarResult?.status === "computed" ? calendarResult.value : null;
  const people = new Set(fundingEvidence?.data.people.map(person => person.personId));
  const contracts = new Set([...fundingEvidence?.data.documentedYears.keys() ?? []].map(key => (JSON.parse(key) as [string, number])[0]));
  const contractId = [...contracts][0] ?? null;
  const personId = [...people][0] ?? caseId;
  const binding = screenAllowed && !previewBlocked && !multipleContracts && people.size <= 1 && contracts.size <= 1
    && basis.payments.status === "valid" && calendar && !calendar.assumedDate
    ? jsonHash([caseId, caseRevision, personId, contractId, plan.evidence.regime, calendar.payout]) : "";
  const proofScope = { binding, contractId, payout: calendar?.payout ?? "" };
  const currentProofs = currentPayoutProofs(proofs, proofScope);
  const minimum = currentProofs?.minimum?.productId === product?.id ? currentProofs?.minimum ?? null : null;
  const confirmed = currentProofs?.confirmed?.productId === product?.id ? currentProofs?.confirmed ?? null : null;
  const now = useMemo(() => new Date().toISOString(), [caseId, caseRevision, terms]);
  const today = offerDay.format(new Date());
  const modelSource = source === "confirmed" ? "main" : source;
  const projection = useMemo(() => screenAllowed && basis.timeline && calendar && basis.payments.status === "valid" && !previewBlocked
    ? projectPayoutBasis({ plan, caseId, caseRevision, terms, timeline: basis.timeline, calendar, selection, fundingEvidence,
      fundingOpen, taxYears, stressSettings, existingContract, now, source: modelSource }) : null,
  [screenAllowed, basis, calendar, previewBlocked, plan, caseId, caseRevision, terms, selection, fundingEvidence, fundingOpen,
    taxYears, stressSettings, existingContract, now, modelSource]);
  const model = projection?.status === "computed" ? projection : null;
  const incompatiblePath = Boolean(product && model?.provenance.product && product.id !== model.provenance.product);
  const rawCapital = source === "confirmed" ? confirmed?.cents ?? null : incompatiblePath ? null : model?.nominalCents ?? null;
  const guaranteed = product?.id === "garantie" && plan.evidence.regime !== "old" ? minimum?.cents ?? null : null;
  const guaranteeResult = effectiveGuaranteeCapital(rawCapital, guaranteed, source==="confirmed");
  const capital = guaranteeResult.capital;
  const rawTaxCapital = source === "confirmed" ? confirmed?.taxCapital : model?.provenance.taxCapital;
  const taxCapital = guaranteeResult.addition && rawCapital!==null
    ? rawTaxCapital ? (rawTaxCapital.some(part=>part.kind==="unknown")
      ? rawTaxCapital.map(part=>part.kind==="unknown"?{...part,cents:(part.cents??0)+guaranteeResult.addition!}:part)
      : [...rawTaxCapital,{kind:"unknown" as const,cents:guaranteeResult.addition}])
      : [{kind:"unknown" as const,cents:capital}]
    : rawTaxCapital;
  const parsed = useMemo(() => {
    try {
      const lumpBps = union ? 0 : Math.round(Number(settings.lump.replace(",", ".")) * 100);
      requireAvd(union || /^-?\d{1,2}(?:[.,]\d{1,2})?$/.test(settings.lump) && lumpBps >= 0 && lumpBps <= 3000, "PAYOUT_LUMP_INVALID", "lump");
      const fundedBps = union ? lumpPercent(settings.fundedLump, 3000, "fundedLump") : 0;
      const unfundedBps = union ? lumpPercent(settings.unfundedLump, 10000, "unfundedLump") : 0;
      const rateBps = annuity ? 0 : parsePayoutReturn(settings.rate);
      return { status: "computed" as const, rateBps, lumpBps, fundedBps, unfundedBps };
    } catch (error) { return modelIssue(error); }
  }, [settings.rate, settings.lump, settings.fundedLump, settings.unfundedLump, annuity, union]);
  const startingAge = calendar?.age(calendar.payout) ?? null;
  const suggestedAge = ruv || product?.id === "basis" ? "85" : "90";
  const ageDraft = product ? product.id === "basis" ? "85" : settings.productEndAge ?? suggestedAge : settings.endAge;
  const endAge = /^\d{1,4}$/.test(ageDraft) ? Number(ageDraft) : null;
  const end = useMemo(() => {
    if (annuity || !calendar || endAge === null || startingAge === null || endAge <= startingAge || endAge > startingAge + 100) return null;
    try { return productPlanEnd(product, endAge, calendar.payout, calendar.endAtAge); }
    catch (error) { modelIssue(error); return null; }
  }, [annuity, calendar, endAge, product, startingAge]);
  const durationIssue = !annuity && calendar && (!end || endAge === null || !matchesProductPlan(product, endAge, calendar.payout, end));
  const termsProof = confirmed?.contractTerms ?? null;
  const oldRegime = plan.evidence.regime === "old";
  const conditions = product && calendar ? payoutConditions(product, finderContext, calendar.payout, oldRegime, calendar.assumedDate, termsProof) : [];
  const conditionsMet = conditions.length > 0 && conditions.every(condition => condition.status === "met");
  const conditionsUnmet = conditions.some(condition => condition.status === "unmet");
  const modelConditionsMet = conditions.length > 0 && conditions.filter(condition => condition.label !== "Auszahltermin").every(condition => condition.status === "met");
  const newRegime = !oldRegime && Boolean(termsProof?.start || !finderContext.existingContract && finderContext.start && finderContext.start >= "2027-01");
  const factorCents = parseEuroCents(settings.factor);
  const lumpBps = parsed.status === "computed" ? parsed.lumpBps : null;
  const lifetimeScope = annuityProofScope({ binding, confirmed, productId: product?.id, tariff,
    capitalCents: source === "confirmed" ? capital : null, lumpBps, guarantee: settings.guarantee, surplus: settings.surplus });
  const activeOffer = annuity && !conditionsUnmet
    ? activeAnnuityProof(currentProofs?.annuity, lifetimeScope, currentProofs?.contractId ?? null, today) : null;
  const documentedScope = binding && confirmed && source === "confirmed" && tariff
    ? jsonHash([binding, tariff, confirmed.evidence.version, confirmed.contractId, calendar?.payout]) : "";
  const hybridScope = product?.id === "ruv-garantie-80" ? documentedScope : "";
  // Compare a saved fund plan against the same valid, contract-bound proof even
  // if the current form is an annuity. Only the fund plan consumes the cost.
  const costProof = boundPayoutCost(currentProofs?.cost, ruv ? documentedScope : "");
  const validCost = dynamic && calendar && end ? payoutCostForPlan(costProof, calendar.payout, end) : null;
  const provedHybrid = hybridScope && currentProofs?.hybrid?.scope === hybridScope ? currentProofs.hybrid : null;
  const modelHybrid = product?.id === "ruv-garantie-80" && model?.provenance.product === product.id
    && source !== "confirmed" && capital !== null && model.provenance.contributionWeights
    ? modeledHybridPools(model.provenance.portfolio, model.provenance.contributionWeights, capital) : null;
  const selective = useMemo(() => {
    if (!union || !calendar || capital === null || parsed.status !== "computed") return null;
    try {
      return { status: "computed" as const, value: splitUnionPayout(capital, taxCapital,
        parsed.fundedBps, parsed.unfundedBps, calendar.payout) };
    } catch (error) { return modelIssue(error); }
  }, [union, calendar, capital, parsed, taxCapital]);
  const unionSplit = selective?.status === "computed" ? selective.value : null;
  const split = union ? unionSplit
    : calendar && capital !== null && lumpBps !== null ? payoutSplit(capital, lumpBps, calendar.payout) : null;
  const capitalOnly = Boolean(unionSplit && unionSplit.lumpCents > 0 && unionSplit.planStartCents === 0);

  useEffect(() => {
    // Drop incompatible offer evidence so returning to a previous setting cannot revive it.
    if (!currentProofs?.annuity || activeOffer) return;
    changeProofs(prior => prior === currentProofs ? { ...prior, annuity: undefined } : prior);
  }, [activeOffer, currentProofs, changeProofs]);

  const display = useMemo(() => {
    if (!screenAllowed || !calendar || capital === null || parsed.status !== "computed" || union && !unionSplit || durationIssue) return null;
    try {
      const rate = annuity && factorCents !== null
        ? calculateModelAnnuity(capital, calendar.payout, parsed.lumpBps, factorCents, taxCapital) : null;
      const result = annuity || !end || capitalOnly ? null : dynamic
        ? calculateDynamicPayout(capital, calendar.payout, end, parsed.rateBps, parsed.lumpBps, validCost ? [validCost.cost] : [],
          unionSplit ? { interval, selective: unionSplit } : undefined)
        : calculateNeutralPayout(capital, calendar.payout, end, parsed.rateBps, parsed.lumpBps);
      if (!rate && !result && !capitalOnly) return open("PAYOUT_FACTOR_OPEN", "factor");
      let price = null;
      if (valueBasis === "real") {
        try { price = model?.price ?? payoutPrice(terms, now); }
        catch (error) { modelIssue(error); return open("PAYOUT_PRICE_OPEN", "price"); }
      }
      const deflate = price ? deflatorFor(price) : null;
      const convert = (cents: number, month: string) => deflate ? outputCents(deflate(euros(cents), month), month) : cents;
      convert(capital, calendar.payout);
      if (rate) convert(rate.rateCents, calendar.payout);
      for (const row of result?.rows ?? []) {
        convert(row.balanceCents, row.month);
        convert(row.paidCents, row.month);
      }
      const convertSigned = (cents: number, month: string) => deflate ? signedOutputCents(deflate(euros(cents), month), month) : cents;
      return { status: "computed" as const, result, rate, price, convert, convertSigned };
    } catch (error) { return modelIssue(error); }
  }, [screenAllowed, calendar, capital, parsed, annuity, factorCents, dynamic, end, durationIssue, valueBasis, terms, now, model?.price, taxCapital, validCost, capitalOnly, union, unionSplit, interval]);
  const computed = display?.status === "computed" ? display : null;
  const result = computed?.result ?? null;
  const problem = !screenAllowed ? "PAYOUT_SCREEN_BLOCKED"
    : calendarResult?.status === "O" ? calendarResult.reason
      : capital === null ? source === "confirmed" ? "PAYOUT_PROOF_OPEN" : projection?.status === "O" ? projection.reason : null
        : parsed.status === "O" ? parsed.reason === "PAYOUT_LUMP_INVALID" && union ? "PAYOUT_UNION_LUMP_INVALID" : parsed.reason
          : selective?.status === "O" ? selective.reason : durationIssue ? "PAYOUT_DURATION_INVALID" : display?.status === "O" ? display.reason : null;
  const optionVisible = (value: PayoutSource) => value === source || value === "main" || value === "reference" || value === "stress"
    || value === "lower" && terms.scenarios || value === "higher" && terms.scenarios || value === "without" && terms.compareWithout
    || (value === "alternateReference" || value === "alternateStress") && stressSettings.compare || value === "confirmed" && Boolean(confirmed);
  const caption = display?.status === "computed" && display.price
    ? `In Preisen von ${monthLabel(display.price.referenceMonth)} · ${pct.format(display.price.inflation.bps / 100)} % Inflation p. a.`
    : "Nominale Beträge zum jeweiligen Zeitpunkt";
  const firstRate = calendar && computed && !capitalOnly ? chartMoney(computed.convert(
    result ? valueBasis === "real" || dynamic ? result.rows[0].paidCents : result.rateCents : computed.rate!.rateCents, calendar.payout)) : null;
  const lastMonth = result?.rows.at(-1)?.month;
  const fundsOpen = source !== "confirmed" && model?.provenance.fundingOpen;
  const availableMonths = calendar && end && !durationIssue ? monthIndex(end) - monthIndex(calendar.payout) : null;
  const smallPensionContract = confirmed?.contractId ?? minimum?.contractId ?? null;
  const smallPensionScope = jsonHash([binding, caseId, caseRevision, personId, smallPensionContract, currentProofs?.contractId,
    product?.provider, product?.id, tariff, calendar?.payout, annuity, newRegime,
    source, capital, availableMonths, minimum?.evidence.version, confirmed?.evidence.version,
    activeOffer?.version, source === "confirmed" ? null : model?.provenance.resultRevision]);
  const settlement = settlementEligibility?.scope === smallPensionScope ? settlementEligibility : null;
  const actualContract = advisor && documentedScope && conditionsMet ? confirmed?.contractId ?? null : null;
  const netScope = jsonHash([smallPensionScope, settlement?.identity, advisor, screenAllowed, previewBlocked, actualContract, terms,
    end, lumpBps, parsed, unionSplit, taxCapital, settings.factor, settings.guarantee, settings.surplus, validCost?.cost]);
  const knownBirth = plan.birthYear && timing.birthMonth && !timing.birthMonthAssumed
    ? `${plan.birthYear}-${timing.birthMonth.padStart(2, "0")}` : "";
  const resetFormAssumptions = () => setNetPersonal(prev => ({ ...prev, insuranceDraft:{...prev.insuranceDraft,relevant:""} }));
  const pickProduct = (value: PayoutSettings["product"]) => {
    resetFormAssumptions();
    setComparisonStrategies([]);
    const retainedEnd = !product && settings.endAgeEdited ? settings.endAge : settings.productEndAge;
    change({ ...settings, product: value, form: "plan", productEndAge: retainedEnd, fundedLump: "0", unfundedLump: "0",
      source: source === "confirmed" ? "main" : source });
    changeProofs(prior => prior ? { ...prior, annuity: undefined, hybrid: undefined, cost: undefined,
      minimum: prior.minimum?.productId ? undefined : prior.minimum,
      confirmed: prior.confirmed?.productId ? undefined : prior.confirmed } : prior);
  };
  const rentSurplus = settings.surplus === "immediate" ? "Sofortüberschussrente" : "Dynamische Überschussrente";
  const offerMoney = (cents: number | null | undefined) => cents == null ? "Offen" : chartMoney(cents);
  const proofValue = (kind: PayoutProof["kind"], current: PayoutProof | null) => current && screenAllowed
    ? <>{chartMoney(current.cents)} · {monthLabel(current.month)}{advisor && <>
      <small>Vertrag {current.contractId} · {current.evidence.source}</small>
      <button type="button" className="avd-savings-link" onClick={() => changeProofs(prior => {
        const active = currentPayoutProofs(prior, proofScope);
        return active && active[kind] === current ? { ...active, [kind]: undefined,
          ...(kind === "confirmed" ? { annuity: undefined, hybrid: undefined, cost: undefined } : {}) } : prior;
      })}>Belegwert entfernen</button>
    </>}</> : proofs?.[kind] && screenAllowed ? "Erneut für den aktuellen Fall und Stichtag prüfen" : "Offen";

  return <section className="panel avd-development avd-payout" aria-labelledby={id}>
    <header className="avd-development-header">
      <div><h1 ref={headingRef} id={id} tabIndex={-1}>Ihr Auszahlplan</h1>
        <p className="retirement-session-note">Vorschau · Nur synthetische Eingaben · Keine Speicherung</p></div>
      <div className="avd-segment" role="group" aria-label="Wertbasis">
        <button type="button" aria-pressed={valueBasis === "nominal"} onClick={() => update("valueBasis", "nominal")}>Nominal</button>
        <button type="button" aria-pressed={valueBasis === "real"} onClick={() => update("valueBasis", "real")}>Kaufkraft</button>
      </div>
    </header>
    <div className="avd-development-grid avd-payout-grid">
      <div className="avd-payout-main">
        {product && <div className="avd-payout-product-heading"><strong>{product.name}</strong>
          <span>{annuity ? "Lebenslange Leibrente" : dynamic ? "Dynamischer Fondsplan" : "Fondsplan mit neutraler Modellrate"}</span></div>}
        {product && modelConditionsMet && (source !== "confirmed" || !termsProof?.start) && <p className="avd-note">Tarifliche Voraussetzungen im Modell erfüllt. Tatsächlicher Vertragsnachweis separat offen.</p>}
        {product && !modelConditionsMet && <p className="avd-note avd-payout-condition">{conditionsUnmet
          ? "Eine tarifliche Voraussetzung ist im gewählten Szenario nicht erfüllt. Berechenbare Beträge dienen als Modellorientierung."
          : "Tarifliche Voraussetzungen sind offen. Die Bruttoleistung dient als Modellorientierung."}</p>}
        {computed && calendar && (firstRate !== null || capitalOnly) && split ? <>
          <div className="avd-payout-result">
            <div className="avd-payout-hero" aria-live="polite">
              {capitalOnly ? <><span>Einmalige Auszahlung vor Steuern</span>
                <strong data-testid="payout-lump">{chartMoney(computed.convert(split.lumpCents, calendar.payout))}</strong>
                <small>Nach der Entnahme ist kein Kapital für Monatszahlungen verfügbar.</small></> : <>
              <span>{valueBasis === "real" ? "Erste Monatszahlung in Kaufkraft" : annuity ? "Lebenslange monatliche Modellrente"
                : dynamic ? "Anfängliche Monatsrate" : "Monatliche Modellrate"} vor Steuern</span>
              <strong data-testid="payout-rate">{firstRate}</strong>
              <small>{annuity ? "Modellannahme. Der tatsächliche Faktor ergibt sich aus dem individuellen Vertrag oder Angebot."
                : union ? `Modellrechnung. Die Sollrate ergibt sich aus dem Restvermögen geteilt durch die Restmonate. Sie wird zu Beginn und danach alle ${interval} Monate neu berechnet. Die tatsächliche Rate kann abweichen.`
                  : dynamic ? "Modellrechnung. Die Sollrate wird am Beginn und an jedem Jahrestag neu festgelegt."
                  : product ? "Modellrechnung. Die tatsächliche Rate kann abweichen. Die Herstellermechanik ist offen."
                    : fundsOpen ? "Modellrate auf Basis der berechenbaren Zahlungen · Zulagen offen"
                      : source === "confirmed" ? "Neutrale Projektion aus bestätigtem Kapital" : "Neutrale Projektion aus Modellkapital"}</small></>}
            </div>
            <dl className="avd-payout-metrics">
              <div><dt>Auszahlbeginn</dt><dd>{monthLabel(calendar.payout)} · {ageLabel(startingAge!)}</dd>
                <small>{calendar.assumedDate ? "Modelltermin nach dem Spar- oder Bewertungsende" : "Gewählter Modelltermin"}{calendar.assumedAge ? " · Alter geschätzt" : ""}</small></div>
              {result && lastMonth && <div><dt>Letzter Planmonat</dt><dd>{monthLabel(lastMonth)} · {ageLabel(calendar.age(lastMonth))}</dd>
                <small>{ruv ? `${result.rows.length / 12} Jahre bis zum Modellende mit ${endAge}` : `${result.rows.length} Monate bis zum ${endAge}. Geburtstag`}</small></div>}
              {split.lumpCents > 0 && !capitalOnly && <div><dt>Einmalige Auszahlung</dt><dd data-testid="payout-lump">{chartMoney(computed.convert(split.lumpCents, calendar.payout))}</dd></div>}
              <div><dt>{annuity ? "Verrentungskapital" : "Kapital für Monatszahlungen"}</dt><dd data-testid="payout-start-capital">{chartMoney(computed.convert(split.planStartCents, calendar.payout))}</dd></div>
            </dl>
          </div>
          {!previewBlocked && <PayoutNetPanel key={netScope}
            cashflow={{ start: calendar.payout, capitalCents: split.capitalCents, lumpCents: split.lumpCents, plan: result,
              positions: taxCapital, selective: unionSplit, annuityCents: computed.rate?.rateCents ?? null, settlement: false }}
            rates={computed.rate ? { model: computed.rate.rateCents, guarantee: activeOffer?.guaranteedCents ?? null,
              offer: activeOffer?.totalCents ?? null } : null}
            eligible={newRegime && !conditionsUnmet} canSettle={Boolean(settlement?.eligible)} today={today}
            contract={actualContract} advisor={advisor} assessedAge={startingAge}
            knownBirth={knownBirth} possibleStart={termsProof?.start || (!existingContract ? finderContext.start ?? "" : "")}
            priceLabel={caption} convert={computed.convertSigned}
            realConvert={(cents, month) => {
              try { const price = model?.price ?? payoutPrice(terms, now); return signedOutputCents(deflatorFor(price)(euros(cents),month),month); }
              catch { return null; }
            }} personal={netPersonal} changePersonal={setNetPersonal} detailsOpen={netDetailsOpen} changeDetailsOpen={setNetDetailsOpen} />}
          {result && lastMonth && <>
            <PayoutChart key={`${calendar.payout}:${lastMonth}:${source}:${settings.product}`} dynamic={dynamic}
              result={result} calendar={calendar} convert={computed.convert} basisLabel={caption} />
            {dynamic && <p className="avd-note">Modell mit monatlicher Wertentwicklung und Zahlung am Monatsende. Die letzte Zahlung enthält im Modell etwaiges Restkapital.</p>}
            <p className="avd-note avd-payout-total"><span>Nominale Auszahlungen insgesamt{result.lumpCents > 0 ? " einschließlich Teilkapital" : ""}</span>
              <b data-testid="payout-total">{sumMoney(result.totalCents)}</b></p>
          </>}
          <PayoutComparison key={settings.product} settings={settings} saved={comparisonStrategies} save={setComparisonStrategies} open={comparisonOpen} onOpen={setComparisonOpen} guaranteedRate={activeOffer?.guaranteedCents ?? null}
            context={{calendar, capital:split.capitalCents, product, positions:taxCapital, costProof, convert:computed.convert}} />
        </> : <div className="avd-development-empty" role="status">
          <strong>Monatliche Auszahlung offen</strong>
          <p>{incompatiblePath ? "Der gewählte A4-Produktpfad gehört zu einem anderen Produkt. Wählen Sie eine passende Kapitalquelle."
            : product && durationIssue ? ruv ? "Wählen Sie für den Fondsplan ein Endalter von 85 bis 95 Jahren."
              : "Wählen Sie ein Modellende ab dem 85. Geburtstag." : !problem && basis.issue ? basis.issue : notice(problem)}</p>
        </div>}
        {annuity && screenAllowed && <dl className="avd-payout-evidence avd-payout-offer" aria-label="Belegte Rentenwerte">
          <div><dt>Belegter Faktor je 10.000 €</dt><dd>{offerMoney(activeOffer?.factorCents)}</dd></div>
          <div><dt>Garantierte Monatsrente</dt><dd data-testid="payout-guaranteed">{offerMoney(activeOffer?.guaranteedCents)}</dd></div>
          <div><dt>Unverbindliche Gesamtrente</dt><dd data-testid="payout-offer-total">{offerMoney(activeOffer?.totalCents)}</dd></div>
          {activeOffer && <div><dt>Angebot · nominal</dt><dd>{advisor && activeOffer.reference}<small>Vom {activeOffer.offerDate} · gültig bis {activeOffer.validUntil}</small></dd></div>}
        </dl>}
        {annuity && advisor && screenAllowed && <AnnuityProofForm key={lifetimeScope} scope={conditionsUnmet ? "" : lifetimeScope}
          contractId={currentProofs?.contractId ?? null} capital={split?.planStartCents ?? null} payout={calendar?.payout ?? ""}
          guarantee={settings.guarantee} surplus={rentSurplus} today={today}
          save={offer => changeProofs(prior => prior && prior === currentProofs ? { ...prior, annuity: offer } : prior)} />}
        {screenAllowed && product && <>
          {product.id === "ruv-garantie-80" && (annuity ? <p className="avd-note">Das Verrentungskapital wird vollständig im Sicherungsvermögen angelegt.</p>
            : <HybridDetails key={"hybrid:" + (hybridScope || model?.provenance.resultRevision || "")} capital={capital} lump={split?.lumpCents ?? 0}
              pools={provedHybrid?.pools ?? modelHybrid} evidence={advisor ? provedHybrid?.reference ?? null : null}
              canRecord={advisor && Boolean(hybridScope)} save={(pools, reference) => changeProofs(prior =>
                prior && prior === currentProofs ? { ...prior, hybrid: { scope: hybridScope, pools, reference } } : prior)} />)}
          {validCost && <p className="avd-note">{validCost.cost.includedInReturn ? "Belegte Kosten sind bereits in der Rendite berücksichtigt."
            : `Belegter Kostenabzug bis ${chartMoney(validCost.cost.cents)} in ${monthLabel(validCost.cost.month)}.`}</p>}
          {ruv && dynamic && advisor && documentedScope && calendar && lastMonth && <SeparateCostDetails key={"cost:" + documentedScope}
            start={calendar.payout} last={lastMonth} current={costProof}
            save={record => changeProofs(prior => prior && prior === currentProofs
              ? { ...prior, cost: record ? { scope: documentedScope, ...record } : undefined } : prior)} />}
          <ProductPayoutDetails key={product.id + settings.form} product={product} form={annuity ? "annuity" : "plan"}
            conditions={conditions} guarantee={settings.guarantee} start={calendar?.payout ?? ""}
            shiftedEnd={Boolean(end && calendar && endAge && end !== calendar.endAtAge(endAge))} />
          <SmallPensionDetails key={`${binding}:${product.id}:${calendar?.payout ?? ""}:${settings.form}`} product={product}
            personId={personId} contractId={smallPensionContract} payout={calendar?.payout ?? ""} comparisonScope={smallPensionScope}
            capital={capital} months={availableMonths} annuityRate={activeOffer?.smallPensionRate ?? null} form={annuity ? "annuity" : "plan"}
            newRegime={newRegime} capitalConfirmed={source === "confirmed" && confirmed !== null} conditionsMet={conditionsMet} onSettlement={setSettlementEligibility} />
        </>}
        {screenAllowed && <details className="avd-payout-details">
          <summary>Kapitalherkunft und Belegstatus</summary>
          <dl className="avd-payout-evidence">
            <div><dt>Nominales Modellkapital</dt><dd data-testid="payout-model-capital">{model ? chartMoney(model.nominalCents) : "Offen"}
              {calendar && <small>Stand {monthLabel(calendar.valuationEnd)}{calendar.savingsEnd ? ` · Sparende ${monthLabel(calendar.savingsEnd)}` : ""}</small>}
              {model && <small>{payoutSources.find(([value]) => value === modelSource)?.[1]} · {model.assumptions}</small>}
              {model && <small>{model.provenance.perspective === "OHNE_ZULAGEN" ? "Ohne angesetzte Zulagen"
                : model.provenance.perspective === "NUR_BELEGTE_HISTORIE" ? "Belegte Förderbuchungen"
                  : "Mit belegter oder modellierter Förderung"}{model.provenance.fundingOpen ? " · Förderstand teilweise offen" : ""}</small>}
            </dd></div>
            <div><dt>Belegte Mindestleistung</dt><dd>{proofValue("minimum", minimum)}</dd></div>
            {guaranteeResult.addition!==null && guaranteeResult.addition>0 && <div><dt>Rechnerische Garantieauffüllung</dt><dd>{chartMoney(guaranteeResult.addition)} · keine neue Beitragsgrundlage</dd></div>}
            {guaranteeResult.conflict && <div role="alert">Bestätigtes Startkapital widerspricht der belegten Mindestleistung. Auszahlbasis offen.</div>}
            <div><dt>Bestätigtes Startkapital</dt><dd>{proofValue("confirmed", confirmed)}</dd></div>
          </dl>
          {(computed?.result || computed?.rate || capitalOnly) && <p className="avd-note">{union ? "Die Entnahme folgt den zugeordneten Kapitalanteilen. Monatszahlungen und Anlageerträge folgen anteilig dem verbleibenden Bestand."
            : "Das Modell führt die steuerliche Herkunft bei Teilkapital, Monatszahlungen und Anlageerträgen anteilig fort."}</p>}
          <p className="avd-note">{taxCapital?.some(part => part.kind === "unknown" && part.cents === 0)
            ? "Kapitalherkunft im gewählten Pfad zugeordnet. Die steuerlichen Beitragsgrundlagen bleiben gesondert zu prüfen."
            : "Steuerliche Herkunft teilweise oder vollständig offen. Die Bruttoauszahlung ist davon unabhängig."}</p>
          {taxCapital?.some(part => part.kind !== "unknown" && part.cents !== null) && <dl className="avd-payout-evidence">
            {taxCapital.map(part => <div key={part.kind}>
              <dt>{part.kind === "funded" ? source === "confirmed" ? "Geförderter Kapitalanteil laut Beleg" : "Geförderter Kapitalanteil im Modell"
                : part.kind === "unfunded" ? "Ungeförderter Kapitalanteil" : "Kapital mit offener Zuordnung"}</dt>
              <dd>{part.cents === null ? "Offen" : chartMoney(part.cents)}</dd>
            </div>)}
          </dl>}
        </details>}
        {advisor && screenAllowed && <ProofForm key={binding + settings.product} payout={proofScope.payout} binding={binding} productId={product?.id}
          contractId={contractId ?? currentProofs?.contractId ?? null}
          save={proof => changeProofs(prior => recordPayoutProof(prior, proofScope, proof))}
          changeContract={contractId === null && currentProofs
            ? () => changeProofs(prior => prior === currentProofs ? null : prior) : null} />}
      </div>
      <aside className="avd-development-controls avd-payout-controls" aria-label="Auszahlplan einstellen">
        <h2>Auszahlplan einstellen</h2>
        {screenAllowed && <label><span id={id + "-product"}>Produkt für die Auszahlung</span>
          <select aria-labelledby={id + "-product"} value={settings.product} onChange={event => pickProduct(event.target.value as PayoutSettings["product"])}>
            <option value="neutral">Neutraler Auszahlplan</option>
            {selectedProducts.length > 0 && <optgroup label="In A3 vorgemerkt">{payoutProducts.filter(item => selectedProducts.includes(item.id))
              .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>}
            <optgroup label={selectedProducts.length ? "Weitere Produkte" : "Produkte"}>{payoutProducts.filter(item => !selectedProducts.includes(item.id))
              .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>
          </select>
        </label>}
        {ruv && product && <label><span id={id + "-form"}>Auszahlform</span>
          <select aria-labelledby={id + "-form"} value={annuity ? "annuity" : "plan"} onChange={event => { resetFormAssumptions(); update("form", event.target.value === "annuity" ? "annuity" : "plan"); }}>
            <option value="plan">Fondsgebundener Auszahlplan</option>
            {product.annuity.status === "public" && <option value="annuity">Lebenslange Leibrente</option>}
          </select>
          <small>Der Fondsplan hat ein festgelegtes Ende. Die Leibrente läuft lebenslang.</small>
        </label>}
        <label><span id={id + "-source"}>Kapitalquelle</span><select aria-labelledby={id + "-source"} value={source} onChange={event => update("source", event.target.value as PayoutSource)}>
          {payoutSources.filter(([value]) => optionVisible(value)).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
        </select></label>
        <button type="button" className="avd-savings-link" onClick={usesStress ? editStress : editCapital}>
          {usesStress ? "Stresstest in A4 öffnen" : "Sparplan in A4 öffnen"}</button>
        <label>Angenommener Auszahlbeginn<input type="month" value={timing.payoutMonth || calendar?.payout || ""}
          aria-invalid={calendarResult?.status === "O"} onChange={event => setPayout(event.target.value)} /></label>
        {annuity ? <>
          <label>Modellfaktor in Euro je 10.000 €<input inputMode="decimal" value={settings.factor}
            aria-invalid={factorCents === null} onChange={event => update("factor", event.target.value)} />
            <small>Monatliche Bruttorente je 10.000 € Verrentungskapital.</small></label>
          <label><span id={id + "-term"}>Rentengarantiezeit</span><select aria-labelledby={id + "-term"} value={settings.guarantee}
            onChange={event => update("guarantee", Number(event.target.value) as PayoutSettings["guarantee"])}>
            <option value={0}>Keine</option><option value={10}>10 Jahre</option><option value={20}>20 Jahre</option>
          </select></label>
          <label><span id={id + "-surplus"}>Überschussvariante</span><select aria-labelledby={id + "-surplus"} value={settings.surplus}
            onChange={event => update("surplus", event.target.value === "dynamic" ? "dynamic" : "immediate")}>
            <option value="immediate">Sofortüberschussrente</option><option value="dynamic">Dynamische Überschussrente</option>
          </select></label>
        </> : <>
          <label>Auszahlende mit Lebensalter<input inputMode="numeric" value={ageDraft} readOnly={product?.id === "basis"}
            aria-invalid={Boolean(durationIssue)} onChange={event => product ? update("productEndAge", event.target.value)
              : change({ ...settings, endAgeEdited: true, endAge: event.target.value })} />
            {product && <small>{product.id === "basis" ? "Modellende mit 85 gemäß Herstellerankündigung."
              : ruv ? "Ganze Jahre, Ende mit 85 bis 95. Vorschlag des Anbieters: 85."
                : "Ab 85. Das gewählte Ende ist ein Modellwert, die Tarifobergrenze ist offen."}</small>}
          </label>
          <label><span id={id + "-rate"}>Auszahlungsrendite in % p. a.</span><input inputMode="decimal" value={settings.rate}
            aria-labelledby={id + "-rate"} aria-describedby={id + "-costs"}
            aria-invalid={parsed.status === "O" && parsed.path === "totalReturn"} onChange={event => update("rate", event.target.value)} />
            <small id={id + "-costs"}>Nach Produkt- und Anlagekosten, vor Steuern.</small></label>
        </>}
        {union ? <>
          <h3 className="avd-control-heading">Teilkapital zum Auszahlbeginn</h3>
          <p className="avd-note">Nur zugeordnetes Kapital ist für die getrennte Entnahme verfügbar.</p>
          <label><span id={id + "-funded-lump"}>Entnahme aus gefördertem Kapital in %</span>
            <input inputMode="decimal" value={settings.fundedLump} aria-labelledby={id + "-funded-lump"} aria-describedby={id + "-funded-limit"}
            aria-invalid={parsed.status === "O" && parsed.path === "fundedLump"} onChange={event => update("fundedLump", event.target.value)} />
            <small id={id + "-funded-limit"}>Bis 30 % des zugeordneten geförderten Vermögens.</small></label>
          <label><span id={id + "-unfunded-lump"}>Entnahme aus ungefördertem Kapital in %</span>
            <input inputMode="decimal" value={settings.unfundedLump} aria-labelledby={id + "-unfunded-lump"} aria-describedby={id + "-unfunded-limit"}
            aria-invalid={parsed.status === "O" && parsed.path === "unfundedLump"} onChange={event => update("unfundedLump", event.target.value)} />
            <small id={id + "-unfunded-limit"}>Bis 100 % des zugeordneten ungeförderten Vermögens.</small></label>
          <p className="avd-note">Modellannahme zur Teilentnahme. Kapital mit offener Herkunft bleibt im Plan.
            {parsed.status === "computed" && parsed.fundedBps > 0 && parsed.unfundedBps > 0
              && " Die kombinierte Entnahme ist eine Modellannahme. Die vertragliche Abwicklung ist offen."}</p>
        </> : <>
        <label>Teilkapital zu Beginn in %<input inputMode="decimal" value={settings.lump}
          aria-invalid={parsed.status === "O" && parsed.path === "lump"} onChange={event => update("lump", event.target.value)} /></label>
        <input type="range" min={0} max={30} step={1} aria-label="Teilkapital einstellen"
          aria-valuetext={parsed.status === "computed" ? `${pct.format(parsed.lumpBps / 100)} %` : "Offen"}
          value={parsed.status === "computed" ? parsed.lumpBps / 100 : 0} onChange={event => update("lump", event.target.value)} />
        </>}
      </aside>
    </div>
  </section>;
}
