import { expect, test, type Page } from "@playwright/test";
import { enterStep, retirementButton, retirementInput, useAdvisorView } from "./ap04b-ux2-helpers";

import { evidenceB, fundingFile, personYear } from "./avd-r88-fixtures";

const money = (value: number) => value.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const field = retirementInput;
const products = (page: Page) => page.getByRole("combobox", { name: "Produkt im Stresstest", exact: true });
const selectProduct = async (page: Page, id: string) => {
  const mode = retirementButton(page, "Produktszenario");
  if (await mode.getAttribute("aria-pressed") !== "true") await mode.click();
  await products(page).selectOption(id);
};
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
  await expect(metric(page, "end-base")).toHaveAttribute("data-cents", String(Math.round((107848.98) * 100)));
  await expect(metric(page, "end-impact")).toHaveAttribute("data-cents", String(Math.round((65135.57) * 100)));
  await expect(metric(page, "before")).toHaveAttribute("data-cents", String(Math.round((103717.32) * 100)));
  await expect(metric(page, "loss")).toHaveAttribute("data-cents", String(Math.round((-41486.93) * 100)));
  await expect(metric(page, "after")).toHaveAttribute("data-cents", String(Math.round((62230.39) * 100)));
  await expect(metric(page, "equity-before")).toHaveText("100 %");
  await retirementButton(page, "Kaufkraft").click();
  await expect(metric(page, "end-base")).toHaveAttribute("data-cents", String(Math.round((107848.98 / 1.02) * 100)));
  await expect(metric(page, "equity-before")).toHaveText("100 %");
  await field(page, "Aktienmarktverlust in %").fill("-101");
  await expect(metric(page, "end-impact")).toHaveCount(0);
  await field(page, "Aktienmarktverlust in %").fill("0");
  await expect(metric(page, "end-difference")).toHaveAttribute("data-cents", String(Math.round((0) * 100)));
  await field(page, "Crashmonat").fill("2028-01");
  await expect(metric(page, "end-impact")).toHaveCount(0);
  await retirementButton(page, "Standardmonat einsetzen").click();
  await expect(metric(page, "end-difference")).toHaveAttribute("data-cents", String(Math.round((0) * 100)));
});

