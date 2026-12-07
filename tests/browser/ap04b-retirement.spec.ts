import { useRetirementReference } from "./retirement-reference-browser";
import { test, expect, type Page, type Locator, type TestInfo } from "@playwright/test";
// These cases also exercise historical controls that A4.1 replaces.
test.beforeEach(async ({ page }) => { await useRetirementReference(page); });
import { openAnnualTarget, openNeutralSettings, openGrantEvidence, runNeutral } from "./ap04b-ux2-helpers";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import * as XLSX from "xlsx";
import { CASE_STORAGE_KEY } from "../../app/case-storage";
import { outputCase, planningCase } from "./fixtures";

const names = ["Defensivere Marktannahme", "Mittlere Marktannahme", "Höhere Marktannahme"];
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const nav = (p: Page, name: string) => p.locator(".sidebar nav").getByRole("button", { name: new RegExp(name) });
const input = (p: Page, label: string) => p.getByLabel(label, { exact: true });
const model = (p: Page, i = 0, reference = false) => p.getByTestId("capital-results").getByTestId(reference ? "reference-model" : "neutral-model").nth(i);
const metric = (root: Locator, label: string) => root.getByText(label, { exact: true }).locator("..").locator("dd > strong").first();
const state = (p: Page) => p.evaluate(() => ({ local: Object.fromEntries(Object.entries(localStorage)), session: Object.fromEntries(Object.entries(sessionStorage)), cookie: document.cookie, url: location.href }));
async function entry(p: Page) { await p.goto("./");await nav(p,"Altersvorsorge").click();await button(p,"Neue Altersvorsorge planen").click(); }
async function a4(p: Page) { await entry(p);await button(p,"A4 Kapitalentwicklung").click(); }
async function zeroForm(p: Page, start="2027-01", end="2027-03") {
  await openNeutralSettings(p);
  await input(p,"Startmonat des Modells").fill(start);await input(p,"Endmonat des Modells").fill(end);
  await input(p,"Anfangskapital in Euro").fill("0");await input(p,"Eigene monatliche Einzahlung in Euro").fill("100");await input(p,"Modell-Aktienquote in %").fill("100");
  for(const name of names)for(const asset of ["Aktienrendite","Rentenrendite"])await input(p,`${name}: ${asset} p.a. in %`).fill("0");
}
async function calculate(p: Page) { await runNeutral(p, { detail: true, navigate: false }); }
async function noResult(p: Page) { await expect(p.getByTestId("capital-results")).toHaveCount(0);await expect(p.getByLabel("Die sichtbaren neutralen Modellannahmen",{exact:false})).not.toBeChecked(); }
async function picture(p: Page, info: TestInfo, name: string) {
  const bytes=await p.screenshot({animations:"disabled"});await info.attach(name,{body:bytes,contentType:"image/png"});
  console.log(`AP04B_SCREENSHOT ${JSON.stringify({name,sha256:createHash("sha256").update(bytes).digest("hex"),gzipBase64:gzipSync(bytes).toString("base64")})}`);
}

