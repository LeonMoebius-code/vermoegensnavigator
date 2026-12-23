import { jsonHash } from "../case/recovery-hash";
import { calculatePersonalFunding, type PersonYearInput } from "./premium-entitlement";
import { claimId,claimVersion,deriveFunding,type FundingRegister,type Booking,type Hypothesis } from "./premium-funding";
import { open,type Evidence } from "./premium-contract";
import { allocateCharge } from "./payout-net";
import { isAmount } from "./payout-tax";
import { regimeForPersonYear,selectFundingContracts,type RegimeEvent } from "./riester-stock";

export type FundingContract = {id:string; start:string|null; eligible:boolean|null; ownCents:number|null; requestedOn:string|null; application:"yes"|"no"|"open"};
export type StockFundingAccount = {
  person:PersonYearInput; role:"direct"|"indirect"|"ineligible"|"open"; historyComplete:boolean; regimeEvents:RegimeEvent[];
  contracts:FundingContract[]; creditMonth:string|null; confirmed:string; partnerConditions:boolean;
};
export type StockGrantBooking={id:string;personId:string;year:number;component:"base"|"child"|"bonus";childId:string|null;claimContract:string;
  receiver:string;month:string;cents:number|null;reference:string;includedInOpening:boolean;scope:string;planCreditScope?:string;};
