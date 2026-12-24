import { test, expect, type Page, type Locator } from "@playwright/test";

async function base(page: Page, contribution = "1200", payout = "2042-01") {
  await page.goto("./");
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: /Altersvorsorge/ })
    .click();
  await page.getByRole("button", { name: "B – Bestehende Riester-Rente prüfen" }).click();
  await page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?").fill("Union Investment");
  await page.getByLabel("Wie heißt Ihr Riester-Produkt?").fill("UniProfiRente Select");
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

async function openWay(page: Page, id: string, start?: string) {
  const way = page.getByTestId("b3-way-" + id);
  await way.getByText("Weg individuell untersuchen", { exact: true }).click();
  await way.getByLabel("Netto-Modellrendite Altvertrag in %").fill("0");
  if (start) {
    await way.getByLabel("AVD-Zielprodukt").selectOption("basis");
    await way.getByLabel("Beginn Neuvertrag").fill(start);
    await way.getByLabel("Brutto-Modellrendite Neuvertrag in % (K1-Kosten separat)").fill("0");
  }
  await way.getByText("Modellierte Anträge und Förderergebnis dieses Wegs", { exact: true }).click();
  return way;
}

async function bindProof(a: Locator, ref: string) {
  await a.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill(ref);
  await a.getByRole("button", { name: "Konkreten synthetischen Kontobeleg an diesen Stand binden" }).click();
}

async function appendContract(a: Locator, id: string, start: string, amount: string, kind = "altzertg") {
  await a.getByRole("button", { name: "Weiteren Vertrag ergänzen" }).click();
  const rows = a.locator(".b3-field-grid").filter({ has: a.page().getByLabel("Vertragsreferenz") });
  const c = rows.nth((await rows.count()) - 1);
  await c.getByLabel("Vertragsreferenz").fill(id);
  await c.getByLabel("Vertragsbeginn", { exact: true }).fill(start);
  await c.getByLabel("Vertragsart (§82 Abs. 5)").selectOption(kind);
  await c.getByLabel("Förderfähiger Vertragskontext").selectOption("yes");
  await c.getByLabel(/Weitere förderfähige Jahresbeiträge/).fill(amount);
  await c.getByRole("combobox", { name: "Zulageantrag", exact: true }).selectOption("yes");
  await c.getByLabel("Antragsdatum").fill(start);
  return c;
}

test("B3 K1: archived foreign owner conflict keeps extra 600 own payment blocked after account deletion", async ({
  page,
}) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2015-01-01");
  await appendContract(p, "c-foreign", "2027-01-01", "0");
  await bindProof(p, "p-init");
  const q = await account(common, 1, "direct", "2027-01-01");
  await q.getByLabel("Vertragsreferenz").fill("c-foreign");
  await bindProof(q, "q-foreign");

  await common.getByLabel("Vertrag Eigenzahlung").selectOption("c-foreign");
  await common.getByLabel("Monat Eigenzahlung").fill("2027-02");
  await common.getByLabel("Betrag Eigenzahlung in Euro").fill("600");
  await common.getByLabel("Belegkennung Eigenzahlung").fill("extra-foreign-600");
  await common.getByRole("button", { name: "Zusätzliche Eigenzahlung erfassen" }).click();

  const w1 = await openWay(page, "1");
  const extraRow = w1.locator("div").filter({
    has: page.locator("dt", { hasText: "Zusatz-Eigenzahlungen / Gesamteigenaufwand" }),
  });
  await expect(extraRow.locator("dd")).toHaveText("Offen / Offen");
  // Remove partner account Q; archived proof for c-foreign must keep payment blocked.
  await q.getByRole("button", { name: "Förderkonto entfernen" }).click();
  await expect(extraRow.locator("dd")).toHaveText("Offen / Offen");
  await expect(page.getByTestId("b3-old-1")).toHaveText("81.200,00 €");

  // Documented ownership correction unlocks the payment lawfully.
  await common.getByText("Historische Vertragseigentümerkonflikte", { exact: true }).click();
  await common.getByLabel("Strittige Vertragsreferenz").selectOption("c-foreign");
  await common.getByLabel("Belegter tatsächlicher Vertragsinhaber").selectOption({ label: "Vertragsinhaber" });
  await common.getByLabel("Eigenständiger synthetischer Eigentümer-Korrekturbeleg").fill("own-corr-k1");
  await common.getByRole("button", { name: "Eigentümerkonflikt mit Beleg korrigieren" }).click();
  await expect(extraRow.locator("dd")).toHaveText("600,00 € / 1.800,00 €");

  // Re-adding the foreign account immediately revokes the correction.
  const q2 = await account(common, 1, "direct", "2027-01-01");
  await q2.getByLabel("Vertragsreferenz").fill("c-foreign");
  await bindProof(q2, "q-foreign-2");
  await expect(extraRow.locator("dd")).toHaveText("Offen / Offen");
});

