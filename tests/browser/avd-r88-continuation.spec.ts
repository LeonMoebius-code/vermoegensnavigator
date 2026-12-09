import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { PDFDocument } from "pdf-lib";
import { expect, test, type Page } from "@playwright/test";
import { enterStep, openAdvancedSchedule, openFundingBooking, openGrantEvidence, retirementButton, retirementInput, useAdvisorView } from "./ap04b-ux2-helpers";
import { childReversalDossiers, confirmedTransfer, evidenceB, evidenceS, fundingFile, oldRiesterFundingFile, personYear } from "./avd-r88-fixtures";

async function enter(page: Page) {
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: /Altersvorsorge/ }).click();
  await retirementButton(page, "Neue Altersvorsorge planen").click();
}

const netReturn = (page: Page) => retirementInput(page, "Nettomodellrendite in %");
const grossReturn = (page: Page) => retirementInput(page, "Jährliche Bruttogesamtrendite in %");
const capitalPart = (page: Page, part: "end" | "own" | "grants" | "without") => page.getByTestId(`capital-${part}`);

async function expectCapital(page: Page, amount: string, partial = false) {
  await expect(page.getByText(partial ? /^Berechenbares Kapital ·/ : /^Modelliertes Endkapital ·/)).toBeVisible();
  await expect(capitalPart(page, "end")).toHaveText(amount);
  await expect(page.getByRole("figure", { name: "Kapitalverlauf", exact: true })).toBeVisible();
}

async function setOpening(page: Page, amount: string) {
  const opening = retirementInput(page, "Anfangsbestand in Euro");
  if (!(await opening.isVisible())) await page.getByText("Anfangsbestand und Einmalzahlung", { exact: true }).click();
  await opening.fill(amount);
}

const openComparison = (page: Page) => retirementButton(page, "Modellnachweise").click();

