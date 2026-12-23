import { test } from "node:test";
import assert from "node:assert/strict";
import { availableOldNewPerson, compareStock, modelEvidence, proportionalPersonFunding, regimeForPersonYear, selectFundingContracts, separateStockFees, splitBudget, stockWays, transferAmounts, commonPayoutNet, type StockPathInputs, type StockComparisonInput } from "../app/domain/retirement/riester-stock";
import { effectiveGuaranteeCapital } from "../app/presentation/retirement/payout-basis";
import { calculateDynamicPayout } from "../app/domain/retirement/product-payout";
import { parseGermanMoney, parseGermanDate } from "../app/domain/retirement/riester-pdf-fields";
import type { PayoutEvent } from "../app/domain/retirement/payout-net";
const B={class:"B",source:"synthetic",version:"b3-v1"} as const;
const S=modelEvidence("b3-v1");
const budget=[{id:"a",month:"2027-01",cents:10000},{id:"b",month:"2027-02",cents:110000}];
test("B3-S03/S07: identical dated budget, split paths and no duplicate contributions",()=>{
  for(const way of stockWays){
    const events=splitBudget(way,budget,5000);
    assert.deepEqual(events.map(e=>e.old+e.new),[10000,110000]);
    assert.deepEqual(events.map(e=>e.month),["2027-01","2027-02"]);
    const old=events.reduce((a,e)=>a+e.old,0);
    assert.equal(old,way==="1"||way==="2"?120000:way==="4B"?60000:0);
  }
  assert.throws(()=>splitBudget("4B",[budget[0],budget[0]],5000));
});
test("B3-S03: statutory proportional allocation from one person/year claim",()=>{
  const person=availableOldNewPerson({personId:"P",year:2027,regime:"new",evidence:S,
    children:[{id:"K",benefit:{value:"yes",evidence:S},assignedPerson:{value:"P",evidence:S},supersedesPerson:null}],childScope:S,oldRiester:null});
  const result=proportionalPersonFunding({...person,contracts:[{id:"old",ownCents:60000,eligibility:S},{id:"new",ownCents:60000,eligibility:S}],bonus:{beforeAgeLimit:{value:"no",evidence:B},priorReceipt:null}});
  assert.equal(result.totalCents,69000);
  assert.deepEqual(result.claims.filter(c=>c.amount&&c.amount.cents>0).map(c=>c.parts.map(p=>p.cents)),[[19500,19500],[15000,15000]]);
});
test("B3-S01/S04: person-year regime and priority/third-new-contract distinctions",()=>{
  const events=[{date:"2027-07-01",type:"irrevocable-election" as const,confirmed:true}];
  assert.equal(regimeForPersonYear(2026,true,events),"old");assert.equal(regimeForPersonYear(2027,true,events),"new");assert.equal(regimeForPersonYear(2028,true,events),"new");
  assert.equal(regimeForPersonYear(2027,false,[]),null);
  const contracts=[{id:"old",start:"2012-01-01",eligible:true,ownCents:7000,requestedOn:"2027-01-01"},
    {id:"first",start:"2027-01-01",eligible:true,ownCents:6000,requestedOn:"2027-02-01"},
    {id:"second",start:"2027-02-01",eligible:true,ownCents:5000,requestedOn:"2027-03-01"},
    {id:"third",start:"2027-03-01",eligible:true,ownCents:9000,requestedOn:"2027-04-01"}];
  assert.deepEqual(selectFundingContracts(contracts,"direct")?.selected.map(c=>c.id),["old","first"]);
  assert.deepEqual(selectFundingContracts(contracts,"direct")?.excluded,["third"]);
  assert.deepEqual(selectFundingContracts(contracts,"indirect")?.selected.map(c=>c.id),["old"]);
});
test("B3-S07/HU05: transfer fee once, distinct objects, ambiguity not zero",()=>{
  const transfer={month:"2027-01",valueCents:8000000,sourceFeeCents:10000,destinationFeeCents:0,netValue:false,accepted:true};
  assert.deepEqual(transferAmounts(transfer),{out:8000000,in:7990000});
  assert.deepEqual(transferAmounts({...transfer,sourceFeeCents:null}),{out:8000000,in:null});
  const fee={id:"fee",object:"depot",month:"2027-01",cents:10000,included:false,contract:"old" as const};
  const fees=separateStockFees([fee,{...fee,contract:"new"},{...fee,id:"fee2",object:"other"},{...fee,id:"included",object:"already",included:true},{...fee,id:"unknown",object:null}]);
  assert.equal(fees.open,true); assert.equal(fees.fees.length,2);
});
test("B3-HU01/HU02/HU03: 205 payments, separately identifiable guarantee top-up",()=>{
  const guarantee=effectiveGuaranteeCapital(8000000,10000000,false);
  assert.deepEqual(guarantee,{capital:10000000,addition:2000000,conflict:false});
  assert.equal(effectiveGuaranteeCapital(8000000,10000000,true).conflict,true);
  const start="2072-11",end="2089-12";
  const result=calculateDynamicPayout(41000000,start,end,0,0,[],{interval:12});
  assert.equal(result.rows.length,205);assert.equal(result.rows[0].paidCents,200000);assert.equal(result.rows.at(-1)?.month,"2089-11");
  assert.equal(calculateDynamicPayout(guarantee.capital!,start,end,0,0,[],{interval:36}).rows[0].paidCents,48780);
});
test("B3-S10: two taxable tranches, one annual tariff and same-month KV/PV ceiling",()=>{
  const event=(month:string,grossCents:number):PayoutEvent=>({id:month,month,kind:"regular",grossCents,fundedCents:grossCents,unfundedCents:0,unfundedValueCents:null,method:"difference",final:false});
  const basis={contributionCents:null,holding:null,annuityAge:null};
  const year=Array.from({length:12},(_,i)=>event("2035-"+String(i+1).padStart(2,"0"),50000));
  const result=commonPayoutNet([{id:"old",events:year,basis},{id:"new",events:year,basis}],{kind:"tariff",assessment:"single",otherIncomeCents:2000000,remainingAllowanceCents:0,additionalDeductionsCents:0,solidarity:"none",churchBps:0},{kind:"private"});
  assert.equal(result[0].taxableCents,1200000);assert.equal(result[0].regularTaxCents,321700);
  const contributions=commonPayoutNet([{id:"old",events:[event("2035-01",8000)],basis},{id:"new",events:[event("2035-01",8000)],basis}],{kind:"quick",effectiveBps:0},{kind:"voluntary",ceilingCents:580000,existingCents:570000,minimumCents:100000,relevantBps:10000,healthBps:1750,careBps:250});
  assert.equal(contributions[0].rows.reduce((sum,r)=>sum+(r.contribution??0),0),2000);
});
test("B3-I03: no fallback to zero on malformed money/date",()=>{
  assert.equal(parseGermanMoney("24.680,75 EUR"),"2468075");assert.equal(parseGermanMoney("24,680.75 EUR"),null);
  assert.equal(parseGermanMoney("offen"),null);assert.equal(parseGermanDate("29.02.2027"),null);assert.equal(parseGermanDate("29.02.2028"),"2028-02-29");
});
const paths:StockPathInputs[]=stockWays.map(way=>({way,product:way==="3"||way==="4A"||way==="4B"?"basis":null,oldShareBps:5000,oldNetBps:0,newGrossBps:0,newStart:"2027-01",
  transfer:way==="3"?{month:"2027-01",valueCents:8000000,sourceFeeCents:0,destinationFeeCents:0,netValue:false,accepted:true}:null,exclusion:"none",exclusionConfirmed:true,fees:[],oldCostsKnown:true,newCostsKnown:false,paidUpTermsKnown:true,regime:way==="1"?"old":"new",newRegimeConfirmed:true,
  oldPayout:{form:"plan",endExclusive:"2062-02",annualBps:0,factorCents:null},newPayout:{form:"plan",endExclusive:"2062-02",annualBps:0,factorCents:null},oldGuarantee:null,oldGuaranteeMonth:null,oldGuaranteeAfterPaidUp:null,hardLifetime:false,bankAvailable:true,oldPayoutConfirmed:true}));
