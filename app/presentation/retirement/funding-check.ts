import { directGrantAmounts } from "../../domain/retirement/direct-grant";
import { directContributionThresholds, newContractContributionLimits } from "../../domain/retirement/direct-grant-rules";
import type { DirectGrantRuleId } from "../../domain/retirement/direct-grant-contract";

type Answer = "" | "yes" | "no" | "unknown";
type Employment = "" | "employee" | "civil" | "self_mandatory" | "self" | "professional" | "farmer"
  | "minijob" | "minijob_exempt" | "care" | "care_pending" | "interruption" | "disability" | "foreign" | "none" | "other";
export interface RetirementAnswers {
  year: string;
  employment: Employment;
  occupationalCondition: Answer;
  under67: Answer;
  additionalEmployment: Employment;
  additionalCondition: Answer;
  additionalUnder67: Answer;
  household: Answer;
  partner: "" | "new" | "old" | "none" | "unknown";
  partnerContribution: string;
  childBenefit: Answer;
  assignedChildren: string;
  priorBonus: Answer;
  birthdayAfterJanuaryFirst: Answer;
  otherContract: boolean;
}

export const emptyRetirementAnswers = (): RetirementAnswers => ({
  year: "", employment: "", occupationalCondition: "", under67: "",
  additionalEmployment: "", additionalCondition: "", additionalUnder67: "", household: "", partner: "",
  partnerContribution: "", childBenefit: "", assignedChildren: "", priorBonus: "", birthdayAfterJanuaryFirst: "",
  otherContract: false,
});

const titles = {
  direct: "Sie sind unmittelbar zulagenberechtigt",
  indirect: "Sie sind mittelbar zulagenberechtigt",
  ineligible: "Sie sind nicht zulagenberechtigt",
  open: "Ihre Zulagenberechtigung ist noch offen",
};

export const occupationalQuestions = {
  civil: "Liegt die Einwilligung zur Datenübermittlung bei Ihrer Besoldungsstelle vor?",
  self: "Erzielen Sie Einkünfte aus Gewerbe oder selbstständiger Arbeit und geben Sie dafür eine Steuererklärung ab?",
  professional: "Zahlen Sie als angestelltes Pflichtmitglied Beiträge ans Versorgungswerk und liegt dort Ihre Einwilligung zur Datenübermittlung vor?",
  care_pending: "Beantragen oder übertragen Sie die Kinderzulage für ein Kind, dessen Erziehungszeiten noch nicht anerkannt sind?",
  interruption: "Folgt die anerkannte Anrechnungszeit wegen Arbeitslosigkeit oder Ausbildung unmittelbar auf eine zulageberechtigte Tätigkeit?",
  disability: "Beziehen Sie eine volle Erwerbsminderungs- oder Erwerbsunfähigkeitsrente beziehungsweise eine Dienstunfähigkeitsversorgung aus einem begünstigten deutschen System und waren Sie direkt davor zulageberechtigt?",
  foreign: "Sind Sie in Deutschland unbeschränkt steuerpflichtig und im Ausland gesetzlich pflichtversichert, vergleichbar mit der deutschen Renten- oder landwirtschaftlichen Alterssicherung?",
} as const;

export function occupationalQuestion(employment: Employment, year: string) {
  if (employment === "foreign" && year === "2027") return undefined;
  return employment in occupationalQuestions ? occupationalQuestions[employment as keyof typeof occupationalQuestions] : undefined;
}

const noEntryBonus = (employment: Employment) => employment === "self" || employment === "professional";
const requiresUnder67 = (employment: Employment) => noEntryBonus(employment) || employment === "disability";

function directEntitlement(employment: Employment, condition: Answer, under67: Answer, year: string, ageDifference: number): boolean | null {
  switch (employment) {
    case "employee":
    case "self_mandatory":
    case "farmer":
    case "minijob":
    case "care":
      return true;
    case "minijob_exempt":
    case "none":
      return false;
    case "":
    case "other":
      return null;
  }
  if (employment === "foreign" && year === "2027") return false;
  if (condition === "no") return false;
  if (condition !== "yes") return null;
  if (!requiresUnder67(employment)) return true;
  if (ageDifference < 67) return true;
  if (ageDifference > 67) return false;
  return under67 === "yes" ? true : under67 === "no" ? false : null;
}

function assignedChildren(a: RetirementAnswers) {
  if (a.childBenefit === "no") return 0;
  if (a.childBenefit !== "yes" || !/^\d{1,2}$/.test(a.assignedChildren)) return null;
  return Number(a.assignedChildren);
}

