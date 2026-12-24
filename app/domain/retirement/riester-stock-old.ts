import type { PersonYearInput } from "./premium-entitlement";
import type { OldRiesterGrantInput } from "./old-riester-grant-contract";

type Components = {
  baseGrantCents: number | null;
  childGrants: { childId: string; grantCents: number | null }[];
  bonusCents: number | null;
};

const safeMoney = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function nearest(numerator: bigint, denominator: bigint): bigint | null {
  const rest = numerator % denominator;
  return rest * 2n === denominator ? null : numerator / denominator + (rest * 2n > denominator ? 1n : 0n);
}

/** Same checked factor/percentage rounding as AP01b, separately per component. */
function reduced(maximum: bigint, paid: bigint, minimum: bigint): number | null {
  if (paid === 0n || paid >= minimum) return Number(paid === 0n ? 0n : maximum);
  const a = nearest(paid * 1000000000n, minimum);
  const b = nearest(paid * 100000000000n, minimum);
  if (a === null || b === null) return null;
  const x = nearest(maximum * a, 1000000000n);
  const y = nearest(maximum * b, 100000000000n);
  return x === null || y === null || x !== y ? null : Number(x);
}

function childMaxima(person: PersonYearInput, disputed: ReadonlySet<string>) {
  const source = person.oldRiester as Partial<OldRiesterGrantInput> | null;
  const maxima = new Map<string, bigint>();
  let incomplete = !person.childScope;
  for (const child of person.children) {
    if (disputed.has(child.id)) {
      incomplete = true;
      continue;
    }
    if (child.benefit?.value === "no") continue;
    if (child.benefit?.value !== "yes" || !child.assignedPerson || !person.childScope) {
      incomplete = true;
      continue;
    }
    if (child.assignedPerson.value !== person.personId) continue;
    const matches = source?.children?.filter((c) => c.id === child.id) ?? [];
    const detail = matches.length === 1 ? matches[0] : null;
    if (
      !detail ||
      detail.contributionYear !== person.year ||
      detail.ruleContext !== person.ruleVersion ||
      detail.assignment !== "eligible_assigned_confirmed" ||
      !Number.isInteger(detail.birthYear) ||
      detail.birthYear < 1900 ||
      detail.birthYear > person.year
    ) {
      incomplete = true;
      continue;
    }
    maxima.set(child.id, detail.birthYear < 2008 ? 18500n : 30000n);
  }
  return { maxima, incomplete };
}

function bonusMaximum(person: PersonYearInput, earlierBonus: ReadonlySet<string>): bigint | null {
  const { beforeAgeLimit, priorReceipt } = person.bonus;
  if (beforeAgeLimit?.value === "no" || priorReceipt?.value === "paid") return 0n;
  if (
    beforeAgeLimit?.value === "yes" &&
    priorReceipt?.value === "not_paid" &&
    !earlierBonus.has(person.personId)
  )
    return 20000n;
  // A fully checked AP01b source can independently exclude a current bonus.
  const source = person.oldRiester as Partial<OldRiesterGrantInput> | null;
  if (
    source?.evidenceQuality === "confirmed" &&
    (source.bonus === "age_excluded_confirmed" || source.bonus === "history_no_current_confirmed")
  )
    return 0n;
  return null;
}

function own(person: PersonYearInput): bigint {
  return person.contracts.reduce((sum, contract) => sum + BigInt(contract.ownCents), 0n);
}

/**
 * B3 statutory extension only; AP01b's single-person evidence boundary stays
 * unchanged. The direct member supplies the separately qualified prior-year
 * RV income; the coupled member supplies its own minimum contribution and
 * its child assignment. Both members share the direct member's fulfillment.
 */
