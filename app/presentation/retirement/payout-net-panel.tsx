import { useMemo, useState, type FormEvent, type Dispatch, type SetStateAction } from "react";
import { netPayoutYear, taxPayoutEvents, type Insurance, type TaxMethod } from "../../domain/retirement/payout-net";
import { PAYOUT_TAX_REFERENCE, centsShare, isBps } from "../../domain/retirement/payout-tax";
import { parseEuroCents } from "./direct-grant-adapter";
import { chartMoney, monthLabel } from "./premium-chart";
import { netCashEventsForOrigin, netOrigin, type NetCashflow } from "./payout-net-events";
import { validPayoutDay } from "./payout-basis";
import { eventNames, PayoutNetProof, signedEuroCents, type NetContributionProof, type NetTaxProof } from "./payout-net-proof";

type AnnuityChoices = { model: number | null; guarantee: number | null; offer: number | null };
type Props = {
  cashflow: NetCashflow;
  rates: AnnuityChoices | null;
  eligible: boolean;
  canSettle: boolean;
  today: string;
  contract: string | null;
  advisor: boolean;
  assessedAge: number | null;
  knownBirth: string;
  possibleStart: string;
  priceLabel: string;
  convert: (cents: number, month: string) => number;
  realConvert: (cents: number, month: string) => number | null;
  personal: NetPersonal; changePersonal: Dispatch<SetStateAction<NetPersonal>>;
  detailsOpen: boolean; changeDetailsOpen: (open: boolean) => void;
};

const percent = (raw: string) => {
  const bps = /^\d{1,3}(?:[.,]\d{1,2})?$/.test(raw.trim()) ? Math.round(Number(raw.trim().replace(",", ".")) * 100) : null;
  return isBps(bps) ? bps : null;
};
const money = (value: number | null) => value === null ? "Offen" : chartMoney(value);
const germanyBBG = { "2026": 581250, "2027": 637500 } as const;

const defaultInsurance = {
  ceiling: "", minimum: "", existing: "", relevant: "", health: "", care: "",
  reference: "manual" as "manual" | keyof typeof germanyBBG,
};
export const DEFAULT_NET_PERSONAL = {
  mode: "quick" as "quick" | "tariff", quickRate: "", assessment: "single" as "single" | "joint",
  income: "", allowance: "", deductions: {} as Record<number,string>, solidarity: "open" as "open" | "apply" | "none",
  church: "", insuranceStatus: "open" as Insurance["kind"],
  insuranceDraft: defaultInsurance, year: null as number | null,
};
export type NetPersonal = typeof DEFAULT_NET_PERSONAL;
type ContributionEvidence = {
  scope: string;
  estimates: Record<string, string>;
  proof?: NetContributionProof;
};

function ReturnField({ label, value, change }: { label: string; value: string; change: (value: string) => void }) {
  return <label>{label}<input inputMode="decimal" value={value} onChange={event => change(event.target.value)} /></label>;
}

