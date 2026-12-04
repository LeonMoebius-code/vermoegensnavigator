import { expect, test, type Page } from "@playwright/test";
import { enterStep, retirementButton, retirementInput } from "./ap04b-ux2-helpers";

async function enter(page: Page) {
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: /Altersvorsorge/ }).click();
  await retirementButton(page, "Neue Altersvorsorge planen").click();
}

test("AVD A1/A2: Sonderfragen, gemeinsamer Beitrag und beide Endmonate im Konflikt", async ({ page }) => {
  await enter(page);
  await retirementInput(page, "Geburtsjahr (optional)").fill("1980");
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("self");
  await expect(page.getByLabel(/Erzielen Sie Einkünfte aus Gewerbe/)).toBeVisible();
  await page.getByLabel(/Erzielen Sie Einkünfte aus Gewerbe/).selectOption("yes");
  await expect(page.getByTestId("funding-orientation")).toHaveText("Sie sind unmittelbar zulagenberechtigt");
  await retirementButton(page, "Weiter zur Beitragsplanung").click();

  await retirementInput(page, "Monatsrate in Euro").fill("125,47");
  await retirementButton(page, "Berateransicht").click();
  await expect(retirementInput(page, "Monatsrate in Euro")).toHaveValue("125,47");
  await retirementButton(page, "Kundenansicht").click();
  await expect(page.getByTestId("a2-own")).toHaveText("1.505,64 €");
  await retirementButton(page, "Berateransicht").click();

  await page.getByText("Sparende und Bewertung getrennt festlegen", { exact: true }).click();
  await retirementInput(page, "Geburtsmonat").selectOption("4");
  await retirementInput(page, "Beitragsende direkt annehmen").fill("2047-01");
  await retirementButton(page, "Diesen Monat übernehmen").click();
  await retirementInput(page, "Spar-Endalter").fill("68");
  await expect(page.getByRole("status").filter({ hasText: "Konflikt:" })).toContainText("gesetzter Monat 2047-01, neu abgeleitet 2048-03");
  await expect(page.getByTestId("a2-own")).toHaveText("Offen");
  await enterStep(page, "A4");
  await expect(page.getByTestId("premium-comparison")).toHaveCount(0);
  await expect(page.getByText(/Endmonatkonflikt in A2/)).toBeVisible();
  await page.getByText("Sparende und Auszahlbeginn", { exact: true }).click();
  await retirementButton(page, "Neu abgeleiteten Endmonat übernehmen").click();
  await expect(page.getByRole("figure", { name: "Kapitalverlauf nach Szenario" })).toBeVisible();
});

async function direct(page: Page, birthYear: string, child: boolean) {
  await enter(page);
  await retirementInput(page, "Geburtsjahr (optional)").fill(birthYear);
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("employee");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption(child ? "yes" : "no");
  if (child) await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill("1");
}

