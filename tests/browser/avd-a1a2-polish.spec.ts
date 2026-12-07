import { useRetirementReference } from "./retirement-reference-browser";
import { expect, test, type Page } from "@playwright/test";
// These cases also exercise historical controls that A4.1 replaces.
test.beforeEach(async ({ page }) => { await useRetirementReference(page); });
import { enterStep, openFundingBooking, openGrantEvidence, retirementButton, retirementInput } from "./ap04b-ux2-helpers";

async function enter(page: Page) {
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: /Altersvorsorge/ }).click();
  await retirementButton(page, "Neue Altersvorsorge planen").click();
}

const goal = (page: Page, name: string) => page.getByRole("group", { name: /^Beitragsziele/ })
  .getByRole("button", { name: new RegExp(`^${name},`) });

for (const birthFirst of [true, false]) test(`A1 Polish: stable occupation and accessible child information, birth first ${birthFirst}`, async ({ page }, info) => {
  if (!birthFirst) await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  const birth = retirementInput(page, "Geburtsjahr (optional)");
  const occupation = retirementInput(page, "Berufsgruppe im Beitragsjahr");
  const bonus = retirementInput(page, "Haben Sie den einmaligen Berufseinsteigerbonus bereits erhalten?");
  const position = (control: typeof occupation) => control.evaluate(el => el.getBoundingClientRect().top + scrollY);
  if (birthFirst) await birth.fill("2004");
  else await occupation.selectOption("employee");
  await expect(bonus).toHaveCount(0);
  const before = await position(occupation);
  if (birthFirst) await occupation.selectOption("employee");
  else await birth.fill("2004");
  await expect(bonus).toBeVisible();
  expect(await position(occupation)).toBe(before);
  expect(await position(bonus)).toBeGreaterThan(before);
  await bonus.selectOption("no");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("yes");
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill("1");
  const infoButton = page.getByText("Wer erhält die Kinderzulage?", { exact: true });
  const debt = page.getByText(/Vollständig zurückgefordertes Kindergeld zählt nicht/);
  await expect(debt).not.toBeVisible();
  await infoButton.press("Enter");
  await expect(debt).toBeVisible();
  await expect(infoButton).toBeFocused();
  await expect(page.getByText("Pro Kind erhält ein Elternteil die Zulage.", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (birthFirst) await page.locator(".avd-check-sheet").screenshot({ path: info.outputPath("a1-foerdercheck.png") });
  await page.getByRole("checkbox", { name: /Weiteren Vertrag/ }).check();
  await expect(retirementButton(page, "Riester-Bestand prüfen")).toBeVisible();
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  await expect(goal(page, "Kinderzulage voll")).toHaveCount(0);
  const restart = retirementButton(page, "Neue Berechnung starten");
  page.once("dialog", dialog => { expect(dialog.message()).toMatch(/Ungespeicherten Altersvorsorgeentwurf/); return dialog.dismiss(); });
  await restart.click();
  await expect(retirementInput(page, "Monatsrate in Euro")).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await restart.click();
  await expect(retirementButton(page, "Neue Altersvorsorge planen")).toBeVisible();
});

test("A2 Polish: max via slider, goal and free input, including a partial year and exact cent remainder", async ({ page }) => {
  await enter(page);
  await retirementInput(page, "Geburtsjahr (optional)").fill("1980");
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("employee");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("no");
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  const monthly = retirementInput(page, "Monatsrate in Euro");
  const slider = page.getByRole("slider", { name: "Monatsrate einstellen" });
  const own = page.getByTestId("a2-own");
  const max = goal(page, "Höchstbeitrag");
  for (const [label, rate, annual] of [["Mindestbeitrag", "10", "120"], ["Erste Förderstufe", "30", "360"],
    ["Volle Grundzulage", "150", "1.800"], ["Höchstbeitrag", "570", "6.840"]]) {
    const button = goal(page, label);
    await expect(button).toContainText(`${rate} € / Monat`);
    await expect(button).toContainText(`${annual} € / Jahr`);
  }
  await expect(slider).toHaveAttribute("max", "57000");
  await slider.press("End");
  await expect(monthly).toHaveValue("570,00");
  await expect(own).toHaveText("6.840,00 €");
  await monthly.fill("42");
  await max.click();
  await expect(monthly).toHaveValue("570,00");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("540,00 €");
  await monthly.fill("570");
  await expect(own).toHaveText("6.840,00 €");
  await monthly.fill("600");
  await expect(own).toHaveText("7.200,00 €");
  await expect(page.getByText(/liegt über 6.840,00 €.*Förderung bleibt offen/)).toBeVisible();
  await expect(page.getByTestId("a1-base-grant")).toHaveText("Offen");

  await monthly.fill("100");
  await retirementInput(page, "Sparbeginn").fill("2028-10");
  await retirementButton(page, "+ Einmalzahlung ergänzen").click();
  await retirementInput(page, "Einmalzahlung in Euro").fill("100,01");
  await expect(slider).toHaveAttribute("max", "224666");
  await expect(max).toHaveAccessibleName(/2.246,66 € pro Monat.*6.840 €/);
  await max.click();
  await expect(monthly).toHaveValue("2246,66");
  await expect(own).toHaveText("6.840,00 €");
  await expect(page.getByTestId("customer-annual")).toContainText("0,01 € Centausgleich im Monat 2028-12");
  await expect(page.getByText(/überschreiten 2029 den Jahresrahmen/)).toBeVisible();
});

test("A2 Polish: dynamic child goal and identical base plan in both modes", async ({ page }, info) => {
  await enter(page);
  await retirementInput(page, "Geburtsjahr (optional)").fill("1980");
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("employee");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("yes");
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  const child = goal(page, "Kinderzulage voll");
  const count = retirementInput(page, "Anzahl Ihnen zugeordneter Kinder");
  await expect(child).toHaveCount(0);
  await count.fill("2");
  await expect(child).toHaveAccessibleName(/25 € pro Monat.*Jahresziel 300 €/);
  await child.click();
  await expect(count).toHaveCount(0);
  const rate = retirementInput(page, "Monatsrate in Euro");
  const tax = retirementInput(page, "Grenzsteuersatz bei Einzelveranlagung in %");
  const birthMonth = retirementInput(page, "Geburtsmonat");
  await expect(rate).toHaveValue("25,00");
  await expect(page.getByTestId("a2-own")).toHaveText("300,00 €");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("600,00 €");
  await birthMonth.selectOption("11");
  await tax.fill("40");
  const overview = page.getByRole("region", { name: "Beitrag und Förderung" });
  const baseline = await overview.innerText();
  const capture = (name: string) => page.locator(".retirement-view").screenshot({ path: info.outputPath(name) });
  await capture("a2-kundenansicht.png");
  const advisor = retirementButton(page, "Berateransicht");
  const customer = retirementButton(page, "Kundenansicht");
  await advisor.click();
  await expect(overview).toHaveText(baseline, { useInnerText: true });
  await expect(rate).toHaveValue("25,00");
  await expect(tax).toHaveValue("40");
  await expect(birthMonth).toHaveValue("11");
  await expect(child).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Förderbelege und mehrere Verträge")).toBeVisible();
  await capture("a2-berateransicht.png");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(child).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await capture("a2-berateransicht-mobil.png");
  await customer.click();
  await expect(overview).toHaveText(baseline, { useInnerText: true });
  await expect(page.getByText("Förderbelege und mehrere Verträge")).not.toBeVisible();
  await enterStep(page, "A1");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("no");
  await enterStep(page, "A2");
  await expect(child).toHaveCount(0);
  await expect(page.getByTestId("a1-child-grant")).toHaveText("0,00 €");
  await expect(rate).toHaveValue("25,00");
});

async function directChildCase(page: Page, children: number, lastMonth: string) {
  await enter(page);
  await retirementInput(page, "Geburtsjahr (optional)").fill("2004");
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("employee");
  await retirementInput(page, "Haben Sie den einmaligen Berufseinsteigerbonus bereits erhalten?").selectOption("no");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("yes");
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill(String(children));
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  await retirementButton(page, "Sparmonat direkt festlegen").click();
  await retirementInput(page, "Letzter Sparmonat").fill(lastMonth);
  await retirementInput(page, "Monatsrate in Euro").fill("30");
}

const withFunding = (page: Page) => page.getByTestId("premium-comparison").getByRole("row", { name: /Mit modellierten Zulagen 0 %/ });
const knownCapital = (page: Page) => page.locator(".avd-headline-result > div")
  .filter({ has: page.getByText("Berechenbarer Teil", { exact: true }) });
const totalReturn = (page: Page) => retirementInput(page, "Jährliche Bruttogesamtrendite in %");

for (const children of [1, 2]) test(`A2 Polish HOLD: only disputed child funding stays open with ${children} modeled children`, async ({ page }) => {
  await directChildCase(page, children, "2027-12");
  const childGoal = goal(page, "Kinderzulage voll");
  const own = page.getByTestId("a2-own");
  const childGrant = page.getByTestId("a1-child-grant");
  const childReview = retirementInput(page, "Kind 1: Förderfähigkeit und Zuordnung");
  const grantReview = page.getByLabel(/Den geplanten Jahres-Eigenbeitrag.*fachlich als förderfähig geprüft/);
  const known = children === 1 ? "740,00 €" : "1.040,00 €";
  const complete = children === 1 ? "1.040,00 €" : "1.340,00 €";
  const assertDisputed = async () => {
    await expect(childGoal).toHaveCount(0);
    await expect(page.getByTestId("funding-from-a1")).toContainText("Die Kinderzuordnung ist widersprüchlich.");
    await expect(own).toHaveText("360,00 €");
    await expect(page.getByTestId("a1-base-grant")).toHaveText("180,00 €");
    await expect(page.getByTestId("a1-bonus")).toHaveText("200,00 €");
    await expect(childGrant).toHaveText(children === 1 ? "Offen" : "300,00 € berechenbar · Rest offen");
    await expect(page.getByTestId("total-grant")).toHaveCount(0);
    await expect(page.getByTestId("a2-tax")).toHaveText("Offen");
  };

  await expect(childGoal).toBeVisible();
  await expect(page.getByTestId("total-inflow")).toHaveText(complete);
  await openGrantEvidence(page);
  await retirementButton(page, "Kind zur Prüfung hinzufügen").click();
  await expect(childReview).toHaveValue("assignment_unconfirmed");
  await expect(childGoal).toBeVisible();
  await expect(grantReview).not.toBeChecked();
  await childReview.selectOption("conflicting_assignment");
  await assertDisputed();
  await retirementButton(page, "Kundenansicht").click();
  await assertDisputed();
  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  for (const id of ["basis", "ruv-garantie-80"]) await page.getByTestId(`product-${id}`).getByRole("checkbox").check();
  await retirementButton(page, "Direktvergleich öffnen").click();
  await retirementButton(page, "Berateransicht").click();
  await expect(page.getByRole("list", { name: "Gewählte Alternativen" }).getByRole("listitem")).toHaveCount(2);
  await retirementButton(page, "Kundenansicht").click();
  await retirementButton(page, "Weiter zur Kapitalentwicklung").click();
  await totalReturn(page).fill("0");
  await expect(withFunding(page).getByRole("cell").last()).toHaveText("Offen");
  await expect(knownCapital(page)).toContainText(known);
  await expect(retirementButton(page, "Modellvergleich fixieren")).toHaveCount(0);

  await retirementButton(page, "Förderplan in A2 bearbeiten").click();
  await openGrantEvidence(page);
  await expect(childReview).toHaveValue("conflicting_assignment");
  await childReview.selectOption("assignment_unconfirmed");
  await assertDisputed();
  await retirementButton(page, "Kundenansicht").click();
  await assertDisputed();

  await openGrantEvidence(page);
  await childReview.selectOption("eligible_assigned_confirmed");
  await expect(grantReview).not.toBeChecked();
  await expect(childGoal).toHaveAccessibleName(/25 € pro Monat.*Jahresziel 300 €/);
  await expect(page.getByTestId("total-inflow")).toHaveText(complete);
  await retirementButton(page, "Kundenansicht").click();
  await expect(page.getByTestId("total-inflow")).toHaveText(complete);
  await enterStep(page, "A4");
  await expect(withFunding(page)).toContainText(complete);
  await expect(knownCapital(page)).toHaveCount(0);
});

test("A2 Polish HOLD: reviewed ineligibility blocks A1 assumptions across views until the assessment is corrected", async ({ page }) => {
  await directChildCase(page, 1, "2028-12");
  const reviewedEligibility = retirementInput(page, "Geprüfte unmittelbare Berechtigung");
  const childGoal = goal(page, "Kinderzulage voll");
  const verifyDenied = async () => {
    await expect(childGoal).toHaveCount(0);
    await expect(goal(page, "Volle Grundzulage")).toHaveCount(0);
    await expect(page.getByTestId("funding-from-a1")).toContainText("Die fachliche Prüfung ergibt keine Förderberechtigung.");
    await expect(page.getByTestId("a1-base-grant")).toHaveText("0,00 €");
    await expect(page.getByTestId("a1-child-grant")).toHaveText("0,00 €");
    await expect(page.getByTestId("a1-bonus")).toHaveCount(0);
    await expect(page.getByTestId("total-grant")).toHaveText("0,00 €");
    await expect(page.getByTestId("a2-own")).toHaveText("360,00 €");
  };
  await expect(childGoal).toBeVisible();
  await openGrantEvidence(page);
  await reviewedEligibility.selectOption("ineligible");
  await verifyDenied();
  await retirementButton(page, "Kundenansicht").click();
  await verifyDenied();
  await enterStep(page, "A1");
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("minijob");
  await enterStep(page, "A2");
  await verifyDenied();

  await enterStep(page, "A4");
  await totalReturn(page).fill("0");
  await expect(withFunding(page)).toHaveCount(0);
  await expect(page.getByTestId("premium-comparison").getByRole("row", { name: /Ohne Zulagen 0 %/ })).toContainText("720,00 €");
  await expect(knownCapital(page)).toHaveCount(0);

  await enterStep(page, "A2");
  await openGrantEvidence(page);
  await expect(reviewedEligibility).toHaveValue("ineligible");
  await reviewedEligibility.selectOption("unconfirmed");
  await verifyDenied();
  await reviewedEligibility.selectOption("direct_confirmed");
  await expect(page.getByLabel(/Den geplanten Jahres-Eigenbeitrag.*fachlich als förderfähig geprüft/)).not.toBeChecked();
  await expect(childGoal).toBeVisible();
  await expect(page.getByTestId("total-grant")).toHaveText("680,00 €");
  await retirementButton(page, "Kundenansicht").click();
  await expect(page.getByTestId("total-inflow")).toHaveText("1.040,00 €");
  await enterStep(page, "A4");
  await expect(withFunding(page)).toContainText("1.580,00 €");
});

test("A2 Polish HOLD: deleting the disputed child keeps its share open until the same assignment is corrected", async ({ page }) => {
  await directChildCase(page, 2, "2027-12");
  await openGrantEvidence(page);
  const add = retirementButton(page, "Kind zur Prüfung hinzufügen");
  const child = (position: number) => retirementInput(page, `Kind ${position}: Förderfähigkeit und Zuordnung`);
  const childGoal = goal(page, "Kinderzulage voll");
  const assertDisputed = async () => {
    await expect(childGoal).toHaveCount(0);
    await expect(page.getByTestId("a1-child-grant")).toHaveText("300,00 € berechenbar · Rest offen");
    await expect(page.getByTestId("a1-base-grant")).toHaveText("180,00 €");
    await expect(page.getByTestId("a1-bonus")).toHaveText("200,00 €");
    await expect(page.getByTestId("total-grant")).toHaveCount(0);
  };

  await add.click();
  await add.click();
  await child(1).selectOption("conflicting_assignment");
  await child(2).selectOption("eligible_assigned_confirmed");
  await retirementButton(page, "Kind 1 entfernen").click();
  await assertDisputed();
  await expect(child(1)).toHaveCount(0);
  await expect(child(2)).toHaveValue("eligible_assigned_confirmed");
  await retirementButton(page, "Kundenansicht").click();
  await assertDisputed();

  await enterStep(page, "A4");
  await totalReturn(page).fill("0");
  await expect(withFunding(page).getByRole("cell").last()).toHaveText("Offen");
  await expect(knownCapital(page)).toContainText("1.040,00 €");
  await expect(retirementButton(page, "Modellvergleich fixieren")).toHaveCount(0);

  await retirementButton(page, "Förderplan in A2 bearbeiten").click();
  await openGrantEvidence(page);
  await add.click();
  await expect(child(1)).toHaveValue("assignment_unconfirmed");
  await assertDisputed();
  await child(1).selectOption("eligible_assigned_confirmed");
  await expect(childGoal).toBeVisible();
  await retirementButton(page, "Kind 1 entfernen").click();
  await expect(childGoal).toBeVisible();
  await expect(page.getByTestId("total-inflow")).toHaveText("1.340,00 €");
  await retirementButton(page, "Kundenansicht").click();
  await expect(childGoal).toBeVisible();
  await enterStep(page, "A4");
  await expect(withFunding(page).getByRole("cell").last()).toHaveText("1.340,00 €");
  await expect(knownCapital(page)).toHaveCount(0);
});

test("A2 Polish HOLD: a deleted dispute follows its modeled child position and clears when it is outside the corrected scope", async ({ page }) => {
  await directChildCase(page, 2, "2027-12");
  await openGrantEvidence(page);
  const add = retirementButton(page, "Kind zur Prüfung hinzufügen");
  await add.click();
  await add.click();
  const second = retirementInput(page, "Kind 2: Förderfähigkeit und Zuordnung");
  await second.selectOption("conflicting_assignment");
  await second.selectOption("assignment_unconfirmed");
  await retirementButton(page, "Kind 2 entfernen").click();
  const childGoal = goal(page, "Kinderzulage voll");
  const childGrant = page.getByTestId("a1-child-grant");
  await expect(childGoal).toHaveCount(0);
  await expect(childGrant).toHaveText("300,00 € berechenbar · Rest offen");
  await retirementButton(page, "Kind 1 entfernen").click();
  await expect(childGrant).toHaveText("300,00 € berechenbar · Rest offen");

  await retirementButton(page, "Kundenansicht").click();
  const setChildren = async (count: string) => {
    await enterStep(page, "A1");
    await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill(count);
    await enterStep(page, "A2");
  };
  await setChildren("1");
  await expect(childGoal).toBeVisible();
  await expect(childGrant).toHaveText("300,00 €");
  await expect(page.getByTestId("total-inflow")).toHaveText("1.040,00 €");
  await enterStep(page, "A4");
  await totalReturn(page).fill("0");
  await expect(withFunding(page).getByRole("cell").last()).toHaveText("1.040,00 €");

  await setChildren("2");
  await expect(childGoal).toHaveCount(0);
  await expect(childGrant).toHaveText("300,00 € berechenbar · Rest offen");
  await setChildren("0");
  await expect(childGoal).toHaveCount(0);
  await expect(childGrant).toHaveText("0,00 €");
  await expect(page.getByTestId("total-inflow")).toHaveText("740,00 €");
});

test("A2 Polish HOLD: deleting a disputed extra review row keeps the existing scope open", async ({ page }) => {
  await directChildCase(page, 1, "2027-12");
  await openGrantEvidence(page);
  const add = retirementButton(page, "Kind zur Prüfung hinzufügen");
  await add.click();
  await add.click();
  await retirementInput(page, "Kind 2: Förderfähigkeit und Zuordnung").selectOption("conflicting_assignment");
  await retirementButton(page, "Kind 2 entfernen").click();
  await retirementButton(page, "Kundenansicht").click();
  await expect(goal(page, "Kinderzulage voll")).toHaveCount(0);
  await expect(page.getByTestId("a1-child-grant")).toHaveText("300,00 € berechenbar · Rest offen");
  await enterStep(page, "A4");
  await totalReturn(page).fill("0");
  await expect(withFunding(page).getByRole("cell").last()).toHaveText("Offen");
  await expect(knownCapital(page)).toContainText("1.040,00 €");

  await enterStep(page, "A1");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("no");
  await enterStep(page, "A2");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("0,00 €");
  await expect(page.getByTestId("total-inflow")).toHaveText("740,00 €");
  await enterStep(page, "A4");
  await expect(withFunding(page).getByRole("cell").last()).toHaveText("740,00 €");
});

async function confirmAdvisorFunding(page: Page) {
  await openGrantEvidence(page);
  await retirementInput(page, "Wurde Ihre Förderberechtigung bereits geklärt?").selectOption("checked");
  await retirementInput(page, "Geprüfte unmittelbare Berechtigung").selectOption("direct_confirmed");
  await retirementInput(page, "Geprüfte Förderregelung").selectOption("new_confirmed");
  await retirementInput(page, "Geprüfte Vertragszuordnung").selectOption("single_eligible_confirmed");
  await retirementInput(page, "Den geplanten Jahres-Eigenbeitrag für Person, Vertrag und Jahr fachlich als förderfähig geprüft").check();
}

const useReviewedFunding = (page: Page) => retirementButton(page, "Förderannahme im Kapitalmodell verwenden");

async function expectReviewedCapital(page: Page, amount: string) {
  await openFundingBooking(page);
  await retirementInput(page, "Angenommener Buchungsmonat der Förderung").fill("2027-12");
  await useReviewedFunding(page).click();
  await retirementButton(page, "Kundenansicht").click();
  await enterStep(page, "A4");
  await totalReturn(page).fill("0");
  await expect(page.getByRole("row", { name: /Mit gewählter Förderannahme 0 %/ }).getByRole("cell").last()).toHaveText(amount);
}

async function setModeledChildren(page: Page, count: number) {
  await enterStep(page, "A1");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption(count ? "yes" : "no");
  if (count) await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill(String(count));
  await enterStep(page, "A2");
}

test("A2 Polish HOLD: confirmed exclusion is reversible for visible and deleted child disputes", async ({ page }) => {
  await directChildCase(page, 2, "2027-12");
  await confirmAdvisorFunding(page);
  const add = retirementButton(page, "Kind zur Prüfung hinzufügen");
  const child = (position: number) => retirementInput(page, `Kind ${position}: Förderfähigkeit und Zuordnung`);
  const childGoal = goal(page, "Kinderzulage voll");
  await add.click();
  await add.click();
  await child(1).selectOption("conflicting_assignment");
  await child(2).selectOption("conflicting_assignment");
  await retirementButton(page, "Kind 2 entfernen").click();
  await expect(childGoal).toHaveCount(0);
  await expect(useReviewedFunding(page)).toHaveCount(0);

  await setModeledChildren(page, 0);
  await openGrantEvidence(page);
  await retirementInput(page, "Für Person und Jahr geprüft: keine einzubeziehenden Kinder").check();
  await expect(page.getByTestId("total-inflow")).toHaveText("740,00 €");
  await expect(page.getByTestId("advisor-total-grant")).toHaveText("180,00 €");
  await expectReviewedCapital(page, "540,00 €");

  await setModeledChildren(page, 2);
  await expect(childGoal).toHaveCount(0);
  await expect(page.getByTestId("total-grant")).toHaveCount(0);
  await expect(page.getByTestId("a1-base-grant")).toHaveText("180,00 €");
  await expect(page.getByTestId("a1-bonus")).toHaveText("200,00 €");
  await openGrantEvidence(page);
  await expect(child(1)).toHaveValue("conflicting_assignment");
  await add.click();
  await expect(child(2)).toHaveValue("assignment_unconfirmed");
  await child(1).selectOption("eligible_assigned_confirmed");
  await expect(childGoal).toHaveCount(0);
  await expect(page.getByTestId("a1-child-grant")).toHaveText("300,00 € berechenbar · Rest offen");
  await expect(useReviewedFunding(page)).toHaveCount(0);
  await child(2).selectOption("eligible_assigned_confirmed");
  await expect(childGoal).toBeVisible();
  await expect(page.getByTestId("total-inflow")).toHaveText("1.340,00 €");
  await expect(page.getByTestId("advisor-total-grant")).toHaveText("780,00 €");
  await expectReviewedCapital(page, "1.140,00 €");
});

test("A2 Polish HOLD: corrected child scope allows review and booking until the disputed child returns", async ({ page }) => {
  await directChildCase(page, 2, "2027-12");
  await confirmAdvisorFunding(page);
  const add = retirementButton(page, "Kind zur Prüfung hinzufügen");
  const child = (position: number) => retirementInput(page, `Kind ${position}: Förderfähigkeit und Zuordnung`);
  const childGoal = goal(page, "Kinderzulage voll");
  await add.click();
  await add.click();
  await child(1).selectOption("eligible_assigned_confirmed");
  await child(2).selectOption("conflicting_assignment");
  await retirementButton(page, "Kind 2 entfernen").click();
  await expect(useReviewedFunding(page)).toHaveCount(0);
  await retirementButton(page, "Kundenansicht").click();
  await expect(childGoal).toHaveCount(0);

  await setModeledChildren(page, 1);
  await expect(childGoal).toBeVisible();
  await expect(page.getByTestId("total-inflow")).toHaveText("1.040,00 €");
  await openGrantEvidence(page);
  await expect(useReviewedFunding(page)).toHaveCount(0);
  await child(1).selectOption("eligible_assigned_confirmed");
  await expect(page.getByTestId("advisor-total-grant")).toHaveText("480,00 €");
  await expectReviewedCapital(page, "840,00 €");

  await setModeledChildren(page, 2);
  await expect(childGoal).toHaveCount(0);
  await expect(page.getByTestId("a1-child-grant")).toHaveText("300,00 € berechenbar · Rest offen");
  await enterStep(page, "A4");
  await expect(page.getByRole("row", { name: /Mit gewählter Förderannahme/ })).toHaveCount(0);
  await expect(withFunding(page).getByRole("cell").last()).toHaveText("Offen");
  await expect(knownCapital(page)).toContainText("1.040,00 €");
  await enterStep(page, "A2");
  await openGrantEvidence(page);
  await child(1).selectOption("eligible_assigned_confirmed");
  await expect(useReviewedFunding(page)).toHaveCount(0);
  await add.click();
  await child(2).selectOption("eligible_assigned_confirmed");
  await expect(page.getByTestId("advisor-total-grant")).toHaveText("780,00 €");
});
