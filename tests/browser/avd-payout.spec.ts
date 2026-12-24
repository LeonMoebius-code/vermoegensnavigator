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
  await expect(page.locator(".avd-net")).not.toHaveAttribute("open", "");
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
  const record = (kind: "minimum" | "confirmed", value: string) => submitProof(page, kind, value, "Synthetischer Vertrag");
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
    await svg.scrollIntoViewIfNeeded();
    const resumed = (await svg.boundingBox())!;
    await page.touchscreen.tap(resumed.x + 20, resumed.y + 30);
    await expect(chart(page).locator(".avd-chart-tooltip")).toBeVisible();
  } finally { await page.context().close(); }
});

const proofInput = (page: Page) => retirementInput(page, "Vertragsreferenz");
const proofAmount = (page: Page, kind: "confirmed" | "minimum") =>
  page.locator("dt").filter({ hasText: kind === "minimum" ? "Belegte Mindestleistung" : "Bestätigtes Startkapital" })
    .locator("..").locator("dd");

async function enterProofs(page: Page) {
  await enter(page, "95000");
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await useAdvisorView(page);
  await details(page).click();
  await page.getByText("Vertrags- oder Angebotswert belegen").click();
}

async function submitProof(page: Page, kind: "confirmed" | "minimum", value: string, contract: string, month = "2035-01") {
  await retirementInput(page, "Wertart").selectOption(kind);
  await retirementInput(page, "Betrag in Euro").fill(value);
  await retirementInput(page, "Bezugsmonat").fill(month);
  const input = proofInput(page);
  if (await input.isEditable()) await input.fill(contract);
  else if (await input.inputValue() !== contract) {
    // Exercise submission validation even when the displayed contract is locked.
    await input.evaluate((element: HTMLInputElement, id) => { element.value = id; }, contract);
  }
  await retirementInput(page, "Belegreferenz").fill("Synthetischer Beleg");
  await page.getByRole("checkbox", { name: /Ich habe den Beleg/ }).check();
  await retirementButton(page, "Belegwert übernehmen").click();
}

for (const first of ["minimum", "confirmed"] as const) {
  test(`A5.1 HOLD-01: rejects a foreign contract when ${first} was recorded first`, async ({ page }) => {
    await enterProofs(page);
    const second = first === "minimum" ? "confirmed" : "minimum";
    const value = { minimum: "100000", confirmed: "99000" };
    const contract = { minimum: "V1", confirmed: "V2" };
    await submitProof(page, first, value[first], contract[first]);
    await expect(proofAmount(page, first)).toContainText(money(Number(value[first])));
    await submitProof(page, second, value[second], contract[second]);
    await expect(proofAmount(page, second)).toHaveText("Offen");
    await expect(proofAmount(page, first)).toContainText(`Vertrag ${contract[first]}`);
    await expect(source(page).locator('option[value="confirmed"]')).toHaveCount(first === "confirmed" ? 1 : 0);
    await expect(amount(page)).toHaveText(money(95000));
  });
}

test("A5.1 HOLD-01: maintains one contract through replacement, removal, deliberate switch and revision changes", async ({ page }) => {
  await enterProofs(page);
  await submitProof(page, "minimum", "100000", "V1");
  await expect(proofInput(page)).not.toBeEditable();
  await expect(proofInput(page)).toHaveValue("V1");
  await submitProof(page, "confirmed", "99000", "V1");
  await source(page).selectOption("confirmed");
  await expect(amount(page)).toHaveText(money(99000));

  await proofAmount(page, "minimum").getByRole("button", { name: "Belegwert entfernen" }).click();
  await expect(proofAmount(page, "minimum")).toHaveText("Offen");
  await expect(proofInput(page)).toHaveValue("V1");
  await submitProof(page, "minimum", "101000", "V1");
  await expect(proofAmount(page, "minimum")).toContainText(money(101000));
  await submitProof(page, "confirmed", "98000", "V2");
  await expect(proofAmount(page, "confirmed")).toContainText(money(99000));
  await expect(amount(page)).toHaveText(money(99000));
  await submitProof(page, "confirmed", "98000", "V1");
  await expect(amount(page)).toHaveText(money(98000));

  await proofAmount(page, "confirmed").getByRole("button", { name: "Belegwert entfernen" }).click();
  await proofAmount(page, "minimum").getByRole("button", { name: "Belegwert entfernen" }).click();
  await expect(amount(page)).toHaveCount(0);
  await expect(proofInput(page)).not.toBeEditable();
  await expect(proofInput(page)).toHaveValue("V1");
  await submitProof(page, "minimum", "100000", "V1");
  await submitProof(page, "confirmed", "99000", "V1");
  await expect(amount(page)).toHaveText(money(99000));

  const changeContract = retirementButton(page, "Vertrag wechseln und Belegwerte entfernen");
  await changeContract.click();
  await expect(proofAmount(page, "minimum")).toHaveText("Offen");
  await expect(proofAmount(page, "confirmed")).toHaveText("Offen");
  await expect(amount(page)).toHaveCount(0);
  await expect(proofInput(page)).toBeEditable();
  await expect(proofInput(page)).toHaveValue("");
  await source(page).selectOption("main");
  await expect(amount(page)).toHaveText(money(95000));
  await submitProof(page, "confirmed", "97000", "V2");
  await submitProof(page, "minimum", "105000", "V2");
  await expect(proofAmount(page, "minimum")).toContainText("Vertrag V2");
  await source(page).selectOption("confirmed");
  await expect(amount(page)).toHaveText(money(97000));

  await date(page).fill("2035-02");
  await expect(amount(page)).toHaveCount(0);
  await date(page).fill("2035-01");
  await expect(amount(page)).toHaveCount(0);
  for (const kind of ["minimum", "confirmed"] as const) {
    await expect(proofAmount(page, kind)).toContainText("Erneut für den aktuellen Fall und Stichtag prüfen");
  }
  await page.getByText("Vertrags- oder Angebotswert belegen").click();
  await expect(proofInput(page)).toBeEditable();
  await submitProof(page, "confirmed", "96000", "V2");
  await expect(amount(page)).toHaveText(money(96000));

  await retirementButton(page, "Sparplan in A4 öffnen").click();
  await retirementInput(page, "Anfangsbestand in Euro").fill("94000");
  await enterStep(page, "A5");
  await expect(amount(page)).toHaveCount(0);
  await source(page).selectOption("main");
  await expect(amount(page)).toHaveText(money(94000));
});

const product = (page: Page) => retirementInput(page, "Produkt für die Auszahlung");
const form = (page: Page) => page.getByLabel(/^Auszahlform/);
const endAge = (page: Page) => page.getByLabel(/^Auszahlende mit Lebensalter/);
const payoutReturn = (page: Page) => retirementInput(page, "Auszahlungsrendite in % p. a.");
const guarantee = (page: Page) => retirementInput(page, "Rentengarantiezeit");
const guaranteed = (page: Page) => page.getByTestId("payout-guaranteed");

test("A5.2: product switching, R+V annual rates and shared monthly chart navigation", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page);
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await expect(endAge(page)).toHaveValue("90");
  await expect(rate(page)).toHaveText(money(1249.86));
  await captureProductPayout(page, info, "01-Desktop-Neutral.png");

  await product(page).selectOption("ruv-standard");
  await expect(endAge(page)).toHaveValue("85");
  await endAge(page).fill("90");
  await payoutReturn(page).fill("2");
  await expect(rate(page)).toHaveText(money(905.80));
  const monthlyChart = page.getByRole("figure", { name: "Monatliche Bruttoauszahlung" });
  await expect(monthlyChart).toBeVisible();
  const navigator = chart(page).getByRole("slider", { name: /Monatswerte erkunden/ });
  await navigator.focus();
  await navigator.press("Home");
  for (let i = 0; i < 13; i++) await navigator.press("ArrowRight");
  await expect(monthlyChart.locator(".avd-chart-tooltip")).toContainText(money(924.36));
  await captureProductPayout(page, info, "02-Desktop-RUV-Fondsplan.png");
  await page.keyboard.press("Escape");
  await expect(page.locator(".avd-payout-plot .avd-crosshair")).toHaveCount(0);
  await retirementButton(page, "Kaufkraft").click();
  await expect(rate(page)).toHaveText(money(905.80 / 1.02 ** (97 / 12)));
  await retirementButton(page, "Nominal").click();
  await endAge(page).fill("95");
  await expect(rate(page)).toHaveText(money(744.05));
  await endAge(page).fill("96");
  await expect(rate(page)).toHaveCount(0);
  await endAge(page).fill("90");
  await page.getByText("Tarifmerkmale, Voraussetzungen und Todesfall", { exact: true }).click();
  await expect(page.getByText(/12 Monate vor Beginn.*6 bis 1 Monate vor Beginn/)).toBeVisible();

  for (const id of ["basis", "pro", "garantie", "ruv-individuell", "ruv-garantie-80"]) {
    await product(page).selectOption(id);
    const union = !id.startsWith("ruv-");
    await expect(form(page).locator('option[value="annuity"]')).toHaveCount(union ? 0 : 1);
    await expect(monthlyChart).toBeVisible();
    if (union) {
      await expect(page.getByText(/Die tatsächliche Rate kann abweichen/)).toBeVisible();
      await expect(endAge(page)).toHaveValue(id === "basis" ? "85" : "90");
    }
  }
  await product(page).selectOption("neutral");
  await expect(endAge(page)).toHaveValue("90");
});

