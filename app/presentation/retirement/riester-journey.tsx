import { useId, useRef, type ReactNode } from "react";
import { RetirementInformation } from "./retirement-questions";
import { euro } from "./direct-grant-adapter";
import { changeOldMode, changeOldYear, emptyNewScenario, oldContribution, type Comparison, type OldDraft } from "./old-riester-adapter";
import { RiesterStrategies, type RiesterSelection } from "./riester-strategies";

import { emptyStockDraft, type StockDraft } from "./riester-stock-panel";
import { replaceStockAccounts } from "../../domain/retirement/riester-stock-funding";
import { RiesterPdfImport } from "./riester-pdf-import";
import { riesterPdfFields, type Proposals, type Field } from "../../domain/retirement/riester-pdf-fields";
import { jsonHash } from "../../domain/case/recovery-hash";
import { parseEuroCents } from "./direct-grant-adapter";
type AnswerKey = "provider" | "product" | "contractYear" | "paying" | "children" | "partner";
export interface RiesterJourneyDraft extends RiesterSelection {
  provider: string; product: string; contractYear: string;
  paying: "" | "yes" | "no" | "unknown";
  children: "" | "yes" | "no" | "unknown";
  partner: "" | "yes" | "no" | "unknown";
  showChecks: boolean;
  reported: Proposals;
  stock: StockDraft;
}
export const emptyRiesterJourney = (): RiesterJourneyDraft => ({ provider: "", product: "", contractYear: "", paying: "", children: "", partner: "",
  selected: [], variant: "", payout: "", showChecks: false, reported: {}, stock: emptyStockDraft() });

/** Selbstauskünfte widerrufen betroffene Evidenz; sie bestätigen nie einen Anspruch. */
export function invalidateRiesterAnswer(d: OldDraft, key: AnswerKey): OldDraft {
  if (key === "provider" || key === "product" || key === "contractYear") return { ...d,
    contract: "unconfirmed", regime: "unconfirmed", childrenStatus: "unconfirmed",
    children: d.children.map(c => ({ ...c, assignment: "assignment_unconfirmed" })),
    contributionConfirmed: false, evidenceQuality: "unconfirmed", comparisonConfirmed: false, newScenario: emptyNewScenario(d.year) };
  if (key === "paying") return { ...d, contributionConfirmed: false, evidenceQuality: "unconfirmed", comparisonConfirmed: false,
    newScenario: { ...d.newScenario, contributionConfirmed: false, scenarioConfirmed: false } };
  return { ...d, ...(key === "partner" ? { partner: "unconfirmed" as const } : {}), childrenStatus: "unconfirmed",
    children: d.children.map(c => ({ ...c, assignment: "assignment_unconfirmed" })), evidenceQuality: "unconfirmed", comparisonConfirmed: false,
    newScenario: { ...d.newScenario, childrenStatus: "unconfirmed", children: d.newScenario.children.map(c => ({ ...c, status: "assignment_unconfirmed" })), scenarioConfirmed: false } };
}

