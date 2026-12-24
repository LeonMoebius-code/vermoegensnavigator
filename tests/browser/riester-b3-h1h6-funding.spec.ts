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
  if (start && (await way.getByLabel("Neuvertrag – förderfähiger Modellkontext").count())) {
    await way.getByLabel("Neuvertrag – förderfähiger Modellkontext").selectOption("yes");
    await way.getByLabel("Neuvertrag – modellierter Zulageantrag").selectOption("yes");
    await way.getByLabel("Neuvertrag – modelliertes Antragsdatum").fill(start + "-02");
  }
  return way;
}
const bind = (a: Locator, ref: string) =>
  a.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)").fill(ref);

test("B3 H1 P01: partial actual receipt preserves 690 award and disjoint 345 planned remainder", async ({
  page,
}) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2015-01-01");
  await p.getByRole("button", { name: "Kind ergänzen", exact: true }).click();
  await p.getByLabel("Kindergeld und Zuordnung").selectOption({ label: "Diesem Elternteil zugeordnet" });
  await p.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await bind(p, "award");
  const way = await openWay(page, "4B", "2027-01");
  await expect(way.getByText("Personenanspruch: 690,00 €")).toBeVisible();
  await expect(way.getByText(/base: 390,00 €.*old: 195,00 €.*new: 195,00 €/)).toBeVisible();
  const childId = await p.getByLabel("Technische Kind-Referenz").inputValue();
  const receipt = async (
    ref: string,
    amount: string,
    month: string,
    component = "base",
    reversal?: string,
  ) => {
    await common.getByLabel("Zulagenkomponente").selectOption(component);
    if (component === "child") await common.getByLabel("Kind-Referenz Buchung").fill(childId);
    await common.getByLabel("Gutschriftmonat").fill(month);
    await common.getByLabel("Betrag in Euro", { exact: true }).fill(amount);
    await common.getByLabel("Belegkennung Gutschrift").fill(ref);
    await common
      .getByLabel("Korrektur / Rückbuchung")
      .selectOption(reversal ? { label: "Rückbuchung " + reversal } : "");
    await common.getByRole("button", { name: "Gebuchte Zulage mit Beleg binden" }).click();
  };
  await receipt("part-base", "100", "2028-01");
  await expect(way.getByText("Belegte Gutschrift · 2028-01 · old · 100,00 €")).toBeVisible();
  await expect(way.getByText("Modellgutschrift · 2028-06 · old · 95,00 €")).toBeVisible();
  await receipt("rest-base", "95", "2028-02");
  await receipt("part-child", "150", "2028-02", "child");
  await expect(way.getByText("Personenanspruch: 690,00 €")).toBeVisible();
  await expect(way.getByText("Modellgutschrift · 2028-06 · new · 195,00 €")).toBeVisible();
  await expect(way.getByText("Modellgutschrift · 2028-06 · new · 150,00 €")).toBeVisible();
  await expect(way.getByText(/Modellgutschrift.*old/)).toHaveCount(0);
  await receipt("reverse-base", "50", "2028-03", "base", "part-base");
  await expect(way.getByText("Belegte Gutschrift · 2028-03 · old · -50,00 €")).toBeVisible();
  await expect(way.getByText("Modellgutschrift · 2028-06 · old · 50,00 €")).toBeVisible();
  await way.getByLabel("Abweichender Modell-Gutschriftmonat").fill("2028-01");
  await expect(way.getByText(/Modellgutschrift.*base|Modellgutschrift.*new/)).toHaveCount(0);
  await expect(way.getByText("Personenanspruch: 690,00 €")).toBeVisible();
});

test("B3 H2: actual regime evidence survives deletion, contradictory edit and documented correction", async ({
  page,
}) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2015-01-01");
  const way = await openWay(page, "1");
  await p.getByRole("button", { name: "Regimeereignis ergänzen" }).click();
  await p.getByLabel("Datum wirksamer Erklärung / Neuabschluss").fill("2027-07-15");
  await p.getByLabel("Ereignis als Fallgrundlage angenommen (S)").check();
  await bind(p, "election-2027");
  await expect(way.getByText(/2027 · Regime new/)).toBeVisible();
  await p.getByRole("button", { name: "Konkreten synthetischen Kontobeleg an diesen Stand binden" }).click();
  await p.getByLabel("Datum wirksamer Erklärung / Neuabschluss").fill("2028-07-15");
  await bind(p, "contradictory");
  await expect(way.getByText(/2027 · Regime offen/)).toBeVisible();
  await p.getByRole("button", { name: "Entfernen", exact: true }).click();
  await bind(p, "rechecked-current");
  await expect(way.getByText(/2027 · Regime new/)).toBeVisible();
  await common.getByText("Historisch gebundene Regimeereignisse und Korrekturen", { exact: true }).click();
  await expect(common.getByText(/2027-07-15 · election-2027 · Wirksam/)).toBeVisible();
  await common
    .getByLabel("Historischen Wechsel korrigieren")
    .selectOption({ label: "2027-07-15 · election-2027" });
  await common.getByLabel("Ursprüngliches Ereignis nachweislich unwirksam").check();
  await common.getByLabel("Eigenständiger synthetischer Korrekturbeleg Regime").fill("election-ineffective");
  await common.getByRole("button", { name: "Historischen Regimebeleg korrigieren" }).click();
  await bind(p, "corrected-year");
  await expect(way.getByText(/2027 · Regime old/)).toBeVisible();
  await expect(common.getByText(/election-2027 · Historisch/)).toBeVisible();
  await expect(common.getByText(/election-ineffective · Nachweis unwirksam/)).toBeVisible();
});

