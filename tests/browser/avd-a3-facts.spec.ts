import { expect, test } from "@playwright/test";
import { modelCatalog } from "../../app/domain/retirement/model-catalog";
import { publicCatalog } from "../../app/domain/retirement/catalog-validation";
import { publishedProductCatalog } from "../../app/domain/retirement/published-product-catalog";
import { reference } from "../../app/domain/retirement/identity-contract";
import { PUBLIC_MODEL_RIGHTS } from "../../app/domain/retirement/premium-session";
import { emptyCustomerPlan } from "../../app/presentation/retirement/customer-plan-adapter";
import { evaluateFinder, suggestedProducts, termChecks } from "../../app/presentation/retirement/product-finder";
import { emptyProductCriteria, finderProducts, products } from "../../app/presentation/retirement/product-finder-data";
import { finderTiming } from "../../app/presentation/retirement/product-finder-timing";
import { DEFAULT_TIMELINE_DRAFT } from "../../app/presentation/retirement/premium-timeline";
import { record, reseal, syntheticCatalog } from "./avd-catalog-fixture";
import { syntheticPremiumWorkspace } from "./avd-r88-fixtures";
import { enterStep, retirementButton, retirementInput } from "./ap04b-ux2-helpers";

test("AVD-A3-FACTS-01: an authorised synthetic catalog contributes facts and bounded eligibility", () => {
  const data = syntheticCatalog(true);
  const tariff = record(data, "synthetic-tariff-1", "tariff");
  const source = record(data, "synthetic-tariff-terms", "source");
  const field = record(data, "synthetic-fixed-fee", "parameter");
  const add = (name: string, value: string | number, unit: "text" | "months") => {
    const parameter = { ...field, id: "fixture-" + name, data: { ...field.data, name: "A3." + name, unit,
      models: [], value: { ...field.data.value, class: "B" as const, value } },
    citations: [{ source: reference(source), locator: "Synthetic evidence" }] };
    data.records.push(parameter);
    data.current.push(reference(parameter));
    tariff.data.accessRules.push(reference(parameter));
  };
  add("minimumMonths", 47, "months");
  add("canSkipStabilization", "supported", "text");
  add("management", "Synthetic display value", "text");
  const sealed = reseal(data);
  const current = modelCatalog(sealed, "internal");
  const host = syntheticPremiumWorkspace();
  const active = { ...host, rights: PUBLIC_MODEL_RIGHTS, catalog: sealed, paths: [
    { ...host.paths[0], selection: "ruv-standard" as const, product: {
      product: reference(record(sealed, "synthetic-product-1", "product")),
      tariff: reference(record(sealed, "synthetic-tariff-1", "tariff")),
    } },
  ] };
  const matched = finderProducts(active, current);
  const standard = matched.find(product => product.id === "ruv-standard")!;
  expect(standard.management).toEqual("Synthetic display value");
  expect(standard.canSkipStabilization).toEqual("supported");
  const start = "2030-01";
  const birth = ["1967-01", "1967-01"] as const;
  const duration = (payout: readonly [string, string]) => termChecks(standard, { start, payout }, true)
    .find(check => check.label === "Mindestvertragslaufzeit")?.status;
  expect(duration(["2033-10", "2033-12"])).toBe("unknown");
  expect(duration(["2033-12", "2034-01"])).toBe("supported");
  expect(duration(["2032-12", "2033-11"])).toBe("absent");
  const wishes = { ...emptyProductCriteria, stabilization: "no" as const };
  expect(suggestedProducts(evaluateFinder(wishes, { start, payout: "2034-01", birth }, matched)))
    .toEqual(["basis", "ruv-standard", "pro"]);
  const denied = finderProducts({ ...active, rights: { ...PUBLIC_MODEL_RIGHTS, screen: { allowed: false, version: "denied" } } }, current);
  expect(denied).toBe(products);
  expect(finderProducts({ ...active, scope: "public" }, current)).toBe(products);
  expect(suggestedProducts(evaluateFinder(wishes, { start, payout: "2034-01", birth }, denied))).toEqual(["basis", "pro"]);
  const release = publishedProductCatalog.catalog;
  expect(publicCatalog(release, "display").ok).toBe(true);
  expect(publicCatalog(release, "export").ok).toBe(false);
  const activeHashes = new Set(release.current.map(ref => ref.hash));
  const activeRecords = release.records.filter(record => activeHashes.has(record.hash));
  const modelCosts = activeRecords.filter(r => r.kind === "parameter" && r.data.name === "Effektivkosten K1");
  expect(modelCosts).toHaveLength(6);
  expect(activeRecords.filter(record => record.kind === "cost" && record.data.mode === "K1")).toHaveLength(12);
});