export function fundingCheck(a: RetirementAnswers, birthYear: string, startYear: string, ruleYear = a.year) {
  const ageDifference = /^\d{4}$/.test(birthYear) && birthYear >= "0100" && birthYear <= a.year
    ? Number(a.year) - Number(birthYear) : NaN;
  const rule = a.year === startYear && (ruleYear === "2027" || ruleYear === "2028")
    ? `estg-${ruleYear}-v1` as DirectGrantRuleId : null;
  const primary = rule ? directEntitlement(a.employment, a.occupationalCondition, a.under67, ruleYear, ageDifference) : null;
  const bonusAge = ageDifference < 25 || ageDifference === 25 && a.birthdayAfterJanuaryFirst === "yes" ? true
    : ageDifference > 25 || ageDifference === 25 && a.birthdayAfterJanuaryFirst === "no" ? false : null;
  const secondaryEmployment = a.additionalEmployment === a.employment ? "" : a.additionalEmployment;
  // A second basis matters if the first is insufficient, or if it could confer a bonus on a direct path that excludes it.
  const needsAdditional = Boolean(rule && a.employment && a.employment !== "none" && (
    primary === false || primary === true && noEntryBonus(a.employment) && bonusAge !== false && a.priorBonus !== "yes"
    || primary === null && (a.employment === "other" || a.occupationalCondition === "unknown" || a.under67 === "unknown"
      || Boolean(secondaryEmployment && secondaryEmployment !== "none"))
  ));
  const secondary = needsAdditional
    ? directEntitlement(secondaryEmployment, a.additionalCondition, a.additionalUnder67, ruleYear, ageDifference) : false;
  const needsHousehold = primary === false && secondary === false;
  const needsPartner = needsHousehold && a.household === "yes";
  const status = primary === true || secondary === true ? "direct"
    : needsHousehold && (a.household === "no" || needsPartner && (a.partner === "none" || a.partner === "old")) ? "ineligible"
    : needsPartner && a.partner === "new" ? "indirect" : "open";
  const eligible = status === "direct" || status === "indirect";
  const childCount = eligible ? assignedChildren(a) : null;
  const bonusAllowed = primary === true && !noEntryBonus(a.employment) || secondary === true && !noEntryBonus(secondaryEmployment);
  const bonusBasisOpen = primary === null && !noEntryBonus(a.employment) || secondary === null && !noEntryBonus(secondaryEmployment);
  const bonusCents = status !== "direct" || bonusAge === false || a.priorBonus === "yes" || !bonusAllowed && !bonusBasisOpen ? 0
    : bonusAllowed && bonusAge && a.priorBonus === "no" ? 20000 : null;
  const needsBirthYear = Number.isNaN(ageDifference) && (
    requiresUnder67(a.employment) && a.occupationalCondition === "yes"
    || needsAdditional && requiresUnder67(secondaryEmployment) && a.additionalCondition === "yes"
  );
  const message = !/^\d{4}$/.test(a.year) || a.year < "0100" ? "Geben Sie das erste Beitragsjahr ein."
    : a.year < "2027" ? "Die Förderung des neuen Altersvorsorgedepots beginnt 2027."
    : a.year !== startYear ? "Das Beitragsjahr muss mit dem Beginn des Sparplans übereinstimmen."
    : !rule ? "Für dieses Beitragsjahr ist keine Förderberechnung hinterlegt."
    : !a.employment ? "Wählen Sie Ihre Berufsgruppe für das Beitragsjahr."
    : status === "direct" ? null
    : status === "indirect" ? "Die Zulage richtet sich nach dem Beitrag Ihrer Partnerin oder Ihres Partners. Sie selbst zahlen mindestens 120 € im Beitragsjahr in Ihr neues Depot ein."
    : status === "ineligible" ? (a.partner === "old" && needsPartner
      ? "Ein unveränderter Riester-Bestandsvertrag Ihrer Partnerin oder Ihres Partners ermöglicht keine mittelbare Zulage für Ihr neues Depot."
      : a.employment === "foreign" && a.year === "2027" ? "Eine ausländische Pflichtversicherung allein eröffnet erst ab 2028 unmittelbare Förderung für ein neues Depot."
      : "Für das neue Depot ergibt sich aus Ihrer Situation keine Zulage.")
    : a.employment === "other" ? "Wählen Sie die passende Versicherungs- oder Erwerbssituation, sobald sie feststeht."
    : needsBirthYear
      ? "Ergänzen Sie Ihr Geburtsjahr. Für diese Berufsgruppe gilt eine Altersgrenze."
      : "Ergänzen Sie die Angaben unter Ihrer Berufsgruppe.";
  return {
    year: Number(a.year), rule, status, title: titles[status], message, eligible, childCount, bonusCents, needsHousehold, needsPartner,
    needsBonusBirthday: bonusAllowed && ageDifference === 25 && a.priorBonus !== "yes",
    needsBonusHistory: bonusAllowed && bonusAge === true,
    needsAdditional,
    needsAdditionalUnder67: needsAdditional && requiresUnder67(secondaryEmployment) && a.additionalCondition === "yes" && ageDifference === 67,
    needsUnder67: requiresUnder67(a.employment) && a.occupationalCondition === "yes" && ageDifference === 67,
    otherContract: a.otherContract,
  };
}

export type FundingCheck = ReturnType<typeof fundingCheck>;

export function modeledFunding(check: FundingCheck, ownCents: number, partnerCents: number | null) {
  if (check.status === "ineligible") return { base: 0, child: 0, bonus: 0, total: 0 };
  if (!check.rule || !check.eligible || check.otherContract || ownCents > newContractContributionLimits[check.rule]) return null;
  const { minimum, fullChild } = directContributionThresholds;
  if (ownCents < minimum) return { base: 0, child: 0, bonus: 0, total: 0 };
  const indirect = check.status === "indirect";
  const basis = indirect ? partnerCents : ownCents;
  // The indirect grant uses subsidized partner contributions. Below the
  // partner's own legal minimum there are no subsidized contributions.
  const amounts = basis === null ? null : directGrantAmounts(basis, []);
  const base = !amounts ? null : amounts.numerator === undefined ? Math.min(amounts.baseGrantCents, indirect ? 17500 : 54000)
    : indirect && amounts.numerator >= 17500 * 4 ? 17500 : null;
  const child = check.childCount === 0 ? 0 : basis === null || check.childCount === null ? null
    : (basis < minimum ? 0 : Math.min(basis, fullChild)) * check.childCount;
  const bonus = check.bonusCents;
  const total = base === null || child === null || bonus === null ? null : base + child + bonus;
  return { base, child, bonus, total };
}
