import { test } from "node:test";
import assert from "node:assert/strict";
import { modelOriginPayments, OriginLedger, originCents } from "../app/domain/retirement/model-tax-origin";
import { euros } from "../app/domain/retirement/model-decimal";
import { calculateCurve, calculateStressPair, type CurveRequest, type SavingsInputs } from "../app/domain/retirement/premium-series";
import { scenarioPortfolio, scenarioReturns, STRESS_EVIDENCE } from "../app/domain/retirement/stress-profiles";
import type { Cashflow } from "../app/domain/retirement/premium-contract";

const S = {class:"S",source:"A2-savings-plan",version:"model-test"} as const;
const B = {class:"B",source:"Beleg",version:"model-test"} as const;
const own = (id:string, month:string, cents:number, amountEvidence:Cashflow["amountEvidence"]=S): Cashflow =>
  ({id,month,cents,kind:"special",contractId:null,amountEvidence});
const timeline = {valuationStart:"2027-01",valuationEnd:"2027-12",contributions:{kind:"regular" as const,first:"2027-01",last:"2027-12"},
  finalFundingYear:null,payoutStart:{month:"2028-01",evidence:"S" as const,version:"model-test"}};
const inputs: SavingsInputs = {caseId:"case",openingCents:100000,openingVersion:"o",timeline,profiles:[],funding:null,
  own:[own("first","2027-01",120000),own("last","2027-12",120000)],
  modelTaxYears:[{year:2027,own:240000,status:"direct",eligibleModel:true}]};
const request:CurveRequest = {id:"test",scenarioVersion:"test",returnEvidence:S,perspective:"OHNE_ZULAGEN",valueBasis:"nominal",
  contractId:null,model:{mode:"NEUTRAL",annualBps:0}};

test("AVD-NUTZUNG: tax origins conserve cents and do not infer the opening balance",()=>{
  const result=calculateCurve(inputs,request,null,null);
  assert.equal(result.status,"computed");
  assert.deepEqual(result.value.rows.at(-1)?.modelOrigin,{funded:180000,unfunded:60000,unknown:100000});
  const changed=calculateCurve({...inputs,modelTaxYears:[{year:2027,own:240000,status:"ineligible",eligibleModel:true}]},request,null,null);
  assert.equal(changed.status,"computed");
  assert.deepEqual(changed.value.rows.at(-1)?.modelOrigin,{funded:0,unfunded:240000,unknown:100000});
  const unknown=calculateCurve({...inputs,own:[own("first","2027-01",120000,B),own("last","2027-12",120000)]},request,null,null);
  assert.equal(unknown.status,"computed");
  assert.deepEqual(unknown.value.rows.at(-1)?.modelOrigin,{funded:0,unfunded:0,unknown:340000});
});
test("AVD-NUTZUNG: crisis loss hits only exposed assets and actual payment dates; original totals unchanged",()=>{
  const {profile}=scenarioPortfolio({kind:"equity"},"2027-01");
  const pair=calculateStressPair(inputs,{...request,model:{mode:"SCENARIO_PORTFOLIO",profile,product:null,
    returns:scenarioReturns(null,0,0),stress:{id:"crash",month:"2027-12",lossBps:4000,evidence:STRESS_EVIDENCE}}},null,null);
  assert.equal(pair.stress.status,"computed");
  assert.deepEqual(pair.stress.value.rows.at(-1)?.modelOrigin,{funded:144000,unfunded:48000,unknown:60000});
  assert.deepEqual(pair.stress.value.specifiedEnd,{status:"computed",cents:252000});
  assert.equal(pair.base.status,"computed");
  assert.deepEqual(pair.base.value.rows.at(-1)?.modelOrigin,{funded:180000,unfunded:60000,unknown:100000});
});
test("AVD-NUTZUNG: reallocations conserve sources, reversals never create negative funded balances",()=>{
  const payment=own("x","2027-01",240000);
  const mapped=modelOriginPayments([payment],inputs.modelTaxYears!,"OHNE_ZULAGEN");
  const ledger=new OriginLedger([euros(100000),0n],mapped);
  ledger.payment(payment,[euros(100000),0n],[euros(220000),euros(120000)]);
  ledger.rebalance([0n,euros(340000)]);
  ledger.resize([0n,euros(170000)]);
  assert.deepEqual(originCents(ledger.total(),"2027-01",v=>v),{funded:90000,unfunded:30000,unknown:50000});
  ledger.payment({...payment,kind:"grant",cents:-100000},[0n,euros(170000)],[0n,euros(70000)]);
  assert.deepEqual(originCents(ledger.total(),"2027-01",v=>v),{funded:0,unfunded:0,unknown:70000});
});
