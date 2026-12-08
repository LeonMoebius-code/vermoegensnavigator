import { expect, test, type Page } from "@playwright/test";
import { enterStep, retirementButton, retirementInput, useAdvisorView } from "./ap04b-ux2-helpers";

import { evidenceB, fundingFile, personYear } from "./avd-r88-fixtures";

const money = (value: number) => value.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const field = retirementInput;
const concepts = (page: Page) => page.getByRole("combobox", { name: "Anlagekonzept im Stresstest", exact: true });
const metric = (page: Page, name: string) => page.getByTestId(`stress-${name}`);
const openStress = (page: Page) => retirementButton(page, "Dynamischer Stresstest").click();

async function enter(page: Page, employee = false, finish = "2027-12") {
  await page.clock.setFixedTime(new Date("2026-12-07T12:00:00Z"));
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: /Altersvorsorge/ }).click();
  await retirementButton(page, "Neue Altersvorsorge planen").click();
  if (employee) {
    await field(page, "Geburtsjahr (optional)").fill("1995");
    await field(page, "Berufsgruppe im Beitragsjahr").selectOption("employee");
    await field(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("no");
  }
  await enterStep(page, "A4");
  await field(page, "Letzter Sparmonat").fill(finish);
  await field(page, "Monatsrate in Euro").fill("150");
  await page.getByText("Anfangsbestand und Einmalzahlung", { exact: true }).click();
  await field(page, "Anfangsbestand in Euro").fill("100000");
}

test("A4.2 S08/S18/S24/S27: starts without a product, matches A4.1 and invalidates malformed stress", async ({ page }) => {
  await enter(page);
  await expect(page.getByTestId("capital-end")).toHaveText(money(107848.98));
  await openStress(page);
  await expect(field(page, "Crashmonat")).toHaveValue("2027-06");
  await expect(metric(page, "end-base")).toHaveText(money(107848.98));
  await expect(metric(page, "end-impact")).toHaveText(money(65135.57));
  await expect(metric(page, "before")).toHaveText(money(103717.32));
  await expect(metric(page, "loss")).toHaveText(money(-41486.93));
  await expect(metric(page, "after")).toHaveText(money(62230.39));
  await expect(metric(page, "equity-before")).toHaveText("100 %");
  await retirementButton(page, "Kaufkraft").click();
  await expect(metric(page, "end-base")).toHaveText(money(107848.98 / 1.02));
  await expect(metric(page, "equity-before")).toHaveText("100 %");
  await field(page, "Aktienmarktverlust in %").fill("-101");
  await expect(metric(page, "end-impact")).toHaveCount(0);
  await field(page, "Aktienmarktverlust in %").fill("0");
  await expect(metric(page, "end-difference")).toHaveText(money(0));
  await field(page, "Crashmonat").fill("2028-01");
  await expect(metric(page, "end-impact")).toHaveCount(0);
  await retirementButton(page, "Standardmonat einsetzen").click();
  await expect(metric(page, "end-difference")).toHaveText(money(0));
});

test("A4.2 S25/S26: removed A3 products and changed contribution or funding refresh both paths", async ({ page }) => {
  await enter(page, true);
  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  for (const id of ["basis", "pro", "ruv-standard"]) await page.getByTestId(`product-${id}`).getByRole("checkbox").check();
  await enterStep(page, "A4");
  await openStress(page);
  await concepts(page).selectOption("basis");
  await expect(metric(page, "end-base")).not.toHaveText("Offen");
  await enterStep(page, "A3");
  for (const id of ["basis", "pro", "ruv-standard"]) await page.getByTestId(`product-${id}`).getByRole("checkbox").uncheck();
  await enterStep(page, "A4");
  await openStress(page);
  await expect(concepts(page)).toHaveValue("equity");
  const original = [await metric(page, "end-base").textContent(), await metric(page, "end-impact").textContent()];
  await retirementButton(page, "Sparplan in A4.1 bearbeiten").click();
  await field(page, "Monatsrate in Euro").fill("100");
  await openStress(page);
  const updated = [await metric(page, "end-base").textContent(), await metric(page, "end-impact").textContent()];
  expect(updated[0]).not.toBe(original[0]);
  expect(updated[1]).not.toBe(original[1]);
  await enterStep(page, "A1");
  await field(page, "Berufsgruppe im Beitragsjahr").selectOption("");
  await enterStep(page, "A4");
  await openStress(page);
  expect(await metric(page, "end-base").textContent()).not.toBe(updated[0]);
  expect(await metric(page, "end-impact").textContent()).not.toBe(updated[1]);
});