test("B3 H3: disputed child omission and reappearance require explicit consistent correction", async ({
  page,
}) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2027-01-01");
  const q = await account(common, 1, "direct", "2027-01-01", "1200");
  for (const [a, ref] of [
    [p, "p"],
    [q, "q"],
  ] as const) {
    await a.getByRole("button", { name: "Kind ergänzen", exact: true }).click();
    await a.getByLabel("Technische Kind-Referenz").fill("synthetic-child");
    await a.getByLabel("Kindergeld und Zuordnung").selectOption({ label: "Diesem Elternteil zugeordnet" });
    await a.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
    await bind(a, ref);
  }
  const way = await openWay(page, "1");
  await expect(way.getByText(/child synthetic-child: Offen/)).toHaveCount(2);
  await q.getByRole("button", { name: "Kind entfernen", exact: true }).click();
  await q.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await bind(q, "q-excluded");
  await expect(way.getByText(/child synthetic-child: Offen/)).toHaveCount(1);
  await expect(way.getByText(/base: 390,00 €/)).toHaveCount(2);
  await q.getByRole("button", { name: "Kind ergänzen", exact: true }).click();
  await q.getByLabel("Technische Kind-Referenz").fill("synthetic-child");
  await q.getByLabel("Kindergeld und Zuordnung").selectOption({ label: "Anderem Elternteil zugeordnet" });
  await q.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await bind(q, "q-agreed");
  await expect(way.getByText(/child synthetic-child: Offen/)).toHaveCount(2);
  await common.getByText("Historische Kinderzuordnungskonflikte", { exact: true }).click();
  await common.getByLabel("Strittiges Kind und Jahr").selectOption({ label: "2027 · synthetic-child" });
  await common.getByLabel("Belegte endgültige Zuordnung").selectOption({ label: "Vertragsinhaber" });
  await common.getByLabel("Eigenständiger synthetischer Korrekturbeleg Kind").fill("child-resolution");
  await common.getByRole("button", { name: "Kinderkonflikt mit Beleg auflösen" }).click();
  await expect(way.getByText("Personenanspruch: 690,00 €")).toBeVisible();
  await expect(way.getByText("Personenanspruch: 390,00 €")).toBeVisible();
  await q.getByLabel("Kindergeld und Zuordnung").selectOption({ label: "Diesem Elternteil zugeordnet" });
  await q.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await bind(q, "q-conflict-again");
  await expect(way.getByText(/child synthetic-child: Offen/)).toHaveCount(2);
});

test("B3 H4: sufficient qualified old base survives child conflict and unknown bonus; insufficient stays open", async ({
  page,
}) => {
  const common = await base(page, "100");
  const p = await account(common, 0, "direct", "2015-01-01");
  await p.getByLabel(/Historische Jahresbeiträge/).fill("1100");
  const q = await account(common, 1, "direct", "2027-01-01", "1200");
  for (const a of [p, q]) {
    await a.getByRole("button", { name: "Kind ergänzen", exact: true }).click();
    await a.getByLabel("Technische Kind-Referenz").fill("same-child");
    await a.getByLabel("Kindergeld und Zuordnung").selectOption({ label: "Diesem Elternteil zugeordnet" });
    await a.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  }
  await p.getByLabel("Geburtsjahr (Altregime)").fill("2010");
  await p.getByRole("combobox", { name: "Einmalbonus", exact: true }).selectOption("");
  await p.getByText("Geprüfte Altregimegrundlage", { exact: true }).click();
  await p.getByLabel("Vorjahresbrutto in Euro").fill("30000");
  await p.getByLabel("Einkommensbasis").selectOption("simple_domestic_prior_rv_confirmed");
  await p.getByLabel("Altregelstatus").selectOption("old_protected_confirmed");
  await p.getByLabel("Altberechtigung").selectOption("direct_old_confirmed");
  await p.getByLabel("Altvertragsumfang").selectOption("single_private_eligible_confirmed");
  await p.getByLabel("Alt-Partnerkontext").selectOption("none_relevant_confirmed");
  await p.getByLabel("Beitragsgrundlage").selectOption("actual_confirmed");
  await p.getByLabel("Korrekturkontext").selectOption("none_confirmed");
  await p.getByLabel("Einzelne ausgewählte Voraussetzungen als Modellgrundlage geprüft (S)").check();
  await bind(p, "old-qualified");
  await bind(q, "new-qualified");
  const way = await openWay(page, "1");
  await expect(way.getByText(/base: 175,00 €/)).toBeVisible();
  await expect(way.getByText(/base: 390,00 €/)).toBeVisible();
  await expect(way.getByText(/child same-child: Offen/)).toHaveCount(2);
  await expect(way.getByText(/bonus: Offen/)).toBeVisible();
  await p.getByLabel(/Historische Jahresbeiträge/).fill("0");
  await bind(p, "insufficient");
  await expect(way.getByText(/base: 175,00 €/)).toHaveCount(0);
  await expect(way.getByText(/base: Offen/)).toBeVisible();
  await p.getByLabel(/Historische Jahresbeiträge/).fill("1100");
  await p.getByRole("button", { name: "Kind entfernen", exact: true }).click();
  await p.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await p.getByRole("combobox", { name: "Einmalbonus", exact: true }).selectOption("yes");
  await bind(p, "known-first-bonus");
  await expect(way.getByText(/bonus: 200,00 €/)).toBeVisible();
  await expect(way.getByText("Personenanspruch: 375,00 €")).toBeVisible();
});

