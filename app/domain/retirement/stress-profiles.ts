import { requireAvd } from "./avd-data";
import { catalogRatio } from "./model-decimal";
import type { AssetClass } from "./model-input";
import type { Evidence } from "./premium-contract";
import type { MonthlyReturnPath, PortfolioPolicy, ProductId, ScenarioPortfolio } from "./premium-portfolio";
import { publishedProductCatalog } from "./published-product-catalog";

export const STRESS_EVIDENCE = { class: "S", source: "A4.2 Szenariomodell", version: "1" } as const;

export type StressProfile =
  | { kind: "equity" | "balanced" }
  | { kind: "custom"; equity: number }
  | { kind: "lifecycle"; from: number; to: number; years: number }
  | { kind: "basis"; before: number; phase2?: number; phase3?: number }
  | { kind: "pro"; stabilizedEquity?: number }
  | { kind: "garantie"; equity: number }
  | { kind: "ruv-standard"; equity: number; caps: boolean }
  | { kind: "ruv-individuell"; weights: FundMix }
  | { kind: "ruv-garantie-80"; weights: FundMix; securedOpening: number };

type FundMix = readonly [equity: number, bonds: number, moneyMarket: number, commodities: number];
export const COMFORT_100: FundMix = [100, 0, 0, 0];
export const COMFORT_60: FundMix = [60, 40, 0, 0];
const FUNDS = ["equity", "bond", "cash", "commodity"] as const satisfies readonly AssetClass[];

export const PRODUCT_IDS = ["basis", "pro", "garantie", "ruv-standard", "ruv-individuell", "ruv-garantie-80"] as const;
export type ScenarioProductId = typeof PRODUCT_IDS[number];

export function publicScenarioProduct(id: ProductId) {
  requireAvd(PRODUCT_IDS.includes(id), "SCENARIO_PRODUCT_OPEN", "product");
  const { catalog, get } = publishedProductCatalog;
  const ref = catalog.current.find(item => item.kind === "product" && item.id === id);
  requireAvd(ref?.kind === "product", "SCENARIO_PRODUCT_OPEN", "product");
  const record = get({ ...ref, kind: "product" }, "A4.2 product");
  const isPublic = (publication: typeof record.publication) =>
    publication.state === "released" && publication.channels.includes("display");
  const [cost, ...duplicates] = record.data.features.map(item => get(item, "A4.2 K1"))
    .filter(item => item.data.name === "Effektivkosten K1" && item.data.unit === "annual_ratio"
      && item.data.productId === id && item.data.value.class === "A" && isPublic(item.publication));
  requireAvd(isPublic(record.publication) && cost && !duplicates.length && typeof cost.data.value.value === "number",
    "SCENARIO_PRODUCT_COST_OPEN", "product");
  const guarantee = record.data.guarantee;
  const rate = guarantee.kind === "contribution_guarantee" ? get(guarantee.rate, "A4.2 guarantee") : null;
  const guaranteeRate = rate && isPublic(rate.publication) && rate.data.value.class === "B"
    && typeof rate.data.value.value === "number" ? rate.data.value.value : null;
  return { name: record.data.name, ratio: catalogRatio(cost.data.value.value, "A4.2 K1"),
    costBps: cost.data.value.value * 10000,
    costEvidence: { class: "A", source: "Effektivkosten K1", version: cost.hash } as const satisfies Evidence,
    guaranteeRate };
}

const bps = (value: number) => {
  const result = Math.round(value * 100);
  requireAvd(Number.isFinite(value) && value >= 0 && value <= 100 && Math.abs(result - value * 100) < 1e-8,
    "SCENARIO_ALLOCATION_OPEN", "allocation");
  return result;
};