test("AVD-A3-FACTS-02: no birth-month precision or fabricated contract start enters an A3 date check", () => {
  const draft = emptyCustomerPlan();
  const plan = { ...draft, birthYear: "1990", capital: { ...draft.capital, start: "2030-02", end: "2040-04" } };
  const ageTiming = { ...DEFAULT_TIMELINE_DRAFT, mode: "end_age", valuationEnd: "2060-01" } as const;
  expect(finderTiming(plan, ageTiming, false)).toMatchObject({ payout: ["2057-01", "2057-12"], payoutAge: 67 });
  expect(finderTiming(plan, { ...ageTiming, payoutMonth: "2055-02" }, false))
    .toMatchObject({ payout: "2055-02", payoutSource: "explicit" });
  expect(finderTiming(plan, { ...ageTiming, payoutMonth: "2055-13" }, false)).not.toHaveProperty("payout");
  expect(finderTiming(plan, { ...DEFAULT_TIMELINE_DRAFT, directEnd: true, payoutMonth: "2040-04" }, false))
    .toMatchObject({ timingIssue: expect.stringContaining("überschneidet") });
  expect(finderTiming(plan, { ...DEFAULT_TIMELINE_DRAFT, valuationEnd: "2050-06" }, true))
    .toMatchObject({ start: undefined, payout: "2040-05", payoutSource: "model" });
  const normalTiming = { ...DEFAULT_TIMELINE_DRAFT, mode: "end_age", birthMonth: "1" } as const;
  const newPlan = (monthly: string, start = "2030-01") => ({ ...plan,
    capital: { ...plan.capital, start, monthly } });
  const criteria = { ...emptyProductCriteria, payout: "annuity" as const };
  const testContribution = (value: number | undefined, fullContributionYear = true) => evaluateFinder(criteria, {
    ...finderTiming(newPlan("20"), normalTiming, false), firstYearContribution: value, fullContributionYear,
  });
  const ruv = (result: ReturnType<typeof evaluateFinder>) => result.candidates.filter(c => c.product.provider === "R+V");
  for (const value of [undefined, NaN, Infinity, -1, 12000.2, Number.MAX_SAFE_INTEGER + 1]) {
    const result = testContribution(value);
    expect(suggestedProducts(result)).toEqual([]);
    expect(ruv(result).map(x => x.fit)).toEqual(["review", "review", "review"]);
    expect(ruv(result)[0].criteria.filter(x => x.label.startsWith("Tariflicher")).map(x => x.status)).toEqual(["unknown", "unknown"]);
  }
  for (const monthly of ["", "-10", "10,001", "unbekannt"]) {
    const result = evaluateFinder(criteria, finderTiming(newPlan(monthly), normalTiming, false));
    expect(ruv(result).map(x => x.fit)).toEqual(["review", "review", "review"]);
  }
  for (const amount of [12000, 684000]) expect(suggestedProducts(testContribution(amount))).toHaveLength(3);
  for (const amount of [11999, 684001]) expect(ruv(testContribution(amount)).map(x => x.fit)).toEqual(["blocked", "blocked", "blocked"]);
  expect(ruv(testContribution(11999, false)).map(x => x.fit)).toEqual(["review", "review", "review"]);
  expect(ruv(evaluateFinder(criteria, finderTiming(newPlan("20"), normalTiming, true)))
    .map(x => x.fit)).toEqual(["review", "review", "review"]);

});

