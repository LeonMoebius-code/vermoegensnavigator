import { useMemo } from "react";
import { requireAvd } from "../../domain/retirement/avd-data";
import { calculateNeutralPayout } from "../../domain/retirement/neutral-payout";
import { calculateDynamicPayout, calculateModelAnnuity, payoutSplit, splitUnionPayout, type PayoutPositions, type SeparatePayoutCost, type PlanPayout } from "../../domain/retirement/product-payout";
import { parseCustomerTotalReturn } from "../../domain/retirement/premium-series";
import { monthIndex, shiftMonth } from "../../domain/retirement/premium-calendar";
import { chartMoney, monthLabel } from "./premium-chart";
import { parseEuroCents } from "./direct-grant-adapter";
import { matchesProductPlan, productPlanEnd } from "./payout-advice";
import type { Product } from "./product-finder-data";
import type { PayoutSettings } from "./payout-panel";
import type { payoutCalendar } from "./payout-basis";

export type Strategy = Pick<PayoutSettings,"form"|"endAge"|"productEndAge"|"rate"|"lump"|"fundedLump"|"unfundedLump"|"factor"|"guarantee"|"surplus">;
type Context = {
  calendar: ReturnType<typeof payoutCalendar>; capital: number;
  product?: Product; positions?: PayoutPositions | null; cost?: SeparatePayoutCost;
  convert: (amount: number, month: string) => number;
};
const snapshot = ({ form,endAge,productEndAge,rate,lump,fundedLump,unfundedLump,factor,guarantee,surplus }: PayoutSettings): Strategy =>
  ({ form,endAge,productEndAge,rate,lump,fundedLump,unfundedLump,factor,guarantee,surplus });
const key = (strategy: Strategy) => JSON.stringify(strategy);

function percent(text: string,max: number) {
  requireAvd(/^\d{1,3}(?:[.,]\d{1,2})?$/.test(text),"PAYOUT_LUMP_INVALID","lump");
  const bps = Math.round(Number(text.replace(",","."))*100);
  requireAvd(bps<=max,"PAYOUT_LUMP_INVALID","lump");
  return bps;
}

function simulate(strategy: Strategy, context: Context) {
  const { calendar, capital, product, positions, cost } = context;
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
    return { split, annuity, rate, plan:null, end:null };
  }
  const raw = product?.id === "basis" ? "85" : product ? strategy.productEndAge ?? (ruv ? "85" : "90") : strategy.endAge;
  requireAvd(/^\d{1,4}$/.test(raw),"PAYOUT_DURATION_INVALID","end");
  const age = Number(raw), end = productPlanEnd(product,age,start,calendar.endAtAge);
  requireAvd(age>calendar.age(start) && age<=calendar.age(start)+100 && matchesProductPlan(product,age,start,end),"PAYOUT_DURATION_INVALID","end");
  const bps = parseCustomerTotalReturn(strategy.rate);
  if (union && split.planStartCents === 0) return { split, annuity, rate:0, plan:null, end:null };
  const applicableCost = cost && cost.month>=start && cost.month<end ? [cost] : [];
  const plan: PlanPayout = union || ruv ? calculateDynamicPayout(capital,start,end,bps,lump,applicableCost,
    union ? { interval:product.id === "basis" ? 12 : 36,
      selective: splitUnionPayout(capital,positions,percent(strategy.fundedLump,3000),percent(strategy.unfundedLump,10000),start) } : undefined)
    : calculateNeutralPayout(capital,start,end,bps,lump);
  return { split, annuity, rate:plan.rows[0].paidCents, plan, end };
}

function description(strategy: Strategy, product?: Product) {
  if (strategy.form === "annuity") return `Leibrente · Faktor ${strategy.factor} · Garantiezeit ${strategy.guarantee} J.`;
  return `Auszahlplan bis ${product?.id === "basis" ? 85 : product ? strategy.productEndAge ?? (product.provider === "R+V" ? 85 : 90) : strategy.endAge} · ${strategy.rate} % Rendite`;
}

export function PayoutComparison({ settings, context, guaranteedRate, saved, save, open, onOpen }: { settings: PayoutSettings; context: Context; guaranteedRate: number | null; saved: Strategy[]; save: (strategies: Strategy[]) => void; open: boolean; onOpen: (open: boolean) => void }) {
  const current = snapshot(settings);
  const variants = [current,...saved.filter(item=>key(item)!==key(current))].slice(0,3);
  const results = useMemo(() => variants.map(strategy => {
    try { return simulate(strategy,context); } catch { return null; }
  }),[settings,context,saved]);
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
        onClick={()=>save([...saved,current])}>Aktuelle Strategie vormerken</button>
      {saved.map((strategy,i)=><button type="button" className="secondary" key={i} onClick={()=>save(saved.filter((_,j)=>i!==j))}>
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
      <p className="avd-note">Bei Leibrenten unterstellt der Fünfjahreswert laufende Zahlungen bei Fortleben. Herstellerleistungen und tatsächliche Garantien sind nur anhand passender Vertragsnachweise bestimmbar.</p>
    </div>}
  </details>;
}