test("A4.2: six public profiles, explicit assumptions and separate guarantee", async ({ page }) => {
  await enter(page, false, "2035-12");
  await openStress(page);
  const model = concepts(page);
  for (const id of ["basis", "pro", "garantie", "ruv-standard", "ruv-individuell", "ruv-garantie-80"]) {
    await model.selectOption(id);
    if (id === "garantie") {
      await expect(metric(page, "end-base")).toHaveCount(0);
      await page.getByRole("combobox", { name: "Modellvariante", exact: true }).selectOption("40");
    }
    await expect(metric(page, "end-base")).not.toHaveText("Offen");
    await expect(metric(page, "end-impact")).not.toHaveText("Offen");
  }
  await expect(page.getByText(/Beitragsgarantie bei Auszahlbeginn/)).toBeVisible();
  await expect(page.getByText(/80\s+% der maßgeblichen Einzahlungen/)).toBeVisible();
  await expect(page.getByText(/Betrag offen/)).toBeVisible();
  await expect(page.locator(".avd-stress-development").getByRole("button", { name: /PDF|Export|Speichern/ })).toHaveCount(0);
  await model.selectOption("basis");
  await field(page, "Ohne Ablaufmanagement vergleichen").check();
  await expect(page.getByRole("table", { name: "Ablaufmanagement im Vergleich" })).toBeVisible();
  await useAdvisorView(page);
  await expect(model).toHaveValue("basis");
  await expect(metric(page, "end-base")).not.toHaveText("Offen");
});

test("A4.2 S14/S28: monthly marker, separate payout horizon and current result after navigation", async ({ page }) => {
  await enter(page, false, "2029-12");
  await openStress(page);
  await field(page, "Angenommener Auszahlbeginn").fill("2035-01");
  await expect(field(page, "Crashmonat")).toHaveValue("2030-01");
  await expect(page.getByText(/Modellkapital vor Auszahlung 01\/2035 · Letzter Sparmonat 12\/2029/)).toBeVisible();
  const figure = page.getByRole("figure", { name: "Kapital mit und ohne Crash", exact: true });
  const shares = page.getByRole("figure", { name: "Tatsächliche Aktienquote am Monatsende", exact: true });
  await expect(shares.locator(".avd-event-dot")).toBeVisible();
  const svg = figure.locator("svg");
  await svg.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
  const plot = (await svg.boundingBox())!, marker = (await figure.getByTestId("avd-crash-marker").boundingBox())!;
  await page.mouse.move(marker.x + marker.width / 2, marker.y + marker.height / 2);
  await page.mouse.down();
  await page.mouse.move(plot.x + plot.width * .74, marker.y + marker.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(field(page, "Crashmonat")).not.toHaveValue("2030-01");
  const moved = await field(page, "Crashmonat").inputValue();
  const control = page.getByRole("slider", { name: "Crashmonat einstellen", exact: true });
  await control.press("ArrowRight");
  await expect(field(page, "Crashmonat")).not.toHaveValue(moved);
  const currentMonth = await field(page, "Crashmonat").inputValue();
  const latest = await metric(page, "end-impact").textContent();
  await retirementButton(page, "Sparplan in A4.1 bearbeiten").click();
  await openStress(page);
  await expect(field(page, "Crashmonat")).toHaveValue(currentMonth);
  await expect(metric(page, "end-impact")).toHaveText(latest!);
  await expect(figure.locator(".avd-event")).toHaveCount(1);
});

test("A4.2 mobile: marker accepts touch and both charts keep the selected month", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    locale: "de-DE", timezoneId: "Europe/Berlin" });
  try {
    const page = await context.newPage();
    await enter(page);
    await openStress(page);
    const figure = page.getByRole("figure", { name: "Kapital mit und ohne Crash", exact: true });
    const shares = page.getByRole("figure", { name: "Tatsächliche Aktienquote am Monatsende", exact: true });
    const svg = figure.locator("svg");
    await svg.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
    const plot = (await svg.boundingBox())!, marker = (await figure.getByTestId("avd-crash-marker").boundingBox())!;
    const touch = await context.newCDPSession(page);
    const y = marker.y + marker.height / 2;
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: marker.x + marker.width / 2, y }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: plot.x + plot.width * .8, y }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(field(page, "Crashmonat")).not.toHaveValue("2027-06");
    await expect(figure.locator(".avd-crosshair")).toHaveCount(1);
    await expect(shares.locator(".avd-crosshair")).toHaveCount(1);
    expect(await page.locator(".avd-stress-development").evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await retirementButton(page, "Nominal").tap();
    await expect(shares.locator(".avd-crosshair")).toHaveCount(0);
  } finally { await context.close(); }
});

