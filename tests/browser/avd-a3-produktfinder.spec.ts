import { expect, test, type Page } from "@playwright/test";
import { enterStep, retirementButton, retirementInput } from "./ap04b-ux2-helpers";
import { emptyProductCriteria, products, sharedComparisonFacts, type ProductCriteria } from "../../app/presentation/retirement/product-finder-data";
import { evaluateFinder, finderQuestions, suggestedProducts } from "../../app/presentation/retirement/product-finder";

const birth = ["1963-01", "1963-01"] as const;
const ids = (entries: ReturnType<typeof evaluateFinder>["main"]) => entries.map(({ product }) => product.id);
const choose = (page: Page, criterion: string, value: string) => page.getByLabel(criterion, { exact: true }).selectOption(value);
const press = (page: Page, name: string) => retirementButton(page, name).click();

async function openA3(page: Page) {
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: "Altersvorsorge" }).click();
  await press(page, "Neue Altersvorsorge planen");
  await enterStep(page, "A3");
}

test("AVD-A3-F01: hard criteria, wishes, unknown evidence, equality and timeline", () => {
  const criteria = (input: Partial<ProductCriteria>) => ({ ...emptyProductCriteria, ...input });
  const result = (input: Partial<ProductCriteria>) => evaluateFinder(criteria(input), { start: "2027-01", payout: "2032-01", birth });
  const scoped = { protection: "atLeast80", payout: "annuity", investment: "etf", investmentRequired: true, scope: "fund" } as const;
  expect(ids(result(scoped).main)).toEqual([]);
  expect(ids(result(scoped).review)).toEqual(["ruv-garantie-80"]);
  expect(result(scoped).review[0].criteria).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: "Anlagegestaltung", status: "supported" }),
    expect.objectContaining({ label: "Auszahlung", status: "supported" }),
    expect.objectContaining({ label: "Tariflicher Mindestbeitrag", status: "unknown" }),
    expect.objectContaining({ label: "Tariflicher Höchstbeitrag", status: "unknown" }),
  ]));
  expect(result({ ...scoped, scope: "whole" }).review).toEqual([]);
  expect(result({ ...scoped, scope: "whole" }).unfit).toHaveLength(6);
  expect(result({ protection: "full", payout: "annuity" }).unfit).toHaveLength(6);
  expect(ids(result({ protection: "atLeast80" }).main)).toEqual(["garantie"]);
  expect(ids(result({ protection: "none" }).alternatives)).toEqual(products.map(product => product.id));
  const guaranteedExcluded = result({ protection: "exclude" });
  expect(ids(guaranteedExcluded.main)).toEqual(["basis", "pro"]);
  expect(ids(guaranteedExcluded.review)).toEqual(["ruv-standard", "ruv-individuell"]);
  expect(ids(result({ investment: "weight", investmentRequired: true, scope: "whole" }).main))
    .toEqual(["basis"]);
  expect(ids(result({ investment: "etf" }).main)).toEqual([]);
  expect(ids(result({ investment: "etf" }).review)).toEqual(["ruv-individuell", "ruv-garantie-80"]);
  expect(ids(result({ stabilization: "yes" }).main)).toEqual(["basis", "pro"]);
  expect(ids(result({ stabilization: "no" }).main)).toEqual(["basis", "pro"]);
  expect(finderQuestions(criteria({ protection: "full", investment: "etf" }), {})).toEqual(["protection", "investment", "payout"]);
  expect(finderQuestions(criteria(scoped), {})).toEqual(["protection", "investment", "scope", "payout"]);
  expect(finderQuestions(criteria({ payout: "annuity" }), {})).toContain("stabilization");
  expect(finderQuestions(criteria({ payout: "annuity", investment: "etf", investmentRequired: true }), {})).not.toContain("stabilization");
  const short = evaluateFinder(criteria({ protection: "full" }), { start: "2027-01", payout: "2031-12", birth });
  expect(short.main).toEqual([]);
  expect(short.unfit.find(({ product }) => product.id === "garantie")?.criteria.find(check => check.label === "Mindestvertragslaufzeit")?.status).toBe("absent");
  const exact = evaluateFinder(criteria({ protection: "full" }), { start: "2027-01", payout: "2032-01", birth });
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
  await expect(retirementButton(page, "Produkte vergleichen")).toBeVisible();
  await press(page, "Passendes Produkt finden");
  await choose(page, "Beitragsgarantie", "atLeast80");
  await choose(page, "Anlagegestaltung", "etf");
  await page.getByRole("checkbox", { name: "Diese Anlagegestaltung ist Voraussetzung" }).check();
  await choose(page, "Auszahlung", "annuity");
  await choose(page, "Umfang der eigenen Gestaltung", "fund");
  await expect(page.getByText("Keine vollständige Übereinstimmung")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("03-finder-aktiv-mobil.png"), fullPage: true });
  await press(page, "Zur Produktübersicht");
  const qualified = page.getByTestId("product-ruv-garantie-80");
  await expect(qualified).toContainText("Zu prüfen");
  await qualified.getByText("Wunschabgleich").click();
  await expect(qualified).toContainText("Anlagegestaltung (Muss) · Ja");
  await expect(qualified.getByRole("checkbox")).not.toBeChecked();
  await press(page, "Berateransicht");
  await expect(qualified).toContainText("Auszahlung (Muss) · Ja");
  await press(page, "Kundenansicht");
  await expect(qualified.locator(".avd-fit-label")).toHaveText("Zu prüfen");
  await qualified.getByRole("checkbox").check();
  await press(page, "Weiter zur Kapitalentwicklung");
  await press(page, "Wirtschaftlicher Vergleich");
  const handoff = page.getByText("Produktwünsche aus A3", { exact: true });
  await handoff.click();
  await expect(handoff.locator("..")).toContainText("Übernommen: R+V-AltersvorsorgeGarantie 80");
  await expect(handoff.locator("..")).toContainText("Der Fondsanteil genügt");
  await expect(page.getByText("Produkte im Vergleich · 1 von 3")).toBeVisible();
  await expect(page.getByText(/keine Tarif- und Kostenwerte/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Berichtsausgabe" })).toHaveCount(0);
});