function resetContractStock(previous:StockDraft):StockDraft {
  const historical=replaceStockAccounts(previous.fundingCase,[],previous.contractFocus);
  return {...emptyStockDraft(),receiptRevision:crypto.randomUUID(),openingRevision:crypto.randomUUID(),contractFocus:crypto.randomUUID(),
    fundingCase:{...historical,accounts:[],bookings:[],ownPayments:[],revision:crypto.randomUUID(),
      archivedBookings:[...(historical.archivedBookings??[]),...historical.bookings],
      archivedOwnPayments:[...(historical.archivedOwnPayments??[]),...historical.ownPayments]}};
}
function updateOldContractStart(fundingCase:StockDraft["fundingCase"],start:string|null,contractFocus?:string):StockDraft["fundingCase"] {
  const accounts=fundingCase.accounts.map(account=>({
    ...account,confirmed:"",proof:undefined,historyComplete:false,
    contracts:account.contracts.map(c=>c.id==="old"?{...c,start}:c),
  }));
  return {...replaceStockAccounts(fundingCase,accounts,contractFocus),revision:crypto.randomUUID()};
}
function revokeContractPathProofs(stock:StockDraft):StockDraft["paths"] {
  return Object.fromEntries(Object.entries(stock.paths).map(([way,path])=>[way,{...path,
    boundProofs:{},
    oldPayoutConfirmed:false,paidUp:false,newGuaranteeConfirmed:false,acceptance:"",transferOwnerConfirmed:false,transferCostsConfirmed:false,
    exclusionConfirmed:false,bank:"",oldCostsKnown:false,newCostsKnown:false,
    targetReference:"",fees:path.fees.map(f=>({...f,scope:undefined})),transferCorrections:path.transferCorrections.map(c=>({...c,scope:"stale"})),revision:crypto.randomUUID()
  }])) as StockDraft["paths"];
}
export function RiesterJourney({ ux, draft: d, step, preview, change, update, navigate, children }: {
  ux: RiesterJourneyDraft; draft: OldDraft; step: "b1" | "b2"; preview: Comparison | null;
  change: (next: RiesterJourneyDraft, dirty?: boolean) => void;
  update: (next: OldDraft) => void; navigate: (next: "choice" | "b1" | "b2" | "b3") => void; children: ReactNode;
}) {
  const prefix = useId(), checks = useRef<HTMLElement>(null);
  const id = (key: string) => `${prefix}-${key}`;
  const answer = <K extends AnswerKey>(key: K, value: RiesterJourneyDraft[K]) => {
    if (ux[key] === value) return;
    const contractChanged = key === "provider" || key === "product" || key === "contractYear";
    const stock=contractChanged?resetContractStock(ux.stock):{
      ...ux.stock,caseRevision:crypto.randomUUID(),fundingCase:{...replaceStockAccounts(ux.stock.fundingCase,
        ux.stock.fundingCase.accounts.map(account=>account.person.year===d.year&&(account.contracts.some(c=>c.id==="old")||account.role==="indirect")?{
          ...account,confirmed:"",proof:undefined,
          ...(key==="partner"?{partnerConditions:false}:{}),
          person:{...account.person,...(key==="children"||key==="partner"?{childScope:null}:{}),
            ...(key==="partner"?{partnerPersonId:null}:{})},
        }:account),ux.stock.contractFocus),revision:crypto.randomUUID()},
    };
    change({ ...ux, [key]: value, stock, ...(contractChanged ? { selected: [], variant: "" as const, payout: "" as const, reported: {} } : {}) });
    update(invalidateRiesterAnswer(d, key));
  };
  const editContribution = (patch: Partial<OldDraft>) => update({ ...d, ...patch, contributionConfirmed: false, evidenceQuality: "unconfirmed", comparisonConfirmed: false,
    newScenario: { ...d.newScenario, contributionConfirmed: false, scenarioConfirmed: false } });
  const existing:Proposals = {...ux.reported,
    ...(ux.provider?{provider:ux.provider}:{}), ...(ux.product?{oldProduct:ux.product}:{}),
    ...(d.mode==="monthly" && d.monthly && parseEuroCents(d.monthly)!==null?{premiumCents:String(parseEuroCents(d.monthly)),premiumPeriod:"monthly"}:{}),
    ...(d.mode==="annual" && d.annual && parseEuroCents(d.annual)!==null?{premiumCents:String(parseEuroCents(d.annual)),premiumPeriod:"annual"}:{})};
  const applyImport = (selected:Proposals) => {
    const provider=selected.provider??ux.provider, product=selected.oldProduct??ux.product;
    const contractYear=selected.contractStart?.slice(0,4)??ux.contractYear;
    const changed=provider!==ux.provider||product!==ux.product||contractYear!==ux.contractYear;
    const prior=changed?{}:ux.reported;
    const previousStock=changed?resetContractStock(ux.stock):ux.stock;
    const stockChanged=Object.entries(selected).some(([key,value])=>prior[key as Field]!==value);
    const stock={...previousStock,
      ...(selected.depotValueCents!==undefined?{value:""}:{}),
      ...(selected.reportedGuaranteeCapitalCents!==undefined?{oldGuarantee:""}:{}),
      ...(selected.birthDate?{birthMonth:selected.birthDate.slice(0,7)}:{}),
      ...(selected.contractPayoutStart?{payout:selected.contractPayoutStart.slice(0,7)}:{}),
      ...(stockChanged?{caseRevision:crypto.randomUUID(),valueConfirmed:false,valueProof:undefined,guaranteeConfirmed:false,guaranteeProof:undefined}:{}),
      ...(stockChanged&&!changed&&(["contractStart","birthDate","contractPayoutStart"].some(k=>selected[k as Field]!==undefined&&selected[k as Field]!==prior[k as Field]))?{paths:revokeContractPathProofs(previousStock)}:{}),
      ...(selected.depotValueCents!==undefined&&selected.depotValueCents!==prior.depotValueCents?{openingRevision:crypto.randomUUID()}:{}),
      ...(selected.contractStart&&selected.contractStart!==prior.contractStart?{
        receiptRevision:crypto.randomUUID(),openingRevision:crypto.randomUUID(),
        fundingCase:updateOldContractStart(previousStock.fundingCase,selected.contractStart??null,previousStock.contractFocus),
      }:{}),
    };
    const next={...ux,provider,product,contractYear,reported:{...prior,...selected},stock,
      ...(changed?{selected:[],variant:"" as const,payout:"" as const}:{})};
    let draft=changed?invalidateRiesterAnswer(d,"provider"):d;
    if(selected.premiumCents && selected.premiumPeriod && /^(monthly|annual)$/.test(selected.premiumPeriod)) {
      const mode=selected.premiumPeriod as OldDraft["mode"];
      draft=changeOldMode(draft,mode);
      draft={...draft,[mode]:String(Number(selected.premiumCents)/100).replace(".",",")};
    }
    if(selected.previousYearGrossIncomeHintCents&&selected.previousYearIncomeHintYear===String(d.year-1)) {
      draft={...draft,income:String(Number(selected.previousYearGrossIncomeHintCents)/100).replace(".",","),incomeYear:selected.previousYearIncomeHintYear,
        incomeBasis:"unconfirmed",evidenceQuality:"unconfirmed",comparisonConfirmed:false};
    }
    change(next);update(draft);
  };
  const amount = oldContribution(d);
  const invalidYear = ux.contractYear !== "" && (!/^\d{4}$/.test(ux.contractYear) || Number(ux.contractYear) < 2002 || Number(ux.contractYear) > d.year);
  const openChecks = () => { change({ ...ux, showChecks: !ux.showChecks }, false);
    if (!ux.showChecks) requestAnimationFrame(() => { checks.current?.focus(); checks.current?.scrollIntoView({ block: "start" }); }); };
  const simpleChoice = (key: "paying" | "children" | "partner", title: string) => <>
    <label htmlFor={id(key)}>{title}</label><select id={id(key)} value={ux[key]} onChange={e => answer(key, e.target.value as RiesterJourneyDraft[typeof key])}>
      <option value="">Bitte wählen oder offen lassen</option><option value="yes">Ja</option><option value="no">Nein</option><option value="unknown">Weiß ich noch nicht</option>
    </select></>;
  return <div className="retirement-riester-journey">
    <nav className="retirement-steps" aria-label="Altersvorsorge-Schritte">
      <button onClick={() => navigate("choice")}>A/B-Auswahl</button>
      <button aria-current={step === "b1" ? "step" : undefined} onClick={() => navigate("b1")}>B1 Bestandsaufnahme</button>
      <button aria-current={step === "b2" ? "step" : undefined} onClick={() => navigate("b2")}>B2 Fördervergleich</button>
      <button onClick={()=>navigate("b3")}>B3 Bestandsvertragsanalyse</button>
    </nav>
    <RetirementInformation riester />
    {step === "b1" ? <section className="panel retirement-form" aria-label="Ihr bisheriger Riester-Vertrag">
      <h2>Welchen Riester-Vertrag haben Sie und zahlen Sie derzeit ein?</h2>
      <p>Wir verschaffen uns einen Überblick und prüfen mögliche Wege. Angaben dürfen offen bleiben. Für den Fördervergleich brauchen Sie noch keinen Vertragsauszug.</p>
      <p>Bitte keine Namen, Vertragsnummern oder echten Dokumente eingeben. Verwenden Sie in dieser Modellvorschau nur synthetische Testangaben.</p>
      <p data-testid="riester-contract-reset-notice">Wenn Sie Anbieter, Produkt oder Abschlussjahr ändern, setzen wir Ihre bisherigen Strategieauswahlen, die Variante 4A/4B und das Auszahlungsprüfinteresse zurück. Das gilt auch bei einer Korrektur dieser Angaben. Andere Eingaben bleiben erhalten. Betroffene Fördernachweise müssen erneut geprüft werden.</p>
      <RiesterPdfImport context={jsonHash([ux.provider,ux.product,ux.contractYear,ux.reported,d])} existing={existing} apply={applyImport}/>
      <label htmlFor={id("provider")}>Bei welchem Anbieter besteht Ihr Vertrag?</label><input id={id("provider")} value={ux.provider} maxLength={100} onChange={e => answer("provider", e.target.value)} placeholder="Anbieter oder offen lassen" />
      <label htmlFor={id("product")}>Wie heißt Ihr Riester-Produkt?</label><input id={id("product")} value={ux.product} maxLength={100} onChange={e => answer("product", e.target.value)} placeholder="Produkt oder noch unbekannt" />
      <label htmlFor={id("contractYear")}>In welchem Jahr wurde der Vertrag abgeschlossen?</label><input id={id("contractYear")} inputMode="numeric" value={ux.contractYear} onChange={e => answer("contractYear", e.target.value)} aria-invalid={invalidYear} aria-describedby={invalidYear ? id("year-error") : undefined} placeholder="Jahr oder offen lassen" />
      {invalidYear && <p id={id("year-error")} className="retirement-field-error" role="alert">Bitte ein vierstelliges Abschlussjahr zwischen 2002 und {d.year} angeben oder das Feld offen lassen. Den Vertragsbeginn noch mit dem Anbieter prüfen.</p>}
      {simpleChoice("paying", "Zahlen Sie derzeit regelmäßig in den Vertrag ein?")}
      {ux.paying === "no" && <p>Eine Zahlungspause setzt den Jahresbeitrag nicht automatisch auf null. Bereits gezahlte oder geplante Einmalbeiträge bitte mit berücksichtigen.</p>}
      <label htmlFor={id("year")}>Für welches Beitragsjahr möchten Sie die Förderung prüfen?</label><select id={id("year")} value={d.year} onChange={e => {
        update(changeOldYear(d, Number(e.target.value)));
      }}>{[2026, 2027, 2028].map(year => <option key={year} value={year}>{year}</option>)}</select>
      <label htmlFor={id("mode")}>Wie möchten Sie Ihren eigenen Beitrag angeben?</label><select id={id("mode")} value={d.mode} onChange={e => update(changeOldMode(d, e.target.value as OldDraft["mode"]))}>
        <option value="annual">Als Jahresbetrag</option><option value="monthly">Als monatlichen Beitrag</option></select>
      <p>Ein Wechsel der Eingabeart leert die Beitragsfelder. Es wird nichts automatisch umgerechnet.</p>
      {d.mode === "annual" ? <><label htmlFor={id("annual")}>Ihr eigener Jahresbeitrag in Euro</label><input id={id("annual")} inputMode="decimal" value={d.annual} onChange={e => editContribution({ annual: e.target.value })} /></>
        : <><label htmlFor={id("monthly")}>Ihr eigener monatlicher Beitrag in Euro</label><input id={id("monthly")} inputMode="decimal" value={d.monthly} onChange={e => editContribution({ monthly: e.target.value })} />
          <label htmlFor={id("startMonth")}>In welchem Monat beginnen die Zahlungen {d.year}?</label><select id={id("startMonth")} value={d.startMonth} onChange={e => editContribution({ startMonth: e.target.value, months: "" })}>
            <option value="">Noch offen</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
          <label htmlFor={id("months")}>In wie vielen Monaten zahlen Sie {d.year} tatsächlich ein?</label><select id={id("months")} value={d.months} onChange={e => editContribution({ months: e.target.value })}>
            <option value="">Noch offen</option>{Array.from({ length: d.startMonth ? 13 - Number(d.startMonth) : 0 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
          <label className="retirement-checkbox"><input type="checkbox" checked={d.hasOneOff} onChange={e => editContribution({ hasOneOff: e.target.checked })} />Zusätzlich einen eigenen Einmalbeitrag berücksichtigen</label>
          {d.hasOneOff && <><label htmlFor={id("oneOff")}>Ihr eigener Einmalbeitrag in Euro</label><input id={id("oneOff")} inputMode="decimal" value={d.oneOff} onChange={e => editContribution({ oneOff: e.target.value })} /></>}
        </>}
      <p data-testid="riester-entry-contribution" aria-live="polite">{amount.status === "valid" ? `Ihr Jahres-Eigenbeitrag: ${euro(amount.cents)}. Noch kein bestätigter Förderbetrag.` : amount.message}</p>
      {simpleChoice("children", "Kommt Kinderzulage für Sie infrage?")}
      {simpleChoice("partner", "Ist ein Ehe- oder Lebenspartner für Ihre Förderung relevant?")}
      <label htmlFor={id("income")}>Für die bisherige Förderung: maßgebliche rentenversicherungspflichtige Einnahmen des Vorjahres in Euro</label><input id={id("income")} inputMode="decimal" value={d.income} onChange={e => update({ ...d, income: e.target.value, incomeBasis: "unconfirmed", evidenceQuality: "unconfirmed", comparisonConfirmed: false })} />
      <p>Für {d.year} ist grundsätzlich das Jahr {d.year - 1} maßgeblich. Das aktuelle Gehalt ersetzt diese Bemessung nicht. Unbekannt bleibt offen, es wird nicht als null behandelt.</p>
      <details className="retirement-help"><summary>Weitere Vertragsangaben (freiwillig)</summary>
        {(Object.keys(riesterPdfFields) as Field[]).filter(key=>!["provider","oldProduct","premiumCents","premiumPeriod","previousYearGrossIncomeHintCents"].includes(key)).map(key=>
          <div className="retirement-form" key={key}><label htmlFor={id(key)}>{riesterPdfFields[key]}</label>
            <input id={id(key)} key={key+":"+(ux.reported[key]??"")} defaultValue={key.endsWith("Cents")?(ux.reported[key]===undefined?"":String(Number(ux.reported[key])/100).replace(".",",")):ux.reported[key]??""}
              onBlur={event=>{
                const raw=event.target.value;const cents=key.endsWith("Cents")?parseEuroCents(raw):null;
                if(key.endsWith("Cents")&&raw.trim()!==""&&cents===null){event.target.setCustomValidity("Bitte einen gültigen Eurobetrag angeben.");event.target.reportValidity();return;}
                event.target.setCustomValidity("");
                const value=key.endsWith("Cents")?(cents===null?undefined:String(cents)):raw;
                if(value===ux.reported[key])return;
                const reported={...ux.reported};
                if(value===undefined||value==="")delete reported[key];else reported[key]=value;
                change({...ux,reported,stock:{...ux.stock,caseRevision:crypto.randomUUID(),valueConfirmed:false,valueProof:undefined,guaranteeConfirmed:false,guaranteeProof:undefined,
                  ...(key==="depotValueCents"?{openingRevision:crypto.randomUUID()}:{}),
                  ...(["contractStart","birthDate","contractPayoutStart"].includes(key)?{paths:revokeContractPathProofs(ux.stock)}:{}),
                  ...(key==="contractStart"?{receiptRevision:crypto.randomUUID(),openingRevision:crypto.randomUUID(),fundingCase:updateOldContractStart(ux.stock.fundingCase,value??null,ux.stock.contractFocus)}:{}),
                  ...(key==="birthDate"?{birthMonth:(value??"").slice(0,7)}:{}),
                  ...(key==="contractPayoutStart"?{payout:(value??"").slice(0,7)}:{})}});
              }}/></div>)}
        <p>Angaben aus Unterlagen oder manueller Eingabe sind noch keine bestätigten Auszahl-, Übertragungs- oder Förderrechte.</p>
      </details>
      <button className="primary" onClick={() => navigate("b2")}>Weiter zum Fördervergleich</button>
    </section> : <section className="panel" aria-label="Fördervergleich verstehen"><h2>Was sagt der Fördervergleich aus?</h2>
      <p>Verglichen werden zwei getrennte Fördermodelle für dieselbe Person, dasselbe Jahr {d.year} und denselben eigenen Jahresbeitrag. Der Vergleich beantwortet noch nicht, welche Vertragsstrategie wirtschaftlich besser ist.</p>
      <p>Die neue Förderung ist nicht pauschal besser. Kosten, Garantien, Steuern, Kapitalentwicklung und Auszahlung sind in diesen Förderbeträgen nicht enthalten. Vergleich bei gleichem Nettoaufwand ist hier noch nicht verfügbar.</p>
      <button className="secondary" onClick={() => navigate("b1")}>Zurück zu Ihren Vertragsangaben</button>
      <button className="primary" onClick={()=>navigate("b3")}>Weiter zur Bestandsvertragsanalyse</button>
    </section>}
    <RiesterStrategies selection={ux} change={selection => change({ ...ux, ...selection })} />
    <section className="panel" aria-label="Was müssen wir noch prüfen?">
      <h2>Was müssen wir vor einer Entscheidung noch prüfen?</h2>
      <ul>
        {(!ux.provider.trim() || !ux.product.trim()) && <li>Anbieter und Produkt fehlen noch. Vertragsbezeichnung beim Anbieter erfragen.</li>}
        {(!ux.contractYear || invalidYear) && <li>Abschlussjahr offen oder unplausibel. Vertragsbeginn bestätigen lassen.</li>}
        {(!ux.paying || ux.paying === "unknown") && <li>Laufende Zahlungen und mögliche Zahlungspausen gemeinsam klären.</li>}
        {(!ux.children || ux.children === "unknown" || d.childrenStatus === "unconfirmed") && <li>Kinderzulage: Anspruch und Zuordnung für das gewählte Jahr je Kind prüfen.</li>}
        {(!ux.partner || ux.partner === "unknown" || d.partner === "unconfirmed") && <li>Partnerkonstellation und mögliche Auswirkungen auf Berechtigung und Zulagen klären.</li>}
        {(!d.income || d.incomeBasis === "unconfirmed") && <li>Maßgebliche Vorjahreseinnahmen und Bemessungsjahr für den Alt-Fördercheck nachweisen.</li>}
        <li>Berechtigung, Förderregime, weitere Verträge, Bonus und Beitragsnachweise einzeln mit dem Berater prüfen. Ihre Antworten ersetzen diese Prüfung nicht.</li>
        <li>Für die wirtschaftliche Entscheidung fehlen geprüfte Vertrags-, Übertragungs- und Garantiewerte mit Stichtagen, Kosten und Auszahlungsterminen. Standmitteilung und Anbieterangebot beschaffen.</li>
        <li>Für eine mögliche Abwahl der lebenslangen Rentenkomponente: Tarifzulässigkeit, Änderungsfrist, Starttermin, Vererbung, Steuern und Versorgung nach Ende des Plans klären.</li>
      </ul>
      <p>Die fehlenden Vertragswerte verhindern die qualitative Orientierung und den bedingten Fördercheck nicht.</p>
    </section>
    <section className="panel" aria-label="Aktueller Stand der Fördermodelle">
      <h2>Ihre vorhandenen Förderangaben</h2>
      <p>Beitragsjahr {d.year}. {amount.status === "valid" ? `Eigener Jahresbeitrag: ${euro(amount.cents)}.` : "Eigener Jahresbeitrag noch offen oder zu korrigieren."}</p>
      <p data-testid="riester-funding-context">{preview?.old.status === "calculated" ? `Altmodell: ${euro(preview.old.result.totalGrantCents)} modellierte Jahreszulage ohne Bonus.` : "Altmodell: aktuell kein berechneter Förderbetrag."} {step === "b2" && preview?.newer.status === "calculated" ? `Neumodell: ${euro(preview.newer.result.totalGrantCents)} modellierte Jahreszulage ohne Bonus.` : "Neumodell separat fachlich prüfen."}</p>
      <p>Diese Förderzahlen gehören zu den getrennten bestätigten Modellannahmen. Sie werden keiner ausgewählten Vertragsstrategie als Vorteil zugerechnet und sind keine tatsächlich gebuchten Zulagen.</p>
      <button className="secondary" aria-expanded={ux.showChecks} aria-controls={id("checks")} onClick={openChecks}>{ux.showChecks ? "Beraterprüfung schließen" : "Förderangaben mit Berater prüfen"}</button>
    </section>
    <section id={id("checks")} ref={checks} tabIndex={-1} aria-label="Einzelprüfung der Förderannahmen" hidden={!ux.showChecks}>
      <h2>Einzelprüfung der Förderannahmen</h2><p>Die vorhandenen Fachformulare prüfen Alt- und Neumodell getrennt. Alle bisherigen Einzelbestätigungen sind weiterhin erforderlich.</p>
      {children}
    </section>
  </div>;
}