test("B3 K2: archived foreign target contract keeps Way 3 ownership and cost proofs blocked after removal", async ({
  page,
}) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2015-01-01");
  await bindProof(p, "p-k2");
  const q = await account(common, 1, "direct", "2027-01-01");
  await q.getByLabel("Vertragsreferenz").fill("target");
  await bindProof(q, "q-target");

  const w3 = await openWay(page, "3", "2027-01");
  await w3.getByLabel("Übertragungsmonat").fill("2027-01");
  await w3.getByLabel("Tatsächlicher Übertragungswert in Euro").fill("80000");
  await w3.getByLabel("Separat belegte Abgebergebühr in Euro").fill("0");
  await w3.getByLabel("Separat belegte Empfängergebühr in Euro").fill("0");
  await w3.getByLabel("Belegtes Übertragungsdatum").fill("2027-01-03");
  await w3.getByLabel("Synthetische Referenz Abgebervertrag").fill("old");
  await w3.getByLabel("Synthetische Referenz Zielvertrag").fill("target");
  await w3.getByLabel("Übertragungsumfang").selectOption("partial");
  await w3.getByLabel("Eigenständiger synthetischer Übertragungsbeleg").fill("tr-k2-ui");
  await w3.getByLabel("Konkrete Annahme durch Zielanbieter").selectOption("yes");
  await w3.getByLabel("Synthetische Belegkennung beide Wechselgebühren").fill("tc-k2-ui");
  await w3
    .getByLabel("Vollständige Abgeber- und Empfängergebühren einschließlich Nullbetrag geprüft")
    .check();
  await w3
    .getByLabel(
      "Abgeber old und Zielvertrag gehören nach diesem konkreten Übertragsbeleg demselben Vertragsinhaber",
    )
    .check();

  await expect(w3.getByText("Übertragsidentität: Offen – keine tatsächliche Korrekturfreigabe")).toBeVisible();
  await expect(w3.getByText("Wechselgebühren: O – tatsächliche Kostenbasis offen")).toBeVisible();

  // Remove partner account and re-confirm checkboxes: archived foreign owner must STILL block!
  await q.getByRole("button", { name: "Förderkonto entfernen" }).click();
  await w3
    .getByLabel("Vollständige Abgeber- und Empfängergebühren einschließlich Nullbetrag geprüft")
    .uncheck();
  await w3
    .getByLabel("Vollständige Abgeber- und Empfängergebühren einschließlich Nullbetrag geprüft")
    .check();
  await w3
    .getByLabel(
      "Abgeber old und Zielvertrag gehören nach diesem konkreten Übertragsbeleg demselben Vertragsinhaber",
    )
    .uncheck();
  await w3
    .getByLabel(
      "Abgeber old und Zielvertrag gehören nach diesem konkreten Übertragsbeleg demselben Vertragsinhaber",
    )
    .check();
  await expect(w3.getByText("Übertragsidentität: Offen – keine tatsächliche Korrekturfreigabe")).toBeVisible();
  await expect(w3.getByText("Wechselgebühren: O – tatsächliche Kostenbasis offen")).toBeVisible();

  // Documented ownership correction unlocks Way 3 cleanly.
  await common.getByText("Historische Vertragseigentümerkonflikte", { exact: true }).click();
  await common.getByLabel("Strittige Vertragsreferenz").selectOption("target");
  await common.getByLabel("Belegter tatsächlicher Vertragsinhaber").selectOption({ label: "Vertragsinhaber" });
  await common.getByLabel("Eigenständiger synthetischer Eigentümer-Korrekturbeleg").fill("own-corr-k2");
  await common.getByRole("button", { name: "Eigentümerkonflikt mit Beleg korrigieren" }).click();
  await expect(w3.getByText("Übertragsidentität: B – Vertragsinhaber und Zuordnung bestätigt")).toBeVisible();
  await expect(w3.getByText("Wechselgebühren: B – vollständig belegt")).toBeVisible();
});

