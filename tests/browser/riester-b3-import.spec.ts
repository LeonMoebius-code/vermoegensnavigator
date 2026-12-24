import { test, expect } from "@playwright/test";
import { resolve } from "node:path";
const dir=resolve("tests/browser/fixtures/riester-b3");
for (const variant of ["Kompakt","Ausfuehrlich"]) test("B3 OCR: "+variant+" Raster-PDF in B1",async({page})=>{
  test.setTimeout(120000);
  const external:string[]=[];
  page.on("request",r=>{if(!r.url().startsWith("http://127.0.0.1:4173/")&&!r.url().startsWith("blob:")&&!r.url().startsWith("data:"))external.push(r.url());});
  await page.goto("./");await page.locator(".sidebar nav").getByRole("button",{name:/Altersvorsorge/}).click();
  await page.getByRole("button",{name:"B – Bestehende Riester-Rente prüfen"}).click();
  await page.getByText("Vertragsdaten übernehmen · Union-Gesprächsauswertung (PDF)",{exact:true}).click();
  await page.getByLabel("PDF auswählen").setInputFiles(resolve(dir,"B3_Union_Struktur_"+variant+"_SYNTHETISCH.pdf"));
  await expect(page.getByRole("region",{name:"Erkannte Vertragsdaten"})).toBeVisible({timeout:90000});
  for(const [key,value] of Object.entries({sourceCreatedOn:"2026-12-23",provider:"Union Investment",oldProduct:"UniProfiRente Select",directEligibilityHint:"Unmittelbar",childrenCountHint:"1",birthDate:"1980-06-15",contractStart:"2012-09-01",premiumCents:"100,00",premiumPeriod:"monatlich",depotValueCents:"24.680,75",reportedGuaranteeCapitalCents:"22.500,00",reportedGuaranteedMonthlyPensionCents:"85,50",previousYearGrossIncomeHintCents:"52.400,00",previousYearIncomeHintYear:"2025",deathBenefitLabel:"ohne Todesfallleistung",contractPayoutStart:"2047-07-01",reportedEarliestPensionStart:"2042-07-01",reportedLatestPensionStart:"2050-07-01",occupationHint:"Arbeiter Angestellter",childrenBefore2008Hint:"0",childrenFrom2008Hint:"1"})) {
    await expect(page.getByTestId("b3-proposal-"+key)).toHaveText(value);
  }
  await expect(page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?")).toHaveValue("");
  await page.getByLabel("Die ausgewählten Quellenangaben gehören zum aktuell betrachteten synthetischen Vertrag.").check();
  await page.getByRole("button",{name:"Ausgewählte Angaben übernehmen"}).click();
  await expect(page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?")).toHaveValue("Union Investment");
  await expect(page.getByLabel("Wie heißt Ihr Riester-Produkt?")).toHaveValue("UniProfiRente Select");
  expect(external).toEqual([]);
});
for(const variant of ["PIB","Modellrechnung"]) test("B3 OCR: "+variant+" sicher ablehnen",async({page})=>{
  test.setTimeout(120000);
  await page.goto("./");await page.locator(".sidebar nav").getByRole("button",{name:/Altersvorsorge/}).click();
  await page.getByRole("button",{name:"B – Bestehende Riester-Rente prüfen"}).click();
  await page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?").fill("Testanbieter");
  await page.getByText("Vertragsdaten übernehmen · Union-Gesprächsauswertung (PDF)",{exact:true}).click();
  await page.getByLabel("PDF auswählen").setInputFiles(resolve(dir,"B3_Negativ_"+variant+"_SYNTHETISCH.pdf"));
  await expect(page.getByText(/PDF nicht übernommen/)).toBeVisible({timeout:90000});
  await expect(page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?")).toHaveValue("Testanbieter");
  await expect(page.getByRole("region",{name:"Erkannte Vertragsdaten"})).toHaveCount(0);
});

test("B3 OCR: conflict, cancel and renamed document do not overwrite the active contract",async({page})=>{
  test.setTimeout(120000);
  await page.goto("./");await page.locator(".sidebar nav").getByRole("button",{name:/Altersvorsorge/}).click();
  await page.getByRole("button",{name:"B – Bestehende Riester-Rente prüfen"}).click();
  const provider=page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?");
  await provider.fill("Synthetischer manueller Anbieter");
  await page.getByText("Vertragsdaten übernehmen · Union-Gesprächsauswertung (PDF)",{exact:true}).click();
  const input=page.getByLabel("PDF auswählen");
  await input.setInputFiles(resolve(dir,"B3_Union_Struktur_Ausfuehrlich_SYNTHETISCH.pdf"));
  await page.getByRole("button",{name:"Abbrechen",exact:true}).click();
  await expect(page.getByRole("region",{name:"Erkannte Vertragsdaten"})).toHaveCount(0);
  await input.setInputFiles(resolve(dir,"B3_Union_Struktur_Kompakt_SYNTHETISCH.pdf"));
  await expect(page.getByRole("region",{name:"Erkannte Vertragsdaten"})).toBeVisible({timeout:90000});
  await expect(page.getByLabel("Anbieter übernehmen",{exact:true})).not.toBeChecked();
  await expect(provider).toHaveValue("Synthetischer manueller Anbieter");
  await page.getByRole("button",{name:"Verwerfen",exact:true}).click();
  await expect(provider).toHaveValue("Synthetischer manueller Anbieter");
  await expect(page.getByRole("region",{name:"Erkannte Vertragsdaten"})).toHaveCount(0);
  await input.setInputFiles({name:"vermeintlicher-bestand.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-unklar")});
  await expect(page.getByText(/PDF nicht übernommen/)).toBeVisible({timeout:90000});
  await expect(provider).toHaveValue("Synthetischer manueller Anbieter");
});

test("B3 I03/I09: changed raster values and both original formats work with prepared static assets offline",async({page,context})=>{
  test.setTimeout(150000);
  await page.goto("./");await page.locator(".sidebar nav").getByRole("button",{name:/Altersvorsorge/}).click();
  await page.getByRole("button",{name:"B – Bestehende Riester-Rente prüfen"}).click();
  await page.getByText("Vertragsdaten übernehmen · Union-Gesprächsauswertung (PDF)",{exact:true}).click();
  await page.getByRole("button",{name:"OCR für Offline-Verarbeitung vorbereiten"}).click();
  await expect(page.getByRole("button",{name:"Lokale OCR-Ressourcen bereit"})).toBeVisible({timeout:30000});
  const storage=()=>page.evaluate(async()=>({local:{...localStorage},session:{...sessionStorage},db:(await indexedDB.databases()).map(x=>x.name).sort(),cache:await caches.keys()}));
  const before=await storage();
  const network:string[]=[];context.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
  await context.setOffline(true);
  try{
    const input=page.getByLabel("PDF auswählen");
    for(const [name,depot,guarantee,premium] of [
      ["B3_Variante_SYNTHETISCH.pdf","32.781,29","28.450,10","175,25"],
      ["B3_Union_Struktur_Kompakt_SYNTHETISCH.pdf","24.680,75","22.500,00","100,00"],
      ["B3_Union_Struktur_Ausfuehrlich_SYNTHETISCH.pdf","24.680,75","22.500,00","100,00"]
    ]){
      await input.setInputFiles(resolve(dir,name));
      await expect(page.getByRole("region",{name:"Erkannte Vertragsdaten"})).toBeVisible({timeout:90000});
      await expect(page.getByTestId("b3-proposal-depotValueCents")).toHaveText(depot);
      await expect(page.getByTestId("b3-proposal-reportedGuaranteeCapitalCents")).toHaveText(guarantee);
      await expect(page.getByTestId("b3-proposal-premiumCents")).toHaveText(premium);
      await page.getByRole("button",{name:"Verwerfen",exact:true}).click();
    }
    expect(await storage()).toEqual(before);expect(network).toEqual([]);
  }finally{await context.setOffline(false);}
});