test("A4B-01: six qualitative products, max three, no hidden product simulation", async ({ page }) => {
  await entry(page);
  await button(page, "A3 Produktvergleich").click();
  await expect(page.getByRole("heading", { name: "Produkte für Ihre Altersvorsorge", exact: true })).toBeFocused();
  await button(page, "Produkte vergleichen").click();
  const cards = page.locator(".retirement-product-grid");
  const select = (name: string) => cards.getByRole("checkbox", { name: `${name} auswählen`, exact: true });
  await expect(cards.getByRole("article")).toHaveCount(6);
  for (const name of ["Basis", "Pro", "Garantie"]) {
    await expect(cards.getByRole("heading", { name: `UniVorsorge ${name}`, exact: true })).toBeVisible();
  }
  const selected = ["UniVorsorge Basis", "UniVorsorge Pro", "R+V-AltersvorsorgeGarantie 80"];
  for (const name of selected) await select(name).check();
  await select("UniVorsorge Garantie").click();
  await expect(select("UniVorsorge Garantie")).not.toBeChecked();
  await expect(cards.getByRole("checkbox", { checked: true })).toHaveCount(3);
  await expect(page.getByRole("status").filter({ hasText: "von höchstens" })).toContainText("wurde nicht ausgewählt");
  await button(page, "Direktvergleich öffnen").click();
  const comparison = page.getByRole("region", { name: "Ihre Produkte im Vergleich" });
  await expect(comparison.getByRole("heading", { name: "Effektivkosten p. a." })).toBeVisible();
  const costs = comparison.locator(".retirement-product-row").filter({
    has: page.getByRole("heading", { name: "Effektivkosten p. a.", exact: true }),
  });
  await expect(costs.getByText(/Modellwert/)).toHaveCount(3);
  await expect(costs.getByText("0,65 % · Modellwert", { exact: true })).toBeVisible();
  await expect(comparison.getByText(/Produktmerkmale vorläufig/)).toBeVisible();
  await expect(comparison.getByText("Zum Auszahlbeginn", { exact: true })).toBeVisible();
  const guaranteeRow = comparison.locator(".retirement-product-row").filter({ has: page.getByRole("heading", { name: "Beitragsgarantie", exact: true }) });
  await expect(guaranteeRow.getByText(/Der Vertragswert kann während der Laufzeit schwanken/)).toBeVisible();
  await button(page, "A4 Kapitalentwicklung").click();
  await zeroForm(page);
  await calculate(page);
  await expect(metric(model(page), "Vollständiger Endwert im gewählten Modell")).toHaveText("300,00 €");

  await button(page, "A3 Produktvergleich").click();
  await page.getByRole("button", { name: "UniVorsorge Pro abwählen" }).click();
  await button(page, "Zurück zur Produktauswahl").click();
  await select("UniVorsorge Garantie").check();
  await button(page, "A4 Kapitalentwicklung").click();
  await noResult(page);
  await expect(page.getByRole("status").filter({ hasText: "Die bisherige Vorschau ist veraltet" })).toBeVisible();
  for (const [label, value] of [
    ["Modell-Aktienquote in %", "100"], ["Eigene monatliche Einzahlung in Euro", "100"],
    ["Startmonat des Modells", "2027-01"], ["Endmonat des Modells", "2027-03"],
    ["Mittlere Marktannahme: Aktienrendite p.a. in %", "0"],
  ]) await expect(input(page, label)).toHaveValue(value);
  await calculate(page);
  await expect(page.getByText(/Die bisherige Vorschau ist veraltet/)).toHaveCount(0);
  await expect(page.getByTestId("neutral-model")).toHaveCount(3);
  await expect(page.getByTestId("capital-results")).not.toContainText(/UniVorsorge|R\+V/);
  await expect(metric(model(page), "Vollständiger Endwert im gewählten Modell")).toHaveText("300,00 €");

  await button(page, "A3 Produktvergleich").click();
  await button(page, "Passendes Produkt finden").click();
  await page.getByLabel("Beitragsgarantie", { exact: true }).selectOption("atLeast80");
  await button(page, "A4 Kapitalentwicklung").click();
  await noResult(page);
  await expect(page.getByText(/Die bisherige Vorschau ist veraltet/)).toBeVisible();
  await expect(input(page, "Eigene monatliche Einzahlung in Euro")).toHaveValue("100");
});
test("A4B-02: neutral January/October/zero examples and cost unknown status", async({page})=>{
  await a4(page);await zeroForm(page,"2027-01","2027-12");await calculate(page);
  for(let i=0;i<3;i++)await expect(metric(model(page,i),"Vollständiger Endwert im gewählten Modell")).toHaveText("1.200,00 €");
  await expect(metric(model(page),"Modellierte Kosteninformation")).toHaveText("Nicht belastbar");
  await expect(model(page)).toContainText("Bruttomodell ohne Kostenabzug");await input(page,"Startmonat des Modells").fill("2027-10");await noResult(page);await calculate(page);
  await expect(metric(model(page),"Eigene Einzahlungen")).toHaveText("300,00 €");await expect(metric(model(page),"Vollständiger Endwert im gewählten Modell")).toHaveText("300,00 €");
  await input(page,"Eigene monatliche Einzahlung in Euro").fill("0");await calculate(page);await expect(metric(model(page),"Vollständiger Endwert im gewählten Modell")).toHaveText("0,00 €");
});
test("A4B-03: three annual scenarios use independent fixed equity oracles", async({page})=>{
  await a4(page);await zeroForm(page,"2027-01","2027-12");await input(page,"Anfangskapital in Euro").fill("1000");await input(page,"Eigene monatliche Einzahlung in Euro").fill("0");
  for(const [i,value] of ["3","6","8"].entries())await input(page,`${names[i]}: Aktienrendite p.a. in %`).fill(value);
  await calculate(page);for(const [i,value] of ["1.030,00 €","1.060,00 €","1.080,00 €"].entries())await expect(metric(model(page,i),"Vollständiger Endwert im gewählten Modell")).toHaveText(value);
});
test("A4B-04: dated stress only hits equity, later own contributions survive", async({page})=>{
  await a4(page);await zeroForm(page);await input(page,"Anfangskapital in Euro").fill("1000");await page.getByLabel("Einmaligen Aktienmarkt-Stress aktivieren",{exact:true}).check();
  await input(page,"Ereignismonat des Aktien-Stress").fill("2027-02");await input(page,"Einmaliger Aktienkursverlust in %").fill("-30");await calculate(page);
  await expect(metric(model(page),"Einmaliger Aktien-Stressverlust")).toHaveText("330,00 €");await expect(metric(model(page),"Eigene Einzahlungen")).toHaveText("300,00 €");
  await expect(metric(model(page),"Vollständiger Endwert im gewählten Modell")).toHaveText("970,00 €");
  await input(page,"Modell-Aktienquote in %").fill("0");await noResult(page);await calculate(page);
  await expect(metric(model(page),"Einmaliger Aktien-Stressverlust")).toHaveText("0,00 €");await expect(metric(model(page),"Vollständiger Endwert im gewählten Modell")).toHaveText("1.300,00 €");
});
test("A4B-05: optional own one-off is dated; editing amount/date removes results",async({page})=>{
  await a4(page);await zeroForm(page);await page.getByLabel("Einmaligen eigenen Beitrag hinzufügen",{exact:true}).check();
  await input(page,"Einmaliger eigener Modellbeitrag in Euro").fill("500");await input(page,"Monat des einmaligen Modellbeitrags").fill("2027-02");await calculate(page);
  await expect(metric(model(page),"Eigene Einzahlungen")).toHaveText("800,00 €");await input(page,"Monat des einmaligen Modellbeitrags").fill("2027-03");await noResult(page);
  await calculate(page);await input(page,"Einmaliger eigener Modellbeitrag in Euro").fill("250");await noResult(page);
});
test("A4B-06: one hypothetical grant, unfunded reference and partial comparison",async({page})=>{
  await a4(page);await zeroForm(page,"2027-01","2028-12");await page.getByLabel("Einmalige manuelle Zulagenhypothese hinzufügen",{exact:true}).check();
  await input(page,"Betrag der manuellen Zulagenhypothese in Euro").fill("180");await input(page,"Hypothetischer Buchungsmonat der Zulage").fill("2028-05");
  await page.getByLabel("Ungeförderten ETF-/Fondssparplan vergleichen",{exact:true}).check();
  await page.getByLabel("Förderjahr, Betrag und Buchungsmonat dieser einmaligen",{exact:false}).check();await calculate(page);
  await expect(metric(model(page),"Separat spezifizierte Zulagen")).toHaveText("180,00 €");await expect(metric(model(page),"Vollständiger Endwert im gewählten Modell")).toHaveText("2.580,00 €");
  await expect(metric(model(page,0,true),"Separat spezifizierte Zulagen")).toHaveText("0,00 €");await expect(metric(model(page,0,true),"Vollständiger Endwert im gewählten Modell")).toHaveText("2.400,00 €");
  await expect(metric(page.getByTestId("capital-comparison").first(),"Vollständige Differenz Modell minus Referenz")).toHaveText("180,00 €");
  await expect(page.getByTestId("capital-results")).toContainText("Keine Nachsteuer- oder Verfügbarkeitsgleichheit");
  await input(page,"Zulagenabdeckung im Modell").selectOption("unknown");await input(page,"Offene Förderjahre, aufsteigend und kommagetrennt").fill("2028");
  await page.getByLabel("Förderjahr, Betrag und Buchungsmonat dieser einmaligen",{exact:false}).check();await calculate(page);
  await expect(metric(model(page),"Endwert des spezifizierten Szenarios")).toHaveText("2.580,00 €");await expect(metric(model(page),"Vollständiger Endwert im gewählten Modell")).toHaveText("Nicht belastbar");
  await expect(page.getByText("Vollständige Differenz Modell minus Referenz",{exact:true})).toHaveCount(0);await expect(page.getByTestId("capital-comparison").first()).toContainText("keine vollständige Differenz");
  await input(page,"Betrag der manuellen Zulagenhypothese in Euro").fill("200");await noResult(page);await expect(page.getByLabel("Förderjahr, Betrag und Buchungsmonat dieser einmaligen",{exact:false})).not.toBeChecked();
});
test("A4B-07: unconfirmed costs block trajectory; incompatible stages block comparison",async({page})=>{
  await a4(page);await zeroForm(page);await input(page,"Modell-Kostenmodus").selectOption("explicit");await calculate(page);
  await expect(metric(model(page),"Eigene Einzahlungen")).toHaveText("300,00 €");await expect(metric(model(page),"Vollständiger Endwert im gewählten Modell")).toHaveText("Nicht belastbar");
  await page.getByLabel("Ungeförderten ETF-/Fondssparplan vergleichen",{exact:true}).check();await page.getByLabel("Vollständigen hypothetischen Kostenpfad bestätigt; keine Herstellerkosten übernommen",{exact:true}).check();await calculate(page);
  await expect(page.getByTestId("capital-comparison").first()).toContainText("Nicht vollständig vergleichbar");await expect(page.getByText("Vollständige Differenz Modell minus Referenz",{exact:true})).toHaveCount(0);
  await input(page,"Referenz-Kostenmodus").selectOption("explicit");await page.getByLabel("Vollständigen hypothetischen Kostenpfad bestätigt; keine Herstellerkosten übernommen",{exact:true}).check();await page.getByLabel("Referenz: vollständigen hypothetischen Kostenpfad bestätigt; keine Herstellerkosten übernommen",{exact:true}).check();await calculate(page);
  await expect(metric(page.getByTestId("capital-comparison").first(),"Vollständige Differenz Modell minus Referenz")).toHaveText("0,00 €");
});
test("A4B-08: input errors focus fields; undated and dated domain issues remain visible",async({page})=>{
  await a4(page);await zeroForm(page);await input(page,"Anfangskapital in Euro").fill("0,001");await calculate(page);
  await expect(input(page,"Anfangskapital in Euro")).toHaveAttribute("aria-invalid","true");await expect(input(page,"Anfangskapital in Euro")).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("keine Rundung");await input(page,"Anfangskapital in Euro").fill("1000");
  await input(page,"Modell-Kostenmodus").selectOption("explicit");await input(page,"Jährliche modellierte Bestandsminderung in %").fill("100");await page.getByLabel("Vollständigen hypothetischen Kostenpfad bestätigt; keine Herstellerkosten übernommen",{exact:true}).check();await calculate(page);
  const issue=page.getByTestId("capital-results").locator(".retirement-issue").first();await issue.getByText("Prüfdetails",{exact:true}).click();await expect(issue).toContainText("cost_rate_total_loss_timing_required");await expect(issue).toContainText("ohne Monatszuordnung");
  await input(page,"Modell-Kostenmodus").selectOption("gross_unknown");await input(page,"Endmonat des Modells").fill("2027-01");await input(page,"Anfangskapital in Euro").fill("10000000000000");await input(page,"Eigene monatliche Einzahlung in Euro").fill("0");
  await input(page,`${names[0]}: Aktienrendite p.a. in %`).fill("0,0000000000006000000000000016500001");await calculate(page);
  await expect(page.getByTestId("capital-results").locator(".retirement-scenario-result").first()).toContainText("Monat: 2027-01");
  const dated=page.getByTestId("capital-results").locator(".retirement-issue").first();await dated.getByText("Prüfdetails",{exact:true}).click();await expect(dated).toContainText("precision_ambiguous");
});

