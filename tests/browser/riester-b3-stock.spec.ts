import { test, expect } from "@playwright/test";
test("B3 P01/P08: manual B1 input feeds five independent dated paths and keeps uncertain amounts open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("./");
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: /Altersvorsorge/ })
    .click();
  await page.getByRole("button", { name: "B – Bestehende Riester-Rente prüfen" }).click();
  await page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?").fill("Synthetischer Anbieter");
  await page.getByLabel("Wie heißt Ihr Riester-Produkt?").fill("Synthetische Riester-Rente");
  await page.getByLabel("Wie möchten Sie Ihren eigenen Beitrag angeben?").selectOption("annual");
  await page.getByLabel("Ihr eigener Jahresbeitrag in Euro").fill("1200");
  await page.getByRole("button", { name: "B3 Bestandsvertragsanalyse" }).click();
  await expect(page.getByRole("heading", { name: "B3 – Riester-Bestandsvertragsanalyse" })).toBeVisible();
  for (const w of ["1", "2", "3", "4A", "4B"]) await expect(page.getByTestId("b3-way-" + w)).toBeVisible();
  await expect(page.getByTestId("b3-total-4B")).toHaveText("Offen");
  await page.getByLabel("Bestandswert in Euro (Modellgrundlage)").fill("80000");
  await page.getByLabel("Stichtag des Bestandswerts und Modellstart").fill("2027-01");
  await page.getByLabel("Geplanter Auszahlbeginn").fill("2042-01");
  await page.getByLabel("Geburtsmonat für Auszahltermin").fill("1977-01");
  await page.getByLabel("Zahlungsmonat des Jahresbeitrags").fill("2027-01");
  const way = (w: string) => page.getByTestId("b3-way-" + w);
  for (const w of ["1", "2", "3", "4A", "4B"]) {
    await way(w).getByText("Weg individuell untersuchen", { exact: true }).click();
    await way(w).getByLabel("Netto-Modellrendite Altvertrag in %").fill("0");
    if (["3", "4A", "4B"].includes(w)) {
      await way(w).getByLabel("AVD-Zielprodukt").selectOption("basis");
      await way(w).getByLabel("Beginn Neuvertrag").fill("2027-01");
      await way(w).getByLabel("Brutto-Modellrendite Neuvertrag in % (K1-Kosten separat)").fill("0");
    }
  }
  await expect(page.getByTestId("b3-old-1")).toHaveText("81.200,00 €");
  await expect(page.getByTestId("b3-old-2")).toHaveText("81.200,00 €");
  await expect(page.getByTestId("b3-old-4A")).toHaveText("80.000,00 €");
  await expect(page.getByTestId("b3-old-4B")).toHaveText("80.600,00 €");
  await expect(page.getByTestId("b3-total-3")).toHaveText("Offen");
  const transfer = way("3");
  await transfer.getByLabel("Übertragungsmonat").fill("2027-01");
  await transfer.getByLabel("Tatsächlicher Übertragungswert in Euro").fill("80000");
  await transfer.getByLabel("Separat belegte Abgebergebühr in Euro").fill("100");
  await transfer.getByLabel("Separat belegte Empfängergebühr in Euro").fill("0");
  await expect(page.getByTestId("b3-old-3")).toHaveText("0,00 €");
  await expect(
    transfer.getByText("Abgang: 80.000,00 € · Zugang: 79.900,00 €. Kein neuer Eigenbeitrag."),
  ).toBeVisible();
  await way("4B").getByLabel("Anteil jeder Eigenrate im Altvertrag in %").fill("25");
  await expect(page.getByTestId("b3-old-4B")).toHaveText("80.300,00 €");
  await expect(page.getByTestId("b3-old-4A")).toHaveText("80.000,00 €");
  await expect(page.getByRole("heading", { name: "Noch keine belastbare Priorität" })).toBeVisible();
  expect(await page.locator("body").evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test("B3 S03/S04: productive B3 contract applications, proportional grants and evidence revision", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("./");
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: /Altersvorsorge/ })
    .click();
  await page.getByRole("button", { name: "B – Bestehende Riester-Rente prüfen" }).click();
  await page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?").fill("Synthetischer Anbieter");
  await page.getByLabel("Wie heißt Ihr Riester-Produkt?").fill("Synthetische Riester-Rente");
  await page.getByLabel("Wie möchten Sie Ihren eigenen Beitrag angeben?").selectOption("annual");
  await page.getByLabel("Ihr eigener Jahresbeitrag in Euro").fill("1200");
  await page.getByRole("button", { name: "B3 Bestandsvertragsanalyse" }).click();
  await page.getByLabel("Bestandswert in Euro (Modellgrundlage)").fill("80000");
  await page.getByLabel("Stichtag des Bestandswerts und Modellstart").fill("2027-01");
  await page.getByLabel("Geplanter Auszahlbeginn").fill("2042-01");
  await page.getByLabel("Geburtsmonat für Auszahltermin").fill("1977-01");
  await page.getByLabel("Zahlungsmonat des Jahresbeitrags").fill("2027-01");
  await page.getByRole("button", { name: "Berateransicht", exact: true }).click();
  const way = page.getByTestId("b3-way-4B");
  await way.getByText("Weg individuell untersuchen", { exact: true }).click();
  await way.getByLabel("AVD-Zielprodukt").selectOption("basis");
  await way.getByLabel("Beginn Neuvertrag").fill("2027-01");
  await way.getByLabel("Brutto-Modellrendite Neuvertrag in % (K1-Kosten separat)").fill("0");
  await way.getByLabel("Netto-Modellrendite Altvertrag in %").fill("0");
  const common = page.getByTestId("b3-common-funding");
  await common.getByText("Personenjahre, Vertragsauswahl und Zulagenbuchungen", { exact: true }).click();
  await common.getByRole("button", { name: "Personenjahr erfassen" }).click();
  await common.getByLabel("Berechtigungsart").selectOption("direct");
  await common.getByLabel("Vollständige Vertrags- und Wechselhistorie bis zum Beitragsjahr geprüft").check();
  await common.getByLabel("Vertragsbeginn", { exact: true }).fill("2015-01-01");
  await common.getByLabel("Förderfähiger Vertragskontext").selectOption("yes");
  await common.getByRole("combobox", { name: "Zulageantrag", exact: true }).selectOption("yes");
  await common.getByLabel("Antragsdatum").fill("2027-02-01");
  await common.getByLabel("Modell-Gutschrift im Beitrags- oder Folgejahr").fill("2028-06");
  await common.getByRole("button", { name: "Kind ergänzen", exact: true }).click();
  await common.getByLabel("Kindergeld und Zuordnung").selectOption({ label: "Diesem Elternteil zugeordnet" });
  await common.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await common.getByRole("combobox", { name: "Einmalbonus", exact: true }).selectOption("no");
  await common.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("S-2027");
  await way.getByText("Modellierte Anträge und Förderergebnis dieses Wegs", { exact: true }).click();
  await way.getByLabel("Neuvertrag – förderfähiger Modellkontext").selectOption("yes");
  await way.getByLabel("Neuvertrag – modellierter Zulageantrag").selectOption("yes");
  await way.getByLabel("Neuvertrag – modelliertes Antragsdatum").fill("2027-02-01");
  await expect(way.getByText("Personenanspruch: 690,00 €")).toBeVisible();
  await expect(way.getByText(/base: 390,00 €.*old: 195,00 €.*new: 195,00 €/)).toBeVisible();
  await expect(way.getByText(/child:|child kind-/)).toBeVisible();
  await common.getByRole("combobox", { name: "Zulageantrag", exact: true }).selectOption("no");
  await expect(way.getByText("Personenanspruch: Offen")).toBeVisible();
  await common
    .getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)")
    .fill("S-2027-corrected");
  await expect(way.getByText("Personenanspruch: 540,00 €")).toBeVisible();
});

