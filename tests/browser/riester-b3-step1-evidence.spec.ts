import { test, expect, type Page, type Locator } from "@playwright/test";
async function base(page: Page, contribution = "360,01", payout = "2042-01") {
  await page.goto("./");
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: /Altersvorsorge/ })
    .click();
  await page.getByRole("button", { name: "B – Bestehende Riester-Rente prüfen" }).click();
  await page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?").fill("Synthetischer Anbieter");
  await page.getByLabel("Wie heißt Ihr Riester-Produkt?").fill("Synthetische Riester-Rente");
  await page.getByLabel("Wie möchten Sie Ihren eigenen Beitrag angeben?").selectOption("annual");
  await page.getByLabel("Ihr eigener Jahresbeitrag in Euro").fill(contribution);
  await page.getByRole("button", { name: "B3 Bestandsvertragsanalyse" }).click();
  await page.getByLabel("Bestandswert in Euro (Modellgrundlage)").fill("80000");
  await page.getByLabel("Stichtag des Bestandswerts und Modellstart").fill("2027-01");
  await page.getByLabel("Geplanter Auszahlbeginn").fill(payout);
  await page.getByLabel("Geburtsmonat für Auszahltermin").fill("1977-01");
  await page.getByLabel("Zahlungsmonat des Jahresbeitrags").fill("2027-07");
  await page.getByRole("button", { name: "Berateransicht", exact: true }).click();
  const common = page.getByTestId("b3-common-funding");
  await common.getByText("Personenjahre, Vertragsauswahl und Zulagenbuchungen", { exact: true }).click();
  return common;
}
async function account(common: Locator, i: number, role: string, start: string, amount?: string) {
  await common.getByRole("button", { name: "Personenjahr erfassen" }).click();
  const a = common.getByTestId("b3-common-account-" + i);
  await a.getByLabel("Berechtigungsart").selectOption(role);
  await a.getByLabel("Vollständige Vertrags- und Wechselhistorie bis zum Beitragsjahr geprüft").check();
  await a.getByLabel("Vertragsbeginn", { exact: true }).fill(start);
  await a.getByLabel("Förderfähiger Vertragskontext").selectOption("yes");
  await a.getByRole("combobox", { name: "Zulageantrag", exact: true }).selectOption("yes");
  await a.getByLabel("Antragsdatum").fill("2027-02-01");
  await a.getByLabel("Modell-Gutschrift im Beitrags- oder Folgejahr").fill("2028-06");
  await a.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await a.getByRole("combobox", { name: "Einmalbonus", exact: true }).selectOption("no");
  if (amount !== undefined) await a.getByLabel(/Weitere förderfähige Jahresbeiträge/).fill(amount);
  return a;
}
test("independent productive partner cap and reciprocal linkage, no S to B", async ({ page }) => {
  const common = await base(page);
  const p = await account(common, 0, "direct", "2027-01-01");
  const q = await account(common, 1, "indirect", "2027-01-01", "120");
  await p.getByLabel("Gekoppelter Partner").selectOption("partner");
  await p.getByRole("combobox", { name: "Einmalbonus", exact: true }).selectOption("yes");
  await p.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("p-2027");
  await q
    .getByLabel(
      "Bei mittelbarer Förderung sind alle persönlichen Ehe-/Wohnsitz-/Vertragsbedingungen dieses Jahres geprüft",
    )
    .check();
  await q.getByRole("button", { name: "Kind ergänzen", exact: true }).click();
  await q.getByLabel("Kindergeld und Zuordnung").selectOption({ label: "Diesem Elternteil zugeordnet" });
  await q.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await q.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("q-2027");
  const way = page.getByTestId("b3-way-1");
  await way.getByText("Weg individuell untersuchen", { exact: true }).click();
  await way.getByText("Modellierte Anträge und Förderergebnis dieses Wegs", { exact: true }).click();
  await expect(way.getByText("Personenanspruch: 475,00 €")).toBeVisible();
  await expect(way.getByText(/base: 175,00 €.*\(S\)/)).toBeVisible();
  await q.getByLabel(/Weitere förderfähige Jahresbeiträge/).fill("119");
  await q.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("q-119");
  await expect(way.getByText("Personenanspruch: 0,00 €")).toBeVisible();
  await q.getByLabel(/Weitere förderfähige Jahresbeiträge/).fill("120");
  await q.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("q-120");
  await p.getByLabel("Gekoppelter Partner").selectOption("");
  await p.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("p-unlinked");
  await expect(way.getByText("Personenanspruch: Offen").first()).toBeVisible();
});
test("independent productive old coupled calculation and separated income qualification", async ({
  page,
}) => {
  const common = await base(page, "275");
  const p = await account(common, 0, "direct", "2015-01-01");
  const q = await account(common, 1, "indirect", "2015-01-01", "60");
  await p.getByLabel("Gekoppelter Partner").selectOption("partner");
  await q
    .getByLabel(
      "Bei mittelbarer Förderung sind alle persönlichen Ehe-/Wohnsitz-/Vertragsbedingungen dieses Jahres geprüft",
    )
    .check();
  await q.getByRole("button", { name: "Kind ergänzen", exact: true }).click();
  await q.getByLabel("Kindergeld und Zuordnung").selectOption({ label: "Diesem Elternteil zugeordnet" });
  await q.getByLabel("Geburtsjahr (Altregime)").fill("2010");
  await q.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await q.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("q-old");
  await p.getByText("Geprüfte Altregimegrundlage", { exact: true }).click();
  await p.getByLabel("Vorjahresbrutto in Euro").fill("30000");
  await p.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("p-unqualified");
  const way = page.getByTestId("b3-way-1");
  await way.getByText("Weg individuell untersuchen", { exact: true }).click();
  await way.getByText("Modellierte Anträge und Förderergebnis dieses Wegs", { exact: true }).click();
  await expect(way.getByText("Personenanspruch: Offen").first()).toBeVisible();
  await p.getByLabel("Einkommensbasis").selectOption("simple_domestic_prior_rv_confirmed");
  await p.getByLabel("Altregelstatus").selectOption("old_protected_confirmed");
  await p.getByLabel("Altberechtigung").selectOption("direct_old_confirmed");
  await p.getByLabel("Altvertragsumfang").selectOption("single_private_eligible_confirmed");
  await p.getByLabel("Alt-Partnerkontext").selectOption("indirect_included");
  await p.getByLabel("Beitragsgrundlage").selectOption("actual_confirmed");
  await p.getByLabel("Korrekturkontext").selectOption("none_confirmed");
  await p.getByLabel("Einzelne ausgewählte Voraussetzungen als Modellgrundlage geprüft (S)").check();
  await p.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("p-qualified");
  await expect(way.getByText("Personenanspruch: 87,50 €")).toBeVisible();
  await expect(way.getByText("Personenanspruch: 237,50 €")).toBeVisible();
});
test("independent productive late original receipt and reversal kept separate from opening", async ({
  page,
}) => {
  const common = await base(page, "1800", "2028-01");
  const p = await account(common, 0, "direct", "2027-01-01");
  await p.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill("p-2027");
  const way = page.getByTestId("b3-way-1");
  await way.getByText("Weg individuell untersuchen", { exact: true }).click();
  await way.getByLabel("Netto-Modellrendite Altvertrag in %").fill("0");
  await common.getByLabel("Gutschriftmonat").fill("2028-06");
  await common.getByLabel("Betrag in Euro", { exact: true }).fill("540");
  await common.getByLabel("Belegkennung Gutschrift").fill("receipt-540");
  await common.getByRole("button", { name: "Gebuchte Zulage mit Beleg binden" }).click();
  await expect(way.getByText(/Spätere Zulagengutschriften: 540,00 € · 2028-06 · old · belegt/)).toBeVisible();
  await expect(page.getByTestId("b3-old-1")).toHaveText("81.800,00 €");
  await common.getByLabel("Gutschriftmonat").fill("2028-07");
  await common.getByLabel("Betrag in Euro", { exact: true }).fill("100");
  await common.getByLabel("Belegkennung Gutschrift").fill("reverse-100");
  await common.getByLabel("Korrektur / Rückbuchung").selectOption({ label: "Rückbuchung receipt-540" });
  await common.getByRole("button", { name: "Gebuchte Zulage mit Beleg binden" }).click();
  await expect(way.getByText(/Spätere Zulagengutschriften:.*540,00 €.*100,00 €.*2028-07/)).toBeVisible();
  await expect(page.getByTestId("b3-old-1")).toHaveText("81.800,00 €");
  await page.getByLabel("Stichtag des Bestandswerts und Modellstart").fill("2027-02");
  await page.getByLabel("Stichtag des Bestandswerts und Modellstart").fill("2027-01");
  await expect(way.getByText(/Spätere Zulagengutschriften:.*540,00 €.*100,00 €.*2028-07/)).toBeVisible();
  await expect(page.getByTestId("b3-old-1")).toHaveText("81.800,00 €");
});
test("independent productive transfer evidence, concrete exclusions, six products and no assumption from market value", async ({
  page,
}) => {
  const common = await base(page, "1200");
  await page.getByRole("button", { name: "B1/B2 Vertrags- und Förderangaben" }).click();
  await page.getByRole("button", { name: "B1 Bestandsaufnahme" }).click();
  await page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?").fill("Union Investment");
  await page.getByLabel("Wie heißt Ihr Riester-Produkt?").fill("UniProfiRente Select");
  await page.getByRole("button", { name: "B3 Bestandsvertragsanalyse" }).click();
  await page.getByLabel("Bestandswert in Euro (Modellgrundlage)").fill("80000");
  await page.getByLabel("Stichtag des Bestandswerts und Modellstart").fill("2027-01");
  await page.getByLabel("Geplanter Auszahlbeginn").fill("2042-01");
  await page.getByLabel("Geburtsmonat für Auszahltermin").fill("1977-01");
  await page.getByLabel("Zahlungsmonat des Jahresbeitrags").fill("2027-07");
  await page.getByRole("button", { name: "Berateransicht", exact: true }).click();
  await common.getByText("Personenjahre, Vertragsauswahl und Zulagenbuchungen", { exact: true }).click();
  await expect(common.getByTestId("b3-common-account-0")).toHaveCount(0);
  const way = page.getByTestId("b3-way-3");
  await way.getByText("Weg individuell untersuchen", { exact: true }).click();
  await expect(way.getByLabel("AVD-Zielprodukt").locator("option")).toHaveCount(7);
  await way.getByLabel("AVD-Zielprodukt").selectOption("basis");
  await way.getByLabel("Beginn Neuvertrag").fill("2027-01");
  await way.getByLabel("Netto-Modellrendite Altvertrag in %").fill("0");
  await way.getByLabel("Brutto-Modellrendite Neuvertrag in % (K1-Kosten separat)").fill("0");
  await way.getByLabel("Übertragungsmonat").fill("2027-01");
  await expect(way.getByText("Abgang: Offen · Zugang: Offen. Kein neuer Eigenbeitrag.")).toBeVisible();
  for (const reason of ["housing", "divorce", "death"]) {
    await way.getByLabel("Bestandssachverhalt zum konkreten Union-Transfer").selectOption(reason);
    await way.getByLabel("Synthetische Referenz konkreter Ausschluss").fill("synthetic-" + reason);
    await way.getByLabel("Einschlägigen konkreten Negativbeleg geprüft").check();
    await expect(way.getByText("Für diesen Weg ausgeschlossen")).toBeVisible();
    for (const w of ["1", "2", "4A", "4B"]) await expect(page.getByTestId("b3-way-" + w)).toBeVisible();
  }
  await way.getByLabel("Bestandssachverhalt zum konkreten Union-Transfer").selectOption("open");
  await expect(way.getByText("Für diesen Weg ausgeschlossen")).toHaveCount(0);
  await page.getByText("Weitere Sparjahre und Garantie", { exact: true }).click();
  await page.getByLabel("Altgarantie in Euro").fill("100000");
  await page.getByLabel("Garantietermin", { exact: true }).fill("2042-01");
  await page.getByLabel("Synthetische Belegkennung Altgarantie").fill("alt-100k");
  await page.getByLabel("Individuelle Altgarantie zum konkreten Termin synthetisch belegt").check();
  await way.getByLabel("Tatsächlicher Übertragungswert in Euro").fill("80000");
  await expect(
    way.getByText(
      "Altgarantie laut individuellem Beleg: 100.000,00 €. Keine Übernahme als Übertragungswert.",
    ),
  ).toBeVisible();
  await way.getByLabel("Separat belegte Abgebergebühr in Euro").fill("100");
  await way.getByLabel("Separat belegte Empfängergebühr in Euro").fill("0");
  await expect(
    way.getByText("Abgang: 80.000,00 € · Zugang: 79.900,00 €. Kein neuer Eigenbeitrag."),
  ).toBeVisible();
  await way.getByLabel("Übertragungswert bereits nach beiden Wechselkosten").check();
  await expect(
    way.getByText("Abgang: 80.100,00 € · Zugang: 80.000,00 €. Kein neuer Eigenbeitrag."),
  ).toBeVisible();
  await way.getByLabel("Übertragungswert bereits nach beiden Wechselkosten").uncheck();
  await way.getByLabel("Belegtes Übertragungsdatum").fill("2027-01-03");
  await way.getByLabel("Synthetische Referenz Abgebervertrag").fill("old");
  await way.getByLabel("Synthetische Referenz Zielvertrag").fill("target");
  await way.getByLabel("Übertragungsumfang").selectOption("partial");
  await way.getByLabel("Eigenständiger synthetischer Übertragungsbeleg").fill("transfer");
  await way.getByLabel("Konkrete Annahme durch Zielanbieter").selectOption("yes");
  await way.getByLabel("Synthetische Belegkennung beide Wechselgebühren").fill("transfer-costs");
  await way
    .getByLabel("Vollständige Abgeber- und Empfängergebühren einschließlich Nullbetrag geprüft")
    .check();
  await expect(way.getByText("Wechselgebühren: B – vollständig belegt")).toBeVisible();
  await way
    .getByLabel(
      "Abgeber old und Zielvertrag gehören nach diesem konkreten Übertragsbeleg demselben Vertragsinhaber",
    )
    .check();
  await expect(
    way.getByText("Übertragsidentität: B – Vertragsinhaber und Zuordnung bestätigt"),
  ).toBeVisible();
  await way.getByText("Belegte Übertragskorrektur", { exact: true }).click();
  await way.getByLabel("Tatsächliches Korrekturdatum").fill("2027-02-01");
  await way.getByLabel("Eigenständiger synthetischer Korrekturbeleg").fill("correction");
  await way.getByLabel("Korrekturbetrag Abgang in Euro").fill("100");
  await way.getByLabel("Korrekturbetrag Zugang in Euro").fill("100");
  await way.getByRole("button", { name: "Korrektur mit konkretem Übertrag verbinden" }).click();
  await expect(way.getByText(/2027-02-01 · Rückbuchung · 100,00 € \/ 100,00 € · correction/)).toBeVisible();
  await way.getByLabel("Belegtes Übertragungsdatum").fill("2027-01-04");
  await way.getByLabel("Belegtes Übertragungsdatum").fill("2027-01-03");
  await expect(way.getByText("Abgleich der Übertragskorrektur offen.")).toBeVisible();
  await way.getByLabel("Lebenslange Leistung im Zielvertrag ist zwingend").check();
  await expect(way.getByText("Für diesen Weg ausgeschlossen")).toBeVisible();
  await way.getByLabel("AVD-Zielprodukt").selectOption("ruv-standard");
  await expect(way.getByText("Für diesen Weg ausgeschlossen")).toHaveCount(0);
  await way.getByLabel("Belegkennung konkreter Vertriebsweg").fill("bank-negative");
  await way.getByLabel("Konkreter Vertriebsweg verfügbar").selectOption("no");
  await expect(way.getByText("Für diesen Weg ausgeschlossen")).toBeVisible();
});