for(const group of [0,1])test(`A4B-09: relevant visible field group ${group} invalidates synchronously`,async({page})=>{
  await a4(page);await zeroForm(page,"2027-01","2027-12");
  const changes=group===0?[["Startmonat des Modells","2027-02"],["Endmonat des Modells","2028-12"],["Anfangskapital in Euro","50"],["Eigene monatliche Einzahlung in Euro","120"],["Modell-Aktienquote in %","50"],["Ausgabeumfang","compact"]]
    :names.flatMap(name=>[[`${name}: Aktienrendite p.a. in %`,"0,5"],[`${name}: Rentenrendite p.a. in %`,"0,2"]]);
  for(const [label,value] of changes){await calculate(page);await expect(page.getByTestId("capital-results")).toBeVisible();if(label==="Ausgabeumfang")await input(page,label).selectOption(value);else await input(page,label).fill(value);await noResult(page);}
});
for(const group of [0,1])test(`A4B-09b: conditional assumption group ${group} invalidates only dependent confirmations`,async({page})=>{
  await a4(page);await zeroForm(page,"2027-01","2028-12");
  for(const label of ["Einmaligen eigenen Beitrag hinzufügen","Einmaligen Aktienmarkt-Stress aktivieren","Einmalige manuelle Zulagenhypothese hinzufügen","Ungeförderten ETF-/Fondssparplan vergleichen"])await page.getByLabel(label,{exact:true}).check();
  await input(page,"Einmaliger eigener Modellbeitrag in Euro").fill("10");await input(page,"Monat des einmaligen Modellbeitrags").fill("2027-02");
  await input(page,"Ereignismonat des Aktien-Stress").fill("2027-02");await input(page,"Betrag der manuellen Zulagenhypothese in Euro").fill("180");await input(page,"Hypothetischer Buchungsmonat der Zulage").fill("2028-05");
  await input(page,"Zulagenabdeckung im Modell").selectOption("unknown");await input(page,"Modell-Kostenmodus").selectOption("explicit");await input(page,"Referenz-Kostenmodus").selectOption("explicit");
  const changes=group===0?[["Einmaliger eigener Modellbeitrag in Euro","20"],["Monat des einmaligen Modellbeitrags","2027-03"],["Ereignismonat des Aktien-Stress","2027-03"],["Einmaliger Aktienkursverlust in %","-20"],["Jährliche modellierte Bestandsminderung in %","1"]]
    :[["Förderjahr der manuellen Zulagenhypothese","2028"],["Betrag der manuellen Zulagenhypothese in Euro","200"],["Hypothetischer Buchungsmonat der Zulage","2028-06"],["Offene Förderjahre, aufsteigend und kommagetrennt","2027,2028"],["Aktienquote der ungeförderten Referenz in %","50"],["Referenz: jährliche modellierte Bestandsminderung in %","1"]];
  for(const [label,value] of changes){
    await page.getByLabel("Förderjahr, Betrag und Buchungsmonat dieser einmaligen",{exact:false}).check();
    for(const prefix of ["Vollständigen","Referenz: vollständigen"])await page.getByLabel(`${prefix} hypothetischen Kostenpfad bestätigt; keine Herstellerkosten übernommen`,{exact:true}).check();
    await calculate(page);await expect(page.getByTestId("capital-results")).toBeVisible();await input(page,label).fill(value);await noResult(page);
    const affectsGrant = ["Förderjahr der manuellen Zulagenhypothese", "Betrag der manuellen Zulagenhypothese in Euro", "Hypothetischer Buchungsmonat der Zulage"].includes(label);
    await expect(page.getByLabel("Förderjahr, Betrag und Buchungsmonat dieser einmaligen",{exact:false})).toBeChecked({ checked: !affectsGrant });
    await expect(page.getByLabel("Vollständigen hypothetischen Kostenpfad bestätigt; keine Herstellerkosten übernommen",{exact:true})).toBeChecked({ checked: label !== "Jährliche modellierte Bestandsminderung in %" });
    await expect(page.getByLabel("Referenz: vollständigen hypothetischen Kostenpfad bestätigt; keine Herstellerkosten übernommen",{exact:true})).toBeChecked({ checked: label !== "Referenz: jährliche modellierte Bestandsminderung in %" });
  }
});
test("A4B-10: the advisor assessment preserves the separate legacy scenario and A/B invalidation",async({page})=>{
  await entry(page);
  await button(page,"A2 Sparen & Förderung").click();
  await openGrantEvidence(page);
  await openAnnualTarget(page);
  await input(page,"Jahresziel für das erste Kalenderjahr in Euro").fill("360");
  await input(page,"Wurde Ihre Förderberechtigung bereits geklärt?").selectOption("checked");
  await input(page,"Geprüfte unmittelbare Berechtigung").selectOption("direct_confirmed");
  await input(page,"Geprüfte Förderregelung").selectOption("new_confirmed");
  await input(page,"Geprüfte Vertragszuordnung").selectOption("single_eligible_confirmed");
  await input(page,"Gibt es Kinder, für die eine Kinderzulage infrage kommt?").selectOption("no");
  await input(page,"Für Person und Jahr geprüft: keine einzubeziehenden Kinder").check();
  await input(page,"Den geplanten Jahres-Eigenbeitrag für Person, Vertrag und Jahr fachlich als förderfähig geprüft").check();
  await expect(page.getByTestId("advisor-total-grant")).toHaveText("180,00 €");
  await button(page,"A4 Kapitalentwicklung").click();
  await openNeutralSettings(page);
  await expect(input(page,"Eigene monatliche Einzahlung in Euro")).toHaveValue("30,00");
  await calculate(page);
  await expect(metric(model(page),"Separat spezifizierte Zulagen")).toHaveText("0,00 €");
  await expect(metric(model(page),"Eigene Einzahlungen")).toHaveText("10.800,00 €");
  await button(page,"A2 Sparen & Förderung").click();
  await openAnnualTarget(page);
  await input(page,"Jahresziel für das erste Kalenderjahr in Euro").fill("600");
  await expect(page.getByTestId("grant-result")).toHaveCount(0);
  await button(page,"A4 Kapitalentwicklung").click();
  await noResult(page); await openNeutralSettings(page);
  await expect(input(page,"Eigene monatliche Einzahlung in Euro")).toHaveValue("50,00");
  await button(page,"A/B-Auswahl").click(); await button(page,"B – Bestehende Riester-Rente prüfen").click();
  await expect(page.getByRole("heading",{name:"B1 – Bestandsaufnahme",exact:true})).toBeVisible();
  await button(page,"A/B-Auswahl").click(); await button(page,"Neue Altersvorsorge planen").click();
  await button(page,"A4 Kapitalentwicklung").click(); await noResult(page);
});
for(const destination of ["Übersicht","Ergebnis & Export","Neustart"])test(`A4B-11: existing discard/cancel guard protects A4 at ${destination}`,async({page})=>{
  await a4(page);await zeroForm(page);await calculate(page);const before=await state(page);
  const action=()=>destination==="Neustart"?button(page,"Neue Berechnung starten").click():nav(page,destination).click();
  page.once("dialog",d=>d.dismiss());await action();await expect(metric(model(page),"Vollständiger Endwert im gewählten Modell")).toHaveText("300,00 €");expect(await state(page)).toEqual(before);
  page.once("dialog",d=>d.accept());await action();expect(await state(page)).toEqual(before);
  if(destination!=="Neustart")await nav(page,"Altersvorsorge").click();await button(page,"Neue Altersvorsorge planen").click();await button(page,"A4 Kapitalentwicklung").click();await noResult(page);
  await expect(input(page,"Endmonat des Modells")).toHaveValue("2056-12");
});
test("A4B-12: reload loses A3/A4 only, no storage or hidden persistence",async({page})=>{
  await a4(page);const before=await state(page);await zeroForm(page);await calculate(page);expect(await state(page)).toEqual(before);
  page.once("dialog",d=>d.accept());await page.reload();await nav(page,"Altersvorsorge").click();await button(page,"Neue Altersvorsorge planen").click();await button(page,"A4 Kapitalentwicklung").click();
  await noResult(page);await expect(input(page,"Endmonat des Modells")).toHaveValue("2056-12");expect(await state(page)).toEqual(before);expect(await page.evaluate(()=>indexedDB.databases())).toEqual([]);
});
test("A4B-13: full calendar compacts display, detail stop does not shorten horizon",async({page})=>{
  await a4(page);await zeroForm(page,"0100-01","9999-12");await input(page,"Eigene monatliche Einzahlung in Euro").fill("0,01");await calculate(page);
  await expect(metric(model(page),"Vollständiger Endwert im gewählten Modell")).toHaveText("1.188,00 €");
  await model(page).getByText(/Kapitalverlauf · 118800 Modellmonate/).click();await expect(model(page).locator("tbody tr")).toHaveCount(12);
  await expect(model(page)).toContainText("kompakte Ausgabe");await input(page,"Ausgabeumfang").selectOption("detailed");await calculate(page);
  await expect(page.getByTestId("capital-results")).toContainText("Kontrollierte Ressourcengrenze");await expect(page.getByTestId("neutral-model")).toHaveCount(0);await expect(input(page,"Endmonat des Modells")).toHaveValue("9999-12");
});
for(const width of [390,1440])test(`A4B-14: ${width}px keyboard, field/result focus, source and overflow evidence`,async({page},info)=>{
  await page.setViewportSize({width,height:1000});await page.goto("./");await nav(page,"Altersvorsorge").focus();await page.keyboard.press("Enter");await button(page,"Neue Altersvorsorge planen").focus();await page.keyboard.press("Enter");
  await button(page,"A3 Produktvergleich").focus();await page.keyboard.press("Enter");await expect(page.getByRole("heading",{name:"Produkte für Ihre Altersvorsorge",exact:true})).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await picture(page,info,`a3-${width}`);
  await button(page,"A4 Kapitalentwicklung").focus();await page.keyboard.press("Enter");await zeroForm(page);await input(page,"Anfangskapital in Euro").fill("1,001");await calculate(page);await expect(input(page,"Anfangskapital in Euro")).toBeFocused();
  await input(page,"Anfangskapital in Euro").fill("0");await calculate(page);await expect(page.locator(".retirement-capital > .retirement-result")).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await picture(page,info,`a4-${width}`);
});
test("A4B-15: existing cases, full JSON/XLSX/print and raw storage remain identical",async({page},info)=>{
  const a=outputCase(),b=planningCase();a.advisory.caseName="AP04b synthetischer Originalfall";b.advisory.caseName="AP04b synthetischer Nachbar";
  for(const item of [a,b])for(const id of item.advisory.modules)item.moduleStates[id]={status:"not_started",currentSlide:0,checklist:{},notes:"",updatedAt:item.updatedAt};
  const raw=JSON.stringify([a,b],null,2);await page.goto("./");await page.evaluate(({key,raw})=>localStorage.setItem(key,raw),{key:CASE_STORAGE_KEY,raw});await page.reload();
  await nav(page,"Beratungsfälle").click();await page.getByRole("button",{name:a.advisory.caseName,exact:false}).click();await nav(page,"Ergebnis & Export").click();
  async function outputs(tag:string){const download=page.waitForEvent("download");await page.getByRole("button",{name:/Vollständige Sicherung/}).click();const jp=info.outputPath(`${tag}.json`);await(await download).saveAs(jp);const json=JSON.parse(await readFile(jp,"utf8"));
    const xd=page.waitForEvent("download");await page.getByRole("button",{name:/Excel-Arbeitsmappe/}).click();const xp=info.outputPath(`${tag}.xlsx`);await(await xd).saveAs(xp);const wb=XLSX.read(await readFile(xp),{type:"buffer"});
    return{case:json.case,sheets:Object.fromEntries(wb.SheetNames.map(n=>[n,XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,defval:null})])),print:await page.locator(".print-document").textContent()};}
  const before=await state(page),exportBefore=await outputs("before");await nav(page,"Altersvorsorge").click();await button(page,"Neue Altersvorsorge planen").click();await button(page,"A4 Kapitalentwicklung").click();await zeroForm(page);await calculate(page);
  expect(await state(page)).toEqual(before);page.once("dialog",d=>d.accept());await nav(page,"Ergebnis & Export").click();expect(await outputs("after")).toEqual(exportBefore);expect(await state(page)).toEqual(before);
  expect(await page.evaluate(key=>localStorage.getItem(key),CASE_STORAGE_KEY)).toBe(raw);expect(exportBefore.case.schemaVersion).toBe(11);
});