test("AVD-A3-F04: equal entries, manual comparison and dynamic automatic selection", async ({ page }, info) => {
  await openA3(page);
  await page.screenshot({ path: info.outputPath("01-a3-einstiege.png"), fullPage: true });
  await press(page, "Produkte vergleichen");
  const matrix = page.getByRole("region", { name: "Sechs Produkte im Überblick" });
  await expect(matrix.getByRole("article")).toHaveCount(6);
  await expect(matrix.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("02-produktmatrix.png"), fullPage: true });
  await press(page, "A3-Einstieg");
  await press(page, "Passendes Produkt finden");
  await expect(page.getByText("Ohne konkrete Präferenz", { exact: true })).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(4);
  await expect(page.locator(".avd-product-row")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("03-finder-neutral.png"), fullPage: true });
  await choose(page, "Auszahlung", "annuity");
  await expect(page.getByText("Keine vollständige Übereinstimmung")).toBeVisible();
  await expect(page.getByText("3 zu prüfen")).toBeVisible();
  await enterStep(page, "A1");
  await retirementInput(page, "Geburtsjahr (optional)").fill("2004");
  await enterStep(page, "A2");
  await enterStep(page, "A3");
  await choose(page, "Auszahlung", "annuity");
  await expect(page.getByText("3 vollständig passend", { exact: true })).toBeVisible();
  await expect(page.getByText(/3 von höchstens 3 Produkte.*Automatisch vorausgewählt/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("04-finder-aktiv.png"), fullPage: true });
  await press(page, "Direktvergleich öffnen");
  await expect(page.getByRole("heading", { name: "Auszahlungsdauer" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("05-direktvergleich.png"), fullPage: true });
  await press(page, "Zurück zur Produktauswahl");
  await press(page, "Wünsche ändern");
  await choose(page, "Beitragsgarantie", "full");
  await choose(page, "Auszahlung", "annuity");
  await expect(page.getByText("Keine vollständige Übereinstimmung")).toBeVisible();
  await expect(page.getByRole("button", { name: "Direktvergleich öffnen" })).toBeDisabled();
  await press(page, "Zur Produktübersicht");
  await expect(matrix.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await matrix.getByTestId("product-garantie").getByRole("checkbox").check();
  await press(page, "Wünsche ändern");
  await expect(page.locator(".avd-manual-selection")).toContainText("Voraussetzung nicht erfüllt");
  await press(page, "Wünsche zurücksetzen");
  await expect(page.getByText("Ein Produkt ausgewählt.")).toBeVisible();
  await choose(page, "Auszahlung", "annuity");
  await expect(page.getByText("Ein Produkt ausgewählt.")).toBeVisible();
  await press(page, "Zur automatischen Auswahl");
  await expect(page.getByText(/3 von höchstens 3 Produkte.*Automatisch vorausgewählt/)).toBeVisible();
  await enterStep(page, "A2");
  await retirementInput(page, "Monatsrate in Euro").fill("5");
  await enterStep(page, "A3");
  await expect(page.getByText(/geplanten Eigenbeiträge im ersten Beitragsjahr liegen unter 120/)).toBeVisible();
});

