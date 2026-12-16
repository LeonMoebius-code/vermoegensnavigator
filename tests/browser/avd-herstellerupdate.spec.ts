import { expect, test } from "@playwright/test";
import { publicCatalog } from "../../app/domain/retirement/catalog-validation";
import type { Timeline } from "../../app/domain/retirement/premium-calendar";
import type { Cashflow } from "../../app/domain/retirement/premium-contract";
import { publishedProductCatalog } from "../../app/domain/retirement/published-product-catalog";
import { emptyCustomerPlan } from "../../app/presentation/retirement/customer-plan-adapter";
import { emptyRetirementAnswers, fundingCheck, modeledFunding } from "../../app/presentation/retirement/funding-check";
import { evaluateFinder, suggestedProducts } from "../../app/presentation/retirement/product-finder";
import { emptyProductCriteria, products } from "../../app/presentation/retirement/product-finder-data";
import { additionalTaxRelief, savingsFundingYears } from "../../app/presentation/retirement/savings-funding";
import { enterStep, retirementButton, retirementInput } from "./ap04b-ux2-helpers";

const directAnswers = { ...emptyRetirementAnswers(), year: "2027", occupationalCondition: "yes", childBenefit: "no",
  priorBonus: "no" } as const;

test("AVD-HU T01: only independently qualified taxpayers receive the one-time bonus", () => {
  for (const employment of ["self", "professional"] as const) {
    const answers = { ...directAnswers, employment };
    const check = fundingCheck(answers, "2004", "2027");
    expect(check).toMatchObject({ status: "direct", needsAdditional: false, needsBonusHistory: true });
    expect(modeledFunding(check, 60000, null)).toEqual({ base: 24000, child: 0, bonus: 20000, total: 44000 });
    expect(modeledFunding(fundingCheck({ ...answers, childBenefit: "yes", assignedChildren: "1" }, "2004", "2027"), 60000, null))
      .toEqual({ base: 24000, child: 30000, bonus: 20000, total: 74000 });
    expect(fundingCheck({ ...answers, priorBonus: "yes" }, "2004", "2027").bonusCents).toBe(0);
    expect(fundingCheck({ ...answers, priorBonus: "unknown" }, "2004", "2027").bonusCents).toBeNull();
    expect(fundingCheck({ ...answers, occupationalCondition: "no", additionalEmployment: "none", household: "no" }, "2004", "2027").status)
      .toBe("ineligible");
    expect(fundingCheck({ ...answers, occupationalCondition: "unknown" }, "2004", "2027").status).toBe("open");
    expect(fundingCheck(answers, "1960", "2027")).toMatchObject({ status: "open", needsUnder67: true });
    expect(fundingCheck({ ...answers, under67: "yes" }, "1960", "2027")).toMatchObject({ status: "direct", bonusCents: 0 });
  }
  const parallel = { ...directAnswers, employment: "minijob_exempt", additionalEmployment: "care" } as const;
  expect(fundingCheck(parallel, "2004", "2027")).toMatchObject({ status: "direct", bonusCents: 20000 });
  const indirect = { ...parallel, additionalEmployment: "none", household: "yes", partner: "new" } as const;
  expect(fundingCheck(indirect, "2004", "2027")).toMatchObject({ status: "indirect", bonusCents: 0 });
});

