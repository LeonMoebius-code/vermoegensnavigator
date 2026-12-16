import {
  annuityTaxBps, centsShare, consumePayoutContributions, differenceTaxBps, incomeTax2026, isAmount, isBps, isCents,
  oneFifthTax2026, remainingPensionAllowance, solidarity2026, type Assessment, type HoldingPeriod,
} from "./payout-tax";

export type PayoutEvent = {
  id: string;
  month: string;
  kind: "regular" | "lump" | "closing" | "settlement";
  grossCents: number;
  fundedCents: number;
  documentedFundedCents?: number;
  unfundedCents: number;
  documentedUnfundedCents?: number;
  unfundedValueCents: number | null;
  method: "difference" | "annuity";
  final: boolean;
};

export type TaxableEvent = PayoutEvent & {
  unknownCents: number;
  usedCents: number | null;
  differenceCents: number | null;
  remainingCents: number | null;
  taxableCents: number | null;
};

export function taxPayoutEvents(events: readonly PayoutEvent[], basis: {
  contributionCents: number | null; holding: HoldingPeriod | null; annuityAge: number | null;
}) {
  let remainingCents = basis.contributionCents;
  const annuityBps = annuityTaxBps(basis.annuityAge);
  const cumulativeBasis = new Map<string, number>();
  const taxableShare = (event: PayoutEvent, cents: number, bps: number) => {
    const key = [event.month.slice(0, 4), event.method, bps, Math.sign(cents)].join(":");
    const previous = cumulativeBasis.get(key) ?? 0;
    const updated = previous + cents;
    if (!isCents(updated)) return null;
    cumulativeBasis.set(key, updated);
    return centsShare(updated, bps, 10000) - centsShare(previous, bps, 10000);
  };
  return events.map((event): TaxableEvent => {
    const { fundedCents, unfundedCents, grossCents } = event;
    const valid = isAmount(fundedCents) && isAmount(unfundedCents) && fundedCents + unfundedCents <= grossCents;
    const unknownCents = valid ? grossCents - fundedCents - unfundedCents : grossCents;
    let usedCents = null, differenceCents = null, taxableCents = null;
    if (valid && event.method === "difference" && unknownCents > 0) remainingCents = null;
    if (valid && unfundedCents === 0 && unknownCents === 0) taxableCents = fundedCents;
    if (valid && unfundedCents > 0 && event.method === "annuity" && annuityBps !== null && unknownCents === 0) {
      const portion = taxableShare(event, unfundedCents, annuityBps);
      if (portion !== null) taxableCents = fundedCents + portion;
    }
    if (valid && unfundedCents > 0 && event.method === "difference" && remainingCents !== null) {
      const steps = consumePayoutContributions(unfundedCents, event.unfundedValueCents, remainingCents, event.final);
      remainingCents = steps?.remainingCents ?? null;
      if (steps) {
        usedCents = steps.usedCents;
        differenceCents = steps.differenceCents;
        const bps = differenceTaxBps(event.month, basis.holding);
        if (differenceCents === 0 || bps !== null) {
          const portion = taxableShare(event, differenceCents, bps ?? 0);
          if (portion !== null) taxableCents = fundedCents + portion;
        }
      }
    }
    return { ...event, unknownCents, usedCents, differenceCents, remainingCents, taxableCents };
  });
}

export type TaxMethod =
  | { kind: "quick"; effectiveBps: number | null }
  | { kind: "tariff"; assessment: Assessment; otherIncomeCents: number | null;
      remainingAllowanceCents: number | null; additionalDeductionsCents: number | null;
      solidarity: "open" | "apply" | "none"; churchBps: number | null; additionalSurchargeCents?: number | null };

export type Insurance =
  | { kind: "open" | "kvdr" | "private" }
  | { kind: "voluntary"; ceilingCents: number | null; minimumCents: number | null; existingCents: number | null;
      relevantBps: number | null; healthBps: number | null; careBps: number | null };

export function voluntaryContribution(grossCents: number, basis: Extract<Insurance, { kind: "voluntary" }>) {
  const { existingCents, minimumCents, ceilingCents, relevantBps, healthBps, careBps } = basis;
  if (!isAmount(existingCents) || !isAmount(minimumCents) || !isAmount(ceilingCents) || ceilingCents === 0
    || minimumCents > ceilingCents || !isBps(relevantBps) || !isBps(healthBps) || !isBps(careBps)
    || healthBps + careBps > 10000) return null;
  const eligible = centsShare(grossCents, relevantBps, 10000);
  const before = Math.min(ceilingCents, Math.max(minimumCents, existingCents));
  const after = Math.min(ceilingCents, Math.max(minimumCents, existingCents + eligible));
  const additionalBase = after - before;
  return centsShare(additionalBase, healthBps, 10000) + centsShare(additionalBase, careBps, 10000);
}

type Charge = { taxCents: number; surchargeCents: number | null };
const sum = <T>(rows: readonly T[], get: (row: T) => number) => rows.reduce((acc, row) => acc + get(row), 0);

