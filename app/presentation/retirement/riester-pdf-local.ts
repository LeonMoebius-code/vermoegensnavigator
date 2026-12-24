import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import { parseRiesterTsv, unsuitable } from "../../domain/retirement/riester-pdf-fields";

const asset = (file:string) => new URL("ocr/"+file,document.baseURI).href;
const maxBytes=12*1024*1024, maxPages=15;
// Static, non-personal assets may stay in memory during the page lifetime.
// No document bytes, OCR outputs or case data are cached. Workers can run with
// the network disconnected after this one explicit same-origin preparation.
let prepared:Promise<{pdf:string;ocr:string}>|null=null;
export function prepareRiesterOcr(){
  if(prepared)return prepared;
  prepared=(async()=>{
    const names=["pdf.worker.min.mjs","worker.min.js","tesseract-core-lstm.js","tesseract-core-lstm.wasm","deu.traineddata.gz"] as const;
    const urls=await Promise.all(names.map(async name=>{
      const url=asset(name),response=await fetch(url,{credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});
      if(!response.ok||new URL(url).origin!==location.origin)throw new Error("Lokale OCR-Ressource fehlt.");
      const bytes=await response.arrayBuffer();
      if(bytes.byteLength===0||bytes.byteLength>8*1024*1024)throw new Error("OCR-Ressourcengröße ungültig.");
      return URL.createObjectURL(new Blob([bytes],{type:name.endsWith(".wasm")?"application/wasm":name.endsWith(".js")||name.endsWith(".mjs")?"text/javascript":"application/octet-stream"}));
    }));
    const [pdf,worker,core,wasm,language]=urls;
    const map=JSON.stringify({"tesseract-core-lstm.js":core,"tesseract-core-lstm.wasm":wasm,"deu.traineddata.gz":language});
    const bootstrap=`const files=${map};
      const nativeFetch=self.fetch.bind(self),nativeImport=self.importScripts.bind(self);
      const local=(u)=>{const s=typeof u==="string"?u:u.url;const name=s.split("/").pop();if(!Object.hasOwn(files,name))throw new Error("External OCR resource blocked");return files[name]};
      self.fetch=(u,options)=>nativeFetch(local(u),options);
      self.importScripts=(...u)=>nativeImport(...u.map(local));
      const open=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(method,url,...rest){return open.call(this,method,local(url),...rest)};
      nativeImport(${JSON.stringify(worker)});`;
    const ocr=URL.createObjectURL(new Blob([bootstrap],{type:"text/javascript"}));
    return {pdf,ocr};
  })().catch(error=>{prepared=null;throw error;});
  return prepared;
}
export async function readRiesterPdf(file: File, signal: AbortSignal) {
  let worker: Worker | null = null;
  let task: ReturnType<typeof getDocument> | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let cancelled=false;
  const stop=()=> {
    cancelled=true;
    if(task) void task.destroy().catch(()=>{});
    if(worker) void worker.terminate().catch(()=>{});
  };
  const check=()=>{ if(cancelled||signal.aborted) throw new Error("Abgebrochen"); };
  signal.addEventListener("abort",stop,{once:true});
  const timer=setTimeout(stop,90000);
  try {
    check();
    if(file.size<5||file.size>maxBytes||file.type&&file.type!=="application/pdf") throw new Error("Bitte eine PDF bis 12 MB auswählen.");
    const buffer=await file.arrayBuffer(); check();
    if(new TextDecoder().decode(buffer.slice(0,5))!=="%PDF-") throw new Error("Keine gültige PDF.");
    const resources=await prepareRiesterOcr();check();
    GlobalWorkerOptions.workerSrc=resources.pdf;
    task=getDocument({data:buffer, isEvalSupported:false, disableFontFace:true,
      useSystemFonts:false, stopAtErrors:true, maxImageSize:16_000_000, canvasMaxAreaInBytes:64_000_000,
      enableXfa:false, useWorkerFetch:false, isOffscreenCanvasSupported:false});
    const pdf=await task.promise; check();
    if(await pdf.getJSActions()||await pdf.getAttachments())throw new Error("Aktive oder eingebettete PDF-Inhalte werden nicht unterstützt.");
    if(pdf.numPages<1||pdf.numPages>maxPages) throw new Error("Die PDF hat zu viele Seiten.");
    // Text-layer class veto; never use later pages as contract fields.
    for(let i=1;i<=pdf.numPages;i++) {
      const page=await pdf.getPage(i); check();
      const annotations=await page.getAnnotations();check();
      if(annotations.some(a=>a.url||a.unsafeUrl||a.action||a.actions||a.attachment))throw new Error("PDF mit aktiven Verweisen nicht unterstützt.");
      const content=await page.getTextContent();
      const text=content.items.map(item=>"str" in item?item.str:"").join(" ");
      if(unsuitable(text)) throw new Error("Keine geeignete Bestandsgesprächsauswertung.");
      page.cleanup();
    }
    const loaded=await createWorker("deu",OEM.LSTM_ONLY,{
      workerPath:resources.ocr, corePath:asset("tesseract-core-lstm.js"),
      langPath:asset(""), cacheMethod:"none", workerBlobURL:false, gzip:true,
      errorHandler:()=>{},
    });
    worker=loaded; check();
    await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
    const page=await pdf.getPage(1); check();
    const original=page.getViewport({scale:1});
    if(original.width<=0||original.height<=0||original.width>4000||original.height>4000) throw new Error("PDF-Seitengröße nicht unterstützt.");
    const viewport=page.getViewport({scale:2700/Math.max(original.width,original.height)});
    canvas=document.createElement("canvas");
    canvas.width=Math.ceil(viewport.width); canvas.height=Math.ceil(viewport.height);
    const context=canvas.getContext("2d"); if(!context) throw new Error("PDF-Anzeige nicht verfügbar.");
    await page.render({canvasContext:context,viewport, annotationMode:0}).promise; check();
    const recognized=await worker.recognize(canvas,{}, {tsv:true,text:true}); check();
    if (!recognized.data.tsv) throw new Error("Keine lesbare Tabellenstruktur.");
    const proposals=parseRiesterTsv(recognized.data.tsv);
    if(!proposals) throw new Error("Keine eindeutig erkannte Union-Bestandsgesprächsauswertung.");
    // Inspect every following raster page for foreign document classes.
    // Never use recommendation or example tables as fields.
    for(let i=2;i<=pdf.numPages;i++){
      const following=await pdf.getPage(i);check();
      const bounds=following.getViewport({scale:1});
      if(bounds.width<=0||bounds.height<=0||bounds.width>4000||bounds.height>4000)throw new Error("PDF-Seitengröße nicht unterstützt.");
      const view=following.getViewport({scale:1400/Math.max(bounds.width,bounds.height)});
      canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
      const header=canvas.getContext("2d");if(!header)throw new Error("PDF-Anzeige nicht verfügbar.");
      await following.render({canvasContext:header,viewport:view,annotationMode:0}).promise;check();
      const recognizedHeader=await worker.recognize(canvas,{}, {text:true});check();
      if(unsuitable(recognizedHeader.data.text))throw new Error("Gemischte Dokumentklasse nicht unterstützt.");
      following.cleanup();
    }
    return proposals;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort",stop);
    if(canvas) { canvas.width=0; canvas.height=0; }
    if(worker) await worker.terminate().catch(()=>{});
    if(task) await task.destroy().catch(()=>{});
  }
}
