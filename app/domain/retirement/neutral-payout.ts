import { requireAvd } from "./avd-data";
import { advanceSavingsMonth, applyFactor, basisPoints, euros, monthlyFactor, outputCents, splitBalance } from "./model-decimal";
import { monthIndex, shiftMonth } from "./premium-calendar";
import { CUSTOMER_RETURN } from "./premium-series";
import { SCALE } from "./projection-decimal";

export function calculateNeutralPayout(capitalCents: number, start: string, endExclusive: string, annualBps: number, lumpBps: number) {
  const count = monthIndex(endExclusive) - monthIndex(start);
  requireAvd(count > 0 && count <= 1200, "PAYOUT_DURATION_INVALID", "end");
  requireAvd(Number.isSafeInteger(capitalCents) && capitalCents >= 0, "PAYOUT_CAPITAL_OPEN", "capital");
  requireAvd(Number.isInteger(lumpBps) && lumpBps >= 0 && lumpBps <= 3000, "PAYOUT_LUMP_INVALID", "lump");
  requireAvd(Number.isInteger(annualBps) && annualBps >= CUSTOMER_RETURN.minBps && annualBps <= CUSTOMER_RETURN.maxBps,
    "TOTAL_RETURN_RANGE", "payoutReturn");

  const [lump] = splitBalance(euros(capitalCents), [lumpBps]);
  const lumpCents = outputCents(lump, start);
  const planStartCents = capitalCents - lumpCents;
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