test("A5.2: lifetime model, separate documented values and irreversible lapse when scope changes", async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enter(page);
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await product(page).selectOption("ruv-individuell");
  await form(page).selectOption("annuity");
  await expect(rate(page)).toHaveText(money(750));
  await expect(guaranteed(page)).toHaveText("Offen");
  await expect(endAge(page)).toHaveCount(0);
  await expect(payoutReturn(page)).toHaveCount(0);
  await expect(chart(page)).toHaveCount(0);
  const factor = page.getByLabel(/^Modellfaktor in Euro/);
  for (const [value, expected] of [["25", 625], ["35", 875], ["0", 0]] as const) {
    await factor.fill(value);
    await expect(rate(page)).toHaveText(money(expected));
  }
  await factor.fill("-1");
  await expect(rate(page)).toHaveCount(0);
  await factor.fill("30");
  await lump(page).fill("30");
  await expect(rate(page)).toHaveText(money(525));
  await captureProductPayout(page, info, "03-Notebook-Leibrente.png");

  await useAdvisorView(page);
  await page.getByText("Vertrags- oder Angebotswert belegen").click();
  await submitProof(page, "confirmed", "250000", "V1");
  await source(page).selectOption("confirmed");
  await page.getByText("Rentenfaktor oder individuelles Angebot belegen").click();
  const fillOffer = async () => {
    await retirementInput(page, "Beleg zum Rentenangebot").fill("Synthetisches Angebot V1");
    await retirementInput(page, "Angebotsdatum").fill("2026-12-01");
    await retirementInput(page, "Gültig bis").fill("2026-12-31");
    await retirementInput(page, "Belegter Faktor je 10.000 €").fill("25");
    await retirementInput(page, "Garantierte Monatsrente in Euro").fill("420");
    await retirementInput(page, "Unverbindliche Gesamtrente in Euro").fill("500");
    await page.getByRole("checkbox", { name: /Ich habe Person, Vertrag, Tarif/ }).check();
    await retirementButton(page, "Rentenbeleg übernehmen").click();
  };
  await fillOffer();
  await expect(guaranteed(page)).toHaveText(money(420));
  await expect(page.getByTestId("payout-offer-total")).toHaveText(money(500));
  await expect(rate(page)).toHaveText(money(525));
  await guarantee(page).selectOption("10");
  await expect(guaranteed(page)).toHaveText("Offen");
  await page.getByText("Tarifmerkmale, Voraussetzungen und Todesfall", { exact: true }).click();
  await page.getByLabel(/^Todesmonat/).fill("2038-01");
  await expect(page.getByTestId("payout-death")).toContainText("83 verbleibende Monatszahlungen");
  await guarantee(page).selectOption("0");
  await expect(guaranteed(page)).toHaveText("Offen");

  await page.getByText("Rentenfaktor oder individuelles Angebot belegen").click();
  await fillOffer();
  await lump(page).fill("0");
  await expect(guaranteed(page)).toHaveText("Offen");
  await lump(page).fill("30");
  await expect(guaranteed(page)).toHaveText("Offen");
  await product(page).selectOption("ruv-standard");
  await expect(source(page)).toHaveValue("main");
  await product(page).selectOption("ruv-individuell");
  await form(page).selectOption("annuity");
  await expect(guaranteed(page)).toHaveText("Offen");
  await expect(source(page).locator('option[value="confirmed"]')).toHaveCount(0);
});

test("A5.2: hybrid transition from documented pools preserves gross value and leaves missing data open", async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enter(page, "100000");
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await product(page).selectOption("ruv-garantie-80");
  await page.getByText("Anlageübergang Garantie 80 · Aufteilung offen").click();
  await expect(page.getByText(/Die Bruttosimulation bleibt verfügbar/)).toBeVisible();
  await captureProductPayout(page, info, "04-Notebook-Hybrid-offen.png");
  await useAdvisorView(page);
  await page.getByText("Vertrags- oder Angebotswert belegen").click();
  await submitProof(page, "confirmed", "100000", "H1");
  await source(page).selectOption("confirmed");
  await page.getByText("Anlageübergang Garantie 80 · Aufteilung offen").click();
  await page.getByText("Guthaben und Beitragsgewichte belegen").click();
  await retirementInput(page, "Sicherungsguthaben in Euro").fill("80000");
  await retirementInput(page, "Aktien in Euro").fill("15000");
  await retirementInput(page, "Anleihen in Euro").fill("5000");
  await retirementInput(page, "Beitragsgewicht Aktien in %").fill("60");
  await retirementInput(page, "Beitragsgewicht Anleihen in %").fill("40");
  await retirementInput(page, "Beleg zur Anlageaufteilung").fill("Synthetische Pools H1");
  await page.getByRole("checkbox", { name: /Ich habe die Bestände/ }).check();
  await retirementButton(page, "Anlageaufteilung übernehmen").click();
  const hybrid = page.getByText("Anlageübergang Garantie 80 · Mit belegten Guthaben").locator("..");
  await expect(hybrid).toContainText(money(63000));
  await expect(hybrid).toContainText(money(37000));
  await expect(amount(page)).toHaveText(money(100000));
  await hybrid.getByText("Guthaben und Beitragsgewichte belegen").click();
  await captureProductPayout(page, info, "05-Notebook-Hybrid-Uebergang.png");
  await payoutReturn(page).fill("0");
  await page.getByText("Einmalige Auszahlkosten belegen", { exact: true }).click();
  await retirementInput(page, "Belegte Auszahlkosten in Euro").fill("100001");
  await retirementInput(page, "Kostenmonat").fill("2035-01");
  await retirementInput(page, "Beleg zu den Auszahlkosten").fill("Synthetische Kosten H1");
  await page.getByRole("checkbox", { name: /Ich habe diesen einmaligen Abzug/ }).check();
  await page.getByRole("checkbox", { name: /bereits in der Rendite/ }).check();
  await retirementButton(page, "Kostenbeleg übernehmen").click();
  await expect(rate(page)).toHaveText(money(462.96));
  await page.getByRole("checkbox", { name: /bereits in der Rendite/ }).uncheck();
  await retirementButton(page, "Kostenbeleg übernehmen").click();
  await expect(rate(page)).toHaveText(money(0));
  await expect(page.getByTestId("payout-total")).toHaveText(money(0));
  await retirementButton(page, "Kostenbeleg entfernen").click();
  await lump(page).fill("30");
  await expect(hybrid).toContainText(money(44100));
  await expect(hybrid).toContainText(money(25900));
  await form(page).selectOption("annuity");
  await expect(page.getByText(/vollständig im Sicherungsvermögen/)).toBeVisible();
  await expect(hybrid).toHaveCount(0);
});

test("A5.2: small pension uses full capital, aggregates the matching provider and explains postponement", async ({ page }) => {
  await enter(page, "13381,20");
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await useAdvisorView(page);
  await product(page).selectOption("ruv-standard");
  await page.getByText("Vertrags- oder Angebotswert belegen").click();
  await page.getByText("Belegte Voraussetzungen (optional)").click();
  await retirementInput(page, "Abschlussmonat im neuen AVD-Tarif").fill("2027-01");
  await submitProof(page, "confirmed", "13381,20", "K1");
  await source(page).selectOption("confirmed");
  // A synthetic start-year limit exercises the comparison without promoting the 2027 reference to 2035.
  await page.getByText("Kleinbetragsrente prüfen", { exact: true }).click();
  await expect(page.getByTestId("payout-small-result")).toContainText("Grenze für das Auszahljahr ist offen");
  await expect(page.getByText(/innerhalb von vier Wochen nach der Mitteilung.*1\. Januar des Folgejahres/)).toBeVisible();
  await retirementInput(page, "Angenommene Monatsgrenze 2035 in Euro (optional)").fill("61,95");
  await retirementInput(page, "Weitere geförderte Verträge bei R+V").selectOption("none");
  await lump(page).fill("30");
  await expect(page.getByTestId("payout-small-result")).toContainText("genau auf der Grenze");
  await expect(page.getByText(/Eine Abfindung setzt die Zulässigkeit/)).toBeVisible();
  await expect(rate(page)).toBeVisible();
  await retirementInput(page, "Weitere geförderte Verträge bei R+V").selectOption("aggregate");
  await otherPlanBasis(page, "K2", "6480");
  await expect(page.getByTestId("payout-small-result")).toContainText(/91,95.*über der Grenze/);
  await form(page).selectOption("annuity");
  await page.getByText("Kleinbetragsrente prüfen", { exact: true }).click();
  await expect(page.getByTestId("payout-small-result")).toContainText("belegte gleichmäßige Verrentung");
  await expect(guaranteed(page)).toHaveText("Offen");
});

async function captureProductPayout(page: Page, info: TestInfo, name: string) {
  if (process.env.AVD_A52_SCREENSHOTS) await page.screenshot({ path: info.outputPath(name), fullPage: true });
}

