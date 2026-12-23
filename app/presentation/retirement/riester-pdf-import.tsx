import { useEffect, useRef, useState } from "react";
import { parseEuroCents } from "./direct-grant-adapter";
import { riesterPdfFields, type Field, type Proposals } from "../../domain/retirement/riester-pdf-fields";

export function proposalDisplay(key:Field,value:string) {
  return key.endsWith("Cents") ? (Number(value)/100).toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2})
    : key==="premiumPeriod" ? value==="monthly"?"monatlich":"jährlich" : value;
}
function corrected(key:Field,raw:string):string|null {
  const value=raw.trim();
  if(key.endsWith("Cents")){const cents=parseEuroCents(value);return cents===null?null:String(cents);}
  if(key==="premiumPeriod")return value==="monatlich"?"monthly":value==="jährlich"?"annual":null;
  if(key==="birthDate"||key==="sourceCreatedOn"||key==="contractStart"||key==="contractPayoutStart"||key==="reportedEarliestPensionStart"||key==="reportedLatestPensionStart"){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
    const date=new Date(value+"T00:00:00Z");
    return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value?value:null;
  }
  if(key.endsWith("CountHint")||key==="childrenBefore2008Hint"||key==="childrenFrom2008Hint")return /^\d{1,2}$/.test(value)?value:null;
  if(key==="previousYearIncomeHintYear")return /^\d{4}$/.test(value)?value:null;
  if(key==="provider")return value==="Union Investment"?value:null;
  if(key==="oldProduct")return /^UniProfiRente(?: Select)?$/i.test(value)?value:null;
  return /^[\p{L}\s/-]{1,80}$/u.test(value)?value:null;
}
export function RiesterPdfImport({context,existing,apply}:{context:string;existing:Proposals;apply:(value:Proposals)=>void}) {
  const operation=useRef<AbortController|null>(null);
  const input=useRef<HTMLInputElement>(null);
  const [proposals,setProposals]=useState<Proposals|null>(null);
  const [checked,setChecked]=useState<Field[]>([]);
  const [status,setStatus]=useState("");
  const [working,setWorking]=useState(false);
  const [resources,setResources]=useState<"open"|"loading"|"ready"|"failed">("open");
  const [bound,setBound]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const [invalid,setInvalid]=useState<Field[]>([]);
  const clear=()=>{operation.current?.abort();operation.current=null;setProposals(null);setChecked([]);setInvalid([]);setWorking(false);setConfirmed(false);setBound("");if(input.current)input.current.value="";};
  useEffect(()=>()=>{operation.current?.abort();operation.current=null;},[]);
  useEffect(()=>{clear();setStatus("");},[context]);
  const choose=async(file:File|undefined)=>{
    clear();setStatus("");if(!file)return;
    const controller=new AbortController();operation.current=controller;
    setWorking(true);setStatus("PDF wird lokal ausgewertet. Das kann einige Sekunden dauern.");
    const timeout=setTimeout(()=>controller.abort(),90000);
    try {
      const {readRiesterPdf}=await import("./riester-pdf-local");
      const proposed=await Promise.race([readRiesterPdf(file,controller.signal),new Promise<never>((_,reject)=>{
        controller.signal.addEventListener("abort",()=>reject(new Error("Lokale Verarbeitung abgebrochen.")),{once:true});
      })]);
      if(operation.current!==controller||controller.signal.aborted)return;
      setProposals(proposed);setBound(context);
      // Conflicts require an explicit choice.
      setChecked((Object.keys(proposed) as Field[]).filter(key=>!existing[key]||existing[key]===proposed[key]));
      setStatus("Erkannte Angaben bitte prüfen und bewusst übernehmen.");
    } catch {
      if(operation.current===controller)setStatus("PDF nicht übernommen. Bitte eine lesbare Union-Bestandsgesprächsauswertung verwenden oder die Angaben manuell erfassen.");
    } finally {
      clearTimeout(timeout);
      if(operation.current===controller){setWorking(false);operation.current=null;}
    }
  };
  return <details className="retirement-help">
    <summary>Vertragsdaten übernehmen · Union-Gesprächsauswertung (PDF)</summary>
    <p>Nur synthetische Testunterlagen verwenden. Keine echten Kunden- oder Bankdaten. Die Erkennung erfolgt lokal im Browser; Dokumente werden nicht gespeichert oder übertragen.</p>
    <p><a href="https://portal.union-investment.de/beratung/rechner/riesterkunden-leitfaden" target="_blank" rel="noopener noreferrer">Gesprächsauswertung bei Union erstellen</a></p>
    <button type="button" disabled={resources==="loading"||resources==="ready"} onClick={async()=>{setResources("loading");try{const {prepareRiesterOcr}=await import("./riester-pdf-local");await prepareRiesterOcr();setResources("ready");}catch{setResources("failed");}}}>{resources==="ready"?"Lokale OCR-Ressourcen bereit":resources==="loading"?"Lokale Ressourcen werden geladen":"OCR für Offline-Verarbeitung vorbereiten"}</button>
    {resources==="failed"&&<p role="status">Lokale OCR-Ressourcen fehlen. Manuelle Erfassung bleibt verfügbar.</p>}
    <label>PDF auswählen<input type="file" accept="application/pdf,.pdf" ref={input} onChange={event=>void choose(event.target.files?.[0])}/></label>
    {working&&<button type="button" className="secondary" onClick={()=>{clear();setStatus("Verarbeitung abgebrochen. Manuelle Erfassung bleibt möglich.");}}>Abbrechen</button>}
    {status&&<p role="status">{status}</p>}
    {proposals&&bound===context&&<section aria-label="Erkannte Vertragsdaten" className="panel retirement-form">
      <h3>Erkannte Angaben kontrollieren</h3><p>Aus PDF erkannt, noch nicht bestätigt. Keine Übernahme von Förderergebnissen oder Tarifnachweisen.</p>
      {(Object.keys(riesterPdfFields) as Field[]).map(key=>{
        const found=proposals[key];

        return <div key={key} className="b3-import-field">
          <label className="retirement-checkbox"><input type="checkbox" checked={checked.includes(key)} disabled={found===undefined||invalid.includes(key)} onChange={e=>{setConfirmed(false);setChecked(prev=>e.target.checked?[...prev,key]:prev.filter(item=>item!==key));}}/>{riesterPdfFields[key]} übernehmen</label>
          {existing[key]&&existing[key]!==found&&found!==undefined&&<p>Vorhanden: {proposalDisplay(key,existing[key]!)}. Abweichung bitte ausdrücklich prüfen.</p>}
          {found===undefined?<p>Offen</p>:<p data-testid={"b3-proposal-"+key}>{proposalDisplay(key,found)}</p>}
          <details><summary>Angabe korrigieren oder manuell ergänzen</summary><label>{riesterPdfFields[key]} korrigieren<input key={key+":"+(found??"")} defaultValue={found===undefined?"":proposalDisplay(key,found)} onBlur={event=>{
            const raw=event.target.value.trim();if(raw===(found===undefined?"":proposalDisplay(key,found)))return;
            const value=corrected(key,raw);setConfirmed(false);
            if(value===null&&raw){setInvalid(prev=>[...prev.filter(x=>x!==key),key]);setChecked(prev=>prev.filter(x=>x!==key));event.target.setCustomValidity("Angabe prüfen.");event.target.reportValidity();return;}
            event.target.setCustomValidity("");setInvalid(prev=>prev.filter(x=>x!==key));
            setProposals(prev=>{const next={...prev};if(value===null)delete next[key];else next[key]=value;return next;});
            setChecked(prev=>prev.filter(x=>x!==key));
          }}/></label>{invalid.includes(key)&&<p role="alert">Ungültige Eingabe; keine Übernahme.</p>}</details>
        </div>;
      })}
      <label className="retirement-checkbox"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Die ausgewählten Quellenangaben gehören zum aktuell betrachteten synthetischen Vertrag.</label>
      <button type="button" className="primary" disabled={!confirmed||!checked.length||invalid.length>0} onClick={()=>{
        if(bound!==context||invalid.length)return;
        apply(Object.fromEntries(checked.map(key=>[key,proposals[key]!])));clear();setStatus("Ausgewählte Eingaben übernommen. Vertrags- und Fördernachweise bleiben separat zu prüfen.");
      }}>Ausgewählte Angaben übernehmen</button>
      <button type="button" className="secondary" onClick={()=>{clear();setStatus("Keine Angaben übernommen.");}}>Verwerfen</button>
    </section>}
  </details>;
}
