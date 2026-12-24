import { emptyDecisionWay,initialDecision,requirementAxes,type DecisionInput,type DecisionProof,type Criterion,type DecisionWay } from "../../domain/retirement/riester-stock-decision";
import type { StockWay } from "../../domain/retirement/riester-stock";
import { parseEuroCents } from "./direct-grant-adapter";
import { useState } from "react";
const labels={person:"Person und Berechtigung",law:"Regime, Vertragsauswahl und Rechtslage",contract:"Konkreter Tarif, Beitrag und Vertragsbedingungen",time:"Alle Alters-, Laufzeit- und Terminbedingungen",bank:"Konkret bezeichneter Vertriebsweg",payout:"Vertragsindividuelle Auszahlform und Rechte",hard:"Sämtliche harten Kundenanforderungen"};
const criteria:Record<Criterion,string>={cost:"Tatsächliche Kosten beider Phasen",guarantee:"Garantieleistung am selben Stichtag",lifetime:"Belegte lebenslange Leistung",risk:"Belegte Risikogrenze (niedriger ist günstiger)"};
export function StockDecisionContext({value,change}:{value?:DecisionInput;change:(v:DecisionInput)=>void}){
  const d=value??initialDecision(),set=(patch:Partial<DecisionInput>)=>change({...d,...patch});
  const field=(k:"objective"|"distribution"|"risk"|"hard"|"preference"|"scopeReason",title:string)=><label>{title}<input value={d[k]} onChange={e=>set({[k]:e.target.value})}/></label>;
  return <details className="panel retirement-help"><summary>Vergleichsauftrag und Kundenprioritäten</summary>
    <p>Nur synthetische Angaben, keine personenbezogenen Daten. Harte Bedingungen und verhandelbare Präferenzen ausdrücklich unterscheiden.</p>
    <div className="b3-field-grid"><label>Prüfdatum<input type="date" value={d.asOf} onChange={e=>set({asOf:e.target.value})}/></label>
    {field("objective","Vorsorgeziel")}{field("distribution","Bezeichneter Bank-/Vertriebsweg")}{field("risk","Risikotoleranz und Grenze")}{field("hard","Harte Anforderungen (oder ausdrücklich keine)")}{field("preference","Bestätigte Priorität und verhandelbare Wünsche")}
    <label>Entscheidendes vergleichbares Kriterium<select value={d.criterion??""} onChange={e=>set({criterion:e.target.value as Criterion||null})}><option value="">Offen</option>{Object.entries(criteria).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    </div><label className="retirement-checkbox"><input type="checkbox" checked={d.hardCompared} onChange={e=>set({hardCompared:e.target.checked})}/>Ausdrücklich harte Anforderung ist für die Vorrangprüfung maßgeblich und erfüllt</label>
    <p>Entscheidungsausschnitt (alle Wege bleiben sichtbar):</p>{(["1","2","3","4A","4B"] as StockWay[]).map(w=><label key={w} className="retirement-checkbox"><input type="checkbox" checked={d.scope.includes(w)} onChange={e=>set({scope:e.target.checked?[...d.scope,w]:d.scope.filter(x=>x!==w)})}/>Weg {w}</label>)}
    {d.scope.length!==5&&field("scopeReason","Begründung, warum die übrigen Wege für genau diese Aussage nicht relevant sind")}
  </details>;
}
export function StockDecisionEvidence({value,way,scope,change}:{value:DecisionInput;way:StockWay;scope:string;change:(d:DecisionInput)=>void}){
  const d=value.ways[way]??emptyDecisionWay();
  const set=(patch:Partial<DecisionWay>)=>change({...value,ways:{...value.ways,[way]:{...d,...patch}}});
  const [reference,setReference]=useState(""),[note,setNote]=useState(""),[finding,setFinding]=useState<"yes"|"no">("yes"),[axis,setAxis]=useState<typeof requirementAxes[number]|"unsupported"|"tradeoffs"|"dependency">("person");
  const [basis,setBasis]=useState(""),[number,setNumber]=useState("");
  const bound=(p:DecisionProof|undefined|null)=>p?.scope===scope&&p.checkedOn===value.asOf;
  const valid=Boolean(scope&&reference.trim()&&note.trim()&&value.asOf);
  const proof=():DecisionProof=>({scope,reference,note,checkedOn:value.asOf,finding});
  const cost=value.criterion==="cost";
  return <details className="retirement-help"><summary>Vollweg- und Entscheidungsnachweise</summary>
    <p>Jede Prüfung bezieht sich ausschließlich auf diesen vollständigen synthetischen Weg, den aktuellen Prüfstand und die konkret dokumentierten Voraussetzungen.</p>
    <div className="b3-field-grid"><label>Prüfgegenstand<select value={axis} onChange={e=>setAxis(e.target.value as typeof axis)}>{requirementAxes.map(k=><option key={k} value={k}>{labels[k]}</option>)}<option value="unsupported">Bewusst nicht untersuchte Sondermechanik</option><option value="tradeoffs">Alle entscheidungsrelevanten Gegenargumente und Folgen geklärt</option><option value="dependency">Objektive Abhängigkeit nächster Prüfhandlungen</option></select></label>
    <label>Ergebnis<select value={finding} onChange={e=>setFinding(e.target.value as typeof finding)}><option value="yes">Positiv belegt</option><option value="no">Negativ belegt</option></select></label>
    <label>Synthetische Belegkennung<input value={reference} onChange={e=>setReference(e.target.value)}/></label>
    <label>Konkreter Beleginhalt, Geltungsumfang und Grenzen<input value={note} onChange={e=>setNote(e.target.value)}/></label></div>
    <button disabled={!valid} onClick={()=>axis==="unsupported"||axis==="tradeoffs"||axis==="dependency"?set({[axis]:proof()}):set({checks:{...d.checks,[axis]:proof()}})}>Nachweis an aktuellen Weg binden</button>
    <ul>{requirementAxes.map(k=><li key={k}>{labels[k]}: {bound(d.checks[k])?(d.checks[k]!.finding==="yes"?"positiv":"negativ")+" · "+d.checks[k]!.reference:"offen"} {d.checks[k]&&<button type="button" onClick={()=>{const checks={...d.checks};delete checks[k];set({checks});}}>Entfernen</button>}</li>)}</ul>
    {(["unsupported","tradeoffs","dependency"] as const).map(k=>d[k]&&<p key={k}>{bound(d[k])?"Aktuell":"Veraltet"}: {d[k]!.note} <button type="button" onClick={()=>set({[k]:null})}>Entfernen</button></p>)}
    {value.criterion&&<><h4>{criteria[value.criterion]}</h4><p>{cost?"Nur belegte Gesamtgebühren der Anspar- UND Auszahlphase bei identischem Budget, Zeitraum und vergleichbarer Leistung, keine K1-Arbeitswerte oder Modellprognosen.":"Nur nachweislich vergleichbare tatsächliche Werte derselben Bezugsgröße, keine Simulationswerte."}</p>
    <label>Einheitlicher Bezeichner für Bezugsgröße, beide Phasen und Zeitraum<input value={basis} onChange={e=>setBasis(e.target.value)}/></label>
    <label>Belegter Vergleichswert {cost?"in Euro":"(einheitliche Einheit)"}<input value={number} onChange={e=>setNumber(e.target.value)}/></label>
    <button disabled={!valid||!basis.trim()||parseEuroCents(number)===null} onClick={()=>set({criterion:{scope,reference,checkedOn:value.asOf,note,basis,value:parseEuroCents(number)!}})}>Belegten Vergleichswert binden</button>
    {d.criterion&&<p>{d.criterion.scope===scope?"Aktuell":"Veraltet"}: {d.criterion.note} <button onClick={()=>set({criterion:null})}>Entfernen</button></p>}</>}
  </details>;
}