test("A5.2: an explicit matching A4.2 hybrid path supplies pools and cannot leak into a different product", async ({ page }) => {
  await enter(page, "100000");
  await retirementButton(page, "Dynamischer Stresstest").click();
  await date(page).fill("2035-01");
  await retirementButton(page, "Produktszenario").click();
  await page.getByRole("combobox", { name: "Produkt im Stresstest" }).selectOption("ruv-garantie-80");
  await page.getByRole("combobox", { name: "Modellvariante" }).selectOption("60");
  const modeled = await page.getByTestId("stress-end-base").getAttribute("data-cents");
  expect(Number(modeled)).toBeGreaterThan(10000000);
  await enterStep(page, "A5");
  await product(page).selectOption("ruv-garantie-80");
  await expect(source(page)).toHaveValue("main");
  await expect(amount(page)).toHaveText(money(100000));
  await expect(page.getByText("Anlageübergang Garantie 80 · Aufteilung offen")).toBeVisible();
  await source(page).selectOption("reference");
  await expect(amount(page)).toHaveText(money(Number(modeled) / 100));
  await page.getByText("Anlageübergang Garantie 80 · A4-Modell", { exact: true }).click();
  await expect(page.getByText("Aktien nach dem Übergang", { exact: true })).toBeVisible();
  await product(page).selectOption("ruv-individuell");
  await expect(rate(page)).toHaveCount(0);
  await expect(page.getByText(/A4-Produktpfad gehört zu einem anderen Produkt/)).toBeVisible();
  await source(page).selectOption("main");
  await expect(amount(page)).toHaveText(money(100000));
});

const smallResult = (page: Page) => page.getByTestId("payout-small-result");
const smallCoverage = (page: Page) => retirementInput(page, "Weitere geförderte Verträge bei R+V");
const smallThreshold = (page: Page) => retirementInput(page, "Angenommene Monatsgrenze 2035 in Euro (optional)");
const otherContract = (page: Page, row = 1) => retirementInput(page, `Vertragsreferenz weiterer Vertrag ${row}`);

async function openPayoutDetails(page: Page, title: string) {
  const summary = page.getByText(title, { exact: true });
  if (!await summary.locator("..").evaluate(element => (element as HTMLDetailsElement).open)) await summary.click();
}

async function smallPensionProof(page: Page, contract: string, capital: string, month = "2035-01") {
  await openPayoutDetails(page, "Vertrags- oder Angebotswert belegen");
  await openPayoutDetails(page, "Belegte Voraussetzungen (optional)");
  await retirementInput(page, "Abschlussmonat im neuen AVD-Tarif").fill("2027-01");
  await submitProof(page, "confirmed", capital, contract, month);
  await source(page).selectOption("confirmed");
}

async function enterSmallPension(page: Page, capital: string) {
  await enter(page, capital);
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await useAdvisorView(page);
  await product(page).selectOption("ruv-standard");
  await smallPensionProof(page, "V1", capital);
  await openPayoutDetails(page, "Kleinbetragsrente prüfen");
  await smallThreshold(page).fill("61,95");
  await smallCoverage(page).selectOption("aggregate");
}

async function otherMonthlyRate(page: Page, contract: string, amount: string) {
  // Drive the same factual counterexample through each revision's input model.
  if (await otherContract(page).count()) {
    await otherContract(page).fill(contract);
    await retirementInput(page, "Bemessungsgrundlage weiterer Vertrag 1").selectOption("rounded");
    await retirementInput(page, "Monatsbetrag weiterer Vertrag 1 in Euro").fill(amount);
  } else {
    await retirementInput(page, "Maßgebliche Monatsbeträge der weiteren Verträge zusammen in Euro").fill(amount);
  }
}

async function otherPlanBasis(page: Page, contract: string, capital: string, months = "216", row = 1) {
  await otherContract(page, row).fill(contract);
  await retirementInput(page, `Bemessungsgrundlage weiterer Vertrag ${row}`).selectOption("plan");
  await retirementInput(page, `Startkapital weiterer Vertrag ${row} in Euro`).fill(capital);
  await retirementInput(page, `Planmonate weiterer Vertrag ${row}`).fill(months);
}

test("A5.2 HOLD-01: switching V1 to V2 cannot reuse the previous additional contract", async ({ page }) => {
  await enterSmallPension(page, "8640");
  if (await otherContract(page).count()) await otherPlanBasis(page, "V2", "6480");
  else await otherMonthlyRate(page, "V2", "30");
  await expect(smallResult(page)).toContainText(/70,00.*über der Grenze/);

  await retirementButton(page, "Vertrag wechseln und Belegwerte entfernen").click();
  await smallPensionProof(page, "V2", "6480");
  await expect(smallResult(page)).toContainText(/Mehrvertragsprüfung offen|70,00.*über der Grenze/);
  await expect(smallCoverage(page)).toHaveValue("open");
  await smallCoverage(page).selectOption("aggregate");
  await otherPlanBasis(page, " v2 ", "6480");
  await expect(smallResult(page)).toContainText("Mehrvertragsprüfung offen");
  await otherPlanBasis(page, "V1", "8640");
  await expect(smallResult(page)).toContainText(/70,00.*über der Grenze/);

  await retirementButton(page, "Vertrag wechseln und Belegwerte entfernen").click();
  await smallPensionProof(page, "V1", "8640");
  await expect(smallCoverage(page)).toHaveValue("open");
  await expect(smallResult(page)).toContainText("Mehrvertragsprüfung offen");
});

test("A5.2 HOLD-02: rounded monthly evidence cannot reverse the exact comparison", async ({ page }) => {
  await enterSmallPension(page, "8641,51");
  await otherMonthlyRate(page, "V2", "21,94");
  await expect(smallResult(page)).toContainText("Grenzentscheidung mit gerundeten Monatsbeträgen offen");
  await otherPlanBasis(page, "V2", "4739,90");
  await expect(smallResult(page)).toContainText(/61,95.*über der Grenze/);
  await otherPlanBasis(page, "V2", "4739,69");
  await expect(smallResult(page)).toContainText("genau auf der Grenze");
  await otherPlanBasis(page, "V2", "4739,68");
  await expect(smallResult(page)).toContainText("unter der Grenze");
});

test("A5.2 HOLD-01: coverage is renewed at first evidence, replacement, removal and context changes", async ({ page }) => {
  await enter(page, "0");
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await useAdvisorView(page);
  await product(page).selectOption("ruv-standard");
  await openPayoutDetails(page, "Kleinbetragsrente prüfen");
  await smallThreshold(page).fill("61,95");
  await expect(smallCoverage(page)).toBeDisabled();
  await expect(smallResult(page)).toContainText("Mehrvertragsprüfung offen");

  await smallPensionProof(page, "V1", "8640");
  await expect(smallCoverage(page)).toHaveValue("open");
  const checkNoOtherContracts = async () => {
    await openPayoutDetails(page, "Kleinbetragsrente prüfen");
    await smallThreshold(page).fill("61,95");
    await smallCoverage(page).selectOption("none");
    await expect(smallResult(page)).toContainText(/40,00.*unter der Grenze/);
  };
  await checkNoOtherContracts();
  await smallPensionProof(page, "V1", "8640");
  await expect(smallCoverage(page)).toHaveValue("open");
  await checkNoOtherContracts();
  await openPayoutDetails(page, "Kapitalherkunft und Belegstatus");
  await proofAmount(page, "confirmed").getByRole("button", { name: "Belegwert entfernen" }).click();
  await expect(smallCoverage(page)).toBeDisabled();
  await smallPensionProof(page, "V1", "8640");
  await expect(smallCoverage(page)).toHaveValue("open");

  await checkNoOtherContracts();
  await form(page).selectOption("annuity");
  await openPayoutDetails(page, "Kleinbetragsrente prüfen");
  await expect(smallCoverage(page)).toHaveValue("open");
  await form(page).selectOption("plan");
  await openPayoutDetails(page, "Kleinbetragsrente prüfen");
  await expect(smallCoverage(page)).toHaveValue("open");
  await checkNoOtherContracts();

  await product(page).selectOption("basis");
  await openPayoutDetails(page, "Kleinbetragsrente prüfen");
  await expect(retirementInput(page, "Weitere geförderte Verträge bei Union Investment")).toBeDisabled();
  await product(page).selectOption("ruv-standard");
  await smallPensionProof(page, "V1", "8640");
  await checkNoOtherContracts();

  await date(page).fill("2035-02");
  await smallPensionProof(page, "V1", "8640", "2035-02");
  await openPayoutDetails(page, "Kleinbetragsrente prüfen");
  await expect(smallCoverage(page)).toHaveValue("open");
  await checkNoOtherContracts();
  await date(page).fill("2035-01");
  await smallPensionProof(page, "V1", "8640");
  await openPayoutDetails(page, "Kleinbetragsrente prüfen");
  await expect(smallCoverage(page)).toHaveValue("open");

  await checkNoOtherContracts();
  await retirementButton(page, "Sparplan in A4 öffnen").click();
  await retirementInput(page, "Monatsrate in Euro").fill("10");
  await enterStep(page, "A5");
  await smallPensionProof(page, "V1", "8640");
  await openPayoutDetails(page, "Kleinbetragsrente prüfen");
  await expect(smallCoverage(page)).toHaveValue("open");
});

test("A5.2 HOLD-02: each additional contract retains its reference, basis and precision", async ({ page }) => {
  await enterSmallPension(page, "8641,51");
  await otherMonthlyRate(page, "V2", "22");
  await expect(smallResult(page)).toContainText("Grenzentscheidung mit gerundeten Monatsbeträgen offen");
  await otherPlanBasis(page, "V2", "4739,69");
  await expect(smallResult(page)).toContainText("genau auf der Grenze");

  await retirementButton(page, "Weiteren Vertrag hinzufügen").click();
  await expect(smallResult(page)).toContainText("Mehrvertragsprüfung offen");
  await otherPlanBasis(page, "V2", "216", "216", 2);
  await expect(smallResult(page)).toContainText("Mehrvertragsprüfung offen");
  await otherPlanBasis(page, "V3", "216", "216", 2);
  await expect(smallResult(page)).toContainText(/62,95.*über der Grenze/);

  await otherContract(page, 2).fill("V4");
  await expect(retirementInput(page, "Startkapital weiterer Vertrag 2 in Euro")).toHaveValue("");
  await expect(smallResult(page)).toContainText("Mehrvertragsprüfung offen");
  await retirementButton(page, "Weiteren Vertrag 2 entfernen").click();
  await expect(smallResult(page)).toContainText("genau auf der Grenze");
});