export function scenarioPortfolio(scenario: StressProfile, fromMonth: string) {
  let product: ScenarioProductId | null = null;
  let policy: PortfolioPolicy | null = null;
  let assets: readonly AssetClass[] = ["equity", "bond"];
  let equity = 100;
  let rebalance = true;
  switch (scenario.kind) {
    case "balanced": equity = 60; break;
    case "custom": equity = scenario.equity; break;
    case "lifecycle":
      equity = scenario.from;
      requireAvd(Number.isInteger(scenario.years) && scenario.years >= 1 && scenario.years <= 50 && scenario.to <= scenario.from,
        "SCENARIO_LIFECYCLE_OPEN", "allocation");
      policy = { kind: "glide", months: scenario.years * 12, reductionMonths: scenario.years * 12,
        fromBps: bps(scenario.from), toBps: bps(scenario.to) };
      break;
    case "basis":
      product = "basis"; equity = scenario.before; rebalance = false;
      requireAvd([scenario.before, scenario.phase2 ?? 50, scenario.phase3 ?? 30].every(value => bps(value) % 500 === 0),
        "SCENARIO_BASIS_STEP", "allocation");
      policy = scenario.phase2 === scenario.before && scenario.phase3 === scenario.before ? null
        : { kind: "glide", months: 60, reductionMonths: 36, fromBps: bps(scenario.phase2 ?? 50), toBps: bps(scenario.phase3 ?? 30) };
      break;
    case "pro":
      product = "pro";
      if (scenario.stabilizedEquity !== undefined)
        policy = { kind: "step", months: 120, equityBps: bps(scenario.stabilizedEquity) };
      break;
    case "garantie": product = "garantie"; equity = scenario.equity; break;
    case "ruv-standard":
      product = "ruv-standard"; equity = scenario.equity;
      if (scenario.caps) policy = { kind: "caps" };
      break;
    case "ruv-individuell": product = scenario.kind; assets = FUNDS; break;
    case "ruv-garantie-80": product = scenario.kind; assets = ["secured_assets", ...FUNDS]; break;
  }
  let weights = [bps(equity), 10000 - bps(equity)], opening = weights;
  if (scenario.kind === "ruv-individuell" || scenario.kind === "ruv-garantie-80") {
    const fund = scenario.weights.map(bps);
    requireAvd(fund.reduce((sum, item) => sum + item, 0) === 10000, "SCENARIO_ALLOCATION_SUM", "allocation");
    weights = opening = fund;
    if (scenario.kind === "ruv-garantie-80") {
      // The exact two-stage allocation is evaluated in the common monthly kernel.
      weights = opening = [10000, 0, 0, 0, 0];
      policy = { kind: "fund-only", fundWeightsBps: fund, securedOpeningBps: bps(scenario.securedOpening) };
    }
  }
  const profile: ScenarioPortfolio = {
    policy, openingWeightsBps: opening,
    positions: assets.map(asset => ({ id: asset, assetClass: asset, fund: null,
      exposure: [{ fromMonth, toMonthExclusive: null, weightBps: asset === "equity" ? 10000 : 0, evidence: STRESS_EVIDENCE }] })),
    windows: [{ id: "scenario", fromMonth, toMonthExclusive: null, openingAction: "CASHFLOW_ONLY",
      targetWeightsBps: weights, cashflowWeightsBps: weights, evidence: STRESS_EVIDENCE }],
    annualRebalance: rebalance ? { evidence: STRESS_EVIDENCE, revision: STRESS_EVIDENCE.version, cycleOverride: null } : null,
    endActions: [], resolutions: [],
  };
  return { profile, product };
}

export const PRODUCT_RETURNS = { equity: 600, bond: 250, cash: 200, commodity: 300, secured_assets: 250 };
export function scenarioReturns(product: ProductId | null, equity: number, bond: number): MonthlyReturnPath {
  return { evidence: STRESS_EVIDENCE, version: STRESS_EVIDENCE.version, monthlyBps: {},
    annualBps: product ? PRODUCT_RETURNS : { ...PRODUCT_RETURNS, equity, bond } };
}

export function withoutLifecycle(scenario: StressProfile): StressProfile | null {
  switch (scenario.kind) {
    case "lifecycle": return { kind: "custom", equity: scenario.from };
    case "basis": return (scenario.phase2 ?? 50) === scenario.before && (scenario.phase3 ?? 30) === scenario.before
      ? null : { kind: "basis", before: scenario.before, phase2: scenario.before, phase3: scenario.before };
    case "pro": return scenario.stabilizedEquity === undefined ? null : { kind: "pro" };
    case "ruv-standard": return scenario.caps ? { ...scenario, caps: false } : null;
    default: return null;
  }
}
