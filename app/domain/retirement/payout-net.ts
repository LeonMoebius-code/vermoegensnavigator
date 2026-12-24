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
  documentedUnfundedValueCents?: number | null;
  method: "difference" | "annuity";
  final: boolean;
  documentedFinal?: boolean;
  contributionClosingOpen?: boolean;
};

type TaxableParts = PayoutEvent & {
  unknownCents: number;
  usedCents: number | null;
  differenceCents: number | null;
  remainingCents: number | null;
  taxableCents: number | null;
  unfundedTaxableCents: number | null;
  differenceBps: number | null;
};

type TaxBasis = {
  contributionCents: number | null; holding: HoldingPeriod | null; annuityAge: number | null;
};

function taxParts(events: readonly PayoutEvent[], basis: TaxBasis): TaxableParts[] {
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
  return events.map(event => {
    const { fundedCents, unfundedCents, grossCents } = event;
    const valid = isAmount(grossCents) && isAmount(fundedCents) && isAmount(unfundedCents)
      && fundedCents + unfundedCents <= grossCents;
    const unknownCents = valid ? grossCents - fundedCents - unfundedCents : grossCents;
    let usedCents = null, differenceCents = null;
    let unfundedTaxableCents = valid && unfundedCents === 0 ? 0 : null;
    const differenceBps = event.method === "difference" ? differenceTaxBps(event.month, basis.holding) : null;
    if (valid && unfundedCents > 0 && event.method === "annuity" && annuityBps !== null) {
      unfundedTaxableCents = taxableShare(event, unfundedCents, annuityBps);
    }
    if (valid && unfundedCents > 0 && event.method === "difference" && remainingCents !== null) {
      const steps = event.contributionClosingOpen ? null
        : consumePayoutContributions(unfundedCents, event.unfundedValueCents, remainingCents, event.final);
      remainingCents = steps?.remainingCents ?? null;
      if (steps) {
        usedCents = steps.usedCents;
        differenceCents = steps.differenceCents;
        if (differenceCents === 0 || differenceBps !== null) {
          unfundedTaxableCents = taxableShare(event, differenceCents, differenceBps ?? 0);
        }
      }
    }
    const taxableCents = valid && unknownCents === 0 && unfundedTaxableCents !== null
      ? fundedCents + unfundedTaxableCents : null;
    return { ...event, unknownCents, usedCents, differenceCents, remainingCents,
      taxableCents, unfundedTaxableCents, differenceBps };
  });
}

type TaxRange = { minimum: number; maximum: number };
type TaxProofBasis = {
  ordinary: TaxRange;
  loss: TaxRange | null;
  lossUnclearBelow: number | null;
};
export type TaxableEvent = TaxableParts & { proofBasis: TaxProofBasis | null };

function shareBound(cents: number, bps: number, upper: boolean) {
  const product = BigInt(cents) * BigInt(bps);
  return Number((product + (upper ? 9999n : 0n)) / 10000n);
}

function proofBasis(event: TaxableParts): TaxProofBasis | null {
  const { grossCents, fundedCents, unfundedCents, unknownCents, unfundedTaxableCents, differenceCents, differenceBps } = event;
  if (!isAmount(grossCents) || !isAmount(fundedCents) || !isAmount(unfundedCents)
    || fundedCents + unfundedCents > grossCents) return null;

  let minimum = fundedCents;
  let maximum = fundedCents + unknownCents;
  let loss = null;
  if (differenceCents !== null && differenceCents < 0) {
    loss = unfundedTaxableCents === null
      ? { minimum: differenceCents, maximum: Math.ceil(differenceCents / 2) }
      : { minimum: unfundedTaxableCents, maximum: unfundedTaxableCents };
  } else if (unfundedTaxableCents !== null) {
    minimum += unfundedTaxableCents;
    maximum += unfundedTaxableCents;
  } else if (differenceCents !== null) {
    minimum += Math.floor(differenceCents / 2);
    maximum += differenceCents;
  } else if (event.method === "annuity") {
    minimum += shareBound(unfundedCents, annuityTaxBps(120) ?? 0, false);
    maximum += shareBound(unfundedCents, annuityTaxBps(0) ?? 10000, true);
  } else {
    maximum += differenceBps === 5000 ? Math.ceil(unfundedCents / 2) : unfundedCents;
  }
  // Only an unresolved final difference can hide a loss. With a separate
  // unknown origin, even a positive total can conceal one within that share.
  const unclearClosing = event.method === "difference" && event.final;
  const lossUnclearBelow = !unclearClosing ? null
    : unknownCents > 0 ? maximum
    : differenceCents === null && unfundedCents > 0 ? fundedCents : null;
  return { ordinary: { minimum, maximum }, loss, lossUnclearBelow };
}

