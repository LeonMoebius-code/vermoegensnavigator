import { StockFundingPanel } from "./riester-stock-funding-panel";
import type { StockFundingAccount, StockGrantBooking } from "../../domain/retirement/riester-stock-funding";
import { StockDecisionContext, StockDecisionEvidence } from "./riester-stock-decision-panel";
import { initialDecision, type DecisionInput } from "../../domain/retirement/riester-stock-decision";
import { useMemo, useState } from "react";
import { compareStock, stockWays, availableOldNewPerson, stockTaxScope, stockPlanCreditScope, regimeForPersonYear, type StockPathInputs, type StockWay, type StockComparisonInput, type DatedBudget, type Fee } from "../../domain/retirement/riester-stock";
import { jsonHash } from "../../domain/case/recovery-hash";
import { monthIndex, shiftMonth } from "../../domain/retirement/premium-calendar";
import { parseCustomerTotalReturn } from "../../domain/retirement/premium-series";
import type { PersonYearInput } from "../../domain/retirement/premium-entitlement";
import { type StressProfile } from "../../domain/retirement/stress-profiles";
import type { Evidence } from "../../domain/retirement/premium-contract";
import { products } from "./product-finder-data";
import { euro, parseEuroCents } from "./direct-grant-adapter";
import { oldContribution, previewComparison, type OldDraft } from "./old-riester-adapter";
import type { RiesterJourneyDraft } from "./riester-journey";

const titles:Record<StockWay,string>={"1":"Altvertrag fortführen","2":"Nur Förderung umstellen","3":"Kapital übertragen","4A":"Altvertrag beitragsfrei + Neuvertrag","4B":"Alt- und Neuvertrag besparen"};
type TaxDraft={tranche:string;reference:string;funded:string;unfunded:string;contributions:string;start:string;scope:string;capital:number|null};
const emptyTax=():TaxDraft=>({tranche:"",reference:"",funded:"",unfunded:"",contributions:"",start:"",scope:"",capital:null});
type FeeDraft={id:string;object:string;month:string;amount:string;included:string;contract:"old"|"new"};
type PathDraft={
  fundingAccounts?:StockFundingAccount[];grantBookings?:StockGrantBooking[];
  product:string; share:string; oldReturn:string; newReturn:string; newStart:string; transferMonth:string; transferValue:string;sourceFee:string;destinationFee:string;
  transferNet:boolean; acceptance:string; exclusion:StockPathInputs["exclusion"]; exclusionConfirmed:boolean;
  regime:string; regimeConfirmed:boolean; paidUp:boolean; paidUpGuarantee:string; bank:string;
  oldForm:string;newForm:string;oldEnd:string;newAge:string;oldPayoutConfirmed:boolean;factor:string;payoutReturn:string;
  oldCostsKnown:boolean;newCostsKnown:boolean;hardLifetime:boolean;newGuaranteeAmount:string;newGuaranteeDate:string;newGuaranteeConfirmed:boolean;oldTax:TaxDraft;newTax:TaxDraft;transferTax:TaxDraft;oldRate:string;oldLump:string;newLump:string;selectiveLump?:boolean;fundedLump?:string;unfundedLump?:string;fees:FeeDraft[];oldEquity:string;newEquity:string;
};
const defaultPath=():PathDraft=>({product:"",share:"50",oldReturn:"",newReturn:"",newStart:"",transferMonth:"",transferValue:"",
  sourceFee:"",destinationFee:"",transferNet:false,acceptance:"",exclusion:"open",exclusionConfirmed:false,regime:"",regimeConfirmed:false,
  paidUp:false,paidUpGuarantee:"",bank:"",oldForm:"open",newForm:"open",oldEnd:"",newAge:"85",oldPayoutConfirmed:false,factor:"",
  payoutReturn:"",oldCostsKnown:false,newCostsKnown:false,hardLifetime:false,newGuaranteeAmount:"",newGuaranteeDate:"",newGuaranteeConfirmed:false,oldTax:emptyTax(),newTax:emptyTax(),transferTax:emptyTax(),oldRate:"",oldLump:"0",newLump:"0",fees:[],oldEquity:"",newEquity:""});
export type StockDraft={
  decision?:DecisionInput;
  value:string;valuationStart:string;valueConfirmed:boolean;payout:string;birthMonth:string;annualMonth:string;oneOffMonth:string;
  futureMonthly:string;futureStart:string;futureEnd:string;grantMonth:string;oldGuarantee:string;guaranteeMonth:string;guaranteeConfirmed:boolean;
  historyComplete:boolean;regimeDate:string;regimeType:string;regimeEventConfirmed:boolean;stressMonth:string;stressLoss:string;taxRate:string;taxMode:string;assessment:string;otherIncome:string;allowance:string;deductions:string;insurance:string;ceiling:string;minimum:string;existing:string;kvRate:string;pvRate:string;relevant:string;paths:Record<StockWay,PathDraft>;
};
export const emptyStockDraft=():StockDraft=>({value:"",valuationStart:"",valueConfirmed:false,payout:"",birthMonth:"",
  annualMonth:"",oneOffMonth:"",futureMonthly:"",futureStart:"",futureEnd:"",grantMonth:"",oldGuarantee:"",guaranteeMonth:"",guaranteeConfirmed:false,
  historyComplete:false,regimeDate:"",regimeType:"",regimeEventConfirmed:false,stressMonth:"",stressLoss:"",taxRate:"",taxMode:"quick",assessment:"single",otherIncome:"",allowance:"",deductions:"",insurance:"open",ceiling:"",minimum:"",existing:"",kvRate:"",pvRate:"",relevant:"",paths:Object.fromEntries(stockWays.map(way=>[way,defaultPath()])) as Record<StockWay,PathDraft>});