test("B3 K3: editing bound contract kind to ordinary triggers regime conflict instead of bypassing limit", async ({
  page,
}) => {
  const common = await base(page, "400");
  const p = await account(common, 0, "direct", "2015-01-01");
  const c1 = await appendContract(p, "c1", "2027-01-01", "600");
  const c2 = await appendContract(p, "c2", "2027-02-01", "800");
  await appendContract(p, "c3", "2027-03-01", "900");
  await bindProof(p, "k3-three");
  const w1 = await openWay(page, "1");
  await expect(
    w1.getByText(/ausgewählte Verträge: c2, c1 · §82 ausgeschlossene Neuabschlüsse: 1/),
  ).toBeVisible();

  // Editing c2 kind to ordinary without documented correction must create conflict, NOT grant c3!
  await c2.getByLabel("Vertragsart (§82 Abs. 5)").selectOption("ordinary");
  await expect(w1.getByText(/Wirksames personenbezogenes Förderregime: offen/)).toBeVisible();
  await expect(w1.getByText(/ausgewählte Verträge:.*c3/)).toHaveCount(0);
  await expect(w1.getByText(/279,00 €/)).toHaveCount(0);

  // Also verify single bound 2027 contract edited to ordinary shows conflict ("offen").
  const common2 = await base(page, "1200");
  const single = await account(common2, 0, "direct", "2027-01-01");
  await bindProof(single, "k3-solo");
  const w1Solo = await openWay(page, "1");
  await expect(w1Solo.getByText(/Wirksames personenbezogenes Förderregime: Neues Regime/)).toBeVisible();
  await single.getByLabel("Vertragsart (§82 Abs. 5)").selectOption("ordinary");
  await expect(w1Solo.getByText(/Wirksames personenbezogenes Förderregime: offen/)).toBeVisible();
  await expect(w1Solo.getByText(/Wirksames personenbezogenes Förderregime: Altregime/)).toHaveCount(0);
});

test("B3 K4: direct_old base grant 175 stays computed with statutorily excluded reciprocal indirect_new partner", async ({
  page,
}) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2015-01-01");
  await p.getByLabel("Gekoppelter Partner").selectOption("partner");
  await p.getByText("Geprüfte Altregimegrundlage", { exact: true }).click();
  await p.getByLabel("Vorjahresbrutto in Euro").fill("30000");
  await p.getByLabel("Maßgebliches Einkommensjahr").fill("2026");
  await p.getByLabel("Einkommensbasis").selectOption("simple_domestic_prior_rv_confirmed");
  await p.getByLabel("Altregelstatus").selectOption("old_protected_confirmed");
  await p.getByLabel("Altberechtigung").selectOption("direct_old_confirmed");
  await p.getByLabel("Altvertragsumfang").selectOption("single_private_eligible_confirmed");
  await p.getByLabel("Alt-Partnerkontext").selectOption("indirect_new_direct_old");
  await p.getByLabel("Beitragsgrundlage").selectOption("actual_confirmed");
  await p.getByLabel("Korrekturkontext").selectOption("none_confirmed");
  await p.getByLabel("Einzelne ausgewählte Voraussetzungen als Modellgrundlage geprüft (S)").check();

  const q = await account(common, 1, "indirect", "2027-01-01", "120");
  await q
    .getByLabel(
      "Bei mittelbarer Förderung sind alle persönlichen Ehe-/Wohnsitz-/Vertragsbedingungen dieses Jahres geprüft",
    )
    .check();
  await bindProof(p, "old-direct");
  await bindProof(q, "new-indirect");

  const w1 = await openWay(page, "1");
  await expect(w1.getByText(/base: 175,00 €/)).toBeVisible();
  await expect(w1.getByText("Personenanspruch: 0,00 €")).toBeVisible();

  // Unchecking partnerConditions makes direct_old partner conflict open again.
  await q
    .getByLabel(
      "Bei mittelbarer Förderung sind alle persönlichen Ehe-/Wohnsitz-/Vertragsbedingungen dieses Jahres geprüft",
    )
    .uncheck();
  await expect(w1.getByText(/base: 175,00 €/)).toHaveCount(0);
});