export function stockOldComponents(
  direct: PersonYearInput,
  indirect: PersonYearInput | null,
  earlierBonus: ReadonlySet<string>,
  disputed: ReadonlySet<string> = new Set(),
): Map<string, Components> | null {
  const raw = direct.oldRiester as Partial<OldRiesterGrantInput> | null;
  if (
    !raw ||
    raw.contributionYear !== direct.year ||
    raw.ruleContext !== direct.ruleVersion ||
    raw.entitlement !== "direct_old_confirmed" ||
    raw.regime !== (direct.year === 2026 ? "old_2026_confirmed" : "old_protected_confirmed") ||
    !["single_private_eligible_confirmed", "multiple"].includes(raw.contract ?? "") ||
    raw.incomeBasis !== "simple_domestic_prior_rv_confirmed" ||
    raw.incomeYear !== direct.year - 1 ||
    !safeMoney(raw.priorYearIncomeCents) ||
    raw.evidenceQuality !== "confirmed" ||
    raw.correction !== "none_confirmed" ||
    raw.pendingEvidence?.length !== 0 ||
    !["actual_confirmed", "planned_confirmed"].includes(raw.contributionQuality ?? "") ||
    !direct.contractScope ||
    !direct.contracts.length ||
    direct.contracts.length > 2 ||
    (indirect
      ? raw.partner !== "indirect_included"
      : !["none_relevant_confirmed", "direct_independent_confirmed", "indirect_new_direct_old"].includes(
          raw.partner ?? "",
        ))
  )
    return null;

  const directChildBasis = childMaxima(direct, disputed);
  const directChildren = directChildBasis.maxima;
  const directBonus = bonusMaximum(direct, earlierBonus);
  const partnerEligible = indirect !== null && own(indirect) >= 6000n;
  const partnerChildBasis = partnerEligible
    ? childMaxima(indirect!, disputed)
    : { maxima: new Map<string, bigint>(), incomplete: false };
  const partnerChildren = partnerChildBasis.maxima;
  const fourPercent = (BigInt(raw.priorYearIncomeCents) / 100n) * 4n;
  const capped = fourPercent < 210000n ? fourPercent : 210000n;
  const paid = own(direct);
  if ([...directChildren.keys()].some((id) => partnerChildren.has(id))) return null;
  if (directChildBasis.incomplete || directBonus === null || partnerChildBasis.incomplete) {
    // Unknown child/bonus maxima can only reduce the minimum. The upper
    // minimum uses the known maxima (not any disputed or unproved grant).
    // Only the independently certain full or zero component survives.
    const knownDirect =
      17500n + (directBonus ?? 0n) + [...directChildren.values()].reduce((s, v) => s + v, 0n);
    const knownPartner = partnerEligible
      ? 17500n + [...partnerChildren.values()].reduce((s, v) => s + v, 0n)
      : 0n;
    const upperRemainder = capped - knownDirect - knownPartner;
    const upperMinimum = upperRemainder < 6000n ? 6000n : (upperRemainder / 100n) * 100n;
    if (paid !== 0n && paid < upperMinimum) return null;
    const compute = (maximum: bigint) => (paid === 0n ? 0 : Number(maximum));
    const partial = new Map<string, Components>();
    partial.set(direct.personId, {
      baseGrantCents: compute(17500n),
      bonusCents: directBonus === null ? null : compute(directBonus),
      childGrants: [...directChildren].map(([childId, value]) => ({ childId, grantCents: compute(value) })),
    });
    if (indirect)
      partial.set(indirect.personId, {
        baseGrantCents: partnerEligible ? compute(17500n) : 0,
        bonusCents: 0,
        childGrants: [...partnerChildren].map(([childId, value]) => ({
          childId,
          grantCents: partnerEligible ? compute(value) : 0,
        })),
      });
    return partial;
  }
  const maxDirect = 17500n + directBonus + [...directChildren.values()].reduce((s, v) => s + v, 0n);
  const maxIndirect = partnerEligible
    ? 17500n + [...partnerChildren.values()].reduce((s, v) => s + v, 0n)
    : 0n;
  const remainder = capped - maxDirect - maxIndirect;
  const minimum = remainder < 6000n ? 6000n : (remainder / 100n) * 100n;
  const result = new Map<string, Components>();
  const compute = (maximum: bigint) => reduced(maximum, paid, minimum);
  result.set(direct.personId, {
    baseGrantCents: compute(17500n),
    bonusCents: compute(directBonus),
    childGrants: [...directChildren].map(([childId, value]) => ({ childId, grantCents: compute(value) })),
  });
  if (indirect)
    result.set(indirect.personId, {
      baseGrantCents: partnerEligible ? compute(17500n) : 0,
      bonusCents: 0,
      childGrants: indirect.children.map((child) => ({
        childId: child.id,
        grantCents: partnerEligible
          ? partnerChildren.has(child.id)
            ? compute(partnerChildren.get(child.id)!)
            : null
          : 0,
      })),
    });
  return result;
}
