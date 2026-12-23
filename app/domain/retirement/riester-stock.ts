import { jsonHash } from "../case/recovery-hash";
import { requireAvd } from "./avd-data";
import { calculatePersonalFunding, type PersonYearInput } from "./premium-entitlement";
import { claimId, claimVersion, type FundingRegister, type Hypothesis } from "./premium-funding";
import { type Cashflow, type Evidence } from "./premium-contract";
import { calculateCurve, calculateStressPair, type CurveMode, type CurveRequest, type SavingsInputs } from "./premium-series";
import { monthIndex, shiftMonth, type Timeline } from "./premium-calendar";
import { publishedProductCatalog } from "./published-product-catalog";
import { attributePlan, calculateDynamicPayout, calculateModelAnnuity, type PlanPayout, type PayoutPositions } from "./product-payout";
import { calculateNeutralPayout } from "./neutral-payout";
import { netPayoutYear, taxPayoutEvents, allocateCharge, type Insurance, type PayoutEvent, type TaxMethod } from "./payout-net";
import { isAmount, type HoldingPeriod } from "./payout-tax";
import type { Ref } from "./identity-contract";
import { scenarioPortfolio, scenarioReturns, type ScenarioProductId, type StressProfile } from "./stress-profiles";

export const stockWays = ["1","2","3","4A","4B"] as const;
export type StockWay=typeof stockWays[number];
export type Knowledge<T>={value:T;evidence:Evidence}|null;
const sum=(values:readonly number[])=>values.reduce((a,b)=>a+b,0);
const amount=(n:number|null):n is number=>isAmount(n);
export const modelEvidence = (revision:string): Evidence & {class:"S"}=>({class:"S",source:"B3-model",version:revision});
type DatedContract={id:string; start:string|null; eligible:boolean|null; ownCents:number|null; requestedOn:string|null};
export type RegimeEvent={date:string;type:"new-contract"|"irrevocable-election"; confirmed:boolean};
export function regimeForPersonYear(year:number,historyComplete:boolean,events:readonly RegimeEvent[]) {
  if(year<2027)return "old" as const;
  if(events.some(e=>e.confirmed&&/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&Number.isFinite(Date.parse(e.date))&&e.date>="2027-01-01"&&e.date<=year+"-12-31"))return "new" as const;
  return historyComplete&&!events.some(e=>!e.confirmed&&e.date<=year+"-12-31")?"old" as const:null;
}
/** §82(5) and §§87/89 are separate checks. An absent/ambiguous request is not a zero amount. */
export function selectFundingContracts(contracts:readonly DatedContract[], role:"direct"|"indirect") {
  if(new Set(contracts.map(c=>c.id)).size!==contracts.length||contracts.some(c=>!c.start||c.eligible===null||c.ownCents===null))return null;
  const newContracts=contracts.filter(c=>c.start!>="2027-01-01").sort((a,b)=>a.start!.localeCompare(b.start!));
  if(newContracts.length>2 && newContracts[1].start===newContracts[2].start)return null;
  const excluded=new Set(newContracts.slice(2).map(c=>c.id));
  const applicants=contracts.filter(c=>c.eligible&&c.requestedOn&&!excluded.has(c.id));
  const ordered=applicants.sort(role==="direct"?(a,b)=>b.ownCents!-a.ownCents!:(a,b)=>a.requestedOn!.localeCompare(b.requestedOn!));
  const limit=role==="direct"?2:1;
  if(ordered.length>limit&&(role==="direct"?ordered[limit-1].ownCents===ordered[limit].ownCents:ordered[limit-1].requestedOn===ordered[limit].requestedOn))return null;
  return {selected:ordered.slice(0,limit),excluded:[...excluded]};
}
/** Use the existing person/year entitlement and allocation protection; only
 * the statutory selection and proportional distribution differ from fixtures. */
