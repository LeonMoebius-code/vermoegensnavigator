import { test, expect, type Page } from "@playwright/test";
import { emptyProductAnswers, nextProductAnswers, nextProductSelection, preferenceMatches, products } from "../../app/presentation/retirement/product-finder-data";

const productNames = {
  basis: "UniVorsorge Basis",
  "ruv-standard": "R+V-AltersvorsorgeDepot standard",
  pro: "UniVorsorge Pro",
  "ruv-individuell": "R+V-AltersvorsorgeDepot individuell",
  garantie: "UniVorsorge Garantie",
  "ruv-garantie-80": "R+V-AltersvorsorgeGarantie 80",
} as const;

type ProductId = keyof typeof productNames;
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const card = (page: Page, id: ProductId) => page.getByTestId(`product-${id}`);
const select = (page: Page, id: ProductId) => card(page, id).getByRole("checkbox");
const choose = (page: Page, criterion: string, value: string) => page.getByLabel(criterion, { exact: true }).selectOption(value);
const fundPlan = (page: Page) => page.getByRole("checkbox", { name: /Auszahlplan.*fondsgebunden/ });
const comparison = (page: Page) => page.getByRole("region", { name: "Ihre Produkte im Vergleich" });
const row = (page: Page, title: string) => comparison(page).locator(".retirement-product-row")
  .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const cell = (page: Page, title: string, product: ProductId) => row(page, title).locator("dl > div")
  .filter({ has: page.getByText(productNames[product], { exact: true }) }).locator("dd");

async function openFinder(page: Page, path: "entry" | "matrix" = "matrix") {
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: "Altersvorsorge" }).click();
  await button(page, "Neue Altersvorsorge planen").click();
  await button(page, "A3 Produktvergleich").click();
  if (path === "matrix") await button(page, "Produkte vergleichen").click();
}

async function matrixFromFinder(page: Page, clearSuggestion = false) {
  await button(page, "Zur Produktübersicht").click();
  if (clearSuggestion) {
    const selected = page.locator(".retirement-product-grid").getByRole("checkbox", { checked: true });
    while (await selected.count()) await selected.first().uncheck();
  }
}

