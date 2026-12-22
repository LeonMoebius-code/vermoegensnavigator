import { useEffect, useMemo, type Dispatch, type SetStateAction } from "react";
import { requireAvd } from "../../domain/retirement/avd-data";
import { calculateNeutralPayout } from "../../domain/retirement/neutral-payout";
import { calculateDynamicPayout, calculateModelAnnuity, payoutSplit, splitUnionPayout, type PayoutPositions, type PlanPayout } from "../../domain/retirement/product-payout";
import { monthIndex, shiftMonth } from "../../domain/retirement/premium-calendar";
import { chartMoney, monthLabel } from "./premium-chart";
import { parseEuroCents } from "./direct-grant-adapter";
import { matchesProductPlan, parsePayoutReturn, productPlanEnd } from "./payout-advice";
import type { Product } from "./product-finder-data";
import type { PayoutSettings } from "./payout-panel";
import { payoutCostForPlan, type payoutCalendar, type PayoutProofs } from "./payout-basis";

type StrategySettings = Pick<PayoutSettings,"form"|"endAge"|"productEndAge"|"rate"|"lump"|"fundedLump"|"unfundedLump"|"factor"|"guarantee"|"surplus">;
// Keep only the dependency, never a copy of the amount or an obsolete proof.
export type Strategy = StrategySettings & { requiresCost?: true };
type Context = {
  calendar: ReturnType<typeof payoutCalendar>; capital: number;
  product?: Product; positions?: PayoutPositions | null; costProof: NonNullable<PayoutProofs["cost"]> | null;
  convert: (amount: number, month: string) => number;
};
const snapshot = ({ form,endAge,productEndAge,rate,lump,fundedLump,unfundedLump,factor,guarantee,surplus }: StrategySettings): Strategy =>
  ({ form,endAge,productEndAge,rate,lump,fundedLump,unfundedLump,factor,guarantee,surplus });
const key = (strategy: Strategy) => JSON.stringify(snapshot(strategy));

function percent(text: string,max: number) {
  requireAvd(/^\d{1,3}(?:[.,]\d{1,2})?$/.test(text),"PAYOUT_LUMP_INVALID","lump");
  const bps = Math.round(Number(text.replace(",","."))*100);
  requireAvd(bps<=max,"PAYOUT_LUMP_INVALID","lump");
  return bps;
}

function simulate(strategy: Strategy, context: Context) {
  const { calendar, capital, product, positions, costProof } = context;
  const start = calendar.payout;
  const union = product?.provider === "Union Investment", ruv = product?.provider === "R+V";
  const annuity = strategy.form === "annuity";
  const lump = union ? 0 : percent(strategy.lump,3000);
  const split = union ? splitUnionPayout(capital,positions,percent(strategy.fundedLump,3000),percent(strategy.unfundedLump,10000),start)
    : payoutSplit(capital,lump,start);
  if (annuity) {
    requireAvd(ruv && product?.annuity.status === "public","PAYOUT_FORM_OPEN","form");
    const factor = parseEuroCents(strategy.factor);
    requireAvd(factor !== null,"PAYOUT_FACTOR_OPEN","factor");
    const rate = calculateModelAnnuity(capital,start,lump,factor,positions).rateCents;
    return { split, annuity, rate, plan:null, end:null, usesCostProof:false };
  }
  const raw = product?.id === "basis" ? "85" : product ? strategy.productEndAge ?? (ruv ? "85" : "90") : strategy.endAge;
  requireAvd(/^\d{1,4}$/.test(raw),"PAYOUT_DURATION_INVALID","end");
  const age = Number(raw), end = productPlanEnd(product,age,start,calendar.endAtAge);
  requireAvd(age>calendar.age(start) && age<=calendar.age(start)+100 && matchesProductPlan(product,age,start,end),"PAYOUT_DURATION_INVALID","end");
  const bps = parsePayoutReturn(strategy.rate);
  if (union && split.planStartCents === 0) return { split, annuity, rate:0, plan:null, end:null, usesCostProof:false };
  const applicableProof = ruv ? payoutCostForPlan(costProof,start,end) : null;
  // A formerly cost-dependent strategy must not turn into a no-fee model
  // when its applicable evidence becomes unavailable or is withdrawn.
  requireAvd(!strategy.requiresCost || applicableProof !== null,"PAYOUT_COST_OPEN","cost");
  const applicableCost = applicableProof ? [applicableProof.cost] : [];
  const plan: PlanPayout = union || ruv ? calculateDynamicPayout(capital,start,end,bps,lump,applicableCost,
    union ? { interval:product.id === "basis" ? 12 : 36,
      selective: splitUnionPayout(capital,positions,percent(strategy.fundedLump,3000),percent(strategy.unfundedLump,10000),start) } : undefined)
    : calculateNeutralPayout(capital,start,end,bps,lump);
  return { split, annuity, rate:plan.rows[0].paidCents, plan, end, usesCostProof:applicableProof !== null };
}

function description(strategy: Strategy, product?: Product) {
  if (strategy.form === "annuity") return `Leibrente · Faktor ${strategy.factor} · Garantiezeit ${strategy.guarantee} J.`;
  return `Auszahlplan bis ${product?.id === "basis" ? 85 : product ? strategy.productEndAge ?? (product.provider === "R+V" ? 85 : 90) : strategy.endAge} · ${strategy.rate} % Rendite`;
}