const netRate = (page: Page) => page.getByTestId("payout-net-rate");
const netOrigin = (page: Page) => page.getByLabel("Steuerliche Herkunft des offenen Anteils");
const netInsurance = (page: Page) => page.getByLabel("Krankenversicherung im Ruhestand");
const quickRate = (page: Page) => page.getByLabel("Effektive Zusatzsteuer in %");
const annualTax = (page: Page) => page.getByTestId("payout-net-annual-tax");
const yearlyTaxable = (page: Page) => page.getByTestId("payout-net-taxable");

async function netAssumptions(page: Page) {
  await openPayoutDetails(page, "Netto berechnen");
  await netOrigin(page).selectOption("funded");
  await quickRate(page).fill("25");
  await netInsurance(page).selectOption("private");
}

async function captureNet(page: Page, info: TestInfo, file: string) {
  if (!process.env.AVD_A53_SCREENSHOTS) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath(file), fullPage: true });
}

test("A5.3: dynamic payout, explicit quick assumptions and price basis keep the same nominal taxes", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page);
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await product(page).selectOption("ruv-standard");
  await endAge(page).fill("90");
  await payoutReturn(page).fill("2");
  await expect(rate(page)).toHaveText(money(905.80));
  await openPayoutDetails(page, "Netto berechnen");
  await expect(netRate(page)).toHaveText("Offen");
  await quickRate(page).fill("25");
  await netInsurance(page).selectOption("private");
  await expect(netRate(page)).toHaveText("Offen");
  await netOrigin(page).selectOption("funded");
  await expect(netRate(page)).toHaveText(money(679.35));
  await openPayoutDetails(page, "Jahresrechnung 2035 · nominal");
  await expect(annualTax(page)).toHaveText(money(2717.40));
  await captureNet(page, info, "01-Desktop-Fondsplan-Schnellschaetzung.png");
  await retirementButton(page, "Kaufkraft").click();
  await expect(annualTax(page)).toHaveText(money(2717.40));
  await expect(netRate(page)).not.toHaveText(money(679.35));
  await retirementButton(page, "Nominal").click();
  await page.getByLabel("Kalenderjahr der Nettoansicht").selectOption("2036");
  await expect(netRate(page)).toHaveText(money(693.27));
  await page.getByText("Netto berechnen", { exact: true }).click();
  await expect(netRate(page)).not.toBeVisible();
  await expect(rate(page)).toHaveText(money(905.80));
});

test("A5.3: individual tariff, unknown contributions and calendar transitions in the live plan", async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enter(page, "12000");
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await endAge(page).fill("68");
  await payoutReturn(page).fill("0");
  await expect(rate(page)).toHaveText(money(1000));
  await openPayoutDetails(page, "Netto berechnen");
  await retirementButton(page, "Vertieft").click();
  await netOrigin(page).selectOption("mix");
  await page.getByLabel("Ungeförderter Anteil am offenen Kapital in %").fill("100");
  await page.getByLabel("Sonstiges zu versteuerndes Einkommen pro Jahr in Euro").fill("20000");
  await expect(netRate(page)).toHaveText("Offen");
  await openPayoutDetails(page, "Steuerliche Beitragsgrundlage für ungeförderte Zahlungen");
  await page.getByLabel("Unverbrauchte ungeförderte Beiträge in Euro").fill("18000");
  await expect(netRate(page)).toHaveText("Offen");
  await openPayoutDetails(page, "Jahresrechnung 2035 · nominal");
  await expect(page.getByText("Unterschiedsbetrag vor Halbierung und Verlustausgleich")).toBeVisible();
  await expect(page.getByLabel("Steuerlicher Verlustausgleich")).toBeVisible();
  await captureNet(page, info, "02-Notebook-Verlustgrundlage-Offen.png");
  await netOrigin(page).selectOption("funded");
  await expect(annualTax(page)).toHaveText(money(3217));
  await expect(page.getByText("Monatsleistung nach Einkommensteuer", { exact: true })).toBeVisible();
  await netInsurance(page).selectOption("private");
  await openPayoutDetails(page, "Abzüge und Steuerzuschläge");
  await page.getByLabel("Solidaritätszuschlag", { exact: true }).selectOption("none");
  await page.getByLabel("Kirchensteuer in % der zusätzlichen ESt (0 möglich)").fill("0");
  await expect(page.getByText("Geschätzte monatliche Nettoleistung", { exact: true })).toBeVisible();
  await expect(netRate(page)).toHaveText(money(731.92));
  await page.getByLabel("Veranlagung", { exact: true }).selectOption("joint");
  await page.getByLabel("Gemeinsames sonstiges zu versteuerndes Einkommen pro Jahr in Euro").fill("40000");
  await expect(annualTax(page)).toHaveText(money(3094));
  await date(page).fill("2035-07");
  await expect(netRate(page)).toHaveText("Offen");
  await date(page).fill("2035-01");
  await expect(netRate(page)).toHaveText("Offen");
  await expect(rate(page)).toHaveText(money(1000));
});

test("A5.3: lifetime annuity reports a full calendar year and uses the selected basis", async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enter(page);
  await enterStep(page, "A5");
  await date(page).fill("2035-07");
  await product(page).selectOption("ruv-individuell");
  await form(page).selectOption("annuity");
  await openPayoutDetails(page, "Netto berechnen");
  await expect(page.getByLabel("Rentenbasis für Netto")).toHaveValue("model");
  await netOrigin(page).selectOption("mix");
  await page.getByLabel("Ungeförderter Anteil am offenen Kapital in %").fill("100");
  await page.getByLabel("Vollendetes Alter bei Rentenbeginn").fill("67");
  await quickRate(page).fill("25");
  await netInsurance(page).selectOption("private");
  await expect(page.getByLabel("Kalenderjahr der Nettoansicht")).toHaveValue("2036");
  await page.getByLabel("Kalenderjahr der Nettoansicht").selectOption("2035");
  await openPayoutDetails(page, "Jahresrechnung 2035 · nominal");
  await expect(yearlyTaxable(page)).toHaveText(money(765));
  await page.getByLabel("Kalenderjahr der Nettoansicht").selectOption("2036");
  await openPayoutDetails(page, "Jahresrechnung 2036 · nominal");
  await expect(yearlyTaxable(page)).toHaveText(money(1530));
  await expect(annualTax(page)).toHaveText(money(382.50));
  await expect(page.getByText(/01\/2036 bis 12\/2036/)).toBeVisible();
  await expect(page.getByText("Letzter Planmonat", { exact: true })).toHaveCount(0);
  expect(await page.locator(".avd-payout").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await captureNet(page, info, "03-Notebook-Lebenslange-Rente.png");
});

test("A5.3: one-off qualified small pension requires exact aggregation and never doubles cashflows", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterSmallPension(page, "6000");
  await otherPlanBasis(page, "V2", "6480");
  await expect(smallResult(page)).toContainText("unter der Grenze");
  await netAssumptions(page);
  await page.getByLabel("Qualifizierte Kleinbetragsabfindung als Szenario ansetzen").check();
  await expect(netRate(page)).toHaveCount(0);
  await expect(page.getByTestId("payout-net-special")).toHaveText(money(4500) + " netto");
  await retirementButton(page, "Vertieft").click();
  await page.getByLabel("Sonstiges zu versteuerndes Einkommen pro Jahr in Euro").fill("20000");
  await openPayoutDetails(page, "Abzüge und Steuerzuschläge");
  await page.getByLabel("Solidaritätszuschlag", { exact: true }).selectOption("none");
  await page.getByLabel("Kirchensteuer in % der zusätzlichen ESt (0 möglich)").fill("0");
  await openPayoutDetails(page, "Jahresrechnung 2035 · nominal");
  await expect(annualTax(page)).toHaveText(money(1500));
  await expect(page.getByTestId("payout-net-special")).toHaveText(money(4500) + " netto");
  await captureNet(page, info, "04-Desktop-Kleinbetragsabfindung.png");

  await retirementInput(page, "Startkapital weiterer Vertrag 1 in Euro").fill("15000");
  await expect(smallResult(page)).toContainText("über der Grenze");
  await expect(page.getByLabel("Qualifizierte Kleinbetragsabfindung als Szenario ansetzen")).toHaveCount(0);
  await retirementInput(page, "Startkapital weiterer Vertrag 1 in Euro").fill("6480");
  await expect(page.getByLabel("Qualifizierte Kleinbetragsabfindung als Szenario ansetzen")).not.toBeChecked();
  await expect(netRate(page)).toHaveText("Offen");
});