test("AVD-HU T02: January boundary, minimum payment, follow-up years and tax treatment", () => {
  const professional = { ...directAnswers, employment: "professional" } as const;
  const twentyFive = fundingCheck({ ...professional, birthdayAfterJanuaryFirst: "no" }, "2002", "2027");
  const younger = fundingCheck({ ...professional, birthdayAfterJanuaryFirst: "yes" }, "2002", "2027");
  expect(twentyFive.bonusCents).toBe(0);
  expect(fundingCheck(professional, "2002", "2027")).toMatchObject({ needsBonusBirthday: true, bonusCents: null });
  expect(modeledFunding(younger, 11999, null)).toEqual({ base: 0, child: 0, bonus: 0, total: 0 });
  expect(modeledFunding(younger, 12000, null)).toEqual({ base: 6000, child: 0, bonus: 20000, total: 26000 });

  const timeline: Timeline = { valuationStart: "2027-01", valuationEnd: "2028-12",
    contributions: { kind: "regular", first: "2027-01", last: "2028-12" }, finalFundingYear: null, payoutStart: null };
  const events = (firstYearCents: number): Cashflow[] => [firstYearCents, 60000].map((cents, index) => ({
    id: "payment-" + index, month: `${2027 + index}-12`, kind: "regular", cents, contractId: null,
    amountEvidence: { class: "S", source: "T02", version: "1" },
  }));
  const project = (firstYearCents: number, priorBonus: "no" | "yes") =>
    savingsFundingYears(timeline, events(firstYearCents), { ...professional, priorBonus }, "2004", "6", {}, emptyCustomerPlan().evidence);
  const years = project(60000, "no");
  expect(years.map(year => year.amounts?.bonus)).toEqual([20000, 0]);
  expect(project(11999, "no").map(year => year.amounts?.bonus)).toEqual([0, 20000]);
  expect(additionalTaxRelief(years[0], "35")).toBe(5400);
  expect(additionalTaxRelief(project(60000, "yes")[0], "35")).toBe(5400);
});

const model2071 = { start: "2027-01", payout: "2071-11", payoutAge: 67,
  birth: ["2004-11", "2004-11"], firstYearContribution: 60000, fullContributionYear: true } as const;

test("AVD-HU T03–T04: lifecycle alternatives, confirmed matches and the limit of three", () => {
  const criteria = { ...emptyProductCriteria, protection: "exclude", investment: "model", payout: "compare" } as const;
  const withLifecycle = evaluateFinder({ ...criteria, stabilization: "no" }, model2071);
  expect(suggestedProducts(withLifecycle)).toEqual(["basis", "ruv-standard", "pro"]);
  expect(withLifecycle.review.map(({ product }) => product.id)).toEqual(["ruv-individuell"]);
  expect(withLifecycle.unfit.map(({ product }) => product.id)).toEqual(["garantie", "ruv-garantie-80"]);
  expect(withLifecycle.payoutComparisonGap).toBeNull();
  const four = evaluateFinder(criteria, model2071);
  expect(four.main.map(({ product }) => product.id)).toEqual(["basis", "ruv-standard", "pro", "ruv-individuell"]);
  expect(suggestedProducts(four)).toEqual([]);
  expect(suggestedProducts(evaluateFinder({ ...criteria, payout: "annuity" }, model2071))).toEqual(["ruv-standard", "ruv-individuell"]);
  expect(suggestedProducts(evaluateFinder({ ...criteria, payout: "annuity", stabilization: "no" }, model2071))).toEqual(["ruv-standard"]);
  const missingAnnuity = evaluateFinder({ ...criteria, protection: "full" }, model2071);
  expect(suggestedProducts(missingAnnuity)).toEqual(["garantie"]);
  expect(missingAnnuity.payoutComparisonGap).toBe("annuity");
  const comparisonOnly = evaluateFinder({ ...emptyProductCriteria, payout: "compare" }, model2071);
  expect(comparisonOnly.payoutComparisonGap).toBeNull();
  expect(suggestedProducts(comparisonOnly)).toEqual([]);
});

