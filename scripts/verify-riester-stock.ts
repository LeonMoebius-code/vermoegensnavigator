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
