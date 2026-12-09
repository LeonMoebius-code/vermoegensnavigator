import { expect, test, type Page } from "@playwright/test";
import { enterStep, openAdvancedSchedule, retirementButton, retirementInput, useAdvisorView } from "./ap04b-ux2-helpers";

async function enter(page: Page) {
  await page.clock.setFixedTime(new Date("2026-12-07T12:00:00Z"));
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: /Altersvorsorge/ }).click();
  await retirementButton(page, "Neue Altersvorsorge planen").click();
}

const capital = (page: Page, part = "end") => page.getByTestId(`capital-${part}`);
const setRate = (page: Page, value: string) => retirementInput(page, "Nettomodellrendite in %").fill(value);
const money = (euros: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(euros);
const capitalFigure = (page: Page) => page.getByRole("figure", { name: "Kapitalverlauf", exact: true });

async function enterWithComparisons(page: Page) {
  await enter(page);
  await retirementInput(page, "Geburtsjahr (optional)").fill("1995");
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("employee");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("no");
  await enterStep(page, "A4");
  await retirementInput(page, "Letzter Sparmonat").fill("2056-12");
  await retirementInput(page, "Monatsrate in Euro").fill("150");
  await page.getByText("Anfangsbestand und Einmalzahlung", { exact: true }).click();
  await retirementInput(page, "Anfangsbestand in Euro").fill("10000");
  await page.getByLabel("Renditespanne von ±3 Prozentpunkten", { exact: true }).check();
  await page.getByLabel("Vergleich ohne Zulagen", { exact: true }).check();
}

test("A4.1 polish: end values for both price bases and all rendered comparisons", async ({ page }) => {
  await enterWithComparisons(page);
  await retirementInput(page, "Letzter Sparmonat").fill("2027-12");
  const figure = capitalFigure(page);
  const rates = [0.06, 0.03, 0.09, 0.06];
  const values = rates.map((rate, index) => 10000 * (1 + rate) + (index === 3 ? 0 : 1800 * .3)
    + Array.from({ length: 12 }, (_, i) => 150 * (1 + rate) ** (i / 12)).reduce((a, b) => a + b));
  const scenarioValues = figure.getByRole("listitem").locator("b");
  await expect(scenarioValues).toHaveText(values.map(money));
  await expect(capital(page, "other-basis")).toHaveText(money(values[0] / 1.02));
  await retirementButton(page, "Kaufkraft").click();
  await expect(scenarioValues).toHaveText(values.map(value => money(value / 1.02)));
  await expect(capital(page, "other-basis")).toHaveText(money(values[0]));
  await retirementInput(page, "Inflation in % pro Jahr").fill("-100");
  await expect(figure).toHaveCount(0);
  await retirementButton(page, "Nominal").click();
  await expect(scenarioValues).toHaveText(values.map(money));
  await expect(capital(page, "other-basis")).toHaveText("Offen");
});

test("A4.1 polish: mouse details stay inside the plot area and clear on exit", async ({ page }) => {
  await enterWithComparisons(page);
  const figure = capitalFigure(page);
  const svg = figure.locator("svg");
  const tooltip = figure.locator(".avd-chart-tooltip");
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    await svg.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
    const plot = (await svg.boundingBox())!;
    for (const [x, y] of [[2, 2], [plot.width - 2, 2], [plot.width - 2, plot.height - 2], [2, plot.height - 2]]) {
      await page.mouse.move(plot.x + x, plot.y + y);
      await expect(tooltip).toBeVisible();
      await expect(tooltip.locator("strong")).toContainText(x === 2 ? "Start" : "2056");
      await expect(tooltip.locator("b")).toHaveCount(8);
      await expect(figure.locator(".avd-crosshair")).toHaveCount(1);
      expect(await figure.locator(".avd-crosshair").evaluate(line => (line as SVGLineElement).getTotalLength())).toBeGreaterThan(100);
      await expect(figure.locator(".avd-chart-selected-point")).toBeVisible();
      const card = (await tooltip.boundingBox())!;
      expect(card.x).toBeGreaterThanOrEqual(plot.x - 1);
      expect(card.x + card.width).toBeLessThanOrEqual(plot.x + plot.width + 1);
      expect(await tooltip.evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(Math.ceil(card.width));
    }
    await page.mouse.move(plot.x + plot.width / 2, plot.y - 5);
    await expect(tooltip).toHaveCount(0);
    await expect(figure.locator(".avd-crosshair")).toHaveCount(0);
    expect(plot.x + plot.width).toBeLessThanOrEqual(width);
    expect(await page.locator(".avd-development").evaluate(node => node.scrollWidth)).toBeLessThanOrEqual(
      await page.locator(".avd-development").evaluate(node => node.clientWidth));
  }
});

test("A4.1 polish: keyboard reads loss, reconciles the year and dismisses selection", async ({ page }) => {
  await enterWithComparisons(page);
  await retirementInput(page, "Letzter Sparmonat").fill("2028-03");
  await setRate(page, "-8");
  const figure = capitalFigure(page);
  const tooltip = figure.locator(".avd-chart-tooltip");
  const years = figure.getByRole("slider", { name: /Jahreswerte erkunden/ });
  await years.focus();
  await years.press("End");
  await expect(tooltip.locator("strong")).toHaveText("03/2028");
  await expect(tooltip.getByText("Wertentwicklung", { exact: true }).locator("..").locator("b"))
    .toHaveText((await capital(page, "growth").textContent())!);
  await expect(figure.locator('path[data-band="negative"]')).toHaveAttribute("d", /^M/);
  await expect(figure.locator('path[data-band="negative"]')).toHaveAttribute("fill", /^url\(#.+-loss\)$/);
  await expect(page.getByText("Schraffur zeigt Wertverlust", { exact: true })).toBeVisible();
  await expect(figure.locator('path[data-band="positive"]')).toHaveAttribute("d", "");
  const end = (await capital(page).textContent())!.replace(/[^\d,]/g, "").replace(",", ".");
  const amounts = await Promise.all(["opening", "own", "grants", "growth"].map(part => capital(page, part).textContent()));
  expect(amounts.reduce((sum, amount) => sum + Number(amount!.replace(/[^\d,-]/g, "").replace(",", ".")), 0))
    .toBeCloseTo(Number(end), 2);
  await years.press("ArrowLeft");
  await expect(tooltip.locator("strong")).toHaveText(/2027.*32 Jahre/);
  await years.press("Escape");
  await expect(tooltip).toHaveCount(0);
  await expect(figure.locator(".avd-crosshair")).toHaveCount(0);
  await expect(years).toBeFocused();
  await years.press("Home");
  await expect(tooltip.locator("strong")).toContainText("Start · 01/2027");
  await years.press("Tab");
  await expect(tooltip).toHaveCount(0);
});

test("A4.1 polish: touch can select, replace and dismiss the mobile details", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:4173/vermoegensnavigator/", viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true, locale: "de-DE", timezoneId: "Europe/Berlin",
  });
  try {
    const page = await context.newPage();
    await enterWithComparisons(page);
    const figure = capitalFigure(page);
    const svg = figure.locator("svg");
    const tooltip = figure.locator(".avd-chart-tooltip");
    await svg.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
    const plot = (await svg.boundingBox())!;
    const tap = (offset: number) => page.touchscreen.tap(plot.x + offset, plot.y + 35);
    await tap(plot.width - 3);
    await expect(tooltip.locator("strong")).toHaveText(/2056.*61 Jahre/);
    await expect(tooltip.getByText("Ohne Zulagen", { exact: true })).toBeVisible();
    expect((await tooltip.boundingBox())!.y).toBeGreaterThanOrEqual(plot.y + plot.height);
    await tap(3);
    await expect(tooltip.locator("strong")).toContainText("Start");
    await tap(3);
    await expect(tooltip).toHaveCount(0);
    await tap(plot.width - 3);
    await retirementButton(page, "Kaufkraft").tap();
    await expect(tooltip).toHaveCount(0);
    await expect(figure.locator(".avd-crosshair")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("A4.1 HOLD-01: Escape clears mouse selection while another control keeps keyboard focus", async ({ page }) => {
  await enterWithComparisons(page);
  const figure = capitalFigure(page);
  const plot = figure.locator("svg");
  const tooltip = figure.locator(".avd-chart-tooltip");
  const selection = figure.locator(".avd-chart-tooltip, .avd-crosshair, .avd-chart-selected-point");
  const rate = page.getByRole("slider", { name: "Nettomodellrendite einstellen" });
  await rate.focus();
  await plot.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
  const bounds = (await plot.boundingBox())!;
  const x = bounds.x + bounds.width - 4, y = bounds.y + 35;
  await page.mouse.move(x, y);
  await expect(tooltip.locator("strong")).toContainText("2056");
  await expect(selection).toHaveCount(3);
  await expect(rate).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(selection).toHaveCount(0);
  await expect(rate).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(retirementInput(page, "Nettomodellrendite in %")).toHaveValue("6,5");
  await page.mouse.move(x, y);
  await expect(selection).toHaveCount(0);
  await page.mouse.click(x, y);
  await expect(tooltip.locator("strong")).toContainText("2056");
  await expect(selection).toHaveCount(3);
  await page.mouse.move(x, bounds.y - 5);
  await expect(selection).toHaveCount(0);
});

test("A4.1 HOLD-01: keyboard, mouse and touch replace selections without restoring dismissed points", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: "http://127.0.0.1:4173/vermoegensnavigator/", viewport: { width: 1440, height: 1000 },
    hasTouch: true, locale: "de-DE", timezoneId: "Europe/Berlin",
  });
  try {
    const page = await context.newPage();
    await enterWithComparisons(page);
    const figure = capitalFigure(page);
    const plot = figure.locator("svg");
    const tooltip = figure.locator(".avd-chart-tooltip");
    const selection = figure.locator(".avd-chart-tooltip, .avd-crosshair, .avd-chart-selected-point");
    const years = figure.getByRole("slider", { name: /Jahreswerte erkunden/ });
    const rate = retirementInput(page, "Nettomodellrendite in %");
    await years.focus();
    await page.keyboard.press("Home");
    await expect(tooltip.locator("strong")).toContainText("Start");
    await plot.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
    const bounds = (await plot.boundingBox())!;
    const left = bounds.x + 4, right = bounds.x + bounds.width - 4, y = bounds.y + 35;
    await page.mouse.move(right, y);
    await expect(tooltip.locator("strong")).toContainText("2056");
    await rate.focus();
    await expect(tooltip.locator("strong")).toContainText("2056");
    await years.focus();
    await page.mouse.move(right, bounds.y - 5);
    await expect(selection).toHaveCount(0);
    await page.keyboard.press("Home");
    await expect(tooltip.locator("strong")).toContainText("Start");
    await page.touchscreen.tap(right, y);
    await expect(tooltip.locator("strong")).toContainText("2056");
    await expect(selection).toHaveCount(3);
    await page.mouse.move(left, y);
    await expect(tooltip.locator("strong")).toContainText("Start");
    await figure.getByText("Kapital in € · nominal", { exact: true }).tap();
    await expect(selection).toHaveCount(0);

    await page.touchscreen.tap(right, y);
    await expect(tooltip.locator("strong")).toContainText("2056");
    await rate.focus();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: left, y }] });
    await page.keyboard.press("Escape");
    await expect(selection).toHaveCount(0);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(selection).toHaveCount(0);
    await page.touchscreen.tap(left, y);
    await expect(tooltip.locator("strong")).toContainText("Start");
    await page.touchscreen.tap(left, y);
    await expect(selection).toHaveCount(0);
    await years.focus();
    await page.keyboard.press("End");
    await expect(tooltip.locator("strong")).toContainText("2056");
    await page.keyboard.press("Tab");
    await expect(selection).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("A4.1: exactly 6 % on opening capital through product and adviser changes", async ({ page }) => {
  await enter(page);
  await enterStep(page, "A4");
  await retirementInput(page, "Letzter Sparmonat").fill("2027-12");
  await retirementInput(page, "Monatsrate in Euro").fill("0");
  await page.getByText("Anfangsbestand und Einmalzahlung", { exact: true }).click();
  await retirementInput(page, "Anfangsbestand in Euro").fill("10000");
  await expect(capital(page)).toHaveText("10.600,00 €");
  await expect(capital(page, "growth")).toHaveText("600,00 €");
  await expect(page.getByRole("figure")).toHaveCount(1);
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /berechnen|fixieren/i })).toHaveCount(0);
  await expect(retirementInput(page, "Jährliche Bruttogesamtrendite in %")).toHaveCount(0);
  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  await page.getByTestId("product-basis").getByRole("checkbox").check();
  await page.getByTestId("product-ruv-standard").getByRole("checkbox").check();
  await enterStep(page, "A4");
  await expect(capital(page)).toHaveText("10.600,00 €");
  await useAdvisorView(page);
  await expect(capital(page)).toHaveText("10.600,00 €");
  await page.getByText("Produktwünsche aus A3", { exact: true }).click();
  await expect(page.locator(".avd-finder-handoff")).toContainText("Übernommen: UniVorsorge Basis, R+V-AltersvorsorgeDepot standard");
  await retirementButton(page, "Modellnachweise").click();
  await retirementInput(page, "Jährliche Bruttogesamtrendite in %").fill("15");
  await page.getByText("Sparende und Auszahlbeginn", { exact: true }).click();
  await retirementInput(page, "Angenommener Auszahlbeginn").fill("0001-01");
  await retirementButton(page, "Kapitalentwicklung").click();
  await expect(capital(page)).toHaveText("10.600,00 €");
});

