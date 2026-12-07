import { test, expect, type Page } from "@playwright/test";
import { enterStep, retirementButton, retirementInput } from "./ap04b-ux2-helpers";
import { emptyRetirementAnswers, fundingCheck, modeledFunding } from "../../app/presentation/retirement/funding-check";

const yearLabel = "Erstes Beitragsjahr";
const birthLabel = "Geburtsjahr (optional)";
const status = (page: Page) => page.getByTestId("funding-orientation");
const job = (page: Page) => retirementInput(page, "Berufsgruppe im Beitragsjahr");
const additionalJob = (page: Page) => retirementInput(page, "Weitere förderrelevante Situation im Beitragsjahr");
const next = (page: Page) => retirementButton(page, "Weiter zur Beitragsplanung");

async function enter(page: Page) {
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: /Altersvorsorge/ }).click();
  await retirementButton(page, "Neue Altersvorsorge planen").click();
}

for (const [year, start, expected] of [
  ["2027", "2027", "direct"], ["2028", "2028", "direct"],
  ["2027", "2028", "übereinstimmen"], ["2028", "2027", "übereinstimmen"], ["2027", "2029", "übereinstimmen"],
  ["2028", "2026", "übereinstimmen"], ["2029", "2029", "keine Förderberechnung"], ["2026", "2028", "beginnt 2027"],
  ["", "2027", "Beitragsjahr ein"], ["oops", "2027", "Beitragsjahr ein"], ["0099", "2027", "Beitragsjahr ein"],
]) test(`R71-01: ${year || "open"} / ${start}: ${expected}`, () => {
  const answers = { ...emptyRetirementAnswers(), year, employment: "employee" as const };
  const original = JSON.stringify(answers), result = fundingCheck(answers, "1990", start);
  expect(JSON.stringify(answers)).toBe(original);
  if (expected === "direct") expect(result.status).toBe("direct");
  else {
    expect(result.status).toBe("open");
    expect(result.message).toContain(expected);
    expect(modeledFunding(result, 120000, null)).toBeNull();
  }
});

