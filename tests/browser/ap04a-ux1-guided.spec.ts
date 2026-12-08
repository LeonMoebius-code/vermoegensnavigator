import { test, expect, type Page } from "@playwright/test";
import { enterStep, openGrantEvidence } from "./ap04b-ux2-helpers";
import { invalidateAnswer } from "../../app/presentation/retirement/retirement-questions";
import { emptyRetirementAnswers, fundingCheck, modeledFunding, type RetirementAnswers } from "../../app/presentation/retirement/funding-check";
import { emptyCustomerPlan, customerGrant } from "../../app/presentation/retirement/customer-plan-adapter";

const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
async function entry(p: Page) { await p.goto("./"); await p.locator(".sidebar nav").getByRole("button", { name: /Altersvorsorge/ }).click(); }
async function questions(p: Page) { await entry(p); await button(p, "Neue Altersvorsorge planen").click(); }
const yearLabel = "Erstes Beitragsjahr";
const employment = (page: Page) => page.getByLabel("Berufsgruppe im Beitragsjahr", { exact: true });

for (const [job, condition, expected] of [
  ["employee", "", "direct"], ["farmer", "", "direct"], ["minijob", "", "direct"], ["care", "", "direct"],
  ["civil", "unknown", "open"], ["professional", "yes", "direct"], ["other", "", "open"], ["self", "no", "open"],
] as const) test(`A1 derives ${expected} for ${job}, independent of advisor evidence`, () => {
  const a = { ...emptyRetirementAnswers(), year: "2027", employment: job, occupationalCondition: condition };
  expect(fundingCheck(a, "1990", "2027").status).toBe(expected);
  expect(customerGrant(emptyCustomerPlan()).status).toBe("review_required");
});

test("A1 bonus uses January 1, prior receipt, legal age and the full minimum contribution", () => {
  const a = { ...emptyRetirementAnswers(), year: "2027", employment: "employee", childBenefit: "no", priorBonus: "no" } as const;
  const check = fundingCheck(a, "2002", "2027");
  expect(check.bonusCents).toBeNull();
  expect(fundingCheck({ ...a, birthdayAfterJanuaryFirst: "no" }, "2002", "2027").bonusCents).toBe(0);
  const eligible = fundingCheck({ ...a, birthdayAfterJanuaryFirst: "yes" }, "2002", "2027");
  expect(modeledFunding(eligible, 11999, null)).toEqual({ base: 0, child: 0, bonus: 0, total: 0 });
  expect(modeledFunding(eligible, 12000, null)).toEqual({ base: 6000, child: 0, bonus: 20000, total: 26000 });
  expect(modeledFunding(eligible, 12001, null)).toEqual({ base: null, child: 0, bonus: 20000, total: null });
  expect(modeledFunding(eligible, 684001, null)).toBeNull();
  expect(fundingCheck({ ...a, priorBonus: "yes" }, "2004", "2027").bonusCents).toBe(0);
  const foreign = { ...a, employment: "foreign", occupationalCondition: "yes", additionalEmployment: "none", household: "no" } as const;
  expect(fundingCheck(foreign, "1980", "2027").status).toBe("ineligible");
  expect(fundingCheck({ ...foreign, year: "2028" }, "1980", "2028").status).toBe("direct");
  const self = { ...a, employment: "self", occupationalCondition: "yes", additionalEmployment: "none" } as const;
  expect(fundingCheck(self, "2004", "2027").bonusCents).toBe(20000);
  expect(fundingCheck(self, "1960", "2027").status).toBe("open");
  expect(fundingCheck({ ...self, under67: "yes" }, "1960", "2027").status).toBe("direct");
  expect(fundingCheck(self, "1959", "2027").needsHousehold).toBe(true);
});

test("A1 combines a failed civil basis with an independent insured activity and computes the bonus once", () => {
  const civil = { ...emptyRetirementAnswers(), year: "2027", employment: "civil", occupationalCondition: "no",
    childBenefit: "no", priorBonus: "no", household: "yes", partner: "new" } as const;
  expect(fundingCheck(civil, "2004", "2027")).toMatchObject({ status: "open", needsHousehold: false });
  expect(fundingCheck({ ...civil, additionalEmployment: "none" }, "2004", "2027").status).toBe("indirect");
  const insured = { ...civil, additionalEmployment: "care" } as const;
  expect(fundingCheck(insured, "2004", "2027")).toMatchObject({ status: "direct", needsHousehold: false });
  const both = fundingCheck({ ...insured, occupationalCondition: "yes" }, "2004", "2027");
  expect(both).toMatchObject({ status: "direct", needsAdditional: false, bonusCents: 20000 });
  expect(modeledFunding(both, 12000, 36000)).toEqual({ base: 6000, child: 0, bonus: 20000, total: 26000 });
});