test("A4.1: changes to the common payment plan recalculate child periods, bonus and partial years", async ({ page }) => {
  await enter(page);
  await retirementInput(page, "Geburtsjahr (optional)").fill("2005");
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("employee");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("yes");
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill("1");
  await enterStep(page, "A2");
  await retirementButton(page, "Sparmonat direkt festlegen").click();
  await retirementInput(page, "Sparbeginn").fill("2027-10");
  await retirementInput(page, "Letzter Sparmonat").fill("2028-03");
  await retirementInput(page, "Monatsrate in Euro").fill("100");
  await retirementInput(page, "Letztes Kindergeldjahr").fill("2027");
  await retirementInput(page, "Berufseinsteigerbonus bereits erhalten?").selectOption("no");
  await expect(page.getByTestId("a2-own")).toHaveText("300,00 €");
  await expect(page.getByTestId("total-grant")).toHaveText("650,00 €");
  await enterStep(page, "A4");
  await setRate(page, "0");
  await expect(capital(page, "own")).toHaveText("600,00 €");
  await expect(capital(page, "grants")).toHaveText("800,00 €");
  await expect(capital(page)).toHaveText("1.400,00 €");
  await page.getByText("Anfangsbestand und Einmalzahlung", { exact: true }).click();
  await retirementButton(page, "+ Einmalzahlung ergänzen").click();
  await retirementInput(page, "Einmalzahlung in Euro").fill("60");
  await retirementInput(page, "Monatsrate in Euro").fill("120");
  await retirementInput(page, "Letzter Sparmonat").fill("2028-05");
  await expect(capital(page, "own")).toHaveText("1.020,00 €");
  await expect(capital(page, "grants")).toHaveText("935,00 €");
  await expect(capital(page)).toHaveText("1.955,00 €");
  await enterStep(page, "A2");
  await expect(retirementInput(page, "Monatsrate in Euro")).toHaveValue("120");
  await expect(retirementInput(page, "Letzter Sparmonat")).toHaveValue("2028-05");
  await expect(retirementInput(page, "Einmalzahlung in Euro")).toHaveValue("60");
  await expect(page.getByTestId("a2-own")).toHaveText("420,00 €");
  await retirementInput(page, "Monatsrate in Euro").fill("100");
  await enterStep(page, "A4");
  await expect(retirementInput(page, "Monatsrate in Euro")).toHaveValue("100");
  await expect(capital(page, "own")).toHaveText("860,00 €");
});