test("B3 K5: bind-at-confirmation revokes paidUp, bank, transfer proofs without revival and preserves negative exclusion", async ({
  page,
}) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2015-01-01");
  await appendContract(p, "target", "2027-01-01", "0");
  await bindProof(p, "k5-acct");

  // K5(a): guaranteeMonth invalidates Way 4A paidUp permanently (no revival on change back)
  // while independent Way 1 oldCostsKnown stays valid.
  const w1 = await openWay(page, "1");
  await w1.getByLabel("Belegkennung Altvertragskosten").fill("w1-old-costs");
  await w1.getByLabel("Altvertragskosten gesondert geprüft").check();
  await expect(w1.getByLabel("Altvertragskosten gesondert geprüft")).toBeChecked();

  await page.getByText("Weitere Sparjahre und Garantie", { exact: true }).click();
  await page.getByLabel("Altgarantie in Euro").fill("50000");
  await page.getByLabel("Garantietermin", { exact: true }).fill("2042-01");
  await page.getByLabel("Synthetische Belegkennung Altgarantie").fill("old-g-ref");
  await page.getByLabel("Individuelle Altgarantie zum konkreten Termin synthetisch belegt").check();

  const w4a = await openWay(page, "4A", "2027-01");
  await w4a.getByLabel("Synthetische Belegkennung Beitragsfreistellung").fill("pu-ref");
  await w4a.getByLabel("Belegte Garantie nach Freistellung in Euro").fill("45000");
  await w4a.getByLabel("Freistellungsbedingungen synthetisch individuell belegt").check();
  await expect(w4a.getByLabel("Freistellungsbedingungen synthetisch individuell belegt")).toBeChecked();

  await page.getByLabel("Garantietermin", { exact: true }).fill("2043-01");
  await page.getByLabel("Garantietermin", { exact: true }).fill("2042-01");
  await expect(w4a.getByLabel("Freistellungsbedingungen synthetisch individuell belegt")).not.toBeChecked();
  await expect(w1.getByLabel("Altvertragskosten gesondert geprüft")).toBeChecked();
  await w4a.getByLabel("Freistellungsbedingungen synthetisch individuell belegt").check();
  await expect(w4a.getByLabel("Freistellungsbedingungen synthetisch individuell belegt")).toBeChecked();

  // K5(b): changing actualTargetId or targetReference invalidates bank permanently.
  const w4b = await openWay(page, "4B", "2027-01");
  await w4b.getByLabel("Tatsächlicher Zielvertrag (falls vorhanden)").selectOption("target");
  await w4b.getByLabel("Synthetische Belegkennung Zielvertragsidentität").fill("tr-id-ref");
  await w4b.getByLabel("Belegkennung konkreter Vertriebsweg").fill("bk-4b");
  await w4b.getByLabel("Konkreter Vertriebsweg verfügbar").selectOption("yes");
  await w4b.getByLabel("Synthetische Belegkennung Zielvertragsidentität").fill("tr-id-ref-2");
  await w4b.getByLabel("Synthetische Belegkennung Zielvertragsidentität").fill("tr-id-ref");
  await expect(w4b.getByLabel("Konkreter Vertriebsweg verfügbar")).toHaveValue("");

  // K5(c): Way 3 proofs with 0 € / 0 € transfer fees, negative exclusion, acceptance, newCosts, bank.
  const w3 = await openWay(page, "3", "2027-01");
  await w3.getByLabel("Tatsächlicher Zielvertrag (falls vorhanden)").selectOption("target");
  await w3.getByLabel("Synthetische Belegkennung Zielvertragsidentität").fill("tr-id-w3");
  await w3.getByLabel("Übertragungsmonat").fill("2027-01");
  await w3.getByLabel("Tatsächlicher Übertragungswert in Euro").fill("80000");
  await w3.getByLabel("Separat belegte Abgebergebühr in Euro").fill("0");
  await w3.getByLabel("Separat belegte Empfängergebühr in Euro").fill("0");
  await w3.getByLabel("Belegtes Übertragungsdatum").fill("2027-01-03");
  await w3.getByLabel("Synthetische Referenz Abgebervertrag").fill("old");
  await w3.getByLabel("Synthetische Referenz Zielvertrag").fill("target");
  await w3.getByLabel("Übertragungsumfang").selectOption("partial");
  await w3.getByLabel("Eigenständiger synthetischer Übertragungsbeleg").fill("tr-k5c");
  await w3.getByLabel("Konkrete Annahme durch Zielanbieter").selectOption("yes");
  await w3.getByLabel("Synthetische Belegkennung beide Wechselgebühren").fill("tc-k5c");
  await w3
    .getByLabel("Vollständige Abgeber- und Empfängergebühren einschließlich Nullbetrag geprüft")
    .check();
  await w3
    .getByLabel(
      "Abgeber old und Zielvertrag gehören nach diesem konkreten Übertragsbeleg demselben Vertragsinhaber",
    )
    .check();
  await w3.getByLabel("Bestandssachverhalt zum konkreten Union-Transfer").selectOption("housing");
  await w3.getByLabel("Synthetische Referenz konkreter Ausschluss").fill("ex-housing");
  await w3.getByLabel("Einschlägigen konkreten Negativbeleg geprüft").check();
  await w3.getByLabel("Belegkennung konkreter Vertriebsweg").fill("bk-w3");
  await w3.getByLabel("Konkreter Vertriebsweg verfügbar").selectOption("yes");
  await w3.getByLabel("Synthetische Belegkennung Neuvertragskosten").fill("nc-w3");
  await w3.getByLabel("Neuvertragskosten gesondert geprüft").check();

  await expect(w3.getByText("Wechselgebühren: B – vollständig belegt")).toBeVisible();
  await expect(w3.getByText("Übertragsidentität: B – Vertragsinhaber und Zuordnung bestätigt")).toBeVisible();

  // Edit target contract in StockFundingPanel: ALL dependent proofs must become stale;
  // negative exclusion value "housing" must NOT be reset to "none"!
  const targetRow = p
    .locator(".b3-field-grid")
    .filter({ has: page.getByLabel("Vertragsreferenz") })
    .last();
  await targetRow.getByLabel("Vertragsbeginn", { exact: true }).fill("2027-02-01");
  await expect(w3.getByText("Wechselgebühren: O – tatsächliche Kostenbasis offen")).toBeVisible();
  await expect(w3.getByText("Übertragsidentität: Offen – keine tatsächliche Korrekturfreigabe")).toBeVisible();
  await expect(w3.getByLabel("Konkrete Annahme durch Zielanbieter")).toHaveValue("");
  await expect(w3.getByLabel("Konkreter Vertriebsweg verfügbar")).toHaveValue("");
  await expect(w3.getByLabel("Neuvertragskosten gesondert geprüft")).not.toBeChecked();
  await expect(w3.getByLabel("Einschlägigen konkreten Negativbeleg geprüft")).not.toBeChecked();
  await expect(w3.getByLabel("Bestandssachverhalt zum konkreten Union-Transfer")).toHaveValue("housing");
});

