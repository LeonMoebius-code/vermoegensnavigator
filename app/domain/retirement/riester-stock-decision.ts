import { jsonHash } from "../case/recovery-hash";
import type { StockWay } from "./riester-stock";

export const requirementAxes = ["person", "law", "contract", "time", "bank", "payout", "hard"] as const;
export type RequirementAxis = typeof requirementAxes[number];
export type U = "bestaetigt_durchfuehrbar" | "bedingt_zu_pruefen" | "ausgeschlossen" | "nicht_untersucht";
export type R = "aktuell_berechnet" | "bedingt_berechnet" | "nicht_berechenbar" | "veraltet";
export type D = "vorrangig_zu_pruefen" | "gleichrangige_optionen" | "nur_bedingte_pruefreihenfolge" | "keine_belastbare_priorisierung";
export type DecisionProof = { reference:string; checkedOn:string; scope:string; finding:"yes"|"no"; note:string };
export type Criterion = "cost"|"guarantee"|"lifetime"|"risk";
export type CriterionProof = { reference:string; checkedOn:string; scope:string; basis:string; value:number; note:string };
export type DecisionWay = {
  checks: Partial<Record<RequirementAxis,DecisionProof>>;
  unsupported: DecisionProof|null;
  criterion: CriterionProof|null;
  tradeoffs: DecisionProof|null;
  dependency: DecisionProof|null;
};
export type DecisionInput = {
  asOf:string; objective:string; distribution:string; risk:string;
  hard:string; preference:string; criterion:Criterion|null; hardCompared:boolean;
  scope:StockWay[]; scopeReason:string; ways:Partial<Record<StockWay,DecisionWay>>;
};
export const initialDecision = ():DecisionInput => ({asOf:"",objective:"",distribution:"",risk:"",hard:"",preference:"",criterion:null,hardCompared:false,
  scope:["1","2","3","4A","4B"],scopeReason:"",ways:{}});
export const emptyDecisionWay=():DecisionWay=>({checks:{},unsupported:null,criterion:null,tradeoffs:null,dependency:null});
const validDate=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date+"T00:00:00Z").toISOString().slice(0,10)===date;
const proofValid=(proof:DecisionProof|null|undefined,scope:string,asOf:string)=>Boolean(proof&&proof.scope===scope&&validDate(asOf)&&proof.checkedOn===asOf&&proof.reference.trim()&&proof.note.trim());
export function decisionScope(common:unknown,path:unknown,decision:DecisionInput) {
  const {ways:_ways,...auftrag}=decision;
  return jsonHash(["B3-E1-D4-v1",common,path,auftrag]);
}
export function assessStockWay(way:StockWay,scope:string,decision:DecisionInput|undefined,hardNegative:string[],necessaryOpen:string[]) {
  const proof=decision?.ways[way];
  const asOf=decision?.asOf??"";
  const valid=(p:DecisionProof|null|undefined)=>proofValid(p,scope,asOf);
  const checks=requirementAxes.map(axis=>({axis,proof:valid(proof?.checks[axis])?proof!.checks[axis]!:null}));
  const negative=checks.filter(c=>c.proof?.finding==="no").map(c=>c.proof!.note);
  if(hardNegative.length||negative.length)return {U:"ausgeschlossen" as U,reasons:[...hardNegative,...negative],checks};
  if(valid(proof?.unsupported)&&proof?.unsupported?.finding==="yes")
    return {U:"nicht_untersucht" as U,reasons:[proof.unsupported.note],checks};
  const missing=checks.filter(c=>c.proof?.finding!=="yes").map(c=>c.axis);
  const U:U=missing.length||necessaryOpen.length?"bedingt_zu_pruefen":"bestaetigt_durchfuehrbar";
  return {U,reasons:[...necessaryOpen,...(missing.length?["Offene Vollwegprüfung: "+missing.join(", ")]:[])],checks};
}
type DecisionResultWay={way:StockWay;U:U;scope:string; reasons:string[]; criterionComparable?:boolean};
export function decideStock(ways:readonly DecisionResultWay[],input:DecisionInput|undefined) {
  let D:D="keine_belastbare_priorisierung";
  let reason="Kein vollständiger belegter Vergleich der Kundenprioritäten und relevanten Wege.";
  const roles:Partial<Record<StockWay,string>>={};
  for(const w of ways)roles[w.way]=w.U==="ausgeschlossen"?"Für den konkreten Weg ausgeschlossen":w.U==="nicht_untersucht"?"Nicht fachlich untersucht":w.U==="bedingt_zu_pruefen"?"Bedingungen offen":"Weiter zu prüfen";
  const scope=input?.scope??ways.map(w=>w.way);
  const selected=ways.filter(w=>scope.includes(w.way));
  const verifiedScope=Boolean(input&&new Set(scope).size===scope.length&&selected.length===scope.length&&selected.length>=2
    &&(scope.length===ways.length||input.scopeReason.trim()));
  const confirmed=selected.filter(w=>w.U==="bestaetigt_durchfuehrbar");
  const valid=(w:DecisionResultWay,p:DecisionProof|null|undefined)=>proofValid(p,w.scope,input?.asOf??"")&&p?.finding==="yes";
  if(input&&verifiedScope&&input.criterion&&input.objective.trim()&&input.distribution.trim()&&input.risk.trim()&&input.preference.trim()
    &&selected.every(w=>w.U==="bestaetigt_durchfuehrbar"||w.U==="ausgeschlossen")&&confirmed.length>=2&&confirmed.every(w=>w.criterionComparable!==false)){
    const comparisons=confirmed.map(w=>({w,proof:input.ways[w.way]?.criterion,tradeoffs:input.ways[w.way]?.tradeoffs}));
    if(comparisons.every(({w,proof,tradeoffs})=>proof&&proof.scope===w.scope&&proof.checkedOn===input.asOf&&validDate(input.asOf)
      &&proof.reference.trim()&&proof.basis.trim()&&proof.note.trim()&&Number.isSafeInteger(proof.value)&&proof.value>=0&&valid(w,tradeoffs))
      &&comparisons.every(c=>c.proof!.basis===comparisons[0].proof!.basis)){
      const best=(input.criterion==="cost"||input.criterion==="risk"?Math.min:Math.max)(...comparisons.map(c=>c.proof!.value));
      const winners=comparisons.filter(c=>c.proof!.value===best);
      if(winners.length===comparisons.length){
        D="gleichrangige_optionen";reason="Die belegten, gleich abgegrenzten Prioritätskriterien unterscheiden die bestätigten Wege nicht.";
        for(const c of winners)roles[c.w.way]="Gleichrangig zu prüfen";
      }else if(winners.length===1&&input.hardCompared&&input.hard.trim()){
        D="vorrangig_zu_pruefen";reason="Belegter Vorteil auf dem ausdrücklich priorisierten Kriterium "+input.criterion+" ("+winners[0].proof!.note+"). Nur für den bezeichneten Vergleich.";
        roles[winners[0].w.way]="Vorrangige Prüfoption";
      }
    }
  }
  if(D==="keine_belastbare_priorisierung"&&input&&verifiedScope){
    const deps=selected.filter(w=>w.U==="bedingt_zu_pruefen"&&valid(w,input.ways[w.way]?.dependency));
    if(deps.length){
      D="nur_bedingte_pruefreihenfolge";
      reason=deps.map(w=>"Weg "+w.way+": "+input.ways[w.way]!.dependency!.note).join("; ")+". Nur Reihenfolge der Nachweise, kein Produktvorrang.";
    }
  }
  return {D,reason,roles,scope,scopeReason:input?.scopeReason??""};
}