test("B3 H5 P02: common 1800 effort for all three routes, actual and modeled amounts and reversal", async ({
  page,
}) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2015-01-01");
  await bind(p, "account");
  const three = await openWay(page, "3", "2027-07");
  await three.getByLabel("Übertragungsmonat").fill("2027-12");
  const fourA = await openWay(page, "4A", "2027-07");
  const fourB = await openWay(page, "4B", "2027-07");
  const pay = async (ref: string, amount: string, month: string, kind = "actual") => {
    await common.getByLabel("Grundlage Zusatz-Eigenzahlung").selectOption(kind);
    await common.getByLabel("Monat Eigenzahlung").fill(month);
    await common.getByLabel("Betrag Eigenzahlung in Euro").fill(amount);
    await common.getByLabel("Belegkennung Eigenzahlung").fill(ref);
    await common.getByRole("button", { name: "Zusätzliche Eigenzahlung erfassen" }).click();
  };
  await pay("actual-600", "600", "2027-06");
  for (const w of [three, fourA, fourB])
    await expect(w.getByText("600,00 € / 1.800,00 €", { exact: true })).toBeVisible();
  await expect(three.getByText("600,00 € / 1.200,00 €", { exact: true })).toBeVisible();
  await expect(fourB.getByText("1.200,00 € / 600,00 €", { exact: true })).toBeVisible();
  await pay("model-600", "600", "2027-12", "model");
  for (const w of [three, fourA, fourB])
    await expect(w.getByText("1.200,00 € / 2.400,00 €", { exact: true })).toBeVisible();
  await expect(fourA.getByText("600,00 € / 1.800,00 €", { exact: true })).toBeVisible();
  await common.getByLabel("Grundlage Zusatz-Eigenzahlung").selectOption("actual");
  await common.getByLabel("Eigenzahlung korrigieren").selectOption({ label: "actual-600" });
  await common.getByLabel("Monat Eigenzahlung").fill("2027-07");
  await common.getByLabel("Betrag Eigenzahlung in Euro").fill("100");
  await common.getByLabel("Belegkennung Eigenzahlung").fill("reversal-100");
  await common.getByRole("button", { name: "Zusätzliche Eigenzahlung erfassen" }).click();
  for (const w of [three, fourA, fourB])
    await expect(w.getByText("1.100,00 € / 2.300,00 €", { exact: true })).toBeVisible();
  await fourB.getByLabel("Beginn Neuvertrag").fill("2028-01");
  await expect(fourB.getByText("2.300,00 € / 0,00 €", { exact: true })).toBeVisible();
  await expect(three.getByText("500,00 € / 1.800,00 €", { exact: true })).toBeVisible();
  await pay("model-january", "100", "2028-01", "model");
  for (const w of [three, fourA, fourB])
    await expect(w.getByText("1.200,00 € / 2.400,00 €", { exact: true })).toBeVisible();
  await expect(fourB.getByText("2.350,00 € / 50,00 €", { exact: true })).toBeVisible();
});