test("B3 K5-H1: manual contractStart blur preserves archived snapshot and revokes bound proofs", async ({
  page,
}) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2015-01-01");
  await p.getByRole("button", { name: "Regimeereignis ergänzen" }).click();
  await p.getByLabel("Datum wirksamer Erklärung / Neuabschluss").fill("2027-07-15");
  await p.getByLabel("Ereignis als Fallgrundlage angenommen (S)").check();
  await bindProof(p, "pre-blur-proof");

  await page.getByRole("button", { name: "B1/B2 Vertrags- und Förderangaben" }).click();
  await page.getByRole("button", { name: "B1 Bestandsaufnahme" }).click();
  await page.getByText("Weitere Vertragsangaben (freiwillig)", { exact: true }).click();
  const startField = page.getByLabel("Vertragsbeginn", { exact: true });
  await startField.fill("2016-01-01");
  await startField.blur();
  await startField.fill("2015-01-01");
  await startField.blur();

  await page.getByRole("button", { name: "B3 Bestandsvertragsanalyse" }).click();
  await page.getByRole("button", { name: "Berateransicht", exact: true }).click();
  await common.getByText("Personenjahre, Vertragsauswahl und Zulagenbuchungen", { exact: true }).click();
  await expect(p.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)")).toHaveValue("");
  await common.getByText("Historisch gebundene Regimeereignisse und Korrekturen", { exact: true }).click();
  await expect(common.getByText(/2027-07-15 · pre-blur-proof · Wirksam/)).toBeVisible();
});
