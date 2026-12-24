import { jsonHash } from "../case/recovery-hash";
import { copyAvd, description, id, integer, list, nullable, oneOf, requireAvd, shape, type Rule } from "./avd-data";
import { directGrantAmounts } from "./direct-grant";
import { stockOldComponents } from "./riester-stock-old";
import { calculateOldRiesterGrant } from "./old-riester-grant";
import { oldRiesterRuleContext } from "./old-riester-grant-rules";
import { directGrantRuleContext } from "./direct-grant-rules";
import { childYearKey, claimId, type Claim, type ClaimKey, type ClaimPart } from "./premium-funding";
import { unorderedFundingFacts } from "./premium-funding-identity";
import { open, type Evidence, type Open } from "./premium-contract";

const money = integer(0, Number.MAX_SAFE_INTEGER);
const year = integer(100, 9999);
export const grantEvidence = shape({ class: oneOf("B", "S"), source: description, version: id });
function fact<T>(value: Rule<T>) { return shape({ value, evidence: grantEvidence }); }

const contract = shape({ id, ownCents: money, eligibility: grantEvidence });
const child = shape({ id, benefit: nullable(fact(oneOf("yes", "no"))),
  assignedPerson: nullable(fact(id)), supersedesPerson: nullable(id) });
const bonus = shape({ beforeAgeLimit: nullable(fact(oneOf("yes", "no"))),
  priorReceipt: nullable(fact(oneOf("paid", "not_paid"))) });
const component = oneOf("base", "child", "bonus");
const allocationFields = { component, childId: nullable(id), contractId: id, cents: money, evidence: grantEvidence };
const wholeAllocation = shape(allocationFields);
const distinctAllocation = shape({ ...allocationFields, part: id });
const allocation = (input: unknown, at: string) => input && typeof input === "object" && Object.hasOwn(input, "part")
  ? distinctAllocation(input, at) : wholeAllocation(input, at);
export const allocationPartId = (claim: string, contract: string, part?: string) =>
  jsonHash(part ? [claim, contract, part] : [claim, contract]);
const person = shape({ personId: id, year, ruleVersion: oneOf("estg-2027-v1", "estg-2028-v1",
    "alt-2026-checked-20261028", "alt-bestand-2027-checked-20261028", "alt-bestand-2028-checked-20261028"),
  situation: nullable(fact(oneOf("direct_new", "direct_old", "indirect", "ineligible"))),
  oldRiester: (input: unknown) => input,
  partnerPersonId: nullable(id),
  partnerReview: nullable(fact(oneOf("old_direct_new_indirect_excluded", "requires_individual_review"))),
  contractScope: nullable(grantEvidence), contracts: list(contract, 10), childScope: nullable(grantEvidence),
  children: list(child, 25), bonus, allocations: list(allocation, 54) });
export const personYearList = list(person, 100);
export type PersonYearInput = ReturnType<typeof person>;
type GrantFact = ReturnType<typeof grantEvidence>;
type Component = ReturnType<typeof component>;

function combine(rules: string, values: readonly GrantFact[]): GrantFact {
  return { class: values.some(item => item.class === "S") ? "S" : "B", source: rules, version: jsonHash(values) };
}

function oldRiesterBasis(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const record = input as Record<string, unknown>;
  return { ...record,
    ...(Array.isArray(record.children) ? { children: unorderedFundingFacts(record.children) } : {}),
    ...(Array.isArray(record.pendingEvidence) ? { pendingEvidence: unorderedFundingFacts(record.pendingEvidence) } : {}) };
}

function personYearBasis(person: PersonYearInput, normalizeOldRiester: boolean) {
  return { ...person, oldRiester: normalizeOldRiester ? oldRiesterBasis(person.oldRiester) : person.oldRiester,
    contracts: unorderedFundingFacts(person.contracts, contract => contract.id),
    children: unorderedFundingFacts(person.children, child => child.id), allocations: unorderedFundingFacts(person.allocations) };
}