export function proportionalPersonFunding(person:PersonYearInput) {
  const preliminary=calculatePersonalFunding([{...person,allocations:[]}])[0];
  const weights=person.contracts.map(c=>c.ownCents);
  const allocations=preliminary.claims.flatMap(claim=>{
    if(!claim.amount||!sum(weights))return [];
    return allocateCharge(claim.amount.cents,weights).flatMap((cents,i)=>cents?[{
      component:claim.key.component,childId:claim.key.childId,contractId:person.contracts[i].id,cents,
      evidence:{class:claim.amount!.evidence.class==="B"?"B" as const:"S" as const,source:"EStG-87",version:jsonHash([claim.key,weights])}
    }]:[]);
  });
  return calculatePersonalFunding([{...person,allocations}])[0];
}
export type DatedBudget={id:string;month:string;cents:number};
export function splitBudget(way:StockWay,budget:readonly DatedBudget[],oldShareBps:number) {
  requireAvd(Number.isInteger(oldShareBps)&&oldShareBps>=0&&oldShareBps<=10000,"B3_SHARE","budget");
  requireAvd(new Set(budget.map(b=>b.id)).size===budget.length&&budget.every(b=>amount(b.cents)),"B3_BUDGET","budget");
  let cumulative=0n,prior=0n;
  return [...budget].sort((a,b)=>a.month.localeCompare(b.month)||a.id.localeCompare(b.id)).map(event=>{
    monthIndex(event.month);
    cumulative+=BigInt(event.cents);
    const target=cumulative*BigInt(oldShareBps)/10000n;
    const old=way==="1"||way==="2"?event.cents:way==="4B"?Number(target-prior):0;
    prior=target;
    return {...event,old,new:event.cents-old};
  });
}
export type Fee={id:string;object:string|null;month:string;cents:number|null;included:boolean|null;contract:"old"|"new"};
export function separateStockFees(fees:readonly Fee[]) {
  const unique=new Map<string,Fee>();
  let open=false;
  const conflicts=new Set<string>();
  for(const fee of fees) {
    if(!fee.object||!/^\d{4}-(0[1-9]|1[0-2])$/.test(fee.month)||fee.included===null||!amount(fee.cents)){open=true;continue;}
    const key=jsonHash([fee.object,fee.month]);
    if(conflicts.has(key))continue;
    const prior=unique.get(key);
    if(prior&&(prior.cents!==fee.cents||prior.included!==fee.included)){open=true;unique.delete(key);conflicts.add(key);continue;}
    if(!prior)unique.set(key,fee);
  }
  return {open,fees:[...unique.values()].filter(f=>!f.included&&f.cents!>0)};
}
export type Transfer={month:string;valueCents:number|null;sourceFeeCents:number|null;destinationFeeCents:number|null;netValue:boolean; accepted:boolean|null};
export function transferAmounts(transfer:Transfer|null) {
  if(!transfer||!amount(transfer.valueCents))return null;
  if(transfer.netValue) {
    if(!amount(transfer.sourceFeeCents)||!amount(transfer.destinationFeeCents))return {out:null,in:transfer.valueCents};
    return {out:transfer.valueCents+transfer.sourceFeeCents+transfer.destinationFeeCents,in:transfer.valueCents};
  }
  if(!amount(transfer.sourceFeeCents)||!amount(transfer.destinationFeeCents))return {out:transfer.valueCents,in:null};
  const net=transfer.valueCents-transfer.sourceFeeCents-transfer.destinationFeeCents;
  return {out:transfer.valueCents,in:net>=0?net:null};
}
type PayoutChoice={form:"open"|"plan"|"annuity"; endExclusive:string; annualBps:number|null; factorCents:number|null;
  lumpBps?:number|null; reportedRateCents?:number|null};
export type TrancheTaxInput={fundedCents:number|null;unfundedCents:number|null;contributionCents:number|null;holding:HoldingPeriod|null;
  capitalCents:number;scope:string;confirmed:boolean};