function annualCharge(amount: number, extraordinary: number, method: TaxMethod): Charge | null {
  if (!isCents(amount) || !isAmount(extraordinary)) return null;
  if (method.kind === "quick")
    return isBps(method.effectiveBps) && amount >= 0
      ? { taxCents: centsShare(amount, method.effectiveBps, 10000), surchargeCents: 0 } : null;
  const { assessment, otherIncomeCents: z, remainingAllowanceCents, additionalDeductionsCents: deductions,
    solidarity, churchBps } = method;
  if (!isCents(z) || !isAmount(remainingAllowanceCents) || remainingAllowanceCents > 10200 || !isAmount(deductions)) return null;
  const taxable = amount - remainingPensionAllowance(amount, remainingAllowanceCents) - deductions;
  const total = z + taxable;
  const exceptional = Math.min(extraordinary, Math.max(0, amount - remainingPensionAllowance(amount, remainingAllowanceCents)));
  if (!isCents(total) || !isCents(total * 5)) return null;
  const base = incomeTax2026(z, assessment);
  const after = exceptional > 0 ? oneFifthTax2026(total - exceptional, exceptional, assessment) : incomeTax2026(total, assessment);
  const surchargeCents = solidarity === "open" || !isBps(churchBps) ? null
    : (solidarity === "apply" ? solidarity2026(after, assessment) - solidarity2026(base, assessment) : 0)
      + centsShare(after - base, churchBps, 10000);
  return { taxCents: after - base, surchargeCents };
}

/** Split a yearly charge across the regular months without losing cents. */
export function allocateCharge(total: number, weights: readonly number[]) {
  const denominator = weights.reduce((acc, weight) => acc + BigInt(Math.abs(weight)), 0n);
  let cumulative = 0n, previous = 0n;
  return weights.map((weight, i) => {
    cumulative += BigInt(Math.abs(weight));
    const divisor = denominator || BigInt(weights.length);
    const product = BigInt(total) * (denominator ? cumulative : BigInt(i + 1));
    const target = product / divisor;
    const delta = target - previous;
    previous = target;
    return Number(delta);
  });
}

type NetOptions = {
  tax: TaxMethod;
  insurance: Insurance;
  specialContributions?: Readonly<Record<string, number>>;
  taxableProof?: Readonly<Record<string, number>>;
  annualTaxableProof?: number;
  loss: "open" | "ignore" | "offset";
};

function containsLoss(event: TaxableEvent) {
  return event.differenceCents !== null && event.differenceCents < 0;
}

function modeledTaxable(event: TaxableEvent, loss: NetOptions["loss"]) {
  if (!containsLoss(event)) return event.taxableCents;
  if (loss === "ignore") return event.fundedCents;
  return loss === "offset" ? event.taxableCents : null;
}

function reconcileTaxProof(events: readonly TaxableEvent[], proof: number, loss: NetOptions["loss"]) {
  const funded = events.map(event => event.documentedFundedCents ?? event.fundedCents);
  const minimum = sum(funded, value => value);
  const gross = sum(events, event => event.grossCents);
  if (!events.length || !isCents(proof) || !isAmount(minimum) || !isAmount(gross) || proof > gross) {
    return { amounts: null, conflict: true };
  }

  if (events.some(containsLoss)) {
    // Keep an identified loss attached to its payment. A total can confirm the
    // model, but cannot supply a missing allocation or decide loss treatment.
    const raw = events.map(event => event.taxableCents);
    if (raw.every(value => value !== null)) {
      if (sum(raw, value => value) !== proof) return { amounts: null, conflict: true };
    } else {
      const beforeLoss = events.map(event => modeledTaxable(event, "ignore"));
      if (!beforeLoss.every(value => value !== null)) return { amounts: null, conflict: false };
      const lower = sum(events, event => event.taxableCents
        ?? event.fundedCents + (event.differenceCents ?? 0));
      const upper = sum(beforeLoss, value => value);
      if (proof < lower || proof > upper) return { amounts: null, conflict: true };
      if (loss !== "ignore") return { amounts: null, conflict: false };
      return { amounts: beforeLoss, conflict: false };
    }
    return { amounts: events.map(event => modeledTaxable(event, loss)), conflict: false };
  }

  const unresolvedLoss = events.some((event, index) => event.method === "difference" && event.final
    && event.differenceCents === null && funded[index] < event.grossCents);
  const possibleFunded = events.length === 1
    ? gross - (events[0].documentedUnfundedCents ?? events[0].unfundedCents) : gross;
  if (proof < minimum || unresolvedLoss && proof < possibleFunded) {
    return { amounts: null, conflict: !unresolvedLoss };
  }

  // Only allocate the unverified remainder. A documented funded amount is
  // taxable in full, even where an assumption about the open share differs.
  const capacity = events.map((event, index) => event.grossCents - funded[index]);
  const amounts = allocateCharge(proof - minimum, capacity).map((value, index) => value + funded[index]);
  return { amounts, conflict: false };
}

