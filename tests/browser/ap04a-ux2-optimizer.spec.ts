import { useRetirementReference } from "./retirement-reference-browser";
import { test, expect, type Page } from "@playwright/test";
// These cases also exercise historical controls that A4.1 replaces.
test.beforeEach(async ({ page }) => { await useRetirementReference(page); });
import { clearNeutralReturns, enterStep, openAnnualTarget, runNeutral, useAdvisorView } from "./ap04b-ux2-helpers";
const label = (p: Page, name: string) => p.getByLabel(name, { exact: true });
async function enter(p: Page) {
  await p.goto("./"); await p.locator(".sidebar nav").getByRole("button", { name: /Altersvorsorge/ }).click();
  await p.getByRole("button", { name: "Neue Altersvorsorge planen", exact: true }).click();
  await label(p, "Berufsgruppe im Beitragsjahr").selectOption("employee");
  await useAdvisorView(p);
  await p.getByRole("button", { name: "Weiter zur Beitragsplanung", exact: true }).click();
}
async function october(p: Page) {
  await label(p, "Sparbeginn").fill("2027-10");
  await label(p, "Letzter Sparmonat").fill("2027-12");
  await label(p, "Monatsrate in Euro").fill("10");
}
const target = (p: Page, text: string) => p.getByRole("group", { name: "Beitragsziele 2027", exact: true }).getByRole("button", { name: new RegExp(`^${text}`) });


test("UX2 UI October minimum, target sync, manual override and no stale curve", async ({ page }) => {
  await enter(page); await october(page);
  await expect(page.getByTestId("customer-annual")).toContainText("30,00 €");
  await expect(page.getByTestId("contribution-explanation")).toContainText("fehlen 90,00 €");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("0,00 €");
  await expect(page.getByTestId("customer-base-grant")).toHaveCount(0);
  await target(page, "Mindestbeitrag").focus(); await page.keyboard.press("Enter");
  await expect(target(page, "Mindestbeitrag")).toHaveAttribute("aria-pressed", "true");
  await expect(label(page, "Monatsrate in Euro")).toHaveValue("40,00");
  await expect(page.getByTestId("customer-annual")).toContainText("120,00 €");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("60,00 €");
  await clearNeutralReturns(page); await runNeutral(page);
  for (const v of await page.getByTestId("customer-end-value").allTextContents()) expect(v).toBe("120,00 €");
  await enterStep(page, "A2");
  await label(page, "Monatsrate in Euro").fill("45");
  await expect(target(page, "Mindestbeitrag")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("customer-annual")).toContainText("135,00 €");
  await expect(page.getByTestId("scenario-line")).toHaveCount(0);
  await runNeutral(page);
  for (const v of await page.getByTestId("customer-end-value").allTextContents()) expect(v).toBe("135,00 €");
});

test("UX2 UI annual amount and dated one-off reach the exact same model", async ({ page }) => {
  await enter(page); await october(page);
  await page.getByRole("button", { name: "+ Einmalzahlung ergänzen", exact: true }).click();
  await label(page, "Einmalzahlung in Euro").fill("90"); await label(page, "Monat der Einmalzahlung").fill("2027-11");
  await expect(page.getByTestId("customer-annual")).toContainText("120,00 €");
  await openAnnualTarget(page);
  await page.getByTestId("customer-annual-input").fill("120,01");
  await expect(label(page, "Monatsrate in Euro")).toHaveValue("10,00");
  await expect(page.getByTestId("contribution-explanation")).toContainText("0,01 € Centausgleich im Monat 2027-12");
  await expect(page.getByTestId("customer-annual")).toContainText("120,01 €");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("Offen");
  await clearNeutralReturns(page); await runNeutral(page);
  for (const v of await page.getByTestId("customer-end-value").allTextContents()) expect(v).toBe("120,01 €");
});

test("UX2 UI annual validation focuses field and preserves other entries", async ({ page }) => {
  await enter(page); await october(page); await target(page, "Volle Grundzulage").click();
  await openAnnualTarget(page);
  await page.getByTestId("customer-annual-input").fill("120,001");
  await expect(page.getByTestId("customer-annual-input")).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "Weiter zum Produktvergleich", exact: true }).click();
  await expect(page.getByTestId("customer-annual-input")).toBeFocused();
  await expect(page.getByTestId("customer-base-grant")).toHaveCount(0);
  await expect(page.getByTestId("a1-base-grant")).toHaveCount(0);
  await expect(label(page, "Sparbeginn")).toHaveValue("2027-10");
  await page.getByTestId("customer-annual-input").fill("120");
  await expect(page.getByTestId("customer-annual-input")).toHaveAttribute("aria-invalid", "false");
});

test("UX2 UI target and annual intent survive back navigation without confirming evidence", async ({ page }) => {
  await enter(page); await october(page); await target(page, "Erste Förderstufe").click();
  await page.getByRole("button", { name: "Zurück zum Fördercheck", exact: true }).click();
  await page.getByRole("button", { name: "Weiter zur Beitragsplanung", exact: true }).click();
  await expect(target(page, "Erste Förderstufe")).toHaveAttribute("aria-pressed", "true");
  await expect(label(page, "Monatsrate in Euro")).toHaveValue("120,00");
  await expect(page.getByTestId("customer-base-grant")).toHaveCount(0);
  await expect(page.getByTestId("a1-base-grant")).toHaveText("180,00 €");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("Offen");
});