export function PayoutNetPanel(props: Props) {
  const { cashflow, rates, eligible, canSettle, today, contract, advisor, assessedAge, knownBirth, possibleStart, priceLabel, convert, realConvert, personal, changePersonal, detailsOpen, changeDetailsOpen } = props;
  const { mode, quickRate, assessment, income, allowance, deductions, solidarity, church, insuranceStatus, insuranceDraft: personalInsurance } = personal;
  const [surcharge, setSurcharge] = useState<Record<number,string>>({});
  const [relevant, setRelevant] = useState("");
  const insuranceDraft = { ...personalInsurance, relevant };
  const set = <K extends keyof NetPersonal>(key: K) => (value: NetPersonal[K]) => changePersonal(prev => ({ ...prev, [key]: value }));
  const setMode = set("mode"), setQuickRate = set("quickRate"), setAssessment = set("assessment"), setIncome = set("income"),
    setAllowance = set("allowance"), setDeductions = set("deductions"), setSolidarity = set("solidarity"), setChurch = set("church"),
    setInsuranceStatus = set("insuranceStatus"), setYear = set("year");
  const setInsuranceDraft = (value: typeof defaultInsurance) => { setRelevant(value.relevant); set("insuranceDraft")({ ...value, relevant:"" }); };
  const [origin, setOrigin] = useState<"open" | "funded" | "mix">("open");
  const [share, setShare] = useState("");
  const [contributions, setContributions] = useState("");
  const [holding, setHolding] = useState<"open" | "new" | "legacy">("open");
  const [taxStart, setTaxStart] = useState("");
  const [closingProof, setClosingProof] = useState<{ reference: string; basisCents: number } | null>(null);
  const [birth, setBirth] = useState("");
  const [age, setAge] = useState("");
  const [loss, setLoss] = useState<"open" | "ignore" | "offset">("open");
  const [rateChoice, setRateChoice] = useState<keyof AnnuityChoices>("model");
  const [settle, setSettle] = useState(false);
  const [settlementProofUntil, setSettlementProofUntil] = useState("");
  const [settlementProofIssue, setSettlementProofIssue] = useState(false);
  const startYear = Number(cashflow.start.slice(0, 4));
  const lastYear = Number(cashflow.plan?.rows.at(-1)?.month.slice(0,4) ?? (cashflow.annuityCents !== null ? 9999 : startYear));
  const firstFullYear = cashflow.annuityCents !== null ? startYear + Number(!cashflow.start.endsWith("-01") && startYear < 9999)
    : (() => {
      const counts = new Map<number,number>();
      for (const row of cashflow.plan?.rows ?? []) {
        const year = Number(row.month.slice(0,4)); counts.set(year,(counts.get(year) ?? 0)+1);
      }
      return [...counts].find(([,months])=>months===12)?.[0] ?? startYear;
    })();
  const year = personal.year !== null && personal.year >= startYear && personal.year <= lastYear ? personal.year : firstFullYear;
  const [taxProofs, setTaxProofs] = useState<Record<string, NetTaxProof | undefined>>({});
  const documentedSettlement = Boolean(advisor && contract && settlementProofUntil && settlementProofUntil >= today);
  const settlement = canSettle && (settle || documentedSettlement);
  const annuity = cashflow.annuityCents !== null && !settlement;
  const active = useMemo((): NetCashflow => settlement ? { ...cashflow, settlement, lumpCents: cashflow.capitalCents, annuityCents: null, plan: null }
    : rates ? { ...cashflow, annuityCents: rates[rateChoice] } : cashflow, [cashflow, settlement, rates, rateChoice]);
  const assumptionBps = origin === "funded" ? 0 : origin === "mix" ? percent(share) : null;
  const originBasis = useMemo(() => netOrigin(active, assumptionBps), [active, assumptionBps]);
  const { known, unknown } = originBasis;
  const unfunded = originBasis.positions.find(position => position.kind === "unfunded")?.cents ?? 0;
  const hasDifference = unfunded > 0 && (!annuity || active.lumpCents > 0);
  const currentYear = settlement ? startYear : year;
  const initialContribution = parseEuroCents(contributions);
  const confirmClosing = Boolean(advisor && contract && !settlement && active.selective?.fullUnfunded
    && closingProof && closingProof.basisCents === initialContribution);
  const { events, unsettled } = useMemo(
    () => netCashEventsForOrigin(active, originBasis, assumptionBps, currentYear, confirmClosing),
    [active, originBasis, assumptionBps, currentYear, confirmClosing],
  );
  const ageValue = /^\d{1,3}$/.test(age) ? Number(age) : null;
  const start = taxStart.trim() || possibleStart;
  const birthBasis = birth.trim() || knownBirth;
  const birthMatches = !knownBirth || birthBasis.startsWith(knownBirth);
  const taxed = useMemo(() => taxPayoutEvents(events, {
    contributionCents: initialContribution,
    annuityAge: ageValue,
    holding: holding === "open" || !birthMatches ? null : { context: holding === "new" ? "new" : "verified-legacy", taxStart: start, birth: birthBasis },
  }), [events, initialContribution, ageValue, holding, start, birthBasis, birthMatches]);
  const rows = taxed.filter(row => Number(row.month.slice(0, 4)) === currentYear);
  const regular = rows.filter(row => row.kind === "regular");
  const specials = rows.filter(row => row.kind !== "regular");
  const evidenceKey = [settlement, documentedSettlement, rates ? rateChoice : "plan", currentYear].join(":");
  const savedTaxProof = taxProofs[evidenceKey];
  const taxProof = advisor && contract && savedTaxProof && savedTaxProof.expires >= today ? savedTaxProof : undefined;
  const tax: TaxMethod = mode === "quick" ? { kind: "quick", effectiveBps: percent(quickRate) } : {
    kind: "tariff", assessment, otherIncomeCents: signedEuroCents(income),
    remainingAllowanceCents: allowance.trim() ? parseEuroCents(allowance) : 0,
    additionalDeductionsCents: deductions[currentYear]?.trim() ? parseEuroCents(deductions[currentYear]) : 0,
    solidarity, churchBps: percent(church), additionalSurchargeCents: surcharge[currentYear]?.trim() ? parseEuroCents(surcharge[currentYear]) : undefined,
  };
  const insurance: Insurance = insuranceStatus === "voluntary" ? {
    kind: "voluntary", ceilingCents: insuranceDraft.reference === "manual" ? parseEuroCents(insuranceDraft.ceiling) : germanyBBG[insuranceDraft.reference],
    minimumCents: parseEuroCents(insuranceDraft.minimum), existingCents: parseEuroCents(insuranceDraft.existing),
    relevantBps: percent(insuranceDraft.relevant), healthBps: percent(insuranceDraft.health), careBps: percent(insuranceDraft.care),
  } : { kind: insuranceStatus === "kvdr" && !eligible ? "open" : insuranceStatus };
  // Keep only the current contribution context so returning to an earlier
  // status or assessment cannot revive a previous proof or estimate.
  // Tax attribution can change without changing the assessed payments.
  const insuranceScope = JSON.stringify([evidenceKey, advisor, contract, insuranceDraft.reference, insurance,
    rows.map(({ id, grossCents }) => [id, grossCents])]);
  const [savedContribution, setContribution] = useState<ContributionEvidence>(() => ({ scope: insuranceScope, estimates: {} }));
  const contribution = savedContribution.scope === insuranceScope ? savedContribution : { scope: insuranceScope, estimates: {} };
  if (contribution !== savedContribution) setContribution(contribution);
  else if (contribution.proof && contribution.proof.expires < today) setContribution({ ...contribution, proof: undefined });
  const contributionProof = advisor && contract && insurance.kind === "voluntary"
    && contribution.proof && contribution.proof.expires >= today ? contribution.proof : undefined;
  const specialAmounts: Record<string, number> = {};
  for (const row of specials) {
    const raw = contribution.estimates[row.id] ?? "";
    const estimate = parseEuroCents(raw);
    if (raw.trim() && estimate === null) continue;
    const documented = contributionProof?.amounts[row.id];
    // An entered estimate and an applicable proof must agree before the contribution can be used.
    if (documented !== undefined && estimate !== null && documented !== estimate) continue;
    const value = documented ?? estimate;
    if (value !== null) specialAmounts[row.id] = value;
  }
  const net = netPayoutYear(rows, { tax, insurance, loss, specialContributions: specialAmounts,
    taxableProof: taxProof?.taxable, annualTaxableProof: taxProof?.annualTaxable });
  const lossExists = rows.some(row => (row.differenceCents ?? 0) < 0
    || taxProof && row.proofBasis?.loss != null);
  const annualOnly = taxProof?.annualTaxable !== undefined;
  const lastPlanYear = cashflow.plan?.rows.at(-1)?.month.slice(0, 4);
  const closingOpen = unsettled && initialContribution !== null && initialContribution > 0
    && Number(lastPlanYear) === currentYear
    && !(net.taxableCents !== null && (annualOnly || rows.length > 0
      && rows.every(row => taxProof?.taxable[row.id] !== undefined
        || row.kind === "regular" && taxProof?.taxable.regular !== undefined)));
  const years = annuity ? [...new Set([startYear, startYear + 1, currentYear])].filter(y => y <= 9999).sort()
    : [...new Set(cashflow.plan?.rows.map(row => Number(row.month.slice(0, 4))) ?? [startYear])];
  const regularNet = net.rows.filter(row => row.kind === "regular");

  function total<T extends "grossCents" | "additionalTax" | "surcharge" | "contribution" | "netCents" | "afterIncomeTax">(
    subset: typeof net.rows, field: T, real = false,
  ) {
    if (!subset.length || subset.some(row => row[field] === null)) return null;
    try {
      const result = subset.reduce((sum, row) => sum + (real ? convert(row[field]!, row.month) : row[field]!), 0);
      return Number.isSafeInteger(result) ? result : null;
    } catch { return null; }
  }
  const average = (field: "grossCents" | "netCents" | "afterIncomeTax" | "additionalTax" | "contribution" | "surcharge", real = false) => {
    const value = total(regularNet, field, real);
    return value === null ? null : centsShare(value, 1, regularNet.length);
  };
  const monthlyNet = closingOpen || net.taxableCents === null ? null : average("netCents", true);
  const afterTax = average("afterIncomeTax", true);
  const knownFunded = regular.reduce((sum,row) => sum + row.fundedCents, 0);
  const knownFundedTax = mode === "quick" && percent(quickRate) !== null && regular.length > 0
    ? centsShare(centsShare(knownFunded, percent(quickRate)!, 10000), 1, regular.length) : null;
  const isOneOff = !regularNet.length && net.rows.length > 0;
  const overviewRows = isOneOff ? net.rows : regularNet;
  const overviewDivisor = isOneOff ? 1 : overviewRows.length;
  const overviewValue = (field: "grossCents" | "netCents" | "contribution" | "afterIncomeTax") => {
    const nominal = total(overviewRows,field);
    return nominal === null || !overviewDivisor ? null : centsShare(nominal,1,overviewDivisor);
  };
  const overviewGross = overviewValue("grossCents"), overviewContribution = overviewValue("contribution");
  const overviewNet = closingOpen || net.taxableCents === null ? null : overviewValue("netCents");
  const overviewAfterTax = overviewValue("afterIncomeTax");
  const overviewAfterKV = overviewGross === null || overviewContribution === null ? null : overviewGross-overviewContribution;
  const realNet = overviewNet === null ? null : (() => {
    const values = overviewRows.map(row => row.netCents === null ? null : realConvert(row.netCents, row.month));
    return values.length && values.every(value => value !== null) ? centsShare(values.reduce<number>((sum,value) => sum + (value ?? 0),0),1,overviewDivisor) : null;
  })();
  const annualContribution = total(net.rows, "contribution");
  const annualGross = total(net.rows, "grossCents");
  const annualNet = annualOnly
    ? annualGross === null || net.annual === null || net.annualSurcharge === null || annualContribution === null ? null
      : annualGross - net.annual.taxCents - net.annualSurcharge - annualContribution
    : total(net.rows, "netCents");
  const positiveInitial = active.capitalCents > 0;
  const yearLabel = regular.length
    ? `${monthLabel(regular[0].month)} bis ${monthLabel(regular.at(-1)!.month)} · ${regular.length} ${regular.length === 1 ? "Zahlungsmonat" : "Zahlungsmonate"}`
    : String(currentYear);

  const clearEventEvidence = () => {
    setTaxProofs({});
    setContribution({ scope: insuranceScope, estimates: {} });
  };
  const changeClosing = (proof: typeof closingProof) => {
    setClosingProof(proof);
    setTaxProofs({});
  };
  const recordClosing = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const reference = String(values.get("reference") ?? "").trim();
    if (!advisor || !contract || settlement || !active.selective?.fullUnfunded || initialContribution === null
      || !reference || !values.has("confirmed")) return;
    changeClosing({ reference, basisCents: initialContribution });
    event.currentTarget.reset();
  };
  const recordSettlement = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const get = (field: string) => String(values.get(field) ?? "").trim();
    const expires = get("expires");
    const valid = canSettle && advisor && contract && get("reference") && values.has("confirmed")
      && parseEuroCents(get("gross")) === cashflow.capitalCents && get("month") === cashflow.start
      && validPayoutDay(expires) && expires >= today;
    setSettlementProofIssue(!valid);
    if (!valid) return;
    setSettlementProofUntil(expires);
    setClosingProof(null);
    setSettle(false);
    clearEventEvidence();
    event.currentTarget.reset();
  };
  return <>
    <dl className="avd-net-overview" aria-label="Brutto, Netto und Kaufkraft">
      <div><dt>{isOneOff ? "Einmalig brutto" : "Ø Brutto monatlich"} · {currentYear} · nominal</dt><dd>{money(overviewGross)}</dd></div>
      <div><dt>{isOneOff ? "Einmalig Modellnetto" : "Ø Modellnetto monatlich"} · {currentYear} · nominal</dt><dd data-testid="payout-net-overview">{money(overviewNet)}</dd>
        {overviewNet === null && overviewAfterKV !== null && <small>Nach KV/PV: {money(overviewAfterKV)} · Gesamtnetto offen</small>}
        {overviewNet === null && overviewAfterTax !== null && <small>Nach ESt: {money(overviewAfterTax)} · Gesamtnetto offen</small>}
        {overviewNet === null && knownFundedTax !== null && knownFunded > 0 && <small>Geschätzte ESt auf bekannten Förderanteil: {money(knownFundedTax)}</small>}</div>
      <div><dt>Netto in heutiger Kaufkraft</dt><dd>{money(realNet)}</dd></div>
    </dl>
    <details className="avd-net avd-payout-details" open={detailsOpen} onToggle={event => changeDetailsOpen(event.currentTarget.open)}>
      <summary>Netto berechnen</summary>
      <div className="avd-net-body">
      <div className="avd-net-top">
        <div className="avd-segment" role="group" aria-label="Steuerberechnung">
          <button type="button" aria-pressed={mode === "quick"} onClick={() => {
            setMode("quick");
            if (loss === "offset") setLoss("open");
          }}>Schnellschätzung</button>
          <button type="button" aria-pressed={mode === "tariff"} onClick={() => setMode("tariff")}>Vertieft</button>
        </div>
        {canSettle && !documentedSettlement && <label className="retirement-checkbox"><input type="checkbox" checked={settle} onChange={event => {
          setSettle(event.target.checked);
          setClosingProof(null);
          clearEventEvidence();
        }} /> Qualifizierte Kleinbetragsabfindung als Szenario ansetzen</label>}
        {settlement && <p className="avd-note">{documentedSettlement ? "Belegte" : "Hypothetische"} Abfindung des gesamten Startkapitals zum Auszahlbeginn. Die Nettorechnung enthält ausschließlich diese Einmalzahlung.</p>}
        {rates && !settlement && <label>Rentenbasis für Netto<select value={rateChoice} onChange={event => {
          setRateChoice(event.target.value as keyof AnnuityChoices);
          clearEventEvidence();
        }}>
          <option value="model">Modellrente</option>
          {rates.guarantee !== null && <option value="guarantee">Garantierte Monatsrente</option>}
          {rates.offer !== null && <option value="offer">Unverbindliche Gesamtrente</option>}
        </select></label>}
      </div>
      {canSettle && contract && advisor && <details className="avd-payout-details">
        <summary>Vereinbarte Kleinbetragsabfindung belegen</summary>
        {documentedSettlement ? <button type="button" className="avd-savings-link" onClick={() => {
          setSettlementProofUntil("");
          clearEventEvidence();
        }}>Abfindungsbeleg entfernen</button> : <form className="avd-payout-proof" onSubmit={recordSettlement}>
          <label>Abfindungsbeleg für Vertrag {contract}<input name="reference" maxLength={140} required /></label>
          <label>Vereinbarte Abfindung in Euro<input name="gross" inputMode="decimal" required /></label>
          <label>Monat der Abfindung<input name="month" type="month" required /></label>
          <label>Beleg gültig bis<input name="expires" type="date" min={today} required /></label>
          <label className="retirement-checkbox"><input name="confirmed" type="checkbox" required />
            Der Beleg bestätigt die Abfindung nach § 93 Abs. 3 EStG für diesen Vertrag und Auszahlbeginn.</label>
          <button type="submit" className="secondary">Abfindungsbeleg übernehmen</button>
        </form>}
        {settlementProofIssue && <p role="status">Prüfen Sie die Fundstelle, den Auszahlmonat und die Übereinstimmung mit dem bestätigten Startkapital.</p>}
      </details>}
      {positiveInitial && <div className="avd-payout-proof">
        {unknown > 0 && <label>Steuerliche Herkunft des offenen Anteils<select value={origin}
          onChange={event => {
            setOrigin(event.target.value as typeof origin);
            if (cashflow.selective) setTaxProofs({});
          }}>
          <option value="open">Offen lassen</option><option value="funded">Als vollständig gefördert annehmen</option>
          <option value="mix">Geförderten und ungeförderten Anteil schätzen</option>
        </select><small>{money(unknown)} des Startkapitals mit offener Herkunft.</small></label>}
        {origin === "mix" && unknown > 0 && <ReturnField label="Ungeförderter Anteil am offenen Kapital in %" value={share} change={value => {
          setShare(value);
          if (cashflow.selective) setTaxProofs({});
        }} />}
        {mode === "quick" ? <label>Effektive Zusatzsteuer in %<input inputMode="decimal" value={quickRate} onChange={event => setQuickRate(event.target.value)} />
          <small>Illustrative Annahme. Soli und Kirchensteuer im Satz berücksichtigen. Keine Fünftelberechnung.</small>
          {!quickRate && <button type="button" className="avd-savings-link" onClick={() => setQuickRate("25")}>Mit beispielhaften 25 % rechnen</button>}
        </label> : <>
          <label>Veranlagung<select aria-label="Veranlagung" value={assessment} onChange={event => setAssessment(event.target.value === "joint" ? "joint" : "single")}>
            <option value="single">Einzelveranlagung</option><option value="joint">Zusammenveranlagung</option>
          </select></label>
          <label>{assessment === "joint" ? "Gemeinsames sonstiges zu versteuerndes Einkommen pro Jahr in Euro" : "Sonstiges zu versteuerndes Einkommen pro Jahr in Euro"}
            <input inputMode="decimal" value={income} onChange={event => setIncome(event.target.value)} />
            <small>Nominale Modellannahme je Kalenderjahr. Verwenden Sie Ihr zvE.</small></label>
        </>}
        <label>Krankenversicherung im Ruhestand<select value={insuranceStatus} onChange={event => setInsuranceStatus(event.target.value as Insurance["kind"])}>
          <option value="open">Offen</option>{eligible && <option value="kvdr">KVdR · private zertifizierte Altersvorsorge</option>}
          <option value="voluntary">Freiwillig gesetzlich versichert</option><option value="private">Privat versichert</option>
        </select></label>
      </div>}
      {annuity && unfunded > 0 && <ReturnField label="Vollendetes Alter bei Rentenbeginn" value={age} change={setAge} />}
      {annuity && unfunded > 0 && !age && assessedAge !== null && <button className="avd-savings-link" type="button"
        onClick={() => setAge(String(assessedAge))}>Modellalter {assessedAge} Jahre für den Ertragsanteil verwenden</button>}
      <div className="avd-net-year">
        {!settlement && <label>Kalenderjahr der Nettoansicht<select value={currentYear} onChange={event => setYear(Number(event.target.value))}>
          {years.map(value => <option value={value} key={value}>{value}</option>)}
        </select></label>}
        {annuity && startYear < 9999 && <label>Späteres Rentenjahr (optional)<input type="number" min={startYear} max={9999}
          placeholder={String(currentYear)} onChange={event => {
            const value = event.target.valueAsNumber;
            if (Number.isInteger(value) && value >= startYear && value <= 9999) setYear(value);
          }} /></label>}
      </div>
      <div className="avd-payout-result avd-net-result" aria-live="polite">
        {regular.length > 0 && <div className="avd-payout-hero">
          <span>{monthlyNet !== null ? "Geschätzte monatliche Nettoleistung" : afterTax !== null
            ? mode === "quick" ? "Monatsleistung nach geschätzter Steuer" : "Monatsleistung nach Einkommensteuer" : "Monatliche Nettoleistung offen"}</span>
          <strong data-testid="payout-net-rate">{money(monthlyNet ?? afterTax)}</strong>
          <small>{yearLabel} · {priceLabel}</small>
          {monthlyNet === null && afterTax !== null && <small>Teilresultat der laufenden Zahlungen. Gesamtnetto offen.</small>}
        </div>}
        {rows.length === 0 && <p>In diesem Kalenderjahr gibt es keine Auszahlung.</p>}
        {regular.length > 0 && <dl className="avd-payout-metrics">
          <div><dt>Brutto je Zahlungsmonat</dt><dd>{money(average("grossCents", true))}</dd></div>
          <div><dt>Zusätzliche Steuer je Zahlungsmonat</dt><dd>{money(average("additionalTax", true))}</dd></div>
          {mode === "tariff" && <div><dt>Steuerzuschläge je Zahlungsmonat</dt><dd>{money(average("surcharge", true))}</dd></div>}
          <div><dt>Zusätzliche KV/PV je Zahlungsmonat</dt><dd>{money(average("contribution", true))}</dd></div>
        </dl>}
        {net.rows.filter(row => row.kind !== "regular").map(row => {
          let displayed = null;
          try { displayed = row.netCents === null || closingOpen ? null : convert(row.netCents, row.month); } catch { /* Preiswert offen. */ }
          return <dl className="avd-payout-evidence" key={row.id} aria-label={eventNames[row.kind]}>
            <div><dt>{eventNames[row.kind]} · {monthLabel(row.month)}</dt><dd data-testid="payout-net-special">{money(displayed)} netto</dd>
              <small>Brutto {money(total([row], "grossCents", true))}</small></div>
            <div><dt>Zusätzliche Steuer</dt><dd>{money(total([row], "additionalTax", true))}</dd></div>
            {mode === "tariff" && <div><dt>Steuerzuschläge</dt><dd>{money(total([row], "surcharge", true))}</dd></div>}
            <div><dt>Zusätzliche KV/PV</dt><dd>{money(total([row], "contribution", true))}</dd></div>
          </dl>;
        })}
        {monthlyNet === null && knownFundedTax !== null && knownFunded > 0 && <p>Teilberechnung: geschätzte Zusatzsteuer auf den zugeordneten geförderten Anteil im Monatsdurchschnitt (nominal): <b>{money(knownFundedTax)}</b>. Gesamte Steuer bleibt offen.</p>}
        {annualOnly && net.annual && <p>Der Nachweis enthält eine Jahressumme. Die zusätzliche Steuer lässt sich damit für das Jahr berechnen. Die Zuordnung zu einzelnen Zahlungen bleibt offen.</p>}
        {net.proofConflict && <p>Der Steuernachweis widerspricht der Auszahlungsgrundlage. Prüfen Sie die Beträge und berichtigen Sie die betroffene Grundlage ausdrücklich.</p>}
        {taxProof && !net.proofConflict && net.taxableCents === null && <p>Die Steuer bleibt offen, bis die steuerlichen Bestandteile und ein möglicher Verlust geklärt sind.</p>}
        {closingOpen && <p>Die abschließende Zahlung für den ungeförderten Bestand ist offen. Der verbliebene Beitragsrest wird erst bei eindeutigem Abschluss berücksichtigt.</p>}
        <p className="avd-note">Wirtschaftliche Modellschätzung für das Kalenderjahr. Die Monatswerte enthalten anteilig zugerechnete Jahressteuer.</p>
      </div>
      {hasDifference && <details className="avd-payout-details">
        <summary>Steuerliche Beitragsgrundlage für ungeförderte Zahlungen</summary>
        <p>Tragen Sie die unverbrauchten Beiträge zum ungeförderten Bestand vor der ersten Auszahlung ein. Bei der Belegprüfung zählen die Beiträge zum bereits zugeordneten ungeförderten Bestand. {active.selective && !settlement ? "Bei getrennter Teilentnahme gelten die Restbeiträge für den bereits zugeordneten ungeförderten Teilbestand. Für modellhaft ungefördertes Kapital bleibt die Beitragsgrundlage offen."
          : "Zeitwert und Teilzahlungen folgen der proportionalen Modellzuordnung."} Bei Übertragungen oder Nachförderung verwenden Sie die Leistungsmitteilung.</p>
        <div className="avd-payout-proof">
          <ReturnField label="Unverbrauchte ungeförderte Beiträge in Euro" value={contributions} change={value => {
            setContributions(value);
            if (closingProof) changeClosing(null);
          }} />
          <label>Grundlage für die 12-Jahres- und Altersprüfung<select value={holding} onChange={event => setHolding(event.target.value as typeof holding)}>
            <option value="open">Offen / Sonderfall</option><option value="new">Neuer Vertrag mit bekanntem steuerlichem Beginn</option>
            <option value="legacy">Steuerlicher Beginn im Alt-/Transferfall geklärt</option>
          </select></label>
          {holding !== "open" && <>
            <label>Steuerlicher Vertragsbeginn (JJJJ-MM oder JJJJ-MM-TT)
              <input value={taxStart} placeholder={possibleStart || undefined} onChange={event => setTaxStart(event.target.value)} /></label>
            <label>Geburtsdatum (JJJJ-MM oder JJJJ-MM-TT)
              <input value={birth} placeholder={knownBirth || undefined} aria-invalid={!birthMatches} onChange={event => setBirth(event.target.value)} /></label>
          </>}
        </div>
        {active.selective?.fullUnfunded && !settlement && <>
          <p>{confirmClosing ? "Für die vollständige Entnahme liegt ein Beleg zur steuerlichen Endabrechnung vor." : "Die Steuer auf die vollständige Entnahme des ungeförderten Anteils bleibt bis zur Klärung der steuerlichen Endabrechnung offen."}</p>
          {advisor && contract && (confirmClosing ? <p>Endabrechnung laut Beleg {closingProof?.reference}.{" "}
            <button type="button" className="avd-savings-link" onClick={() => changeClosing(null)}>Beleg zur Endabrechnung entfernen</button></p>
            : <form className="avd-payout-proof" onSubmit={recordClosing}>
              <label>Beleg zur steuerlichen Endabrechnung für Vertrag {contract}<input name="reference" maxLength={140} required /></label>
              <label className="retirement-checkbox"><input name="confirmed" type="checkbox" required />
                Der Beleg bestätigt, dass die Entnahme im {monthLabel(active.start)} den ungeförderten Teilbestand von {money(known.unfundedCents)} steuerlich abschließt und die erfassten Restbeiträge zutreffen.
              </label>
              <button type="submit" className="secondary" disabled={initialContribution === null}>Endabrechnung belegen</button>
            </form>)}
        </>}
        <p className="avd-note">Centgenauer Modellverbrauch nach BMF-Systematik. Bei Monatsdaten bleibt die Halbierung im Grenzmonat offen, wenn der maßgebliche Tag unklar ist.</p>
      </details>}
      {insuranceStatus === "voluntary" && <details className="avd-payout-details">
        <summary>Beitragsgrundlagen der freiwilligen GKV</summary>
        <p>Modellannahmen je Monat. Nutzen Sie diese Rechnung, wenn die zusätzlich beitragspflichtige Quote und die Reihenfolge der Einnahmen geklärt sind.</p>
        <div className="avd-payout-proof">
          <label>Beitragsbemessungsgrenze<select value={insuranceDraft.reference}
            onChange={event => setInsuranceDraft({ ...insuranceDraft, reference: event.target.value as typeof insuranceDraft.reference })}>
            <option value="manual">Manuell</option><option value="2026">Referenz 2026 · 5.812,50 €</option><option value="2027">Referenz 2027 · 6.375,00 €</option>
          </select></label>
          {insuranceDraft.reference !== "2026" && insuranceDraft.reference !== "2027" && <ReturnField label="Beitragsbemessungsgrenze monatlich in Euro"
            value={insuranceDraft.ceiling} change={ceiling => setInsuranceDraft({ ...insuranceDraft, ceiling })} />}
          {([
            ["minimum", "Mindestbemessung monatlich in Euro"], ["existing", "Übrige beitragspflichtige Einnahmen monatlich in Euro"],
            ["relevant", "Beitragsrelevanter Anteil der laufenden Bruttozahlung in %"],
            ["health", "Effektiver KV-Satz einschließlich Zusatzbeitrag in %"], ["care", "Effektiver PV-Satz in %"],
          ] as const).map(([field, label]) => <ReturnField key={field} label={label} value={insuranceDraft[field]}
            change={value => setInsuranceDraft({ ...insuranceDraft, [field]: value })} />)}
        </div>
      </details>}
      {mode === "tariff" && <details className="avd-payout-details">
        <summary>Abzüge und Steuerzuschläge</summary>
        <div className="avd-payout-proof">
          <label>Verbleibender Pauschbetrag dieser Person in Euro<input inputMode="decimal" value={allowance}
            onChange={event => setAllowance(event.target.value)} />
            <small>Bis 102 € für die einschlägigen Einnahmen zusammen. Nur den noch ungenutzten Betrag eintragen.</small></label>
          <label>Zusätzlich abziehbarer Betrag {currentYear} in Euro<input inputMode="decimal" value={deductions[currentYear] ?? ""}
            onChange={event => setDeductions({ ...deductions, [currentYear]: event.target.value })} />
            <small>Nur Abzüge, die im sonstigen zvE fehlen. KV/PV wird hier separat geprüft.</small></label>
          <label>Solidaritätszuschlag<select aria-label="Solidaritätszuschlag" value={solidarity} onChange={event => setSolidarity(event.target.value as typeof solidarity)}>
            <option value="open">Offen</option><option value="apply">Referenz 2026 · ohne abweichende Bemessungsgrundlage</option>
            <option value="none">Keine zusätzliche Belastung angesetzt</option>
          </select></label>
          <ReturnField label="Kirchensteuer in % der zusätzlichen ESt (0 möglich)" value={church} change={setChurch} />
          <label>Individuelle zusätzliche Steuerzuschläge {currentYear} in Euro<input inputMode="decimal" value={surcharge[currentYear] ?? ""}
            onChange={event => setSurcharge({ ...surcharge, [currentYear]: event.target.value })} />
            <small>Optionaler Gesamtbetrag für Soli und Kirchensteuer. Bei Eingabe ersetzt er die Berechnung oben.</small></label>
        </div>
        <p className="avd-note">Bei Kinderfreibeträgen, Progressionsvorbehalt oder abweichender Festsetzung bleibt der Tarifwert eine Schätzung.</p>
      </details>}
      {insurance.kind === "voluntary" && specials.length > 0 && <div className="avd-payout-proof">
        {specials.map(row => <label key={row.id}>Zusätzliche KV/PV für {eventNames[row.kind]} {currentYear} in Euro
          <input inputMode="decimal" value={contribution.estimates[row.id] ?? ""}
            onChange={event => setContribution({ ...contribution, estimates: { ...contribution.estimates, [row.id]: event.target.value } })} />
          <small>Individuelle Schätzung für {currentYear}. Bei mehrjähriger Belastung nur einen passenden Beitragsbescheid verwenden.</small></label>)}
      </div>}
      {advisor && contract && rows.length > 0 && <PayoutNetProof key={insuranceScope} year={currentYear} today={today} contract={contract}
        regular={regular} specials={specials} canRecordInsurance={insurance.kind === "voluntary" && specials.length > 0}
        proof={{ tax: taxProof, contribution: contributionProof }} save={next => {
          setTaxProofs(prev => ({ ...prev, [evidenceKey]: next?.tax }));
          setContribution({ ...contribution, proof: next?.contribution });
        }} />}
      {lossExists && <label>Steuerlicher Verlustausgleich<select value={loss} onChange={event => setLoss(event.target.value as typeof loss)}>
        <option value="open">Offen lassen</option><option value="ignore">Für die Schätzung ohne Verlustausgleich rechnen</option>
        {mode === "tariff" && <option value="offset">Verrechenbaren Verlust im selben Jahr ausdrücklich ansetzen</option>}
      </select></label>}
      {rows.length > 0 && <details className="avd-payout-details">
        <summary>Jahresrechnung {currentYear} · nominal</summary>
        <dl className="avd-payout-evidence">
          <div><dt>Bruttozufluss</dt><dd>{money(total(net.rows, "grossCents"))}</dd></div>
          <div><dt>Steuerlich anzusetzende Leistung vor Abzügen</dt><dd data-testid="payout-net-taxable">{money(net.taxableCents)}</dd></div>
          {hasDifference && <div><dt>Unterschiedsbetrag vor Halbierung und Verlustausgleich</dt>
            <dd>{money(rows.some(row => row.method === "difference" && (
              row.unfundedCents > 0 && row.differenceCents === null || active.selective && !settlement && row.unknownCents > 0
            )) ? null
              : rows.reduce((sum, row) => sum + (row.differenceCents ?? 0), 0))}</dd></div>}
          <div><dt>Zusätzliche {mode === "quick" ? "Steuer" : "Einkommensteuer"}</dt><dd data-testid="payout-net-annual-tax">{money(annualOnly ? net.annual?.taxCents ?? null : total(net.rows, "additionalTax"))}</dd></div>
          {mode === "tariff" && <div><dt>Steuerzuschläge</dt><dd>{money(annualOnly ? net.annualSurcharge : total(net.rows, "surcharge"))}</dd></div>}
          <div><dt>Zusätzliche KV/PV</dt><dd>{money(annualContribution)}</dd></div>
          <div><dt>Netto im Kalenderjahr</dt><dd>{money(closingOpen ? null : annualNet)}</dd></div>
        </dl>
        <p>Steuer zuerst auf die laufenden Zahlungen, danach auf Einmalzahlungen in zeitlicher Folge. Eine Teilentnahme steht bei gleichem Monat vor dem Schlussausgleich.</p>
      </details>}
      <p className="avd-note">
        {mode === "tariff" ? `Einkommensteuertarif ${PAYOUT_TAX_REFERENCE.year}: ${PAYOUT_TAX_REFERENCE.id}. Spätere Jahre verwenden denselben Referenztarif. ` : "Pauschaler Zusatzsteuersatz als Modellannahme. "}
        Rechtsstand {PAYOUT_TAX_REFERENCE.lawAsOf}.{(taxProof && !net.proofConflict || contributionProof) ? " Jahreswerte aus geprüftem Nachweis, soweit erfasst." : ""}
        {unknown > 0 && assumptionBps !== null ? " Der offene Kapitalanteil ist modellhaft zugeordnet." : ""}
        {known.fundedCents + known.unfundedCents > 0 && " Bereits zugeordnete Anteile gehen unverändert in das Modell ein."}
      </p>
      {insurance.kind === "private" && <p className="avd-note">Die private Versicherungsprämie bleibt bei der Schätzung unberücksichtigt. Die Auszahlung erzeugt für sich allein keinen einkommensabhängigen Aufschlag.</p>}
      {annuity && eligible && <p className="avd-note">Bei einer qualifizierten lebenslangen Zusatzrente können Freibeträge in der Grundsicherung gelten (§ 82 SGB XII).</p>}
  </div></details></>;
}