test("A4.2 HOLD-01: an imported February 2031 special payment survives only in windows containing that month", async ({ page }) => {
  await enter(page, false, "2029-12");
  await field(page, "Anfangsbestand in Euro").fill("0");
  await field(page, "Nettomodellrendite in %").fill("0");
  await field(page, "Monatsrate in Euro").fill("0");

  await enterStep(page, "A2");
  await useAdvisorView(page);
  await page.getByText("Förderbelege und mehrere Verträge", { exact: true }).click();
  const first = personYear({ children: [], contracts: [{ id: "V1", ownCents: 100000, eligibility: evidenceB }] });
  const later = personYear({ ...first, year: 2031, contracts: [{ id: "V1", ownCents: 70000, eligibility: evidenceB }] });
  const evidence = fundingFile([first, later]);
  const data = { ...evidence, ownPayments: evidence.ownPayments.map((event, i) => ({ ...event, month: i ? "2031-02" : "2027-01" })) };
  await field(page, "Förderakte auswählen").setInputFiles({ name: "synthetische-sonderzahlung.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)) });
  await expect(page.getByText("Förderakte übernommen.", { exact: true })).toBeVisible();

  await enterStep(page, "A4");
  await openStress(page);
  const payout = field(page, "Angenommener Auszahlbeginn");
  const month = field(page, "Crashmonat");
  const figure = page.getByRole("figure", { name: "Kapital mit und ohne Crash", exact: true });
  const feb = figure.getByRole("row", { name: /^02\/2031 / });
  const jan = figure.getByRole("row", { name: /^01\/2031 / });
  await payout.fill("2035-01");
  await month.fill("2031-02");
  await figure.getByText("Wertetabelle · Kapital mit und ohne Crash", { exact: true }).click();
  await expect(jan.getByRole("cell")).toHaveText([money(1000), money(1000)]);
  await expect(feb.getByRole("cell")).toHaveText([money(1700), money(1300)]);
  await expect(metric(page, "after")).toHaveText(money(600));
  await expect(figure.getByRole("row", { name: /^12\/2034 / }).getByRole("cell")).toHaveText([money(1700), money(1300)]);

  await month.fill("2031-01");
  await payout.fill("2031-02");
  await figure.getByText("Wertetabelle · Kapital mit und ohne Crash", { exact: true }).click();
  await expect(feb).toHaveCount(0);
  await expect(jan.getByRole("cell")).toHaveText([money(1000), money(600)]);

  await payout.fill("2035-01");
  await month.fill("2031-02");
  await figure.getByText("Wertetabelle · Kapital mit und ohne Crash", { exact: true }).click();
  await expect(feb.getByRole("cell")).toHaveText([money(1700), money(1300)]);
});