export function taxPayoutEvents(events: readonly PayoutEvent[], basis: TaxBasis): TaxableEvent[] {
  const modeled = taxParts(events, basis);
  const hasAssumptions = events.some(event => event.documentedFundedCents !== undefined || event.documentedUnfundedCents !== undefined);
  const documented = hasAssumptions ? taxParts(events.map(event => ({
    ...event,
    fundedCents: event.documentedFundedCents ?? event.fundedCents,
    unfundedCents: event.documentedUnfundedCents ?? event.unfundedCents,
    unfundedValueCents: event.documentedUnfundedValueCents === undefined
      ? event.unfundedValueCents : event.documentedUnfundedValueCents,
    final: event.documentedFinal ?? event.final,
  })), basis) : modeled;
  return modeled.map((event, index) => ({ ...event, proofBasis: proofBasis(documented[index]) }));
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
  if (!isAmount(grossCents) || !isAmount(existingCents) || !isAmount(minimumCents) || !isAmount(ceilingCents) || ceilingCents === 0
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
  if (loss === "ignore") return event.unknownCents === 0 ? event.fundedCents : null;
  return loss === "offset" ? event.taxableCents : null;
}

function addRanges(ranges: readonly TaxRange[]): TaxRange {
  return { minimum: sum(ranges, range => range.minimum), maximum: sum(ranges, range => range.maximum) };
}

function reconcileTaxProof(events: readonly TaxableEvent[], proof: number, loss: NetOptions["loss"]) {
  const bases = events.map(event => event.proofBasis);
  if (!bases.length || !bases.every(base => base !== null) || !isCents(proof)
    || !isAmount(sum(events, event => event.grossCents))) {
    return { resolved: null, conflict: true };
  }
  const ordinary = bases.map(base => base.ordinary);
  const lossRanges = bases.flatMap(base => base.loss === null ? [] : [base.loss]);
  const taxable = addRanges(ordinary);
  const losses = addRanges(lossRanges);
  const minimum = taxable.minimum + losses.minimum;
  const maximum = taxable.maximum + losses.maximum;
  if (!isCents(losses.minimum) || !isCents(minimum) || !isCents(maximum) || proof > maximum) {
    return { resolved: null, conflict: true };
  }

  const unclearLoss = bases.some(base => base.lossUnclearBelow !== null);
  const lossThreshold = bases.length === 1 && bases[0].lossUnclearBelow !== null
    ? bases[0].lossUnclearBelow + losses.maximum : maximum;
  if (unclearLoss && proof < lossThreshold) return { resolved: null, conflict: false };
  if (events.some(event => event.contributionClosingOpen)) return { resolved: null, conflict: false };
  if (proof < minimum) return { resolved: null, conflict: true };
  if (lossRanges.length && loss === "open") return { resolved: null, conflict: false };
  if (loss === "ignore") {
    const lower = Math.max(taxable.minimum, proof - losses.maximum);
    const upper = Math.min(taxable.maximum, proof - losses.minimum);
    // A total with an unquantified loss only supports the loss-free result
    // when the remaining taxable amount is independently determined.
    return { resolved: lower === upper ? { total: lower, ranges: ordinary } : null, conflict: false };
  }

  if (losses.minimum !== losses.maximum) return { resolved: null, conflict: false };
  const ranges = bases.map(({ ordinary, loss }) => ({
    minimum: ordinary.minimum + (loss?.minimum ?? 0),
    maximum: ordinary.maximum + (loss?.maximum ?? 0),
  }));
  return { resolved: { total: proof, ranges }, conflict: false };
}

function annualProofCharge(events: readonly TaxableEvent[], total: number, ranges: readonly TaxRange[], tax: TaxMethod) {
  if (tax.kind === "quick") return annualCharge(total, 0, tax);
  // The yearly total is independent of payment allocation. The one-fifth
  // rule additionally needs an unambiguous separately qualified amount.
  const ordinary: TaxRange[] = [], extraordinary: TaxRange[] = [];
  for (const [index, event] of events.entries()) {
    (event.kind === "settlement" ? extraordinary : ordinary).push(ranges[index]);
  }
  const normal = addRanges(ordinary);
  const qualified = addRanges(extraordinary);
  const lower = Math.max(0, qualified.minimum, total - normal.maximum);
  const upper = Math.max(0, Math.min(qualified.maximum, total - normal.minimum));
  return lower === upper ? annualCharge(total, lower, tax) : null;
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
  const reconcile = (group: readonly TaxableEvent[], proof: number) => {
    const result = reconcileTaxProof(group, proof, loss);
    proofConflict ||= result.conflict;
    return result.resolved;
  };
  const inputs = (group: readonly TaxableEvent[], proof: number | undefined) => {
    if (proof === undefined) return group.map(event => modeledTaxable(event, loss));
    const resolved = reconcile(group, proof);
    if (!resolved) return group.map(() => null);
    // For a running-payment total, apportion only the unresolved remainder.
    // Events and components with a fixed basis have no allocation capacity.
    const { total, ranges } = resolved;
    const minimum = sum(ranges, range => range.minimum);
    return allocateCharge(total - minimum, ranges.map(range => range.maximum - range.minimum))
      .map((amount, index) => amount + ranges[index].minimum);
  };
  const annualProof = annualOnly ? reconcile(ordered, annualTaxableProof) : null;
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
  // One insurance context per person/year. The same monthly headroom must
  // not be applied separately to simultaneous regular payments.
  const monthlyContributions = new Map<number, number | null>();
  if (insurance.kind === "voluntary") {
    const months = new Map<string, number[]>();
    regular.forEach((event,i)=>months.set(event.month,[...(months.get(event.month)??[]),i]));
    for (const indices of months.values()) {
      // Preserve the single-event calculation and round eligible components
      // before pooling when more than one payment shares the same month.
      const gross = indices.reduce((total,i)=>total+regular[i].grossCents,0);
      const contribution = voluntaryContribution(gross,insurance);
      const allocated = contribution===null ? null : allocateCharge(contribution,indices.map(i=>regular[i].grossCents));
      indices.forEach((index,i)=>monthlyContributions.set(index,allocated?.[i]??null));
    }
  }
  const rows = ordered.map((event, i) => {
    const additionalTax = i < regular.length ? regularTax[i] ?? null : charges[i - regular.length]?.taxCents ?? null;
    const surcharge = individualSurcharge === null && tax.kind === "tariff" && tax.additionalSurchargeCents !== undefined ? null
      : manualSurcharges?.[i] ?? (i < regular.length ? regularSurcharge[i] ?? null : charges[i - regular.length]?.surchargeCents ?? null);
    let contribution = null;
    if (insurance.kind === "private" || insurance.kind === "kvdr") contribution = 0;
    if (insurance.kind === "voluntary") {
      const special = specialContributions?.[event.id];
      contribution = event.kind === "regular" ? monthlyContributions.get(i) ?? null
        : isAmount(special) ? special : null;
    }
    const afterIncomeTax = additionalTax === null ? null : event.grossCents - additionalTax;
    return { ...event, additionalTax, surcharge, contribution, afterIncomeTax,
      netCents: afterIncomeTax === null || surcharge === null || contribution === null ? null : afterIncomeTax - surcharge - contribution };
  });
  const taxableCents = annualOnly ? annualProof?.total ?? null
    : taxInputs.every(value => value !== null) ? sum(taxInputs, value => value) : null;
  const annual = annualProof ? annualProofCharge(ordered, annualProof.total, annualProof.ranges, tax) : null;
  const annualSurcharge = annualOnly
    ? isAmount(individualSurcharge) ? individualSurcharge : tax.kind === "tariff" && individualSurcharge === null ? null : annual?.surchargeCents ?? null
    : null;
  return { rows, annual, annualSurcharge, taxableCents, proofConflict, regularTaxCents: regularCharge?.taxCents ?? null };
}