const currency=(cents:number|null|undefined)=>cents==null?"Offen":euro(cents);
const formatted=(value:string|undefined)=>value===undefined?"":String(Number(value)/100).replace(".",",");
const rate=(value:string)=>{try{return parseCustomerTotalReturn(value.replace(/^−/,"-"));}catch{return null;}};
const yearMonth=(s:string)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(s)?s:"";
const verdict=(s:string)=>s==="yes"?true:s==="no"?false:null;
const percent=(value:string)=>/^\d{1,3}(?:,\d{1,2})?$/.test(value)&&Number(value.replace(",","."))<=100?Math.round(Number(value.replace(",","."))*100):null;
function budgetFor(d:OldDraft,s:StockDraft):DatedBudget[]|null {
  const contribution=oldContribution(d);
  if(contribution.status!=="valid")return null;
  let events:DatedBudget[]=[];
  if(d.mode==="annual") {
    if(!yearMonth(s.annualMonth)||!s.annualMonth.startsWith(String(d.year)))return null;
    events=[{id:"annual-"+d.year,month:s.annualMonth,cents:contribution.cents}];
  } else {
    const monthly=parseEuroCents(d.monthly)!;
    events=Array.from({length:Number(d.months)},(_,i)=>({id:"monthly-"+i,month:shiftMonth(d.year+"-"+d.startMonth.padStart(2,"0"),i),cents:monthly}));
    if(d.hasOneOff){
      if(!yearMonth(s.oneOffMonth)||!s.oneOffMonth.startsWith(String(d.year)))return null;
      events.push({id:"oneoff-"+d.year,month:s.oneOffMonth,cents:parseEuroCents(d.oneOff)!});
    }
  }
  if(s.futureMonthly||s.futureStart||s.futureEnd) {
    const monthly=parseEuroCents(s.futureMonthly);
    if(monthly===null||!yearMonth(s.futureStart)||!yearMonth(s.futureEnd)||s.futureStart<=d.year+"-12")return null;
    const count=monthIndex(s.futureEnd)-monthIndex(s.futureStart)+1;
    if(count<1||count>1200)return null;
    events.push(...Array.from({length:count},(_,i)=>({id:"future-"+i,month:shiftMonth(s.futureStart,i),cents:monthly})));
  }
  if(events.some(e=>!s.valuationStart||e.month<s.valuationStart||!s.payout||e.month>=s.payout))return null;
  return events;
}
function personContext(d:OldDraft,personId:string) {
  const result=previewComparison(d);
  const proof={class:"S" as const,source:"B2-Förderannahmen",version:jsonHash(d)};
  const child=(id:string)=>({id,benefit:{value:"yes" as const,evidence:proof},assignedPerson:{value:personId,evidence:proof},supersedesPerson:null});
  const base=(regime:"old"|"new",children:PersonYearInput["children"],scope:PersonYearInput["childScope"],oldRiester:unknown)=>
    availableOldNewPerson({personId,year:d.year,regime,evidence:proof,children,childScope:scope,oldRiester});
  const old=result.old.status==="calculated"?base("old",result.old.input.children.map(c=>child(c.id)),proof,result.old.input):null;
  // A confirmed direct model may retain its independent base when child
  // assignment is open. Never take the OCR eligibility hint as confirmation.
  const n=d.newScenario;
  const direct=d.year>=2027&&n.year===d.year&&n.entitlement==="direct_confirmed"&&n.regime==="new_confirmed"
    &&n.contract==="single_eligible_confirmed"&&n.transitionConfirmed&&n.contributionConfirmed;
  const children=n.children.map(c=>c.contributionYear===d.year&&c.status==="eligible_assigned_confirmed"?child(c.id)
    :{id:c.id,benefit:null,assignedPerson:null,supersedesPerson:null});
  const newer=direct?base("new",children,n.scenarioConfirmed&&(n.childrenStatus==="none_confirmed"&&!children.length||n.childrenStatus==="list_confirmed"&&children.length&&children.every(c=>c.assignedPerson))?proof:null,null):null;
  return {old,newer};
}
function endFor(s:StockDraft,path:PathDraft,product:StockPathInputs["product"]) {
  const age=product==="basis"?85:Number(path.newAge);
  if(!s.birthMonth||!s.payout||!Number.isInteger(age)||age<85||age>120)return "";
  const birthEnd=shiftMonth(s.birthMonth,age*12);
  if(product?.startsWith("ruv-"))return age<=95?shiftMonth(s.payout,Math.ceil((monthIndex(birthEnd)-monthIndex(s.payout))/12)*12):"";
  return product?shiftMonth(birthEnd,1):birthEnd;
}
function toInput(caseId:string,ux:RiesterJourneyDraft,d:OldDraft,s:StockDraft):StockComparisonInput {
  const budget=budgetFor(d,s);
  const {old,newer}=personContext(d,caseId);
  const evidence=(source:string):Evidence=>({class:"B",source,version:jsonHash([caseId,ux.provider,ux.product,ux.contractYear,source,s.value,s.valuationStart,s.oldGuarantee,s.guaranteeMonth])});
  const reported=parseEuroCents(s.value||formatted(ux.reported.depotValueCents));
  const guarantee=parseEuroCents(s.oldGuarantee||formatted(ux.reported.reportedGuaranteeCapitalCents));
  const paths=stockWays.map(way=>{
    const p=s.paths[way];
    const product=products.find(product=>product.id===p.product)?.id??null;
    const actual=regimeForPersonYear(d.year,s.historyComplete,s.regimeDate&&(s.regimeType==="new-contract"||s.regimeType==="irrevocable-election")?
      [{date:s.regimeDate,type:s.regimeType,confirmed:s.regimeEventConfirmed}]:[]);
    const laterNew=way!=="1"&&way!=="2"&&p.newStart&&Number(p.newStart.slice(0,4))>d.year;
    const regime=way==="1"?actual:laterNew?actual:"new";
    const oldGuarantee=guarantee!==null&&s.guaranteeConfirmed?{value:guarantee,evidence:evidence("synthetische Altgarantie")}:null;
    const paidUp=parseEuroCents(p.paidUpGuarantee);
    const annualBps=rate(p.payoutReturn);
    const stressProfile=(selected:StockPathInputs["product"],value:string):StressProfile|null=>{
      const bps=percent(value);if(bps===null)return null;const equity=bps/100;
      switch(selected){case "basis":return {kind:"basis",before:equity};case "pro":return {kind:"pro",stabilizedEquity:equity};
        case "garantie":return {kind:"garantie",equity};case "ruv-standard":return {kind:"ruv-standard",equity,caps:true};
        case "ruv-individuell":return {kind:"ruv-individuell",weights:[equity,100-equity,0,0]};
        case "ruv-garantie-80":return {kind:"ruv-garantie-80",weights:[equity,100-equity,0,0],securedOpening:80};
        default:return {kind:"custom",equity};}
    };
    const taxProof=(t:TaxDraft,contract:"old"|"new"|"transfer")=>t.scope&&t.capital!==null?{
      fundedCents:parseEuroCents(t.funded),unfundedCents:parseEuroCents(t.unfunded),contributionCents:parseEuroCents(t.contributions),
      holding:t.start&&s.birthMonth?{taxStart:t.start,birth:s.birthMonth,context:contract==="old"?"verified-legacy" as const:"new" as const}:null,
      scope:t.scope,capitalCents:t.capital,confirmed:true,trancheCents:parseEuroCents(t.tranche)??undefined,reference:t.reference}:null;
    return {way,product,fundingAccounts:p.fundingAccounts,grantBookings:p.grantBookings,oldShareBps:percent(p.share)??-1,oldNetBps:rate(p.oldReturn),newGrossBps:rate(p.newReturn),newStart:p.newStart,
      transfer:way==="3"?{month:p.transferMonth,valueCents:parseEuroCents(p.transferValue),sourceFeeCents:parseEuroCents(p.sourceFee),
        destinationFeeCents:parseEuroCents(p.destinationFee),netValue:p.transferNet,accepted:verdict(p.acceptance)}:null,
      exclusion:p.exclusion,exclusionConfirmed:p.exclusionConfirmed,fees:p.fees.map(f=>({id:f.id,object:f.object||null,month:f.month,cents:parseEuroCents(f.amount),included:verdict(f.included),contract:f.contract} satisfies Fee)),oldCostsKnown:p.oldCostsKnown,newCostsKnown:p.newCostsKnown,paidUpTermsKnown:p.paidUp,
      regime,newRegimeConfirmed:way==="1"?actual==="new":p.regimeConfirmed,oldPayout:{form:p.oldForm as "open"|"plan"|"annuity",endExclusive:p.oldEnd,annualBps,factorCents:null,reportedRateCents:parseEuroCents(p.oldRate),lumpBps:percent(p.oldLump)},
      newPayout:{form:p.newForm as "open"|"plan"|"annuity",endExclusive:endFor(s,p,product),annualBps,factorCents:parseEuroCents(p.factor),lumpBps:percent(p.newLump),selectiveLump:p.selectiveLump===true,fundedLumpBps:p.selectiveLump?percent(p.fundedLump??""):null,unfundedLumpBps:p.selectiveLump?percent(p.unfundedLump??""):null},
      oldGuarantee,oldGuaranteeMonth:s.guaranteeMonth,oldGuaranteeAfterPaidUp:paidUp!==null&&p.paidUp?{value:paidUp,evidence:evidence("synthetische Freistellungsleistung")}:null,
      newGuaranteeProof:p.newGuaranteeConfirmed&&parseEuroCents(p.newGuaranteeAmount)!==null?{value:parseEuroCents(p.newGuaranteeAmount)!,evidence:evidence("synthetische neue Garantieleistung")}:null,newGuaranteeMonth:p.newGuaranteeDate,hardLifetime:p.hardLifetime,bankAvailable:verdict(p.bank),oldPayoutConfirmed:p.oldPayoutConfirmed,oldTax:taxProof(p.oldTax,"old"),newTax:taxProof(p.newTax,"new"),transferTax:taxProof(p.transferTax,"transfer"),oldProfile:stressProfile(null,p.oldEquity),newProfile:product?stressProfile(product,p.newEquity):null} satisfies StockPathInputs;
  });
  return {caseId,decision:s.decision,provider:ux.provider,oldProduct:ux.product,oldOpening:reported!==null&&s.valuationStart?{value:reported,evidence:s.valueConfirmed?evidence("synthetischer Depotwert"): {class:"S",source:"Bestandswert als Modellannahme",version:jsonHash([reported,s.valuationStart])}}:null,
    valuationStart:s.valuationStart,payoutStart:s.payout,birthMonth:s.birthMonth,budget,person:newer,oldFunding:old,grantMonth:s.grantMonth||null,paths,
    stress:s.stressMonth&&percent(s.stressLoss)!==null&&percent(s.stressLoss)!>0?{month:s.stressMonth,lossBps:percent(s.stressLoss)!}:null,
    tax:s.taxMode==="tariff"?{kind:"tariff",assessment:s.assessment==="joint"?"joint":"single",otherIncomeCents:parseEuroCents(s.otherIncome),
      remainingAllowanceCents:parseEuroCents(s.allowance),additionalDeductionsCents:parseEuroCents(s.deductions),solidarity:"open",churchBps:null}
      :{kind:"quick",effectiveBps:percent(s.taxRate)},
    insurance:s.insurance==="voluntary"?{kind:"voluntary",ceilingCents:parseEuroCents(s.ceiling),minimumCents:parseEuroCents(s.minimum),existingCents:parseEuroCents(s.existing),
      healthBps:percent(s.kvRate),careBps:percent(s.pvRate),relevantBps:percent(s.relevant)}:{kind:s.insurance==="private"?"private":s.insurance==="kvdr"?"kvdr":"open"}};
}