test("A1 keeps conditional parallel grounds open and uses a qualifying insured basis for the young self-employed", () => {
  const exempt = { ...emptyRetirementAnswers(), year: "2027", employment: "minijob_exempt",
    additionalEmployment: "civil", household: "no" } as const;
  expect(fundingCheck(exempt, "1985", "2027").status).toBe("open");
  expect(fundingCheck({ ...exempt, additionalCondition: "no" }, "1985", "2027").status).toBe("ineligible");
  expect(fundingCheck({ ...exempt, additionalCondition: "yes" }, "1985", "2027").status).toBe("direct");
  const self = { ...emptyRetirementAnswers(), year: "2027", employment: "self", occupationalCondition: "yes", priorBonus: "no" } as const;
  expect(fundingCheck({ ...self, occupationalCondition: "unknown" }, "2004", "2027")).toMatchObject({
    status: "open", needsAdditional: true, needsBonusHistory: false,
  });
  expect(fundingCheck({ ...self, occupationalCondition: "no", additionalEmployment: "none" }, "2004", "2027").bonusCents).toBe(0);
  expect(fundingCheck({ ...self, occupationalCondition: "no", additionalEmployment: "employee" }, "2004", "2027").bonusCents).toBe(20000);
  expect(fundingCheck(self, "2004", "2027")).toMatchObject({ status: "direct", needsAdditional: false, bonusCents: 20000 });
  expect(fundingCheck(self, "1985", "2027")).toMatchObject({ needsAdditional: false, bonusCents: 0 });
});

for (const key of Object.keys(emptyRetirementAnswers()) as (keyof RetirementAnswers)[]) test(`UX1 invalidation ${key}: revoke only documented dependent evidence`, () => {
  const p = emptyCustomerPlan();
  p.evidence = { ...p.evidence, entitlement: "direct_confirmed", regime: "new_confirmed", contract: "single_eligible_confirmed", childrenStatus: "assigned_confirmed",
    children: [{ id: "synthetic-child", status: "eligible_assigned_confirmed" }], contributionConfirmed: true };
  p.capital = { ...p.capital, costConfirmed: true, referenceCostConfirmed: true, grantConfirmed: true };
  p.funding = "checked"; p.children = "yes";
  expect(customerGrant(p).status).toBe("calculated");
  const original = JSON.stringify(p), next = invalidateAnswer(p, key);
  expect(JSON.stringify(p)).toBe(original); expect(next.capital).toEqual(p.capital);
  if (key === "priorBonus" || key === "birthdayAfterJanuaryFirst") {
    expect(next).toBe(p);
    return;
  }
  expect(customerGrant(next).status).toBe("review_required");
  if (key === "otherContract") { expect(next.evidence.regime).toBe("unconfirmed"); expect(next.evidence.contract).toBe("unconfirmed"); expect(next.evidence.entitlement).toBe("direct_confirmed"); }
  else if ((key === "childBenefit" || key === "assignedChildren")) { expect(next.evidence.childrenStatus).toBe("unconfirmed"); expect(next.evidence.contributionConfirmed).toBe(true); expect(next.evidence.entitlement).toBe("direct_confirmed"); }
  else expect(next.evidence.entitlement).toBe("unconfirmed");
  if (["year", "household", "partner", "otherContract", "childBenefit", "assignedChildren"].includes(key)) expect(next.evidence.children[0].status).toBe("assignment_unconfirmed");
  else expect(next.evidence.children[0].status).toBe("eligible_assigned_confirmed");
});