test("AVD-HU T05–T07: calendar limits, minors at launch and incomplete payment context", () => {
  const planPreference = { ...emptyProductCriteria, payout: "payoutPlan" } as const;
  for (const [productId, before, boundary] of [
    ["basis", "2028-12", "2029-01"], ["pro", "2028-12", "2029-01"], ["garantie", "2031-12", "2032-01"],
  ] as const) {
    const check = (payout: string) => evaluateFinder(planPreference, { ...model2071, payout })
      .candidates.find(({ product }) => product.id === productId)?.fit;
    expect(check(before)).toBe("blocked");
    expect(check(boundary)).toBe("full");
  }
  const apprentice = fundingCheck({ ...directAnswers, employment: "employee" }, "2009", "2027");
  expect(modeledFunding(apprentice, 60000, null)?.total).toBe(44000);
  const minor = evaluateFinder(planPreference, { ...model2071, payout: "2076-11", birth: ["2009-11", "2009-11"] });
  expect(suggestedProducts(minor)).toEqual(["basis"]);
  expect(minor.review.map(({ product }) => product.id)).toEqual(["ruv-standard", "pro", "ruv-individuell", "garantie", "ruv-garantie-80"]);
  expect(products.find(product => product.id === "basis")?.additionalDetails)
    .toContainEqual({ label: "Eintrittsalter", value: expect.stringMatching(/Ab Geburt gemeinsam mit den gesetzlichen Vertretern/) });
  for (const firstYearContribution of [undefined, -1, 12000.2, 11999]) {
    const pending = evaluateFinder({ ...planPreference, payout: "annuity" }, { ...model2071, firstYearContribution, fullContributionYear: false });
    expect(pending.review).toHaveLength(3);
    expect(suggestedProducts(pending)).toEqual([]);
  }
});

test("AVD-HU T08–T09: current public prices, permitted details and no fictitious annuity factor", () => {
  const catalog = publishedProductCatalog.catalog;
  expect(publicCatalog(catalog, "source").ok).toBe(true);
  expect(publicCatalog(catalog, "asset").ok).toBe(true);
  expect(publicCatalog(catalog, "export").ok).toBe(false);
  expect(products.map(({ cost }) => cost?.replace(/\s/g, ""))).toEqual(
    ["0,65%·Modellwert", "0,73%·Modellwert", "1,50%·Modellwert", "1,07%·Modellwert", "1,50%·Modellwert", "1,19%·Modellwert"]);
  const current = new Set(catalog.current.map(ref => ref.hash));
  for (const r of catalog.records) if (r.kind === "tariff" && current.has(r.hash)) {
    expect(r.data.annuityFactor).toBeNull();
    expect(r.data.fundOptions).toHaveLength(0);
  }
  for (const product of products) {
    const details = product.additionalDetails ?? [];
    const planInvestment = details.find(({ label }) => label.endsWith("Anlage während Plan"))?.value;
    if (product.provider === "R+V") {
      expect(product.payoutTerm).toMatch(/85.*95/);
      expect(product.manufacturerCost).toMatch(/^Geplant ab/);
      expect(details.find(({ label }) => label.endsWith("Garantierte Monatsrate"))?.value)
        .toMatch(/Rentenfaktor je 10.000 €.*1 % Rechnungszins.*DAV 2004 R.*konkrete Faktor ist offen/);
      const early = details.find(({ label }) => label === "Vorzeitige Teilentnahme")?.value;
      const during = details.find(({ label }) => label.endsWith("Änderung der Anlage im Plan"))?.value;
      if (product.id === "ruv-standard") {
        expect(early).toMatch(/keine Teilentnahmen/);
        expect(during).toMatch(/Gewichtung der beiden vorgegebenen ETFs/);
      } else {
        expect(early).toMatch(/1.800 €.*1.000 €.*3.000 €/);
        expect(during).toMatch(/ETF-Auswahl und Gewichtung/);
      }
    } else if (product.id === "basis") {
      expect(product.manufacturerCost).toMatch(/^Ca\./);
      expect(product.payoutTerm).toMatch(/^Fest.*85/);
      expect(planInvestment).toMatch(/Aufteilung am Ende der Ansparphase bildet den Ausgangspunkt/);
      expect(planInvestment).toMatch(/keine aktive Umschichtung/);
      expect(planInvestment).toMatch(/Eigene Eingriffe.*nicht möglich/);
      expect(planInvestment).toMatch(/Gewichte können sich mit den Kursen verändern/);
    } else {
      expect(product.payoutTerm).toMatch(/85.*Obergrenze offen/);
      expect(planInvestment).toMatch(/Union kündigt eine aktive Steuerung.*in der Auszahlphase an/);
      expect(planInvestment).toMatch(/Konkrete Quoten und der Anlageablauf bleiben offen/);
    }
  }
});

