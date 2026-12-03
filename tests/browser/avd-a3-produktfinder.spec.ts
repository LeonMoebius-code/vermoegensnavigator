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

test("AVD-A3-N1-01: term eligibility does not replace customer preference evidence", () => {
  const assess = (input: Partial<ProductCriteria>, payout: string, start: string | null = "2027-01") =>
    evaluateFinder({ ...emptyProductCriteria, ...input }, { start: start ?? undefined, payout });
  const january = "2032-01";
  const december = "2028-12";

  const wishesOnly = assess({ payout: "both" }, january);
  expect(ids(wishesOnly.main)).toEqual([]);
  expect(ids(wishesOnly.alternatives)).toEqual(["basis", "pro", "garantie"]);
  expect(ids(wishesOnly.review)).toEqual(["ruv-standard", "ruv-individuell", "ruv-garantie-80"]);
  expect(suggestedProducts(wishesOnly)).toEqual([]);

  const etfWish = assess({ investment: "etf" }, january);
  expect(ids(etfWish.review)).toEqual(["ruv-garantie-80"]);
  expect(suggestedProducts(etfWish)).toEqual(["ruv-individuell"]);

  const noWishes = assess({}, january);
  expect(noWishes.hasCriteria).toBe(false);
  expect(suggestedProducts(noWishes)).toEqual([]);
  const termOnly = assess({}, december);
  expect(termOnly.hasCriteria).toBe(true);
  expect(ids(termOnly.unfit)).toEqual(["basis", "pro", "garantie"]);
  expect(suggestedProducts(termOnly)).toEqual([]);

  const noFit = assess({ payout: "plan" }, december);
  expect(ids(noFit.main)).toEqual([]);
  expect(ids(noFit.unfit)).toEqual(["basis", "pro", "garantie"]);
  expect(ids(noFit.review)).toEqual(["ruv-standard", "ruv-individuell", "ruv-garantie-80"]);
  expect(suggestedProducts(noFit)).toEqual([]);

  const absentWish = assess({ protection: "full", investment: "etf" }, january);
  expect(ids(absentWish.alternatives)).toEqual(["garantie"]);
  expect(suggestedProducts(absentWish)).toEqual([]);
  const supportedWish = assess({ protection: "full", payout: "plan" }, january);
  expect(suggestedProducts(supportedWish)).toEqual(["garantie"]);

  const openWish = assess({ protection: "atLeast80", payout: "plan", investment: "etf" }, january);
  expect(ids(openWish.review)).toEqual(["ruv-garantie-80"]);
  expect(suggestedProducts(openWish)).toEqual(["garantie"]);
  const mixedWishes = assess({ payout: "both", investment: "etf" }, january);
  expect(ids(mixedWishes.review)).toContain("ruv-individuell");
  expect(suggestedProducts(mixedWishes)).toEqual([]);

  const eligibleWithConfirmedWish = assess({ investment: "etf", payout: "payoutPlan" }, december);
  expect(suggestedProducts(eligibleWithConfirmedWish)).toEqual(["ruv-individuell"]);
  const invalidMust = assess({ protection: "full", investment: "etf", investmentRequired: true, payout: "plan" }, january);
  expect(invalidMust.unfit).toHaveLength(6);
  const unknownStart = assess({ protection: "full", payout: "plan" }, january, null);
  expect(ids(unknownStart.review)).toEqual(["garantie"]);
  expect(suggestedProducts(unknownStart)).toEqual([]);
});

test("AVD-A3-N1-02: changing the payout month updates automatic A4 selection and preserves manual choice", async ({ page }) => {
  await openA3(page);
  await enterStep(page, "A4");
  const dates = page.getByText("Sparende und Auszahlbeginn", { exact: true });
  const payout = retirementInput(page, "Angenommener Auszahlbeginn");
  const setPayout = async (value: string) => {
    if (!await payout.isVisible()) await dates.click();
    await payout.fill(value);
  };
  await setPayout("2032-01");
  await enterStep(page, "A3");
  await press(page, "Passendes Produkt finden");
  await press(page, "Weiter");
  await press(page, "Weiter");
  await choice(page, "Beide Auszahlungsarten prüfen").check();
  await press(page, "Weiter");
  await press(page, "Ergebnis anzeigen");
  await expect(page.getByText(/Kein belegter Haupttreffer/)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /übernehmen$/, checked: true })).toHaveCount(0);
  await enterStep(page, "A4");
  const handoff = page.getByText("Produktwünsche aus A3", { exact: true });
  await handoff.click();
  await expect(handoff.locator("..")).not.toContainText("Übernommen:");

  await enterStep(page, "A3");
  await press(page, "Wünsche ändern");
  await press(page, "Weiter");
  await press(page, "Weiter");
  await choice(page, "Fondsauszahlplan").check();
  await press(page, "Weiter");
  await press(page, "Ergebnis anzeigen");
  await expect(page.getByRole("checkbox", { name: /übernehmen$/, checked: true })).toHaveCount(3);
  await press(page, "Weiter zur Kapitalentwicklung");
  await handoff.click();
  await expect(handoff.locator("..")).toContainText("Übernommen: UniVorsorge Basis, UniVorsorge Pro, UniVorsorge Garantie");
  await setPayout("2028-12");
  await expect(handoff.locator("..")).not.toContainText("Übernommen:");
  await press(page, "Wirtschaftlicher Vergleich");
  await expect(page.getByText("Produkte im Vergleich · 0 von 3")).toBeVisible();

  await enterStep(page, "A3");
  await expect(page.getByRole("heading", { name: "Prüfbedürftige Alternativen" })).toBeVisible();
  const manual = page.getByRole("checkbox", { name: "R+V-AltersvorsorgeDepot individuell übernehmen", exact: true });
  await expect(manual).not.toBeChecked();
  await manual.check();
  await press(page, "Weiter zur Kapitalentwicklung");
  await handoff.click();
  await expect(handoff.locator("..")).toContainText("Übernommen: R+V-AltersvorsorgeDepot individuell");
  await setPayout("2032-01");
  await expect(handoff.locator("..")).toContainText("Übernommen: R+V-AltersvorsorgeDepot individuell");
});