const n1Confirmations = [
  "Förderjahr, Betrag und Buchungsmonat dieser einmaligen rein hypothetischen Zulage bestätigt",
  "Vollständigen hypothetischen Kostenpfad bestätigt; keine Herstellerkosten übernommen",
  "Referenz: vollständigen hypothetischen Kostenpfad bestätigt; keine Herstellerkosten übernommen",
  "Die sichtbaren neutralen Modellannahmen für diesen aktuellen Snapshot bewusst bestätigt",
] as const;
const n1Stale = (page: Page) => page.getByRole("status").filter({ hasText: "Die bisherige Vorschau ist veraltet" });
const n1Value = (page: Page) => metric(model(page), "Vollständiger Endwert im gewählten Modell");

async function n1Confirm(page: Page) {
  for (const label of n1Confirmations) await input(page, label).check();
  await calculate(page);
}

async function n1CapitalSetup(page: Page) {
  await zeroForm(page);
  await input(page, "Einmalige manuelle Zulagenhypothese hinzufügen").check();
  await input(page, "Betrag der manuellen Zulagenhypothese in Euro").fill("0");
  await input(page, "Hypothetischer Buchungsmonat der Zulage").fill("2027-02");
  await input(page, "Einmaligen Aktienmarkt-Stress aktivieren").check();
  await input(page, "Ereignismonat des Aktien-Stress").fill("2027-01");
  await input(page, "Einmaliger Aktienkursverlust in %").fill("0");
  await input(page, "Modell-Kostenmodus").selectOption("explicit");
  await input(page, "Ungeförderten ETF-/Fondssparplan vergleichen").check();
  await input(page, "Referenz-Kostenmodus").selectOption("explicit");
  await n1Confirm(page);
  await expect(n1Value(page)).toHaveText("300,00 €");
}