test("AP03B-01/09/10/12/17/18: six source-dated products, separate bank status, no preselection or private tariff data", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => {
    if (!request.url().startsWith("http://127.0.0.1:4173/")) requests.push(request.url());
  });
  await openFinder(page);
  const grid = page.locator(".retirement-product-grid");
  await expect(grid.getByRole("heading")).toHaveText(Object.values(productNames));
  await expect(grid.getByText("Union Investment", { exact: true })).toHaveCount(3);
  await expect(grid.getByText("R+V", { exact: true })).toHaveCount(3);
  await expect(grid.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(button(page, "Direktvergleich öffnen")).toBeDisabled();

  const market = page.locator(".avd-market-status");
  await expect(market.getByText(/Produktmerkmale vorläufig.*Verfügbarkeit und Vertriebsfreigabe bei der Bank sind offen/)).toBeVisible();
  await expect(grid.locator(".avd-cost-status").filter({ hasText: "Nicht verfügbar" })).toHaveCount(5);
  await expect(card(page, "basis")).toContainText("Ca. 0,65 %");
  await expect(card(page, "ruv-standard")).toContainText("Gesetzlicher Kostendeckel: 1 % p. a.");
  await expect(market.locator("time")).toHaveAttribute("datetime", "2026-12-04");
  await market.getByText("Quellen", { exact: true }).click();
  await expect(market.getByRole("link")).toHaveCount(7);
  await market.getByText("Quellen", { exact: true }).click();
  await button(page, "Berateransicht").click();
  for (const id of Object.keys(productNames) as ProductId[]) {
    const product = card(page, id);
    await product.locator("summary").filter({ hasText: /^Details$/ }).click();
    await product.getByText("Fachliche Anlagedetails und Kostenstatus").click();
    await expect(product.getByText(/Endgültige Tarif- und Zertifizierungsunterlagen/)).toBeVisible();
    await expect(product.getByText("Mindestvertragslaufzeit", { exact: true })).toBeVisible();
    await product.getByText("Herstellerquellen", { exact: true }).click();
    await expect(product.getByRole("link")).toHaveCount(id.startsWith("ruv-") && id !== "ruv-standard" ? 3 : 4);
    const domain = id.startsWith("ruv-") ? /https:\/\/www\.ruv\.de\// : /https:\/\/www\.union-investment\.de\//;
    for (const link of await product.getByRole("link").all()) await expect(link).toHaveAttribute("href", domain);
  }
  await expect(card(page, "ruv-standard")).toContainText(/zwei vorgegebene[n]? ETFs/i);

  await expect(card(page, "ruv-individuell")).toContainText("Elf aktive und passive ETFs");
  await expect(card(page, "ruv-individuell")).toContainText("Komfortportfolio");
  await expect(card(page, "ruv-individuell")).toContainText("ISINs, TER und Gewichte der Komfortportfolios: Nicht verfügbar");
  await expect(card(page, "ruv-garantie-80")).toContainText("Sicherungsvermögen");
  await expect(card(page, "ruv-garantie-80")).toContainText("ETF-Teil");
  await expect(grid).not.toContainText(/\bTarifkennung\s*[:–-]\s*[A-Z]{2,5}\b|\b[A-Z]{2}[A-Z0-9]{10}\b|\b0\s*%\s*(?:Effektivkosten|Kosten)/);
  await expect(grid.getByRole("combobox")).toHaveCount(0);
  await expect(grid.getByRole("spinbutton")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("AP03B-02/16: one accessible question at a time, keyboard, back and correction", async ({ page }) => {
  await openFinder(page);
  await button(page, "Passendes Produkt finden").click();
  await expect(page.getByRole("heading", { name: "Passendes Produkt finden" })).toBeFocused();
  const guarantee = page.getByLabel("Beitragsgarantie", { exact: true });
  await expect(guarantee).toHaveValue("open");
  await page.keyboard.press("Tab");
  await expect(button(page, "A3-Einstieg")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(guarantee).toBeFocused();
  await page.keyboard.press("End");
  await expect(guarantee).toHaveValue("full");
  await expect(page.getByLabel("Anlagegestaltung", { exact: true })).toBeVisible();
  await choose(page, "Auszahlung", "compare");
  await expect(guarantee).toHaveValue("full");
  await matrixFromFinder(page);
  const wishes = page.locator(".avd-product-wishes");
  await wishes.getByText("Ihre Wünsche").click();
  await expect(wishes.getByRole("listitem")).toHaveText([
    "Beitragsgarantie · 100 % der Beiträge und Zulagen (Muss)",
    "Anlagegestaltung · Keine Präferenz",
    "Auszahlung · Beide Auszahlungsarten vergleichen",
  ]);
  await button(page, "Wünsche direkt ändern").click();
  await expect(guarantee).toHaveValue("full");
  await expect(page.getByLabel("Auszahlung", { exact: true })).toHaveValue("compare");
  await button(page, "Wünsche zurücksetzen").click();
  await expect(guarantee).toHaveValue("open");

});

test("AP03B-03/04/05/06/07/08/11: explicit feature statuses, two then three columns, fourth refused", async ({ page }) => {
  await openFinder(page);
  await button(page, "Passendes Produkt finden").click();
  await choose(page, "Beitragsgarantie", "atLeast80");
  await choose(page, "Anlagegestaltung", "etf");
  await choose(page, "Auszahlung", "bothOptions");
  await fundPlan(page).check();
  await matrixFromFinder(page, true);

  await expect(card(page, "pro")).toContainText("Keine Beitragsgarantie");
  await expect(card(page, "pro")).toContainText("80 % Wertsicherungsziel");
  await expect(card(page, "pro")).toContainText("80 % des Kapitals zu Beginn der Stabilisierungsphase");
  await expect(card(page, "garantie")).toContainText("100 % der eingezahlten Beiträge und Zulagen");
  await expect(card(page, "ruv-garantie-80")).toContainText("80 % der eingezahlten Beiträge und Zulagen");
  await expect(card(page, "ruv-garantie-80")).toContainText("Zum Auszahlbeginn");
  await expect(card(page, "ruv-garantie-80")).toContainText("jederzeitiger 80-%-Depotboden ist nicht zugesagt");

  await select(page, "pro").check();
  await expect(button(page, "Direktvergleich öffnen")).toBeDisabled();
  await select(page, "ruv-individuell").check();
  await button(page, "Direktvergleich öffnen").click();
  const headings = () => comparison(page).getByRole("list", { name: "Gewählte Alternativen" }).locator("strong");
  await expect(headings()).toHaveText([productNames.pro, productNames["ruv-individuell"]]);
  await expect(cell(page, "Abgleich mit Ihren Wünschen", "pro")).toContainText("Beitragsgarantie (Muss) · Nein");
  await expect(cell(page, "Abgleich mit Ihren Wünschen", "pro")).toContainText("Auszahlung (Muss) · Nein");
  await expect(cell(page, "Abgleich mit Ihren Wünschen", "ruv-individuell")).toContainText("Anlagegestaltung (Wunsch) · Ja");
  await expect(cell(page, "Abgleich mit Ihren Wünschen", "ruv-individuell")).toContainText("Auszahlung (Muss) · Offen");
  await expect(cell(page, "Lebenslange Rente", "pro")).toContainText("Nein");
  await expect(cell(page, "Lebenslange Rente", "ruv-individuell")).toContainText("Ja");

  await button(page, "Zurück zur Produktauswahl").click();
  await select(page, "ruv-garantie-80").check();
  await select(page, "basis").focus();
  await page.keyboard.press("Space");
  await expect(select(page, "basis")).toBeFocused();
  await expect(select(page, "basis")).not.toBeChecked();
  const status = page.locator(".avd-product-command").getByRole("status");
  await expect(status).toContainText("UniVorsorge Basis wurde nicht ausgewählt");
  await expect(status).toHaveAttribute("aria-atomic", "true");
  await expect(select(page, "basis")).toHaveAttribute("aria-describedby", await status.getAttribute("id") ?? "");
  await button(page, "Direktvergleich öffnen").click();
  await expect(headings()).toHaveText([productNames.pro, productNames["ruv-individuell"], productNames["ruv-garantie-80"]]);
  await expect(cell(page, "Abgleich mit Ihren Wünschen", "ruv-garantie-80")).toContainText("Beitragsgarantie (Muss) · Ja");
  await expect(cell(page, "Freie ETF-Auswahl", "ruv-garantie-80")).toContainText("Tarifabhängig");
  await expect(cell(page, "Mindestvertragslaufzeit", "ruv-garantie-80")).toContainText("Nicht verfügbar");
  await comparison(page).getByRole("button", { name: "UniVorsorge Pro abwählen" }).click();
  await expect(comparison(page).getByRole("heading", { level: 2 })).toBeFocused();
  await expect(headings()).toHaveCount(2);
  await comparison(page).getByRole("button", { name: "R+V-AltersvorsorgeGarantie 80 abwählen" }).click();
  await expect(row(page, "Beitragsgarantie")).toHaveCount(0);
  await expect(status).toContainText("Ein Produkt ausgewählt");
  await button(page, "Zurück zur Produktauswahl").click();
  await expect(select(page, "ruv-individuell")).toBeChecked();
  await expect(select(page, "ruv-garantie-80")).not.toBeChecked();
  await select(page, "basis").check();
  await expect(button(page, "Direktvergleich öffnen")).toBeEnabled();

  await select(page, "ruv-garantie-80").check();
  await button(page, "Wünsche ändern").click();
  await choose(page, "Beitragsgarantie", "full");
  await choose(page, "Anlagegestaltung", "model");
  await choose(page, "Auszahlung", "payoutPlan");
  await fundPlan(page).check();
  await matrixFromFinder(page);
  await expect(page.locator(".retirement-product-grid").getByRole("heading")).toHaveText(Object.values(productNames));
  await button(page, "Direktvergleich öffnen").click();
  await expect(cell(page, "Abgleich mit Ihren Wünschen", "ruv-garantie-80")).toContainText("Beitragsgarantie (Muss) · Nein");
  await expect(cell(page, "Abgleich mit Ihren Wünschen", "ruv-garantie-80")).toContainText("Anlagegestaltung (Wunsch) · Offen");
  await expect(cell(page, "Abgleich mit Ihren Wünschen", "basis")).toContainText("Auszahlung (Wunsch) · Ja");
});

for (const [label, width, columns] of [
  ["375 px", 375, 1], ["768 px", 768, 1], ["1280 px", 1280, 3], ["1280 px at 200% layout width", 640, 1],
] as const) {
  test(`AP03B-15: ${label} cards and responsive comparison`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await openFinder(page);
    await select(page, "ruv-standard").check();
    await select(page, "pro").check();
    await select(page, "ruv-garantie-80").check();
    const documentFits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    expect(await documentFits()).toBe(true);
    await button(page, "Direktvergleich öffnen").click();
    const protection = row(page, "Beitragsgarantie");
    await expect(protection.locator("dt")).toHaveText([productNames["ruv-standard"], productNames.pro, productNames["ruv-garantie-80"]]);
    const measuredColumns = await protection.locator("dl").evaluate(node => getComputedStyle(node).gridTemplateColumns.split(" ").length);
    expect(measuredColumns).toBe(columns);
    if (columns === 1) {
      for (const name of await protection.locator("dt").all()) {
        expect((await name.boundingBox())?.height).toBeGreaterThan(10);
      }
    }
    expect(await documentFits()).toBe(true);
  });
}

test("AP03B-19: A/B switch keeps the ephemeral A3 draft, discard clears it without storage", async ({ page }) => {
  await openFinder(page);
  const storage = () => page.evaluate(async () => ({
    local: Object.entries(localStorage), session: Object.entries(sessionStorage), databases: await indexedDB.databases(),
  }));
  const before = await storage();
  await button(page, "Passendes Produkt finden").click();
  await choose(page, "Beitragsgarantie", "atLeast80");
  await matrixFromFinder(page, true);
  await select(page, "ruv-standard").check();
  await button(page, "A/B-Auswahl").click();
  await button(page, "B – Bestehende Riester-Rente prüfen").click();
  await expect(page.getByRole("heading", { name: "B1 – Bestandsaufnahme" })).toBeVisible();
  await button(page, "A/B-Auswahl").click();
  await button(page, "Neue Altersvorsorge planen").click();
  await button(page, "A3 Produktvergleich").click();
  await expect(select(page, "ruv-standard")).toBeChecked();
  expect(await storage()).toEqual(before);
  page.once("dialog", dialog => dialog.dismiss());
  await button(page, "Neue Berechnung starten").click();
  await expect(select(page, "ruv-standard")).toBeChecked();
  page.once("dialog", dialog => dialog.accept());
  await button(page, "Neue Berechnung starten").click();
  await button(page, "Neue Altersvorsorge planen").click();
  await button(page, "A3 Produktvergleich").click();
  await button(page, "Passendes Produkt finden").click();
  await expect(page.getByLabel("Beitragsgarantie", { exact: true })).toHaveValue("open");
  await matrixFromFinder(page, true);
  await expect(page.locator(".retirement-product-grid").getByRole("checkbox", { checked: true })).toHaveCount(0);
  expect(await storage()).toEqual(before);
});

const unionIds = ["basis", "pro", "garantie"] as const;
const ruvIds = ["ruv-standard", "ruv-individuell", "ruv-garantie-80"] as const;

for (const [preference, heading, status, value, kind] of [
  ["Lebenslange Rente", "F01/F02/F03", "Nein", "annuity", "Muss"],
  ["Fondsauszahlplan", "F04", "Ja", "payoutPlan", "Wunsch"],
  ["Beide Auszahlungsarten prüfen", "F05", "Nein", "bothOptions", "Muss"],
] as const) {
  test(`R85-N1-${heading}: Union payout matches ${preference} with product-specific evidence`, async ({ page }) => {
    await openFinder(page);
    await button(page, "Passendes Produkt finden").click();
    await choose(page, "Auszahlung", value);
    if (value !== "annuity") await fundPlan(page).check();
    await matrixFromFinder(page, true);
    for (const id of unionIds) {
      await expect(card(page, id)).toContainText("Keine lebenslange Rente");
      await select(page, id).check();
    }
    await button(page, "Direktvergleich öffnen").click();
    await expect(row(page, "Lebenslange Rente").locator(".avd-compare-common")).toHaveCount(1);
    await expect(row(page, "Lebenslange Rente")).toContainText("ein separater Anbieterwechsel");
    await expect(row(page, "Auszahlplan").getByText("Ja, fondsgebunden", { exact: false })).toHaveCount(1);
    for (const id of unionIds) {
      const payoutDetails = comparison(page).getByText(`Details und Quellen · ${productNames[id]}`, { exact: true });
      await payoutDetails.click();
      const payouts = payoutDetails.locator("..");
      await expect(payouts).toContainText("ein separater Anbieterwechsel und dessen Bedingungen vor Auszahlbeginn zu klären");
      await payouts.getByText("Herstellerquellen", { exact: true }).click();
      await expect(payouts.getByRole("link", { name: "Herstellerquelle zur Auszahlung" })).toHaveAttribute("href", /wie-funktioniert-die-auszahlung-aus-dem-altersvorsorgedepot$/);
      await expect(cell(page, "Abgleich mit Ihren Wünschen", id)).toContainText(`Auszahlung (${kind}) · ${status}`);
    }
  });
}

for (const [preference, status, value, kind] of [
  ["Lebenslange Rente", "Passt laut Ankündigung", "annuity", "Muss"],
  ["Fondsauszahlplan", "Noch zu prüfen", "payoutPlan", "Wunsch"],
] as const) {
  test(`R85-N1-F06/F07/F08: R+V payout evidence and match for ${preference}`, async ({ page }) => {
    await openFinder(page);
    await button(page, "Passendes Produkt finden").click();
    await choose(page, "Auszahlung", value);
    if (value === "payoutPlan") await fundPlan(page).check();
    await matrixFromFinder(page, true);
    for (const id of ruvIds) {
      await expect(card(page, id)).toContainText("Auszahlplan oder lebenslange Rente");
      await expect(card(page, id)).not.toContainText("Fondsauszahlplan");
      await select(page, id).check();
    }
    await button(page, "Direktvergleich öffnen").click();
    await expect(row(page, "Lebenslange Rente").locator(".avd-compare-common")).toHaveCount(1);
    await expect(row(page, "Auszahlplan").locator(".avd-compare-common")).toHaveCount(1);
    await expect(row(page, "Auszahlplan")).toContainText("Anlagemechanik im Auszahlplan: Nicht verfügbar");
    await expect(cell(page, "Anlageaufteilung", "ruv-standard")).toContainText("Startgewichte offen");
    for (const id of ruvIds) {
      const payoutDetails = comparison(page).getByText(`Details und Quellen · ${productNames[id]}`, { exact: true });
      await payoutDetails.click();
      const payouts = payoutDetails.locator("..");
      await expect(payouts).toContainText("Anlagemechanik im Auszahlplan: Nicht verfügbar");
      await payouts.getByText("Herstellerquellen", { exact: true }).click();
      await expect(payouts.getByRole("link", { name: "Herstellerquelle zur Auszahlung" })).toHaveAttribute("href", "https://www.ruv.de/altersvorsorge/private-rentenversicherung/altersvorsorgedepot");
      await expect(cell(page, "Abgleich mit Ihren Wünschen", id)).toContainText(`Auszahlung (${kind}) · ${status === "Noch zu prüfen" ? "Offen" : "Ja"}`);
    }
  });
}

test("R85-N1-T01/T02/T03/T04: own allowed values only, malformed preferences never match", () => {
  const guarantee = products.find(product => product.id === "garantie")!;
  for (const [field, values] of [
    ["payout", ["__invalid__", "__proto__", "constructor", undefined, null, {}, ["plan"]]],
    ["protection", ["bogus", null, ["full"]]],
    ["investment", ["synthetic", {}, ["model"], null, 1]],
  ] as const) {
    for (const value of values) {
      const input = { ...emptyProductAnswers, [field]: value };
      expect(preferenceMatches(guarantee, input)[field]).toBe("unknown");
      expect(nextProductAnswers(input, emptyProductAnswers)).toBeNull();
    }
  }
  const inherited = Object.create({ payout: "plan", protection: "full", investment: "model" });
  const getter = { ...emptyProductAnswers, get payout() { throw new Error("must not read accessor"); } };
  for (const input of [null, [], inherited, getter]) {
    expect(preferenceMatches(guarantee, input).payout).toBe("unknown");
    expect(nextProductAnswers(input, emptyProductAnswers)).toBeNull();
  }
  expect(preferenceMatches(guarantee, inherited)).toEqual({ payout: "unknown", protection: "unknown", investment: "unknown", stabilization: null });
  for (const protection of ["atLeast80", "full"]) {
    expect(preferenceMatches(guarantee, { ...emptyProductAnswers, protection }).protection).toBe("supported");
  }
  for (const payout of ["", "open"]) {
    expect(preferenceMatches(guarantee, { ...emptyProductAnswers, payout }).payout).toBeNull();
  }
  expect(nextProductAnswers({ ...emptyProductAnswers }, emptyProductAnswers)).toBe(emptyProductAnswers);
  expect(nextProductAnswers({ ...emptyProductAnswers, payout: "plan" }, emptyProductAnswers)?.payout).toBe("plan");
});

test("R85-N1-T05/T06/N05: selection validation rejects whole invalid input and preserves equal sets", () => {
  const current = ["basis", "pro"] as const;
  const single = ["basis"] as const;
  expect(nextProductSelection(["basis", "__invalid__"], single)).toBeNull();
  const hole = ["basis", "pro"];
  delete hole[1];
  for (const ids of [
    ["basis", "__invalid__"], ["basis", "basis"], ["basis", "pro", "ruv-standard", "garantie"],
    ["__proto__"], ["constructor"], hole, null, { length: 2, 0: "basis", 1: "pro" },
  ]) {
    expect(nextProductSelection(ids, current)).toBeNull();
    expect(current).toEqual(["basis", "pro"]);
  }
  expect(nextProductSelection(["pro", "basis"], current)).toBe(current);
  expect(nextProductSelection(["pro", "ruv-standard", "basis"], current)).toEqual(["basis", "ruv-standard", "pro"]);
  expect(nextProductSelection([], current)).toEqual([]);
});

test("R85-N1-T06: rapid selection preserves accepted toggles and refuses the fourth", async ({ page }) => {
  await openFinder(page);
  const inputs = page.locator(".retirement-product-grid input");
  await inputs.evaluateAll(nodes => {
    nodes.slice(0, 4).forEach(node => (node as HTMLInputElement).click());
  });
  await expect(page.getByRole("status").filter({ hasText: "3 von höchstens 3" })).toContainText("wurde nicht ausgewählt");
  for (const id of ["basis", "ruv-standard", "pro"] as const) await expect(select(page, id)).toBeChecked();
  await expect(select(page, "ruv-individuell")).not.toBeChecked();
  await button(page, "Direktvergleich öffnen").click();
  await expect(comparison(page).locator(".retirement-product-matrix")).toHaveAttribute("data-columns", "3");
  await expect(comparison(page).getByRole("list", { name: "Gewählte Alternativen" }).getByRole("listitem")).toHaveCount(3);
});
