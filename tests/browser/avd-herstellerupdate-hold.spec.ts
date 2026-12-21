import { expect, test, type Page } from "@playwright/test";
import { emptyCustomerPlan } from "../../app/presentation/retirement/customer-plan-adapter";
import { evaluateFinder, suggestedProducts, termChecks } from "../../app/presentation/retirement/product-finder";
import { emptyProductCriteria, products } from "../../app/presentation/retirement/product-finder-data";
import { finderTiming, type FinderContext } from "../../app/presentation/retirement/product-finder-timing";
import { DEFAULT_TIMELINE_DRAFT } from "../../app/presentation/retirement/premium-timeline";
import { enterStep, retirementButton, retirementInput } from "./ap04b-ux2-helpers";

const selected = { ...emptyProductCriteria, payout: "payoutPlan" } as const;
const birth = ["1962-01", "1962-01"] as const;
const calendar = { birth, firstYearContribution: 120000, fullContributionYear: true };
const launch = "Frühester Vertragsbeginn";
const earliest = "Frühester Auszahlungstermin";
const duration = "Mindestvertragslaufzeit";

function statuses(id: string, context: FinderContext) {
  const product = products.find(candidate => candidate.id === id)!;
  return Object.fromEntries(termChecks(product, { ...calendar, ...context }, true).map(check => [check.label, check.status]));
}

test("AVD-HU-HOLD01: the launch, first payout and tariff periods have independent boundaries", () => {
  const decemberStart = { ...calendar, start: "2026-12", payout: "2032-01", payoutAge: 69 };
  const evaluated = evaluateFinder(selected, decemberStart);
  expect(evaluated.unfit).toHaveLength(6);
  expect(suggestedProducts(evaluated)).toEqual([]);
  for (const product of products) {
    expect(product.termRule).toMatchObject({ launchMonth: "2027-01", earliest: "2029-01" });
    expect(statuses(product.id, decemberStart)).toMatchObject({ [launch]: "absent", [earliest]: "supported" });
    const december = statuses(product.id, { start: "2027-01", payout: "2028-12" });
    const january = statuses(product.id, { start: "2027-01", payout: "2029-01" });
    expect(december).toMatchObject({ [launch]: "supported", [earliest]: "absent" });
    expect(january).toMatchObject({ [launch]: "supported", [earliest]: "supported" });
    if (product.id === "basis" || product.id === "pro") {
      expect(december).not.toHaveProperty(duration);
      expect(january).not.toHaveProperty(duration);
      expect(evaluateFinder(selected, { ...calendar, start: "2028-12", payout: "2029-01" }).main)
        .toEqual(expect.arrayContaining([expect.objectContaining({ product })]));
    } else {
      expect(december[duration]).toBe("absent");
      expect(january[duration]).toBe(product.id === "garantie" ? "absent" : "supported");
      const [before, boundary] = product.id === "garantie" ? ["2031-12", "2032-01"] : ["2029-01", "2029-02"];
      const start = product.id === "garantie" ? "2027-01" : "2027-02";
      expect(statuses(product.id, { start, payout: before })[duration]).toBe("absent");
      expect(statuses(product.id, { start, payout: boundary })[duration]).toBe("supported");
    }
  }
  expect(statuses("ruv-standard", { start: "2026-12", payout: "2028-12" }))
    .toMatchObject({ [launch]: "absent", [earliest]: "absent", [duration]: "supported" });
  expect(evaluateFinder(selected, { ...calendar, start: "2027-01", payout: "2029-01", payoutAge: 71 }).unfit)
    .toHaveLength(6);
});

test("AVD-HU-HOLD01: open ranges and existing contracts do not invent a contract start", () => {
  const openRange = ["2028-12", "2029-01"] as const;
  expect(statuses("ruv-standard", { start: "2027-01", payout: openRange }))
    .toMatchObject({ [launch]: "supported", [earliest]: "unknown", [duration]: "unknown" });
  expect(suggestedProducts(evaluateFinder(selected, { ...calendar, start: "2027-01", payout: openRange }))).toEqual([]);
  expect(statuses("ruv-standard", { payout: "2029-01" }))
    .toMatchObject({ [launch]: "unknown", [earliest]: "supported", [duration]: "unknown" });
  expect(statuses("basis", { payout: "2029-01" })[launch]).toBe("unknown");
  expect(statuses("basis", { existingContract: true, payout: "2029-01" })).not.toHaveProperty(launch);
  const knownExistingTerm = statuses("ruv-standard", { existingContract: true, start: "2026-12", payout: "2028-12" });
  expect(knownExistingTerm).not.toHaveProperty(launch);
  expect(knownExistingTerm).toMatchObject({ [earliest]: "absent", [duration]: "supported" });

  const base = emptyCustomerPlan();
  const plan = { ...base, birthYear: "1962", capital: { ...base.capital, start: "2026-12", end: "2031-12" } };
  const invalidPayout = finderTiming(plan, { ...DEFAULT_TIMELINE_DRAFT, payoutMonth: "2029-13" }, false);
  expect(invalidPayout).toMatchObject({ start: "2026-12", existingContract: false, timingIssue: expect.any(String) });
  expect(invalidPayout).not.toHaveProperty("payout");
  expect(statuses("ruv-standard", invalidPayout)).toMatchObject({ [launch]: "absent", [earliest]: "unknown", [duration]: "unknown" });
  const held = finderTiming(plan, DEFAULT_TIMELINE_DRAFT, true);
  expect(held).toMatchObject({ existingContract: true, start: undefined, payout: "2032-01" });
  const heldStatuses = statuses("ruv-standard", held);
  expect(heldStatuses).not.toHaveProperty(launch);
  expect(heldStatuses).toMatchObject({ [earliest]: "supported", [duration]: "unknown" });
});