let browserWorkspace: string;
test.beforeAll(async () => {
  const result = await build({ entryPoints: ["tests/browser/avd-r88-workspace-fixture.tsx"], bundle: true, write: false,
    platform: "browser", format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' } });
  browserWorkspace = result.outputFiles[0].text;
});

async function enterProtectedWorkspace(page: Page) {
  await page.route("**/avd-synthetic-workspace.html", route => route.fulfill({
    contentType: "text/html; charset=utf-8",
    body: '<!doctype html><html lang="de"><meta charset="utf-8"><link rel="stylesheet" href="styles.css"><div id="root"></div><script src="avd-synthetic-workspace.js"></script></html>',
  }));
  await page.route("**/avd-synthetic-workspace.js", route => route.fulfill({ contentType: "text/javascript", body: browserWorkspace }));
  await page.goto("./avd-synthetic-workspace.html");
  await retirementButton(page, "Neue Altersvorsorge planen").click();
}

async function setAdvisorTerm(page: Page, end: string, start?: string) {
  await selectN4PaymentMode(page, "dated");
  if (start) await retirementInput(page, "Sparbeginn").fill(start);
  await retirementInput(page, "Letzter Sparmonat").fill(end);
}

test("R88-F01/F02 X01-X02: person total stays separate and A4 automatically includes posted evidence", async ({ page }) => {
  await enter(page);
  await enterStep(page, "A2");
  await setAdvisorTerm(page, "2028-12");
  await page.getByText("Förderbelege und mehrere Verträge", { exact: true }).click();
  const person = personYear({ allocations: [
    { component: "base", childId: null, contractId: "V1", cents: 27000, evidence: evidenceB },
    { component: "base", childId: null, contractId: "V2", cents: 27000, evidence: evidenceB },
  ] });
  const dossier = fundingFile([person], [confirmedTransfer(person, 27000)]);
  // This case concerns a posted grant and an editable contribution scenario.
  // Posted own payments are exercised separately by the R90-N4 regressions.
  const file = { ...dossier, ownPayments: dossier.ownPayments.map(event => ({ ...event, amountEvidence: evidenceS })) };
  await page.getByLabel("Förderakte auswählen").setInputFiles({
    name: "synthetic-funding.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)),
  });
  await expect(page.getByRole("table", { name: "Personenbezogene Förderansprüche" })).toContainText("840,00 €");
  await expect(page.getByRole("table", { name: "Belegte Förderbuchungen" })).toContainText("2028-08");
  await enterStep(page, "A4");
  await netReturn(page).fill("0");
  const without = page.getByRole("checkbox", { name: "Vergleich ohne Zulagen", exact: true });
  await without.check();
  await expectCapital(page, "2.670,00 €", true);
  await expect(capitalPart(page, "grants")).toHaveText("270,00 €");
  await expect(capitalPart(page, "without")).toHaveText("2.400,00 €");
  await expect(page.getByRole("button", { name: /Förderannahme im Kapitalmodell/ })).toHaveCount(0);
  await openComparison(page);
  await expect(page.getByRole("region", { name: "Berichtsausgabe" })).toHaveCount(0);
  await enterStep(page, "A2");
  await retirementInput(page, "Monatsrate in Euro").fill("150");
  await enterStep(page, "A4");
  await expectCapital(page, "3.870,00 €", true);
  await expect(capitalPart(page, "grants")).toHaveText("270,00 €");
  await expect(capitalPart(page, "without")).toHaveText("3.600,00 €");
});

test("R88-F02 FT-07/08/09: A1 orientation, A2 child scope and available targets", async ({ page }) => {
  await enter(page);
  await retirementInput(page, "Berufsgruppe im Beitragsjahr").selectOption("employee");
  await expect(page.getByTestId("funding-orientation")).toHaveText("Sie sind unmittelbar zulagenberechtigt");
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  const goals = page.getByRole("group", { name: "Beitragsziele 2027" });
  await expect(goals.getByRole("button", { name: /Mindestbeitrag/ })).toBeVisible();
  await expect(goals.getByRole("button", { name: /Kinderzulage voll/ })).toHaveCount(0);
  await enterStep(page, "A1");
  await retirementInput(page, "Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("yes");
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  await expect(page.getByTestId("a1-child-grant")).toHaveText("Offen");
  await expect(page.getByTestId("a1-base-grant")).toHaveText("390,00 €");
  await expect(goals.getByRole("button", { name: /Kinderzulage voll/ })).toHaveCount(0);
  await expect(page.getByText("Fachlicher Gesamtkatalog der Beitragsziele", { exact: true })).toHaveCount(0);
  await enterStep(page, "A4");
  await netReturn(page).fill("0");
  await expectCapital(page, "47.700,00 €", true);
  await expect(capitalPart(page, "grants")).toHaveText("11.700,00 €");
  await enterStep(page, "A1");
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill("1");
  await retirementButton(page, "Weiter zur Beitragsplanung").click();
  await expect(page.getByTestId("a1-child-grant")).toHaveText("300,00 €");
  await expect(goals.getByRole("button", { name: /Kinderzulage voll/ })).toBeVisible();
  await expect(retirementButton(page, "Weiter zum Produktvergleich")).toBeEnabled();
  await expect(retirementInput(page, "Anzahl Ihnen zugeordneter Kinder")).toHaveCount(0);
  await enterStep(page, "A1");
  await retirementInput(page, "Für wie viele Kinder steht die Zulage Ihnen zu?").fill("2");
  await enterStep(page, "A2");
  await goals.getByRole("button", { name: /Kinderzulage voll/ }).click();
  await expect(page.getByTestId("a1-base-grant")).toHaveText("150,00 €");
  await expect(page.getByTestId("a1-child-grant")).toHaveText("600,00 €");
  await expect(page.getByTestId("total-inflow")).toHaveText("1.050,00 €");
});

test("R88-F03 X03/X13: A3 and A4 share one profile and stress does not change M1", async ({ page }) => {
  await enterProtectedWorkspace(page);
  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  await useAdvisorView(page);
  await page.getByTestId("product-basis").getByRole("checkbox").check();
  const profileDetails = page.getByText("Artificial product 1 · Artificial tariff 1", { exact: true });
  await profileDetails.click();
  await retirementInput(page, "Modellprofil").selectOption("0");
  await retirementInput(page, "Aktienverlust im Stressmonat").fill("−40 %");
  await retirementInput(page, "Stressmonat").fill("2027-02");
  const revision = await page.getByTestId("premium-profile-revision").textContent();
  await enterStep(page, "A4");
  await openComparison(page);
  const comparison = page.getByTestId("premium-comparison");
  const model1 = comparison.getByRole("row", { name: /M1 · Artificial tariff 1/ });
  const model2 = comparison.getByRole("row", { name: /M2 · Artificial tariff 1/ });
  const stress = comparison.getByRole("row", { name: /M2 mit Stress · Artificial tariff 1/ });
  const difference = stress.getByTestId("premium-stress-end-difference");
  await expect(stress).toContainText("unmittelbarer Verlust");
  await expect(difference).toContainText("Endwertdifferenz ohne Stress minus mit Stress");
  const resultProfile = await model2.getByTestId("premium-result-profile").textContent();
  await expect(stress.getByTestId("premium-result-profile")).toHaveText(resultProfile!);
  const stable = await model1.textContent();
  const equity = retirementInput(page, "Anfangsbestand Aktien");
  if (!await equity.isVisible()) await profileDetails.click();
  await expect(page.getByTestId("premium-profile-revision")).toHaveText(revision!);
  await retirementInput(page, "Anfangsbestand Aktien").fill("99");
  await expect(comparison.getByText("INVALID_WEIGHTS", { exact: true })).toBeVisible();
  await expect(model1).toHaveText(stable!);
  await retirementButton(page, "Kapitalentwicklung").click();
  await netReturn(page).fill("0");
  await expectCapital(page, "36.000,00 €", true);
  await openComparison(page);
  await expect(comparison.getByText("INVALID_WEIGHTS", { exact: true })).toBeVisible();
  if (!await equity.isVisible()) await profileDetails.click();
  await retirementInput(page, "Anfangsbestand Sicherung").fill("1");
  await expect(comparison.getByText("INVALID_WEIGHTS", { exact: true })).toHaveCount(0);
  await retirementInput(page, "Aktienverlust im Stressmonat").fill("+40 % Gewinn");
  await expect(comparison.getByText("STRESS_LOSS_INVALID", { exact: true })).toBeVisible();
  await expect(model2).toBeVisible();
  await retirementInput(page, "Aktienverlust im Stressmonat").fill("0 %");
  await expect(difference).toHaveText(/0,00\s*€/);
  await expect(stress).toContainText(/unmittelbarer Verlust 0,00\s*€/);
  await retirementInput(page, "Aktienverlust im Stressmonat").fill("-0 %");
  await expect(difference).toHaveText(/0,00\s*€/);
  await enterStep(page, "A3");
  await enterStep(page, "A4");
  await openComparison(page);
  await expect(difference).toHaveText(/0,00\s*€/);
});

test("R88-F04 D2-T46/T47: download real PDF and CSV, preserve prior bytes after invalidation", async ({ page }) => {
  await enterProtectedWorkspace(page);
  await enterStep(page, "A4");
  await retirementInput(page, "Letzter Sparmonat").fill("2027-12");
  await netReturn(page).fill("0");
  await expectCapital(page, "1.200,00 €", true);
  await openComparison(page);
  const pdf = retirementButton(page, "Fixierten Vergleich als PDF ausgeben");
  const csv = retirementButton(page, "Fixierten Vergleich als CSV ausgeben");
  await expect(pdf).toBeDisabled();
  await expect(csv).toBeDisabled();
  await retirementButton(page, "Modellvergleich fixieren").click();
  const download = async (action: typeof pdf) => {
    const got = page.waitForEvent("download");
    await action.click();
    return readFile((await (await got).path())!);
  };
  const originalPDF = await download(pdf);
  const originalCSV = await download(csv);
  const doc = await PDFDocument.load(originalPDF);
  expect(doc.getTitle()).toBe("Historischer Bericht – nicht aktueller Beratungsstand");
  expect(originalCSV.toString()).toContain(doc.getSubject());
  await grossReturn(page).fill("15,01");
  await expect(page.getByTestId("premium-comparison")).toHaveCount(0);
  await expect(pdf).toBeDisabled();
  await expect(csv).toBeDisabled();
  await page.getByText("Historische Ausgaben dieser Sitzung", { exact: true }).click();
  expect(await download(page.getByRole("button", { name: /^PDF · Historischer Bericht/ }))).toEqual(originalPDF);
  expect(await download(page.getByRole("button", { name: /^CSV · Historischer Bericht/ }))).toEqual(originalCSV);
  await grossReturn(page).fill("0");
  await retirementButton(page, "Modellvergleich fixieren").click();
  await retirementButton(page, "Kapitalentwicklung").click();
  await retirementInput(page, "Monatsrate in Euro").fill("ungültig");
  await expect(page.getByText("Endkapital offen", { exact: true })).toBeVisible();
  await expect(capitalPart(page, "end")).toHaveCount(0);
  await expect(page.getByRole("figure", { name: "Kapitalverlauf", exact: true })).toHaveCount(0);
  await openComparison(page);
  await expect(page.getByTestId("premium-comparison")).toHaveCount(0);
  await expect(pdf).toBeDisabled();
  await expect(csv).toBeDisabled();
});

test("R88-N3: an open pre-window child reversal blocks new A4 documents but preserves historical downloads", async ({ page }) => {
  const f = childReversalDossiers();
  await enterProtectedWorkspace(page);
  await enterStep(page, "A2");
  await setAdvisorTerm(page, "2030-12", "2030-01");
  const importDossier = async (data: object) => {
    await enterStep(page, "A2");
    await useAdvisorView(page);
    const input = page.getByLabel("Förderakte auswählen");
    if (!await input.isVisible()) await page.getByText("Förderbelege und mehrere Verträge", { exact: true }).click();
    await input.setInputFiles({ name: "synthetic-child-ledger.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
    await expect(page.getByText("Förderakte übernommen.", { exact: true })).toBeVisible();
  };
  const fix = retirementButton(page, "Modellvergleich fixieren");
  const pdf = retirementButton(page, "Fixierten Vergleich als PDF ausgeben");
  const csv = retirementButton(page, "Fixierten Vergleich als CSV ausgeben");
  const download = async (button: typeof pdf) => {
    const event = page.waitForEvent("download");
    await button.click();
    return readFile((await (await event).path())!);
  };
  const combined = page.getByTestId("premium-comparison").getByRole("row", { name: /Mit gewählter Förderannahme 0 %/ });
  const checkBlocked = async () => {
    await enterStep(page, "A4");
    await expectCapital(page, "390,00 €", true);
    await expect(capitalPart(page, "grants")).toHaveText("390,00 €");
    await openComparison(page);
    await expect(combined).toContainText("Offen");
    await expect(fix).toHaveCount(0);
    await expect(pdf).toBeDisabled();
    await expect(csv).toBeDisabled();
  };

  await importDossier(f.before);
  await enterStep(page, "A4");
  await netReturn(page).fill("0");
  await expectCapital(page, "690,00 €");
  await openComparison(page);
  await grossReturn(page).fill("0");
  await expect(combined).toContainText("690,00 €");
  await fix.click();
  const originalPdf = await download(pdf), originalCsv = await download(csv);
  const originalRevision = (await PDFDocument.load(originalPdf)).getSubject()!;

  await importDossier(f.pending);
  const ledger = page.getByRole("table", { name: "Belegte Förderbuchungen" });
  await expect(ledger.getByRole("row", { name: /VA 2029-02 -200,00 €/ })).toBeVisible();
  await expect(ledger.getByRole("row", { name: /VA 2029-03 -100,00 €/ })).toBeVisible();
  await checkBlocked();
  await expect(page.getByRole("row", { name: /Nur belegte Förderbuchungen 0 %/ })).toContainText("390,00 €");
  await page.getByText("Historische Ausgaben dieser Sitzung", { exact: true }).click();
  expect(await download(page.getByRole("button", { name: /^PDF · Historischer Bericht/ }))).toEqual(originalPdf);
  expect(await download(page.getByRole("button", { name: /^CSV · Historischer Bericht/ }))).toEqual(originalCsv);

  await importDossier({ ...f.correctedBase, chosenSchedule: f.pending.chosenSchedule });
  await checkBlocked();
  await importDossier(f.corrected);
  await enterStep(page, "A4");
  await expectCapital(page, "690,00 €");
  await openComparison(page);
  await expect(combined).toContainText("690,00 €");
  await fix.click();
  const nextPdf = await PDFDocument.load(await download(pdf));
  expect(nextPdf.getSubject()).not.toBe(originalRevision);
  expect((await download(csv)).toString()).toContain(nextPdf.getSubject());
});

test("AVD A4: Crashmarker setzt den gemeinsamen Ereignismonat und hält Nullstress sichtbar", async ({ page }) => {
  await enterProtectedWorkspace(page);
  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  await page.getByTestId("product-basis").getByRole("checkbox").check();
  await page.getByText("Artificial product 1 · Artificial tariff 1", { exact: true }).click();
  await retirementInput(page, "Modellprofil").selectOption("0");
  await enterStep(page, "A4");
  await retirementButton(page, "Dynamischer Stresstest").click();
  await retirementInput(page, "Aktienmarktverlust in %").fill("-40");
  const month = retirementInput(page, "Crashmonat");
  await month.fill("2034-06");
  await expect(page.getByText("Tatsächliche Aktienexponierung", { exact: true })).toBeVisible();
  const chart = page.getByRole("figure", { name: "Kapital mit und ohne Crash" });
  await month.blur();
  await chart.locator("svg").evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
  const surface = (await chart.locator("svg").boundingBox())!;
  const target = (await chart.getByTestId("avd-crash-marker").boundingBox())!;
  const point = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
  await expect.poll(() => page.evaluate(({ x, y }) => {
    const target = document.elementFromPoint(x, y);
    return target?.getAttribute("data-testid") ?? target?.outerHTML.slice(0, 200) ?? null;
  }, point)).toBe("avd-crash-marker");
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(surface.x + surface.width * .58, target.y + target.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(month).not.toHaveValue("2034-06");
  const dragged = await month.inputValue();
  await page.getByRole("slider", { name: "Crashmonat einstellen", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(month).not.toHaveValue(dragged);
  await retirementInput(page, "Aktienmarktverlust in %").fill("0");
  await expect(page.getByTestId("premium-stress-end-difference")).toContainText("0,00");
  await retirementButton(page, "Kapitalentwicklung").click();
  await openComparison(page);
  const modelEvidence = page.getByTestId("premium-comparison");
  await expect(modelEvidence.getByRole("row", { name: /M1 · Artificial tariff 1/ })).toHaveText(/€|EUR/);
  await expect(modelEvidence.getByRole("row", { name: /M2 · Artificial tariff 1/ })).toBeVisible();
  await expect(modelEvidence.getByRole("row", { name: /M2 mit Stress · Artificial tariff 1/ })).toContainText("unmittelbarer Verlust");
});

const n4Person = () => personYear({ children: [],
  contracts: [{ id: "V1", ownCents: 15000, eligibility: evidenceB }],
  allocations: [{ component: "base", childId: null, contractId: "V1", cents: 7500, evidence: evidenceB }],
});

async function importN4Dossier(page: Page, data: object) {
  await useAdvisorView(page);
  const input = page.getByLabel("Förderakte auswählen");
  if (!await input.isVisible()) await page.getByText("Förderbelege und mehrere Verträge", { exact: true }).click();
  await input.setInputFiles({ name: "synthetic-r90-n4.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
  await expect(page.getByText("Förderakte übernommen.", { exact: true })).toBeVisible();
}

async function selectN4PaymentMode(page: Page, mode: "dated" | "end_age" | "holdings_only") {
  await useAdvisorView(page);
  await openAdvancedSchedule(page);
  const holdings = retirementInput(page, "Bestandsprojektion ohne reguläre Beiträge");
  await holdings.setChecked(mode === "holdings_only");
  if (mode === "holdings_only") return;
  const control = retirementButton(page, mode === "dated" ? "Sparmonat direkt festlegen" : "Sparende aus Alter ableiten");
  if (await control.isVisible()) await control.click();
}

test("R90-N4: posted own payment keeps its date and identity, ambiguous opening and draft block the comparison", async ({ page }) => {
  await enterProtectedWorkspace(page);
  await enterStep(page, "A4");
  await setOpening(page, "1000");
  await netReturn(page).fill("0");
  await enterStep(page, "A2");
  await setAdvisorTerm(page, "2027-12");
  await selectN4PaymentMode(page, "holdings_only");
  const valuation = retirementInput(page, "Kapital bewerten bis Monat");
  const p = n4Person();
  const dossier = fundingFile([p], [confirmedTransfer(p, 7500, "V1", "2027-07")]);
  const posted = { ...dossier.ownPayments[0], kind: "regular", month: "2027-08" };
  await importN4Dossier(page, { ...dossier, ownPayments: [posted] });
  const own = page.getByTestId("customer-annual");
  const grants = page.locator(".retirement-funding-totals > div").filter({ hasText: "Belegte Buchungen im Kalenderjahr" });
  for (const [month, payment, grant] of [
    ["2027-12", "150,00 €", "75,00 €"], ["2028-12", "150,00 €", "75,00 €"],
    ["2027-06", "0,00 €", "0,00 €"], ["2027-07", "0,00 €", "75,00 €"], ["2027-08", "150,00 €", "75,00 €"],
  ]) {
    if (!await valuation.isVisible()) await page.getByText("Sparende und Bewertung getrennt festlegen", { exact: true }).click();
    await valuation.fill(month);
    await expect(page.getByTestId("a2-own")).toHaveText(payment);
    await page.getByText("Belegte und modellierte Beträge", { exact: true }).click();
    await expect(grants).toBeVisible();
    await expect(grants).toContainText(grant === "0,00 €" ? "Keine Buchungen im Zeitraum" : grant);
    await enterStep(page, "A4");
    await expect(capitalPart(page, "own")).toHaveText(payment);
    await expect(capitalPart(page, "grants")).toHaveText(grant);
    await enterStep(page, "A2");
  }

  await selectN4PaymentMode(page, "dated");
  await retirementInput(page, "Kapital bewerten bis Monat").fill("2027-12");
  await expect(own).toContainText("Überschneidung");
  const paymentDraft = retirementInput(page, "Monatsrate in Euro");
  await paymentDraft.fill("125");
  await expect(own).toContainText("Überschneidung");
  await enterStep(page, "A4");
  await expectCapital(page, "1.225,00 €", true);
  await expect(page.getByText(/Eigenzahlungen offen.*Überschneidung/)).toBeVisible();
  await expect(capitalPart(page, "own")).toHaveText("150,00 €");
  await enterStep(page, "A2");
  await selectN4PaymentMode(page, "holdings_only");
  await expect(page.getByTestId("a2-own")).toHaveText("150,00 €");
  await enterStep(page, "A4");
  await setOpening(page, "1100");
  const output = retirementButton(page, "Fixierten Vergleich als PDF ausgeben");
  await expect(page.getByText(/Eigenzahlungen offen.*Anfangsbestand/)).toBeVisible();
  await expect(page.getByText("Endkapital offen", { exact: true })).toBeVisible();
  await expect(capitalPart(page, "end")).toHaveCount(0);
  await openComparison(page);
  await expect(output).toBeDisabled();
  await enterStep(page, "A2");
  await expect(own).toContainText("Anfangsbestand");
  await page.getByText("Förderbelege und mehrere Verträge", { exact: true }).click();
  await expect(page.getByRole("table", { name: "Belegte Eigenzahlungen" })).toContainText("2027-08");
  await expect(page.getByRole("table", { name: "Belegte Eigenzahlungen" })).toContainText("150,00 €");

  // A new proof specifies the composition. Replaying the old dossier cannot do so.
  await importN4Dossier(page, { ...dossier, ownPayments: [posted] });
  await expect(own).toContainText("Anfangsbestand");
  await retirementButton(page, "Kundenansicht").click();
  await expect(own).toContainText("Anfangsbestand");
  await expect(page.getByTestId("a2-own")).toHaveText("Offen");
  await retirementButton(page, "Berateransicht").click();
  await importN4Dossier(page, { ...dossier, ownPayments: [posted], opening: {
    id: "new-opening-proof", composition: "known", includedBookingIds: [], includedOwnPaymentIds: [],
  } });
  await expect(page.getByTestId("a2-own")).toHaveText("150,00 €");
  await retirementButton(page, "Kundenansicht").click();
  await expect(page.getByTestId("a2-own")).toHaveText("150,00 €");
  await retirementButton(page, "Berateransicht").click();
  await enterStep(page, "A4");
  await expect(capitalPart(page, "own")).toHaveText("150,00 €");
  await expect(capitalPart(page, "grants")).toHaveText("75,00 €");
});

test("R90-N4: dossier hypothesis needs an explicit fresh choice and prior PDF and CSV remain byte-identical", async ({ page }) => {
  await enterProtectedWorkspace(page);
  await enterStep(page, "A2");
  await setAdvisorTerm(page, "2027-12");
  const p = n4Person();
  const source = fundingFile([p]);
  const dossier = { ...source, ownPayments: [{ ...source.ownPayments[0], month: "2027-08" }], chosenSchedule: {
    version: "n4-explicit", firstYear: 2027, lastYear: 2027,
    events: [{ personId: p.personId, year: 2027, component: "base", childId: null,
      contractId: "V1", month: "2027-10", cents: 7500, confirmedBookingIds: [] }],
  } };
  const active = page.getByText("Förderhypothese der Akte aktiv.", { exact: true });
  const choose = retirementButton(page, "Förderhypothese der Akte erneut wählen");
  await importN4Dossier(page, dossier);
  await expect(active).toBeVisible();
  await enterStep(page, "A4");
  await netReturn(page).fill("0");
  await expectCapital(page, "225,00 €");
  await expect(capitalPart(page, "own")).toHaveText("150,00 €");
  await openComparison(page);
  await grossReturn(page).fill("0");
  const combined = page.getByTestId("premium-comparison").getByRole("row", { name: /Mit gewählter Förderannahme 0 %/ });
  const fix = retirementButton(page, "Modellvergleich fixieren");
  const pdf = retirementButton(page, "Fixierten Vergleich als PDF ausgeben");
  const csv = retirementButton(page, "Fixierten Vergleich als CSV ausgeben");
  const download = async (button: typeof pdf) => {
    const event = page.waitForEvent("download");
    await button.click();
    return readFile((await (await event).path())!);
  };
  await expect(combined).toContainText("225,00 €");
  await fix.click();
  const oldPdf = await download(pdf), oldCsv = await download(csv);
  const oldRevision = (await PDFDocument.load(oldPdf)).getSubject()!;
  expect(oldCsv.toString()).toContain(oldRevision);

  await enterStep(page, "A2");
  await selectN4PaymentMode(page, "holdings_only");
  await selectN4PaymentMode(page, "dated");
  await importN4Dossier(page, dossier);
  await expect(choose).toBeEnabled();
  await enterStep(page, "A4");
  await expectCapital(page, "150,00 €", true);
  await expect(capitalPart(page, "grants")).toHaveText("0,00 €");
  await openComparison(page);
  await expect(combined).toContainText("Offen");
  await expect(pdf).toBeDisabled();
  await expect(csv).toBeDisabled();
  await page.getByText("Historische Ausgaben dieser Sitzung", { exact: true }).click();
  expect(await download(page.getByRole("button", { name: /^PDF · Historischer Bericht/ }))).toEqual(oldPdf);
  expect(await download(page.getByRole("button", { name: /^CSV · Historischer Bericht/ }))).toEqual(oldCsv);

  await enterStep(page, "A2");
  const rate = retirementInput(page, "Monatsrate in Euro");
  await rate.fill("125");
  await rate.fill("100");
  const evidence = page.getByText("Förderbelege und mehrere Verträge", { exact: true });
  await evidence.click();
  await expect(choose).toBeEnabled();
  await choose.click();
  await expect(active).toBeVisible();
  await enterStep(page, "A4");
  await expectCapital(page, "225,00 €");
  await openComparison(page);
  await expect(combined).toContainText("225,00 €");
  await fix.click();
  const nextPdf = await PDFDocument.load(await download(pdf));
  expect(nextPdf.getSubject()).not.toBe(oldRevision);
  expect((await download(csv)).toString()).toContain(nextPdf.getSubject());
});

function n5Dossier() {
  const person = n4Person();
  const source = fundingFile([person]);
  return { ...source, ownPayments: [{ ...source.ownPayments[0], month: "2027-08", kind: "regular" }], chosenSchedule: {
    version: "test-plan", firstYear: 2027, lastYear: 2027,
    events: [{ personId: person.personId, year: 2027, component: "base", childId: null,
      contractId: "V1", month: "2027-10", cents: 7500, confirmedBookingIds: [] }],
  } };
}

async function setN5EquivalentTiming(page: Page) {
  await useAdvisorView(page);
  await enterStep(page, "A1");
  await retirementInput(page, "Geburtsjahr (optional)").fill("1980");
  await enterStep(page, "A2");
  await setAdvisorTerm(page, "2027-12");
  await selectN4PaymentMode(page, "end_age");
  await retirementInput(page, "Spar-Endalter").fill("48");
  await retirementInput(page, "Geburtsmonat").selectOption("1");
  await expect(page.getByText(/Letzter Monatsendbeitrag 2027-12/)).toBeVisible();
  await selectN4PaymentMode(page, "dated");
}

test("R90-N5 A/D: merged reimport is open through mode and window changes, with a booked partial", async ({ page }) => {
  await enterProtectedWorkspace(page);
  await setN5EquivalentTiming(page);
  await enterStep(page, "A4");
  await setOpening(page, "1000");
  await netReturn(page).fill("0");
  await openComparison(page);
  await grossReturn(page).fill("0");
  await enterStep(page, "A2");
  const original = n5Dossier();
  await importN4Dossier(page, original);
  await enterStep(page, "A4");
  await expectCapital(page, "1.225,00 €");
  await openComparison(page);
  const comparison = page.getByTestId("premium-comparison");
  const combined = comparison.getByRole("row", { name: /Mit gewählter Förderannahme 0 %/ });
  const history = comparison.getByRole("row", { name: /Nur belegte Zahlungen · Teilansicht 0 %/ });
  const fix = retirementButton(page, "Modellvergleich fixieren");
  await expect(combined).toContainText("1.225,00 €");
  await expect(fix).toBeEnabled();

  await enterStep(page, "A2");
  const conflicting = { ...original, ownPayments: [{ ...original.ownPayments[0],
    id: "test-second", month: "2027-10", amountEvidence: evidenceS }] };
  await importN4Dossier(page, conflicting);
  const own = page.getByTestId("customer-annual");
  const choose = retirementButton(page, "Förderhypothese der Akte erneut wählen");
  await expect(own).toContainText("je Vertrag und Förderjahr");
  await expect(choose).toBeDisabled();
  await selectN4PaymentMode(page, "end_age");
  await expect(own).toContainText("je Vertrag und Förderjahr");
  await selectN4PaymentMode(page, "holdings_only");
  await retirementInput(page, "Kapital bewerten bis Monat").fill("2027-06");
  await expect(own).toContainText("je Vertrag und Förderjahr");
  await selectN4PaymentMode(page, "dated");
  await retirementInput(page, "Kapital bewerten bis Monat").fill("2027-12");
  await importN4Dossier(page, conflicting);
  await expect(own).toContainText("je Vertrag und Förderjahr");
  await expect(choose).toBeDisabled();
  await enterStep(page, "A4");
  await expectCapital(page, "1.150,00 €", true);
  await expect(page.getByText(/Eigenzahlungen offen.*je Vertrag und Förderjahr/)).toBeVisible();
  await openComparison(page);
  await expect(history).toContainText("1.150,00 €");
  await expect(comparison).not.toContainText("1.375,00 €");
  await expect(fix).toHaveCount(0);
  await expect(retirementButton(page, "Fixierten Vergleich als PDF ausgeben")).toBeDisabled();
  await expect(retirementButton(page, "Fixierten Vergleich als CSV ausgeben")).toBeDisabled();

  await enterStep(page, "A2");
  await importN4Dossier(page, { ...original, ownPayments: [] });
  await expect(own).toContainText("150,00 €");
  await expect(choose).toBeEnabled();
  await choose.click();
  await enterStep(page, "A4");
  await expectCapital(page, "1.225,00 €");
  await openComparison(page);
  await expect(combined).toContainText("1.225,00 €");
  await expect(fix).toBeEnabled();
});

test("R90-N5 B/D: changing the window never validates a future or foreign inclusion", async ({ page }) => {
  await enterProtectedWorkspace(page);
  await enterStep(page, "A4");
  await setOpening(page, "1000");
  await netReturn(page).fill("0");
  await enterStep(page, "A2");
  await setAdvisorTerm(page, "2027-12");
  await selectN4PaymentMode(page, "holdings_only");
  const original = { ...n5Dossier(), chosenSchedule: null };
  const posted = original.ownPayments[0];
  const wrong = { ...posted, id: "test-foreign", contractId: "NOT-IN-DOSSIER", month: "2027-01", cents: 9000 };
  const proof = (id: string, ...includedOwnPaymentIds: string[]) =>
    ({ id, composition: "known", includedBookingIds: [], includedOwnPaymentIds });
  const own = page.getByTestId("customer-annual");
  const valuation = retirementInput(page, "Kapital bewerten bis Monat");
  await importN4Dossier(page, { ...original, opening: proof("future", posted.id) });

  for (const month of ["2027-12", "2027-06", "2027-12"]) {
    if (!await valuation.isVisible()) await page.getByText("Sparende und Bewertung getrennt festlegen", { exact: true }).click();
    await valuation.fill(month);
    await expect(own).toContainText("Anfangsbestand");
    await enterStep(page, "A4");
    await expect(page.getByText(/Eigenzahlungen offen.*Anfangsbestand/)).toBeVisible();
    await expect(page.getByText("Endkapital offen", { exact: true })).toBeVisible();
    await expect(capitalPart(page, "end")).toHaveCount(0);
    await openComparison(page);
    await expect(retirementButton(page, "Fixierten Vergleich als PDF ausgeben")).toBeDisabled();
    await enterStep(page, "A2");
  }
  await importN4Dossier(page, { ...original, opening: proof("excluded") });
  await expect(page.getByTestId("a2-own")).toHaveText("150,00 €");
  if (!await valuation.isVisible()) await page.getByText("Sparende und Bewertung getrennt festlegen", { exact: true }).click();
  await valuation.fill("2027-06");
  await expect(page.getByTestId("a2-own")).toHaveText("0,00 €");
  await importN4Dossier(page, { ...original, ownPayments: [posted, wrong], opening: proof("foreign", wrong.id) });
  await expect(own).toContainText("Anfangsbestand");
  await expect(page.getByRole("table", { name: "Belegte Eigenzahlungen" })).toContainText("NOT-IN-DOSSIER");
  await valuation.fill("2027-12");
  await expect(own).toContainText("Anfangsbestand");
  await enterStep(page, "A4");
  await expect(page.getByText(/Eigenzahlungen offen.*Anfangsbestand/)).toBeVisible();
  await expect(capitalPart(page, "end")).toHaveCount(0);
});

test("R90-N5 C/D: same-month mode switch, explicit choice and real PDF/CSV revision isolation", async ({ page }) => {
  await enterProtectedWorkspace(page);
  await setN5EquivalentTiming(page);
  const file = n5Dossier();
  const active = page.getByText("Förderhypothese der Akte aktiv.", { exact: true });
  const choose = retirementButton(page, "Förderhypothese der Akte erneut wählen");
  await importN4Dossier(page, file);
  await expect(active).toBeVisible();
  const getFiles = async () => {
    const download = async (name: string | RegExp) => {
      const event = page.waitForEvent("download");
      await page.getByRole("button", { name, exact: typeof name === "string" }).click();
      return readFile((await (await event).path())!);
    };
    return { download,
      pdf: await download("Fixierten Vergleich als PDF ausgeben"), csv: await download("Fixierten Vergleich als CSV ausgeben") };
  };
  await enterStep(page, "A4");
  await netReturn(page).fill("0");
  await expectCapital(page, "225,00 €");
  await openComparison(page);
  await grossReturn(page).fill("0");
  const combined = page.getByTestId("premium-comparison").getByRole("row", { name: /Mit gewählter Förderannahme 0 %/ });
  const fix = retirementButton(page, "Modellvergleich fixieren");
  await expect(combined).toContainText("225,00 €");
  await fix.click();
  const old = await getFiles();
  const revision = (await PDFDocument.load(old.pdf)).getSubject()!;
  expect(old.csv.toString()).toContain(revision);

  await enterStep(page, "A2");
  await importN4Dossier(page, file);
  await expect(active).toBeVisible();
  await enterStep(page, "A4");
  await expectCapital(page, "225,00 €");
  await openComparison(page);
  await expect(page.getByTestId("premium-comparison")).toContainText("Fixierter bedingter Modellvergleich");
  await expect(fix).toHaveCount(0);
  await enterStep(page, "A2");
  await selectN4PaymentMode(page, "end_age");
  await expect(page.getByText(/Letzter Monatsendbeitrag 2027-12/)).toBeVisible();
  await expect(page.getByTestId("customer-annual")).toContainText("150,00 €");
  await importN4Dossier(page, file);
  await expect(choose).toBeEnabled();
  await enterStep(page, "A4");
  await expectCapital(page, "150,00 €", true);
  await expect(capitalPart(page, "grants")).toHaveText("0,00 €");
  await openComparison(page);
  await expect(combined).toContainText("Offen");
  await expect(fix).toHaveCount(0);
  await expect(retirementButton(page, "Fixierten Vergleich als PDF ausgeben")).toBeDisabled();
  await expect(retirementButton(page, "Fixierten Vergleich als CSV ausgeben")).toBeDisabled();
  await page.getByText("Historische Ausgaben dieser Sitzung", { exact: true }).click();
  expect(await old.download(/^PDF · Historischer Bericht/)).toEqual(old.pdf);
  expect(await old.download(/^CSV · Historischer Bericht/)).toEqual(old.csv);

  await enterStep(page, "A2");
  await selectN4PaymentMode(page, "dated");
  await importN4Dossier(page, file);
  await expect(choose).toBeEnabled();
  await choose.click();
  await enterStep(page, "A4");
  await expectCapital(page, "225,00 €");
  await openComparison(page);
  await expect(combined).toContainText("225,00 €");
  await fix.click();
  const next = await getFiles();
  const newRevision = (await PDFDocument.load(next.pdf)).getSubject()!;
  expect(newRevision).not.toBe(revision);
  expect(next.csv.toString()).toContain(newRevision);
});

test("R90-N5 C: manual selection survives navigation and requires new choice after identical dates switch", async ({ page }) => {
  await enter(page);
  await setN5EquivalentTiming(page);
  await openGrantEvidence(page);
  await retirementInput(page, "Wurde Ihre Förderberechtigung bereits geklärt?").selectOption("checked");
  await retirementInput(page, "Gibt es Kinder, für die eine Kinderzulage infrage kommt?").selectOption("no");
  await retirementInput(page, "Geprüfte unmittelbare Berechtigung").selectOption("direct_confirmed");
  await retirementInput(page, "Geprüfte Förderregelung").selectOption("new_confirmed");
  await retirementInput(page, "Geprüfte Vertragszuordnung").selectOption("single_eligible_confirmed");
  await page.getByLabel("Für Person und Jahr geprüft: keine einzubeziehenden Kinder").check();
  await page.getByLabel("Den geplanten Jahres-Eigenbeitrag für Person, Vertrag und Jahr fachlich als förderfähig geprüft").check();
  await openFundingBooking(page);
  await retirementInput(page, "Angenommener Buchungsmonat der Förderung").fill("2027-12");
  await retirementButton(page, "Förderannahme im Kapitalmodell verwenden").click();
  await enterStep(page, "A4");
  await netReturn(page).fill("0");
  await expect(capitalPart(page, "end")).toHaveText("1.590,00 €");
  await expect(capitalPart(page, "grants")).toHaveText("390,00 €");
  await enterStep(page, "A2");
  await selectN4PaymentMode(page, "dated");
  await enterStep(page, "A4");
  await expect(capitalPart(page, "end")).toHaveText("1.590,00 €");
  await expect(capitalPart(page, "grants")).toHaveText("390,00 €");
  await enterStep(page, "A2");
  await selectN4PaymentMode(page, "end_age");
  await expect(page.getByText(/Letzter Monatsendbeitrag 2027-12/)).toBeVisible();
  await selectN4PaymentMode(page, "dated");
  await enterStep(page, "A4");
  await expectCapital(page, "1.200,00 €", true);
  await expect(capitalPart(page, "grants")).toHaveText("0,00 €");
});

test("R90-N6: an omitted disputed contract stays open across mode changes and preserves historical documents", async ({ page }) => {
  await enterProtectedWorkspace(page);
  await setN5EquivalentTiming(page);
  await enterStep(page, "A4");
  await setOpening(page, "1000");
  await netReturn(page).fill("0");
  await openComparison(page);
  await grossReturn(page).fill("0");
  await enterStep(page, "A2");
  const file = n5Dossier();
  await importN4Dossier(page, file);
  const combined = page.getByTestId("premium-comparison").getByRole("row", { name: /Mit gewählter Förderannahme 0 %/ });
  const choose = retirementButton(page, "Förderhypothese der Akte erneut wählen");
  const fix = retirementButton(page, "Modellvergleich fixieren");
  const pdf = retirementButton(page, "Fixierten Vergleich als PDF ausgeben");
  const csv = retirementButton(page, "Fixierten Vergleich als CSV ausgeben");
  const download = async (button: typeof pdf) => {
    const event = page.waitForEvent("download");
    await button.click();
    return readFile((await (await event).path())!);
  };
  await enterStep(page, "A4");
  await expectCapital(page, "1.225,00 €");
  await openComparison(page);
  await expect(combined).toContainText("1.225,00 €");
  await fix.click();
  const originalPDF = await download(pdf), originalCSV = await download(csv);
  const priorRevision = (await PDFDocument.load(originalPDF)).getSubject()!;
  expect(originalCSV.toString()).toContain(priorRevision);

  await enterStep(page, "A2");
  const additional = { ...file.ownPayments[0], id: "disputed-additional-b", month: "2027-09" };
  await importN4Dossier(page, { ...file, ownPayments: [additional] });
  await selectN4PaymentMode(page, "end_age");
  const replacement = personYear({ ...file.personYears[0], personId: "Q", contracts: [{ id: "V2", ownCents: 15000, eligibility: evidenceB }],
    allocations: [{ ...file.personYears[0].allocations[0], contractId: "V2" }] });
  const alternate = { ...fundingFile([replacement]), ownPayments: [{ ...additional, id: "projected-v2", contractId: "V2", amountEvidence: evidenceS }],
    chosenSchedule: { ...file.chosenSchedule, version: "alternate-v2", events: file.chosenSchedule.events.map(event =>
      ({ ...event, personId: "Q", contractId: "V2" })) } };
  await importN4Dossier(page, alternate);
  await expect(choose).toBeDisabled();
  await expect(page.getByTestId("customer-annual")).toContainText("je Vertrag und Förderjahr");
  await expect(page.getByRole("table", { name: "Belegte Eigenzahlungen" }).getByRole("row", { name: /V1 2027-09 150,00 €/ })).toBeVisible();
  await enterStep(page, "A4");
  await expectCapital(page, "1.300,00 €", true);
  await expect(page.getByText(/Eigenzahlungen offen.*je Vertrag und Förderjahr/)).toBeVisible();
  await openComparison(page);
  await expect(page.getByTestId("premium-comparison").getByRole("row", { name: "Offen OWN_CONTRACT_YEAR_OPEN" }).first()).toBeVisible();
  await expect(page.getByTestId("premium-comparison").getByRole("row", { name: /Nur belegte Zahlungen.*0 %/ })).toContainText("1.300,00 €");
  await expect(fix).toHaveCount(0);
  await expect(pdf).toBeDisabled();
  await expect(csv).toBeDisabled();
  await page.getByText("Historische Ausgaben dieser Sitzung", { exact: true }).click();
  expect(await download(page.getByRole("button", { name: /^PDF · Historischer Bericht/ }))).toEqual(originalPDF);
  expect(await download(page.getByRole("button", { name: /^CSV · Historischer Bericht/ }))).toEqual(originalCSV);

  const corrected = personYear({ ...file.personYears[0], contracts: [{ id: "V1", ownCents: 30000, eligibility: evidenceB }],
    allocations: [{ ...file.personYears[0].allocations[0], cents: 15000 }] });
  await enterStep(page, "A2");
  await importN4Dossier(page, { ...fundingFile([corrected]), ownPayments: [], chosenSchedule: {
    ...file.chosenSchedule, version: "proved-v1", events: file.chosenSchedule.events.map(event => ({ ...event, cents: 15000 })),
  } });
  await expect(page.getByTestId("customer-annual")).toContainText("300,00 €");
  await enterStep(page, "A4");
  await expectCapital(page, "1.450,00 €");
  await openComparison(page);
  await expect(combined).toContainText("1.450,00 €");
  await fix.click();
  const currentRevision = (await PDFDocument.load(await download(pdf))).getSubject()!;
  expect(currentRevision).not.toBe(priorRevision);
  expect((await download(csv)).toString()).toContain(currentRevision);
});

test("R90-N6: reordered and abbreviated evidence preserves a fixed comparison and document revision", async ({ page }) => {
  await enterProtectedWorkspace(page);
  await setN5EquivalentTiming(page);
  await enterStep(page, "A4");
  await setOpening(page, "1000");
  await netReturn(page).fill("0");
  await openComparison(page);
  await grossReturn(page).fill("0");
  await enterStep(page, "A2");
  const base = n5Dossier();
  const others = ["V2", "V3"].map(contractId => personYear({ ...base.personYears[0], personId: contractId,
    contracts: [{ id: contractId, ownCents: 15000, eligibility: evidenceB }],
    allocations: [{ ...base.personYears[0].allocations[0], contractId }] }));
  const postings = others.map((person, index) => confirmedTransfer(person, 7500, person.personId, index ? "2027-07" : "2027-06"));
  const raw = { ...base, personYears: [...base.personYears, ...others], bookings: postings,
    ownPayments: [...base.ownPayments, ...fundingFile(others).ownPayments.map(event => ({ ...event, month: "2027-08", kind: "regular" }))] };
  const active = page.getByText("Förderhypothese der Akte aktiv.", { exact: true });
  await importN4Dossier(page, raw);
  await expect(active).toBeVisible();
  const fix = retirementButton(page, "Modellvergleich fixieren");
  const pdf = retirementButton(page, "Fixierten Vergleich als PDF ausgeben");
  const csv = retirementButton(page, "Fixierten Vergleich als CSV ausgeben");
  const download = async (button: typeof pdf) => {
    const event = page.waitForEvent("download");
    await button.click();
    return readFile((await (await event).path())!);
  };
  await enterStep(page, "A4");
  await expectCapital(page, "1.675,00 €");
  await openComparison(page);
  const comparison = page.getByTestId("premium-comparison");
  await expect(comparison).toContainText("1.675,00 €");
  await fix.click();
  const originalPDF = await download(pdf), originalCSV = await download(csv);
  const priorRevision = (await PDFDocument.load(originalPDF)).getSubject();
  for (const variant of [{ ...raw, personYears: [...raw.personYears].reverse(), bookings: [...postings].reverse(),
    ownPayments: [...raw.ownPayments].reverse() }, { ...raw, bookings: [], ownPayments: [] }]) {
    await enterStep(page, "A2");
    await importN4Dossier(page, variant);
    await expect(active).toBeVisible();
    await expect(page.getByTestId("customer-annual")).toContainText("450,00 €");
    await enterStep(page, "A4");
    await expectCapital(page, "1.675,00 €");
    await openComparison(page);
    await expect(comparison).toContainText("Fixierter bedingter Modellvergleich");
    await expect(fix).toHaveCount(0);
    expect((await PDFDocument.load(await download(pdf))).getSubject()).toBe(priorRevision);
    expect((await download(csv)).toString()).toContain(priorRevision!);
    await page.getByText("Historische Ausgaben dieser Sitzung", { exact: true }).click();
    expect(await download(page.getByRole("button", { name: /^PDF · Historischer Bericht/ }).first())).toEqual(originalPDF);
    expect(await download(page.getByRole("button", { name: /^CSV · Historischer Bericht/ }).first())).toEqual(originalCSV);
  }
});

async function enterN7Comparison(page: Page) {
  await enterProtectedWorkspace(page);
  await setN5EquivalentTiming(page);
  await enterStep(page, "A4");
  await setOpening(page, "1000");
  await netReturn(page).fill("0");
  await openComparison(page);
  await grossReturn(page).fill("0");
  await enterStep(page, "A2");
  const comparison = page.getByTestId("premium-comparison");
  const fix = retirementButton(page, "Modellvergleich fixieren");
  const pdf = retirementButton(page, "Fixierten Vergleich als PDF ausgeben");
  const csv = retirementButton(page, "Fixierten Vergleich als CSV ausgeben");
  const combined = comparison.getByRole("row", { name: /Mit gewählter Förderannahme 0 %/ });
  const download = async (button: typeof pdf) => {
    const pending = page.waitForEvent("download");
    await button.click();
    return readFile((await (await pending).path())!);
  };
  const documents = async () => {
    const pdfBytes = await download(pdf), csvBytes = await download(csv);
    const revision = (await PDFDocument.load(pdfBytes)).getSubject();
    expect(revision).toBeTruthy();
    expect(csvBytes.toString()).toContain(revision!);
    return { pdfBytes, csvBytes, revision };
  };
  const blocked = async () => {
    await expect(fix).toHaveCount(0);
    await expect(pdf).toBeDisabled();
    await expect(csv).toBeDisabled();
  };
  return { comparison, fix, combined, documents, blocked, download };
}

test("R90-N7: omitting an out-of-term contract keeps A2 and A4 open until dated proof", async ({ page }) => {
  const view = await enterN7Comparison(page);
  await setAdvisorTerm(page, "2027-06");
  await selectN4PaymentMode(page, "dated");
  await retirementInput(page, "Kapital bewerten bis Monat").fill("2027-12");
  const original = n5Dossier();
  const actual = { ...original.ownPayments[0], id: "n7-actual", month: "2027-04", cents: 9000 };
  const late = { ...actual, id: "n7-planned", month: "2027-07", cents: 6000, amountEvidence: evidenceS };
  await importN4Dossier(page, { ...original, ownPayments: [actual, late] });
  const annual = page.getByTestId("customer-annual");
  await expect(annual).toContainText("je Vertrag und Förderjahr");
  await enterStep(page, "A4");
  await expectCapital(page, "1.090,00 €", true);
  await openComparison(page);
  const history = view.comparison.getByRole("row", { name: /Nur belegte Zahlungen.*0 %/ });
  await expect(history).toContainText("1.090,00 €");
  await view.blocked();

  await enterStep(page, "A2");
  const replacement = personYear({ ...original.personYears[0], personId: "Q",
    contracts: [{ ...original.personYears[0].contracts[0], id: "V2" }],
    allocations: [{ ...original.personYears[0].allocations[0], contractId: "V2" }] });
  await importN4Dossier(page, { ...fundingFile([replacement]),
    ownPayments: [{ ...late, id: "n7-other", contractId: "V2", month: "2027-05", cents: 15000 }],
    chosenSchedule: { ...original.chosenSchedule, version: "n7-replacement", events: original.chosenSchedule.events
      .map(event => ({ ...event, personId: "Q", contractId: "V2" })) } });
  await expect(annual).toContainText("je Vertrag und Förderjahr");
  await expect(retirementButton(page, "Förderhypothese der Akte erneut wählen")).toBeDisabled();
  await enterStep(page, "A4");
  await expectCapital(page, "1.090,00 €", true);
  await openComparison(page);
  await expect(history).toContainText("1.090,00 €");
  await view.blocked();

  await enterStep(page, "A2");
  await importN4Dossier(page, { ...original, ownPayments: [{ ...late, month: "2027-05" }],
    chosenSchedule: { ...original.chosenSchedule, version: "n7-dated-correction" } });
  await enterStep(page, "A4");
  await expectCapital(page, "1.225,00 €");
  await openComparison(page);
  await expect(view.combined).toContainText("1.225,00 €");
  await view.fix.click();
  await view.documents();
});

test("R90-N7: a partial upload omitting a previously coherent B/S year blocks both reports", async ({ page }) => {
  const view = await enterN7Comparison(page);
  const base = n5Dossier();
  const actual = { ...base.ownPayments[0], id: "n7-mixed-actual", month: "2027-03", cents: 9000 };
  const planned = { ...actual, id: "n7-mixed-planned", month: "2027-10", cents: 6000, amountEvidence: evidenceS };
  await importN4Dossier(page, { ...base, ownPayments: [actual, planned] });
  await enterStep(page, "A4");
  await expectCapital(page, "1.225,00 €");
  await openComparison(page);
  await expect(view.combined).toContainText("1.225,00 €");
  await view.fix.click();
  const original = await view.documents();

  await enterStep(page, "A2");
  await selectN4PaymentMode(page, "end_age");
  const other = personYear({ ...base.personYears[0], personId: "Q",
    contracts: [{ id: "V2", ownCents: 20000, eligibility: evidenceB }],
    allocations: [{ ...base.personYears[0].allocations[0], contractId: "V2", cents: 10000 }] });
  const alternate = { ...fundingFile([other]),
    ownPayments: [{ ...actual, id: "n7-other-actual", contractId: "V2", month: "2027-05", cents: 20000 }],
    chosenSchedule: { ...base.chosenSchedule, version: "n7-alternate", events: base.chosenSchedule.events
      .map(event => ({ ...event, personId: "Q", contractId: "V2", cents: 10000 })) } };
  await importN4Dossier(page, alternate);
  await selectN4PaymentMode(page, "holdings_only");
  await retirementInput(page, "Kapital bewerten bis Monat").fill("2027-06");
  await importN4Dossier(page, { ...alternate, ownPayments: null });
  await selectN4PaymentMode(page, "dated");
  await retirementInput(page, "Kapital bewerten bis Monat").fill("2027-12");
  await importN4Dossier(page, { ...alternate, ownPayments: [],
    chosenSchedule: { ...alternate.chosenSchedule, version: "n7-alternate-fresh" } });
  await expect(page.getByTestId("customer-annual")).toContainText("je Vertrag und Förderjahr");
  await enterStep(page, "A4");
  await expectCapital(page, "1.290,00 €", true);
  await openComparison(page);
  await expect(view.comparison.getByRole("row", { name: /Nur belegte Zahlungen.*0 %/ })).toContainText("1.290,00 €");
  await view.blocked();
  await page.getByText("Historische Ausgaben dieser Sitzung", { exact: true }).click();
  expect(await view.download(page.getByRole("button", { name: /^PDF · Historischer Bericht/ }))).toEqual(original.pdfBytes);
  expect(await view.download(page.getByRole("button", { name: /^CSV · Historischer Bericht/ }))).toEqual(original.csvBytes);

  await enterStep(page, "A2");
  await importN4Dossier(page, { ...base, personYears: [...base.personYears, other], ownPayments: [planned],
    bookings: [confirmedTransfer(other, 10000, "V2", "2027-09")],
    chosenSchedule: { ...base.chosenSchedule, version: "n7-mixed-correction" } });
  await enterStep(page, "A4");
  await expectCapital(page, "1.525,00 €");
  await openComparison(page);
  await expect(view.combined).toContainText("1.525,00 €");
  await view.fix.click();
  expect((await view.documents()).revision).not.toBe(original.revision);
});

test("R90-N7: nested Alt-Riester child order preserves the fixed report revision", async ({ page }) => {
  const view = await enterN7Comparison(page);
  const file = oldRiesterFundingFile(), [person] = file.personYears;
  const active = page.getByText("Förderhypothese der Akte aktiv.", { exact: true });
  await importN4Dossier(page, file);
  await expect(active).toBeVisible();
  await enterStep(page, "A4");
  await expectCapital(page, "2.160,00 €");
  await openComparison(page);
  await expect(view.combined).toContainText("2.160,00 €");
  await view.fix.click();
  const original = await view.documents();

  await enterStep(page, "A2");
  await importN4Dossier(page, { ...file, personYears: [{ ...person, oldRiester: { ...person.oldRiester,
    children: [...person.oldRiester.children].reverse() } }] });
  await expect(active).toBeVisible();
  await enterStep(page, "A4");
  await expectCapital(page, "2.160,00 €");
  await openComparison(page);
  await expect(view.comparison).toContainText("Fixierter bedingter Modellvergleich");
  await expect(view.combined).toContainText("2.160,00 €");
  await expect(view.fix).toHaveCount(0);
  expect((await view.documents()).revision).toBe(original.revision);
  await page.getByText("Historische Ausgaben dieser Sitzung", { exact: true }).click();
  expect(await view.download(page.getByRole("button", { name: /^PDF · Historischer Bericht/ }).first())).toEqual(original.pdfBytes);
  expect(await view.download(page.getByRole("button", { name: /^CSV · Historischer Bericht/ }).first())).toEqual(original.csvBytes);

  await enterStep(page, "A2");
  await importN4Dossier(page, { ...file, personYears: [{ ...person, oldRiester: { ...person.oldRiester,
    children: person.oldRiester.children.map(child => child.id === "K1" ? { ...child, birthYear: 2006 } : child) } }] });
  await expect(active).toHaveCount(0);
  await enterStep(page, "A4");
  await expectCapital(page, "1.500,00 €", true);
  await openComparison(page);
  await expect(view.comparison.getByRole("row", { name: /Ohne Zulagen 0 %/ })).toContainText("1.500,00 €");
  await view.blocked();
});

for (const replay of [false, true]) {
  test(`R90-N8: ${replay ? "replaying an open year after a foreign posting" : "importing an unbooked year after a foreign posting"} requires matched evidence`, async ({ page }) => {
    const view = await enterN7Comparison(page);
    await enterStep(page, "A4");
    await retirementInput(page, "Monatsrate in Euro").fill("0");
    await enterStep(page, "A2");
    const base = n5Dossier();
    const person = personYear({ ...base.personYears[0], personId: "Q",
      contracts: [{ ...base.personYears[0].contracts[0], id: "V2" }],
      allocations: [{ ...base.personYears[0].allocations[0], contractId: "V2" }] });
    const next = { ...fundingFile([person]), ownPayments: null, chosenSchedule: {
      ...base.chosenSchedule, version: "second-contract",
      events: base.chosenSchedule.events.map(event => ({ ...event, personId: person.personId, contractId: "V2" })) } };
    const annual = page.getByTestId("customer-annual");
    if (replay) {
      await importN4Dossier(page, next);
      await expect(annual).toContainText("je Vertrag und Förderjahr");
    }
    await importN4Dossier(page, base);
    await importN4Dossier(page, next);
    await expect(annual).toContainText("je Vertrag und Förderjahr");
    await importN4Dossier(page, { ...next, chosenSchedule: { ...next.chosenSchedule, version: "new-choice" } });
    await expect(retirementButton(page, "Förderhypothese der Akte erneut wählen")).toBeDisabled();
    await enterStep(page, "A4");
    await expectCapital(page, "1.150,00 €", true);
    await openComparison(page);
    await expect(view.comparison.getByRole("row", { name: /Nur belegte Zahlungen.*0 %/ })).toContainText("1.150,00 €");
    await view.blocked();
    await enterStep(page, "A2");
    await importN4Dossier(page, { ...next, ownPayments: [{ ...base.ownPayments[0], id: "second-booking", contractId: "V2" }] });
    await retirementButton(page, "Förderhypothese der Akte erneut wählen").click();
    await enterStep(page, "A4");
    await expectCapital(page, "1.375,00 €");
    await openComparison(page);
    await expect(view.combined).toContainText("1.375,00 €");
    await view.fix.click();
    await view.documents();
  });
}

test("R90-N8: a single contract can use the A2 monthly draft only with a null calendar", async ({ page }) => {
  const view = await enterN7Comparison(page);
  await enterStep(page, "A4");
  await retirementInput(page, "Monatsrate in Euro").fill("25");
  await enterStep(page, "A2");
  const base = n5Dossier();
  const person = personYear({ ...base.personYears[0],
    contracts: [{ ...base.personYears[0].contracts[0], ownCents: 30000 }],
    allocations: [{ ...base.personYears[0].allocations[0], cents: 15000 }] });
  const file = { ...fundingFile([person]), ownPayments: null, chosenSchedule: { ...base.chosenSchedule,
    events: base.chosenSchedule.events.map(event => ({ ...event, cents: 15000 })) } };
  await importN4Dossier(page, file);
  await enterStep(page, "A4");
  await expectCapital(page, "1.450,00 €");
  await openComparison(page);
  await expect(view.combined).toContainText("1.450,00 €");
  await view.fix.click();
  await view.documents();
  await enterStep(page, "A2");
  await importN4Dossier(page, { ...file, ownPayments: [] });
  await expect(page.getByTestId("customer-annual")).toContainText("je Vertrag und Förderjahr");
  await enterStep(page, "A4");
  await expectCapital(page, "1.000,00 €", true);
  await openComparison(page);
  await view.blocked();
});

test("AVD A3: synthetic tariff confirmation stays bound to its date and survives a view switch", async ({ page }) => {
  await enterProtectedWorkspace(page);
  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  const check = page.getByText("Tarifmerkmal prüfen", { exact: true });
  const selected = page.getByTestId("product-basis").getByRole("checkbox");
  await useAdvisorView(page);
  await expect(check).toHaveCount(0);
  await selected.check();
  await check.click();
  const requirement = page.getByRole("group", { name: "Tarifmerkmal verbindlich prüfen" });
  await requirement.getByLabel("Gewünschte Prüfung").selectOption("exclude_guarantee");
  const date = requirement.getByLabel("Stichtag für Tarifmerkmal");
  const confirmation = requirement.getByRole("checkbox");
  await expect(confirmation).toBeDisabled();
  await date.fill("2027-01-01");
  await expect(requirement.getByRole("listitem")).toHaveText("Artificial tariff 1 · Vergleichsinteresse · Bankweg offen");
  await confirmation.check();
  await expect(requirement.getByRole("listitem")).toHaveText("Artificial tariff 1 · Belegt erfüllt · Bankweg offen");
  await retirementButton(page, "Kundenansicht").click();
  await expect(check).not.toBeVisible();
  await expect(requirement).toHaveCount(0);
  await expect(selected).toBeChecked();
  await useAdvisorView(page);
  await expect(confirmation).toBeChecked();
  await expect(date).toHaveValue("2027-01-01");
  await date.fill("2027-01-02");
  await expect(confirmation).not.toBeChecked();
  await confirmation.check();
  await expect(requirement.getByRole("listitem")).toHaveText("Artificial tariff 1 · Tarifmerkmal offen · Bankweg offen");
  await expect(page.locator(".avd-cost-status").filter({ hasText: "Modellwert" })).toHaveCount(6);
  await expect(page.locator(".avd-cost-status").filter({ hasText: "0,65 % · Modellwert" })).toHaveCount(1);
});