test("B3 H6 HU05: scoped fee, duplicate depot, separate depot, zero proof and stale phase evidence", async ({
  page,
}) => {
  await base(page, "1200");
  const way = await openWay(page, "4B", "2027-01");
  const fees = way.getByText("Gesondert belegte Kostenereignisse", { exact: true });
  await fees.click();
  const add = async (
    object: string,
    amount: string,
    ref: string,
    phase = "saving",
    month = "2027-06",
    included = "no",
    complete = false,
  ) => {
    await way.getByRole("button", { name: "Belegtes Kostenereignis ergänzen" }).click();
    const row = way
      .locator(".b3-field-grid")
      .filter({ has: page.getByLabel("Gebührengegenstand (synthetische Referenz)") })
      .last();
    await row.getByLabel("Gebührengegenstand (synthetische Referenz)").fill(object);
    await row.getByLabel("Belastungsmonat").fill(month);
    await row.getByLabel("Betrag in Euro", { exact: true }).fill(amount);
    await row.getByLabel("Bereits enthalten").selectOption(included);
    await row.getByRole("combobox", { name: "Kostenphase", exact: true }).selectOption(phase);
    await row.getByLabel("Konkrete Kostenbelegkennung").fill(ref);
    if (complete) await row.getByLabel("Vollständiger Beleg dieser Kostenphase (auch bei 0 €)").check();
    await row.getByRole("button", { name: "Kostenbeleg an Vertrag und Phase binden" }).click();
    return row;
  };
  await add("depot-a", "9", "annual-a");
  await expect(way.getByText(/Separat belegte, nicht enthaltene Kosten: 9,00 €/)).toBeVisible();
  await add("depot-a", "9", "same-a");
  await expect(way.getByText(/Separat belegte, nicht enthaltene Kosten: 9,00 €/)).toBeVisible();
  await add("depot-b", "9", "annual-b");
  await expect(way.getByText(/Separat belegte, nicht enthaltene Kosten: 18,00 €/)).toBeVisible();
  const conflict = await add("depot-a", "10", "conflicting-a");
  await expect(way.getByText(/Separat belegte, nicht enthaltene Kosten: 9,00 €/)).toBeVisible();
  await expect(conflict.getByText(/O – Kostenbeleg/)).toBeVisible();
  await conflict.getByRole("button", { name: "Kostenereignis entfernen" }).click();
  await expect(way.getByText(/Separat belegte, nicht enthaltene Kosten: 18,00 €/)).toBeVisible();
  const zero = await add("payout", "0", "payout-nocharge", "payout", "2042-01", "no", false);
  await expect(zero.getByText(/O – Kostenbeleg/)).toBeVisible();
  await zero.getByLabel("Vollständiger Beleg dieser Kostenphase (auch bei 0 €)").check();
  await zero.getByRole("button", { name: "Kostenbeleg an Vertrag und Phase binden" }).click();
  await expect(zero.getByText("B – Kostenbeleg gültig")).toBeVisible();
  await add("included", "9", "annual-included", "saving", "2027-06", "yes");
  await expect(way.getByText(/Separat belegte, nicht enthaltene Kosten: 18,00 €/)).toBeVisible();
  await way.getByLabel("Beginn Neuvertrag").fill("2027-02");
  await way.getByLabel("Beginn Neuvertrag").fill("2027-01");
  await expect(way.getByText(/Separat belegte, nicht enthaltene Kosten: Offen/)).toBeVisible();
});

test("B3 H6: contract duration, R+V transfer guarantee, binding of individual old residual annuity", async ({
  page,
}) => {
  await base(page, "1200", "2031-01");
  await page.getByText("Weitere Sparjahre und Garantie", { exact: true }).click();
  await page.getByLabel("Altgarantie in Euro").fill("100000");
  await page.getByLabel("Garantietermin", { exact: true }).fill("2031-01");
  await page.getByLabel("Synthetische Belegkennung Altgarantie").fill("old-100k");
  await page.getByLabel("Individuelle Altgarantie zum konkreten Termin synthetisch belegt").check();
  const three = await openWay(page, "3", "2027-01");
  await three.getByLabel("AVD-Zielprodukt").selectOption("garantie");
  await expect(three.getByText("Für diesen Weg ausgeschlossen")).toBeVisible();
  await page.getByLabel("Geplanter Auszahlbeginn").fill("2033-01");
  // Six years removes the term exclusion, but does not confirm the entire way.
  await expect(three.getByText("Für diesen Weg ausgeschlossen")).toHaveCount(0);
  await expect(three.getByText("Voraussetzungen für diesen Weg geprüft")).toHaveCount(0);
  await three.getByLabel("AVD-Zielprodukt").selectOption("ruv-garantie-80");
  await three.getByLabel("Belegte Zielgarantie in Euro").fill("64000");
  await three.getByLabel("Wirksamer Garantietermin").fill("2033-01");
  await three.getByLabel("Synthetische Belegkennung Zielgarantie").fill("target-assumption");
  await three
    .getByLabel("Individuelle Zielgarantie und zugrunde liegende Vertragsbedingungen synthetisch belegt")
    .check();
  await three.getByText("Offene Bedingungen und Grenzen", { exact: true }).click();
  await expect(three.getByText("Wirksame Garantiebasis zum konkreten Auszahltermin offen.")).toBeVisible();
  const old = await openWay(page, "1");
  await old.getByLabel("Auszahlform Altvertrag").selectOption("plan");
  await old.getByLabel("Ende Altplan (exklusiver Folgemonat)").fill("2050-01");
  await old.getByLabel("Restverrentung des individuellen Altplans").selectOption("retained");
  await old.getByLabel("Synthetische Belegkennung Alt-Auszahlrecht").fill("plan-with-annuity");
  await old.getByLabel("Altplan / Abwahl der Restverrentung synthetisch individuell belegt").check();
  await expect(old.getByText("Restverrentung: B – vorgesehen")).toBeVisible();
  await old.getByLabel("Restverrentung des individuellen Altplans").selectOption("waived");
  await expect(old.getByText("Restverrentung: O – nicht individuell belegt")).toBeVisible();
  await old.getByLabel("Synthetische Belegkennung Alt-Auszahlrecht").fill("individual-waiver");
  await old.getByLabel("Altplan / Abwahl der Restverrentung synthetisch individuell belegt").check();
  await expect(old.getByText("Restverrentung: B – individuell abgewählt")).toBeVisible();
  await old.getByLabel("Ende Altplan (exklusiver Folgemonat)").fill("2051-01");
  await old.getByLabel("Ende Altplan (exklusiver Folgemonat)").fill("2050-01");
  await expect(old.getByText("Restverrentung: O – nicht individuell belegt")).toBeVisible();
});

