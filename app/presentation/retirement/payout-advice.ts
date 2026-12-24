import { parseCustomerTotalReturn } from "../../domain/retirement/premium-series";
import { monthIndex, shiftMonth } from "../../domain/retirement/premium-calendar";
import { checkPlanEnd, type GuaranteeYears, type HybridPools, type Surplus } from "../../domain/retirement/product-payout";
import { products, type Product, type ProductId } from "./product-finder-data";
import type { FinderContext } from "./product-finder-timing";

/** Identical input convention for the active payout and every comparison plan. */
export function parsePayoutReturn(text: string) {
  return parseCustomerTotalReturn(text.trim().replace(/^−/, "-"));
}

export const payoutProducts = products.filter(product => product.plan.status === "public" && product.plan.kind === "fund");
export type PaymentForm = "plan" | "annuity";

export type ProductPayoutSettings = {
  product: ProductId | "neutral";
  form: PaymentForm;
  productEndAge: string | null;
  factor: string;
  guarantee: GuaranteeYears;
  surplus: Surplus;
};
export const DEFAULT_PRODUCT_PAYOUT: ProductPayoutSettings = {
  product: "neutral", form: "plan", productEndAge: null, factor: "30", guarantee: 0, surplus: "immediate",
};

export type ContractTerms = {
  start: string;
  earlierStatutoryPension: string;
};

type Condition = { label: string; status: "met" | "open" | "unmet"; detail: string };

export function payoutConditions(product: Product, context: FinderContext, payout: string, oldRegime: boolean,
  assumedDate: boolean, proof: ContractTerms | null): Condition[] {
  const conditions: Condition[] = [];
  const add = (label: string, status: Condition["status"], detail: string) => conditions.push({ label, status, detail });
  const start = proof?.start || (!context.existingContract ? context.start : undefined);
  const rule = product.termRule;
  if (oldRegime) {
    add("Vertragsregime", "open", "Die Bedingungen für diesen Bestandsvertrag sind gesondert zu prüfen.");
    return conditions;
  }
  if (context.existingContract && !proof?.start)
    add("Vertragsbeginn", "open", "Abschlussdatum und Anwendbarkeit der neuen AVD-Bedingungen sind offen.");
  if (!context.existingContract && rule?.launchMonth) {
    add("Marktstart", !start ? "open" : start < rule.launchMonth ? "unmet" : "met", "Neuabschluss ab Januar 2027.");
  }
  if (rule?.earliest) {
    add("Frühester regulärer Auszahlbeginn", payout < rule.earliest ? "unmet" : "met", "Regulär ab Januar 2029.");
  }
  if (payout && start && start >= payout)
    add("Vertragsbeginn", "unmet", "Der Vertragsabschluss muss vor der Auszahlung liegen.");
  if (rule?.months) {
    add("Mindestvertragslaufzeit", !start || !payout ? "open"
      : monthIndex(payout) - monthIndex(start) < rule.months ? "unmet" : "met", `${rule.months} Monate ab Vertragsabschluss.`);
  }
  if (!context.birth || !payout) {
    add("Alter bei Auszahlbeginn", "open", "Geburtsmonat und Auszahlbeginn prüfen. Reguläres Altersfenster 65 bis 70.");
  } else {
    const date = monthIndex(payout);
    const min = monthIndex(context.birth[1]) + 65 * 12;
    const max = monthIndex(context.birth[0]) + 70 * 12;
    const exception = proof?.earlierStatutoryPension && payout >= proof.earlierStatutoryPension;
    const within = date >= min && date < max;
    const after = date > monthIndex(context.birth[1]) + 70 * 12;
    add("Alter bei Auszahlbeginn", after ? "unmet" : within || exception && date < max ? "met" : "open",
      after ? "Der Beginn liegt nach Vollendung des 70. Lebensjahres."
        : exception ? "Belegter früherer Beginn einer Leistung aus einem gesetzlichen Alterssicherungssystem."
          : "Regulär ab dem 65. bis zur Vollendung des 70. Lebensjahres. Einen früheren Beginn oder den Grenzmonat anhand des Belegs prüfen.");
  }
  if (assumedDate) add("Auszahltermin", "open", "Der Beginn ist ein Modelltermin.");
  return conditions;
}

export function productPlanEnd(product: Product | undefined, age: number, payout: string, endAtAge: (age: number) => string) {
  const end = endAtAge(age);
  if (!product) return end;
  if (product.provider === "Union Investment") return shiftMonth(end, 1);
  const months = monthIndex(end) - monthIndex(payout);
  return shiftMonth(payout, Math.ceil(months / 12) * 12);
}

export function matchesProductPlan(product: Product | undefined, age: number, payout: string, end: string) {
  return !product || checkPlanEnd(product.id, age, monthIndex(end) - monthIndex(payout));
}

export function modeledHybridPools(portfolio: { positionCents: readonly number[]; fundPools: { securedCents: number } | null } | null,
  weights: readonly number[], capital: number): HybridPools | null {
  if (!portfolio?.fundPools || portfolio.positionCents.length !== 5) return null;
  const { securedCents } = portfolio.fundPools;
  const fundCents = portfolio.positionCents.slice(1);
  // A4 rounds each position independently. Reconcile only the rounding
  // difference, against the largest fund position, before using the A4 total.
  const rounding = capital - securedCents - fundCents.reduce((sum, value) => sum + value, 0);
  const largest = fundCents.indexOf(Math.max(...fundCents));
  if (Math.abs(rounding) > 2 || fundCents[largest] + rounding < 0) return null;
  fundCents[largest] += rounding;
  return { securedCents, fundCents, contributionBps: weights.map(weight => Math.round(weight * 100)) };
}