test("AVD-A3-FACTS-03: model payout from A2, staged display and preserved manual handoff", async ({ page }, info) => {
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: "Altersvorsorge" }).click();
  const press = (name: string) => retirementButton(page, name).click();
  await press("Neue Altersvorsorge planen");
  await enterStep(page, "A1");
  await retirementInput(page, "Geburtsjahr (optional)").fill("1990");
  await enterStep(page, "A2");
  await retirementInput(page, "Monatsrate in Euro").fill("");
  await enterStep(page, "A3");
  await press("Passendes Produkt finden");
  await page.getByLabel("Auszahlung", { exact: true }).selectOption("annuity");
  await expect(page.getByText("3 zu prüfen")).toBeVisible();
  await expect(page.getByText("0 Produkte ausgewählt.")).toBeVisible();
  await enterStep(page, "A2");
  await retirementInput(page, "Monatsrate in Euro").fill("10");
  await enterStep(page, "A3");
  await expect(page.getByText("3 vollständig passend", { exact: true })).toBeVisible();
  await expect(page.getByText("Modellierter Auszahlbeginn 01/2057. Grundlage ist das Sparende aus A2.")).toBeVisible();
  await page.getByLabel("Auszahlung", { exact: true }).selectOption("payoutPlan");
  await page.getByLabel("Automatische Risikoreduzierung", { exact: true }).selectOption("no");
  await expect(page.getByText("3 vollständig passend", { exact: true })).toBeVisible();
  await press("Zur Produktübersicht");
  const baseline = page.getByTestId("product-basis");
  const standard = page.getByTestId("product-ruv-standard");
  const individual = page.getByTestId("product-ruv-individuell");
  const prices = [
    ["basis", "0,65"], ["pro", "1,50"], ["garantie", "1,50"],
    ["ruv-standard", "0,73"], ["ruv-individuell", "1,07"], ["ruv-garantie-80", "1,19"],
  ];
  for (const [id, price] of prices) {
    await expect(page.getByTestId(`product-${id}`).locator(".avd-cost-status")).toContainText(price + " % · Modellwert");
  }
  await expect(standard).toContainText("Gesetzlicher Kostendeckel: 1 % p. a.");
  await expect(standard).toContainText("Fondsauszahlplan oder lebenslange Rente");
  await individual.locator(".avd-product-detail > summary").click();
  await expect(individual.getByText("ETF-Anlageklassen", { exact: true })).toBeVisible();
  await expect(individual.getByText(/Komfortportfolio · Illustration/)).toBeVisible();
  await expect(individual.getByText(/tarifbezogene Zuordnung konkreter ETF-Anteilklassen.*nicht freigegeben/)).toBeVisible();
  await expect(standard.getByRole("checkbox")).toBeChecked();
  await page.screenshot({ path: info.outputPath("A3-Produktuebersicht.png"), fullPage: true });
  await baseline.getByRole("checkbox").uncheck();
  await page.getByTestId("product-pro").getByRole("checkbox").uncheck();
  await expect(standard.getByRole("checkbox")).toBeChecked();
  await press("Weiter zur Kapitalentwicklung");
  await press("Wirtschaftlicher Vergleich");
  const handoff = page.locator(".avd-finder-handoff");
  await handoff.locator("summary").click();
  await expect(handoff).toContainText("R+V-AltersvorsorgeDepot standard");
  await page.getByText("Sparende und Auszahlbeginn", { exact: true }).click();
  await retirementInput(page, "Angenommener Auszahlbeginn").fill("2050-01");
  await expect(handoff).toContainText("R+V-AltersvorsorgeDepot standard");
  await expect(page.getByText(/Manuelle Auswahl.*R\+V-AltersvorsorgeDepot standard.*Zu prüfen/)).toBeVisible();
  await press("Berateransicht");
  await expect(handoff).toContainText("R+V-AltersvorsorgeDepot standard");
  await press("Kundenansicht");
  await expect(handoff).toContainText("R+V-AltersvorsorgeDepot standard");
  await enterStep(page, "A3");
  await press("Wünsche ändern");
  await page.getByLabel("Auszahlung", { exact: true }).selectOption("annuity");
  await expect(page.getByText("3 zu prüfen")).toBeVisible();
  await expect(page.locator(".avd-manual-selection")).toContainText("Manuelle Auswahl");
  await press("Zur automatischen Auswahl");
  await expect(page.getByText("0 Produkte ausgewählt.")).toBeVisible();
});