export function RiesterStockPanel({ux,draft,caseId,change,back}:{ux:RiesterJourneyDraft;draft:OldDraft;caseId:string;change:(next:RiesterJourneyDraft)=>void;back:()=>void}) {
  const s=ux.stock;
  const [advisor,setAdvisor]=useState(false);
  const [history,setHistory]=useState<readonly {revision:string;D:string;reason:string;scope:readonly StockWay[];roles:Record<string,string|undefined>;paths:readonly {way:StockWay;U:string;R:string;reasons:string[]}[];snapshot:StockComparisonInput}[]>([]);
  const input=useMemo(()=>toInput(caseId,ux,draft,s),[caseId,ux,draft,s]);
  const result=useMemo(()=>compareStock(input),[input]);
  const update=(patch:Partial<StockDraft>)=>change({...ux,stock:{...s,...patch}});
  const pathUpdate=(way:StockWay,patch:Partial<PathDraft>)=>change({...ux,stock:{...s,paths:{...s.paths,[way]:{...s.paths[way],...patch}}}});
  const field=(key:keyof StockDraft,title:string,type="text",placeholder="")=><label>{title}<input type={type} value={String(s[key])} placeholder={placeholder} onChange={e=>update({[key]:e.target.value,...(["value","valuationStart"].includes(key)?{valueConfirmed:false}:{}),...(["oldGuarantee","guaranteeMonth","payout"].includes(key)?{guaranteeConfirmed:false}:{}),...(["regimeDate","regimeType"].includes(key)?{regimeEventConfirmed:false,historyComplete:false}:{}),...(["valuationStart","payout","birthMonth"].includes(key)?{paths:Object.fromEntries(stockWays.map(w=>[w,{...s.paths[w],oldPayoutConfirmed:false,paidUp:false,newGuaranteeConfirmed:false,acceptance:"",exclusionConfirmed:false,bank:""}])) as StockDraft["paths"]}:{})})}/></label>;
  const option=(way:StockWay,key:keyof PathDraft,title:string,options:readonly (readonly [string,string])[])=><label>{title}<select value={String(s.paths[way][key]??"")} onChange={e=>pathUpdate(way,{[key]:e.target.value,...(["product","newStart","transferMonth","transferValue","sourceFee","destinationFee"].includes(key)?{acceptance:"",exclusionConfirmed:false,bank:"",newCostsKnown:false,newGuaranteeConfirmed:false,regimeConfirmed:false}:{}),...(key==="oldForm"?{oldPayoutConfirmed:false}:{})})}>{options.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>;
  const pathField=(way:StockWay,key:keyof PathDraft,title:string,type="text")=><label>{title}<input type={type} value={String(s.paths[way][key]??"")} onChange={e=>pathUpdate(way,{[key]:e.target.value,...(["newStart","transferMonth","transferValue","sourceFee","destinationFee"].includes(key)?{acceptance:"",exclusionConfirmed:false,bank:"",newGuaranteeConfirmed:false,regimeConfirmed:false}:{}),...(["oldForm","oldEnd","oldRate","oldLump","paidUpGuarantee"].includes(key)?{oldPayoutConfirmed:false,paidUp:false}:{}),...(["newGuaranteeAmount","newGuaranteeDate","newStart","share","newReturn"].includes(key)?{newGuaranteeConfirmed:false}:{})})}/></label>;
  const check=(way:StockWay,key:keyof PathDraft,title:string)=><label className="retirement-checkbox"><input type="checkbox" checked={Boolean(s.paths[way][key])} onChange={e=>pathUpdate(way,{[key]:e.target.checked,...(key==="transferNet"?{acceptance:"",exclusionConfirmed:false}:{})})}/>{title}</label>;
  const yn=[["","Offen"],["yes","Ja, konkret bestätigt"],["no","Nein, konkret belegt"]] as const;
  const form=[["open","Noch offen"],["plan","Befristeten Plan modellieren"],["annuity","Lebenslange Rente modellieren"]] as const;
  const taxDetails=(way:StockWay,contract:"old"|"new"|"transfer",capital:number|null|undefined)=>{
    const key=contract==="old"?"oldTax":contract==="transfer"?"transferTax":"newTax",t=s.paths[way][key];
    const capitalContract=contract==="old"?"old":"new";
    const path=input.paths.find(p=>p.way===way)!;
    const valid=capital!=null&&t.scope===stockTaxScope(input,path,capitalContract,capital);
    const taxField=(k:keyof Pick<TaxDraft,"funded"|"unfunded"|"contributions"|"start"|"tranche"|"reference">,label:string,type="text")=><label>{label}<input type={type} value={t[k]} onChange={e=>pathUpdate(way,{[key]:{...t,[k]:e.target.value,scope:"",capital:null}})}/></label>;
    return <details className="retirement-help"><summary>Steuerherkunft {contract==="old"?"Altvertrag":contract==="transfer"?"Übertragene Tranche":"Neue Beiträge / Zulagen"} · {valid?"gebundener Modellnachweis":"offen"}</summary>
      <p>Nur Beträge mit eigenständigem synthetischem Nachweis für genau das Startkapital {currency(capital)}. Nicht zugeordnetes Kapital bleibt offen, auch bei Garantieauffüllung.</p>
      {way==="3"&&<>{taxField("tranche","Tranche: belegter Kapitalwert am Auszahlstichtag in Euro")}{taxField("reference","Synthetische Nachweiskennung")}</>}
      {taxField("funded","Geförderter Kapitalanteil in Euro")}{taxField("unfunded","Ungeförderter Kapitalanteil in Euro")}
      {taxField("contributions","Belegte verbleibende ungeförderte Beitragsbasis in Euro")}{taxField("start","Belegter steuerlicher Vertragsbeginn","month")}
      <button disabled={capital==null||way==="3"&&(!t.reference.trim()||parseEuroCents(t.tranche)===null||(parseEuroCents(t.tranche)??0)>capital||(parseEuroCents(t.funded)??0)+(parseEuroCents(t.unfunded)??0)>(parseEuroCents(t.tranche)??0))||[t.funded,t.unfunded].every(v=>parseEuroCents(v)===null)||(parseEuroCents(t.funded)??0)+(parseEuroCents(t.unfunded)??0)>capital} onClick={()=>{
        if(capital!=null)pathUpdate(way,{[key]:{...t,capital,scope:stockTaxScope(input,path,capitalContract,capital)}});
      }}>Synthetischen Herkunftsnachweis für diesen Modellstand binden</button>
      {t.scope&&!valid&&<p role="status">Die Berechnungsgrundlage hat sich geändert. Nachweis bitte erneut prüfen.</p>}
    </details>;
  };
  return <section className="retirement-riester-journey">
    <nav className="retirement-steps" aria-label="Altersvorsorge-Schritte"><button onClick={back}>B1/B2 Vertrags- und Förderangaben</button><button aria-current="step">B3 Bestandsvertragsanalyse</button></nav>
    <div className="avd-segment" role="group" aria-label="Beratungsansicht B3"><button aria-pressed={!advisor} onClick={()=>setAdvisor(false)}>Kundenansicht</button><button aria-pressed={advisor} onClick={()=>setAdvisor(true)}>Berateransicht</button></div>
    <section className="panel retirement-form" aria-label="Gemeinsame Vergleichsgrundlagen">
      <h2>Gemeinsame Vergleichsgrundlagen</h2>
      <p>{ux.provider||"Anbieter offen"} · {ux.product||"Produkt offen"} · Beitragsjahr {draft.year}</p>
      <p>Wir untersuchen fünf getrennte Wege mit demselben datierten Eigenaufwand. Alle Modellwerte sind nominal und keine Anbieterzusage.</p>
      {ux.reported.depotValueCents&&<p>Depotwert laut Unterlage: {currency(Number(ux.reported.depotValueCents))} · Wertstichtag separat prüfen.</p>}
      <div className="b3-field-grid">
        {field("value","Bestandswert in Euro (Modellgrundlage)","text",formatted(ux.reported.depotValueCents))}
        {field("valuationStart","Stichtag des Bestandswerts und Modellstart","month")}
        {field("payout","Geplanter Auszahlbeginn","month",ux.reported.contractPayoutStart?.slice(0,7))}
        {field("birthMonth","Geburtsmonat für Auszahltermin","month",ux.reported.birthDate?.slice(0,7))}
      </div>
      {advisor&&<label className="retirement-checkbox"><input type="checkbox" checked={s.valueConfirmed} onChange={e=>update({valueConfirmed:e.target.checked})}/>Wert und Stichtag im synthetischen Vertrag belegt</label>}
      <p>Eigener Jahresbeitrag aus B1: {oldContribution(draft).status==="valid"?currency((oldContribution(draft) as {cents:number}).cents):"Offen"}</p>
      <div className="b3-field-grid">{draft.mode==="annual"?field("annualMonth","Zahlungsmonat des Jahresbeitrags","month"):draft.hasOneOff?field("oneOffMonth","Zahlungsmonat des Einmalbeitrags","month"):null}
        {field("grantMonth","Modelldatum Zulagengutschrift (optional)","month")}</div>
      <details className="retirement-help"><summary>Tatsächlicher Förderregimeverlauf</summary>
      <p>Maßgeblich ist die Person, nicht allein der Altvertrag. Ein wirksamer Neuabschluss oder eine unwiderrufliche Erklärung wird ab dem betreffenden Beitragsjahr berücksichtigt.</p>
      <div className="b3-field-grid"><label>Bereits wirksames Ereignis<select value={s.regimeType} onChange={e=>update({regimeType:e.target.value,regimeEventConfirmed:false,historyComplete:false})}><option value="">Offen / keines</option><option value="new-contract">Neuabschluss</option><option value="irrevocable-election">Unwiderrufliche Erklärung</option></select></label>
        {s.regimeType&&field("regimeDate","Wirksames Datum laut synthetischem Beleg","date")}</div>
      {s.regimeType&&<label className="retirement-checkbox"><input type="checkbox" checked={s.regimeEventConfirmed} onChange={e=>update({regimeEventConfirmed:e.target.checked})}/>Wirksamkeit des Ereignisses konkret belegt</label>}
      <label className="retirement-checkbox"><input type="checkbox" checked={s.historyComplete} onChange={e=>update({historyComplete:e.target.checked})}/>Alle relevanten früheren Verträge und Erklärungen der Person für das Beitragsjahr geprüft</label>
      <p>Fehlende Historie bleibt offen. Modellierte Wechselwege sind davon getrennt.</p>
      </details><details className="retirement-help"><summary>Weitere Sparjahre und Garantie</summary><div className="b3-field-grid">
        {field("futureMonthly","Monatsbeitrag ab Folgejahr in Euro")}{field("futureStart","Beginn weiterer Beiträge","month")}{field("futureEnd","Letzte weitere Rate","month")}
        {field("oldGuarantee","Altgarantie in Euro","text",formatted(ux.reported.reportedGuaranteeCapitalCents))}{field("guaranteeMonth","Garantietermin","month")}
        </div><label className="retirement-checkbox"><input type="checkbox" checked={s.guaranteeConfirmed} onChange={e=>update({guaranteeConfirmed:e.target.checked})}/>Individuelle Altgarantie zum konkreten Termin synthetisch belegt</label>
      </details>
      {!input.budget&&<p role="status">Die zeitliche Zahlungsbasis ist noch offen. Ein Jahresbetrag allein ist kein datierter Geldfluss.</p>}
    </section>
    <details className="panel retirement-help"><summary>Gemeinsames alternatives Stressszenario</summary><p>Getrennte Portfoliomodelle mit identischen Zahlungen und demselben Crashmonat. Produktbezogene Arbeitswerte nach A4.2, keine individuelle Fondsallokationszusage.</p><div className="b3-field-grid">{field("stressMonth","Crashmonat","month")}{field("stressLoss","Aktienverlust in % als positive Zahl")}</div></details>
    <details className="panel retirement-help"><summary>Gemeinsame Steuer- und Krankenversicherungsannahmen</summary>
      <p>Gilt für dieselbe Person und alle betrachteten Zahlungen eines Kalenderjahres. Die Herkunft je Vertrag wird getrennt nachgewiesen. Keine Prognose späterer Steuersätze.</p>
      <div className="b3-field-grid"><label>Berechnungstiefe<select value={s.taxMode} onChange={e=>update({taxMode:e.target.value})}><option value="quick">Effektiver Modellsteuersatz</option><option value="tariff">Einkommensteuertarif 2026 als Modell</option></select></label>
      {s.taxMode==="quick"?field("taxRate","Effektiver Steuersatz in %"):<><label>Veranlagung<select value={s.assessment} onChange={e=>update({assessment:e.target.value})}><option value="single">Einzel</option><option value="joint">Zusammen</option></select></label>
      {field("otherIncome","Übriges zu versteuerndes Jahreseinkommen in Euro")}{field("allowance","Verbleibender Pauschbetrag in Euro")}{field("deductions","Weitere Abzüge in Euro")}<p>Soli und Kirchensteuer bleiben in dieser Modellstufe offen.</p></>}
      <label>Versicherungsstatus<select value={s.insurance} onChange={e=>update({insurance:e.target.value})}><option value="open">Offen</option><option value="private">Privat</option><option value="kvdr">KVdR</option><option value="voluntary">Freiwillige GKV</option></select></label>
      {s.insurance==="voluntary"&&<>{field("ceiling","Monatliche Beitragsbemessungsgrenze in Euro")}{field("minimum","Mindestbemessung in Euro")}{field("existing","Übrige beitragspflichtige monatliche Einnahmen in Euro")}{field("relevant","Beitragsrelevanter Anteil in %")}{field("kvRate","KV inkl. Zusatzbeitrag in %")}{field("pvRate","PV in %")}</>}</div>
    </details>
    <StockDecisionContext value={s.decision} change={decision=>update({decision})}/>
    <section className="panel" aria-label="Entscheidungsstand"><h2>{result.D==="vorrangig_zu_pruefen"?"Belegter Prüfvorrang":result.D==="gleichrangige_optionen"?"Gleichrangig zu prüfende Wege":result.D==="nur_bedingte_pruefreihenfolge"?"Reihenfolge der nächsten Prüfhandlungen":"Noch keine belastbare Priorität"}</h2><p>{result.reason} Umfang: {result.scope.join(", ")}.</p>
    {advisor&&<><button disabled={history.some(h=>h.revision===result.revision)} onClick={()=>setHistory(prior=>[...prior,{revision:result.revision,D:result.D,reason:result.reason,scope:[...result.scope],roles:{...result.roles},snapshot:structuredClone(input),paths:result.paths.map(p=>({way:p.way,U:p.U,R:p.R,reasons:[...p.reasons]}))}])}>Aktuellen Prüfstand im Arbeitsspeicher festhalten</button>
    {history.length>0&&<details><summary>Festgehaltene Prüfstände dieser Ansicht</summary>{history.map(h=><section key={h.revision}><p>{h.revision.slice(0,12)} · {h.revision===result.revision?"aktuell":"historisch / veraltet"} · {h.D} · Umfang {h.scope.join(", ")}</p><p>{h.reason}</p><ul>{h.paths.map(p=><li key={p.way}>{p.way} · {p.U} · {p.R} · {h.roles[p.way]}</li>)}</ul></section>)}</details>}</>}
    </section>
    <div className="retirement-riester-grid b3-way-grid">
      {result.paths.map(r=>{
        const w=r.way,p=s.paths[w],added=w==="3"||w==="4A"||w==="4B";
        const data="total" in r?r:null;
        return <article className="panel retirement-riester-card" key={w} data-testid={"b3-way-"+w}>
          <div className="eyebrow">Weg {w}</div><h2>{titles[w]}</h2>
          <p role="status"><strong>{r.U==="bestaetigt_durchfuehrbar"?"Voraussetzungen für diesen Weg geprüft":r.U==="ausgeschlossen"?"Für diesen Weg ausgeschlossen":r.U==="nicht_untersucht"?"Nicht fachlich untersucht":"Voraussetzungen noch offen"}</strong> · {result.roles[w]}</p>
          <dl className="retirement-riester-facts">
            <div><dt>Altbestand am Auszahlbeginn (Modell)</dt><dd data-testid={"b3-old-"+w}>{currency(data?.oldBalance)}</dd></div>
            {added&&<div><dt>Neuvertrag am Auszahlbeginn (Modell)</dt><dd data-testid={"b3-new-"+w}>{currency(data?.newBalance)}</dd></div>}
            <div><dt>Gesamt vor Auszahlbeginn</dt><dd data-testid={"b3-total-"+w}>{currency(data?.total)}</dd></div>
            <div><dt>Eigenbeiträge Alt / Neu</dt><dd>{input.budget?currency(data?.ownOld)+" / "+currency(data?.ownNew):"Offen"}</dd></div>
            <div><dt>Bekannte modellierte Jahreszulage</dt><dd>{currency(data?.knownGrants)}</dd></div>
            {data?.newCurve?.rows.at(-1)&&"modelOrigin" in data.newCurve.rows.at(-1)!&&<div><dt>Herkunft Neu (S-Modell, keine Beitragsbasis)</dt><dd>{(()=>{const row=data.newCurve!.rows.at(-1)!;return "modelOrigin" in row&&row.modelOrigin?currency(row.modelOrigin.funded)+" gefördert / "+currency(row.modelOrigin.unfunded)+" ungefördert / "+currency(row.modelOrigin.unknown)+" offen":"Offen";})()}</dd></div>}
            <div><dt>Monatsleistung zu Beginn, Alt / Neu</dt><dd>{currency(data?.oldPay?.rate)} / {currency(data?.newPay?.rate)}</dd></div>
            <div><dt>Planmonate Alt / Neu</dt><dd>{data?.oldPay?.plan?.rows.length??"Offen"} / {data?.newPay?.plan?.rows.length??"Offen"}</dd></div><div><dt>Garantieauffüllung Alt / Neu (Modell)</dt><dd>{currency(data?.oldStart!=null&&data.oldBalance!=null?data.oldStart-data.oldBalance:null)} / {currency(data?.newStart!=null&&data.newBalance!=null?data.newStart-data.newBalance:null)}</dd></div>
            {data?.net?.[0]&&<><div><dt>Zusätzliche Einkommensteuer {data.net[0].year} (gemeinsam)</dt><dd>{currency(data.net[0].rows.every(r=>r.additionalTax!==null)?data.net[0].rows.reduce((sum,r)=>sum+r.additionalTax!,0):null)}</dd></div>
            <div><dt>Zusätzliche KV/PV {data.net[0].year} (gemeinsam)</dt><dd>{currency(data.net[0].rows.every(r=>r.contribution!==null)?data.net[0].rows.reduce((sum,r)=>sum+r.contribution!,0):null)}</dd></div>
            <div><dt>Netto im ersten Kalenderjahr der Auszahlung</dt><dd>{currency(data.net[0].rows.every(r=>r.netCents!==null)?data.net[0].rows.reduce((sum,r)=>sum+r.netCents!,0):null)}</dd></div></>}
          </dl>
          {data?.laterGrants.length? <p>Spätere Zulagengutschriften: {data.laterGrants.map(g=>currency(g.cents)+" · "+g.month+" · "+g.contractId+" · "+(g.amountEvidence.class==="B"?"belegt":"angenommen")).join("; ")}. Nicht im Startkapital. Davon dem Neu-Restplan mit Beleg zugeordnet: {currency(data.planCredits?.reduce((a,c)=>a+c.cents,0))}. Sonstige Verwendung offen.</p>:null}
          {input.stress&&<details className="retirement-help"><summary>Portfolio-Stress · Alt / Neu</summary>
            <p>Ohne Krise: {currency(data?.oldCurve?.stress?.base)} / {currency(data?.newCurve?.stress?.base)}.</p>
            <p>Mit Krise: {currency(data?.oldCurve?.stress?.stressed)} / {currency(data?.newCurve?.stress?.stressed)}.</p>
            {pathField(w,"oldEquity","Modellierte Aktienquote Alt in %")}{added&&pathField(w,"newEquity","Modellierte Aktien-/Fondsquote Neu in % (je nach Szenario)")}
            <p>Quoten sind Modellannahmen, keine Aussage zum tatsächlichen Aktienanteil eines Fonds.</p>
          </details>}
          <details className="retirement-help"><summary>Weg individuell untersuchen</summary><div className="retirement-form">
            {added&&<>{option(w,"product","AVD-Zielprodukt",[["","Noch offen"],...products.map(product=>[product.id,product.name] as const)])}{pathField(w,"newStart","Beginn Neuvertrag","month")}{pathField(w,"newReturn","Brutto-Modellrendite Neuvertrag in % (K1-Kosten separat)")}{(p.product==="garantie"||p.product==="ruv-garantie-80")&&<>{pathField(w,"newGuaranteeAmount","Belegte Zielgarantie in Euro")}{pathField(w,"newGuaranteeDate","Wirksamer Garantietermin","month")}{check(w,"newGuaranteeConfirmed","Individuelle Zielgarantie und zugrunde liegende Vertragsbedingungen synthetisch belegt")}</>}</>}
            {w==="1"&&<p>Wirksames personenbezogenes Förderregime: {input.paths.find(x=>x.way==="1")?.regime==="old"?"Altregime":input.paths.find(x=>x.way==="1")?.regime==="new"?"Neues Regime":"offen"}</p>}
            {w!=="1"&&check(w,"regimeConfirmed","Wirksamen bzw. für diesen Weg modellierten Regimewechsel und Jahresbezug geprüft")}
            {pathField(w,"oldReturn","Netto-Modellrendite Altvertrag in %")}
            {w==="4B"&&pathField(w,"share","Anteil jeder Eigenrate im Altvertrag in %")}
            {w==="4A"&&<>{check(w,"paidUp","Freistellungsbedingungen synthetisch individuell belegt")}{pathField(w,"paidUpGuarantee","Belegte Garantie nach Freistellung in Euro")}</>}
            {w==="3"&&<>{pathField(w,"transferMonth","Übertragungsmonat","month")}{pathField(w,"transferValue","Tatsächlicher Übertragungswert in Euro")}{check(w,"transferNet","Übertragungswert bereits nach beiden Wechselkosten")}
              {pathField(w,"sourceFee","Separat belegte Abgebergebühr in Euro")}{pathField(w,"destinationFee","Separat belegte Empfängergebühr in Euro")}{option(w,"acceptance","Konkrete Annahme durch Zielanbieter",yn)}
              {option(w,"exclusion","Bestandssachverhalt zum konkreten Union-Transfer",[["open","Unbekannt"],["none","Keiner der drei"],["housing","Wohn-Riester-Kapitalentnahme"],["divorce","Versorgungsausgleich"],["death","Eingegangener Todesfallübertrag"]])}
              {check(w,"exclusionConfirmed","Einschlägigen konkreten Negativbeleg geprüft")}
              <p>Abgang: {currency(data?.transfer?.out)} · Zugang: {currency(data?.transfer?.in)}. Kein neuer Eigenbeitrag.</p></>}
            <details className="retirement-help"><summary>Gesondert belegte Kostenereignisse</summary>
              <p>Gleicher Gebührengegenstand und Monat nur einmal. Bereits in Rendite/K1 enthaltene Kosten nicht erneut abziehen. Individuelle vollständige K2-Kostenmechanik ohne freigegebenen Nachweis offen.</p>
              {p.fees.map((fee,i)=><div key={fee.id} className="b3-field-grid">
                {(["object","month","amount"] as const).map(key=><label key={key}>{key==="object"?"Gebührengegenstand (synthetische Referenz)":key==="month"?"Belastungsmonat":"Betrag in Euro"}<input type={key==="month"?"month":"text"} value={fee[key]} onChange={e=>pathUpdate(w,{fees:p.fees.map((f,n)=>n===i?{...f,[key]:e.target.value}:f)})}/></label>)}
                <label>Bereits enthalten<select value={fee.included} onChange={e=>pathUpdate(w,{fees:p.fees.map((f,n)=>n===i?{...f,included:e.target.value}:f)})}>{yn.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
                <label>Belasteter Vertrag<select value={fee.contract} onChange={e=>pathUpdate(w,{fees:p.fees.map((f,n)=>n===i?{...f,contract:e.target.value as "old"|"new"}:f)})}><option value="old">Alt</option>{added&&<option value="new">Neu</option>}</select></label>
                <button onClick={()=>pathUpdate(w,{fees:p.fees.filter((_,n)=>n!==i)})}>Kostenereignis entfernen</button>
              </div>)}
              <button onClick={()=>pathUpdate(w,{fees:[...p.fees,{id:crypto.randomUUID(),object:"",month:"",amount:"",included:"",contract:"old"}]})}>Belegtes Kostenereignis ergänzen</button>
            </details>
            {advisor&&<StockFundingPanel caseId={caseId} year={draft.year} initialPerson={input.person??input.oldFunding} accounts={p.fundingAccounts??[]} bookings={p.grantBookings??[]} added={added} oldStart={ux.reported.contractStart??""} newStart={p.newStart?p.newStart+"-01":""} scope={data?.annualFunding?.scope??null} planCreditScope={stockPlanCreditScope(input,input.paths.find(x=>x.way===w)!)} result={data?.annualFunding??null} change={(fundingAccounts,grantBookings)=>pathUpdate(w,{fundingAccounts,grantBookings})}/>}
            <h3>Auszahlung getrennt prüfen</h3>
            {check(w,"hardLifetime","Lebenslange Leistung im Zielvertrag ist zwingend")}
            {w!=="3"&&<>{option(w,"oldForm","Auszahlform Altvertrag",form)}{pathField(w,"oldEnd","Ende Altplan (exklusiver Folgemonat)","month")}{p.oldForm==="annuity"&&pathField(w,"oldRate","Belegte Alt-Monatsrente in Euro")}{p.oldForm==="plan"&&pathField(w,"oldLump","Teilkapital im Altmodell in % (max. 30)")} {check(w,"oldPayoutConfirmed","Altplan / Abwahl der Restverrentung synthetisch individuell belegt")}</>}
            {added&&<>{option(w,"newForm","Auszahlform Neuvertrag",form)}{pathField(w,"newAge","Plan bis Alter (Basis fest bis 85)")}{p.newForm==="annuity"&&pathField(w,"factor","Modellrentenfaktor pro 10.000 €")}{pathField(w,"newLump","Teilkapital im Neu-Modell in % (max. 30)")}
            {p.product&&!p.product.startsWith("ruv-")&&<>{check(w,"selectiveLump","Getrennte Teilentnahme geförderter und ungeförderter Anteile")}{p.selectiveLump&&<>{pathField(w,"fundedLump","Geförderter Anteil in % (max. 30)")}{pathField(w,"unfundedLump","Ungeförderter Anteil in % (max. 100)")}</>}</>}</>}
            {pathField(w,"payoutReturn","Netto-Modellrendite in der Auszahlung in %")}
            {advisor&&<>{w!=="3"&&taxDetails(w,"old",data?.oldStart)}{w==="3"&&taxDetails(w,"transfer",data?.newStart)}{added&&taxDetails(w,"new",data?.newStart)}{option(w,"bank","Konkreter Vertriebsweg verfügbar",yn)}{check(w,"oldCostsKnown","Altvertragskosten gesondert geprüft")}{added&&check(w,"newCostsKnown","Neuvertragskosten gesondert geprüft")}</>}
          </div></details>
          <details className="retirement-help"><summary>Offene Bedingungen und Grenzen</summary><ul>{r.reasons.map((reason,i)=><li key={i}>{reason}</li>)}</ul>
            {advisor&&<><StockDecisionEvidence key={w} value={s.decision??initialDecision()} way={w} scope={r.scope} change={decision=>update({decision})}/><p>Revision {r.revision.slice(0,12)} · R: {r.R} · nominal · keine individuelle Freigabe.</p></>}
          </details>
        </article>;
      })}
    </div>
    <p>Fehlende steuerliche Herkunft oder Restbeitragsgrundlage lässt die betroffenen Nettoanteile offen; unabhängig bestimmbare Brutto- und KV/PV-Werte bleiben erhalten.</p>
  </section>;
}