async function enter(page: Page) {
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: "Altersvorsorge" }).click();
  await retirementButton(page, "Neue Altersvorsorge planen").click();
}

test("AVD-HU-HOLD01: editing the live savings plan reevaluates both sides of the calendar limits", async ({ page }) => {
  await enter(page);
  await retirementInput(page, "Geburtsjahr (optional)").fill("1962");
  await enterStep(page, "A2");
  const start = retirementInput(page, "Sparbeginn");
  await start.fill("2026-12");
  await enterStep(page, "A3");
  await retirementButton(page, "Passendes Produkt finden").click();
  await retirementInput(page, "Auszahlung").selectOption("annuity");
  await expect(page.getByText("6 mit nicht erfüllter Voraussetzung", { exact: true })).toBeVisible();
  await expect(page.getByText("0 Produkte ausgewählt.", { exact: true })).toBeVisible();

  await enterStep(page, "A2");
  await start.fill("2027-01");
  await enterStep(page, "A3");
  await expect(page.getByText(/3 von höchstens 3 Produkten.*Automatisch vorausgewählt/)).toBeVisible();

  await enterStep(page, "A2");
  await retirementButton(page, "Sparmonat direkt festlegen").click();
  await retirementInput(page, "Letzter Sparmonat").fill("2028-11");
  await enterStep(page, "A3");
  await expect(page.getByText("6 mit nicht erfüllter Voraussetzung", { exact: true })).toBeVisible();
  await expect(page.getByText("0 Produkte ausgewählt.", { exact: true })).toBeVisible();
});

test("AVD-HU-HOLD02: UniVorsorge Pro shows the same optional target in the matrix, details and comparison", async ({ page }) => {
  const pro = products.find(product => product.id === "pro")!;
  const basis = /optionale Wertsicherungsziel bezieht sich auf 80 % des Kapitals zu Beginn der Stabilisierungsphase/;
  const savings = /während der Stabilisierungsphase zusätzlich eingezahlten Sparraten sollen wertgesichert werden/;
  const caveat = "Der Zielwert kann unterschritten werden.";
  expect(pro.protection).toMatchObject({ kind: "target", rate: 0.8 });
  expect(pro.management).toMatch(basis);
  expect(pro.management).toMatch(savings);
  const guarantees = evaluateFinder({ ...emptyProductCriteria, protection: "atLeast80" },
    { ...calendar, start: "2027-01", payout: "2032-01", payoutAge: 69 });
  expect(guarantees.unfit.map(candidate => candidate.product.id)).toContain("pro");

  await enter(page);
  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  const card = page.getByTestId("product-pro");
  const target = card.locator(".avd-value-target");
  await expect(card).toContainText("Keine Beitragsgarantie");
  await expect(target).toContainText(basis);
  await expect(target).toContainText(savings);
  await expect(target).toContainText(caveat);
  await card.getByLabel("Details und Quellen zu UniVorsorge Pro").click();
  const details = card.locator(".avd-product-detail-body").getByText(savings);
  await expect(details).toBeVisible();
  await expect(details).toContainText(basis);

  await page.getByTestId("product-basis").getByRole("checkbox").check();
  await card.getByRole("checkbox").check();
  await retirementButton(page, "Direktvergleich öffnen").click();
  const comparison = page.getByRole("region", { name: "Ihre Produkte im Vergleich" });
  const row = (name: string) => comparison.locator(".retirement-product-row").filter({
    has: page.getByRole("heading", { name, exact: true }),
  });
  for (const label of ["Wertsicherungsziel", "Ablaufmanagement"]) {
    await expect(row(label)).toContainText(basis);
    await expect(row(label)).toContainText(savings);
    await expect(row(label)).toContainText(caveat);
  }
  await expect(row("Beitragsgarantie").getByText("Keine Beitragsgarantie", { exact: true })).toHaveCount(2);
});

test("HU02: the public finder shows the Union announcement beside the six existing products", async ({ page }) => {
  await enter(page);
  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  await expect(page.getByText("Herstellerstand 16.12.2026")).toBeVisible();
  await expect(page.locator("[data-testid^='product-']").filter({ has: page.getByRole("checkbox") })).toHaveCount(6);
  await expect(page.getByText("UniVorsorge Lite", { exact: true })).toHaveCount(0);
  const garantie = page.getByTestId("product-garantie");
  await garantie.getByLabel("Details und Quellen zu UniVorsorge Garantie").click();
  await expect(garantie.getByText(/prüft die Aufteilung zwischen Aktienfonds und sieben Rentenfonds börsentäglich/)).toBeVisible();
  await expect(garantie.locator(".avd-product-detail-body")).toContainText(/tatsächliche Aktienexposition kann davon abweichen/);
  await expect(page.getByText(/Vertriebsfreigabe bei der Bank sind offen/)).toBeVisible();
  for (const [id, cost] of [["basis", "0,65"], ["pro", "1,50"], ["garantie", "1,50"],
    ["ruv-standard", "0,73"], ["ruv-individuell", "1,07"], ["ruv-garantie-80", "1,19"]]) {
    await expect(page.getByTestId("product-" + id)).toContainText(new RegExp(cost + "\\s*%"));
  }
});
