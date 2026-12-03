import { expect, test, type Page } from "@playwright/test";
import { enterStep, retirementButton, retirementInput } from "./ap04b-ux2-helpers";
import { emptyProductCriteria, products, sharedComparisonFacts, type ProductCriteria } from "../../app/presentation/retirement/product-finder-data";
import { evaluateFinder, finderQuestions, suggestedProducts } from "../../app/presentation/retirement/product-finder";

const ids = (entries: ReturnType<typeof evaluateFinder>["main"]) => entries.map(({ product }) => product.id);
const choice = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const press = (page: Page, name: string) => retirementButton(page, name).click();

async function openA3(page: Page) {
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: "Altersvorsorge" }).click();
  await press(page, "Neue Altersvorsorge planen");
  await enterStep(page, "A3");
}

test("AVD-A3-F01: hard criteria, wishes, unknown evidence, equality and timeline", () => {
  const criteria = (input: Partial<ProductCriteria>) => ({ ...emptyProductCriteria, ...input });
  const result = (input: Partial<ProductCriteria>) => evaluateFinder(criteria(input), {});
  const scoped = { protection: "atLeast80", payout: "annuity", investment: "etf", investmentRequired: true, scope: "fund" } as const;
  expect(ids(result(scoped).main)).toEqual([]);
  expect(ids(result(scoped).review)).toEqual(["ruv-garantie-80"]);
  expect(result(scoped).review[0].criteria.map(check => check.status)).toEqual(["supported", "conditional", "supported"]);
  expect(result({ ...scoped, scope: "whole" }).review).toEqual([]);
  expect(result({ ...scoped, scope: "whole" }).unfit).toHaveLength(6);
  expect(result({ protection: "full", payout: "annuity" }).unfit).toHaveLength(6);
  expect(ids(result({ protection: "atLeast80" }).main)).toEqual(["garantie", "ruv-garantie-80"]);
  expect(ids(result({ protection: "none" }).alternatives)).toEqual(products.map(product => product.id));
  const guaranteedExcluded = result({ protection: "exclude" });
  expect(ids(guaranteedExcluded.main)).toEqual(["basis", "ruv-standard", "pro", "ruv-individuell"]);
  expect(suggestedProducts(guaranteedExcluded)).toEqual([]);
  expect(ids(result({ investment: "weight", investmentRequired: true, scope: "whole" }).main))
    .toEqual(["basis", "ruv-standard", "ruv-individuell"]);
  expect(ids(result({ investment: "etf" }).main)).toEqual(["ruv-individuell"]);
  expect(ids(result({ stabilization: "yes" }).main)).toEqual(["basis", "pro"]);
  expect(ids(result({ stabilization: "no" }).main)).toEqual(["basis"]);
  expect(finderQuestions(criteria({ protection: "full", investment: "etf" }), {})).toEqual(["protection", "investment", "payout"]);
  expect(finderQuestions(criteria(scoped), {})).toEqual(["protection", "investment", "payout", "scope"]);
  expect(finderQuestions(criteria({ payout: "annuity" }), {})).not.toContain("stabilization");
  const short = evaluateFinder(criteria({ protection: "full" }), { start: "2027-01", payout: "2031-12" });
  expect(short.main).toEqual([]);
  expect(short.unfit.find(({ product }) => product.id === "garantie")?.criteria.at(-1)?.status).toBe("absent");
  const exact = evaluateFinder(criteria({ protection: "full" }), { start: "2027-01", payout: "2032-01" });
  expect(ids(exact.main)).toEqual(["garantie"]);
});

test("AVD-A3-F02: shared facts preserve all 35 two and three product combinations", () => {
  let combinations = 0;
  for (const [i, first] of products.entries()) for (let j = i + 1; j < products.length; j++) {
    for (const selected of [[first, products[j]], ...products.slice(j + 1).map(third => [first, products[j], third])]) {
      const expected = [];
      const names = selected.map(product => product.id);
      if (names.every(id => ["basis", "ruv-standard", "ruv-individuell"].includes(id))) expected.push("no_announced_contribution_guarantee");
      if (names.every(id => ["basis", "pro", "garantie"].includes(id))) expected.push("union_fund_payout_without_annuity");
      if (names.every(id => id.startsWith("ruv-"))) expected.push("ruv_annuity_or_payout_plan");
      expect(sharedComparisonFacts(selected)).toEqual(expected);
      combinations++;
    }
  }
  expect(combinations).toBe(35);
});