test("A5.3: annual proof, contribution and one-off amounts are scoped to active evidence and permissions", async ({ page }) => {
  await enterSmallPension(page, "6000");
  await otherPlanBasis(page, "V2", "6480");
  await lump(page).fill("30");
  await netAssumptions(page);
  await netOrigin(page).selectOption("open");
  await openPayoutDetails(page, "Anbieter- oder Beitragsnachweis für 2035 erfassen");
  await page.getByLabel("Fundstelle im Nachweis").fill("Synthetische Leistungsmitteilung");
  await page.getByLabel("Geprüft gültig bis").fill("2036-12-31");
  await page.getByLabel("Steuerliche Beträge laut Leistungsmitteilung").selectOption("split");
  await page.getByLabel("Steuerlich anzusetzende laufende Zahlungen 2035 in Euro").fill("120");
  await page.getByLabel(/Steuerlich anzusetzendes Teilkapital/).fill("1000");
  await page.getByLabel(/Person, Vertrag, Tarif und Zahlungsereignisse/).check();
  await retirementButton(page, "Netto-Nachweis übernehmen").click();
  await expect(page.getByText("Nachweis für 2035 erfasst.", { exact: true })).toBeVisible();
  await expect(page.getByTestId("payout-net-special")).toHaveText(money(1550) + " netto");

  await netInsurance(page).selectOption("voluntary");
  await expect(page.getByTestId("payout-net-special")).toHaveText("Offen netto");
  await page.getByLabel("Zusätzliche KV/PV für Teilkapital 2035 in Euro").fill("22,50");
  await expect(page.getByTestId("payout-net-special")).toHaveText(money(1527.50) + " netto");
  await retirementButton(page, "Kundenansicht").click();
  await expect(page.getByText("Anbieter- oder Beitragsnachweis für 2035 erfassen")).toHaveCount(0);
  await expect(page.getByTestId("payout-net-special")).toHaveText("Offen netto");
  await useAdvisorView(page);
  await expect(page.getByText("Nachweis für 2035 erfasst.", { exact: true })).toHaveCount(0);
  await lump(page).fill("20");
  await expect(page.getByText("Nachweis für 2035 erfasst.", { exact: true })).toHaveCount(0);
  await lump(page).fill("30");
  await expect(page.getByTestId("payout-net-special")).toHaveText("Offen netto");
  await expect(page.getByText("Synthetische Leistungsmitteilung", { exact: true })).toHaveCount(0);
});

async function enterDocumentedNet(page: Page, funded: string, unfunded: string, settle = true) {
  await enter(page, "1000");
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await useAdvisorView(page);
  await product(page).selectOption("ruv-standard");
  await openPayoutDetails(page, "Vertrags- oder Angebotswert belegen");
  await openPayoutDetails(page, "Belegte Voraussetzungen (optional)");
  await retirementInput(page, "Abschlussmonat im neuen AVD-Tarif").fill("2027-01");
  await openPayoutDetails(page, "Belegte Kapitalanteile (optional)");
  await retirementInput(page, "Gefördertes Kapital in Euro").fill(funded);
  await retirementInput(page, "Ungefördertes Kapital in Euro").fill(unfunded);
  await submitProof(page, "confirmed", "1000", "V1");
  await source(page).selectOption("confirmed");
  if (settle) {
    await openPayoutDetails(page, "Kleinbetragsrente prüfen");
    await smallThreshold(page).fill("61,95");
    await smallCoverage(page).selectOption("none");
  } else {
    await lump(page).fill("30");
  }
  await openPayoutDetails(page, "Netto berechnen");
  if (settle) await page.getByLabel("Qualifizierte Kleinbetragsabfindung als Szenario ansetzen").check();
  await quickRate(page).fill("25");
  await netInsurance(page).selectOption("private");
}

async function submitNetEvidence(page: Page, values: { tax?: string; annual?: string; regular?: string; kv?: string }) {
  await openPayoutDetails(page, "Anbieter- oder Beitragsnachweis für 2035 erfassen");
  await page.getByLabel("Fundstelle im Nachweis").fill("Synthetischer Nachweis A5.3");
  await page.getByLabel("Geprüft gültig bis").fill("2036-12-31");
  if (values.annual !== undefined) {
    await page.getByLabel("Steuerliche Beträge laut Leistungsmitteilung").selectOption("annual");
    await page.getByLabel("Steuerlich anzusetzende Jahressumme 2035 in Euro").fill(values.annual);
  } else if (values.tax !== undefined || values.regular !== undefined) {
    await page.getByLabel("Steuerliche Beträge laut Leistungsmitteilung").selectOption("split");
    if (values.tax !== undefined) await page.getByLabel(/Steuerlich anzusetzendes/).fill(values.tax);
    if (values.regular !== undefined) await page.getByLabel("Steuerlich anzusetzende laufende Zahlungen 2035 in Euro").fill(values.regular);
  }
  if (values.kv !== undefined) {
    await page.getByLabel(/Zusätzliche KV\/PV laut Beitragsbescheid/).check();
    await page.getByLabel(/Belegte KV\/PV ·/).fill(values.kv);
  }
  await page.getByLabel(/Person, Vertrag, Tarif und Zahlungsereignisse/).check();
  await retirementButton(page, "Netto-Nachweis übernehmen").click();
  await expect(page.getByText("Nachweis für 2035 erfasst.", { exact: true })).toBeVisible();
}

test("A5.3 HOLD-01: 1,000 euros of documented funded benefits reject a zero tax proof", async ({ page }, info) => {
  await enterDocumentedNet(page, "1000", "0");
  const result = page.getByTestId("payout-net-special");
  await expect(result).toHaveText(money(750) + " netto");
  await submitNetEvidence(page, { tax: "0" });
  await expect(result).toHaveText("Offen netto");
  await expect(page.getByText(/Steuernachweis widerspricht/)).toBeVisible();
  await captureNet(page, info, "HOLD-01-Widerspruch.png");
  await retirementButton(page, "Netto-Nachweis entfernen").click();
  await expect(result).toHaveText(money(750) + " netto");
  await submitNetEvidence(page, { tax: "1000" });
  await expect(result).toHaveText(money(750) + " netto");
});

test("A5.3 HOLD-01: a positive proof for a mixed final payout cannot select loss offset", async ({ page }, info) => {
  await enterDocumentedNet(page, "700", "300");
  await openPayoutDetails(page, "Steuerliche Beitragsgrundlage für ungeförderte Zahlungen");
  await page.getByLabel("Unverbrauchte ungeförderte Beiträge in Euro").fill("500");
  await page.getByLabel("Grundlage für die 12-Jahres- und Altersprüfung").selectOption("new");
  await page.getByLabel(/Steuerlicher Vertragsbeginn/).fill("2027-01");
  await submitNetEvidence(page, { tax: "500" });
  await openPayoutDetails(page, "Jahresrechnung 2035 · nominal");
  await expect(yearlyTaxable(page)).toHaveText("Offen");
  const loss = page.getByLabel("Steuerlicher Verlustausgleich");
  await loss.selectOption("ignore");
  await expect(yearlyTaxable(page)).toHaveText(money(700));
  await expect(annualTax(page)).toHaveText(money(175));
  await retirementButton(page, "Vertieft").click();
  await page.getByLabel("Sonstiges zu versteuerndes Einkommen pro Jahr in Euro").fill("20000");
  await loss.selectOption("offset");
  await expect(yearlyTaxable(page)).toHaveText(money(500));
  await captureNet(page, info, "HOLD-01-Verlustausgleich.png");
  await retirementButton(page, "Schnellschätzung").click();
  await expect(yearlyTaxable(page)).toHaveText("Offen");
  await loss.selectOption("open");
  await expect(annualTax(page)).toHaveText("Offen");
});

test("A5.3 HOLD-01: annual and running proofs respect documented origin", async ({ page }) => {
  await enterDocumentedNet(page, "1000", "0", false);
  await openPayoutDetails(page, "Jahresrechnung 2035 · nominal");
  const modelTax = await annualTax(page).textContent();
  expect(modelTax).not.toBe("Offen");
  await submitNetEvidence(page, { annual: "0" });
  await expect(annualTax(page)).toHaveText("Offen");
  await retirementButton(page, "Netto-Nachweis entfernen").click();
  await expect(annualTax(page)).toHaveText(modelTax!);
  await submitNetEvidence(page, { regular: "0", tax: "300" });
  await expect(netRate(page)).toHaveText("Offen");
  await expect(page.getByText(/Steuernachweis widerspricht/)).toBeVisible();
});

