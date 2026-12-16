import { useState, type FormEvent } from "react";
import type { PayoutEvent } from "../../domain/retirement/payout-net";
import { parseEuroCents } from "./direct-grant-adapter";
import { validPayoutDay } from "./payout-basis";
import { monthLabel } from "./premium-chart";

export const signedEuroCents = (text: string) => {
  const clean = text.trim().replace(/^−/, "-");
  const amount = parseEuroCents(clean.replace(/^-/, ""));
  return amount === null ? null : clean.startsWith("-") ? -amount : amount;
};

export const eventNames: Record<PayoutEvent["kind"], string> = {
  regular: "Laufende Zahlungen", lump: "Teilkapital", closing: "Schlussausgleich", settlement: "Kleinbetragsabfindung",
};

export type NetTaxProof = {
  expires: string;
  annualTaxable?: number;
  taxable: Record<string, number>;
};

export type NetContributionProof = { expires: string; amounts: Record<string, number> };
type NetYearProof = { tax?: NetTaxProof; contribution?: NetContributionProof };

export function PayoutNetProof({ year, today, contract, regular, specials, canRecordInsurance, proof, save }: {
  year: number; today: string; contract: string; regular: readonly PayoutEvent[];
  specials: readonly PayoutEvent[]; canRecordInsurance: boolean;
  proof: NetYearProof; save: (proof: NetYearProof | undefined) => void;
}) {
  const [status, setStatus] = useState("");
  const [taxType, setTaxType] = useState<"none" | "split" | "annual">("none");
  const [recordInsurance, setRecordInsurance] = useState(false);
  const canRecordAnnual = regular.length > 0 && specials.length > 0 || specials.length > 1;
  const record = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const get = (name: string) => String(values.get(name) ?? "").trim();
    const expires = get("expires");
    const useTax = taxType !== "none";
    const annualTaxable = taxType === "annual" ? signedEuroCents(get("annual")) : null;
    const useInsurance = recordInsurance && canRecordInsurance;
    const groups = [...(regular.length ? [{ id: "regular", grossCents: regular.reduce((sum, row) => sum + row.grossCents, 0) }] : []), ...specials];
    const taxEntries = taxType === "split" ? groups.filter(row => get("tax-" + row.id))
      .map(row => [row.id, signedEuroCents(get("tax-" + row.id))] as const) : [];
    const insuranceEntries = useInsurance ? specials.map(row => [row.id, parseEuroCents(get("kv-" + row.id))] as const) : [];
    const validTax = taxType === "annual" ? canRecordAnnual && annualTaxable !== null
      && annualTaxable <= groups.reduce((sum, group) => sum + group.grossCents, 0)
      : taxType === "none" || taxEntries.length > 0
        && taxEntries.every(([id, cents]) => cents !== null && cents <= groups.find(row => row.id === id)!.grossCents);
    if ((!useTax && !useInsurance) || !validPayoutDay(expires) || expires < today || !get("reference")
      || !values.has("confirmed") || !validTax || insuranceEntries.some(([, cents]) => cents === null)) {
      setStatus("Prüfen Sie die Fundstelle, Gültigkeit und sämtliche Beträge des gewählten Nachweises.");
      return;
    }
    save({
      tax: useTax ? { expires, taxable: Object.fromEntries(taxEntries) as Record<string, number>,
        annualTaxable: annualTaxable ?? undefined } : proof.tax,
      contribution: useInsurance ? { expires, amounts: Object.fromEntries(insuranceEntries) as Record<string, number> }
        : proof.contribution,
    });
    event.currentTarget.reset();
    setTaxType("none");
    setRecordInsurance(false);
    setStatus("Nachweis für die angezeigten Zahlungen übernommen.");
  };
  return <details className="avd-payout-details">
    <summary>Anbieter- oder Beitragsnachweis für {year} erfassen</summary>
    <p>Vertrag {contract}. Übernehmen Sie Beträge vor zusätzlichen persönlichen Abzügen und nur für die angezeigten Zahlungen.</p>
    {(proof.tax || proof.contribution) && <p><b>Nachweis für {year} erfasst.</b> <button type="button" className="avd-savings-link" onClick={() => {
      save(undefined);
      setStatus("Nachweis entfernt.");
    }}>Netto-Nachweis entfernen</button></p>}
    <form className="avd-payout-proof" onSubmit={record}>
      <label>Fundstelle im Nachweis<input name="reference" maxLength={140} required /></label>
      <label>Geprüft gültig bis<input type="date" name="expires" min={today} required /></label>
      <label>Steuerliche Beträge laut Leistungsmitteilung<select value={taxType}
        onChange={event => setTaxType(event.target.value as typeof taxType)}>
        <option value="none">Keine Steuerbeträge übernehmen</option>
        <option value="split">Beträge je Zahlungsart übernehmen</option>
        {canRecordAnnual && <option value="annual">Ausschließlich bescheinigte Jahressumme übernehmen</option>}
      </select></label>
      {taxType === "annual" && <label>Steuerlich anzusetzende Jahressumme {year} in Euro<input name="annual" inputMode="decimal" /></label>}
      {taxType === "split" && regular.length > 0 && <label>Steuerlich anzusetzende laufende Zahlungen {year} in Euro
        <input name="tax-regular" inputMode="decimal" /></label>}
      {taxType === "split" && specials.map(row => <label key={row.id}>Steuerlich anzusetzendes {eventNames[row.kind]} · {monthLabel(row.month)} in Euro
        <input name={"tax-" + row.id} inputMode="decimal" /></label>)}
      {canRecordInsurance && <>
        <label className="retirement-checkbox"><input type="checkbox" checked={recordInsurance} onChange={event => setRecordInsurance(event.target.checked)} />
          Zusätzliche KV/PV laut Beitragsbescheid für das angezeigte Kalenderjahr übernehmen</label>
        {recordInsurance && specials.map(row => <label key={row.id}>Belegte KV/PV · {eventNames[row.kind]} · {monthLabel(row.month)} in Euro
          <input name={"kv-" + row.id} inputMode="decimal" /></label>)}
      </>}
      <label className="retirement-checkbox"><input type="checkbox" name="confirmed" required />
        Person, Vertrag, Tarif und Zahlungsereignisse stimmen mit der aktuellen Auszahlungsgrundlage überein.
        {recordInsurance && " Der Beitragsbescheid gilt für die aktuelle Beitragsbemessung."}</label>
      <button type="submit" className="secondary">Netto-Nachweis übernehmen</button>
    </form>
    {status && <p role="status">{status}</p>}
  </details>;
}
