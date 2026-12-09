import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { enterStep, openAdvancedSchedule, retirementButton, retirementInput, useAdvisorView } from "./ap04b-ux2-helpers";
import { evidenceB, fundingFile, personYear } from "./avd-r88-fixtures";

const amount = (page: Page) => page.getByTestId("payout-start-capital");
const rate = (page: Page) => page.getByTestId("payout-rate");
const source = (page: Page) => retirementInput(page, "Kapitalquelle");
const date = (page: Page) => retirementInput(page, "Angenommener Auszahlbeginn");
const lump = (page: Page) => retirementInput(page, "Teilkapital zu Beginn in %");
const chart = (page: Page) => page.getByRole("figure", { name: "Verbleibendes Kapital" });
const money = (value: number) => value.toLocaleString("de-DE", { style: "currency", currency: "EUR" });

async function enter(page: Page, initial = "250000") {
  await page.clock.setFixedTime(new Date("2026-12-09T12:00:00Z"));
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: /Altersvorsorge/ }).click();
  await retirementButton(page, "Neue Altersvorsorge planen").click();
  await retirementInput(page, "Geburtsjahr (optional)").fill("1968");
  await enterStep(page, "A4");
  await retirementInput(page, "Letzter Sparmonat").fill("2029-12");
  await retirementInput(page, "Monatsrate in Euro").fill("0");
  await retirementInput(page, "Nettomodellrendite in %").fill("0");
  await page.getByText("Anfangsbestand und Einmalzahlung", { exact: true }).click();
  await retirementInput(page, "Anfangsbestand in Euro").fill(initial);
}
async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.AVD_A51_SCREENSHOTS) await page.screenshot({ path: info.outputPath(name), fullPage: true });
}
const details = (page: Page) => page.getByText("Kapitalherkunft und Belegstatus", { exact: true });

test("A5.1: automatic payout, cent settlement, monthly exploration and real price view", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page);
  await expect(page.getByRole("navigation", { name: "Finanzanalysen" }).getByRole("button"))
    .toHaveText(["Kapitalentwicklung", "Dynamischer Stresstest"]);
  await retirementButton(page, "Weiter zur Auszahlung").click();
  await date(page).fill("2035-01");
  await expect(rate(page)).toHaveText(money(1249.86));
  await expect(amount(page)).toHaveText(money(250000));
  await expect(page.getByText("276 Monate bis zum 90. Geburtstag")).toBeVisible();
  await expect(page.getByRole("button", { name: /berechnen|netto|rentenfaktor/i })).toHaveCount(0);
  await capture(page, info, "01-Desktop-Standard.png");

  await lump(page).fill("20");
  await expect(page.getByTestId("payout-lump")).toHaveText(money(50000));
  await expect(amount(page)).toHaveText(money(200000));
  await expect(rate(page)).toHaveText(money(999.89));
  const explorer = chart(page).getByRole("slider", { name: /Monatswerte erkunden/ });
  const tooltip = chart(page).locator(".avd-chart-tooltip");
  const svg = chart(page).locator("svg");
  await svg.scrollIntoViewIfNeeded();
  const plot = (await svg.boundingBox())!;
  for (const x of [plot.x + 2, plot.x + plot.width - 2]) {
    await page.mouse.move(x, plot.y + 20);
    await expect(tooltip).toBeVisible();
    const card = (await tooltip.boundingBox())!;
    expect(card.x).toBeGreaterThanOrEqual(plot.x - 1);
    expect(card.x + card.width).toBeLessThanOrEqual(plot.x + plot.width + 1);
  }
  await expect(tooltip).toContainText("12/2057");
  await expect(tooltip).toContainText("0,00 €");
  await capture(page, info, "02-Desktop-Teilkapital-Randtooltip.png");
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);
  await explorer.focus();
  await explorer.press("Home");
  await expect(explorer).toHaveAttribute("aria-valuetext", /Planstart.*200\.000,00\s*€/);
  await explorer.press("ArrowRight");
  await expect(explorer).toHaveAttribute("aria-valuetext", /01\/2035.*999,89\s*€/);
  await explorer.press("Escape");
  await expect(chart(page).locator(".avd-crosshair")).toHaveCount(0);

  const returnField = retirementInput(page, "Auszahlungsrendite in % p. a.");
  await returnField.fill("0");
  await expect(rate(page)).toHaveText(money(724.64));
  await expect(page.getByTestId("payout-total")).toHaveText(money(250000));
  await chart(page).getByText("Wertetabelle · Verbleibendes Kapital").click();
  await expect(chart(page).getByRole("row", { name: /^12\/2057 / }).getByRole("cell")).toHaveText([money(0), money(724)]);
  await chart(page).getByText("Wertetabelle · Verbleibendes Kapital").click();
  await returnField.fill("-2");
  await expect(rate(page)).toHaveText(money(568.79));
  await page.setViewportSize({ width: 1280, height: 800 });
  await retirementButton(page, "Kaufkraft").click();
  await expect(rate(page)).toHaveText(money(568.79 / 1.02 ** (97 / 12)));
  await expect(amount(page)).toHaveText(money(200000 / 1.02 ** (97 / 12)));
  await expect(chart(page)).toContainText("In Preisen von 12/2026");
  expect(await page.locator(".avd-payout").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await capture(page, info, "03-Notebook-Kaufkraft-Negativrendite.png");
  await retirementButton(page, "Nominal").click();
  await expect(amount(page)).toHaveText(money(200000));
  await lump(page).fill("30");
  await expect(amount(page)).toHaveText(money(175000));
  for (const value of ["-1", "30,01"]) {
    await lump(page).fill(value);
    await expect(rate(page)).toHaveCount(0);
    await expect(page.getByText("Monatliche Auszahlung offen")).toBeVisible();
  }
  await lump(page).fill("0");
  await retirementInput(page, "Auszahlende mit Lebensalter").fill("66");
  await expect(rate(page)).toHaveCount(0);
  await retirementInput(page, "Auszahlende mit Lebensalter").fill("68");
  await expect(page.getByText("12 Monate bis zum 68. Geburtstag")).toBeVisible();
  await retirementInput(page, "Auszahlende mit Lebensalter").fill("106");
  await expect(page.getByText("468 Monate bis zum 106. Geburtstag")).toBeVisible();
});