export function netPayoutYear(events: readonly TaxableEvent[], options: NetOptions) {
  const { tax, insurance, taxableProof, annualTaxableProof, specialContributions } = options;
  const loss = tax.kind === "quick" && options.loss === "offset" ? "open" : options.loss;
  // Regular income enters the annual tariff first. One-offs follow in calendar order,
  // with an initial lump sum before a closing adjustment on the same date.
  const regular = events.filter(row => row.kind === "regular");
  const oneOff = events.filter(row => row.kind !== "regular").sort((a, b) => a.month.localeCompare(b.month));
  const ordered = [...regular, ...oneOff];
  const annualOnly = annualTaxableProof !== undefined;
  let proofConflict = false;
  const inputs = (group: readonly TaxableEvent[], proof: number | undefined) => {
    if (proof === undefined) return group.map(event => modeledTaxable(event, loss));
    const resolved = reconcileTaxProof(group, proof, loss);
    proofConflict ||= resolved.conflict;
    return resolved.amounts ?? group.map(() => null);
  };
  const annualInputs = annualOnly ? inputs(ordered, annualTaxableProof) : [];
  const taxInputs = annualOnly ? ordered.map(() => null) : [
    ...(taxableProof?.regular === undefined
      ? regular.flatMap(event => inputs([event], taxableProof?.[event.id]))
      : inputs(regular, taxableProof.regular)),
    ...oneOff.flatMap(event => inputs([event], taxableProof?.[event.id])),
  ];
  const charge = (amount: number, exceptional = 0) => annualCharge(amount, exceptional, tax);
  const regularKnown = taxInputs.slice(0, regular.length).every(value => value !== null);
  let amount = sum(taxInputs.slice(0, regular.length), v => v ?? 0);
  let exceptional = 0;
  let previous = regular.length && regularKnown ? charge(amount) : null;
  const regularCharge = previous;
  const regularTax = previous ? allocateCharge(previous.taxCents, taxInputs.slice(0, regular.length).map(v => v ?? 0)) : [];
  const regularSurcharge = previous?.surchargeCents != null
    ? allocateCharge(previous.surchargeCents, taxInputs.slice(0, regular.length).map(v => v ?? 0)) : [];
  if (!regular.length) previous = { taxCents: 0, surchargeCents: 0 };
  const charges = oneOff.map((event, i): Charge | null => {
    const taxable = taxInputs[regular.length + i];
    if (taxable === null || previous === null) {
      previous = null;
      return null;
    }
    amount += taxable;
    if (event.kind === "settlement") exceptional += Math.max(0, taxable);
    const current = charge(amount, exceptional);
    const delta = current ? { taxCents: current.taxCents - previous.taxCents,
      surchargeCents: current.surchargeCents === null || previous.surchargeCents === null ? null : current.surchargeCents - previous.surchargeCents } : null;
    previous = current;
    return delta;
  });
  const individualSurcharge = tax.kind === "tariff" ? tax.additionalSurchargeCents : null;
  const manualSurcharges = isAmount(individualSurcharge)
    ? allocateCharge(individualSurcharge, ordered.map(row => row.grossCents)) : null;
  const rows = ordered.map((event, i) => {
    const additionalTax = i < regular.length ? regularTax[i] ?? null : charges[i - regular.length]?.taxCents ?? null;
    const surcharge = individualSurcharge === null && tax.kind === "tariff" && tax.additionalSurchargeCents !== undefined ? null
      : manualSurcharges?.[i] ?? (i < regular.length ? regularSurcharge[i] ?? null : charges[i - regular.length]?.surchargeCents ?? null);
    let contribution = null;
    if (insurance.kind === "private" || insurance.kind === "kvdr") contribution = 0;
    if (insurance.kind === "voluntary") {
      const special = specialContributions?.[event.id];
      contribution = event.kind === "regular" ? voluntaryContribution(event.grossCents, insurance)
        : isAmount(special) ? special : null;
    }
    const afterIncomeTax = additionalTax === null ? null : event.grossCents - additionalTax;
    return { ...event, additionalTax, surcharge, contribution, afterIncomeTax,
      netCents: afterIncomeTax === null || surcharge === null || contribution === null ? null : afterIncomeTax - surcharge - contribution };
  });
  const applicableInputs = annualOnly ? annualInputs : taxInputs;
  const taxableCents = applicableInputs.every(value => value !== null)
    ? sum(applicableInputs, value => value) : null;
  const annual = annualOnly && taxableCents !== null
    ? charge(taxableCents, ordered.reduce((total, event, index) => event.kind === "settlement"
      ? total + Math.max(0, annualInputs[index] ?? 0) : total, 0)) : null;
  const annualSurcharge = annualOnly
    ? isAmount(individualSurcharge) ? individualSurcharge : tax.kind === "tariff" && individualSurcharge === null ? null : annual?.surchargeCents ?? null
    : null;
  return { rows, annual, annualSurcharge, taxableCents, proofConflict, regularTaxCents: regularCharge?.taxCents ?? null };
}
