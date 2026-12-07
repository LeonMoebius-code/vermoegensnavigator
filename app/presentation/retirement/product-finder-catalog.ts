import { AvdError } from "../../domain/retirement/avd-data";
import type { ModelCatalog } from "../../domain/retirement/model-catalog";
import type { PremiumProductPath } from "./premium-product-configuration";
import type { FeatureStatus, Product } from "./product-finder-data";

const prefix = "A3.";
const statuses: readonly FeatureStatus[] = ["supported", "conditional", "absent", "unknown", "unavailable"];
const descriptions = ["investment", "managementApproach", "etfSelection", "design", "allocation", "management",
  "switches", "fundDetails", "risk", "minimumTerm", "earliestPayout", "payoutTerm", "costDetails"] as const;

/** Resolve only current, scoped product and tariff records from an already authorised catalog. */
export function projectFinderProducts(baseline: readonly Product[], catalog: ModelCatalog, modelPaths: readonly PremiumProductPath[] = []): readonly Product[] {
  return baseline.map(base => {
    const paths = modelPaths.filter(path => path.selection === base.id);
    const [path] = paths;
    if (path && paths.some(item => item.product.product.hash !== path.product.product.hash
      || item.product.tariff.hash !== path.product.tariff.hash)) return base;
    try {
      const productRef = path?.product.product
        ?? catalog.catalog.current.find(ref => ref.kind === "product" && ref.id === base.id);
      if (!productRef || productRef.kind !== "product") return base;
      const product = catalog.get({ ...productRef, kind: "product" }, "A3 product");
      const tariffs = catalog.catalog.current.flatMap(ref => ref.kind === "tariff"
        ? [catalog.get({ ...ref, kind: "tariff" }, "A3 tariff")] : [])
        .filter(item => item.data.product.hash === product.hash);
      const tariff = path ? catalog.get(path.product.tariff, "A3 tariff") : tariffs.length === 1 ? tariffs[0] : undefined;
      if (!tariff || tariff.data.product.hash !== product.hash) return base;
      const refs = new Map([...product.data.features, ...tariff.data.accessRules].map(ref => [ref.hash, ref]));
      const records = [...refs.values()].map(ref => catalog.get(ref, "A3 parameter"))
        .filter(record => record.data.tariffId === null || record.data.tariffId === tariff.id);
      if (!records.some(record => record.data.name.startsWith(prefix))) return base;
      const param = (name: string) => {
        const matches = records.filter(record => record.data.name === prefix + name);
        return matches.length === 1 ? matches[0].data : undefined;
      };
      const string = (name: string) => {
        const value = param(name)?.value;
        return value?.class === "B" && typeof value.value === "string" ? value.value : undefined;
      };
      const number = (name: string, unit: "years" | "months" | "eur" | "annual_ratio") => {
        const data = param(name);
        return data?.unit === unit && data.value.class === "B" && typeof data.value.value === "number"
          ? data.value.value : undefined;
      };
      const status = (name: string, fallback: FeatureStatus) => statuses.find(value => value === string(name))
        ?? (param(name)?.value.class === "O" ? "unknown" : fallback);
      const text = Object.fromEntries(descriptions.flatMap(key => {
        const value = string(key);
        return value ? [[key, value]] : [];
      }));
      const months = number("minimumMonths", "months");
      const firstYearMinimum = number("firstYearMinimum", "eur");
      const maximum = number("annualMaximum", "eur");
      const annualCost = number("plannedCost", "annual_ratio");
      const costQualifier = string("costQualifier");
      const workingCost = records.find(({ data }) => data.name === "Effektivkosten K1"
        && data.value.class === "A" && data.unit === "annual_ratio")?.data.value.value;
      const percent = new Intl.NumberFormat("de-DE", { style: "percent", minimumFractionDigits: 2 });
      const guarantee = product.data.guarantee;
      const rate = guarantee.kind === "contribution_guarantee"
        ? catalog.get(guarantee.rate, "A3 guarantee").data.value.value : null;
      const target = records.find(({ data }) => data.name === "Wertsicherungsziel")?.data.value.value;
      const targetBasis = typeof target === "number"
        ? percent.format(target).replace(",00", "") + " des Kapitals zu Beginn der Stabilisierungsphase" : "";
      const protection = rate === .8 || rate === 1 ? {
        kind: "guarantee", level: rate === .8 ? 80 : 100,
        basis: percent.format(rate).replace(",00", "") + " der eingezahlten Beiträge und Zulagen"
          + (guarantee.kind === "contribution_guarantee" && guarantee.basis === "own_grants_and_extra" ? " sowie Zuzahlungen" : ""),
        date: "Beginn der Auszahlphase",
        commitment: "Stichtagsgarantie laut Ankündigung. Der Vertragswert kann während der Laufzeit schwanken.",
      } as const : typeof target === "number" ? {
        kind: "target", rate: target, basis: targetBasis,
        date: "Ziel für das Ende der Ansparphase",
        commitment: string("Detail.Wertsicherungsziel") ?? `${targetBasis}. Der Zielwert kann unterschritten werden.`,
      } as const : base.protection;
      const scope = string("scope");
      const payoutDetails = string("payoutPlan");
      const annuityDetails = string("annuity");
      const toPayout = { supported: "public", absent: "absent", conditional: "conditional", unknown: "open", unavailable: "open" } as const;
      const fundDetails = tariff.data.fundOptions.map(ref => {
        const fund = catalog.get(ref, "A3 fund").data;
        const ter = fund.informationalTer && catalog.get(fund.informationalTer, "A3 TER").data.value;
        const rate = ter && typeof ter.value === "number" ? new Intl.NumberFormat("de-DE", { style: "percent", minimumFractionDigits: 2 }).format(ter.value) : null;
        return [fund.name, fund.isin, rate && "TER " + rate + " p. a."].filter(Boolean).join(" · ");
      });
      const details = records.flatMap(({ data }) => data.name.startsWith("A3.Detail.")
        && data.value.class === "B" && typeof data.value.value === "string"
        ? [{ label: data.name.slice("A3.Detail.".length), value: data.value.value }] : []);
      return {
        ...base, ...text, name: product.data.name, protection,
        weight: status("weight", base.weight), etf: status("etf", base.etf), model: status("model", base.model),
        stabilization: status("stabilization", base.stabilization),
        canSkipStabilization: status("canSkipStabilization", base.canSkipStabilization),
        etfScope: scope === "fund" || scope === "whole" ? scope : base.etfScope,
        cost: typeof workingCost === "number" ? percent.format(workingCost) + " · Modellwert" : base.cost,
        manufacturerCost: annualCost !== undefined && costQualifier ? costQualifier + " " + percent.format(annualCost) + " p. a." : undefined,
        costNote: string("costNote") ?? base.costNote,
        costDetails: string("costDetails") ?? base.costDetails,
        plan: payoutDetails ? { kind: tariff.data.payouts.includes("fund_plan") ? "fund" : base.plan.kind,
          status: toPayout[status("payoutPlanStatus", "unknown")], description: payoutDetails } : base.plan,
        annuity: annuityDetails ? { status: toPayout[status("annuityStatus", "unknown")], description: annuityDetails } : base.annuity,
        termRule: {
          earliest: string("earliestDate")?.slice(0, 7) ?? base.termRule?.earliest,
          months: months ?? base.termRule?.months,
          durationUnavailable: months === undefined && base.termRule?.durationUnavailable,
          payoutAgeMin: number("payoutAgeMin", "years") ?? base.termRule?.payoutAgeMin,
          payoutAgeMax: number("payoutAgeMax", "years") ?? base.termRule?.payoutAgeMax,
          reviewEarlierPayout: string("reviewEarlierPayout") === "yes",
          reviewUpperAgeBoundary: string("reviewUpperAgeBoundary") === "yes",
          entryAgeMin: number("entryAgeMin", "years"), entryAgeMax: number("entryAgeMax", "years"),
          launchMonth: string("launchDate")?.slice(0, 7) ?? base.termRule?.launchMonth,
          launchEntryAgeMin: number("launchEntryAgeMin", "years"),
          reviewMinorEntry: string("reviewMinorEntry") === "yes",
          firstYearMinimumCents: firstYearMinimum === undefined ? undefined : Math.round(firstYearMinimum * 100),
          annualMaximumCents: maximum === undefined ? undefined : Math.round(maximum * 100),
        },
        additionalDetails: [...details, ...fundDetails.map(value => ({ label: "ETF", value }))],
      };
    } catch (error) {
      if (!(error instanceof AvdError)) throw error;
      return base;
    }
  });
}