test("AVD-A3-N1-01: term eligibility does not replace customer preference evidence", () => {
  const assess = (input: Partial<ProductCriteria>, payout: string, start: string | null = "2027-01") =>
    evaluateFinder({ ...emptyProductCriteria, ...input }, { start: start ?? undefined, payout, birth });
  const january = "2032-01";
  const december = "2028-12";

  const wishesOnly = assess({ payout: "both" }, january);
  expect(ids(wishesOnly.main)).toEqual([]);
  expect(ids(wishesOnly.alternatives)).toEqual(["basis", "pro", "garantie"]);
  expect(ids(wishesOnly.review)).toEqual(["ruv-standard", "ruv-individuell", "ruv-garantie-80"]);
  expect(suggestedProducts(wishesOnly)).toEqual([]);

  const etfWish = assess({ investment: "etf" }, january);
  expect(ids(etfWish.review)).toEqual(["ruv-individuell", "ruv-garantie-80"]);
  expect(suggestedProducts(etfWish)).toEqual([]);

  const noWishes = assess({}, january);
  expect(noWishes.hasCriteria).toBe(false);
  expect(suggestedProducts(noWishes)).toEqual([]);
  const termOnly = assess({}, december);
  expect(termOnly.hasCriteria).toBe(true);
  expect(ids(termOnly.unfit)).toEqual(products.map(product => product.id));
  expect(suggestedProducts(termOnly)).toEqual([]);

  const noFit = assess({ payout: "plan" }, december);
  expect(ids(noFit.main)).toEqual([]);
  expect(ids(noFit.unfit)).toEqual(products.map(product => product.id));
  expect(noFit.review).toHaveLength(0);
  expect(suggestedProducts(noFit)).toEqual([]);

  const absentWish = assess({ protection: "full", investment: "etf" }, january);
  expect(ids(absentWish.alternatives)).toEqual(["garantie"]);
  expect(suggestedProducts(absentWish)).toEqual([]);
  const supportedWish = assess({ protection: "full", payout: "plan" }, january);
  expect(suggestedProducts(supportedWish)).toEqual(["garantie"]);

  const openWish = assess({ protection: "atLeast80", payout: "plan", investment: "etf" }, january);
  expect(ids(openWish.review)).toEqual(["ruv-garantie-80"]);
  expect(ids(openWish.alternatives)).toEqual(["garantie"]);
  expect(suggestedProducts(openWish)).toEqual([]);
  const mixedWishes = assess({ payout: "both", investment: "etf" }, january);
  expect(ids(mixedWishes.review)).toContain("ruv-individuell");
  expect(suggestedProducts(mixedWishes)).toEqual([]);

  const eligibleWithConfirmedWish = assess({ investment: "etf", payout: "payoutPlan" }, december);
  expect(suggestedProducts(eligibleWithConfirmedWish)).toEqual([]);
  expect(eligibleWithConfirmedWish.unfit.find(({ product }) => product.id === "ruv-individuell")?.criteria)
    .toContainEqual(expect.objectContaining({ label: "Mindestvertragslaufzeit", status: "absent" }));
  const invalidMust = assess({ protection: "full", investment: "etf", investmentRequired: true, payout: "plan" }, january);
  expect(invalidMust.unfit).toHaveLength(6);
  const unknownStart = assess({ protection: "full", payout: "plan" }, january, null);
  expect(ids(unknownStart.review)).toEqual(["garantie"]);
  expect(suggestedProducts(unknownStart)).toEqual([]);
});