test("B3-P01: productive model adapter keeps all five separate and known old components",()=>{
  const input:StockComparisonInput={caseId:"synthetic-case",provider:"Union Investment",oldProduct:"UniProfiRente Select",oldOpening:{value:8000000,evidence:B},valuationStart:"2027-01",payoutStart:"2042-01",birthMonth:"1977-01",budget,person:null,oldFunding:null,grantMonth:null,paths,tax:{kind:"quick",effectiveBps:null},insurance:{kind:"open"}};
  const result=compareStock(input);assert.equal(result.paths.length,5);assert.equal(result.D,"keine_belastbare_priorisierung");
  const values=result.paths.map(p=>{assert("oldBalance" in p,p.reasons.join("; "));return p;});
  assert.equal(values[0].oldBalance,8120000);assert.equal(values[1].oldBalance,8120000);
  assert.equal(values[2].oldBalance,0);assert.equal(values[3].oldBalance,8000000);assert.equal(values[4].oldBalance,8060000);
  assert(values[2].newBalance!==null);assert(values[3].newBalance!==null);assert(values[4].newBalance!==null);
  assert.deepEqual(values.map(p=>p.ownOld+p.ownNew),Array(5).fill(120000));
});

import { annualStockFunding, stockFundingBinding, type StockFundingAccount, type StockGrantBooking } from "../app/domain/retirement/riester-stock-funding";
import { assessStockWay, decideStock, initialDecision, requirementAxes, type DecisionInput, type DecisionProof } from "../app/domain/retirement/riester-stock-decision";
import { attributeStockTranches } from "../app/domain/retirement/riester-stock";
import { taxPayoutEvents } from "../app/domain/retirement/payout-net";
function account(personId:string,role:StockFundingAccount["role"],year:number,contracts:StockFundingAccount["contracts"],partner:string|null=null):StockFundingAccount {
  return {person:{...availableOldNewPerson({personId,year,regime:"new",evidence:S,children:[],childScope:B,oldRiester:null}),
    partnerPersonId:partner,bonus:{beforeAgeLimit:{value:"no",evidence:B},priorReceipt:null}},role,historyComplete:true,regimeEvents:[],
    contracts,creditMonth:"2028-06",confirmed:"synthetic person/year proof",partnerConditions:true};
}
const contract=(id:string,start:string,ownCents:number,requestedOn:string):StockFundingAccount["contracts"][number]=>({id,start,ownCents,eligible:true,application:"yes",requestedOn});
test("B3-S01–04 actual annual account adapter: lawful applications, third contract, partner exclusion and coupled new regime",()=>{
  const direct=account("P","direct",2027,[contract("old","2015-01-01",40000,"2027-02-01"),contract("new","2027-01-01",60000,"2027-02-02"),contract("second","2027-02-01",80000,"2027-02-03"),contract("third","2027-03-01",90000,"2027-03-02")]);
  const indirect=account("Q","indirect",2027,[contract("q-first","2027-01-01",12000,"2027-02-01"),contract("q-second","2027-01-02",30000,"2027-02-02")],"P");
  const result=annualStockFunding([direct,indirect],[],null,"2027-01","2028-12","r1");
  assert.deepEqual(result.selection[0].selected,["second","new"]);assert.deepEqual(result.selection[0].excluded,["third"]);
  assert.deepEqual(result.selection[1].selected,["q-first"]);
  assert.equal(result.results[0].totalCents,44000);assert.equal(result.results[1].totalCents,17500);
  assert.deepEqual(result.results[0].claims[0].parts.map(p=>p.cents),[25142,18858]);
  const old=account("P","direct",2027,[contract("old","2015-01-01",120000,"2027-02-01")]);
  const excluded=annualStockFunding([old,indirect],[],null,"2027-01","2028-12","r2");
  assert.equal(excluded.results[1].totalCents,0);
  const own=account("P","direct",2027,[contract("old","2015-01-01",6000,"2027-02-01"),contract("new","2027-01-01",5999,"2027-02-02")]);
  assert.equal(annualStockFunding([own],[],null,"2027-01","2028-12","r3").results[0].totalCents,0);
});
test("B3-HU04: actual late grant in recipient exactly once, included opening explicit, no synthetic double credit",()=>{
  const p=account("P","direct",2027,[contract("old","2015-01-01",180000,"2027-02-01")]);p.regimeEvents=[{date:"2027-01-01",type:"irrevocable-election",confirmed:true}];
  const transfer={accepted:true,month:"2027-12"};
  const scope=stockFundingBinding([p],transfer,"2027-01");
  const b:StockGrantBooking={id:"credit",personId:"P",year:2027,component:"base",childId:null,claimContract:"old",receiver:"new",month:"2028-06",cents:54000,reference:"synthetic receipt",includedInOpening:false,scope};
  const r=annualStockFunding([p],[b],transfer,"2027-01","2027-12","r1");
  assert.equal(r.payments.length,0);assert.equal(r.later.length,1);assert.equal(r.later[0].contractId,"new");assert.equal(r.later[0].cents,54000);assert.equal(r.later[0].amountEvidence.class,"B");
  const complete=annualStockFunding([p],[b],transfer,"2027-01","2028-12","r2");
  assert.equal(complete.payments.length,1);assert.equal(complete.payments[0].cents,54000);
  const stale=annualStockFunding([p],[{...b,scope:"stale"}],transfer,"2027-01","2028-12","r3");
  assert.equal(stale.payments.length,0);assert(stale.issues.some(i=>i.reason==="B3_BOOKING_CONFLICT"));
});
test("B3-S08/P09: original and transferred tax holding periods and contribution bases differ at same payout",()=>{
  // Synthetic independent equivalent to the statutory legacy example: 30,000 total, distinct 20,000 / 2,900 basis.
  const plan=calculateDynamicPayout(3000000,"2022-10","2022-11",0,0,[],{interval:12});
  const tranches=attributeStockTranches(3000000,"2022-10",{rate:3000000,plan,annuity:null,selective:null},[
    {id:"old",funded:0,unfunded:2620000,unknown:0,contributionCents:2000000,holding:{taxStart:"2008-01-15",birth:"1961-01-01",context:"verified-legacy"}},
    {id:"transfer",funded:0,unfunded:380000,unknown:0,contributionCents:290000,holding:{taxStart:"2011-01-15",birth:"1961-01-01",context:"verified-legacy"}}
  ],61);
  const taxed=tranches.flatMap(t=>taxPayoutEvents(t.events,t.basis));
  assert.deepEqual(taxed.map(e=>e.taxableCents),[310000,90000]);
  assert.equal(commonPayoutNet(tranches,{kind:"quick",effectiveBps:1000},{kind:"private"})[0].taxableCents,400000);
  const unknown=taxPayoutEvents(tranches[1].events,{...tranches[1].basis,contributionCents:null});
  assert.equal(unknown[0].taxableCents,null);assert.equal(taxed[0].taxableCents,310000);
});
test("E1: U/R/D independently scoped; confirmed, excluded, not investigated, tied, priority, conditional order and stale proofs",()=>{
  const d:DecisionInput={...initialDecision(),asOf:"2027-01-01",objective:"retirement",distribution:"synthetic bank",risk:"verified",hard:"documented",preference:"actual costs",criterion:"cost",hardCompared:true,scope:["1","3"],scopeReason:"other ways not relevant to the specific comparison"};
  const proof=(scope:string,note="synthetic requirement",finding:"yes"|"no"="yes"):DecisionProof=>({scope,reference:"synthetic source",checkedOn:d.asOf,note,finding});
  for(const w of ["1","3"] as const)d.ways[w]={checks:Object.fromEntries(requirementAxes.map(k=>[k,proof(w)])),unsupported:null,dependency:null,tradeoffs:proof(w),criterion:{scope:w,reference:"synthetic K2 both phases",checkedOn:d.asOf,basis:"identical 20-year full phases",value:100000,note:"200 euro savings"}};
  const a=assessStockWay("1","1",d,[],[]),b=assessStockWay("3","3",d,[],[]);
  assert.equal(a.U,"bestaetigt_durchfuehrbar");assert.equal(b.U,"bestaetigt_durchfuehrbar");
  const candidates=[{way:"1" as const,scope:"1",...a},{way:"3" as const,scope:"3",...b}];
  assert.equal(decideStock(candidates,d).D,"gleichrangige_optionen");
  d.ways["3"]!.criterion!.value=120000;
  assert.equal(decideStock(candidates,d).D,"vorrangig_zu_pruefen");
  assert.equal(decideStock(candidates,d).roles["1"],"Vorrangige Prüfoption");
  assert.equal(assessStockWay("3","other",d,[],[]).U,"bedingt_zu_pruefen");
  assert.equal(assessStockWay("3","3",d,["negative"],[]).U,"ausgeschlossen");
  d.ways["3"]!.unsupported=proof("3","unsupported special model");
  assert.equal(assessStockWay("3","3",d,[],[]).U,"nicht_untersucht");
  d.ways["3"]!.unsupported=null;d.ways["3"]!.dependency=proof("3","Request transfer value before tariff costs");
  assert.equal(decideStock([candidates[0],{...candidates[1],U:"bedingt_zu_pruefen"}],d).D,"nur_bedingte_pruefreihenfolge");
});