test("A5.3 HOLD-02: voluntary GKV evidence and estimates expire on insurance context changes", async ({ page }, info) => {
  await enterDocumentedNet(page, "1000", "0");
  const result = page.getByTestId("payout-net-special");
  const estimate = page.getByLabel("Zusätzliche KV/PV für Kleinbetragsabfindung 2035 in Euro");
  await netInsurance(page).selectOption("voluntary");
  await submitNetEvidence(page, { tax: "1000", kv: "22,50" });
  await expect(result).toHaveText(money(727.50) + " netto");
  await netInsurance(page).selectOption("private");
  await expect(result).toHaveText(money(750) + " netto");
  await netInsurance(page).selectOption("voluntary");
  await expect(result).toHaveText("Offen netto");
  await openPayoutDetails(page, "Anbieter- oder Beitragsnachweis für 2035 erfassen");
  await expect(page.getByText("Nachweis für 2035 erfasst.", { exact: true })).toBeVisible();
  await submitNetEvidence(page, { kv: "22,50" });
  await expect(result).toHaveText(money(727.50) + " netto");

  await openPayoutDetails(page, "Beitragsgrundlagen der freiwilligen GKV");
  const reference = page.getByRole("combobox", { name: /^Beitragsbemessungsgrenze/ });
  await reference.selectOption("2026");
  await expect(result).toHaveText("Offen netto");
  await submitNetEvidence(page, { kv: "22,50" });
  await reference.selectOption("2027");
  await expect(result).toHaveText("Offen netto");
  await reference.selectOption("2026");
  await expect(result).toHaveText("Offen netto");
  await reference.selectOption("manual");
  await expect(result).toHaveText("Offen netto");

  for (const [label, value] of [
    ["Beitragsbemessungsgrenze monatlich in Euro", "5812,50"],
    ["Mindestbemessung monatlich in Euro", "1200"],
    ["Übrige beitragspflichtige Einnahmen monatlich in Euro", "5700"],
    ["Beitragsrelevanter Anteil der laufenden Bruttozahlung in %", "100"],
    ["Effektiver KV-Satz einschließlich Zusatzbeitrag in %", "17,5"],
    ["Effektiver PV-Satz in %", "2,5"],
  ] as const) {
    await estimate.fill("22,50");
    await expect(result).toHaveText(money(727.50) + " netto");
    const basis = page.getByLabel(label, { exact: true });
    await basis.fill(value);
    await expect(estimate).toHaveValue("");
    await expect(result).toHaveText("Offen netto");
    await basis.fill("");
    await expect(result).toHaveText("Offen netto");
  }
  await estimate.fill("22,50");
  await netInsurance(page).selectOption("private");
  await expect(result).toHaveText(money(750) + " netto");
  await netInsurance(page).selectOption("voluntary");
  await expect(estimate).toHaveValue("");
  await expect(result).toHaveText("Offen netto");
  await captureNet(page, info, "HOLD-02-KV-nach-Rueckwechsel-offen.png");
  await submitNetEvidence(page, { kv: "22,50" });
  await expect(result).toHaveText(money(727.50) + " netto");
  await retirementButton(page, "Netto-Nachweis entfernen").click();
  await expect(result).toHaveText("Offen netto");
});

async function enterDocumentedAnnuity(page: Page, unfunded: string, lumpPercent = "0") {
  await enter(page);
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await useAdvisorView(page);
  await product(page).selectOption("ruv-individuell");
  await form(page).selectOption("annuity");
  await page.getByLabel(/^Modellfaktor in Euro/).fill("40");
  await lump(page).fill(lumpPercent);
  await openPayoutDetails(page, "Vertrags- oder Angebotswert belegen");
  await openPayoutDetails(page, "Belegte Voraussetzungen (optional)");
  await retirementInput(page, "Abschlussmonat im neuen AVD-Tarif").fill("2027-01");
  await openPayoutDetails(page, "Belegte Kapitalanteile (optional)");
  await retirementInput(page, "Gefördertes Kapital in Euro").fill("175000");
  await retirementInput(page, "Ungefördertes Kapital in Euro").fill(unfunded);
  await submitProof(page, "confirmed", "250000", "V1");
  await source(page).selectOption("confirmed");
  await openPayoutDetails(page, "Netto berechnen");
  await page.getByLabel("Vollendetes Alter bei Rentenbeginn").fill("67");
  await quickRate(page).fill("25");
  await netInsurance(page).selectOption("private");
  await openPayoutDetails(page, "Jahresrechnung 2035 · nominal");
}

test("A5.3 HOLD-01: known mixed annuity protects the taxable and tax-free shares", async ({ page }, info) => {
  await enterDocumentedAnnuity(page, "75000");
  await expect(rate(page)).toHaveText(money(1000));
  await expect(yearlyTaxable(page)).toHaveText(money(9012));
  await expect(netRate(page)).toHaveText(money(812.25));

  for (const regular of ["8400", "12000"]) {
    await submitNetEvidence(page, { regular });
    await expect(yearlyTaxable(page)).toHaveText("Offen");
    await expect(netRate(page)).toHaveText("Offen");
    await expect(page.getByText(/Steuernachweis widerspricht/)).toBeVisible();
    if (regular === "12000") await captureNet(page, info, "HOLD-01-Leibrente-Obergrenze.png");
  }
  await submitNetEvidence(page, { regular: "9012" });
  await expect(yearlyTaxable(page)).toHaveText(money(9012));
  await expect(netRate(page)).toHaveText(money(812.25));
  await captureNet(page, info, "HOLD-01-Leibrente-Nachweis-passend.png");
});

test("A5.3 HOLD-01: partial annuity proof completes only the unknown origin", async ({ page }, info) => {
  await enterDocumentedAnnuity(page, "50000");
  await expect(netRate(page)).toHaveText("Offen");
  await submitNetEvidence(page, { regular: "8400" });
  await expect(yearlyTaxable(page)).toHaveText("Offen");
  await submitNetEvidence(page, { regular: "12000" });
  await expect(yearlyTaxable(page)).toHaveText("Offen");
  await submitNetEvidence(page, { regular: "9600" });
  await expect(yearlyTaxable(page)).toHaveText(money(9600));
  await expect(netRate(page)).toHaveText(money(800));
  await netOrigin(page).selectOption("funded");
  await expect(netRate(page)).toHaveText(money(800));
  await captureNet(page, info, "HOLD-01-Offener-Anteil-ergaenzt.png");
  await retirementButton(page, "Netto-Nachweis entfernen").click();
  await expect(netRate(page)).toHaveText(money(791.50));
});

test("A5.3 HOLD-01: a yearly certificate for annuity and capital keeps payment allocation open", async ({ page }) => {
  await enterDocumentedAnnuity(page, "75000", "20");
  const special = page.getByTestId("payout-net-special");
  await expect(netRate(page)).toHaveText(money(649.80));
  await expect(special).toHaveText("Offen netto");

  // 7,209.60 € taxable annuity plus 35,000 € funded lump-sum portion.
  await submitNetEvidence(page, { annual: "42000" });
  await expect(yearlyTaxable(page)).toHaveText("Offen");
  await submitNetEvidence(page, { annual: "58000" });
  await expect(yearlyTaxable(page)).toHaveText("Offen");
  await submitNetEvidence(page, { annual: "45000" });
  await expect(yearlyTaxable(page)).toHaveText(money(45000));
  await expect(annualTax(page)).toHaveText(money(11250));
  await expect(special).toHaveText("Offen netto");
  await expect(netRate(page)).toHaveText("Offen");

  await openPayoutDetails(page, "Steuerliche Beitragsgrundlage für ungeförderte Zahlungen");
  await page.getByLabel("Unverbrauchte ungeförderte Beiträge in Euro").fill("50000");
  await page.getByLabel("Grundlage für die 12-Jahres- und Altersprüfung").selectOption("new");
  await page.getByLabel(/Steuerlicher Vertragsbeginn/).fill("2027-01");
  await expect(yearlyTaxable(page)).toHaveText("Offen");
  await retirementButton(page, "Netto-Nachweis entfernen").click();
  await expect(special).toHaveText(money(40000) + " netto");
  await submitNetEvidence(page, { tax: "35000" });
  await expect(special).toHaveText("Offen netto");
  await submitNetEvidence(page, { tax: "40000" });
  await expect(special).toHaveText(money(40000) + " netto");
});

test("HU02: Union recalculates at the model interval and preserves the neutral path", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page);
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await product(page).selectOption("basis");
  await expect(endAge(page)).toHaveValue("85");
  await expect(endAge(page)).not.toBeEditable();
  await expect(rate(page)).toHaveText(money(1152.07));
  const monthly = page.getByRole("figure", { name: "Monatliche Bruttoauszahlung" });
  await monthly.getByText("Wertetabelle · Monatliche Bruttoauszahlung").click();
  await expect(monthly.getByRole("row", { name: /^01\/2036 / }).getByRole("cell")).toHaveText(money(1187.74));
  await monthly.getByText("Wertetabelle · Monatliche Bruttoauszahlung").click();
  await captureNet(page, info, "HU02-Desktop-Basis.png");

  for (const id of ["pro", "garantie"]) {
    await product(page).selectOption(id);
    await endAge(page).fill("85");
    await expect(rate(page)).toHaveText(money(1152.07));
    await expect(page.getByText(/alle 36 Monate neu berechnet/)).toBeVisible();
    await monthly.getByText("Wertetabelle · Monatliche Bruttoauszahlung").click();
    await expect(monthly.getByRole("row", { name: /^01\/2036 / }).getByRole("cell")).toHaveText(money(1152.07));
    await expect(monthly.getByRole("row", { name: /^01\/2038 / }).getByRole("cell")).toHaveText(money(1269.98));
    await monthly.getByText("Wertetabelle · Monatliche Bruttoauszahlung").click();
    await endAge(page).fill("84");
    await expect(rate(page)).toHaveCount(0);
    await endAge(page).fill("96");
    await expect(rate(page)).toBeVisible();
  }
  await retirementButton(page, "Kaufkraft").click();
  await endAge(page).fill("85");
  await expect(rate(page)).toHaveText(money(1152.07 / 1.02 ** (97 / 12)));
  await product(page).selectOption("neutral");
  await expect(monthly).toBeVisible(); // Neutral plan now prioritizes monthly payments, too.
  await expect(lump(page)).toHaveValue("0");
  await expect(endAge(page)).toHaveValue("90");
});

async function enterUnionProof(page: Page, total: string, funded: string, unfunded: string) {
  await enter(page);
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await useAdvisorView(page);
  await product(page).selectOption("basis");
  await openPayoutDetails(page, "Vertrags- oder Angebotswert belegen");
  await openPayoutDetails(page, "Belegte Kapitalanteile (optional)");
  await retirementInput(page, "Gefördertes Kapital in Euro").fill(funded);
  await retirementInput(page, "Ungefördertes Kapital in Euro").fill(unfunded);
  await smallPensionProof(page, "V1", total);
  await payoutReturn(page).fill("0");
}