test("AVD-A3-N1-02: changing the payout month updates automatic A4 selection and preserves manual choice", async ({ page }) => {
  await openA3(page);
  await enterStep(page, "A1");
  await retirementInput(page, "Geburtsjahr (optional)").fill("1963");
  await enterStep(page, "A2");
  await retirementInput(page, "Monatsrate in Euro").fill("5");
  await enterStep(page, "A4");
  await press(page, "Wirtschaftlicher Vergleich");
  const dates = page.getByText("Sparende und Auszahlbeginn", { exact: true });
  const payout = retirementInput(page, "Angenommener Auszahlbeginn");
  const setPayout = async (value: string) => {
    if (!await payout.isVisible()) await dates.click();
    await payout.fill(value);
  };
  await setPayout("2032-01");
  await enterStep(page, "A3");
  await press(page, "Passendes Produkt finden");
  await choose(page, "Auszahlung", "bothOptions");
  await page.getByRole("checkbox", { name: /Auszahlplan.*fondsgebunden/ }).check();
  await expect(page.getByText("Keine vollständige Übereinstimmung")).toBeVisible();
  await expect(page.getByText("0 Produkte ausgewählt.")).toBeVisible();
  await enterStep(page, "A4");
  await press(page, "Wirtschaftlicher Vergleich");
  const handoff = page.getByText("Produktwünsche aus A3", { exact: true });
  await handoff.click();
  await expect(handoff.locator("..")).not.toContainText("Übernommen:");

  await enterStep(page, "A3");
  await choose(page, "Auszahlung", "payoutPlan");
  await page.getByRole("checkbox", { name: /Auszahlplan.*fondsgebunden/ }).check();
  await expect(page.getByText(/3 von höchstens 3 Produkte.*Automatisch vorausgewählt/)).toBeVisible();
  await press(page, "Weiter zur Kapitalentwicklung");
  await press(page, "Wirtschaftlicher Vergleich");
  await handoff.click();
  await expect(handoff.locator("..")).toContainText("Übernommen: UniVorsorge Basis, UniVorsorge Pro, UniVorsorge Garantie");
  await setPayout("2028-12");
  await expect(handoff.locator("..")).not.toContainText("Übernommen:");
  await expect(page.getByText("Produkte im Vergleich · 0 von 3")).toBeVisible();

  await enterStep(page, "A3");
  await expect(page.getByText("6 mit nicht erfüllter Voraussetzung")).toBeVisible();
  await press(page, "Zur Produktübersicht");
  const manual = page.getByTestId("product-basis").getByRole("checkbox");
  await expect(manual).not.toBeChecked();
  await manual.check();
  await press(page, "Berateransicht");
  await expect(manual).toBeChecked();
  await press(page, "Kundenansicht");
  await press(page, "Weiter zur Kapitalentwicklung");
  await press(page, "Wirtschaftlicher Vergleich");
  await handoff.click();
  await expect(handoff.locator("..")).toContainText("Übernommen: UniVorsorge Basis");
  await expect(page.getByText(/Manuelle Auswahl.*UniVorsorge Basis.*Voraussetzung nicht erfüllt/)).toBeVisible();
  await setPayout("2032-01");
  await expect(handoff.locator("..")).toContainText("Übernommen: UniVorsorge Basis");
  await expect(page.getByText(/Manuelle Auswahl.*UniVorsorge Basis.*Voraussetzung nicht erfüllt/)).toHaveCount(0);
});