async function appendContract(
  a: Locator,
  id: string,
  start: string,
  amount: string,
  kind = "altzertg",
  eligible = "yes",
) {
  await a.getByRole("button", { name: "Weiteren Vertrag ergänzen" }).click();
  const rows = a.locator(".b3-field-grid").filter({ has: a.page().getByLabel("Vertragsreferenz") });
  const c = rows.nth((await rows.count()) - 1);
  await c.getByLabel("Vertragsreferenz").fill(id);
  await c.getByLabel("Vertragsbeginn", { exact: true }).fill(start);
  await c.getByLabel("Vertragsart (§82 Abs. 5)").selectOption(kind);
  await c.getByLabel("Förderfähiger Vertragskontext").selectOption(eligible);
  await c.getByLabel(/Weitere förderfähige Jahresbeiträge/).fill(amount);
  await c.getByRole("combobox", { name: "Zulageantrag", exact: true }).selectOption("yes");
  await c.getByLabel("Antragsdatum").fill(start);
  return c;
}

test("B3 H1: redirected actual receipt covers original contract allocation, not target twice", async ({
  page,
}) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2015-01-01");
  await appendContract(p, "actual-target", "2027-01-01", "0");
  await bind(p, "actual-contracts");
  const way = await openWay(page, "4B", "2027-01");
  await way.getByLabel("Tatsächlicher Zielvertrag (falls vorhanden)").selectOption("actual-target");
  await way.getByLabel("Synthetische Belegkennung Zielvertragsidentität").fill("target-proof");
  await expect(
    way.getByText(
      /base: 390,00 €.*old: 195,00 €.*actual-target: 195,00 €|base: 390,00 €.*actual-target: 195,00 €.*old: 195,00 €/,
    ),
  ).toBeVisible();
  await common.getByLabel("Tatsächlicher Empfängervertrag").selectOption("actual-target");
  await common.getByLabel("Belegtes Datum der Empfängeränderung").fill("2027-07");
  await common.getByLabel("Eigenständiger Beleg zur Empfängeränderung").fill("redirect-proof");
  await common.getByLabel("Gutschriftmonat").fill("2028-01");
  await common.getByLabel("Betrag in Euro", { exact: true }).fill("100");
  await common.getByLabel("Belegkennung Gutschrift").fill("redirected-100");
  await common.getByRole("button", { name: "Gebuchte Zulage mit Beleg binden" }).click();
  await expect(way.getByText("Belegte Gutschrift · 2028-01 · actual-target · 100,00 €")).toBeVisible();
  await expect(way.getByText("Modellgutschrift · 2028-06 · old · 95,00 €")).toBeVisible();
  await expect(way.getByText("Modellgutschrift · 2028-06 · actual-target · 195,00 €")).toBeVisible();
  await common.getByLabel("Tatsächlicher Empfängervertrag").selectOption("old");
  await common.getByLabel("Betrag in Euro", { exact: true }).fill("95");
  await common.getByLabel("Belegkennung Gutschrift").fill("old-remainder");
  await common.getByRole("button", { name: "Gebuchte Zulage mit Beleg binden" }).click();
  await common.getByLabel("Anspruchsvertrag").selectOption("actual-target");
  await common.getByLabel("Tatsächlicher Empfängervertrag").selectOption("actual-target");
  await common.getByLabel("Betrag in Euro", { exact: true }).fill("195");
  await common.getByLabel("Belegkennung Gutschrift").fill("target-remainder");
  await common.getByRole("button", { name: "Gebuchte Zulage mit Beleg binden" }).click();
  await expect(way.getByText(/Modellgutschrift/)).toHaveCount(0);
  await expect(way.getByText("Personenanspruch: 390,00 €")).toBeVisible();
  await common.getByLabel("Anspruchsvertrag").selectOption("old");

  await common.getByLabel("Betrag in Euro", { exact: true }).fill("100");
  await common.getByLabel("Belegkennung Gutschrift").fill("redirected-100");
  await common.getByRole("button", { name: "Gebuchte Zulage mit Beleg binden" }).click();
  await expect(way.getByText(/Förderabgleich teilweise offen/)).toBeVisible();
  await expect(way.getByText("Belegte Gutschrift · 2028-01 · actual-target · 100,00 €")).toHaveCount(0);
});