const fundedLump = (page: Page) => retirementInput(page, "Entnahme aus gefördertem Kapital in %");
const unfundedLump = (page: Page) => retirementInput(page, "Entnahme aus ungefördertem Kapital in %");
const lumpValue = (page: Page) => page.getByTestId("payout-lump");

test("HU02: separate payments use confirmed origins and only a bound closing proof settles tax", async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enterUnionProof(page, "250000", "200000", "50000");
  await expect(fundedLump(page)).toHaveValue("0");
  await expect(unfundedLump(page)).toHaveValue("0");
  await fundedLump(page).fill("30");
  await expect(lumpValue(page)).toHaveText(money(60000));
  await unfundedLump(page).fill("100");
  await expect(page.getByText(/Die kombinierte Entnahme ist eine Modellannahme/)).toBeVisible();
  await expect(lumpValue(page)).toHaveText(money(110000));
  await expect(amount(page)).toHaveText(money(140000));
  await expect(rate(page)).toHaveText(money(645.16));
  await expect(page.getByTestId("payout-total")).toHaveText(money(250000));
  expect(await page.locator(".avd-payout").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await captureNet(page, info, "HU02-Notebook-Kombination.png");

  await openPayoutDetails(page, "Netto berechnen");
  await quickRate(page).fill("25");
  await netInsurance(page).selectOption("private");
  const special = page.getByTestId("payout-net-special");
  await expect(special).toHaveText("Offen netto");
  const contributionTitle = "Steuerliche Beitragsgrundlage für ungeförderte Zahlungen";
  await openPayoutDetails(page, contributionTitle);
  await retirementInput(page, "Unverbrauchte ungeförderte Beiträge in Euro").fill("40000");
  await page.getByLabel("Grundlage für die 12-Jahres- und Altersprüfung").selectOption("legacy");
  await retirementInput(page, "Steuerlicher Vertragsbeginn (JJJJ-MM oder JJJJ-MM-TT)").fill("2022-01");
  await retirementInput(page, "Geburtsdatum (JJJJ-MM oder JJJJ-MM-TT)").fill("1968-01");
  await expect(special).toHaveText("Offen netto");
  await page.getByLabel(/Beleg zur steuerlichen Endabrechnung für Vertrag V1/).fill("Synthetische Leistungsmitteilung");
  await page.getByRole("checkbox", { name: /den ungeförderten Teilbestand von/ }).check();
  await retirementButton(page, "Endabrechnung belegen").click();
  await expect(special).toHaveText(money(93750) + " netto");
  await openPayoutDetails(page, "Jahresrechnung 2035 · nominal");
  await expect(yearlyTaxable(page)).toHaveText(money(72741.92));
  await expect(annualTax(page)).toHaveText(money(18185.48));
  await captureNet(page, info, "HU02-Notebook-Netto.png");

  await fundedLump(page).fill("20");
  await fundedLump(page).fill("30");
  await openPayoutDetails(page, "Netto berechnen");
  await openPayoutDetails(page, contributionTitle);
  await expect(retirementButton(page, "Endabrechnung belegen")).toBeDisabled();
  await expect(special).toHaveText("Offen netto");
  await expect(proofAmount(page, "confirmed")).toContainText(money(250000));
});

test("HU02: unassigned funds stay invested and a complete withdrawal has no monthly plot", async ({ page }) => {
  await enterUnionProof(page, "250000", "100000", "50000");
  await fundedLump(page).fill("30");
  await unfundedLump(page).fill("100");
  await expect(lumpValue(page)).toHaveText(money(80000));
  await expect(amount(page)).toHaveText(money(170000));
  await openPayoutDetails(page, "Netto berechnen");
  await quickRate(page).fill("25");
  await netInsurance(page).selectOption("voluntary");
  const special = page.getByTestId("payout-net-special");
  const estimate = page.getByLabel("Zusätzliche KV/PV für Teilkapital 2035 in Euro");
  const contribution = page.getByText("Zusätzliche KV/PV", { exact: true }).filter({ visible: true }).locator("..").locator("dd");
  await expect(special).toHaveText("Offen netto");
  await expect(contribution).toHaveText("Offen");
  await estimate.fill("22,50");
  await expect(contribution).toHaveText(money(22.50));
  await netOrigin(page).selectOption("funded");
  await expect(estimate).toHaveValue("22,50");
  await expect(contribution).toHaveText(money(22.50));
  await expect(special).toHaveText("Offen netto");
  await expect(lumpValue(page)).toHaveText(money(80000));
  await unfundedLump(page).fill("100,01");
  await expect(rate(page)).toHaveCount(0);
  await expect(page.getByText(/Geben Sie 0 bis 30 % des geförderten/)).toBeVisible();
  await product(page).selectOption("neutral");
  await lump(page).fill("31");
  await expect(rate(page)).toHaveCount(0);

  await enterUnionProof(page, "50000", "0", "50000");
  await unfundedLump(page).fill("100");
  await expect(lumpValue(page)).toHaveText(money(50000));
  await expect(amount(page)).toHaveText(money(0));
  await expect(rate(page)).toHaveCount(0);
  await expect(chart(page)).toHaveCount(0);
  await openPayoutDetails(page, "Netto berechnen");
  await expect(page.getByTestId("payout-net-special")).toHaveCount(1);
  await expect(netRate(page)).toHaveCount(0);
});

test("HU02 HOLD-01: an estimated origin cannot borrow a confirmed contribution basis", async ({ page }) => {
  await enterUnionProof(page, "250000", "100000", "50000");
  await fundedLump(page).fill("30");
  await unfundedLump(page).fill("100");
  await openPayoutDetails(page, "Netto berechnen");
  await quickRate(page).fill("25");
  await netInsurance(page).selectOption("voluntary");
  const estimate = page.getByLabel("Zusätzliche KV/PV für Teilkapital 2035 in Euro");
  await openPayoutDetails(page, "Beitragsgrundlagen der freiwilligen GKV");
  for (const [label, value] of [
    ["Beitragsbemessungsgrenze monatlich in Euro", "5812,50"],
    ["Mindestbemessung monatlich in Euro", "1200"],
    ["Übrige beitragspflichtige Einnahmen monatlich in Euro", "5700"],
    ["Beitragsrelevanter Anteil der laufenden Bruttozahlung in %", "100"],
    ["Effektiver KV-Satz einschließlich Zusatzbeitrag in %", "17,5"],
    ["Effektiver PV-Satz in %", "2,5"],
  ] as const) await page.getByLabel(label, { exact: true }).fill(value);
  await estimate.fill("55");

  const origin = netOrigin(page);
  const share = page.getByLabel("Ungeförderter Anteil am offenen Kapital in %");
  await origin.selectOption("mix");
  await share.fill("100");
  const contributionTitle = "Steuerliche Beitragsgrundlage für ungeförderte Zahlungen";
  await openPayoutDetails(page, contributionTitle);
  const contributions = retirementInput(page, "Unverbrauchte ungeförderte Beiträge in Euro");
  await contributions.fill("40000");
  await page.getByLabel("Grundlage für die 12-Jahres- und Altersprüfung").selectOption("legacy");
  await retirementInput(page, "Steuerlicher Vertragsbeginn (JJJJ-MM oder JJJJ-MM-TT)").fill("2022-01");
  await retirementInput(page, "Geburtsdatum (JJJJ-MM oder JJJJ-MM-TT)").fill("1968-01");
  const special = page.getByTestId("payout-net-special");
  const confirmClosing = async () => {
    await page.getByLabel(/Beleg zur steuerlichen Endabrechnung für Vertrag V1/).fill("Synthetische Leistungsmitteilung");
    await page.getByRole("checkbox", { name: /den ungeförderten Teilbestand von/ }).check();
    await retirementButton(page, "Endabrechnung belegen").click();
  };
  await openPayoutDetails(page, "Jahresrechnung 2035 · nominal");
  await expect(special).toHaveText("Offen netto");
  await confirmClosing();

  const difference = page.getByText("Unterschiedsbetrag vor Halbierung und Verlustausgleich", { exact: true }).locator("..").locator("dd");
  const monthlyContribution = page.getByText("Zusätzliche KV/PV je Zahlungsmonat", { exact: true }).locator("..").locator("dd");
  await expect(lumpValue(page)).toHaveText(money(80000));
  await expect(amount(page)).toHaveText(money(170000));
  await expect(rate(page)).toHaveText(money(783.41));
  await expect(yearlyTaxable(page)).toHaveText("Offen");
  await expect(difference).toHaveText("Offen");
  await expect(annualTax(page)).toHaveText("Offen");
  await expect(netRate(page)).toHaveText("Offen");
  await expect(special).toHaveText("Offen netto");
  await expect(monthlyContribution).toHaveText(money(22.50));
  await expect(estimate).toHaveValue("55");

  await origin.selectOption("funded");
  await expect(contributions).toHaveValue("40000");
  await expect(page.getByText(/Endabrechnung laut Beleg/)).toBeVisible();
  await expect(difference).toHaveText(money(10000));
  await expect(yearlyTaxable(page)).toHaveText(money(44400.92));
  await expect(special).toHaveText(money(71195) + " netto");
  await origin.selectOption("mix");
  await expect(share).toHaveValue("100");
  await expect(annualTax(page)).toHaveText("Offen");
  await expect(estimate).toHaveValue("55");

  await contributions.fill("60000");
  await expect(page.getByText(/Endabrechnung laut Beleg/)).toHaveCount(0);
  const loss = page.getByLabel("Steuerlicher Verlustausgleich");
  await expect(loss).toHaveCount(0);
  await confirmClosing();
  await expect(loss).toHaveValue("open");
  await loss.selectOption("ignore");
  await expect(annualTax(page)).toHaveText("Offen");
  await expect(special).toHaveText("Offen netto");
  await expect(monthlyContribution).toHaveText(money(22.50));

  await fundedLump(page).fill("20");
  await fundedLump(page).fill("30");
  await openPayoutDetails(page, "Netto berechnen");
  await openPayoutDetails(page, contributionTitle);
  await expect(contributions).toHaveValue("");
  await expect(retirementButton(page, "Endabrechnung belegen")).toBeDisabled();
  await expect(special).toHaveText("Offen netto");
  await expect(lumpValue(page)).toHaveText(money(80000));
});