type FundingTransfer={accepted:boolean|null;month:string}|null;
const monthValid=(s:string)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const rule=(year:number,regime:"new"|"old"):PersonYearInput["ruleVersion"]|null=>year===2027?regime==="new"?"estg-2027-v1":"alt-bestand-2027-checked-20261028":year===2028?regime==="new"?"estg-2028-v1":"alt-bestand-2028-checked-20261028":year===2026&&regime==="old"?"alt-2026-checked-20261028":null;
const total=(v:readonly number[])=>v.reduce((a,b)=>a+b,0);
export function stockFundingBinding(accounts:readonly StockFundingAccount[],transfer:FundingTransfer,start:string) {
  return jsonHash([accounts,transfer,start]);
}
export function annualStockFunding(accounts:readonly StockFundingAccount[],bookings:readonly StockGrantBooking[],transfer:FundingTransfer,from:string,through:string,revision:string) {
  const issues:ReturnType<typeof open>[]=[];
  const evidence=(a:StockFundingAccount):Evidence & {class:"S"}=>({class:"S",source:"B3-R1-R4",version:jsonHash(a)});
  const prepared=accounts.map(a=>{
    const p=a.person,year=p.year;
    const scope=a.confirmed.trim()&&a.historyComplete&&a.contracts.every(c=>c.application!=="open"&&(c.application==="no"||c.requestedOn!==null&&/^\d{4}-\d{2}-\d{2}$/.test(c.requestedOn)))
      &&a.contracts.every(c=>c.start!==null&&c.start.slice(0,4)<=String(year)&&isAmount(c.ownCents));
    const history=accounts.filter(x=>x.person.personId===p.personId&&x.person.year<=year);
    const regime=regimeForPersonYear(year,a.historyComplete,[...history.flatMap(x=>x.regimeEvents),...history.flatMap(x=>x.contracts).filter(c=>c.start&&c.eligible===true&&c.start>="2027-01-01").map(c=>({date:c.start!,type:"new-contract" as const,confirmed:true}))]);
    const selection=scope?selectFundingContracts(a.contracts.map(c=>({...c,requestedOn:c.application==="yes"?c.requestedOn:null})),a.role==="indirect"?"indirect":"direct"):null;
    const ev=evidence(a);
    const contracts=selection?.selected.map(c=>({id:c.id,ownCents:c.ownCents!,eligibility:ev}))??[];
    const newRule=regime&&rule(year,regime);
    if(!newRule||!selection||a.role==="open")issues.push(open("B3_PERSON_YEAR_OPEN",p.personId+":"+year));
    const own=total(contracts.map(c=>c.ownCents));
    const oldRiester=p.oldRiester&&typeof p.oldRiester==="object"&&regime==="old"&&selection?{...p.oldRiester,eligibleOwnContributionCents:own}:p.oldRiester;
    const person:PersonYearInput={...p,oldRiester,ruleVersion:newRule??p.ruleVersion,
      situation:newRule&&selection&&a.role!=="open"&&a.role!=="indirect"?{value:a.role==="direct"?(regime==="new"?"direct_new":"direct_old"):"ineligible",evidence:ev}:null,
      contracts,contractScope:newRule&&selection?ev:null,allocations:[]};
    return {account:a,selection,regime,person};
  });
  // Coupled partner assessment is year-specific; direct/direct never forces a shared regime.
  for(const entry of prepared){
    const p=entry.person,a=entry.account;
    if(a.role!=="indirect"||!entry.selection||entry.regime!=="new"||!a.partnerConditions)continue;
    const partner=prepared.find(c=>c.person.personId===p.partnerPersonId&&c.person.year===p.year&&c.account.role==="direct"&&c.person.situation);
    if(!partner)continue;
    entry.person={...p,situation:{value:"indirect",evidence:evidence(a)}};
    if(partner.regime==="old"){
      // Confirmed legal exclusion, not a fictional positive indirect allowance.
      const B={class:"B" as const,source:"synthetischer §90 Abs.2 S.7 Prüfbeleg",version:jsonHash([a,partner.account])};
      entry.person={...entry.person,situation:{value:"indirect",evidence:B},partnerReview:{value:"old_direct_new_indirect_excluded",evidence:B}};
      partner.person={...partner.person,situation:{value:"direct_old",evidence:B}};
    }
  }
  const people=prepared.map(e=>e.person);
  const initial=calculatePersonalFunding(people,false,true);
  const allocated=people.map(p=>{
    const claims=initial.find(r=>r.personId===p.personId&&r.year===p.year)!.claims;
    const weights=p.situation?.value==="indirect"?p.contracts.map(()=>1):p.contracts.map(c=>c.ownCents);
    const allocations=claims.flatMap(c=>c.amount&&total(weights)?allocateCharge(c.amount.cents,weights).flatMap((cents,i)=>cents?[{component:c.key.component,childId:c.key.childId,contractId:p.contracts[i].id,cents,evidence:{class:c.amount!.evidence.class==="B"?"B" as const:"S" as const,source:"B3-§87",version:jsonHash([c.key,weights])}}]:[]):[]);
    return {...p,allocations};
  });
  const results=calculatePersonalFunding(allocated,false,true);
  const claims=results.flatMap(r=>r.claims);
  const register:FundingRegister={registerVersion:revision,claims,activeClaimVersions:claims.map(claimVersion),booked:[],hypothesis:null,claimIssues:[...issues,...results.flatMap(r=>r.issues)],opening:null,disjointSettlements:[]};
  const scope=stockFundingBinding(accounts,transfer,from);
  const validBookings:Booking[]=[];
  const ids=new Set<string>();
  const duplicateIds=new Set(bookings.filter((b,i)=>bookings.findIndex(x=>x.id===b.id)!==i).map(b=>b.id));
  const conflicted=new Set<string>();
  // A booking redirected after a verified complete transfer changes only the
  // payment recipient, never the annual contribution selection or entitlement.
  for(const claim of claims){
    const related=bookings.filter(b=>b.personId===claim.key.personId&&b.year===claim.key.year&&b.component===claim.key.component&&b.childId===claim.key.childId);
    for(const entry of related){
      if(entry.scope!==scope||!entry.reference.trim()||!entry.id||!monthValid(entry.month)||!isAmount(entry.cents)||entry.cents===0||ids.has(entry.id)||duplicateIds.has(entry.id)
        ||Number(entry.month.slice(0,4))<entry.year||entry.includedInOpening&&entry.month>from){conflicted.add(claimId(claim.key));continue;}
      const part=claim.parts.find(p=>p.contractId===entry.claimContract);
      if(!part||entry.receiver!==entry.claimContract&&!(transfer?.accepted===true&&entry.claimContract==="old"&&entry.receiver==="new"&&entry.month>=transfer.month)){
        conflicted.add(claimId(claim.key));continue;
      }
      // Recipient change is legal only for the whole still-unsettled allocated part.
      if(entry.receiver!==entry.claimContract){
        if(related.filter(b=>b.claimContract===part.contractId).length!==1||entry.cents!==part.cents){conflicted.add(claimId(claim.key));continue;}
        Object.assign(part,{contractId:entry.receiver,allocationVersion:jsonHash([part.allocationVersion,entry.reference,entry.receiver])});
      }
      const ev={class:"B" as const,source:"synthetischer Zulagenbuchungsbeleg",version:jsonHash(entry)};
      validBookings.push({id:entry.id,externalId:entry.id,kind:"grant",month:entry.month,cents:entry.cents,contractId:part.contractId,
        claim:claimId(claim.key),claimVersion:claimVersion(claim),partId:part.id,allocationId:part.allocationId,
        bookingVersion:ev.version,reverses:null,openingInclusion:entry.includedInOpening?scope:null,amountEvidence:ev});
      ids.add(entry.id);
    }
  }
  // Reject ambiguous bookings rather than creating duplicate cash flows.
  for(const claim of claims)for(const part of claim.parts){
    if(total(validBookings.filter(b=>b.claim===claimId(claim.key)&&b.partId===part.id).map(b=>b.cents))>part.cents)conflicted.add(claimId(claim.key));
  }
  const booked=validBookings.filter(b=>!conflicted.has(b.claim));
  const hypothesis:Hypothesis[]=claims.flatMap(claim=>{
    const account=accounts.find(a=>a.person.personId===claim.key.personId&&a.person.year===claim.key.year)!;
    const month=account.creditMonth;
    if(!month||!monthValid(month)||Number(month.slice(0,4))<claim.key.year||conflicted.has(claimId(claim.key)))return [];
    const existing=booked.filter(b=>b.claim===claimId(claim.key));
    return claim.parts.flatMap(part=>existing.some(b=>b.partId===part.id)?[]:[{id:jsonHash([revision,part.id,month]),kind:"grant" as const,month,cents:part.cents,contractId:part.contractId,
      amountEvidence:evidence(account),claim:claimId(claim.key),claimVersion:claimVersion(claim),partId:part.id,allocationId:part.allocationId,allocationVersion:part.allocationVersion,
      hypothesisVersion:revision,scheduleRevision:revision,confirmedBookingIds:existing.map(b=>b.id)}]);
  });
  const finalRegister:FundingRegister={...register,booked,opening:{id:scope,includedBookingIds:booked.filter(b=>b.openingInclusion).map(b=>b.id),composition:"known"},
    hypothesis:accounts.length?{version:revision,scheduleRevision:revision,firstYear:Math.min(...accounts.map(a=>a.person.year)),lastYear:Math.max(...accounts.map(a=>a.person.year)),events:hypothesis}:null,
    claimIssues:[...(register.claimIssues??[]),...[...conflicted].map(c=>open("B3_BOOKING_CONFLICT",c))]};
  const ledger=deriveFunding(finalRegister,{from,through,lastFundingYear:Number(through.slice(0,4))});
  return {register:finalRegister,claims,results,selection:prepared.map(e=>({personId:e.person.personId,year:e.person.year,regime:e.regime,selected:e.selection?.selected.map(c=>c.id)??null,excluded:e.selection?.excluded??[]})),
    later:ledger.outsideValuation.filter(e=>e.month>through),payments:ledger.perspectives.BEDINGT_KOMBINIERT.payments,scope,issues:ledger.perspectives.BEDINGT_KOMBINIERT.issues};
}