test("A2 Rechner: freie Rate, Regler, Schnellwahl und Günstigerprüfung 2027/2028", async ({ page }) => {
  await direct(page, "1980", false);
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  const rate = retirementInput(page, "Monatsrate in Euro");
  const own = page.getByTestId("a2-own"), grant = page.getByTestId("a1-base-grant"), total = page.getByTestId("total-inflow");
  const tax = retirementInput(page, "Grenzsteuersatz bei Einzelveranlagung in %");
  await rate.fill("0");
  await retirementButton(page, "+ Einmalzahlung ergänzen").click();
  await retirementInput(page, "Einmalzahlung in Euro").fill("119");
  await expect(own).toHaveText("119,00 €");
  await expect(grant).toHaveText("0,00 €");
  await retirementButton(page, "Einmalzahlung entfernen").click();
  await page.getByRole("button", { name: /Mindestbeitrag/ }).click();
  await expect(own).toHaveText("120,00 €");
  await expect(grant).toHaveText("60,00 €");
  await expect(total).toHaveText("180,00 €");
  await rate.fill("30");
  await expect(own).toHaveText("360,00 €");
  await expect(grant).toHaveText("180,00 €");
  await expect(total).toHaveText("540,00 €");
  await expect(page.getByText("50 %", { exact: true })).toBeVisible();
  await expect(page.getByText("Sparende und Bewertung getrennt festlegen", { exact: true })).not.toBeVisible();
  await expect(page.getByText("Beraterprüfung: Förderung und Sonderfälle", { exact: true })).not.toBeVisible();
  await tax.fill("40");
  await expect(page.getByTestId("a2-tax")).toHaveText("ca. 36,00 €");
  await tax.fill("30");
  await expect(page.getByTestId("a2-tax")).toHaveText("ca. 0,00 €");
  const slider = page.getByRole("slider", { name: "Monatsrate einstellen" });
  await slider.press("ArrowRight");
  await expect(rate).toHaveValue("31,00");
  await expect(grant).toHaveText("183,00 €");
  await page.getByRole("button", { name: /Volle Grundzulage/ }).click();
  await expect(rate).toHaveValue("150,00");
  await expect(own).toHaveText("1.800,00 €");
  await expect(grant).toHaveText("540,00 €");
  await expect(total).toHaveText("2.340,00 €");
  await tax.fill("40");
  await expect(page.getByTestId("a2-tax")).toHaveText("ca. 396,00 €");
  await retirementInput(page, "Sparbeginn").fill("2028-07");
  await expect(rate).toHaveValue("300,00");
  await expect(page.getByRole("heading", { name: "Ihr Beitrag 2028" })).toBeVisible();
  await expect(total).toHaveText("2.340,00 €");
  await expect(page.getByTestId("a2-tax")).toHaveText("ca. 396,00 €");
  await enterStep(page, "A1");
  await expect(retirementInput(page, "Berufsgruppe im Beitragsjahr")).toHaveValue("employee");
});

test("A2 Rechner: Teiljahre, Kinderlaufzeit, Einmalzahlung und einziger Bonus werden automatisch in A4 wirksam", async ({ page }) => {
  await direct(page, "2004", true);
  await retirementInput(page, "Haben Sie den einmaligen Berufseinsteigerbonus bereits erhalten?").selectOption("no");
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  await retirementInput(page, "Sparbeginn").fill("2027-07");
  await retirementInput(page, "Spar-Endalter").fill("25");
  await retirementInput(page, "Geburtsmonat").selectOption("4");
  await expect(page.getByText("03/2029", { exact: true })).toBeVisible();
  await retirementInput(page, "Monatsrate in Euro").fill("30");
  await retirementButton(page, "+ Einmalzahlung ergänzen").click();
  await expect(retirementInput(page, "Monat der Einmalzahlung")).toHaveValue("2027-07");
  await retirementInput(page, "Einmalzahlung in Euro").fill("60");
  await retirementInput(page, "Letztes Kindergeldjahr").fill("2028");
  await expect(page.getByTestId("a2-own")).toHaveText("240,00 €");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("120,00 €");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("240,00 €");
  await expect(page.getByTestId("a1-bonus")).toHaveText("200,00 €");
  await expect(page.getByTestId("total-inflow")).toHaveText("800,00 €");
  await retirementInput(page, "Grenzsteuersatz bei Einzelveranlagung in %").fill("40");
  await retirementInput(page, "Monatsrate in Euro").fill("290");
  await expect(page.getByTestId("total-inflow")).toHaveText("2.840,00 €");
  await expect(page.getByTestId("a2-tax")).toHaveText("ca. 216,00 €");
  await retirementInput(page, "Monatsrate in Euro").fill("30");
  await enterStep(page, "A4");
  await retirementInput(page, "Jährliche Bruttogesamtrendite in %").fill("0");
  const row = page.getByTestId("premium-comparison").getByRole("row", { name: /Mit modellierten Zulagen 0 %/ });
  await expect(row).toContainText("1.730,00 €");
  await enterStep(page, "A2");
  await retirementInput(page, "Letztes Kindergeldjahr").fill("2027");
  await enterStep(page, "A4");
  await expect(row).toContainText("1.430,00 €");
  await enterStep(page, "A2");
  await retirementButton(page, "Einmalzahlung entfernen").click();
  await expect(page.getByTestId("total-inflow")).toHaveText("650,00 €");
  await enterStep(page, "A4");
  await expect(row).toContainText("1.280,00 €");
});

const modeledRow = (page: Page) => page.getByTestId("premium-comparison").getByRole("row", { name: /Mit modellierten Zulagen 0 %/ });
const partialCapital = (page: Page) => page.locator(".avd-headline-result > div")
  .filter({ has: page.getByText("Berechenbarer Teil", { exact: true }) });