const comparisonTotal = (page: Page) => page.getByTestId("payout-strategy-comparison")
  .getByRole("row", { name: /^Kumuliert bis Planende/ }).getByRole("cell");
const comparisonRate = (page: Page) => page.getByTestId("payout-strategy-comparison")
  .getByRole("row", { name: /^Erste Monatsleistung/ }).getByRole("cell");

async function enterCostComparison(page: Page) {
  await enter(page, "100000");
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await useAdvisorView(page);
  await product(page).selectOption("ruv-standard");
  await openPayoutDetails(page, "Kapitalherkunft und Belegstatus");
  await openPayoutDetails(page, "Vertrags- oder Angebotswert belegen");
  await submitProof(page, "confirmed", "100000", "V1");
  await source(page).selectOption("confirmed");
  await payoutReturn(page).fill("0");
}

async function recordComparisonCost(page: Page, included = false, month = "2035-01") {
  await openPayoutDetails(page, "Einmalige Auszahlkosten belegen");
  await retirementInput(page, "Belegte Auszahlkosten in Euro").fill("10000");
  await retirementInput(page, "Kostenmonat").fill(month);
  await retirementInput(page, "Beleg zu den Auszahlkosten").fill("Synthetische Auszahlkosten V1");
  await page.getByRole("checkbox", { name: /Ich habe diesen einmaligen Abzug/ }).check();
  await page.getByRole("checkbox", { name: /bereits in der Rendite/ }).setChecked(included);
  await retirementButton(page, "Kostenbeleg übernehmen").click();
}

async function saveComparison(page: Page) {
  await openPayoutDetails(page, "Bis zu drei Auszahlungsstrategien vergleichen");
  await retirementButton(page, "Aktuelle Strategie vormerken").click();
}

test("NUTZUNG HOLD-01: saved R+V plan retains exactly 90000 euros after switching to annuity", async ({ page }) => {
  await enterCostComparison(page);
  await recordComparisonCost(page);
  await expect(page.getByTestId("payout-total")).toHaveText(money(90000));
  await saveComparison(page);
  await endAge(page).fill("90");
  await expect(comparisonTotal(page)).toHaveText([money(90000), money(90000)]);
  await form(page).selectOption("annuity");
  await expect(comparisonTotal(page)).toHaveText(["Lebensdauer abhängig", money(90000)]);
  await expect(rate(page)).toHaveText(money(300));
  await form(page).selectOption("plan");
  await expect(page.getByTestId("payout-total")).toHaveText(money(90000));
  await expect(comparisonTotal(page)).toHaveText([money(90000), money(90000)]);
});

test("NUTZUNG HOLD-02: Unicode minus in saved neutral plan matches 284.40 euros", async ({ page }) => {
  await enter(page, "100000");
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await payoutReturn(page).fill("0");
  await expect(rate(page)).toHaveText(money(362.32));
  await saveComparison(page);
  await payoutReturn(page).fill("−2");
  await expect(rate(page)).toHaveText(money(284.40));
  await expect(comparisonRate(page)).toHaveText([money(284.40), money(362.32)]);
  await saveComparison(page);
  await payoutReturn(page).fill("3");
  await expect(comparisonRate(page).nth(2)).toHaveText(money(284.40));
});

test("NUTZUNG HOLD-01: cost-dependent strategy opens on invalid evidence and reuses only a valid replacement", async ({ page }) => {
  await enterCostComparison(page);
  await recordComparisonCost(page);
  await saveComparison(page);
  await endAge(page).fill("90");
  await form(page).selectOption("annuity");
  await expect(comparisonTotal(page).nth(1)).toHaveText(money(90000));

  // Switching away from confirmed capital is not a valid basis for this proof.
  await source(page).selectOption("main");
  await expect(comparisonTotal(page).nth(1)).toHaveText("Modell offen");
  await expect(rate(page)).toHaveText(money(300));
  await source(page).selectOption("confirmed");
  await expect(comparisonTotal(page).nth(1)).toHaveText(money(90000));

  // A foreign contract may not replace the proof or its attached costs.
  await openPayoutDetails(page, "Kapitalherkunft und Belegstatus");
  await openPayoutDetails(page, "Vertrags- oder Angebotswert belegen");
  await submitProof(page, "confirmed", "99999", "V2");
  await expect(comparisonTotal(page).nth(1)).toHaveText(money(90000));

  // Even an equal capital amount newly attested on V1 is a different proof version.
  await submitProof(page, "confirmed", "100000", "V1");
  await expect(comparisonTotal(page).nth(1)).toHaveText("Modell offen");
  await form(page).selectOption("plan");
  await expect(page.getByTestId("payout-total")).toHaveText(money(100000));
  await recordComparisonCost(page, true);
  await expect(page.getByTestId("payout-total")).toHaveText(money(100000));
  await expect(comparisonTotal(page)).toHaveText([money(100000), money(100000)]);
  await form(page).selectOption("annuity");
  await expect(comparisonTotal(page).nth(1)).toHaveText(money(100000));

  await form(page).selectOption("plan");
  await openPayoutDetails(page, "Einmalige Auszahlkosten belegen");
  await retirementButton(page, "Kostenbeleg entfernen").click();
  await expect(comparisonTotal(page).nth(1)).toHaveText("Modell offen");
  await recordComparisonCost(page);
  await expect(comparisonTotal(page)).toHaveText([money(90000), money(90000)]);

  // A new payout date is a different dated capital/cost basis.
  await source(page).selectOption("main");
  await date(page).fill("2035-02");
  await expect(comparisonTotal(page).nth(1)).toHaveText("Modell offen");
  await expect(page.getByText("Einmalige Auszahlkosten belegen", { exact:true })).toHaveCount(0);
  await product(page).selectOption("ruv-garantie-80");
  await expect(page.getByTestId("payout-strategy-comparison")).toHaveCount(0);
});

test("NUTZUNG HOLD-01: late plan costs remain strategy-specific and subsequently used costs require evidence", async ({ page }) => {
  await enterCostComparison(page);
  await saveComparison(page);
  await endAge(page).fill("90");
  await recordComparisonCost(page, false, "2055-01");
  // The shorter saved plan ends before the cost event.
  await expect(page.getByTestId("payout-total")).toHaveText(money(90000));
  await expect(comparisonTotal(page)).toHaveText([money(90000), money(100000)]);
  await form(page).selectOption("annuity");
  await expect(comparisonTotal(page).nth(1)).toHaveText(money(100000));
  await form(page).selectOption("plan");
  // An applicable newly recorded cost affects the saved plan exactly once.
  await recordComparisonCost(page);
  await expect(comparisonTotal(page)).toHaveText([money(90000), money(90000)]);
  await form(page).selectOption("annuity");
  await expect(comparisonTotal(page).nth(1)).toHaveText(money(90000));
  await source(page).selectOption("main");
  await expect(comparisonTotal(page).nth(1)).toHaveText("Modell offen");
  await source(page).selectOption("confirmed");
  await expect(comparisonTotal(page).nth(1)).toHaveText(money(90000));
});

test("NUTZUNG HOLD-02: identical payout return grammar, cent results and invalid input handling", async ({ page }) => {
  await enter(page, "100000");
  await enterStep(page, "A5");
  await date(page).fill("2035-01");
  await payoutReturn(page).fill("0");
  await saveComparison(page);
  for (const text of ["−2", "-2", "−2,00", "-2.00", " −2 "]) {
    await payoutReturn(page).fill(text);
    await expect(rate(page)).toHaveText(money(284.40));
    await expect(comparisonRate(page)).toHaveText([money(284.40), money(362.32)]);
  }
  for (const text of ["−10", "-2,25", "0,00", "3,50", "3.50", "15"]) {
    await payoutReturn(page).fill(text);
    const actual = await rate(page).innerText();
    await expect(comparisonRate(page).nth(0)).toHaveText(actual);
    await expect(comparisonRate(page).nth(1)).toHaveText(money(362.32));
  }
  for (const text of ["", "−", "-", "15,01", "−10.01", "2,555", "2,"]) {
    await payoutReturn(page).fill(text);
    await expect(rate(page)).toHaveCount(0);
    await expect(page.getByTestId("payout-strategy-comparison")).toHaveCount(0);
  }
  await payoutReturn(page).fill("−2");
  await expect(comparisonRate(page)).toHaveText([money(284.40), money(362.32)]);
});