test("A4.1: funding advantage includes growth and every figure uses the selected price basis", async ({ page }) => {
  await enter(page);
  await retirementInput(page, "Geburtsjahr (optional)").fill("1980");
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("employee");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("no");
  // Enter A4 directly so the date mode remains on the shared explicit month.
  await enterStep(page, "A4");
  await retirementInput(page, "Letzter Sparmonat").fill("2028-12");
  await retirementInput(page, "Monatsrate in Euro").fill("100");
  await page.getByLabel("Vergleich ohne Zulagen", { exact: true }).check();
  const monthly = 1.06 ** (1 / 12);
  const ownNominal = Array.from({ length: 24 }, (_, i) => 100 * monthly ** (23 - i)).reduce((a, b) => a + b);
  const grantNominal = 390 * 1.06 + 390;
  await expect(capital(page)).toHaveText(money(ownNominal + grantNominal));
  await expect(capital(page, "without")).toHaveText(money(ownNominal));
  await expect(capital(page, "advantage")).toHaveText(money(grantNominal));
  await retirementButton(page, "Kaufkraft").click();
  const price = 1.02 ** (1 / 12);
  const realEnd = Math.round((ownNominal + grantNominal) / price ** 24 * 100);
  const realOwn = Math.round(Array.from({ length: 24 }, (_, i) => 100 / price ** (i + 1)).reduce((a, b) => a + b) * 100);
  const realGrants = Math.round((390 / price ** 12 + 390 / price ** 24) * 100);
  const realWithout = Math.round(ownNominal / price ** 24 * 100);
  await expect(capital(page)).toHaveText(money(realEnd / 100));
  await expect(capital(page, "own")).toHaveText(money(realOwn / 100));
  await expect(capital(page, "grants")).toHaveText(money(realGrants / 100));
  await expect(capital(page, "growth")).toHaveText(money((realEnd - realOwn - realGrants) / 100));
  await expect(capital(page, "advantage")).toHaveText(money((realEnd - realWithout) / 100));
  await retirementInput(page, "Inflation in % pro Jahr").fill("0");
  await expect(capital(page)).toHaveText(money(ownNominal + grantNominal));
});