for (const [id, steps] of [
  ["N01", ["A3 Produktvergleich", "A4 Kapitalentwicklung"]],
  ["N02", ["A4 Kapitalentwicklung"]],
  ["N07", ["A1 Fördercheck", "A2 Sparen & Förderung", "A4 Kapitalentwicklung"]],
] as const) {
  test(`R85-N1-${id}: only navigating preserves all four confirmations and the validated result`, async ({ page }) => {
    await a4(page);
    await n1CapitalSetup(page);
    for (const step of steps) await button(page, step).click();
    await expect(n1Value(page)).toHaveText("300,00 €");
    for (const label of n1Confirmations) await expect(input(page, label)).toBeChecked();
    await expect(n1Stale(page)).toHaveCount(0);
  });
}

for (const change of ["product", "orientation"] as const) {
  test(`R85-N1-N03/N04/N06: changing ${change} revokes confirmations until a valid new result`, async ({ page }) => {
    await a4(page);
    await n1CapitalSetup(page);
    await button(page, "A3 Produktvergleich").click();
    if (change === "orientation") {
      await button(page, "Passendes Produkt finden").click();
      await page.getByLabel("Beitragsgarantie", { exact: true }).selectOption("atLeast80");
    } else {
      await button(page, "Produkte vergleichen").click();
      await page.getByTestId("product-basis").getByRole("checkbox").check();
    }
    await button(page, "A4 Kapitalentwicklung").click();
    await expect(page.getByTestId("capital-results")).toHaveCount(0);
    for (const label of n1Confirmations) await expect(input(page, label)).not.toBeChecked();
    await expect(n1Stale(page)).toBeVisible();
    for (const [label, value] of [
      ["Startmonat des Modells", "2027-01"], ["Endmonat des Modells", "2027-03"],
      ["Eigene monatliche Einzahlung in Euro", "100"], ["Modell-Aktienquote in %", "100"],
      ["Mittlere Marktannahme: Aktienrendite p.a. in %", "0"],
      ["Ereignismonat des Aktien-Stress", "2027-01"], ["Einmaliger Aktienkursverlust in %", "0"],
      ["Betrag der manuellen Zulagenhypothese in Euro", "0"], ["Hypothetischer Buchungsmonat der Zulage", "2027-02"],
      ["Jährliche modellierte Bestandsminderung in %", "0"], ["Referenz: jährliche modellierte Bestandsminderung in %", "0"],
    ]) await expect(input(page, label)).toHaveValue(value);
    await calculate(page);
    await expect(page.getByRole("alert")).toContainText("Eingabe korrigieren");
    await expect(n1Stale(page)).toBeVisible();
    await n1Confirm(page);
    await expect(n1Value(page)).toHaveText("300,00 €");
    await expect(n1Stale(page)).toHaveCount(0);
  });
}

