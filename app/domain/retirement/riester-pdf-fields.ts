/** Only selected semantic fields escape the local OCR session, never its raw text. */
export const riesterPdfFields = {
  sourceCreatedOn: "Erstellt am (kein Wertstichtag)", provider: "Anbieter",
  oldProduct: "Altprodukt", birthDate: "Geburtsdatum", directEligibilityHint: "Hinweis zur Zulageberechtigung",
  childrenCountHint: "Kinder (Hinweis)", contractStart: "Vertragsbeginn", premiumCents: "Sparrate",
  premiumPeriod: "Zahlungsrhythmus", deathBenefitLabel: "Todesfallleistung (Angabe)",
  depotValueCents: "Aktueller Depotwert", reportedGuaranteeCapitalCents: "Garantiekapital laut Unterlage",
  contractPayoutStart: "Auszahlbeginn laut Unterlage", reportedEarliestPensionStart: "Frühester Rentenbeginn laut Unterlage",
  reportedLatestPensionStart: "Spätester Rentenbeginn laut Unterlage",
  reportedGuaranteedMonthlyPensionCents: "Garantierte Monatsrente laut Unterlage",
  occupationHint: "Berufsgruppe (Hinweis)", previousYearGrossIncomeHintCents: "Vorjahresbrutto (Hinweis)",
  previousYearIncomeHintYear: "Bezugsjahr Vorjahresbrutto", childrenBefore2008Hint: "Kinder vor 2008 (Hinweis)",
  childrenFrom2008Hint: "Kinder ab 2008 (Hinweis)"
} as const;
export type Field = keyof typeof riesterPdfFields;
export type Proposals = Partial<Record<Field, string>>;
type Word = { x: number; y: number; width: number; height: number; text: string };
const normal = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
export const unsuitable = (text: string) => /produktinformationsblatt|basisinformationsblatt|kosteninformation|neusimulationsmodellrechnung|modellrechnung/.test(normal(text));
export function parseGermanMoney(value: string) {
  const matches = [...value.matchAll(/(?:^|\s)((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})\s*(?:EUR|€)(?=\s|$)/gi)];
  if (matches.length!==1) return null;
  const match=matches[0];
  const cents = Number(match[1].replace(/[.,]/g,""));
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= 100_000_000_000 ? String(cents) : null;
}
export function parseGermanDate(value: string) {
  const matches = [...value.matchAll(/\b(\d{2})\.(\d{2})\.(\d{4})\b/g)];
  const match=matches.length===1?matches[0]:null;
  if (!match) return null;
  const result = match[3]+"-"+match[2]+"-"+match[1];
  const date = new Date(result+"T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0,10) === result ? result : null;
}
const count = (s: string) => /^\d{1,2}$/.test(s.trim()) ? s.trim() : null;
const safeLabel = (s: string) => /^[\p{L}\s/-]{1,80}$/u.test(s) ? s.trim() : null;
function wordsFromTsv(tsv: string): Word[] {
  return tsv.split("\n").slice(1).flatMap(line => {
    const a = line.split("\t");
    if (a[0] !== "5" || a.length < 12 || Number(a[10]) < 30 || !a[11].trim()) return [];
    const [x,y,width,height] = a.slice(6,10).map(Number);
    return [ { x,y,width,height,text:a[11].trim() } ];
  });
}
function linesOf(words: Word[]) {
  const lines: Word[][] = [];
  for (const w of [...words].sort((a,b)=>a.y+a.height/2-b.y-b.height/2)) {
    const line = lines.find(row=>Math.abs(row[0].y+row[0].height/2-w.y-w.height/2)<Math.max(row[0].height,w.height)*0.55);
    if (line) line.push(w); else lines.push([w]);
  }
  return lines.map(row=>row.sort((a,b)=>a.x-b.x));
}
const lineText = (row: Word[]) => row.map(w=>w.text).join(" ");
type Column = { label: string; key?: Field; convert?: (s:string)=>string|null };
const sections: { title: string; columns: Column[] }[] = [
  { title:"Persönliche Informationen", columns:[
    {label:"Depotinhaber"},{label:"Unterdepotnummer"},{label:"Geburtsdatum",key:"birthDate",convert:parseGermanDate},
    {label:"Zulageberechtigung",key:"directEligibilityHint",convert:safeLabel},{label:"Kinder",key:"childrenCountHint",convert:count}] },
  { title:"Vertragsinformationen", columns:[
    {label:"Produkt",key:"oldProduct",convert:safeLabel},{label:"Vertragsbeginn",key:"contractStart",convert:parseGermanDate},
    {label:"Sparrate",key:"premiumCents",convert:parseGermanMoney},{label:"Todesfallleistung",key:"deathBenefitLabel",convert:safeLabel}] },
  { title:"Vertragsvermögen", columns:[
    {label:"Aktueller Depotwert",key:"depotValueCents",convert:parseGermanMoney},{label:"Garantiekapital",key:"reportedGuaranteeCapitalCents",convert:parseGermanMoney},
    {label:"Gesamter Gewinn"}] },
  { title:"Rentenprognose", columns:[
    {label:"Beginn Auszahlphase",key:"contractPayoutStart",convert:parseGermanDate},{label:"Frühester Rentenbeginn",key:"reportedEarliestPensionStart",convert:parseGermanDate},
    {label:"Spätester Rentenbeginn",key:"reportedLatestPensionStart",convert:parseGermanDate},{label:"Garantierte",key:"reportedGuaranteedMonthlyPensionCents",convert:parseGermanMoney}] },
  { title:"Angaben für den Förder-Check", columns:[
    {label:"Berufsgruppe",key:"occupationHint",convert:safeLabel},{label:"Vorjahresbruttoeinkommen",key:"previousYearGrossIncomeHintCents",convert:parseGermanMoney},
    {label:"Kinder vor 2008",key:"childrenBefore2008Hint",convert:count},{label:"Kinder ab 2008",key:"childrenFrom2008Hint",convert:count}] },
];
/** Row/column association from recognized labels, not fixed PDF coordinates.
 * Ambiguous or missing anchors omit the affected proposal. */
export function parseRiesterTsv(tsv: string): Proposals | null {
  const lines = linesOf(wordsFromTsv(tsv));
  const text = lines.map(lineText).join("\n");
  const heading = lines.slice(0,7).map(lineText).join(" ");
  const head = normal(heading);
  if (unsuitable(text) || !head.includes("unioninvestment") ||
    !(head.includes("stammdatenfordercheck") || head.includes("riesterberatungsvorbereitung"))) return null;
  const indices = sections.map(section=>lines.findIndex(row=>normal(lineText(row))===normal(section.title)));
  if (indices.some((idx,i)=>idx<0 || i>0 && idx<=indices[i-1])) return null;
  const result: Proposals = {provider:"Union Investment"};
  const created = text.match(/Erstellt am\s+(\d{2}\.\d{2}\.\d{4})/i);
  const day = parseGermanDate(created?.[1]??"");
  if (day) result.sourceCreatedOn=day;
  for (const [i,section] of sections.entries()) {
    const stop = i===sections.length-1 ? lines.findIndex((row,j)=>j>indices[i]&&normal(lineText(row))==="fordercheck") : indices[i+1];
    if (stop<=indices[i]) continue;
    const block=lines.slice(indices[i]+1,stop);
    // The label row is the first row containing all semantic column starts.
    const anchorRow=block.find(row=>section.columns.every(c=>normal(lineText(row)).includes(normal(c.label))));
    if (!anchorRow) continue;
    const anchors=section.columns.map(c=>{
      const target=normal(c.label);
      const candidates=anchorRow.flatMap((w,j)=>{
        let s="";
        for(let k=j;k<anchorRow.length;k++) {
          s+=normal(anchorRow[k].text);
          if(s===target) return [w];
          if(!target.startsWith(s)) break;
        }
        return [];
      });
      return candidates;
    });
    // For the ignored return column the OCR may see a leading Ø; choose
    // monotone unique anchors only so adjacent values cannot be swapped.
    if(anchors.some(a=>a.length!==1)) continue;
    const starts=anchors.map(a=>a[0].x);
    if(starts.some((x,j)=>j>0&&x<=starts[j-1])) continue;
    const y=anchorRow[0].y;
    const remaining=block.filter(row=>row[0].y>y+anchorRow[0].height*0.8);
    for(const [j,col] of section.columns.entries()) {
      if(!col.key||!col.convert) continue;
      const left=starts[j]-anchorRow[0].height*0.45;
      const right=j+1<starts.length?starts[j+1]-anchorRow[0].height*0.45:Infinity;
      const values=remaining.map(row=>row.filter(w=>w.x>=left&&w.x<right)).filter(row=>row.length).map(lineText);
      const combined=values.join(" ").trim();
      const value=col.convert(combined);
      if(value!==null) result[col.key]=value;
      if(col.key==="premiumCents"&&value!==null) {
        if(/monatlich/i.test(combined)&&!/jährlich/i.test(combined)) result.premiumPeriod="monthly";
        else if(/jährlich/i.test(combined)&&!/monatlich/i.test(combined)) result.premiumPeriod="annual";
      }
    }
  }
  if(result.previousYearGrossIncomeHintCents&&result.sourceCreatedOn) result.previousYearIncomeHintYear=String(Number(result.sourceCreatedOn.slice(0,4))-1);
  // A substantially different contract/document is not supported.
  if(!result.oldProduct || !/^UniProfiRente(?: Select)?$/i.test(result.oldProduct)) return null;
  return result;
}