test("A4.1: holdings retain opening capital, losses and input errors without a second plan", async ({ page }) => {
  await enter(page);
  await enterStep(page, "A2");
  await useAdvisorView(page);
  await openAdvancedSchedule(page);
  await page.getByLabel("Bestandsprojektion ohne reguläre Beiträge", { exact: true }).check();
  await retirementInput(page, "Kapital bewerten bis Monat").fill("2027-12");
  await enterStep(page, "A4");
  await expect(retirementInput(page, "Monatsrate in Euro")).toHaveCount(0);
  await page.getByText("Anfangsbestand und Einmalzahlung", { exact: true }).click();
  await retirementInput(page, "Anfangsbestand in Euro").fill("10000");
  await setRate(page, "-10");
  await expect(capital(page)).toHaveText("9.000,00 €");
  await expect(capital(page, "own")).toHaveText("0,00 €");
  await expect(capital(page, "growth")).toHaveText("-1.000,00 €");
  await expect(page.getByRole("figure", { name: "Kapitalverlauf", exact: true })
    .locator("svg text").filter({ hasText: /^-/ })).toHaveCount(0);
  await retirementInput(page, "Kapital bewerten bis Monat").fill("2026-12");
  await expect(capital(page)).toHaveCount(0);
  await expect(page.getByText("Endkapital offen", { exact: true })).toBeVisible();
  await retirementInput(page, "Kapital bewerten bis Monat").fill("2027-12");
  await retirementInput(page, "Anfangsbestand in Euro").fill("-1");
  await expect(capital(page)).toHaveCount(0);
  await expect(retirementInput(page, "Anfangsbestand in Euro")).toHaveAttribute("aria-invalid", "true");
});