test("B3 H2 S04: selected largest contributions, third contract limit survives deletion, ordinary contract not counted", async ({
  page,
}) => {
  const common = await base(page, "400");
  const p = await account(common, 0, "direct", "2015-01-01");
  const first = await appendContract(p, "first", "2027-01-01", "600");
  const second = await appendContract(p, "second", "2027-02-01", "800");
  await appendContract(p, "ordinary", "2027-02-15", "0", "ordinary", "no");
  await appendContract(p, "third", "2027-03-01", "900");
  await bind(p, "four-contracts");
  await p.getByRole("button", { name: "Konkreten synthetischen Kontobeleg an diesen Stand binden" }).click();
  const way = await openWay(page, "1");
  await expect(
    way.getByText(/ausgewählte Verträge: second, first · §82 ausgeschlossene Neuabschlüsse: 1/),
  ).toBeVisible();
  await expect(way.getByText(/base: 440,00 €.*second: 251,42 €.*first: 188,58 €/)).toBeVisible();
  await second.getByLabel("Förderfähiger Vertragskontext").selectOption("no");
  await bind(p, "second-ineligible");
  await expect(
    way.getByText(/ausgewählte Verträge: first, Alt · §82 ausgeschlossene Neuabschlüsse: 1/),
  ).toBeVisible();
  await second.getByRole("button", { name: "Vertrag entfernen" }).click();
  await bind(p, "second-deleted");
  await expect(
    way.getByText(/ausgewählte Verträge: first, Alt · §82 ausgeschlossene Neuabschlüsse: 1/),
  ).toBeVisible();
  await first.getByLabel("Vertragsart (§82 Abs. 5)").selectOption("open");
  await bind(p, "unknown-kind");
  await expect(way.getByText(/ausgewählte Verträge: Offen/)).toBeVisible();
});

test("B3 H4: lower quarter-cent and unknown partner contributions stay open without suppressing child amount", async ({
  page,
}) => {
  const common = await base(page, "120,01");
  const p = await account(common, 0, "direct", "2027-01-01");
  const q = await account(common, 1, "indirect", "2027-01-01", "120");
  await p.getByLabel("Gekoppelter Partner").selectOption("partner");
  await q
    .getByLabel(
      "Bei mittelbarer Förderung sind alle persönlichen Ehe-/Wohnsitz-/Vertragsbedingungen dieses Jahres geprüft",
    )
    .check();
  await q.getByRole("button", { name: "Kind ergänzen", exact: true }).click();
  await q.getByLabel("Kindergeld und Zuordnung").selectOption({ label: "Diesem Elternteil zugeordnet" });
  await q.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
  await bind(p, "p-lower");
  await bind(q, "q-lower");
  const way = await openWay(page, "1");
  await expect(way.getByText(/child .*: 120,01 €/)).toBeVisible();
  await expect(way.getByText(/base: Offen/)).toHaveCount(2);
  await p.getByLabel(/Historische Jahresbeiträge/).fill("");
  await bind(p, "p-open");
  await expect(way.getByText(/child .*: 120,01 €/)).toHaveCount(0);
  await expect(way.getByText(/child .*: Offen/)).toBeVisible();
});

test("B3 H3: B1 partner/year and contract focus changes preserve unresolved history, not old proof", async ({
  page,
}) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2015-01-01");
  const q = await account(common, 1, "direct", "2027-01-01", "1200");
  await p.getByRole("button", { name: "Regimeereignis ergänzen" }).click();
  await p.getByLabel("Datum wirksamer Erklärung / Neuabschluss").fill("2027-07-15");
  await p.getByLabel("Ereignis als Fallgrundlage angenommen (S)").check();
  for (const a of [p, q]) {
    await a.getByRole("button", { name: "Kind ergänzen", exact: true }).click();
    await a.getByLabel("Technische Kind-Referenz").fill("historical-child");
    await a.getByLabel("Kindergeld und Zuordnung").selectOption({ label: "Diesem Elternteil zugeordnet" });
    await a.getByLabel("Vollständiger Kinderumfang und Zuordnung nach der Jahresregel geprüft").check();
    await bind(a, "account-" + (a === p ? "p" : "q"));
    await a
      .getByRole("button", { name: "Konkreten synthetischen Kontobeleg an diesen Stand binden" })
      .click();
  }
  await page.getByRole("button", { name: "B1/B2 Vertrags- und Förderangaben" }).click();
  await page.getByRole("button", { name: "B1 Bestandsaufnahme" }).click();
  await page.getByLabel("Ist ein Ehe- oder Lebenspartner für Ihre Förderung relevant?").selectOption("yes");
  await page
    .getByLabel("Ist ein Ehe- oder Lebenspartner für Ihre Förderung relevant?")
    .selectOption("unknown");
  const year = page.getByLabel("Für welches Beitragsjahr möchten Sie die Förderung prüfen?");
  await year.selectOption("2028");
  await year.selectOption("2027");
  await page.getByRole("button", { name: "B2 Fördervergleich" }).click();
  await page.getByRole("button", { name: "Förderangaben mit Berater prüfen" }).click();
  await page.getByLabel("Neu-Szenario: vollständige Kinderzuordnung").selectOption("none_confirmed");
  await page.getByRole("button", { name: "B3 Bestandsvertragsanalyse" }).click();
  await page.getByRole("button", { name: "Berateransicht", exact: true }).click();
  await common.getByText("Personenjahre, Vertragsauswahl und Zulagenbuchungen", { exact: true }).click();
  await expect(p.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)")).toHaveValue("");
  await expect(p.getByLabel("Technische Kind-Referenz")).toHaveCount(0);
  await common.getByText("Historisch gebundene Regimeereignisse und Korrekturen", { exact: true }).click();
  await expect(common.getByText(/2027-07-15 · account-p · Wirksam/)).toBeVisible();
  await common.getByText("Historische Kinderzuordnungskonflikte", { exact: true }).click();
  await expect(common.getByText(/historical-child/).first()).toBeVisible();
  await page.getByRole("button", { name: "B1/B2 Vertrags- und Förderangaben" }).click();
  await page.getByRole("button", { name: "B1 Bestandsaufnahme" }).click();
  await page.getByLabel("Bei welchem Anbieter besteht Ihr Vertrag?").fill("Anderer synthetischer Vertrag");
  await page.getByRole("button", { name: "B3 Bestandsvertragsanalyse" }).click();
  await page.getByRole("button", { name: "Berateransicht", exact: true }).click();
  await common.getByText("Personenjahre, Vertragsauswahl und Zulagenbuchungen", { exact: true }).click();
  await expect(p).toHaveCount(0);
  await common.getByText("Historisch gebundene Regimeereignisse und Korrekturen", { exact: true }).click();
  await expect(common.getByText(/2027-07-15 · account-p · Wirksam/)).toBeVisible();
});

