import { useState } from "react";
import { jsonHash } from "../../domain/case/recovery-hash";
import { availableOldNewPerson } from "../../domain/retirement/riester-stock";
import type { PersonYearInput } from "../../domain/retirement/premium-entitlement";
import type { StockFundingAccount, StockGrantBooking, FundingContract } from "../../domain/retirement/riester-stock-funding";
import type { OldRiesterGrantInput } from "../../domain/retirement/old-riester-grant-contract";
import { oldRuleId } from "./old-riester-adapter";
import { euro,parseEuroCents } from "./direct-grant-adapter";
const ev={class:"S",source:"synthetische B3-Jahresannahme",version:"b3-account-v1"} as const;
const B={...ev,class:"B" as const};
const choices=[["open","Offen"],["direct","Unmittelbar"],["indirect","Mittelbar"],["ineligible","Nicht berechtigt"]] as const;
const boolOptions=[["","Offen"],["yes","Ja"],["no","Nein"]] as const;
const bool=(s:string)=>s==="yes"?true:s==="no"?false:null;
const display=(n:number|null)=>n===null?"":String(n/100).replace(".",",");
const selects=(list:readonly (readonly [string,string])[])=>list.map(([v,l])=><option key={v} value={v}>{l}</option>);
type Props={caseId:string;year:number;initialPerson:PersonYearInput|null;accounts:StockFundingAccount[];bookings:StockGrantBooking[];
  added:boolean;oldStart:string;newStart:string;scope:string|null;planCreditScope:string;
  result:{selection:{personId:string;year:number;regime:string|null;selected:string[]|null;excluded:string[]}[];results:{personId:string;year:number;totalCents:number|null;claims:{key:{component:string;childId:string|null};amount:{cents:number}|null;parts:readonly {contractId:string;cents:number}[]}[]}[];payments:readonly {id:string;month:string;contractId:string|null;cents:number;amountEvidence:{class:string}}[];issues:readonly {reason:string;path:string}[]}|null;
  change:(accounts:StockFundingAccount[],bookings:StockGrantBooking[])=>void};