test("A1 direct to A2: child assignment and one-time bonus update with the real contribution", async ({ page }) => {
  await enter(page);
  const a1 = page.getByRole("form", { name: "Fördercheck" });
  await expect(a1.getByRole("button", { name: /Weiter/ })).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Abschnitte der Förderfragen" })).toHaveCount(0);
  await expect(job(page)).toHaveValue("");
  await expect(status(page)).toHaveText("Ihre Zulagenberechtigung ist noch offen");
  await retirementInput(page, birthLabel).fill("2004");
  await job(page).selectOption("employee");
  await expect(status(page)).toHaveText("Sie sind unmittelbar zulagenberechtigt");
  await expect(additionalJob(page)).toHaveCount(0);
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("yes");
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill("1");
  await retirementInput(page, "Haben Sie den einmaligen Berufseinsteigerbonus bereits erhalten?").selectOption("no");
  await expect(a1.getByRole("region", { name: "Ihr Förderergebnis" })).toContainText("200,00 €");
  await next(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("390,00 €");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("300,00 €");
  await expect(page.getByTestId("a1-bonus")).toHaveText("200,00 €");
  await expect(page.getByTestId("total-grant")).toHaveText("890,00 €");
  await expect(page.getByText("Beraterprüfung: Förderung und Sonderfälle")).not.toBeVisible();
  await expect(page.getByText("Förderbelege und mehrere Verträge")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Förderannahme im Kapitalmodell verwenden" })).toHaveCount(0);
  await retirementInput(page, "Monatsrate in Euro").fill("25");
  await expect(page.getByTestId("total-grant")).toHaveText("650,00 €");
  await retirementInput(page, "Monatsrate in Euro").fill("9");
  await expect(page.getByTestId("total-grant")).toHaveText("0,00 €");
  await retirementInput(page, "Monatsrate in Euro").fill("25");
  await retirementButton(page, "Sparmonat direkt festlegen").click();
  await retirementInput(page, "Letzter Sparmonat").fill("2027-12");
  await enterStep(page, "A4");
  await expect(page.getByTestId("capital-grants")).toContainText("650,00 €");
  await enterStep(page, "A2");
  await retirementInput(page, "Letzter Sparmonat").fill("2028-12");
  await retirementInput(page, "Sparbeginn").fill("2028-01");
  await expect(page.getByTestId("total-grant")).toHaveText("650,00 €");
  await enterStep(page, "A1");
  await expect(retirementInput(page, yearLabel)).toHaveValue("2028");
  await expect(job(page)).toHaveValue("employee");
  await expect(retirementInput(page, birthLabel)).toHaveValue("2004");
});

test("A1 indirect: actual partner contribution drives both components, old partner plan excludes new grant", async ({ page }) => {
  await enter(page);
  await job(page).selectOption("minijob_exempt");
  await additionalJob(page).selectOption("none");
  const household = page.getByLabel(/Leben Sie in einer Ehe/);
  const partner = page.getByLabel(/Ist Ihre Partnerin oder Ihr Partner unmittelbar/);
  await expect(partner).toHaveCount(0);
  await household.selectOption("yes");
  await partner.selectOption("new");
  await expect(status(page)).toHaveText("Sie sind mittelbar zulagenberechtigt");
  await page.getByLabel(/Förderfähiger Jahresbeitrag Ihrer Partnerin/).fill("360");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("yes");
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill("2");
  await next(page).click();
  await expect(page.getByTestId("a1-base-grant")).toHaveText("175,00 €");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("600,00 €");
  await expect(page.getByTestId("total-grant")).toHaveText("775,00 €");
  await retirementInput(page, "Monatsrate in Euro").fill("5");
  await expect(page.getByTestId("total-grant")).toHaveText("0,00 €");
  await enterStep(page, "A1");
  await partner.selectOption("old");
  await expect(status(page)).toHaveText("Sie sind nicht zulagenberechtigt");
  await expect(page.getByLabel(/Förderfähiger Jahresbeitrag Ihrer Partnerin/)).toHaveCount(0);
  await next(page).click();
  await expect(page.getByTestId("total-grant")).toHaveText("0,00 €");
});

for (const year of ["2027", "2028"]) test(`A1 ${year}: pension-exempt Minijob and child-rearing take precedence over partner funding`, async ({ page }) => {
  await enter(page);
  await retirementInput(page, yearLabel).fill(year);
  await retirementInput(page, birthLabel).fill("1985");
  await job(page).selectOption("minijob_exempt");
  const household = page.getByLabel(/Leben Sie in einer Ehe/);
  const partner = page.getByLabel(/Ist Ihre Partnerin oder Ihr Partner unmittelbar/);
  await expect(status(page)).toHaveText("Ihre Zulagenberechtigung ist noch offen");
  await expect(household).toHaveCount(0);
  await additionalJob(page).selectOption("none");
  await household.selectOption("yes");
  await partner.selectOption("new");
  await page.getByLabel(/Förderfähiger Jahresbeitrag Ihrer Partnerin/).fill("360");
  await expect(status(page)).toHaveText("Sie sind mittelbar zulagenberechtigt");
  await additionalJob(page).selectOption("other");
  await expect(status(page)).toHaveText("Ihre Zulagenberechtigung ist noch offen");
  await expect(household).toHaveCount(0);
  await next(page).click();
  await expect(page.getByTestId("total-grant")).toHaveCount(0);
  await enterStep(page, "A1");
  await additionalJob(page).selectOption("care");
  await expect(job(page)).toHaveValue("minijob_exempt");
  await expect(status(page)).toHaveText("Sie sind unmittelbar zulagenberechtigt");
  await expect(partner).toHaveCount(0);
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("yes");
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill("1");
  await next(page).click();
  await expect(page.getByTestId("a1-base-grant")).toHaveText("390,00 €");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("300,00 €");
  await expect(page.getByTestId("total-grant")).toHaveText("690,00 €");
  await enterStep(page, "A1");
  await retirementInput(page, yearLabel).fill(year === "2027" ? "2028" : "2027");
  await job(page).selectOption("minijob_exempt");
  await expect(additionalJob(page)).toHaveValue("");
  await expect(status(page)).toHaveText("Ihre Zulagenberechtigung ist noch offen");
});

test("A1 occupational conditions are local and follow the current choice", async ({ page }) => {
  await enter(page);
  await job(page).selectOption("civil");
  const consent = page.getByLabel(/Liegt die Einwilligung/);
  await expect(consent).toBeVisible();
  await expect(status(page)).toHaveText("Ihre Zulagenberechtigung ist noch offen");
  await consent.selectOption("yes");
  await expect(status(page)).toHaveText("Sie sind unmittelbar zulagenberechtigt");
  await consent.selectOption("no");
  await additionalJob(page).selectOption("care");
  await expect(status(page)).toHaveText("Sie sind unmittelbar zulagenberechtigt");
  await expect(page.getByLabel(/Leben Sie in einer Ehe/)).toHaveCount(0);
  await additionalJob(page).selectOption("none");
  await page.getByLabel(/Leben Sie in einer Ehe/).selectOption("no");
  await expect(status(page)).toHaveText("Sie sind nicht zulagenberechtigt");
  await job(page).selectOption("self");
  await expect(consent).toHaveCount(0);
  const selfCondition = page.getByLabel(/Erzielen Sie Einkünfte aus Gewerbe/);
  const bonusHistory = page.getByLabel(/Berufseinsteigerbonus bereits erhalten/);
  await selfCondition.selectOption("yes");
  await expect(status(page)).toHaveText("Ihre Zulagenberechtigung ist noch offen");
  await expect(bonusHistory).toHaveCount(0);
  await retirementInput(page, birthLabel).fill("2004");
  await expect(status(page)).toHaveText("Sie sind unmittelbar zulagenberechtigt");
  await expect(bonusHistory).toBeVisible();
  await bonusHistory.selectOption("no");
  await expect(page.getByRole("region", { name: "Ihr Förderergebnis" })).toContainText("200,00 €");
  await selfCondition.selectOption("no");
  await expect(bonusHistory).toHaveCount(0);
});

for (const child of ["yes", "no", "unknown"]) test(`A1 kindergeld ${child}: incomplete assignment stays open and proof stays unset`, async ({ page }) => {
  await enter(page);
  await retirementInput(page, birthLabel).fill("1985");
  await job(page).selectOption("employee");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption(child);
  await expect(retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?")).toHaveCount(child === "yes" ? 1 : 0);
  await next(page).click();
  await expect(page.getByTestId("a1-base-grant")).toHaveText("390,00 €");
  await expect(page.getByTestId("a1-child-grant")).toHaveText(child === "no" ? "0,00 €" : "Offen");
  await retirementButton(page, "Berateransicht").click();
  await page.getByText("Beraterprüfung: Förderung und Sonderfälle", { exact: true }).click();
  await expect(retirementInput(page, "Geprüfte unmittelbare Berechtigung")).toHaveValue("unconfirmed");
  const childReview = retirementInput(page, "Gibt es Kinder, für die eine Kinderzulage infrage kommt?");
  if (child === "unknown") await expect(childReview).toHaveValue("unknown");
  else await expect(childReview).toHaveCount(0);
  if (child === "yes") await expect(page.getByRole("group", { name: "Kinder einzeln prüfen" })).toBeVisible();
  if (child === "no") await expect(page.getByLabel("Für Person und Jahr geprüft: keine einzubeziehenden Kinder")).not.toBeChecked();
});

test("A1 invalid year and birth focus, neutral continuation with unanswered questions", async ({ page }) => {
  await enter(page);
  const year = retirementInput(page, yearLabel), birth = retirementInput(page, birthLabel);
  await year.fill("oops"); await next(page).click();
  await expect(year).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("vierstelliges Beitragsjahr");
  await year.fill("2027"); await birth.fill("2028");
  await next(page).click();
  await expect(birth).toBeFocused();
  await expect(birth).toHaveAttribute("aria-invalid", "true");
  await birth.fill("");
  await next(page).click();
  await expect(page.getByTestId("funding-from-a1")).toContainText("Für die Zulagen fehlen Angaben zur Berechtigung.");
});

for (const width of [375, 768, 1280]) test(`A1 local follow-ups reflow at ${width}px and 200% CSS zoom`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 }); await enter(page);
  await expect(page.getByRole("heading", { name: "Ihre Situation und Förderung", exact: true })).toBeFocused();
  await retirementInput(page, yearLabel).focus();
  await page.keyboard.press("Tab");
  await expect(retirementInput(page, birthLabel)).toBeFocused();
  await job(page).selectOption("civil");
  await page.getByLabel(/Liegt die Einwilligung/).selectOption("no");
  await additionalJob(page).selectOption("none");
  await page.getByLabel(/Leben Sie in einer Ehe/).selectOption("yes");
  await page.getByLabel(/Ist Ihre Partnerin oder Ihr Partner unmittelbar/).selectOption("new");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath(`a1-sonderfall-${width}.png`), fullPage: true });
  await page.evaluate(() => { document.body.style.zoom = "2"; });
  const a1 = page.getByRole("form", { name: "Fördercheck" });
  expect(await a1.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(next(page)).toBeVisible();
  await next(page).click();
  await expect(page.getByTestId("customer-retirement")).toBeVisible();
});
