import { test, expect } from "@playwright/test";
test("B3 P01/P08: manual B1 input feeds five independent dated paths and keeps uncertain amounts open",async({page})=>{
  await page.setViewportSize({width:1366,height:768});
  await page.goto("./");await page.locator(".sidebar nav").getByRole("button",{name:/Altersvorsorge/}).click();
  await page.getByRole("button",{name:"B – Bestehende Riester-Rente prüfen"}).click();
  await page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?").fill("Synthetischer Anbieter");
  await page.getByLabel("Wie heißt Ihr Riester-Produkt?").fill("Synthetische Riester-Rente");
  await page.getByLabel("Wie möchten Sie Ihren eigenen Beitrag angeben?").selectOption("annual");
  await page.getByLabel("Ihr eigener Jahresbeitrag in Euro").fill("1200");
  await page.getByRole("button",{name:"B3 Bestandsvertragsanalyse"}).click();
  await expect(page.getByRole("heading",{name:"B3 – Riester-Bestandsvertragsanalyse"})).toBeVisible();
  for(const w of ["1","2","3","4A","4B"])await expect(page.getByTestId("b3-way-"+w)).toBeVisible();
  await expect(page.getByTestId("b3-total-4B")).toHaveText("Offen");
  await page.getByLabel("Bestandswert in Euro (Modellgrundlage)").fill("80000");
  await page.getByLabel("Stichtag des Bestandswerts und Modellstart").fill("2027-01");
  await page.getByLabel("Geplanter Auszahlbeginn").fill("2042-01");
  await page.getByLabel("Geburtsmonat für Auszahltermin").fill("1977-01");
  await page.getByLabel("Zahlungsmonat des Jahresbeitrags").fill("2027-01");
  const way=(w:string)=>page.getByTestId("b3-way-"+w);
  for(const w of ["1","2","3","4A","4B"]){
    await way(w).getByText("Weg individuell untersuchen",{exact:true}).click();
    await way(w).getByLabel("Netto-Modellrendite Altvertrag in %").fill("0");
    if(["3","4A","4B"].includes(w)){
      await way(w).getByLabel("AVD-Zielprodukt").selectOption("basis");
      await way(w).getByLabel("Beginn Neuvertrag").fill("2027-01");
      await way(w).getByLabel("Brutto-Modellrendite Neuvertrag in % (K1-Kosten separat)").fill("0");
    }
  }
  await expect(page.getByTestId("b3-old-1")).toHaveText("81.200,00 €");
  await expect(page.getByTestId("b3-old-2")).toHaveText("81.200,00 €");
  await expect(page.getByTestId("b3-old-4A")).toHaveText("80.000,00 €");
  await expect(page.getByTestId("b3-old-4B")).toHaveText("80.600,00 €");
  await expect(page.getByTestId("b3-total-3")).toHaveText("Offen");
  const transfer=way("3");
  await transfer.getByLabel("Übertragungsmonat").fill("2027-01");
  await transfer.getByLabel("Tatsächlicher Übertragungswert in Euro").fill("80000");
  await transfer.getByLabel("Separat belegte Abgebergebühr in Euro").fill("100");
  await transfer.getByLabel("Separat belegte Empfängergebühr in Euro").fill("0");
  await expect(page.getByTestId("b3-old-3")).toHaveText("0,00 €");
  await expect(transfer.getByText("Abgang: 80.000,00 € · Zugang: 79.900,00 €. Kein neuer Eigenbeitrag.")).toBeVisible();
  await way("4B").getByLabel("Anteil jeder Eigenrate im Altvertrag in %").fill("25");
  await expect(page.getByTestId("b3-old-4B")).toHaveText("80.300,00 €");
  await expect(page.getByTestId("b3-old-4A")).toHaveText("80.000,00 €");
  await expect(page.getByRole("heading",{name:"Noch keine belastbare Priorität"})).toBeVisible();
  expect(await page.locator("body").evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
});