test("AVD-A3-F03: qualified alternative, scope, manual takeover and A4 handoff on mobile", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await openA3(page);
  await expect(retirementButton(page, "Passendes Produkt finden")).toBeVisible();
  await expect(retirementButton(page, "Produkte direkt vergleichen")).toBeVisible();
  await press(page, "Passendes Produkt finden");
  await choice(page, "Mindestens 80 % der Beiträge und Zulagen").check();
  await press(page, "Weiter");
  await choice(page, "Eigene Auswahl aus dem ETF-Angebot").check();
  await page.getByRole("checkbox", { name: "Diese Anlagegestaltung ist Voraussetzung" }).check();
  await press(page, "Weiter");
  await choice(page, "Eine lebenslange Rente muss möglich sein").check();
  await press(page, "Weiter");
  await choice(page, "Der Fondsanteil genügt").check();
  await press(page, "Ergebnis anzeigen");
  await expect(page.getByText("Kein belegter Haupttreffer", { exact: false })).toBeVisible();
  const qualified = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "R+V-AltersvorsorgeGarantie 80" }) });
  await expect(qualified).toContainText("Anlage (Muss) · Tarifabhängig");
  await expect(qualified.getByRole("checkbox")).not.toBeChecked();
  await press(page, "Berateransicht");
  await expect(qualified).toContainText("Auszahlung (Muss) · Passt laut Ankündigung");
  await press(page, "Kundenansicht");
  await expect(page.getByRole("heading", { name: "Prüfbedürftige Alternativen" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: info.outputPath("03-finder-ergebnis-mobil.png"), fullPage: true });
  await qualified.getByRole("checkbox").check();
  await press(page, "Weiter zur Kapitalentwicklung");
  const handoff = page.getByText("Produktwünsche aus A3", { exact: true });
  await handoff.click();
  await expect(handoff.locator("..")).toContainText("Übernommen: R+V-AltersvorsorgeGarantie 80");
  await expect(handoff.locator("..")).toContainText("Der Fondsanteil genügt");
  await press(page, "Wirtschaftlicher Vergleich");
  await expect(page.getByText("Produkte im Vergleich · 1 von 3")).toBeVisible();
  await expect(page.getByText(/keine Tarif- und Kostenwerte/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Berichtsausgabe" })).toHaveCount(0);
});

test("AVD-A3-F04: equal entries, manual comparison and dynamic automatic selection", async ({ page }, info) => {
  await openA3(page);
  await page.screenshot({ path: info.outputPath("01-a3-einstiege.png"), fullPage: true });
  await press(page, "Produkte direkt vergleichen");
  const matrix = page.getByRole("region", { name: "Sechs Produkte im Überblick" });
  await expect(matrix.getByRole("article")).toHaveCount(6);
  await expect(matrix.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("02-produktmatrix.png"), fullPage: true });
  await press(page, "A3-Einstieg");
  await press(page, "Passendes Produkt finden");
  await choice(page, "Eine Beitragsgarantie ist mir nicht wichtig").check();
  await press(page, "Weiter");
  await press(page, "Weiter");
  await choice(page, "Eine lebenslange Rente muss möglich sein").check();
  await press(page, "Ergebnis anzeigen");
  const selection = page.getByRole("checkbox", { name: /übernehmen$/ });
  await expect(selection).toHaveCount(3);
  for (const checkbox of await selection.all()) await expect(checkbox).toBeChecked();
  await press(page, "Direktvergleich öffnen");
  await expect(page.getByRole("heading", { name: "Auszahlungsdauer" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("04-direktvergleich.png"), fullPage: true });
  await press(page, "Zurück zur Produktauswahl");
  await press(page, "Wünsche ändern");
  await choice(page, "100 % der Beiträge und Zulagen").check();
  await press(page, "Weiter");
  await press(page, "Weiter");
  await press(page, "Ergebnis anzeigen");
  await expect(page.getByText("Kein belegter Haupttreffer", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Direktvergleich öffnen" })).toBeDisabled();
  await press(page, "Alle sechs Produkte ansehen");
  await expect(matrix.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await matrix.getByTestId("product-garantie").getByRole("checkbox").check();
  await press(page, "Finder-Ergebnis");
  await expect(page.getByText(/Ihre manuelle Auswahl bleibt bestehen/)).toBeVisible();
  await press(page, "Wünsche ändern");
  await press(page, "Weiter");
  await press(page, "Weiter");
  await choice(page, "Noch offen").check();
  await press(page, "Ergebnis anzeigen");
  await expect(page.getByText("Die vorgeschlagene Auswahl ist vorausgewählt und kann geändert werden.")).toHaveCount(0);
  await press(page, "Vorschlag übernehmen");
  await expect(page.getByText("Die vorgeschlagene Auswahl ist vorausgewählt und kann geändert werden.")).toBeVisible();
  await enterStep(page, "A2");
  await retirementInput(page, "Monatsrate in Euro").fill("5");
  await enterStep(page, "A3");
  await expect(page.getByText(/geplanten Eigenbeiträge im ersten Beitragsjahr liegen unter 120/)).toBeVisible();
});