test("B3-HU04: a documented late funded plan credit changes only the payment month, never initial capital",()=>{
  const plan=calculateDynamicPayout(100000,"2028-01","2028-03",0,0,[],{interval:12,credits:[{id:"synthetic-late",month:"2028-02",cents:54000}]});
  assert.equal(plan.capitalCents,100000);assert.equal(plan.rows[0].paidCents,50000);assert.equal(plan.rows[1].paidCents,104000);
  const tranches=attributeStockTranches(100000,"2028-01",{rate:50000,plan,annuity:null,selective:null},[{id:"original",funded:0,unfunded:0,unknown:100000,contributionCents:null,holding:null}],65);
  assert.equal(tranches[0].events.reduce((a,e)=>a+e.grossCents,0),100000);
  assert.equal(tranches[1].events.length,1);assert.equal(tranches[1].events[0].fundedCents,54000);assert.equal(tranches[1].events[0].month,"2028-02");
});
import { stockDecisionScope } from "../app/domain/retirement/riester-stock";
test("B3 E1-F12: actual complete scoped fee records enable decision, K1 or stale proof alone never does",()=>{
  const d:DecisionInput={...initialDecision(),asOf:"2027-01-01",objective:"synthetic retirement",distribution:"synthetic bank",risk:"verified",hard:"documented",preference:"actual costs",criterion:"cost",hardCompared:true,scope:["1","2"],scopeReason:"isolated costs of continued contract"};
  const input:StockComparisonInput={caseId:"synthetic-case",provider:"synthetic",oldProduct:"synthetic",oldOpening:{value:8000000,evidence:B},valuationStart:"2027-01",payoutStart:"2042-01",birthMonth:"1977-01",budget,person:null,oldFunding:null,grantMonth:null,paths:paths.map(p=>({...p,fees:p.way==="1"||p.way==="2"?[{id:"saving",object:"saving",month:"2027-01",cents:5000,included:true,contract:"old"},{id:"payout",object:"payout",month:"2042-01",cents:p.way==="1"?5000:25000,included:true,contract:"old"}]:[] })),decision:d,tax:{kind:"quick",effectiveBps:null},insurance:{kind:"open"}};
  for(const w of ["1","2"] as const){
    const path=input.paths.find(p=>p.way===w)!;const scope=stockDecisionScope(input,path);
    const proof:DecisionProof={scope,reference:"synthetic full way",checkedOn:d.asOf,note:"complete matched condition",finding:"yes"};
    d.ways[w]={checks:Object.fromEntries(requirementAxes.map(k=>[k,proof])),unsupported:null,dependency:null,tradeoffs:proof,criterion:{scope,reference:"synthetic complete phase fees",checkedOn:d.asOf,basis:"identical horizon and benefits",value:w==="1"?10000:30000,note:"verified fees"}};
  }
  const r=compareStock(input);
  assert.equal(r.paths[0].U,"bestaetigt_durchfuehrbar");assert.equal(r.paths[1].U,"bestaetigt_durchfuehrbar");assert.equal(r.D,"vorrangig_zu_pruefen");
  const changed=compareStock({...input,paths:input.paths.map(p=>p.way==="2"?{...p,oldCostsKnown:false}:p)});
  assert.equal(changed.D,"keine_belastbare_priorisierung");assert.equal(changed.paths[1].U,"bedingt_zu_pruefen");
});