test("B3 step 1: shared account across paths, dated route override and monotonic B1 revision", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("./");
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: /Altersvorsorge/ })
    .click();
  await page.getByRole("button", { name: "B – Bestehende Riester-Rente prüfen" }).click();
  await page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?").fill("Synthetischer Anbieter");
  await page.getByLabel("Wie heißt Ihr Riester-Produkt?").fill("Synthetische Riester-Rente");
  await page.getByLabel("Wie möchten Sie Ihren eigenen Beitrag angeben?").selectOption("annual");
  await page.getByLabel("Ihr eigener Jahresbeitrag in Euro").fill("1200");
  await page.getByRole("button", { name: "B3 Bestandsvertragsanalyse" }).click();
  await page.getByLabel("Bestandswert in Euro (Modellgrundlage)").fill("80000");
  await page.getByLabel("Stichtag des Bestandswerts und Modellstart").fill("2027-01");
  await page.getByLabel("Geplanter Auszahlbeginn").fill("2042-01");
  await page.getByLabel("Geburtsmonat für Auszahltermin").fill("1977-01");
  await page.getByLabel("Zahlungsmonat des Jahresbeitrags").fill("2027-07");
  await page.getByRole("button", { name: "Berateransicht", exact: true }).click();
  const common = page.getByTestId("b3-common-funding");
  await common.getByText("Personenjahre, Vertragsauswahl und Zulagenbuchungen", { exact: true }).click();
  await common.getByRole("button", { name: "Personenjahr erfassen" }).click();
  await common.getByLabel("Berechtigungsart").selectOption("direct");
  await common.getByLabel("Vollständige Vertrags- und Wechselhistorie bis zum Beitragsjahr geprüft").check();
  await common.getByLabel("Vertragsbeginn", { exact: true }).fill("2015-01-01");
  await common.getByLabel("Förderfähiger Vertragskontext").selectOption("yes");
  await common.getByRole("combobox", { name: "Zulageantrag", exact: true }).selectOption("yes");
  await common.getByLabel("Antragsdatum").fill("2027-02-01");
  await common.getByLabel("Modell-Gutschrift im Beitrags- oder Folgejahr").fill("2028-06");
  await common.getByRole("button", { name: "Kind ergänzen", exact: true }).click();
  await common.getByLabel("Kindergeld und Zuordnung").selectOption({ label: "Diesem Elternteil zugeordnet" });
  await common.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await common.getByRole("combobox", { name: "Einmalbonus", exact: true }).selectOption("no");
  await common.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("S-2027");
  await expect(page.getByTestId("b3-common-funding")).toHaveCount(1);
  const a = page.getByTestId("b3-way-4A"),
    b = page.getByTestId("b3-way-4B"),
    c = page.getByTestId("b3-way-3");
  for (const way of [a, b, c]) {
    await way.getByText("Weg individuell untersuchen", { exact: true }).click();
    await way.getByLabel("AVD-Zielprodukt").selectOption("basis");
    await way.getByLabel("Beginn Neuvertrag").fill("2027-06");
    await way.getByLabel("Netto-Modellrendite Altvertrag in %").fill("0");
    await way.getByLabel("Brutto-Modellrendite Neuvertrag in % (K1-Kosten separat)").fill("0");
    await way.getByText("Modellierte Anträge und Förderergebnis dieses Wegs", { exact: true }).click();
    await way.getByLabel("Neuvertrag – förderfähiger Modellkontext").selectOption("yes");
    await way.getByLabel("Neuvertrag – modellierter Zulageantrag").selectOption("yes");
    await way.getByLabel("Neuvertrag – modelliertes Antragsdatum").fill("2027-06-02");
    await expect(way.getByText("Personenanspruch: 690,00 €")).toBeVisible();
  }
  await c.getByLabel("Übertragungsmonat").fill("2027-12");
  await c.getByText("Datierte Eigenzahlungen dieses Wegs", { exact: true }).click();
  await expect(page.getByTestId("b3-allocation-3")).toContainText("2027-07 · Alt 0,00 € · Neu 1.200,00 €");
  await b.getByLabel("Anteil jeder Eigenrate im Altvertrag in %").fill("25");
  await expect(b.getByText(/base: 390,00 €.*new: 292,50 €.*old: 97,50 €/)).toBeVisible();
  await expect(a.getByText(/base: 390,00 €.*new: 390,00 €/)).toBeVisible();
  await c.getByText("Abweichende belegte Zahlungszuordnung", { exact: true }).click();
  await c.getByLabel("Abweichende Zuordnung ab Monat").fill("2027-07");
  await c.getByLabel("Ziel der abweichenden Zahlung").selectOption("old");
  await c.getByLabel("Vereinbarung / synthetischer Zahlungsbeleg").fill("synthetic-route");
  await c.getByRole("button", { name: "Abweichende Zuordnung binden" }).click();
  await expect(page.getByTestId("b3-allocation-3")).toContainText("2027-07 · Alt 1.200,00 € · Neu 0,00 €");
  await expect(a.getByText(/base: 390,00 €.*new: 390,00 €/)).toBeVisible();
  await common.getByRole("button", { name: "Kind entfernen", exact: true }).click();
  for (const way of [a, b, c]) await expect(way.getByText("Personenanspruch: Offen")).toBeVisible();
  await common.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await common.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("corrected");
  await expect(a.getByText("Personenanspruch: 390,00 €")).toBeVisible();
  await expect(b.getByText("Personenanspruch: 390,00 €")).toBeVisible();
  await expect(c.getByText(/veraltet/)).toBeVisible();
  await page.getByRole("button", { name: "B1/B2 Vertrags- und Förderangaben" }).click();
  await page.getByRole("button", { name: "B1 Bestandsaufnahme" }).click();
  await page.getByLabel("Ihr eigener Jahresbeitrag in Euro").fill("1300");
  await page.getByLabel("Ihr eigener Jahresbeitrag in Euro").fill("1200");
  await page.getByRole("button", { name: "B3 Bestandsvertragsanalyse" }).click();
  await page.getByRole("button", { name: "Berateransicht", exact: true }).click();
  await expect(page.getByTestId("b3-common-funding")).toHaveCount(1);
  await common.getByText("Personenjahre, Vertragsauswahl und Zulagenbuchungen", { exact: true }).click();
  await expect(common.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)")).toHaveValue(
    "",
  );
  await a.getByText("Weg individuell untersuchen", { exact: true }).click();
  await a.getByText("Modellierte Anträge und Förderergebnis dieses Wegs", { exact: true }).click();
  await expect(a.getByText("Personenanspruch: Offen")).toBeVisible();
});