for (const width of [375, 768, 1280]) test(`UX2 UI ${width}px readable targets, focus and no horizontal overflow`, async ({ page, browser }, info) => {
  await page.setViewportSize({ width, height: 1000 }); await enter(page); await october(page);
  await target(page, "Mindestbeitrag").focus(); await page.keyboard.press("Enter");
  await expect(target(page, "Mindestbeitrag")).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (width === 1280) {
    // A 2x browser scale uses half as many CSS pixels. Root CSS zoom alone
    // leaves media queries at 1280px and is not browser-zoom emulation.
    const scaled = await browser.newContext({ viewport: { width: 640, height: 500 }, deviceScaleFactor: 2 });
    try {
      const zoomPage = await scaled.newPage(); await enter(zoomPage); await october(zoomPage);
      await target(zoomPage, "Mindestbeitrag").focus(); await zoomPage.keyboard.press("Enter");
      await expect(target(zoomPage, "Mindestbeitrag")).toBeFocused();
      await expect(label(zoomPage, "Monatsrate in Euro")).toHaveValue("40,00");
      expect(await zoomPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await zoomPage.screenshot({ path: info.outputPath("optimizer-200-percent.png"), fullPage: true });
    } finally { await scaled.close(); }
  }
  await page.screenshot({ path: info.outputPath(`optimizer-${width}.png`), fullPage: true });
});


test("R81-R1-01: excess one-off distinguishes target, actual contribution and conditional grant", async ({ page }) => {
  await enter(page); await october(page); await clearNeutralReturns(page); await enterStep(page, "A2");
  const minimum = target(page, "Mindestbeitrag");
  const childGoal = target(page, "Kinderzulage voll");
  const annualGoal = label(page, "Jahresziel für das erste Kalenderjahr in Euro");
  const monthly = label(page, "Monatsrate in Euro");
  const actual = page.getByTestId("a2-own");
  const annual = page.getByTestId("customer-annual");
  const once = page.getByRole("button", { name: "+ Einmalzahlung ergänzen", exact: true });
  const removeOnce = page.getByRole("button", { name: "Einmalzahlung entfernen", exact: true });
  const calculate = () => runNeutral(page);
  async function displayed(goal: string, actualEuro: string, rate: string, grantEuro: string, card: typeof minimum) {
    await expect(annualGoal).toHaveValue(goal);
    await expect(actual).toHaveText(`${actualEuro} €`);
    await expect(annual).toContainText(`${actualEuro} €`);
    await expect(monthly).toHaveValue(rate);
    await expect(card).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("a1-base-grant")).toHaveText(`${grantEuro} €`);
    await expect(page.getByTestId("customer-base-grant")).toHaveCount(0);
  }
  await expect(childGoal).toHaveCount(0);
  await minimum.click();
  await openAnnualTarget(page);
  await displayed("120,00", "120,00", "40,00", "60,00", minimum);
  await once.click();
  await label(page, "Einmalzahlung in Euro").fill("200");
  await label(page, "Monat der Einmalzahlung").fill("2027-11");

  // Fixed independent HOLD oracle: 0 + 200 = 200, conditional base grant 100.
  await displayed("120,00", "200,00", "0,00", "100,00", minimum);
  await expect(minimum).toHaveAccessibleName(/Jahresziel 120 €.*wirksam 200 €/);
  await expect(page.getByTestId("contribution-explanation")).toContainText("Die Einmalzahlung von 200,00 € bleibt erhalten. Die Monatsrate beträgt 0,00 €.");
  await expect(childGoal).toHaveCount(0);
  await calculate();
  await expect(page.getByTestId("customer-end-value")).toHaveText(["200,00 €", "200,00 €", "200,00 €"]);
  await expect(page.getByTestId("customer-own")).toContainText("200,00 €");
  await enterStep(page, "A2");
  await openAnnualTarget(page);
  await expect(page.getByTestId("a1-base-grant")).toHaveText("100,00 €");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("Offen");

  // Resolve the child claim through the common follow-up, then switch the goal.
  await label(page, "Kinder mit Kindergeld").selectOption("yes");
  await label(page, "Anzahl Ihnen zugeordneter Kinder").fill("1");
  await childGoal.click();
  await displayed("300,00", "300,00", "33,33", "150,00", childGoal);
  await expect(page.getByTestId("a1-child-grant")).toHaveText("300,00 €");
  await expect(label(page, "Einmalzahlung in Euro")).toHaveValue("200");
  await expect(minimum).toHaveCount(0);
  await label(page, "Einmalzahlung in Euro").fill("90");
  await displayed("300,00", "300,00", "70,00", "150,00", childGoal);
  await minimum.click();
  await displayed("120,00", "120,00", "10,00", "60,00", minimum);

  await label(page, "Einmalzahlung in Euro").fill("200");
  await displayed("120,00", "200,00", "0,00", "100,00", minimum);
  await label(page, "Einmalzahlung in Euro").fill("120");
  await displayed("120,00", "120,00", "0,00", "60,00", minimum);
  await expect(page.getByTestId("contribution-explanation")).not.toContainText("überschreitet Ihr Jahresziel");
  await removeOnce.click();
  await displayed("120,00", "120,00", "40,00", "60,00", minimum);
  await expect(page.getByTestId("scenario-line")).toHaveCount(0);
  await calculate();
  await expect(page.getByTestId("customer-end-value")).toHaveText(["120,00 €", "120,00 €", "120,00 €"]);
});