async function setDirectTerm(page: Page, end: string) {
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  await retirementButton(page, "Sparmonat direkt festlegen").click();
  await retirementInput(page, "Letzter Sparmonat").fill(end);
}

test("A2 HOLD 1: ein widersprüchliches Kindergeld-Endjahr bleibt korrigierbar und sperrt nur den betroffenen Anteil", async ({ page }) => {
  await direct(page, "1980", true);
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill("2");
  await setDirectTerm(page, "2028-12");
  await retirementInput(page, "Monatsrate in Euro").fill("30");
  const first = retirementInput(page, "Letztes Kindergeldjahr · Kind 1");
  const second = retirementInput(page, "Letztes Kindergeldjahr · Kind 2");
  await first.fill("2027");
  await second.fill("2026");
  await expect(second).toHaveAttribute("aria-invalid", "true");
  await expect(second).toHaveAccessibleDescription(/Kinderzulage ist für 2027 angegeben/);
  await expect(first).toHaveAttribute("aria-invalid", "false");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("300,00 € berechenbar · Rest offen");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("180,00 €");
  await expect(page.getByTestId("total-grant")).toHaveCount(0);
  await enterStep(page, "A4");
  await retirementInput(page, "Jährliche Bruttogesamtrendite in %").fill("0");
  await expect(modeledRow(page).getByRole("cell").last()).toHaveText("Offen");
  await expect(partialCapital(page)).toContainText("1.380,00 €");

  await retirementButton(page, "Förderplan in A2 bearbeiten").click();
  await second.fill("2028");
  await expect(second).toHaveAttribute("aria-invalid", "false");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("600,00 €");
  await enterStep(page, "A4");
  await expect(modeledRow(page)).toContainText("1.980,00 €");
  await expect(partialCapital(page)).toHaveCount(0);

  await enterStep(page, "A2");
  await retirementInput(page, "Sparbeginn").fill("2028-01");
  await expect(first).toHaveAttribute("aria-invalid", "true");
  await expect(first).toHaveAccessibleDescription(/Kinderzulage ist für 2028 angegeben/);
  await first.clear();
  await expect(page.getByTestId("a1-child-grant")).toHaveText("600,00 €");
});

test("A4 HOLD 2: offene Kinderzuordnung lässt den Endwert offen und erhält die Grundzulage", async ({ page }) => {
  await direct(page, "1980", true);
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").clear();
  await setDirectTerm(page, "2027-12");
  await retirementInput(page, "Monatsrate in Euro").fill("30");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("Offen");
  await enterStep(page, "A4");
  await retirementInput(page, "Jährliche Bruttogesamtrendite in %").fill("0");
  await expect(modeledRow(page).getByRole("cell").last()).toHaveText("Offen");
  await expect(partialCapital(page)).toContainText("540,00 €");
  await expect(page.getByText("Einzelne Zulagen sind in A2 noch offen. Die Vorschau zeigt den berechenbaren Teil.")).toBeVisible();
  await expect(page.locator(".avd-capital-build")).toContainText("Berechenbare Zulagen180,00 €");
  await expect(retirementButton(page, "Modellvergleich fixieren")).toHaveCount(0);

  await retirementButton(page, "Förderplan in A2 bearbeiten").click();
  await retirementInput(page, "Anzahl Ihnen zugeordneter Kinder").fill("0");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("0,00 €");
  await enterStep(page, "A4");
  await expect(modeledRow(page).getByRole("cell").last()).toHaveText("540,00 €");
  await expect(partialCapital(page)).toHaveCount(0);
  await expect(retirementButton(page, "Modellvergleich fixieren")).toBeVisible();
});

test("A4 HOLD 2: eine offene Grundzulage im letzten Teiljahr bleibt trotz vollständigem Startjahr offen", async ({ page }) => {
  await direct(page, "1980", false);
  await setDirectTerm(page, "2028-05");
  await retirementInput(page, "Monatsrate in Euro").fill("30,01");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("180,03 €");
  await expect(page.getByTestId("total-grant")).toHaveText("180,03 €");
  await enterStep(page, "A4");
  await retirementInput(page, "Jährliche Bruttogesamtrendite in %").fill("0");
  await expect(modeledRow(page).getByRole("cell").last()).toHaveText("Offen");
  await expect(partialCapital(page)).toContainText("690,20 €");
  await retirementInput(page, "Monatsrate in Euro").fill("30");
  await expect(modeledRow(page).getByRole("cell").last()).toHaveText("765,00 €");
  await expect(partialCapital(page)).toHaveCount(0);
});