test("R85-N1-N05/N08: same orientation preserves A4 until explicitly switching to B", async ({ page }) => {
  await a4(page);
  await button(page, "A3 Produktvergleich").click();
  await button(page, "Passendes Produkt finden").click();
  const preferred = page.getByLabel("Beitragsgarantie", { exact: true });
  await preferred.selectOption("atLeast80");
  await button(page, "A4 Kapitalentwicklung").click();
  await n1CapitalSetup(page);
  await button(page, "A3 Produktvergleich").click();
  await expect(preferred).toHaveValue("atLeast80");
  await preferred.selectOption("atLeast80");
  await button(page, "A4 Kapitalentwicklung").click();
  await expect(n1Value(page)).toHaveText("300,00 €");
  for (const label of n1Confirmations) await expect(input(page, label)).toBeChecked();
  await expect(n1Stale(page)).toHaveCount(0);

  await button(page, "A/B-Auswahl").click();
  page.once("dialog", dialog => dialog.accept());
  await button(page, "B – Bestehende Riester-Rente prüfen").click();
  await expect(page.getByRole("heading", { name: "B1 – Bestandsaufnahme", exact: true })).toBeVisible();
  await button(page, "A/B-Auswahl").click();
  await button(page, "Neue Altersvorsorge planen").click();
  await button(page, "A4 Kapitalentwicklung").click();
  await expect(page.getByTestId("capital-results")).toHaveCount(0);
  for (const label of n1Confirmations) await expect(input(page, label)).not.toBeChecked();
});