for (const width of [1440, 390]) test(`A4.1: chart and scenario controls at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
  await enter(page);
  await retirementInput(page, "Geburtsjahr (optional)").fill("1995");
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("employee");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("no");
  await enterStep(page, "A4");
  await retirementInput(page, "Monatsrate in Euro").fill("150");
  const slider = page.getByRole("slider", { name: "Monatsrate im Kapitalmodell einstellen", exact: true });
  await slider.focus();
  await slider.press("ArrowRight");
  await expect(retirementInput(page, "Monatsrate in Euro")).toHaveValue("155,00");
  await page.getByLabel("Renditespanne von ±3 Prozentpunkten", { exact: true }).check();
  await page.getByLabel("Vergleich ohne Zulagen", { exact: true }).check();
  await expect(capital(page, "advantage")).toBeVisible();
  const years = page.getByRole("slider", { name: /Jahreswerte erkunden/ });
  await years.focus();
  await years.press("End");
  await years.press("ArrowLeft");
  await expect(years).toHaveAttribute("aria-valuetext", /^2055\./);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await years.blur();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath(`A4.1-${width}.png`), fullPage: true, animations: "disabled" });
});

test("A4.1: payment proof counts opening components once and blocks a conflicting opening assignment", async ({ page }) => {
  const { personYear, fundingFile, confirmedTransfer, evidenceB } = await import("./avd-r88-fixtures");
  await enter(page);
  await enterStep(page, "A4");
  await page.getByText("Anfangsbestand und Einmalzahlung", { exact: true }).click();
  await retirementInput(page, "Anfangsbestand in Euro").fill("1000");
  await setRate(page, "0");
  await enterStep(page, "A2");
  await useAdvisorView(page);
  await openAdvancedSchedule(page);
  await page.getByLabel("Bestandsprojektion ohne reguläre Beiträge", { exact: true }).check();
  await retirementInput(page, "Kapital bewerten bis Monat").fill("2027-12");
  await page.getByText("Förderbelege und mehrere Verträge", { exact: true }).click();
  const person = personYear({
    children: [], contracts: [{ id: "V1", ownCents: 50000, eligibility: evidenceB }],
    allocations: [{ component: "base", childId: null, contractId: "V1", cents: 21500, evidence: evidenceB }],
  });
  const booking = { ...confirmedTransfer(person, 21500, "V1", "2027-01"), openingInclusion: "opening-proof" };
  const dossier = fundingFile([person], [booking]);
  const own = { ...dossier.ownPayments[0], month: "2027-01", cents: 50000 };
  const file = {
    ...dossier, ownPayments: [own],
    opening: { id: "opening-proof", composition: "known", includedBookingIds: [booking.id], includedOwnPaymentIds: [own.id] },
  };
  await page.getByLabel("Förderakte auswählen").setInputFiles({
    name: "synthetic-funding.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)),
  });
  await expect(page.getByTestId("a2-own")).toHaveText("0,00 €");
  await enterStep(page, "A4");
  await expect(capital(page)).toHaveText("1.000,00 €");
  await expect(capital(page, "opening")).toHaveText("1.000,00 €");
  await expect(capital(page, "own")).toHaveText("0,00 €");
  await expect(capital(page, "grants")).toHaveText("0,00 €");
  await retirementInput(page, "Anfangsbestand in Euro").fill("1100");
  await enterStep(page, "A2");
  await expect(page.getByTestId("customer-annual")).toContainText("Anfangsbestand");
  await enterStep(page, "A4");
  await expect(capital(page)).toHaveCount(0);
  await expect(page.getByText(/welche Zahlungen im Anfangsbestand enthalten sind/)).toBeVisible();
});