export type StockPathInputs={
  way:StockWay;product:ScenarioProductId|null;oldShareBps:number;oldNetBps:number|null;newGrossBps:number|null; newStart:string;
  transfer:Transfer|null; exclusion:"open"|"none"|"housing"|"divorce"|"death"; exclusionConfirmed:boolean;
  fees:Fee[];oldCostsKnown:boolean; newCostsKnown:boolean;paidUpTermsKnown:boolean;regime:"old"|"new"|null;
  newRegimeConfirmed:boolean; oldPayout:PayoutChoice; newPayout:PayoutChoice;
  oldGuarantee:Knowledge<number>; oldGuaranteeMonth:string|null; oldGuaranteeAfterPaidUp:Knowledge<number>;newGuaranteeProof?:Knowledge<number>;newGuaranteeMonth?:string|null;
  hardLifetime:boolean;bankAvailable:boolean|null;oldPayoutConfirmed:boolean;oldProfile?:StressProfile|null;newProfile?:StressProfile|null;oldTax?:TrancheTaxInput|null;newTax?:TrancheTaxInput|null;
};
export type StockComparisonInput={
  caseId:string;provider:string;oldProduct:string;oldOpening:Knowledge<number>;
  valuationStart:string;payoutStart:string;birthMonth:string; budget:readonly DatedBudget[]|null;
  person:PersonYearInput|null;oldFunding:PersonYearInput|null;grantMonth:string|null;
  paths:readonly StockPathInputs[]; tax:TaxMethod; insurance:Insurance;stress?:{month:string;lossBps:number}|null;
};
const fact=(value:"direct_new"|"direct_old",evidence:PersonYearInput["contractScope"] & {})=>({value,evidence});
const ref=<K extends Ref["kind"]>(kind:K,id:string)=>publishedProductCatalog.catalog.current.find(r=>r.kind===kind&&r.id===id) as Ref<K>|undefined;
function productMode(id:ScenarioProductId|null, bps:number|null):CurveMode|null {
  if(bps===null)return null;
  if(!id)return {mode:"NEUTRAL",annualBps:bps};
  const product=ref("product",id), tariff=ref("tariff",id+"-planung"), cost=ref("cost",id+".k1.M1");
  return product&&tariff&&cost?{mode:"M1",product:{product,tariff},cost:{mode:"K1",cost,scenario:null},annualBps:bps}:null;
}
function makeFunding(person:PersonYearInput|null,allocation:ReturnType<typeof splitBudget>,month:string|null,revision:string) {
  if(!person)return {register:null,claims:[],later:[]};
  const year=person.year;const totals=allocation.filter(e=>Number(e.month.slice(0,4))===year);
  const contracts=person.contracts.map(c=>({...c,ownCents:sum(totals.map(e=>c.id==="old"?e.old:e.new))}));
  const result=proportionalPersonFunding({...person,contracts});
  const claims=result.claims;
  const hypotheses:Hypothesis[]=month?claims.flatMap(claim=>claim.parts.map(part=>({
    id:jsonHash([revision,part.id,month]),kind:"grant" as const,month,cents:part.cents,contractId:part.contractId,
    amountEvidence:modelEvidence(revision),claim:claimId(claim.key),claimVersion:claimVersion(claim),partId:part.id,
    allocationId:part.allocationId,allocationVersion:part.allocationVersion,hypothesisVersion:revision,scheduleRevision:revision,confirmedBookingIds:[]
  }))):[];
  const register:FundingRegister={registerVersion:revision,claims,activeClaimVersions:claims.map(claimVersion),booked:[],
    hypothesis:month?{version:revision,scheduleRevision:revision,firstYear:year,lastYear:year,events:hypotheses}:null,
    claimIssues:result.issues,opening:null,disjointSettlements:[]};
  return {register,claims,later:hypotheses};
}
function curveOf(input:StockComparisonInput,path:StockPathInputs,contract:"old"|"new",opening:number|null,
  timeline:Timeline,allocation:ReturnType<typeof splitBudget>,events:Cashflow[],funding:FundingRegister|null,revision:string) {
  if(opening===null||input.budget===null)return null;
  const mode=productMode(contract==="new"?path.product:null,contract==="old"?path.oldNetBps:path.newGrossBps);
  if(!mode)return null;
  const own:Cashflow[]=allocation.flatMap(e=>e[contract]>0?[{id:e.id+":"+contract,kind:"regular" as const,month:e.month,
    cents:e[contract],contractId:contract,amountEvidence:modelEvidence(revision)}]:[]);
  const savings:SavingsInputs={caseId:input.caseId,timeline,openingCents:opening,openingVersion:revision,own,
    contractEvents:events,profiles:[],funding};
  const request:CurveRequest={id:path.way+":"+contract,scenarioVersion:revision,returnEvidence:modelEvidence(revision),
    perspective:funding?"BEDINGT_KOMBINIERT":"OHNE_ZULAGEN",contractId:contract,valueBasis:"nominal",model:mode};
  const answer=calculateCurve(savings,request,null,publishedProductCatalog);
  let stress:null|{base:number|null;stressed:number|null;difference:number|null}=null;
  const profileSelection=contract==="old"?path.oldProfile:path.newProfile;
  if(input.stress&&profileSelection){
    try{
      const {profile,product}=scenarioPortfolio(profileSelection,input.valuationStart);
      requireAvd(contract==="old"?product===null:product===path.product,"B3_STRESS_PRODUCT","stress");
      const returns=product?scenarioReturns(product,0,0):scenarioReturns(null,path.oldNetBps!,path.oldNetBps!);
      const pair=calculateStressPair(savings,{...request,model:{mode:"SCENARIO_PORTFOLIO",profile,product,returns,
        stress:{id:"B3-crash",...input.stress,evidence:modelEvidence(revision)}}},null,publishedProductCatalog);
      const result=(r:typeof pair.base)=>r.status==="computed"&&r.value.specifiedEnd.status==="computed"?r.value.specifiedEnd.cents:null;
      stress={base:result(pair.base),stressed:result(pair.stress),difference:pair.endDifferenceCents};
    }catch{/* Specific scenario remains open; retain independent M1. */}
  }
  return answer.status==="computed"?{...answer.value,stress}:null;
}
/** Run existing tax component models on each tranche before a single annual tax/insurance calculation. */
export function commonPayoutNet(tranches:readonly {id:string;events:readonly PayoutEvent[];basis:Parameters<typeof taxPayoutEvents>[1]}[],tax:TaxMethod,insurance:Insurance){
  const events=tranches.flatMap(tranche=>taxPayoutEvents(tranche.events.map(event=>({...event,id:jsonHash([tranche.id,event.id])})),tranche.basis));
  requireAvd(new Set(events.map(e=>e.id)).size===events.length,"B3_PAYOUT_DUPLICATE","payout");
  const years=[...new Set(events.map(e=>e.month.slice(0,4)))];
  return years.map(year=>({year,...netPayoutYear(events.filter(e=>e.month.startsWith(year)),{tax,insurance,loss:"open"})}));
}
function modelPayout(capital:number|null,start:string,choice:PayoutChoice,product:ScenarioProductId|null){
  if(capital===null||choice.form==="open"||choice.lumpBps===null)return null;
  try {
    if(choice.form==="annuity") {
      if(!product&&amount(choice.reportedRateCents??null))return {rate:choice.reportedRateCents!,plan:null,annuity:null};
      if(!product?.startsWith("ruv-")||choice.factorCents===null)return null;
      const annuity=calculateModelAnnuity(capital,start,choice.lumpBps??0,choice.factorCents);
      return {rate:annuity.rateCents,plan:null,annuity};
    }
    if(choice.annualBps===null||!choice.endExclusive)return null;
    const plan:PlanPayout=product&&!product.startsWith("ruv-")?calculateDynamicPayout(capital,start,choice.endExclusive,choice.annualBps,choice.lumpBps??0,[],
      {interval:product==="pro"||product==="garantie"?36:12}):calculateNeutralPayout(capital,start,choice.endExclusive,choice.annualBps,choice.lumpBps??0);
    return {rate:plan.rows[0].paidCents,plan,annuity:null};
  } catch{return null;}
}
export function stockTaxScope(input:StockComparisonInput,path:StockPathInputs,contract:"old"|"new",capital:number) {
  const {paths:_paths,tax:_tax,insurance:_insurance,...common}=input;
  const {oldTax:_old,newTax:_new,...scenario}=path;
  return jsonHash([common,scenario,contract,capital]);
}
function modelTranche(input:StockComparisonInput,path:StockPathInputs,contract:"old"|"new",capital:number|null,pay:ReturnType<typeof modelPayout>) {
  if(capital===null||!pay)return null;
  const proof=contract==="old"?path.oldTax:path.newTax;
  const mixedTransfer=contract==="new"&&path.way==="3";
  const valid=!mixedTransfer&&proof?.confirmed&&proof.capitalCents===capital&&proof.scope===stockTaxScope(input,path,contract,capital)
    &&(proof.fundedCents===null||amount(proof.fundedCents))&&(proof.unfundedCents===null||amount(proof.unfundedCents))
    &&(proof.fundedCents??0)+(proof.unfundedCents??0)<=capital;
  const funded=valid?proof!.fundedCents??0:0,unfunded=valid?proof!.unfundedCents??0:0;
  const positions:PayoutPositions=[{kind:"funded",cents:funded},{kind:"unfunded",cents:unfunded},{kind:"unknown",cents:capital-funded-unfunded}];
  const get=(parts:PayoutPositions,kind:"funded"|"unfunded")=>parts.find(p=>p.kind===kind)?.cents??0;
  const event=(month:string,kind:PayoutEvent["kind"],grossCents:number,paid:PayoutPositions,unfundedValueCents:number|null,final:boolean,method:PayoutEvent["method"]):PayoutEvent=>({
    id:month+":"+kind,month,kind,grossCents,fundedCents:get(paid,"funded"),unfundedCents:get(paid,"unfunded"),unfundedValueCents,final,method,
  });
  const events:PayoutEvent[]=[];
  if(pay.plan){
    const attrs=attributePlan(pay.plan,input.payoutStart,positions);
    if(pay.plan.lumpCents)events.push(event(input.payoutStart,"lump",pay.plan.lumpCents,attrs.lump.positions,unfunded,false,"difference"));
    for(const [i,row] of pay.plan.rows.entries()){
      const a=attrs.rows[i];
      events.push(event(row.month,"regular",row.paidCents,a.paid,get(a.opening,"unfunded")+get(a.earnings,"unfunded")-get(a.costs,"unfunded"),i===pay.plan.rows.length-1,"difference"));
    }
  }else{
    // One model year, not a fictional death age or lifetime total.
    const choice=contract==="old"?path.oldPayout:path.newPayout;
    const annuity=pay.annuity&&choice.factorCents!==null?calculateModelAnnuity(capital,input.payoutStart,choice.lumpBps??0,choice.factorCents,positions):null;
    const share=annuity?.monthly??positions.map((p,i)=>({...p,cents:allocateCharge(pay.rate,positions.map(p=>p.cents??0))[i]}));
    if(annuity?.lumpCents)events.push(event(input.payoutStart,"lump",annuity.lumpCents,annuity.lump,unfunded,false,"difference"));
    for(let i=0;i<12;i++)events.push(event(shiftMonth(input.payoutStart,i),"regular",pay.rate,share,null,false,"annuity"));
  }
  const age=input.birthMonth?Math.floor((monthIndex(input.payoutStart)-monthIndex(input.birthMonth))/12):null;
  return {id:contract,events,basis:{contributionCents:valid?proof!.contributionCents:null,holding:valid?proof!.holding:null,annuityAge:age}};
}
function computeWay(input:StockComparisonInput,path:StockPathInputs,revision:string) {
  const reasons:string[]=[];
  const excluded:string[]=[];
  const added=path.way==="3"||path.way==="4A"||path.way==="4B";
  const union=path.product==="basis"||path.product==="pro"||path.product==="garantie";
  const allocation=splitBudget(path.way,input.budget??[],path.oldShareBps).map(event=>{
    const activeFrom=path.way==="3"?path.transfer?.month:path.newStart;
    return added&&activeFrom&&event.month<activeFrom?{...event,old:event.cents,new:0}:event;
  });
  if(input.budget===null)reasons.push("Datierter Eigenaufwand fehlt.");
  if(!input.oldOpening)reasons.push("Bestandswert mit Stichtag fehlt.");
  if(added&&!path.product)reasons.push("Zielprodukt prüfen.");
  if(added&&path.bankAvailable===false)excluded.push("Der konkrete Vertriebsweg ist nicht verfügbar.");
  if(added&&path.bankAvailable===null)reasons.push("Bank-/Vertriebsweg nicht bestätigt.");
  if(path.hardLifetime&&added&&union)excluded.push("Lebenslange Rente im gewählten neuen Union-Tarif nicht vorgesehen.");
  if(path.way==="1"&&path.regime===null)reasons.push("Tatsächlich wirksames Förderregime offen.");
  if(path.way!=="1"&&!path.newRegimeConfirmed)reasons.push("Personenbezogener Förderwechsel nicht bestätigt.");
  if(path.way==="1"&&path.regime==="new"&&!path.newRegimeConfirmed)reasons.push("Zeitlicher Regimeverlauf prüfen.");
  if(path.way==="4A"&&!path.paidUpTermsKnown)reasons.push("Garantie und Bedingungen der Beitragsfreistellung prüfen.");
  const termMonths=path.newStart&&input.payoutStart?monthIndex(input.payoutStart)-monthIndex(path.newStart):null;
  if(added&&termMonths!==null&&path.newStart<"2027-01")excluded.push("Neuabschluss vor Marktstart.");
  if(added&&input.payoutStart<"2029-01")excluded.push("Auszahlbeginn vor regulärem Marktstart der Auszahlung.");
  if(path.product==="garantie"&&added&&termMonths!==null&&termMonths<60)excluded.push("Fünf Jahre bis Auszahlbeginn nicht erfüllt.");
  if(path.product?.startsWith("ruv-")&&added&&termMonths!==null&&termMonths<24)excluded.push("Zwei Jahre bis Auszahlbeginn nicht erfüllt.");
  if(added&&termMonths===null)reasons.push("Vertragsbeginn und Laufzeit offen.");
  if(added&&path.newStart&&path.newStart<input.valuationStart)reasons.push("Neuabschluss vor Modellstichtag: Bestand und Zahlungszuordnung gesondert prüfen.");
  if(added&&termMonths!==null&&termMonths<=0)excluded.push("Neuabschluss nicht vor Auszahlbeginn.");
  if(added&&!path.newStart)reasons.push("Zahlungszuordnung zum Neuvertragsbeginn offen.");
  if(path.way==="3"&&path.transfer?.month&&path.newStart&&path.transfer.month<path.newStart)excluded.push("Zielvertrag besteht im Übertragungsmonat noch nicht.");
  if(added&&!input.birthMonth)reasons.push("Alter und zulässiger Auszahlbeginn noch offen.");
  if(added&&input.birthMonth){
    const age=monthIndex(input.payoutStart)-monthIndex(input.birthMonth);
    if(age>70*12)excluded.push("Auszahlbeginn nach 70. Lebensjahr.");
    else if(age<65*12)reasons.push("Ausnahme für früheren Auszahlbeginn prüfen.");
  }
  const transfer=path.way==="3"?transferAmounts(path.transfer):null;
  if(path.way==="3"){
    if(union&&/^union/i.test(input.provider)&&/^UniProfiRente/i.test(input.oldProduct)&&path.exclusionConfirmed&&path.exclusion!=="none"&&path.exclusion!=="open")
      excluded.push("Einschlägiger Ausschluss im konkret betrachteten Union-Übertrag.");
    if(path.transfer?.accepted===false)excluded.push("Annahme des Übertrags für diesen Zielvertrag abgelehnt.");
    if(!path.transfer||path.transfer.accepted!==true||transfer?.in==null||transfer?.out==null)reasons.push("Übertragungswert, Kosten, Termin und Annahme prüfen.");
  }
  if(!path.oldCostsKnown&&path.way!=="3")reasons.push("Individuelle Altvertragskosten offen; reine Nettorenditeannahme.");
  if(added&&!path.newCostsKnown)reasons.push("Zielkosten sind Arbeitswerte, keine individuellen Tarifkosten.");
  const fees=separateStockFees(path.fees);
  if(fees.open)reasons.push("Gebührengegenstand oder Kostenabgrenzung offen.");
  const event=(id:string,kind:"transfer"|"contract_fee",month:string,cents:number,contract:"old"|"new"):Cashflow=>({
    id,kind,month,cents,contractId:contract,amountEvidence:{class:"B",source:"synthetischer Vertragsbeleg",version:revision}});
  const contractEvents=fees.fees.map(f=>event("fee:"+jsonHash(f),"contract_fee",f.month,-f.cents!,f.contract));
  if(path.way==="3"&&transfer&&transfer.in!==null&&transfer.out!==null&&path.transfer){
    if(transfer.out)contractEvents.push(event("transfer:out","transfer",path.transfer.month,-transfer.out,"old"));
    if(transfer.in)contractEvents.push(event("transfer:in","transfer",path.transfer.month,transfer.in,"new"));
  }
  const horizonEnd=shiftMonth(input.payoutStart,-1);
  requireAvd(monthIndex(horizonEnd)>=monthIndex(input.valuationStart),"B3_TIMELINE","valuation");
  const timeline:Timeline={valuationStart:input.valuationStart,valuationEnd:horizonEnd,
    contributions:{kind:"regular",first:input.valuationStart,last:horizonEnd},finalFundingYear:Number(horizonEnd.slice(0,4)),
    payoutStart:{month:input.payoutStart,evidence:"S",version:revision}};
  const person=path.regime==="old"?input.oldFunding:path.regime==="new"&&path.newRegimeConfirmed?input.person:null;
  const evidence=modelEvidence(revision);
  const contractIds=path.way==="4B"?["old","new"]:path.way==="3"||path.way==="4A"?["new"]:["old"];
  const configured=person?{...person,contracts:contractIds.map(id=>({id,ownCents:0,eligibility:evidence})),contractScope:evidence}:null;
  const latestClaimPayment=configured?allocation.filter(e=>e.month.startsWith(String(configured.year))).at(-1)?.month:null;
  const grantMonth=input.grantMonth&&(!latestClaimPayment||input.grantMonth>=latestClaimPayment)?input.grantMonth:null;
  if(!configured)reasons.push("Förderbetrag nicht bekannt; Kapitalmodell ohne unbestätigte Zulagen.");
  if(configured&&!grantMonth)reasons.push("Gutschriftstermin offen oder vor letztem Eigenbeitrag; keine modellierte Gutschrift.");
  if(configured&&allocation.some(e=>!e.month.startsWith(String(configured.year))))reasons.push("Fördergrundlagen anderer Beitragsjahre noch offen.");
  const funding=makeFunding(configured,allocation,grantMonth,revision);
  if(funding.claims.some(c=>c.amount===null)||funding.register?.claimIssues?.length)reasons.push("Förderumfang oder einzelne Zuordnung noch offen; berechenbare Teilbeträge separat.");
  if(path.way==="3"&&configured&&allocation.some(e=>e.old>0))reasons.push("Förderfähige Einzahlungen vor Übertrag und deren Zuordnung im Wechseljahr gesondert nachweisen.");
  const old=curveOf(input,path,"old",input.oldOpening?.value??null,timeline,allocation,contractEvents,funding.register,revision);
  const newer=added&&path.product?curveOf(input,path,"new",path.way==="3"&&transfer?.in==null?null:0,timeline,allocation,contractEvents,funding.register,revision):null;
  // A full transfer can close the old contract only if its actual modeled
  // residual is reconciled; do not silently discard a different market value.
  const balance=(curve:typeof old)=>curve?.specifiedEnd.status==="computed"?curve.specifiedEnd.cents:null;
  const oldBalance=path.way==="3"&&transfer?.out==null?null:balance(old),newBalance=added?balance(newer):0;
  if(path.way==="3"&&oldBalance!==null&&oldBalance!==0)reasons.push("Alt-Abschlusswert und tatsächlicher Übertrag sind nicht abgestimmt; Gesamtwert des vollständigen Übertrags offen.");
  if(path.way==="3")reasons.push("Steuerliche Herkunft des übertragenen Kapitals und späterer Beiträge separat je Tranche nachweisen.");
  const oldGuarantee=path.way==="3"?null:path.way==="4A"?path.oldGuaranteeAfterPaidUp:path.oldGuarantee;
  const validOldGuarantee=oldGuarantee?.evidence.class==="B"&&path.oldGuaranteeMonth===input.payoutStart?oldGuarantee.value:null;
  const oldStart=oldBalance===null?null:Math.max(oldBalance,validOldGuarantee??0);
  const knownGrants=sum(funding.claims.filter(c=>c.amount!==null).map(c=>c.amount!.cents));
  const newGrantBefore=sum(funding.later.filter(e=>e.contractId==="new"&&e.month<input.payoutStart).map(e=>e.cents));
  const modeledNewGuarantee=path.product==="garantie"&&termMonths!==null&&termMonths>=60&&newBalance!==null
    &&path.way!=="3"&&funding.register&&funding.claims.every(c=>c.amount!==null)&&!funding.register.claimIssues?.length
    &&allocation.every(e=>configured&&e.month.startsWith(String(configured.year)))&&funding.later.length
    ?(transfer?.in??0)+sum(allocation.map(e=>e.new))+newGrantBefore:null;
  const validNewGuarantee=path.product==="garantie"&&termMonths!==null&&termMonths>=60&&path.newGuaranteeMonth===input.payoutStart&&path.newGuaranteeProof?.evidence.class==="B"?path.newGuaranteeProof.value:null;
  const newGuarantee=validNewGuarantee??modeledNewGuarantee;
  if(path.product==="garantie"&&newGuarantee===null)reasons.push("Wirksame Garantiebasis zum konkreten Auszahltermin offen.");
  const newStart=newBalance===null?null:Math.max(newBalance,newGuarantee??0);
  const oldPay=path.oldPayoutConfirmed?modelPayout(oldStart,input.payoutStart,path.oldPayout,null):null;
  const newPay=added?modelPayout(newStart,input.payoutStart,path.newPayout,path.product):null;
  const oldTranche=path.way==="3"?null:modelTranche(input,path,"old",oldStart,oldPay);
  const newTranche=added?modelTranche(input,path,"new",newStart,newPay):null;
  const completePayout=(path.way==="3"||oldTranche!==null)&&(!added||newTranche!==null);
  const tranches=[oldTranche,newTranche].filter((value):value is NonNullable<typeof value>=>value!==null);
  const net=completePayout&&tranches.length?commonPayoutNet(tranches,input.tax,input.insurance):null;
  if(path.way!=="3"&&!path.oldPayoutConfirmed)reasons.push("Individuelle Alt-Auszahlrechte und Restverrentung offen.");
  if(added&&!newPay)reasons.push("Neue Auszahlform oder Leistungsgrundlage offen.");
  // A public model never constitutes full positive bank/individual evidence.
  const U=excluded.length?"ausgeschlossen" as const:"bedingt_zu_pruefen" as const;
  if(!excluded.length)reasons.push("Vollständiger individueller Durchführbarkeitsnachweis steht aus.");
  const total=oldBalance!==null&&newBalance!==null&&(path.way!=="3"||oldBalance===0)?oldBalance+newBalance:null;
  const later=funding.later.filter(e=>e.month>=input.payoutStart);
  return {way:path.way,U,reasons:[...excluded,...reasons],R:total===null?"nicht_berechenbar" as const:"bedingt_berechnet" as const,
    oldBalance,newBalance,total,oldStart,newStart,oldGuarantee:validOldGuarantee,newGuarantee,transfer,allocation,
    ownOld:sum(allocation.map(e=>e.old)),ownNew:sum(allocation.map(e=>e.new)),knownGrants: funding.claims.some(c=>c.amount!==null)?knownGrants:null,
    grantClaims:funding.claims,grantSchedule:funding.later,laterGrants:later,oldPay,newPay,net,oldCurve:old,newCurve:newer,revision};
}
export function compareStock(input:StockComparisonInput) {
  requireAvd(input.paths.length===5&&stockWays.every(way=>input.paths.filter(p=>p.way===way).length===1),"B3_PATH_SET","paths");
  const revision=jsonHash(input);
  const output=input.paths.map(path=>{
    try{return computeWay(input,path,revision);}
    catch{return {way:path.way,U:"bedingt_zu_pruefen" as const,R:"nicht_berechenbar" as const,reasons:["Datums- oder Fallgrundlagen noch nicht konsistent."],revision};}
  });
  return {revision,caseId:input.caseId,scope:stockWays,D:"keine_belastbare_priorisierung" as const,
    reason:"Individuelle Vollweg-, Garantie-, Kosten- und Auszahlbelege sowie Kundenprioritäten sind separat zu prüfen.",paths:output};
}
export function availableOldNewPerson(input:{personId:string;year:number;regime:"old"|"new";evidence:PersonYearInput["contractScope"] & {};children:PersonYearInput["children"];childScope:PersonYearInput["childScope"];oldRiester:unknown}):PersonYearInput{
  return {personId:input.personId,year:input.year,ruleVersion:input.regime==="new"?(input.year===2027?"estg-2027-v1":"estg-2028-v1")
    :input.year===2026?"alt-2026-checked-20261028":input.year===2027?"alt-bestand-2027-checked-20261028":"alt-bestand-2028-checked-20261028",
    situation:fact(input.regime==="old"?"direct_old":"direct_new",input.evidence),oldRiester:input.oldRiester,
    partnerPersonId:null,partnerReview:null,contractScope:input.evidence,contracts:[],childScope:input.childScope,children:input.children,
    bonus:{beforeAgeLimit:null,priorReceipt:null},allocations:[]};
}