test("B3 H3: validated PDF reimport into populated B3 revokes dependent proof and preserves history", async ({
  page,
}) => {
  test.setTimeout(150000);
  await page.goto("./");
  await page
    .locator(".sidebar nav")
    .getByRole("button", { name: /Altersvorsorge/ })
    .click();
  await page.getByRole("button", { name: "B – Bestehende Riester-Rente prüfen" }).click();
  const pdf = page.getByText("Vertragsdaten übernehmen · Union-Gesprächsauswertung (PDF)", { exact: true });
  await pdf.click();
  const load = async (name: string) => {
    await page.getByLabel("PDF auswählen").setInputFiles("tests/browser/fixtures/riester-b3/" + name);
    await expect(page.getByRole("region", { name: "Erkannte Vertragsdaten" })).toBeVisible({
      timeout: 90000,
    });
  };
  await load("B3_Union_Struktur_Kompakt_SYNTHETISCH.pdf");
  await page
    .getByLabel("Die ausgewählten Quellenangaben gehören zum aktuell betrachteten synthetischen Vertrag.")
    .check();
  await page.getByRole("button", { name: "Ausgewählte Angaben übernehmen" }).click();
  await page.getByLabel("Wie möchten Sie Ihren eigenen Beitrag angeben?").selectOption("annual");
  await page.getByLabel("Ihr eigener Jahresbeitrag in Euro").fill("1200");
  await page.getByRole("button", { name: "B3 Bestandsvertragsanalyse" }).click();
  await page.getByLabel("Bestandswert in Euro (Modellgrundlage)").fill("24680,75");
  await page.getByLabel("Stichtag des Bestandswerts und Modellstart").fill("2027-01");
  await page.getByLabel("Zahlungsmonat des Jahresbeitrags").fill("2027-07");
  await page.getByRole("button", { name: "Berateransicht", exact: true }).click();
  const common = page.getByTestId("b3-common-funding");
  await common.getByText("Personenjahre, Vertragsauswahl und Zulagenbuchungen", { exact: true }).click();
  const p = await account(common, 0, "direct", "2012-09-01");
  await p.getByRole("button", { name: "Regimeereignis ergänzen" }).click();
  await p.getByLabel("Datum wirksamer Erklärung / Neuabschluss").fill("2027-07-15");
  await p.getByLabel("Ereignis als Fallgrundlage angenommen (S)").check();
  await bind(p, "pre-import");
  await p.getByRole("button", { name: "Konkreten synthetischen Kontobeleg an diesen Stand binden" }).click();
  await common.getByLabel("Gutschriftmonat").fill("2028-06");
  await common.getByLabel("Betrag in Euro", { exact: true }).fill("100");
  await common.getByLabel("Belegkennung Gutschrift").fill("pre-import-booking");
  await common.getByRole("button", { name: "Gebuchte Zulage mit Beleg binden" }).click();
  await page.getByRole("button", { name: "B1/B2 Vertrags- und Förderangaben" }).click();
  await page.getByRole("button", { name: "B1 Bestandsaufnahme" }).click();
  await pdf.click();
  await load("B3_Variante_SYNTHETISCH.pdf");
  await page.getByLabel("Aktueller Depotwert übernehmen", { exact: true }).check();
  await page.getByLabel("Sparrate übernehmen", { exact: true }).check();
  await page.getByLabel("Zahlungsrhythmus übernehmen", { exact: true }).check();
  await page
    .getByLabel("Die ausgewählten Quellenangaben gehören zum aktuell betrachteten synthetischen Vertrag.")
    .check();
  await page.getByRole("button", { name: "Ausgewählte Angaben übernehmen" }).click();
  await page.getByRole("button", { name: "B3 Bestandsvertragsanalyse" }).click();
  await page.getByRole("button", { name: "Berateransicht", exact: true }).click();
  await common.getByText("Personenjahre, Vertragsauswahl und Zulagenbuchungen", { exact: true }).click();
  await expect(p.getByLabel("Prüfbeleg vollständiges Förderkonto (synthetische Referenz)")).toHaveValue("");
  await expect(page.getByLabel("Bestandswert in Euro (Modellgrundlage)")).toHaveAttribute(
    "placeholder",
    "32781,29",
  );
  await common.getByText("Historisch gebundene Regimeereignisse und Korrekturen", { exact: true }).click();
  await expect(common.getByText(/2027-07-15 · pre-import · Wirksam/)).toBeVisible();
  await expect(
    common.locator("p").filter({ hasText: /Quellenkontext gebunden · pre-import-booking/ }),
  ).toBeVisible();
});

