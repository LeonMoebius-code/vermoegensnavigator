import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import { parseRiesterTsv, unsuitable } from "../../domain/retirement/riester-pdf-fields";

const asset = (file:string) => new URL("ocr/"+file,document.baseURI).href;
const maxBytes=12*1024*1024, maxPages=15;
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
    GlobalWorkerOptions.workerSrc=asset("pdf.worker.min.mjs");
    task=getDocument({data:buffer, isEvalSupported:false, disableFontFace:true,
      useSystemFonts:false, stopAtErrors:true, maxImageSize:16_000_000, canvasMaxAreaInBytes:64_000_000,
      enableXfa:false, useWorkerFetch:false, isOffscreenCanvasSupported:false});
    const pdf=await task.promise; check();
    if(pdf.numPages<1||pdf.numPages>maxPages) throw new Error("Die PDF hat zu viele Seiten.");
    // Text-layer class veto; never use later pages as contract fields.
    for(let i=1;i<=pdf.numPages;i++) {
      const page=await pdf.getPage(i); check();
      const content=await page.getTextContent();
      const text=content.items.map(item=>"str" in item?item.str:"").join(" ");
      if(unsuitable(text)) throw new Error("Keine geeignete Bestandsgesprächsauswertung.");
      page.cleanup();
    }
    const loaded=await createWorker("deu",OEM.LSTM_ONLY,{
      workerPath:asset("worker.min.js"), corePath:asset("tesseract-core-lstm.js"),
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
    // Inspect only the title region of following raster pages, not their
    // recommendation/example tables. A mixed document cannot supply data.
    for(let i=2;i<=pdf.numPages;i++){
      const following=await pdf.getPage(i);check();
      const bounds=following.getViewport({scale:1});
      if(bounds.width<=0||bounds.height<=0||bounds.width>4000||bounds.height>4000)throw new Error("PDF-Seitengröße nicht unterstützt.");
      const view=following.getViewport({scale:1400/Math.max(bounds.width,bounds.height)});
      canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height*0.22);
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