test("A4.2 S25/S26: removed A3 products and changed contribution or funding refresh both paths", async ({ page }) => {
  await enter(page, true);
  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  for (const id of ["basis", "pro", "ruv-standard"]) await page.getByTestId(`product-${id}`).getByRole("checkbox").check();
  await enterStep(page, "A4");
  await openStress(page);
  await selectProduct(page, "basis");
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
  const model = products(page);
  for (const id of ["basis", "pro", "garantie", "ruv-standard", "ruv-individuell", "ruv-garantie-80"]) {
    await selectProduct(page, id);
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
  await expect(metric(page, "after")).toHaveAttribute("data-cents", String(Math.round((600) * 100)));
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

test("A4.2 POLISH: dragging anywhere inside the plot updates the running model before release", async ({ page }) => {
  await enter(page, false, "2040-12");
  await openStress(page);
  await concepts(page).selectOption("lifecycle");
  await field(page, "Ohne Ablaufmanagement vergleichen").check();
  const capital = page.getByRole("figure", { name: "Kapital mit und ohne Crash", exact: true });
  const shares = page.getByRole("figure", { name: "Tatsächliche Aktienquote am Monatsende", exact: true });
  const compare = page.getByRole("table", { name: "Ablaufmanagement im Vergleich" });
  const svg = capital.locator("svg");
  const crashDate = field(page, "Crashmonat");
  await svg.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
  const plot = (await svg.boundingBox())!;
  const y = plot.y + plot.height / 2;
  const start = await crashDate.inputValue();
  const originalReference = await metric(page, "end-base").getAttribute("data-cents");
  const initialLoss = await metric(page, "loss").getAttribute("data-cents");
  const initialCompare = await compare.textContent();
  await page.mouse.move(plot.x + plot.width * .32, y);
  await expect(crashDate).toHaveValue(start);
  await expect(capital.locator(".avd-chart-tooltip")).toBeVisible();
  await expect(shares.locator(".avd-chart-tooltip")).toBeVisible();
  await page.mouse.down();
  const visited = new Set<string>();
  for (const fraction of [.32, .56, .88]) {
    const previous = await crashDate.inputValue();
    if (fraction !== .32) {
      await page.mouse.move(plot.x + plot.width * fraction, y);
      await expect(crashDate).not.toHaveValue(previous);
    }
    await expect(svg).toHaveAttribute("data-dragging", "true");
    const month = await crashDate.inputValue();
    const label = month.slice(5) + "/" + month.slice(0, 4);
    visited.add(month);
    await expect(crashDate).not.toHaveValue(start);
    await expect(capital.locator(".avd-chart-event-label")).toContainText(label);
    await expect(shares.locator(".avd-chart-axis-label")).toContainText((await metric(page, "equity-before").textContent())!);
    expect(await capital.locator(".avd-event").getAttribute("x1")).toBe(await shares.locator(".avd-event").getAttribute("x1"));
    await expect(metric(page, "end-base")).toHaveAttribute("data-cents", originalReference!);
    await expect(metric(page, "loss")).not.toHaveAttribute("data-cents", initialLoss!);
    await expect(compare).not.toHaveText(initialCompare!);
    await expect(capital.locator(".avd-chart-tooltip")).toHaveCount(0);
    await expect(shares.locator(".avd-chart-tooltip")).toHaveCount(0);
  }
  expect(visited.size).toBe(3);
  await page.mouse.move(plot.x + plot.width + 15, y);
  await expect(crashDate).toHaveValue("2040-12");
  await page.mouse.up();
  await expect(svg).not.toHaveAttribute("data-dragging", "true");
  await page.mouse.move(plot.x + plot.width * .7, y);
  await expect(capital.locator(".avd-chart-tooltip")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(shares.locator(".avd-chart-tooltip")).toHaveCount(0);
  await page.mouse.down();
  await svg.dispatchEvent("pointercancel", { pointerId: 1, pointerType: "mouse", isPrimary: true });
  await expect(svg).not.toHaveAttribute("data-dragging", "true");
  const cancelled = await crashDate.inputValue();
  await page.mouse.move(plot.x + plot.width * .44, y);
  await expect(crashDate).toHaveValue(cancelled);
  await page.mouse.up();
  await page.mouse.click(plot.x + plot.width * .49, y);
  await expect(crashDate).not.toHaveValue(cancelled);
});

test("A4.2 POLISH: shared exploration and readable geometry at tablet and phone widths", async ({ page }) => {
  await enter(page, true, "2040-12");
  await openStress(page);
  await concepts(page).selectOption("lifecycle");
  await field(page, "Ohne Ablaufmanagement vergleichen").check();
  await retirementButton(page, "Kaufkraft").click();
  const study = page.locator(".avd-stress-development");
  const main = study.getByRole("figure", { name: "Kapital mit und ohne Crash", exact: true });
  const range = study.getByRole("slider", { name: /Monatswerte erkunden/ });
  await expect(range).toHaveCount(1);
  for (const viewport of [{ width: 1024, height: 768 }, { width: 390, height: 844 }, { width: 320, height: 760 }]) {
    await page.setViewportSize(viewport);
    const toggle = field(page, "Ohne Ablaufmanagement vergleichen");
    const boxes = await toggle.evaluate(element => {
      const label = element.closest("label")!;
      return { input: element.getBoundingClientRect().width, text: label.querySelector("span")!.getBoundingClientRect().width };
    });
    expect(boxes.input).toBeLessThan(30);
    expect(boxes.text).toBeGreaterThan(105);
    expect(await study.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    for (const go of ["Home", "End", "PageDown"]) {
      await range.press(go);
      await expect(study.locator(".avd-chart-tooltip")).toHaveCount(2);
      for (const tooltip of await study.locator(".avd-chart-tooltip").all()) {
        const geometry = await tooltip.evaluate(element => {
          const outer = element.parentElement!.getBoundingClientRect(), box = element.getBoundingClientRect();
          return { width: box.width, height: box.height, left: box.left - outer.left, right: outer.right - box.right,
            overflow: element.scrollWidth - element.clientWidth };
        });
        expect(geometry.width).toBeGreaterThan(150);
        expect(geometry.height).toBeLessThan(92);
        expect(geometry.left).toBeGreaterThanOrEqual(-1);
        expect(geometry.right).toBeGreaterThanOrEqual(-1);
        expect(geometry.overflow).toBeLessThanOrEqual(1);
      }
    }
    await expect(main.locator(".avd-chart-tooltip strong")).toContainText(/\d{2}\/\d{4}/);
    await expect(range).toHaveAttribute("aria-valuetext", /Aktienquote am Monatsende/);
    await range.press("Escape");
    await expect(study.locator(".avd-chart-tooltip")).toHaveCount(0);
  }
});

test("A4.2 POLISH: pending scenario assumptions, fair references, and separate hybrid pools", async ({ page }) => {
  await enter(page, false, "2045-12");
  await openStress(page);
  await retirementButton(page, "Produktszenario").click();
  await expect(products(page)).toHaveValue("product-open");
  await expect(metric(page, "end-base")).toHaveCount(0);
  await selectProduct(page, "pro");
  const variant = page.getByRole("combobox", { name: "Modellvariante", exact: true });
  await variant.selectOption("free");
  await expect(metric(page, "end-base")).toHaveCount(0);
  const assumption = field(page, "Angenommene Aktienquote während Stabilisierung in %");
  await expect(assumption).toHaveValue("");
  await assumption.fill("50");
  await field(page, "Ohne Stabilisierung vergleichen").check();
  const pro = page.getByRole("table", { name: "Stabilisierung im Vergleich" });
  await expect(pro.getByRole("columnheader", { name: "Kapital ohne Crash" })).toBeVisible();
  await expect(pro.getByRole("rowheader", { name: "Ohne · durchgehend 100 % Aktien" })).toBeVisible();
  await expect(pro.getByRole("cell", { name: "Offen" })).toHaveCount(0);
  await expect(page.getByLabel("Garantie am Stichtag")).toHaveCount(0);
  await selectProduct(page, "ruv-garantie-80");
  await variant.selectOption("60");
  await expect(page.getByText("Fondsanlage mit Crash", { exact: true })).not.toBeVisible();
  await page.getByText("Sicherungsvermögen und Fondsanlage bei Auszahlbeginn", { exact: true }).click();
  for (const name of ["Fondsanlage mit Crash", "Sicherungsvermögen mit Crash"]) {
    const value = page.getByText(name, { exact: true }).locator("..").locator("dd");
    await expect(value).toHaveText(/\d.*€/);
  }
  const label = page.getByRole("figure", { name: "Tatsächliche Aktienquote am Monatsende", exact: true });
  await expect(label.locator(".avd-stress-equity-point")).toBeVisible();
  expect(Number(await label.locator(".avd-stress-equity-point").getAttribute("data-value"))).toBeLessThan(20);
  await variant.selectOption("free");
  await field(page, "Aktien in %").fill("100");
  await expect(metric(page, "end-base")).toHaveCount(0);
  await expect(page.getByText("Die gewählten Anlageklassen müssen zusammen 100 % ergeben.")).toBeVisible();
  await field(page, "Anleihen in %").fill("0");
  await expect(metric(page, "end-base")).toBeVisible();
  await retirementButton(page, "Allgemeiner Stresstest").click();
  await expect(concepts(page)).toHaveValue("equity");
  await expect(page.getByLabel("Garantie am Stichtag")).toHaveCount(0);
});

test("A4.2 POLISH Q06: annual A4.1 checkpoints equal the published stress reference across both price bases", async ({ page }) => {
  await enter(page, true, "2029-12");
  await retirementButton(page, "+ Einmalzahlung ergänzen").click();
  await field(page, "Einmalzahlung in Euro").fill("700");
  await field(page, "Monat der Einmalzahlung").fill("2028-07");
  for (const [mode, netReturn] of [["Nominal", "6"], ["Kaufkraft", "0"]]) {
    await retirementButton(page, mode).click();
    await field(page, "Nettomodellrendite in %").fill(netReturn);
    const opening = await page.getByTestId("capital-opening").textContent();
    const plot = page.getByRole("figure", { name: "Kapitalverlauf", exact: true });
    const slider = plot.getByRole("slider", { name: /Jahreswerte erkunden/ });
    await slider.press("Home");
    const values: string[] = [];
    for (const month of ["2027", "2028", "2029"]) {
      await slider.press("ArrowRight");
      await expect(plot.locator(".avd-chart-tooltip strong")).toContainText(month);
      values.push((await plot.locator(".avd-chart-tooltip .avd-chart-primary b").textContent())!);
    }
    await openStress(page);
    const stress = page.getByRole("figure", { name: "Kapital mit und ohne Crash", exact: true });
    await field(page, "Aktienmarktverlust in %").fill("0");
    await expect(stress.locator(".avd-stress-gap")).toHaveCount(0);
    await expect(stress.locator(".avd-stress-shared-path")).toBeVisible();
    await expect(page.locator(".avd-stress-period")).toContainText(opening!);
    await stress.getByText("Wertetabelle · Kapital mit und ohne Crash", { exact: true }).click();
    for (const [i, value] of values.entries()) {
      await expect(stress.getByRole("row", { name: new RegExp(`^12/${2027 + i} `) }).getByRole("cell")).toHaveText([value, value]);
    }
    await retirementButton(page, "Sparplan in A4.1 bearbeiten").click();
  }
});

test("A4.2 POLISH: short windows deduplicate shortcuts and a zero balance has no exposure point", async ({ page }) => {
  await enter(page, false, "2027-01");
  await field(page, "Anfangsbestand in Euro").fill("0");
  await field(page, "Monatsrate in Euro").fill("0");
  await openStress(page);
  await expect(field(page, "Crashmonat")).toHaveValue("2027-01");
  const presets = page.getByRole("group", { name: "Crashzeitpunkt schnell wählen" });
  await expect(presets).toHaveCount(0);
  await expect(page.locator(".avd-stress-equity-point")).toHaveCount(0);
  await expect(metric(page, "equity-before")).toHaveText("Offen");
  await expect(metric(page, "end-difference").locator("..").locator("small")).toHaveCount(0);
  await field(page, "Angenommener Auszahlbeginn").fill("2032-01");
  await expect(presets.getByRole("button")).toHaveCount(3);
  await presets.getByRole("button", { name: "Früh" }).click();
  await expect(field(page, "Crashmonat")).toHaveValue("2028-01");
  await presets.getByRole("button", { name: "Kurz vor Auszahlung" }).click();
  await expect(field(page, "Crashmonat")).toHaveValue("2031-12");
  await field(page, "Angenommener Auszahlbeginn").fill("2029-01");
  await expect(metric(page, "end-base")).toHaveCount(0);
  await retirementButton(page, "Standardmonat einsetzen").click();
  await expect(metric(page, "end-base")).toBeVisible();
});

test("HU02: the stress scenario distinguishes model exposure, protection target and dated guarantee", async ({ page }) => {
  await enter(page, false, "2045-12");
  await openStress(page);
  await retirementButton(page, "Produktszenario").click();
  await selectProduct(page, "pro");
  await page.getByText("Weitere Modellannahmen", { exact: true }).click();
  await expect(page.getByText(/Aktienexposition des Fonds kann von der Fondsquote abweichen/)).toBeVisible();
  const variant = page.getByRole("combobox", { name: "Modellvariante", exact: true });
  await variant.selectOption("free");
  await field(page, "Angenommene Aktienquote während Stabilisierung in %").fill("0");
  await expect(page.getByText(/Wertsicherungsziel in den letzten zehn Jahren an- und ausschalten/)).toBeVisible();
  await expect(page.getByLabel("Garantie am Stichtag")).toHaveCount(0);
  await selectProduct(page, "garantie");
  await variant.selectOption("free");
  await field(page, "Aktienquote in %").fill("0");
  const guarantee = page.getByLabel("Garantie am Stichtag");
  await expect(guarantee).toContainText(/100\s*% der maßgeblichen Einzahlungen und Zulagen/);
  await expect(page.getByText(/prüft Union die Aufteilung börsentäglich je Depot/)).toBeVisible();
});