test("AVD-HU T06: the January modelling default cannot establish majority at contract start", async ({ page }) => {
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: "Altersvorsorge" }).click();
  await retirementButton(page, "Neue Altersvorsorge planen").click();
  const input = (label: string) => retirementInput(page, label);
  await input("Geburtsjahr (optional)").fill("2009");
  await enterStep(page, "A2");
  const birthMonth = input("Geburtsmonat");
  await expect(birthMonth).toHaveValue("1");
  await expect(page.getByText("Januar ist als Modellwert vorbelegt.")).toBeVisible();
  await enterStep(page, "A3");
  await retirementButton(page, "Passendes Produkt finden").click();
  await input("Auszahlung").selectOption("annuity");
  await expect(page.getByText("3 zu prüfen", { exact: true })).toBeVisible();
  await expect(page.getByText("0 Produkte ausgewählt.", { exact: true })).toBeVisible();

  await enterStep(page, "A2");
  await birthMonth.selectOption("11");
  await birthMonth.selectOption("1");
  await enterStep(page, "A3");
  await expect(page.getByText("0 Produkte ausgewählt.", { exact: true })).toBeVisible();
  await enterStep(page, "A2");
  await input("Sparbeginn").fill("2027-02");
  await enterStep(page, "A3");
  await expect(page.getByText(/3 von höchstens 3 Produkten.*Automatisch vorausgewählt/)).toBeVisible();
});

test("AVD-HU T10: A1 bonus flows through A2 to live A4.1 and A3 selection leaves capital neutral", async ({ page }) => {
  await page.goto("./");
  await page.locator(".sidebar nav").getByRole("button", { name: "Altersvorsorge" }).click();
  await retirementButton(page, "Neue Altersvorsorge planen").click();
  const input = (label: string) => retirementInput(page, label);
  const history = input("Haben Sie den einmaligen Berufseinsteigerbonus bereits erhalten?");
  await input("Geburtsjahr (optional)").fill("2004");
  await input("Berufsgruppe im Beitragsjahr").selectOption("self");
  await input("Erzielen Sie Einkünfte aus Gewerbe oder selbstständiger Arbeit und geben Sie dafür eine Steuererklärung ab?").selectOption("yes");
  await expect(input("Weitere förderrelevante Situation im Beitragsjahr")).toHaveCount(0);
  await history.selectOption("no");
  await input("Gibt es im Beitragsjahr Kinder mit Kindergeld?").selectOption("no");
  await enterStep(page, "A2");
  await input("Monatsrate in Euro").fill("50");
  await retirementButton(page, "Sparmonat direkt festlegen").click();
  await input("Letzter Sparmonat").fill("2028-12");
  await expect(page.getByTestId("total-grant")).toHaveText("440,00 €");
  await enterStep(page, "A4");
  await input("Nettomodellrendite in %").fill("0");
  await expect(page.getByTestId("capital-end")).toHaveText("1.880,00 €");
  await expect(page.getByTestId("capital-grants")).toHaveText("680,00 €");

  await enterStep(page, "A3");
  await retirementButton(page, "Produkte vergleichen").click();
  await page.getByTestId("product-basis").getByRole("checkbox").check();
  await retirementButton(page, "Weiter zur Kapitalentwicklung").click();
  await expect(page.getByTestId("capital-end")).toHaveText("1.880,00 €");
  const handoff = page.locator(".avd-finder-handoff");
  await handoff.locator("summary").click();
  await expect(handoff).toContainText("Übernommen: UniVorsorge Basis");

  await enterStep(page, "A1");
  await history.selectOption("yes");
  await enterStep(page, "A2");
  await expect(page.getByTestId("total-grant")).toHaveText("240,00 €");
  await enterStep(page, "A4");
  await expect(page.getByTestId("capital-end")).toHaveText("1.680,00 €");
  await expect(page.getByTestId("capital-grants")).toHaveText("480,00 €");
});