test("B3 S01: bound July 2027 switch stays new in 2028 and cannot affect 2026", async ({ page }) => {
  const common = await base(page, "1200");
  const p = await account(common, 0, "direct", "2015-01-01");
  await p.getByRole("button", { name: "Regimeereignis ergänzen" }).click();
  await p.getByLabel("Datum wirksamer Erklärung / Neuabschluss").fill("2027-07-15");
  await p.getByLabel("Ereignis als Fallgrundlage angenommen (S)").check();
  await bind(p, "july-2027");
  await p.getByRole("button", { name: "Konkreten synthetischen Kontobeleg an diesen Stand binden" }).click();
  const way = await openWay(page, "1");
  await expect(way.getByText(/2027 · Regime new/)).toBeVisible();
  await p.getByRole("button", { name: "Entfernen", exact: true }).click();
  await p.getByRole("combobox", { name: "Beitragsjahr", exact: true }).selectOption("2026");
  await expect(way.getByText(/2026 · Regime old/)).toBeVisible();
  await p.getByRole("combobox", { name: "Beitragsjahr", exact: true }).selectOption("2028");
  await expect(way.getByText(/2028 · Regime new/)).toBeVisible();
  await p.getByRole("combobox", { name: "Beitragsjahr", exact: true }).selectOption("2027");
  await expect(way.getByText(/2027 · Regime new/)).toBeVisible();
});

test("B3 S02: indirect new partner remains excluded until direct old member validly changes regime", async ({
  page,
}) => {
  const common = await base(page, "360,01");
  const p = await account(common, 0, "direct", "2015-01-01");
  const q = await account(common, 1, "indirect", "2027-01-01", "120");
  await p.getByLabel("Gekoppelter Partner").selectOption("partner");
  await q
    .getByLabel(
      "Bei mittelbarer Förderung sind alle persönlichen Ehe-/Wohnsitz-/Vertragsbedingungen dieses Jahres geprüft",
    )
    .check();
  await bind(p, "old-direct");
  await bind(q, "new-indirect");
  const way = await openWay(page, "1");
  await expect(way.getByText("Personenanspruch: 0,00 €")).toBeVisible();
  await p.getByRole("button", { name: "Regimeereignis ergänzen" }).click();
  await p.getByLabel("Datum wirksamer Erklärung / Neuabschluss").fill("2027-07-15");
  await p.getByLabel("Ereignis als Fallgrundlage angenommen (S)").check();
  await bind(p, "new-direct");
  await expect(way.getByText("Personenanspruch: 175,00 €")).toBeVisible();
  await p.getByRole("button", { name: "Konkreten synthetischen Kontobeleg an diesen Stand binden" }).click();
  await p.getByRole("button", { name: "Entfernen", exact: true }).click();
  await bind(p, "archive-kept");
  await expect(way.getByText("Personenanspruch: 175,00 €")).toBeVisible();
});

test("B3 H5: actual opening-included additional own payment remains effort but no duplicate starting cash", async ({
  page,
}) => {
  const common = await base(page, "1200", "2028-01");
  const p = await account(common, 0, "direct", "2027-01-01");
  await bind(p, "opening-account");
  const way = await openWay(page, "1");
  await common.getByLabel("Monat Eigenzahlung").fill("2027-01");
  await common.getByLabel("Betrag Eigenzahlung in Euro").fill("600");
  await common.getByLabel("Belegkennung Eigenzahlung").fill("included-600");
  await common.getByLabel("Bereits im Anfangsbestand enthalten", { exact: true }).check();
  await common.getByRole("button", { name: "Zusätzliche Eigenzahlung erfassen" }).click();
  await expect(way.getByText("600,00 € / 1.800,00 €", { exact: true })).toBeVisible();
  await expect(page.getByTestId("b3-old-1")).toHaveText("81.200,00 €");
  await page.getByLabel("Stichtag des Bestandswerts und Modellstart").fill("2027-02");
  await page.getByLabel("Stichtag des Bestandswerts und Modellstart").fill("2027-01");
  await expect(way.getByText("600,00 € / 1.800,00 €", { exact: true })).toBeVisible();
  await expect(page.getByTestId("b3-old-1")).toHaveText("Offen");
});