const newContract=(id:string,start:string):FundingContract=>({id,start:start||null,ownCents:0,eligible:null,requestedOn:null,application:"open"});
export function StockFundingPanel({caseId,year,initialPerson,accounts,bookings,added,oldStart,newStart,scope,planCreditScope,result,change}:Props){
  const [ref,setRef]=useState("");
  const [booking,setBooking]=useState({personId:caseId,year:String(year),component:"base" as StockGrantBooking["component"],childId:"",claimContract:"old",receiver:"old",month:"",amount:"",includedInOpening:false});
  const [creditPlan,setCreditPlan]=useState(false);
  const put=(i:number,patch:Partial<StockFundingAccount>,confirm=false)=>change(accounts.map((a,j)=>j===i?{...a,...patch,...(confirm?{}:{confirmed:""})}:a),bookings);
  const add=()=>{
    if(accounts.length>=36)return;
    const person=initialPerson??availableOldNewPerson({personId:caseId,year,regime:"new",evidence:ev,children:[],childScope:null,oldRiester:null});
    const same=accounts.some(a=>a.person.personId===caseId&&a.person.year===year);
    const p=same?{...person,personId:"partner",partnerPersonId:caseId,children:[],childScope:null,oldRiester:null}:person;
    change([...accounts,{person:{...p,contracts:[],allocations:[]},role:"open",historyComplete:false,regimeEvents:[],confirmed:"",partnerConditions:false,creditMonth:null,
      contracts:same?[newContract("partner-contract-"+crypto.randomUUID(),"")]:[newContract("old",oldStart),...(added?[newContract("new",newStart)]:[])]}],bookings);
  };
  return <details className="retirement-help"><summary>Personenjahre, Vertragsauswahl und Zulagenbuchungen</summary>
    <p>Die datierten Eigenzahlungen aus der gemeinsamen Grundlage werden für Alt/Neu automatisch hinzugerechnet. Weitere Verträge und Partnerbeiträge beeinflussen die Förderung, sind aber keine zusätzlichen Einzahlungen in diese beiden Kapitalmodelle. Je Person/Jahr genau ein Förderkonto. Nur freigegebene Rechtsstände 2026–2028; spätere Jahre bleiben offen.</p>
    {accounts.map((a,i)=>{
      const p=a.person,person=(patch:Partial<PersonYearInput>)=>put(i,{person:{...p,...patch}}),
      contract=(j:number,patch:Partial<FundingContract>)=>put(i,{contracts:a.contracts.map((c,k)=>k===j?{...c,...patch}:c)});
      const source=p.oldRiester as OldRiesterGrantInput|null;
      const selection=result?.selection.find(s=>s.personId===p.personId&&s.year===p.year);
      const output=result?.results.find(s=>s.personId===p.personId&&s.year===p.year);
      return <section className="panel" key={i}>
        <h4>Förderkonto {i+1}</h4>
        <div className="b3-field-grid">
          <label>Person<select value={p.personId} onChange={e=>put(i,{person:{...p,personId:e.target.value,children:[],childScope:null,oldRiester:null},contracts:[]})}>{selects([[caseId,"Vertragsinhaber"],["partner","Partner"]])}</select></label>
          <label>Beitragsjahr<select value={p.year} onChange={e=>person({year:Number(e.target.value),childScope:null,children:[],oldRiester:null,ruleVersion:e.target.value==="2026"?"alt-2026-checked-20261028":e.target.value==="2027"?"estg-2027-v1":"estg-2028-v1"})}>{selects([["2026","2026"],["2027","2027"],["2028","2028"]])}</select></label>
          <label>Berechtigungsart<select value={a.role} onChange={e=>put(i,{role:e.target.value as StockFundingAccount["role"]})}>{selects(choices)}</select></label>
          <label>Gekoppelter unmittelbar berechtigter Partner<select value={p.partnerPersonId??""} onChange={e=>person({partnerPersonId:e.target.value||null})}>{selects([["","Offen / nicht relevant"],[caseId,"Vertragsinhaber"],["partner","Partner"]])}</select></label>
          <label>Modell-Gutschrift im Beitrags- oder Folgejahr<input type="month" value={a.creditMonth??""} onChange={e=>put(i,{creditMonth:e.target.value||null})}/></label>
        </div>
        <label className="retirement-checkbox"><input type="checkbox" checked={a.partnerConditions} onChange={e=>put(i,{partnerConditions:e.target.checked})}/>Bei mittelbarer Förderung sind alle persönlichen Ehe-/Wohnsitz-/Vertragsbedingungen dieses Jahres geprüft</label>
        <label className="retirement-checkbox"><input type="checkbox" checked={a.historyComplete} onChange={e=>put(i,{historyComplete:e.target.checked})}/>Vollständige Vertrags- und Wechselhistorie bis zum Beitragsjahr geprüft</label>
        {a.regimeEvents.map((e,j)=><div className="b3-field-grid" key={j}><label>Datum wirksamer Erklärung / Neuabschluss<input type="date" value={e.date} onChange={x=>put(i,{regimeEvents:a.regimeEvents.map((v,k)=>k===j?{...v,date:x.target.value,confirmed:false}:v)})}/></label><label>Regimeereignis<select value={e.type} onChange={x=>put(i,{regimeEvents:a.regimeEvents.map((v,k)=>k===j?{...v,type:x.target.value as typeof e.type,confirmed:false}:v)})}>{selects([["irrevocable-election","Unwiderrufliche Erklärung"],["new-contract","Wirksamer Neuvertrag"]])}</select></label><label className="retirement-checkbox"><input type="checkbox" checked={e.confirmed} onChange={x=>put(i,{regimeEvents:a.regimeEvents.map((v,k)=>k===j?{...v,confirmed:x.target.checked}:v)})}/>Ereignis bestätigt</label><button onClick={()=>put(i,{regimeEvents:a.regimeEvents.filter((_,k)=>k!==j)})}>Entfernen</button></div>)}
        <button onClick={()=>put(i,{regimeEvents:[...a.regimeEvents,{date:"",type:"irrevocable-election",confirmed:false}]})}>Regimeereignis ergänzen</button>
        <h4>Verträge und Anträge</h4>
        {a.contracts.map((c,j)=><div className="b3-field-grid" key={j}>
          <label>Vertragszuordnung<select value={c.id==="old"||c.id==="new"?c.id:"other"} onChange={e=>contract(j,{id:e.target.value==="other"?"other-"+crypto.randomUUID():e.target.value})}>{selects([["other","Weiterer eigenständiger Vertrag"],...(p.personId===caseId?[["old","Betrachteter Altvertrag"],...(added?[["new","Betrachteter Neuvertrag"]]:[])]:[])] as [string,string][])}</select></label>
          <label>Vertragsbeginn<input type="date" value={c.start??""} onChange={e=>contract(j,{start:e.target.value||null})}/></label>
          <label>Förderfähiger Vertragskontext<select value={c.eligible===null?"":c.eligible?"yes":"no"} onChange={e=>contract(j,{eligible:bool(e.target.value)})}>{selects(boolOptions)}</select></label>
          <label>{c.id==="old"||c.id==="new"?"Weitere, nicht im gemeinsamen Modell enthaltene Jahresbeiträge (Euro)":"Förderfähige Jahresbeiträge in Euro"}<input value={display(c.ownCents)} onChange={e=>contract(j,{ownCents:parseEuroCents(e.target.value)})}/></label>
          <label>Zulageantrag<select value={c.application} onChange={e=>contract(j,{application:e.target.value as FundingContract["application"],requestedOn:null})}>{selects([["open","Unklar"],["yes","Beantragt"],["no","Nicht beantragt"]])}</select></label>
          {c.application==="yes"&&<label>Antragsdatum<input type="date" value={c.requestedOn??""} onChange={e=>contract(j,{requestedOn:e.target.value||null})}/></label>}
          <button onClick={()=>put(i,{contracts:a.contracts.filter((_,k)=>k!==j)})}>Vertrag entfernen</button>
        </div>)}
        <button disabled={a.contracts.length>=10} onClick={()=>put(i,{contracts:[...a.contracts,newContract("other-"+crypto.randomUUID(),"")]})}>Weiteren Vertrag ergänzen</button>
        <h4>Kinderzuordnung für {p.year}</h4><label className="retirement-checkbox"><input type="checkbox" checked={p.childScope!==null} onChange={e=>person({childScope:e.target.checked?B:null})}/>Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft</label>
        {p.children.map((c,j)=><div className="b3-field-grid" key={j}>
          <label>Technische Kind-Referenz (bei Partner identisch)<input value={c.id} onChange={e=>person({children:p.children.map((x,k)=>k===j?{...x,id:e.target.value}:x)})}/></label>
          <label>Kindergeld und Zuordnung<select value={c.benefit?.value==="no"?"no":c.assignedPerson?.value===p.personId?"yes":""} onChange={e=>person({children:p.children.map((x,k)=>k===j?{...x,benefit:e.target.value?{value:e.target.value as "yes"|"no",evidence:B}:null,assignedPerson:e.target.value==="yes"?{value:p.personId,evidence:B}:null}:x)})}>{selects([["","Offen"],["yes","Diesem Elternteil zugeordnet"],["no","Kein Kindergeldanspruch"]])}</select></label>
          {source&&<label>Geburtsjahr (Altregime)<input type="number" value={source.children.find(x=>x.id===c.id)?.birthYear??""} onChange={e=>person({oldRiester:{...source,children:[...source.children.filter(x=>x.id!==c.id),{id:c.id,birthYear:Number(e.target.value),contributionYear:p.year,ruleContext:oldRuleId(p.year),assignment:"eligible_assigned_confirmed"}]}})}/></label>}
          <button onClick={()=>person({children:p.children.filter((_,k)=>k!==j),childScope:null})}>Kind entfernen</button>
        </div>)}
        <button disabled={p.children.length>=25} onClick={()=>person({children:[...p.children,{id:"kind-"+crypto.randomUUID(),benefit:null,assignedPerson:null,supersedesPerson:null}],childScope:null})}>Kind ergänzen</button>
        <label>Einmalbonus<select value={p.bonus.beforeAgeLimit?.value==="no"?"no":p.bonus.priorReceipt?.value==="paid"?"paid":p.bonus.beforeAgeLimit?.value==="yes"&&p.bonus.priorReceipt?.value==="not_paid"?"yes":""} onChange={e=>person({bonus:e.target.value==="no"?{beforeAgeLimit:{value:"no",evidence:B},priorReceipt:null}:e.target.value==="paid"?{beforeAgeLimit:null,priorReceipt:{value:"paid",evidence:B}}:e.target.value==="yes"?{beforeAgeLimit:{value:"yes",evidence:B},priorReceipt:{value:"not_paid",evidence:B}}:{beforeAgeLimit:null,priorReceipt:null}})}>{selects([["","Offen"],["no","Altersbedingung nicht erfüllt"],["paid","Bereits erhalten"],["yes","Altersbedingung erfüllt, noch nicht erhalten"]])}</select></label>
        <details><summary>Geprüfte Altregimegrundlage (nur bei direkter Berechtigung)</summary><p>Nur einfache zulässige Einkommensgrundlage, vollständige Kinder- und Bonusprüfung sowie keine ungeklärte mittelbare Altregimeberechnung. Mehrere ausgewählte Verträge werden als gemeinsamer Fördertopf behandelt.</p>
          <label>Vorjahresbrutto in Euro<input value={display(source?.priorYearIncomeCents??null)} onChange={e=>person({oldRiester:{contributionYear:p.year,ruleContext:oldRuleId(p.year),entitlement:"direct_old_confirmed",regime:p.year===2026?"old_2026_confirmed":"old_protected_confirmed",contract:"single_private_eligible_confirmed",incomeBasis:"simple_domestic_prior_rv_confirmed",priorYearIncomeCents:parseEuroCents(e.target.value),incomeYear:p.year-1,partner:"none_relevant_confirmed",bonus:"age_excluded_confirmed",childrenStatus:"complete_confirmed",children:source?.children??[],eligibleOwnContributionCents:0,contributionQuality:"planned_confirmed",evidenceQuality:"unconfirmed",pendingEvidence:[],correction:"none_confirmed"} satisfies OldRiesterGrantInput})}/></label>
          {source&&<label className="retirement-checkbox"><input type="checkbox" checked={source.evidenceQuality==="confirmed"} onChange={e=>person({oldRiester:{...source,evidenceQuality:e.target.checked?"confirmed":"unconfirmed"}})}/>Sämtliche oben beschriebenen Altregimevoraussetzungen einschließlich Bonusfreiheit und Kinderdaten einzeln bestätigt</label>}
        </details>
        <label>Prüfbeleg vollständiges Förderkonto (synthetische Referenz)<input value={a.confirmed} onChange={e=>put(i,{confirmed:e.target.value},true)}/></label>
        {selection&&<p>Regime {selection.regime??"offen"} · ausgewählte Verträge: {selection.selected?.map(c=>c==="old"?"Alt":c==="new"?"Neu":c.slice(0,14)).join(", ")||"Offen"} · §82 ausgeschlossene Neuabschlüsse: {selection.excluded.length}</p>}
        {output&&<><p>Personenanspruch: {output.totalCents===null?"Offen":euro(output.totalCents)}</p><ul>{output.claims.map((c,j)=><li key={j}>{c.key.component}{c.key.childId?" "+c.key.childId:""}: {c.amount?euro(c.amount.cents):"Offen"} {c.parts.map(part=>" · "+part.contractId+": "+euro(part.cents))}</li>)}</ul></>}
        <button onClick={()=>change(accounts.filter((_,j)=>j!==i),bookings)}>Förderkonto entfernen</button>
      </section>;
    })}
    <button onClick={add} disabled={accounts.length>=36}>Personenjahr erfassen</button>
    {accounts.length>0&&<><h4>Tatsächliche Zulagengutschriften</h4><p>Anspruch, Gutschrift und Verwendungsnachweis sind getrennt. Nur aktuell gebundene synthetische Belege; spätere Gutschrift ist kein Startkapital.</p>
      <div className="b3-field-grid">
        <label>Person der Buchung<select value={booking.personId} onChange={e=>setBooking({...booking,personId:e.target.value})}>{selects([[caseId,"Vertragsinhaber"],["partner","Partner"]])}</select></label>
        <label>Beitragsjahr Buchung<select value={booking.year} onChange={e=>setBooking({...booking,year:e.target.value})}>{selects([["2026","2026"],["2027","2027"],["2028","2028"]])}</select></label>
        <label>Zulagenkomponente<select value={booking.component} onChange={e=>setBooking({...booking,component:e.target.value as typeof booking.component})}>{selects([["base","Grundzulage"],["child","Kinderzulage"],["bonus","Bonus"]])}</select></label>
        {booking.component==="child"&&<label>Kind-Referenz Buchung<input value={booking.childId} onChange={e=>setBooking({...booking,childId:e.target.value})}/></label>}
        <label>Anspruchsvertrag<select value={booking.claimContract} onChange={e=>setBooking({...booking,claimContract:e.target.value})}>{selects((accounts.find(a=>a.person.personId===booking.personId&&a.person.year===Number(booking.year))?.contracts??[]).map(c=>[c.id,c.id==="old"?"Alt":c.id==="new"?"Neu":c.id]))}</select></label>
        <label>Tatsächlicher Empfängervertrag<select value={booking.receiver} onChange={e=>setBooking({...booking,receiver:e.target.value})}>{selects([...new Set(["old","new",...accounts.flatMap(a=>a.contracts.map(c=>c.id))])].map(c=>[c,c==="old"?"Alt":c==="new"?"Neu":c]))}</select></label>
        <label>Gutschriftmonat<input type="month" value={booking.month} onChange={e=>setBooking({...booking,month:e.target.value})}/></label><label>Betrag in Euro<input value={booking.amount} onChange={e=>setBooking({...booking,amount:e.target.value})}/></label>
        <label>Belegkennung Gutschrift<input value={ref} onChange={e=>setRef(e.target.value)}/></label>
      </div><label className="retirement-checkbox"><input type="checkbox" checked={booking.includedInOpening} onChange={e=>setBooking({...booking,includedInOpening:e.target.checked})}/>Gutschrift bereits im bestätigten Anfangsbestand enthalten</label>
      <label className="retirement-checkbox"><input type="checkbox" checked={creditPlan} onChange={e=>setCreditPlan(e.target.checked)}/>Belegte Verwendung einer nachlaufenden Gutschrift im konkreten Neu-Fondsplan</label>
      <button disabled={!scope||!ref.trim()||!booking.month||parseEuroCents(booking.amount)===null} onClick={()=>{if(!scope)return;const id=jsonHash([ref,booking.personId,booking.year,booking.component,booking.childId,booking.receiver,booking.month]);change(accounts,[...bookings,{...booking,id,year:Number(booking.year),childId:booking.component==="child"?booking.childId:null,cents:parseEuroCents(booking.amount),reference:ref,scope,...(creditPlan?{planCreditScope}:{})}]);setRef("");setCreditPlan(false);}}>Gebuchte Zulage mit Beleg binden</button>
      {bookings.map((b,i)=><p key={i}>{b.month} · {b.cents===null?"Offen":euro(b.cents)} · {b.receiver} · {b.scope===scope?"gebunden":"veraltet"} <button onClick={()=>change(accounts,bookings.filter((_,j)=>j!==i))}>Buchung entfernen</button></p>)}
      {result?.payments.map(p=><p key={p.id}>{p.amountEvidence.class==="B"?"Belegte Gutschrift":"Modellgutschrift"} · {p.month} · {p.contractId} · {euro(p.cents)}</p>)}
      {result?.issues.length?<p role="status">Förderabgleich teilweise offen ({result.issues.length} Prüfhinweise). Fehlende Beträge werden nicht als null bestätigt.</p>:null}
    </>}
  </details>;
}