test("UX1 S1: no selected route, guest details, bounded example, B-specific orientation", async ({ page }) => {
  await entry(page);
  await expect(button(page, "Neue Altersvorsorge planen")).toBeVisible();
  await expect(button(page, "B – Bestehende Riester-Rente prüfen")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.getByText("Was ist ein Altersvorsorgedepot?", { exact: true }).click();
  await page.getByText("Mehr erfahren", { exact: true }).click();
  await expect(page.getByText(/Beim neuen Altersvorsorgedepot sieht Union Investment einen Fondsauszahlplan vor/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Das Altersvorsorgedepot verstehen" })).toContainText("540 € im Vertrag");
  await expect(page.getByRole("region", { name: "Das Altersvorsorgedepot verstehen" })).toContainText("840 € im Vertrag");
  await button(page, "B – Bestehende Riester-Rente prüfen").click();
  await expect(page.getByRole("region", { name: "Orientierung zum bestehenden Riester-Vertrag" })).toContainText("tatsächlicher Übertragungswert");
  await page.getByText("Mehr erfahren", { exact: true }).click();
  await expect(page.getByText(/Bei Ihrem bestehenden Riester-Vertrag prüfen wir Garantie, Auszahltermin/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Das Altersvorsorgedepot verstehen" })).toHaveCount(0);
  await expect(page.getByTestId("old-result")).toHaveCount(0);
});

test("A1 neutral model and A/B route retain answers without creating persisted evidence", async ({ page }) => {
  await questions(page);
  const before = await page.evaluate(() => JSON.stringify({ local: localStorage, session: sessionStorage }));
  await page.getByLabel(yearLabel, { exact: true }).fill("2028");
  await employment(page).selectOption("none");
  await page.getByLabel(/Leben Sie in einer Ehe/).selectOption("yes");
  const partner = page.getByLabel(/Ist Ihre Partnerin oder Ihr Partner unmittelbar/);
  await partner.selectOption("new");
  await page.getByLabel(/Weiteren Vertrag im selben Jahr/).check();
  await button(page, "Riester-Bestand prüfen").click();
  await expect(page.getByTestId("old-result")).toHaveCount(0);
  await button(page, "A/B-Auswahl").click();
  await button(page, "Neue Altersvorsorge planen").click();
  await expect(partner).toHaveValue("new");
  await expect(page.getByLabel(yearLabel, { exact: true })).toHaveValue("2028");
  await button(page, "Weiter zur Beitragsplanung").click();
  await expect(page.getByTestId("funding-from-a1")).toContainText("Die Zulagenzuordnung bei mehreren Verträgen ist offen.");
  await enterStep(page, "A4");
  await page.getByRole("checkbox", { name: "Renditespanne von ±3 Prozentpunkten", exact: true }).check();
  await expect(page.getByRole("figure", { name: "Kapitalverlauf", exact: true }).getByRole("listitem").locator("span"))
    .toHaveText(["Hauptszenario · 6 %", "3 %", "9 %"]);
  await expect(page.getByText(/^Berechenbares Kapital ·/)).toBeVisible();
  await expect(page.getByTestId("capital-grants")).toHaveText("0,00 €");
  await enterStep(page, "A1");
  expect(await page.evaluate(() => JSON.stringify({ local: localStorage, session: sessionStorage }))).toBe(before);
  page.once("dialog", d => d.dismiss());
  await button(page, "Neue Berechnung starten").click();
  await expect(page.getByLabel(yearLabel, { exact: true })).toHaveValue("2028");
  page.once("dialog", d => d.accept());
  await button(page, "Neue Berechnung starten").click();
  await button(page, "Neue Altersvorsorge planen").click();
  await expect(page.getByLabel(yearLabel, { exact: true })).toHaveValue("2027");
  await expect(employment(page)).toHaveValue("");
});

test("UX1 correction of a previously confirmed personal case blocks stale grant immediately", async ({ page }) => {
  await questions(page); await employment(page).selectOption("employee");
  await button(page, "Weiter zur Beitragsplanung").click();
  await openGrantEvidence(page);
  await page.getByLabel("Wurde Ihre Förderberechtigung bereits geklärt?", { exact: true }).selectOption("checked");
  await page.getByLabel("Gibt es Kinder, für die eine Kinderzulage infrage kommt?", { exact: true }).selectOption("no");
  for (const [label, value] of [["Geprüfte unmittelbare Berechtigung", "direct_confirmed"], ["Geprüfte Förderregelung", "new_confirmed"], ["Geprüfte Vertragszuordnung", "single_eligible_confirmed"]]) await page.getByLabel(label, { exact: true }).selectOption(value);
  await page.getByLabel("Für Person und Jahr geprüft: keine einzubeziehenden Kinder", { exact: true }).check();
  await page.getByLabel("Den geplanten Jahres-Eigenbeitrag für Person, Vertrag und Jahr fachlich als förderfähig geprüft", { exact: true }).check();
  await expect(page.getByTestId("customer-base-grant")).toHaveText("390,00 €");
  await page.getByLabel("Geprüfte Förderregelung", { exact: true }).selectOption("old");
  await page.getByLabel("Geprüfte Förderregelung", { exact: true }).selectOption("new_confirmed");
  await expect(page.getByTestId("customer-base-grant")).toHaveCount(0);
  await expect(page.getByLabel("Für Person und Jahr geprüft: keine einzubeziehenden Kinder", { exact: true })).not.toBeChecked();
  await expect(page.getByLabel("Den geplanten Jahres-Eigenbeitrag für Person, Vertrag und Jahr fachlich als förderfähig geprüft", { exact: true })).not.toBeChecked();
  await page.getByLabel("Für Person und Jahr geprüft: keine einzubeziehenden Kinder", { exact: true }).check();
  await page.getByLabel("Den geplanten Jahres-Eigenbeitrag für Person, Vertrag und Jahr fachlich als förderfähig geprüft", { exact: true }).check();
  await expect(page.getByTestId("customer-base-grant")).toHaveText("390,00 €");
  await enterStep(page, "A1");
  await button(page, "Weiter zur Beitragsplanung").click();
  await expect(page.getByTestId("customer-base-grant")).toHaveText("390,00 €");
  await enterStep(page, "A1");
  await employment(page).selectOption("self");
  await expect(page.getByTestId("funding-orientation")).toHaveText("Ihre Zulagenberechtigung ist noch offen");
  await button(page, "Weiter zur Beitragsplanung").click();
  await expect(page.getByTestId("customer-base-grant")).toHaveCount(0);
  await openGrantEvidence(page);
  await expect(page.getByLabel("Geprüfte unmittelbare Berechtigung", { exact: true })).toHaveValue("unconfirmed");
  await expect(page.getByLabel("Geprüfte Vertragszuordnung", { exact: true })).toHaveValue("single_eligible_confirmed");
  await expect(page.getByLabel("Den geplanten Jahres-Eigenbeitrag für Person, Vertrag und Jahr fachlich als förderfähig geprüft", { exact: true })).not.toBeChecked();
});