test("AVD-A3-P01: comparison intent, explicit payout requirements and strict combined matches", () => {
  const assess = (input: Partial<ProductCriteria>, payout?: string) =>
    evaluateFinder({ ...emptyProductCriteria, ...input }, { start: "2027-01", payout, birth });
  const date = "2032-01";
  expect(suggestedProducts(assess({ payout: "compare" }, date))).toEqual([]);
  expect(assess({ payout: "compare" }, date).candidates.every(candidate => candidate.fit === "orientation")).toBe(true);
  expect(suggestedProducts(assess({ payout: "bothOptions" }, date)))
    .toEqual([]);
  expect(assess({ payout: "bothFund" }, date).review).toHaveLength(3);
  expect(suggestedProducts(assess({ payout: "bothFund" }, date))).toEqual([]);
  const partial = assess({ investment: "weight", payout: "compare", stabilization: "no" }, date);
  expect(suggestedProducts(partial)).toEqual(["basis"]);
  expect(partial.candidates.find(candidate => candidate.product.id === "ruv-garantie-80")?.criteria.filter(check => check.kind === "wish").map(check => check.status))
    .toEqual(["supported", "unknown"]);
  const strict = assess({ investment: "weight", payout: "both", stabilization: "no" }, date);
  expect(strict.candidates.find(candidate => candidate.product.id === "basis")?.fit).toBe("partial");
  expect(suggestedProducts(strict)).toEqual([]);
  const mixed = assess({ investment: "weight", payout: "bothOptions", stabilization: "no" }, date);
  expect(suggestedProducts(mixed)).toEqual([]);
  expect(mixed.review.map(({ product }) => product.id)).toEqual(["ruv-standard", "ruv-individuell", "ruv-garantie-80"]);
  expect(mixed.review.map(candidate => candidate.criteria.find(check => check.label === "Risikoreduzierung")?.status))
    .toEqual(["supported", "unknown", "unknown"]);
  expect(assess({ investment: "model", scope: "whole" }, date)).toEqual(assess({ investment: "model" }, date));
  const tooMany = assess({ protection: "exclude" }, date);
  expect(tooMany.main).toHaveLength(2);
  expect(tooMany.review).toHaveLength(2);
  expect(suggestedProducts(assess({ protection: "full", payout: "plan" }))).toEqual([]);
});

test("AVD-A3-P02: fund and scope follow-ups clear when no longer applicable", async ({ page }) => {
  await openA3(page);
  await press(page, "Passendes Produkt finden");
  await choose(page, "Anlagegestaltung", "etf");
  await choose(page, "Umfang der eigenen Gestaltung", "whole");
  await choose(page, "Beitragsgarantie", "full");
  await expect(page.getByLabel("Umfang der eigenen Gestaltung")).toHaveCount(0);
  await press(page, "Zur Produktübersicht");
  const scopeSummary = "Umfang der eigenen Gestaltung · Das gesamte Vertragsvermögen";
  await page.getByText("Ihre Wünsche", { exact: true }).click();
  await expect(page.getByText(scopeSummary, { exact: true })).toBeVisible();
  await press(page, "Weiter zur Kapitalentwicklung");
  await press(page, "Wirtschaftlicher Vergleich");
  await page.getByText("Produktwünsche aus A3", { exact: true }).click();
  await expect(page.locator(".avd-finder-handoff").getByText(scopeSummary, { exact: true })).toBeVisible();

  await enterStep(page, "A3");
  await press(page, "Wünsche ändern");
  await choose(page, "Beitragsgarantie", "atLeast80");
  await expect(page.getByLabel("Umfang der eigenen Gestaltung")).toHaveValue("whole");
  await choose(page, "Anlagegestaltung", "weight");
  await expect(page.getByLabel("Umfang der eigenen Gestaltung")).toHaveValue("whole");
  await press(page, "Zur Produktübersicht");
  const limited = page.getByTestId("product-ruv-garantie-80");
  await limited.getByText("Wunschabgleich").click();
  await expect(limited).toContainText("Eigene Gestaltung nur im Fondsanteil.");

  await press(page, "Wünsche ändern");
  await choose(page, "Anlagegestaltung", "model");
  await expect(page.getByLabel("Umfang der eigenen Gestaltung")).toHaveCount(0);
  await press(page, "Zur Produktübersicht");
  await page.getByText("Ihre Wünsche", { exact: true }).click();
  await expect(page.getByText(scopeSummary, { exact: true })).toHaveCount(0);
  await press(page, "Wünsche ändern");
  await choose(page, "Anlagegestaltung", "etf");
  await expect(page.getByLabel("Umfang der eigenen Gestaltung")).toHaveValue("open");
  await choose(page, "Auszahlung", "bothOptions");
  await page.getByRole("checkbox", { name: /Auszahlplan.*fondsgebunden/ }).check();
  await choose(page, "Auszahlung", "compare");
  await expect(page.getByRole("checkbox", { name: /Auszahlplan.*fondsgebunden/ })).toHaveCount(0);
  await choose(page, "Auszahlung", "payoutPlan");
  await expect(page.getByRole("checkbox", { name: /Auszahlplan.*fondsgebunden/ })).not.toBeChecked();
});