export function calculatePersonalFunding(input: unknown, legacyIdentity: boolean | "n6" = false, statutorySelection = false, historicalChildConflicts: readonly string[] = []) {
  const people = personYearList(copyAvd(input), "personenjahre");
  const byPersonYear = new Set<string>();
  const childOwners = new Map<string, Set<string>>();
  const contractOwners = new Map<string, string>();
  for (const p of people) {
    const key = jsonHash([p.personId, p.year]);
    requireAvd(!byPersonYear.has(key), "DUPLICATE_PERSON_YEAR", "personenjahre");
    byPersonYear.add(key);
    for (const contract of p.contracts) {
      const contractYear = jsonHash([contract.id, p.year]);
      const owner = contractOwners.get(contractYear);
      requireAvd(owner === undefined || owner === p.personId, "CONTRACT_OWNER_CONFLICT", contract.id);
      contractOwners.set(contractYear, p.personId);
    }
    for (const k of p.children) {
      if (k.benefit?.value !== "yes" || !k.assignedPerson) continue;
      const childKey = jsonHash([k.id, p.year]);
      let owners = childOwners.get(childKey);
      if (!owners) childOwners.set(childKey, owners = new Set());
      owners.add(k.assignedPerson.value);
    }
  }
  const historicalConflict = (id: string, year: number) => statutorySelection && historicalChildConflicts.includes(jsonHash([id, year]));
  const earlierBonus = new Set<string>();
  const bonusBeforeYear = new Map<number, ReadonlySet<string>>();
  return [...people].sort((a, b) => a.year - b.year).map(p => {
    if (!bonusBeforeYear.has(p.year)) bonusBeforeYear.set(p.year, new Set(earlierBonus));
    const priorYearsBonus = bonusBeforeYear.get(p.year)!;
    const identity = legacyIdentity === true ? p : personYearBasis(p, legacyIdentity !== "n6");
    const issues: Open[] = [];
    const claims: Claim[] = [];
    const isNew = p.ruleVersion === "estg-2027-v1" || p.ruleVersion === "estg-2028-v1";
    const rules = isNew ? directGrantRuleContext(p.ruleVersion as "estg-2027-v1" | "estg-2028-v1") : oldRiesterRuleContext(p.ruleVersion)!;
    const context = p.situation;
    const validRules = rules.contributionYear === p.year;
    const contracts = new Set(p.contracts.map(c => c.id));
    requireAvd(contracts.size === p.contracts.length, "DUPLICATE_CONTRACT", p.personId);
    requireAvd(new Set(p.children.map(c => c.id)).size === p.children.length, "DUPLICATE_CHILD_YEAR", p.personId);
    requireAvd(p.allocations.every(a => (a.component === "child") === (a.childId !== null)
      && contracts.has(a.contractId) && (a.childId === null || p.children.some(child => child.id === a.childId))),
    "ALLOCATION_TARGET_INVALID", p.personId);
    const own = p.contracts.reduce((total, c) => total + BigInt(c.ownCents), 0n);
    requireAvd(own <= BigInt(Number.MAX_SAFE_INTEGER), "CONTRIBUTION_OVERFLOW", p.personId);
    const directBasis = validRules && (isNew ? context?.value === "direct_new" : context?.value === "direct_old") && context && p.contractScope && p.contracts.length > 0
      ? combine(rules.id, [context.evidence, p.contractScope, ...identity.contracts.map(c => c.eligibility)]) : null;
    const partner = people.find(entry => entry.personId === p.partnerPersonId && entry.year === p.year && entry.personId !== p.personId);
    const reciprocal = partner?.partnerPersonId === p.personId &&
      people.filter(entry => entry.year === p.year && entry.partnerPersonId === p.personId).length === 1 &&
      people.filter(entry => entry.year === p.year && entry.partnerPersonId === partner.personId).length === 1;
    const partnerOwn = partner?.contracts.reduce((total, c) => total + BigInt(c.ownCents), 0n) ?? 0n;
    const partnerSafe = partnerOwn <= BigInt(Number.MAX_SAFE_INTEGER);
    const partnerBasis = statutorySelection && reciprocal && partnerSafe && partner?.contractScope &&
      partner.contracts.length > 0 && partner.situation;
    const indirectNew = statutorySelection && validRules && isNew && context?.value === "indirect" &&
      p.contracts.length === 1 && p.contractScope && partnerBasis &&
      partner.situation?.value === "direct_new" && partner.ruleVersion === p.ruleVersion;
    const indirectOld = statutorySelection && validRules && !isNew && context?.value === "indirect" &&
      p.contracts.length === 1 && p.contractScope && partnerBasis &&
      partner.situation?.value === "direct_old" && partner.ruleVersion === p.ruleVersion;
    const coupledOld = statutorySelection && !isNew && directBasis && reciprocal &&
      partnerBasis && partner.situation?.value === "indirect" && partner.ruleVersion === p.ruleVersion;
    const coupledBasis = (indirectNew || indirectOld || coupledOld) && context && p.contractScope &&
      partner?.situation && partner.contractScope
      ? combine(rules.id, [context.evidence, p.contractScope, partner.situation.evidence, partner.contractScope,
        ...p.contracts.map(c => c.eligibility), ...partner.contracts.map(c => c.eligibility)]) : null;
    const basis = coupledBasis ?? directBasis;
    const old = !isNew && basis && !statutorySelection && p.contracts.length === 1 ? calculateOldRiesterGrant(p.oldRiester) : null;
    const oldAmounts = old?.status === "calculated" && old.contributionYear === p.year && old.ruleContext?.id === rules.id
      && p.oldRiester && typeof p.oldRiester === "object" && "eligibleOwnContributionCents" in p.oldRiester
      && p.oldRiester.eligibleOwnContributionCents === Number(own) ? old : null;
    const disputed = new Set([p,...(partner&&(indirectOld||coupledOld)?[partner]:[])].flatMap(person=>
      person.children.filter(child=>(childOwners.get(jsonHash([child.id,person.year]))?.size??0)>1 ||
        historicalConflict(child.id,person.year)).map(child=>child.id)));
    // A linked but unqualified indirect partner cannot be silently assumed
    // irrelevant to the direct person's old minimum contribution. Only a
    // reciprocal, explicitly excluded indirect_new partner (matching the old
    // contract's indirect_new_direct_old status) is independently excluded.
    const partnerIsNew =
      partner?.ruleVersion === "estg-2027-v1" || partner?.ruleVersion === "estg-2028-v1";
    const partnerExcludedNewIndirect = Boolean(
      partner &&
        reciprocal &&
        partnerIsNew &&
        validRules &&
        directGrantRuleContext(partner.ruleVersion as "estg-2027-v1" | "estg-2028-v1").contributionYear ===
          p.year &&
        partner.situation?.value === "indirect" &&
        partner.partnerReview?.value === "old_direct_new_indirect_excluded" &&
        (statutorySelection ||
          (partner.partnerReview.evidence.class === "B" && partner.situation.evidence.class === "B")),
    );
    const partnerOldStatus = (p.oldRiester as { partner?: string } | null)?.partner;
    const partnerConflict =
      !isNew &&
      statutorySelection &&
      context?.value === "direct_old" &&
      Boolean(
        p.partnerPersonId &&
          (!partner ||
            !reciprocal ||
            !partner.situation ||
            (partner.situation.value === "indirect" &&
              !coupledOld &&
              !(partnerExcludedNewIndirect && partnerOldStatus === "indirect_new_direct_old"))),
      );
    const extendedOld = !isNew && basis && statutorySelection && !partnerConflict
      ? (indirectOld ? stockOldComponents(partner!, p, priorYearsBonus, disputed)
        : stockOldComponents(p, coupledOld ? partner! : null, priorYearsBonus, disputed))?.get(p.personId) ?? null
      : null;
    const exclusion = validRules && context?.value === "ineligible" ? context.evidence
      : validRules && context?.value === "indirect" && p.partnerReview?.value === "old_direct_new_indirect_excluded"
        && (statutorySelection ? reciprocal : p.partnerReview.evidence.class === "B" && context.evidence.class === "B")
        && isNew && partner?.situation?.value === "direct_old"
        && (statutorySelection || partner.situation.evidence.class === "B")
        && oldRiesterRuleContext(partner.ruleVersion)?.contributionYear === p.year ? p.partnerReview.evidence : null;
    const indirectOwn = indirectNew ? Number(partnerOwn) : Number(own);
    const directAmounts = basis && isNew ? directGrantAmounts(indirectOwn, []) : null;
    const partnerBase = directAmounts?.baseGrantCents ?? null;
    // The independently proven cap survives an open quarter-cent partner result.
    const cappedBase = indirectNew && directAmounts
      ? Number(own) < 12000 ? 0 : indirectOwn >= 35000 ? 17500 : partnerBase === null ? null : Math.min(17500, partnerBase)
      : null;
    const amounts = indirectNew ? { baseGrantCents: cappedBase } : directAmounts ?? extendedOld ?? oldAmounts;
    const personIssues = !validRules ? "YEAR_RULE_OPEN" : context?.value === "indirect" ? "PARTNER_REVIEW_OPEN" : "ELIGIBILITY_OPEN";
    const limit = context?.value === "indirect" ? 1 : 2;
    const allDestinations = new Set(p.allocations.filter(a => a.cents > 0).map(a => a.contractId));
    const limitValid = allDestinations.size <= limit;
    if (!limitValid) issues.push(open("ALLOCATION_CONTRACT_LIMIT", p.personId));

    function componentClaim(kind: Component, childId: string | null, cents: number | null,
      evidence: GrantFact | null, reason: string, previous: string | null = null) {
      const key: ClaimKey = { personId: p.personId, year: p.year, component: kind, childId,
        bonusLifetimeKey: kind === "bonus" ? jsonHash([p.personId, "entry-bonus"]) : null };
      const all = p.allocations.filter(a => a.component === kind && a.childId === childId);
      const ids = all.map(a => allocationPartId(claimId(key), a.contractId, "part" in a && typeof a.part === "string" ? a.part : undefined));
      const mixed = all.some(a => !("part" in a) && all.some(other => other !== a && other.contractId === a.contractId));
      const partitionComplete = cents !== null && all.reduce((total, a) => total + BigInt(a.cents), 0n) === BigInt(cents);
      const partitionSafe = limitValid && all.length <= 10 && !mixed && new Set(ids).size === ids.length && cents !== null
        && all.reduce((total, a) => total + BigInt(a.cents), 0n) <= BigInt(cents);
      if (cents === null) issues.push(open(reason, claimId(key)));
      else if (!partitionComplete || !partitionSafe) issues.push(open("ALLOCATION_OPEN", claimId(key)));
      const parts: ClaimPart[] = !partitionSafe ? [] : all.flatMap((a, index) => a.cents === 0 ? [] : [{
        id: ids[index], contractId: a.contractId, allocationId: ids[index], allocationVersion: jsonHash(a), cents: a.cents, evidence: a.evidence,
      }]);
      const claimEvidence: Evidence | null = evidence;
      const claim: Claim = { key, claimRevision: jsonHash([identity, kind, childId, cents, evidence]), regimeVersion: rules.id,
        sourceVersion: evidence?.version ?? jsonHash([rules.id, reason]), amount: cents === null || !evidence ? null : { cents, evidence },
        eligibility: claimEvidence, parts, supersedes: previous === null ? null : claimId({ ...key, personId: previous }),
        reconciliationGroup: previous === null ? null : childYearKey(key) };
      claims.push(claim);
    }

    componentClaim("base", null, exclusion ? 0 : amounts?.baseGrantCents ?? null, exclusion ?? basis,
      (directAmounts && "numerator" in directAmounts && amounts?.baseGrantCents == null) ? "GRANT_ROUNDING_OPEN" : personIssues);
    if ((!p.childScope || oldAmounts?.childGrants.some(oldChild => !p.children.some(child => child.id === oldChild.childId)))
      && !exclusion) issues.push(open("CHILD_YEAR_OPEN", p.personId));
    for (const k of p.children) {
      const owners = childOwners.get(jsonHash([k.id, p.year]));
      if (!historicalConflict(k.id,p.year) && k.assignedPerson && k.assignedPerson.value !== p.personId && (statutorySelection || k.assignedPerson.evidence.class === "B")
        && (!owners || owners.size <= 1)) continue;
      if (owners && owners.size > 1 || historicalConflict(k.id,p.year)) {
        componentClaim("child", k.id, null, null, "CHILD_ASSIGNMENT_CONFLICT", k.supersedesPerson);
      } else if (exclusion || k.benefit?.value === "no" && (statutorySelection || k.benefit.evidence.class === "B")) {
        componentClaim("child", k.id, 0, exclusion ?? k.benefit!.evidence, "CHILD_YEAR_OPEN");
      } else {
        const evidence = basis && p.childScope && k.benefit?.value === "yes" && k.assignedPerson?.value === p.personId
          ? combine(rules.id, [basis, p.childScope, k.benefit.evidence, k.assignedPerson.evidence]) : null;
        const childAmount = isNew ? Number(own) < 12000 || indirectOwn<12000 ? 0 : Math.min(indirectOwn, 30000)
          : (extendedOld ?? oldAmounts)?.childGrants.find(child => child.childId === k.id)?.grantCents ?? null;
        componentClaim("child", k.id, evidence ? childAmount : null, evidence, "CHILD_YEAR_OPEN", k.supersedesPerson);
      }
    }

    const { beforeAgeLimit, priorReceipt } = p.bonus;
    const previousBonus = earlierBonus.has(p.personId);
    if (extendedOld && !exclusion) {
      componentClaim("bonus", null, extendedOld.bonusCents, basis, "BONUS_OPEN");
      if (extendedOld.bonusCents !== null && extendedOld.bonusCents > 0) earlierBonus.add(p.personId);
    } else if (oldAmounts || exclusion || indirectNew || indirectOld ||
      beforeAgeLimit?.value === "no" && (statutorySelection || beforeAgeLimit.evidence.class === "B") ||
      priorReceipt?.value === "paid" && (statutorySelection || priorReceipt.evidence.class === "B")) {
      componentClaim("bonus", null, 0, exclusion ?? (oldAmounts || indirectNew || indirectOld ? basis :
        priorReceipt?.value === "paid" && (statutorySelection || priorReceipt.evidence.class === "B") ? priorReceipt.evidence : beforeAgeLimit!.evidence), "BONUS_OPEN");
      if (priorReceipt?.value === "paid" && (statutorySelection || priorReceipt.evidence.class === "B")) earlierBonus.add(p.personId);
    } else if (isNew && basis && own < 12000n) {
      componentClaim("bonus", null, 0, basis, "BONUS_OPEN");
    } else if (isNew && basis && beforeAgeLimit?.value === "yes" && priorReceipt?.value === "not_paid" && !previousBonus) {
      componentClaim("bonus", null, 20000, combine(rules.id, [basis, beforeAgeLimit.evidence, priorReceipt.evidence]), "BONUS_OPEN");
      earlierBonus.add(p.personId);
    } else componentClaim("bonus", null, null, null, "BONUS_OPEN");

    const amountsKnown = claims.every(c => c.amount !== null) && Boolean(p.childScope || exclusion)
      && !issues.some(issue => issue.reason === "CHILD_YEAR_OPEN" && issue.path === p.personId);
    const totalCents = amountsKnown ? claims.reduce((sum, c) => sum + c.amount!.cents, 0) : null;
    return { personId: p.personId, year: p.year, ownCents: Number(own), ruleVersion: rules.id, claims, totalCents,
      status: totalCents === null ? "O" as const : issues.length || claims.some(c => c.amount?.evidence.class === "S") ? "S" as const : "B" as const,
      issues };
  });
}