test("A2 Rechner: mittelbare Förderung, offene Partnerangabe und Vertragsgrenze", async ({ page }) => {
  await enter(page);
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("none");
  await page.getByLabel(/Leben Sie in einer Ehe/).selectOption("yes");
  await retirementInput(page, "Ist Ihre Partnerin oder Ihr Partner unmittelbar zulagenberechtigt?").selectOption("new");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("yes");
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill("1");
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  await retirementInput(page, "Letzter Sparmonat").fill("2027-12");
  await retirementInput(page, "Monatsrate in Euro").fill("10");
  await expect(page.getByTestId("a2-own")).toHaveText("120,00 €");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("Offen");
  await enterStep(page, "A4");
  await retirementInput(page, "Jährliche Bruttogesamtrendite in %").fill("0");
  await expect(modeledRow(page).getByRole("cell").last()).toHaveText("Offen");
  await expect(partialCapital(page)).toContainText("120,00 €");
  await enterStep(page, "A2");
  await page.getByLabel(/Förderfähiger Jahresbeitrag der Partnerin/).fill("120");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("60,00 €");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("120,00 €");
  await expect(page.getByTestId("total-inflow")).toHaveText("300,00 €");
  await enterStep(page, "A1");
  await page.getByLabel(/Förderfähiger Jahresbeitrag Ihrer Partnerin/).fill("1800");
  await enterStep(page, "A2");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("175,00 €");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("300,00 €");
  await expect(page.getByTestId("a2-tax")).toHaveText("Offen");
  await retirementInput(page, "Monatsrate in Euro").fill("0");
  await retirementButton(page, "+ Einmalzahlung ergänzen").click();
  await retirementInput(page, "Einmalzahlung in Euro").fill("119");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("0,00 €");
  await expect(page.getByTestId("total-inflow")).toHaveText("119,00 €");
  await retirementButton(page, "Einmalzahlung entfernen").click();
  await retirementInput(page, "Monatsrate in Euro").fill("10");
  await enterStep(page, "A1");
  await page.getByLabel(/Förderfähiger Jahresbeitrag Ihrer Partnerin/).fill("119");
  await enterStep(page, "A2");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("0,00 €");
  await expect(page.getByTestId("total-inflow")).toHaveText("120,00 €");
  await enterStep(page, "A4");
  await expect(page.getByTestId("premium-comparison").getByRole("row", { name: /Ohne Zulagen 0 %/ })).toContainText("120,00 €");
  await expect(partialCapital(page)).toHaveCount(0);
  await enterStep(page, "A1");
  await page.getByLabel(/Förderfähiger Jahresbeitrag Ihrer Partnerin/).fill("1800");
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill("0");
  await enterStep(page, "A2");
  await expect(page.getByTestId("total-inflow")).toHaveText("295,00 €");
  await enterStep(page, "A1");
  await page.getByLabel("Weiteren Vertrag im selben Jahr fördern lassen").check();
  await enterStep(page, "A2");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("Offen");
  await expect(page.getByText("Die Zulagenzuordnung bei mehreren Verträgen ist offen.")).toBeVisible();
  await enterStep(page, "A4");
  await expect(page.getByTestId("premium-comparison")).not.toContainText("Mit modellierten Zulagen");
});

