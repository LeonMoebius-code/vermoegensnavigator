import { expect,test,type Page } from "@playwright/test";
import { enterStep,retirementButton,retirementInput } from "./ap04b-ux2-helpers";
const money=(value:number)=>value.toLocaleString("de-DE",{style:"currency",currency:"EUR"});
const detail=async(page:Page,name:string)=>{
  const summary=page.getByText(name,{exact:true});
  if (!await summary.locator("..").evaluate(el=>(el as HTMLDetailsElement).open)) await summary.click();
};
async function enter(page:Page) {
  await page.clock.setFixedTime(new Date("2026-12-09T12:00:00Z"));
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button",{name:/Altersvorsorge/}).click();
  await retirementButton(page,"Neue Altersvorsorge planen").click();
  await retirementInput(page,"Geburtsjahr (optional)").fill("1968");
  await retirementInput(page,"Berufsgruppe im Beitragsjahr").selectOption("employee");
  await retirementInput(page,"Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("no");
  await enterStep(page,"A4");
  await retirementInput(page,"Letzter Sparmonat").fill("2027-12");
  await retirementInput(page,"Monatsrate in Euro").fill("200");
  await retirementInput(page,"Nettomodellrendite in %").fill("0");
  await detail(page,"Anfangsbestand und Einmalzahlung");
  await retirementInput(page,"Anfangsbestand in Euro").fill("10000");
}
test("NUTZUNG P1: A4 model capital origins carry into A5 and unknown initial balance remains open",async({page})=>{
  await enter(page);
  await detail(page,"Steuerliche Herkunft im Modell");
  await expect(page.getByTestId("capital-origin-funded")).toHaveText(money(2340));
  await expect(page.getByTestId("capital-origin-unfunded")).toHaveText(money(600));
  await expect(page.getByTestId("capital-origin-unknown")).toHaveText(money(10000));
  await enterStep(page,"A5");
  await retirementInput(page,"Angenommener Auszahlbeginn").fill("2028-01");
  await detail(page,"Kapitalherkunft und Belegstatus");
  await expect(page.getByText("Geförderter Kapitalanteil im Modell",{exact:true}).locator("..").locator("dd")).toHaveText(money(2340));
  await expect(page.getByText("Ungeförderter Kapitalanteil",{exact:true}).locator("..").locator("dd")).toHaveText(money(600));
  await expect(page.getByText("Kapital mit offener Zuordnung",{exact:true}).locator("..").locator("dd")).toHaveText(money(10000));
  await detail(page,"Netto berechnen");
  await expect(page.getByTestId("payout-net-overview")).toHaveText("Offen");
  await expect(page.getByLabel("Effektive Zusatzsteuer in %")).toBeVisible();
  await detail(page,"Steuerliche Beitragsgrundlage für ungeförderte Zahlungen");
  await expect(page.getByLabel("Unverbrauchte ungeförderte Beiträge in Euro")).toHaveValue("");
});
test("NUTZUNG P1/P3: shared crash profiles recalculate and do not mix product conventions",async({page},info)=>{
  await enter(page);
  await retirementButton(page,"Dynamischer Stresstest").click();
  const concept=page.getByLabel("Anlagekonzept im Stresstest");
  await detail(page,"Bis zu drei Anlagekonzepte vergleichen");
  await retirementButton(page,"Aktuelles Profil vormerken").click();
  await concept.selectOption("equity80");
  await retirementButton(page,"Aktuelles Profil vormerken").click();
  await concept.selectOption("equity40");
  const table=page.getByTestId("stress-profile-comparison");
  await expect(table.getByRole("row")).toHaveCount(4);
  await expect(retirementButton(page,"Aktuelles Profil vormerken")).toBeDisabled();
  await page.getByLabel("Aktienmarktverlust in %").fill("0");
  await expect(table.getByRole("row").nth(1).getByRole("cell").nth(2)).toHaveText(money(0));
  for (const width of [1440,1280,390]) {
    await page.setViewportSize({width,height:900});
    await page.locator(".avd-optional-comparison").screenshot({path:info.outputPath(`A4-Vergleich-${width}.png`)});
    expect((await table.getByRole("columnheader").first().boundingBox())!.width).toBeGreaterThanOrEqual(100);
  }
  await retirementButton(page,"Produktszenario").click();
  await page.getByLabel("Produkt im Stresstest").selectOption("basis");
  await expect(table).toHaveCount(0);
});
test("NUTZUNG P1/P2/P3: net assumptions remain personal and comparison updates common capital",async({page},info)=>{
  await enter(page);
  await enterStep(page,"A5");
  await retirementInput(page,"Angenommener Auszahlbeginn").fill("2035-07");
  await detail(page,"Netto berechnen");
  await expect(page.getByLabel("Kalenderjahr der Nettoansicht")).toHaveValue("2036");
  await page.getByLabel("Effektive Zusatzsteuer in %").fill("27");
  await page.getByLabel("Krankenversicherung im Ruhestand").selectOption("private");
  await retirementInput(page,"Produkt für die Auszahlung").selectOption("ruv-standard");
  await expect(page.getByLabel("Effektive Zusatzsteuer in %")).toHaveValue("27");
  await expect(page.getByLabel("Krankenversicherung im Ruhestand")).toHaveValue("private");
  await detail(page,"Bis zu drei Auszahlungsstrategien vergleichen");
  await retirementButton(page,"Aktuelle Strategie vormerken").click();
  await page.getByLabel(/^Auszahlende mit Lebensalter/).fill("90");
  await retirementButton(page,"Aktuelle Strategie vormerken").click();
  await retirementInput(page,"Auszahlform").selectOption("annuity");
  const table=page.getByTestId("payout-strategy-comparison");
  await expect(table.getByRole("columnheader")).toHaveCount(4);
  await expect(page.getByLabel("Effektive Zusatzsteuer in %")).toHaveValue("27");
  await expect(table.getByRole("row",{name:/Garantierte Monatsrente/})).toContainText("Offen");
  for (const width of [1440,1280,390]) {
    await page.setViewportSize({width,height:900});
    await expect(page.locator(".avd-payout")).toBeVisible();
    expect(await page.locator(".avd-payout").evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
    expect((await table.getByRole("columnheader").first().boundingBox())!.width).toBeGreaterThanOrEqual(135);
    await page.locator(".avd-optional-comparison").screenshot({path:info.outputPath(`A5-Vergleich-${width}.png`)});
  }
});
