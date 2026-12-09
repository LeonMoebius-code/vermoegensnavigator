import { requireAvd } from "./avd-data";
import { advanceSavingsMonth, applyFactor, basisPoints, euros, monthlyFactor, outputCents } from "./model-decimal";
import { shiftMonth } from "./premium-calendar";
import { CUSTOMER_RETURN } from "./premium-series";
import { SCALE } from "./projection-decimal";
import { payoutDuration, payoutSplit } from "./product-payout";

export function calculateNeutralPayout(capitalCents: number, start: string, endExclusive: string, annualBps: number, lumpBps: number) {
  const count = payoutDuration(start, endExclusive);
  const { lumpCents, planStartCents } = payoutSplit(capitalCents, lumpBps, start);
  requireAvd(Number.isInteger(annualBps) && annualBps >= CUSTOMER_RETURN.minBps && annualBps <= CUSTOMER_RETURN.maxBps,
    "TOTAL_RETURN_RANGE", "payoutReturn");

  let balance = euros(planStartCents);
  const factor = monthlyFactor(SCALE + basisPoints(annualBps), "payoutReturn");
  // Equivalent to K * i / (1 - (1+i)^(-n)), including the limit at i = 0.
  // Summing the annuity's growth factors avoids subtracting nearly equal values.
  let weight = SCALE, weights = 0n;
  for (let i = 0; i < count; i++) {
    weights += weight;
    weight = applyFactor(weight, factor);
  }
  const rateCents = outputCents(applyFactor(balance, weight) * SCALE / weights, start);
  let totalCents = BigInt(lumpCents);
  const rows = Array.from({ length: count }, (_, i) => {
    const month = shiftMonth(start, i);
    const openingCents = outputCents(balance, month);
    const available = advanceSavingsMonth(balance, factor, 0n);
    const availableCents = outputCents(available, month);
    const paidCents = i === count - 1 ? availableCents : Math.min(rateCents, availableCents);
    const rest = available - euros(paidCents);
    // Settle the rounded cent balance in the final month or on exhaustion.
    balance = i === count - 1 || rest < 0n ? 0n : rest;
    totalCents += BigInt(paidCents);
    return { month, openingCents, paidCents, balanceCents: outputCents(balance, month) };
  });
  return { capitalCents, lumpCents, planStartCents, rateCents, totalCents, rows };
}