test("AVD A3: gemeinsamer Zwei- und Drei-Produktvergleich, offene Werte bleiben sichtbar", async ({ page }) => {
  await enter(page);
  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  const overview = page.locator(".avd-product-overview");
  await expect(overview.getByRole("checkbox")).toHaveCount(6);
  await overview.getByRole("checkbox", { name: /UniVorsorge Basis/ }).check();
  await overview.getByRole("checkbox", { name: /UniVorsorge Pro/ }).check();
  await retirementButton(page, "Direktvergleich öffnen").click();
  await expect(page.getByRole("list", { name: "Gewählte Alternativen" }).getByRole("listitem")).toHaveCount(2);
  await page.getByRole("checkbox", { name: "Nur Unterschiede anzeigen" }).check();
  await expect(page.getByRole("heading", { name: "Auszahlplan", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Effektivkosten p. a." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lebenslange Rente", exact: true })).toHaveCount(0);
  await page.getByText("Gemeinsame Merkmale ansehen", { exact: true }).click();
  await expect(page.locator(".avd-shared-facts").getByText("Ja, fondsgebunden", { exact: false })).toBeVisible();
  await retirementButton(page, "Zurück zur Produktauswahl").click();
  await overview.getByRole("checkbox", { name: /AltersvorsorgeDepot standard/ }).check();
  await retirementButton(page, "Direktvergleich öffnen").click();
  await expect(page.getByRole("list", { name: "Gewählte Alternativen" }).getByRole("listitem")).toHaveCount(3);
  await page.getByRole("checkbox", { name: "Nur Unterschiede anzeigen" }).check();
  await expect(page.getByRole("heading", { name: "Auszahlplan", exact: true })).toBeVisible();
  await enterStep(page, "A4");
  await retirementButton(page, "Wirtschaftlicher Vergleich").click();
  await expect(page.getByText("Produkte im Vergleich · 3 von 3")).toBeVisible();
  await expect(page.getByText(/keine Tarif- und Kostenwerte/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Berichtsausgabe" })).toHaveCount(0);
});

test("AVD A4: Szenario, exakte Rendite, negativer Kapitalaufbau, Wertbasis und Tastatur", async ({ page }) => {
  await enter(page);
  await enterStep(page, "A4");
  const figure = page.getByRole("figure", { name: "Kapitalverlauf nach Szenario" });
  const scenarios = page.getByRole("group", { name: "Renditeszenarien anzeigen" });
  await expect(scenarios.getByRole("button")).toHaveCount(3);
  await expect(scenarios.getByRole("button", { name: /^6 % p\. a\./ })).toHaveAttribute("aria-pressed", "true");
  await scenarios.getByRole("button", { name: /^9 % p\. a\./ }).click();
  await expect(figure.getByRole("listitem").filter({ hasText: /^9 % · gewählt$/ })).toBeVisible();
  const rate = retirementInput(page, "Jährliche Bruttogesamtrendite in %");
  await rate.fill("6,23");
  await expect(scenarios.getByRole("button", { name: /^9,23 % p\. a\./ })).toHaveAttribute("aria-pressed", "true");
  const explore = figure.getByRole("slider", { name: /Monatswerte erkunden/ });
  await explore.focus();
  await page.keyboard.press("Home");
  await expect(explore).toHaveAttribute("aria-valuetext", /^01\/2027/);
  await page.keyboard.press("ArrowRight");
  await expect(explore).toHaveAttribute("aria-valuetext", /^02\/2027/);

  await page.getByText("Wertetabelle · Kapitalverlauf nach Szenario", { exact: true }).click();
  await expect(figure.getByRole("table").getByRole("row", { name: /^02\/2027/ })).toBeVisible();
  await rate.fill("-8");
  await expect(page.locator(".avd-capital-build > dl > div").filter({ hasText: "Wertentwicklung" })).toContainText(/-\d/);
  await retirementButton(page, "Kaufkraft").click();
  await retirementInput(page, "Preisbezugsmonat · optional").fill("2027-02");
  await expect(page.getByText(/Kaufkraft in Preisen von 02\/2027/)).toBeVisible();
  await retirementInput(page, "Inflationsannahme pro Jahr in %").fill("-100");
  await expect(figure).toHaveCount(0);
  await expect(page.getByText(/Inflationsannahme über −100/)).toBeVisible();
  await retirementButton(page, "Nominal").click();
  await expect(figure).toBeVisible();
});


test("R90-N3: anbieterübergreifender Filter und Rückkehr zur vollständigen Matrix", async ({ page }) => {
  await enter(page);
  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  const overview = page.locator(".avd-product-overview");
  await overview.getByRole("checkbox", { name: /UniVorsorge Basis/ }).check();
  await overview.getByRole("checkbox", { name: /AltersvorsorgeDepot standard/ }).check();
  await retirementButton(page, "Direktvergleich öffnen").click();
  const toggle = page.getByRole("checkbox", { name: "Nur Unterschiede anzeigen" });
  const rows = page.locator(".retirement-product-row");
  const protection = page.getByRole("heading", { name: "Beitragsgarantie", exact: true });
  const assertFilter = async () => {
    await expect(rows).toHaveCount(15);
    await toggle.check();
    await expect(rows).toHaveCount(14);
    await expect(protection).toHaveCount(0);
    await page.getByText("Gemeinsame Merkmale ansehen", { exact: true }).click();
    await expect(page.locator(".avd-shared-facts")).toContainText("Keine Beitragsgarantie");
    await expect(page.getByRole("heading", { name: "Auszahlplan", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Effektivkosten p. a." })).toBeVisible();
    await toggle.uncheck();
    await expect(protection).toBeVisible();
    await expect(rows).toHaveCount(15);
  };
  await assertFilter();
  await retirementButton(page, "Zurück zur Produktauswahl").click();
  await overview.getByRole("checkbox", { name: /AltersvorsorgeDepot individuell/ }).check();
  await retirementButton(page, "Direktvergleich öffnen").click();
  await assertFilter();
});

test("AVD A3: shared comparison, adviser details and separate tax estimate across A2 and A4", async ({ page }) => {
  await direct(page, "1980", false);
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  await retirementInput(page, "Monatsrate in Euro").fill("30");
  await retirementInput(page, "Grenzsteuersatz bei Einzelveranlagung in %").fill("40");
  await expect(page.getByTestId("total-inflow")).toHaveText("540,00 €");
  await expect(page.getByTestId("a2-tax")).toHaveText("ca. 36,00 €");
  await retirementButton(page, "Weiter zum Produktvergleich").click();
  await retirementButton(page, "Produkte vergleichen").click();
  const matrix = page.getByRole("region", { name: "Sechs Produkte im Überblick" });
  await expect(matrix.getByRole("article")).toHaveCount(6);
  await expect(page.getByRole("radio")).toHaveCount(0);
  for (const id of ["basis", "pro"]) await matrix.getByTestId(`product-${id}`).getByRole("checkbox").check();
  await retirementButton(page, "Direktvergleich öffnen").click();
  const comparison = page.getByRole("region", { name: "Ihre Produkte im Vergleich" });
  const differences = comparison.getByRole("checkbox", { name: "Nur Unterschiede anzeigen" });
  await differences.check();
  const basis = comparison.getByText("Details und Quellen · UniVorsorge Basis", { exact: true });
  await basis.click();
  const adviserDetails = comparison.getByText("Fachliche Anlagedetails und Kostenstatus").first();
  await expect(adviserDetails).toHaveCount(0);
  await retirementButton(page, "Berateransicht").click();
  await expect(adviserDetails).toBeVisible();
  await adviserDetails.click();
  await retirementButton(page, "Kundenansicht").click();
  await expect(adviserDetails).toHaveCount(0);
  await expect(differences).toBeChecked();
  await expect(comparison.getByText("Gemeinsame Merkmale ansehen")).toBeVisible();
  await expect(comparison.getByRole("list", { name: "Gewählte Alternativen" }).getByRole("listitem")).toHaveCount(2);
  await basis.locator("..").getByText("Herstellerquellen", { exact: true }).click();
  await expect(basis.locator("..").getByRole("link", { name: "Herstellerquelle zur Auszahlung" })).toBeVisible();
  await retirementButton(page, "Zurück zur Produktauswahl").click();
  await retirementButton(page, "Zurück zu Sparen & Förderung").click();
  await expect(retirementInput(page, "Monatsrate in Euro")).toHaveValue("30");
  await expect(page.getByTestId("total-inflow")).toHaveText("540,00 €");
  await expect(page.getByTestId("a2-tax")).toHaveText("ca. 36,00 €");
  await retirementButton(page, "Weiter zum Produktvergleich").click();
  await expect(matrix.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await retirementButton(page, "Weiter zur Kapitalentwicklung").click();
  await expect(retirementInput(page, "Monatsrate in Euro")).toHaveValue("30");
  await retirementButton(page, "Wirtschaftlicher Vergleich").click();
  await expect(page.getByText("Produkte im Vergleich · 2 von 3")).toBeVisible();
  await expect(page.getByText(/keine Tarif- und Kostenwerte/)).toBeVisible();
});