export function PayoutComparison({ settings, context, guaranteedRate, saved, save, open, onOpen }: { settings: PayoutSettings; context: Context; guaranteedRate: number | null; saved: Strategy[]; save: Dispatch<SetStateAction<Strategy[]>>; open: boolean; onOpen: (open: boolean) => void }) {
  const current = snapshot(settings);
  const variants = [current,...saved.filter(item=>key(item)!==key(current))].slice(0,3);
  const results = useMemo(() => variants.map(strategy => {
    try { return simulate(strategy,context); } catch { return null; }
  }),[settings,context,saved]);
  // A proof may be adopted after a strategy was saved. Once used for that
  // strategy, retain the evidence requirement as the shared context changes.
  useEffect(() => {
    const required = new Set(variants.flatMap((strategy,i) => results[i]?.usesCostProof ? [key(strategy)] : []));
    if (saved.some(strategy => !strategy.requiresCost && required.has(key(strategy)))) {
      save(prior => prior.map(strategy => !strategy.requiresCost && required.has(key(strategy))
        ? { ...strategy, requiresCost:true } : strategy));
    }
  }, [variants,results,saved,save]);
  const start = context.calendar.payout, later = shiftMonth(start,60);
  const money = (cents: number | null,month=start) => {
    if (cents === null) return "Offen";
    try { return chartMoney(context.convert(cents,month)); } catch { return "Offen"; }
  };
  const totals = (value: bigint) => {
    const whole = (value/100n).toLocaleString("de-DE");
    return whole + "," + String(value%100n).padStart(2,"0") + " €";
  };
  return <details className="avd-optional-comparison" open={open} onToggle={event=>onOpen(event.currentTarget.open)}>
    <summary>Bis zu drei Auszahlungsstrategien vergleichen</summary>
    <p className="avd-note">Modellvergleich im gewählten Produkt, mit gleichem Startkapital ({chartMoney(context.capital)} nominal) und Beginn {monthLabel(start)}. Aktuelle Strategie vormerken und anschließend die Auszahlform oder Parameter ändern. Keine Rangfolge.</p>
    <div className="avd-compare-toolbar">
      <button type="button" className="secondary" disabled={saved.length>=2 || saved.some(item=>key(item)===key(current)) || !results[0]}
        onClick={()=>save(prior=>[...prior, results[0]?.usesCostProof ? { ...current, requiresCost:true } : current])}>Aktuelle Strategie vormerken</button>
      {saved.map((strategy,i)=><button type="button" className="secondary" key={i} onClick={()=>save(prior=>prior.filter((_,j)=>i!==j))}>
        {description(strategy,context.product)} entfernen</button>)}
    </div>
    {variants.length>1 && <div className="avd-table-scroll" tabIndex={0} role="region" aria-label="Auszahlungsstrategienvergleich">
      <table className="avd-stress-compare" data-testid="payout-strategy-comparison">
        <thead><tr><th scope="col">Brutto-Modellwerte</th>{variants.map((strategy,i)=><th scope="col" key={i}>{description(strategy,context.product)}{i===0?" · Aktuell":""}</th>)}</tr></thead>
        <tbody>
          {[
            ["Teilkapital zu Beginn",(v:NonNullable<typeof results[number]>)=>money(v.split.lumpCents)],
            ["Erste Monatsleistung",(v:NonNullable<typeof results[number]>)=>money(v.rate)],
            [`Monatsleistung ${monthLabel(later)}`,(v:NonNullable<typeof results[number]>)=>money(v.annuity?v.rate:v.plan?.rows[60]?.paidCents??0,later)],
            ["Auszahlungen in 5 Jahren · nominal",(v:NonNullable<typeof results[number]>)=>totals(BigInt(v.split.lumpCents)+(v.annuity?BigInt(v.rate)*60n:(v.plan?.rows.slice(0,60)??[]).reduce((sum,row)=>sum+BigInt(row.paidCents),0n)))],
            ["Restkapital nach 5 Jahren",(v:NonNullable<typeof results[number]>)=>v.annuity?"Verrentet · kein Fondsrestkapital":money(v.plan?.rows[59]?.balanceCents??0,shiftMonth(start,59))],
            ["Kumuliert bis Planende · nominal",(v:NonNullable<typeof results[number]>)=>v.annuity?"Lebensdauer abhängig":totals(v.plan?.totalCents??BigInt(v.split.lumpCents))],
            ["Nach Planende",(v:NonNullable<typeof results[number]>)=>v.annuity?"Lebenslange Modellrente":"Keine weiteren modellierten Planraten"],
            ["Garantierte Monatsrente",(v:NonNullable<typeof results[number]>,i:number)=>v.annuity?(i===0&&guaranteedRate!==null?money(guaranteedRate):"Offen · Angebot erforderlich"):"Keine modellierte Rentengarantie"],
            ["Todesfall",(v:NonNullable<typeof results[number]>,i:number)=>v.annuity?(variants[i].guarantee>0?`Gewählte Garantiezeit: ${variants[i].guarantee} J. · Betrag offen`:"Keine Garantiezeit gewählt"):context.product?"Modellrestkapital vor Kosten und Steuern · Vertragsleistung offen":"Kein konkreter Vertrag im Modell"],
          ].map(([label,render])=><tr key={label as string}><th scope="row">{label as string}</th>{results.map((value,i)=><td key={i}>{value?(render as (v:NonNullable<typeof results[number]>, i:number)=>string)(value,i):"Modell offen"}</td>)}</tr>)}
        </tbody>
      </table>
      {variants.some((strategy,i)=>strategy.requiresCost && !results[i]) && <p className="avd-note">Kostenabhängige Vormerkungen benötigen einen zum aktuellen Vertrag und Plan passenden Kostenbeleg. Bei fehlender gültiger Grundlage bleibt die Modellrechnung offen.</p>}
      <p className="avd-note">Bei Leibrenten unterstellt der Fünfjahreswert laufende Zahlungen bei Fortleben. Herstellerleistungen und tatsächliche Garantien sind nur anhand passender Vertragsnachweise bestimmbar.</p>
    </div>}
  </details>;
}