test("A5.1: explicit stress paths, dated evidence and payment-window changes", async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enter(page, "0");
  await enterStep(page, "A2");
  await useAdvisorView(page);
  await openAdvancedSchedule(page);
  const dated = retirementButton(page, "Sparmonat direkt festlegen");
  if (await dated.isVisible()) await dated.click();
  await retirementInput(page, "Letzter Sparmonat").fill("2029-12");
  await page.getByText("Förderbelege und mehrere Verträge", { exact: true }).click();
  const first = personYear({ children: [], contracts: [{ id: "V1", ownCents: 100000, eligibility: evidenceB }] });
  const second = personYear({ ...first, year: 2031, contracts: [{ id: "V1", ownCents: 70000, eligibility: evidenceB }] });
  const third = personYear({ ...first, year: 2035, contracts: [{ id: "V1", ownCents: 30000, eligibility: evidenceB }] });
  const evidence = fundingFile([first, second, third]);
  const months = ["2027-01", "2031-02", "2035-01"];
  const file = { ...evidence, ownPayments: evidence.ownPayments.map((event, i) => ({ ...event, month: months[i] })) };
  await retirementInput(page, "Förderakte auswählen").setInputFiles({ name: "synthetisch.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(file)) });
  await expect(page.getByText("Förderakte übernommen.", { exact: true })).toBeVisible();

  await enterStep(page, "A4");
  await retirementButton(page, "Dynamischer Stresstest").click();
  await date(page).fill("2035-01");
  await retirementInput(page, "Crashmonat").fill("2031-02");
  await enterStep(page, "A5");
  await expect(source(page)).toHaveValue("main");
  await expect(amount(page)).toHaveText(money(1700));
  await source(page).selectOption("reference");
  await expect(amount(page)).toHaveText(money(1700));
  await source(page).selectOption("stress");
  await expect(amount(page)).toHaveText(money(1300));
  await details(page).click();
  await expect(page.getByTestId("payout-model-capital")).toContainText("12/2034");
  await expect(page.getByText(/Steuerliche Herkunft teilweise oder vollständig offen/)).toBeVisible();
  await capture(page, info, "04-Notebook-Kapitalquellen.png");

  await date(page).fill("2031-02");
  await expect(rate(page)).toHaveCount(0);
  await source(page).selectOption("main");
  await expect(amount(page)).toHaveText(money(1000));
  await date(page).fill("2031-03");
  await expect(amount(page)).toHaveText(money(1700));
  await date(page).fill("2035-01");
  await expect(amount(page)).toHaveText(money(1700));
  await source(page).selectOption("stress");
  await expect(amount(page)).toHaveText(money(1300));
  await date(page).fill("2029-12");
  await expect(rate(page)).toHaveCount(0);
  await date(page).fill("2035-01");
  await expect(amount(page)).toHaveText(money(1300));
});

test("A5.1: model changes, separate documented amounts, zero and unknown capital", async ({ page }) => {
  await enter(page, "95000");
  await page.getByLabel("Renditespanne von ±3 Prozentpunkten", { exact: true }).check();
  await page.getByLabel("Vergleich ohne Zulagen", { exact: true }).check();
  await retirementButton(page, "Kaufkraft").click();
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await expect(amount(page)).toHaveText(money(95000 / 1.02 ** (97 / 12)));
  await retirementButton(page, "Nominal").click();
  await expect(amount(page)).toHaveText(money(95000));
  await source(page).selectOption("higher");
  await expect(amount(page)).toHaveText(money(95000 * 1.03 ** 8));
  await source(page).selectOption("without");
  await expect(amount(page)).toHaveText(money(95000));
  await source(page).selectOption("main");

  await useAdvisorView(page);
  await page.getByText("Vertrags- oder Angebotswert belegen").click();
  const record = async (kind: string, value: string) => {
    await retirementInput(page, "Wertart").selectOption(kind);
    await retirementInput(page, "Betrag in Euro").fill(value);
    await retirementInput(page, "Bezugsmonat").fill("2035-01");
    await retirementInput(page, "Vertragsreferenz").fill("Synthetischer Vertrag");
    await retirementInput(page, "Belegreferenz").fill("Synthetisches Angebot");
    await page.getByRole("checkbox", { name: /Ich habe den Beleg/ }).check();
    await retirementButton(page, "Belegwert übernehmen").click();
  };
  await record("minimum", "100000");
  await details(page).click();
  await expect(page.getByText(money(100000) + " · 01/2035")).toBeVisible();
  await expect(amount(page)).toHaveText(money(95000));
  await record("confirmed", "99000");
  await expect(amount(page)).toHaveText(money(95000));
  await source(page).selectOption("confirmed");
  await expect(amount(page)).toHaveText(money(99000));
  await date(page).fill("2035-02");
  await expect(amount(page)).toHaveCount(0);
  await source(page).selectOption("main");
  await expect(amount(page)).toHaveText(money(95000));
  await retirementButton(page, "Sparplan in A4 öffnen").click();
  const opening = retirementInput(page, "Anfangsbestand in Euro");
  if (!(await opening.isVisible())) await page.getByText("Anfangsbestand und Einmalzahlung", { exact: true }).click();
  await opening.fill("0");
  await enterStep(page, "A5");
  await expect(rate(page)).toHaveText(money(0));
  await enterStep(page, "A2");
  await retirementInput(page, "Monatsrate in Euro").fill("10");
  await enterStep(page, "A5");
  await expect(amount(page)).toHaveText(money(960));
  await date(page).fill("2035-01");
  await expect(source(page).locator('option[value="confirmed"]')).toHaveCount(0);
  await retirementButton(page, "Sparplan in A4 öffnen").click();
  if (!(await opening.isVisible())) await page.getByText("Anfangsbestand und Einmalzahlung", { exact: true }).click();
  await opening.fill("");
  await enterStep(page, "A5");
  await expect(rate(page)).toHaveCount(0);
  await expect(page.getByText("Monatliche Auszahlung offen")).toBeVisible();
});

test("A5.1: touch exploration closes outside the chart", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 800 }, hasTouch: true });
  try {
    await enter(page);
    await enterStep(page, "A5");
    const svg = chart(page).locator("svg");
    await svg.scrollIntoViewIfNeeded();
    const plot = (await svg.boundingBox())!;
    await page.touchscreen.tap(plot.x + plot.width - 2, plot.y + 40);
    await expect(chart(page).locator(".avd-chart-tooltip")).toBeVisible();
    await page.locator(".avd-payout-controls h2").tap();
    await expect(chart(page).locator(".avd-chart-tooltip")).toHaveCount(0);
    await page.touchscreen.tap(plot.x + 20, plot.y + 30);
    await expect(chart(page).locator(".avd-chart-tooltip")).toBeVisible();
  } finally { await page.context().close(); }
});