test("AVD-A3-HOLD-01: payout dates hide and restore a previously stated stabilization wish", async ({ page }) => {
  await openA3(page);
  await enterStep(page, "A1");
  await retirementInput(page, "Geburtsjahr (optional)").fill("1963");
  await enterStep(page, "A4");
  await press(page, "Wirtschaftlicher Vergleich");
  const dates = page.getByText("Sparende und Auszahlbeginn", { exact: true });
  const payout = retirementInput(page, "Angenommener Auszahlbeginn");
  const setPayout = async (value: string) => {
    if (!await payout.isVisible()) await dates.click();
    await payout.fill(value);
  };
  const handoff = page.locator(".avd-finder-handoff");
  const openHandoff = async () => {
    if (await handoff.getAttribute("open") === null) await handoff.locator("summary").click();
  };
  const wish = "Automatische Risikoreduzierung · Automatisches Ablaufmanagement gewünscht";
  const stabilization = page.getByLabel("Automatische Risikoreduzierung", { exact: true });

  await setPayout("2032-01");
  await enterStep(page, "A3");
  await press(page, "Passendes Produkt finden");
  await choose(page, "Anlagegestaltung", "weight");
  await choose(page, "Automatische Risikoreduzierung", "yes");
  await press(page, "Weiter zur Kapitalentwicklung");
  await press(page, "Wirtschaftlicher Vergleich");
  await openHandoff();
  await expect(handoff).toContainText("Übernommen: UniVorsorge Basis");
  await expect(handoff.getByText(wish, { exact: true })).toBeVisible();

  await setPayout("2028-12");
  await expect(handoff).not.toContainText("Übernommen:");
  await expect(handoff.getByText(wish, { exact: true })).toBeVisible();
  await enterStep(page, "A3");
  await expect(stabilization).toHaveCount(0);
  await expect(page.getByText("Keine vollständige Übereinstimmung")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "0 Produkte ausgewählt." })).toBeVisible();
  await press(page, "Zur Produktübersicht");
  await page.getByText("Ihre Wünsche", { exact: true }).click();
  await expect(page.getByText(wish, { exact: true })).toBeVisible();
  const standard = page.getByTestId("product-ruv-standard");
  await standard.getByText("Wunschabgleich").click();
  await expect(standard).toContainText("Risikoreduzierung (Wunsch) · Ja");
  await expect(standard).toContainText("Mindestvertragslaufzeit (Produktvoraussetzung) · Nein");

  await press(page, "Weiter zur Kapitalentwicklung");
  await press(page, "Wirtschaftlicher Vergleich");
  await setPayout("2032-01");
  await openHandoff();
  await expect(handoff).toContainText("Übernommen: UniVorsorge Basis");
  await enterStep(page, "A3");
  await press(page, "Wünsche ändern");
  await expect(stabilization).toHaveValue("yes");
  await press(page, "Zur Produktübersicht");
  await page.getByTestId("product-basis").getByRole("checkbox").uncheck();
  await standard.getByRole("checkbox").check();
  await press(page, "Weiter zur Kapitalentwicklung");
  await press(page, "Wirtschaftlicher Vergleich");
  await openHandoff();
  for (const month of ["2028-12", "2032-01"]) {
    await setPayout(month);
    await expect(handoff).toContainText("Übernommen: R+V-AltersvorsorgeDepot standard");
    await expect(handoff.getByText(wish, { exact: true })).toBeVisible();
    const unavailable = page.getByText(/Manuelle Auswahl.*R\+V-AltersvorsorgeDepot standard.*Voraussetzung nicht erfüllt/);
    if (month === "2028-12") await expect(unavailable).toBeVisible();
    else await expect(unavailable).toHaveCount(0);
  }
});
