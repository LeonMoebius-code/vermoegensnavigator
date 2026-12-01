import { useId, useRef } from "react";
import { centsInput, editCustomerCapital, editMonthlyContribution, setContributionGoal, validContributionYear,
  type ChangeCustomerPlan, type CustomerPlan } from "./customer-plan-adapter";
import { euro, parseEuroCents } from "./direct-grant-adapter";
import type { RetirementAnswers } from "./funding-check";
import { monthLabel } from "./premium-chart";
import { ownPaymentIssueText, type effectiveOwnPayments, type timedPaymentBasis } from "./premium-plan-adapter";
import type { TimelineDraft } from "./premium-timeline";
import { additionalTaxRelief, type SavingsFundingYear } from "./savings-funding";

const money = (cents: number | null | undefined) => cents == null ? "Offen" : euro(cents);
const goals = [[12000, "Mindestbeitrag"], [30000, "Volle Kinderzulage"], [36000, "Erste Förderstufe"],
  [180000, "Volle Grundzulage"]] as const;
const percent = new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 1 });
const months = new Intl.DateTimeFormat("de-DE", { month: "long", timeZone: "UTC" });

export function RetirementSavings({ plan, timing, basis, own, years, answers, dossier, assessed, tax, childEndYears, change, changeTiming,
  changeStart, changeAnswer, changeBirth, changeTax, changeChildEnd, back, next }: {
  plan: CustomerPlan; timing: TimelineDraft; basis: ReturnType<typeof timedPaymentBasis>;
  own: ReturnType<typeof effectiveOwnPayments> | null; years: readonly SavingsFundingYear[]; answers: RetirementAnswers;
  dossier: boolean; assessed: boolean; tax: string; childEndYears: Readonly<Record<number, string>>;
  change: ChangeCustomerPlan; changeTiming: (draft: TimelineDraft) => void; changeStart: (month: string) => void;
  changeAnswer: <K extends keyof RetirementAnswers>(key: K, value: RetirementAnswers[K]) => void;
  changeBirth: (value: string) => void; changeTax: (value: string) => void; changeChildEnd: (child: number, value: string) => void;
  back: () => void; next: () => boolean;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const { capital } = plan;
  const { timeline, payments } = basis;
  const first = years[0];
  const year = first?.year ?? capital.start.slice(0, 4);
  const term = timeline?.contributions;
  const holdings = timing.mode === "holdings_only";
  const inStartYear = own?.events?.filter(event => event.month.slice(0, 4) === String(year));
  const effectiveCents = inStartYear?.reduce((sum, event) => sum + BigInt(event.cents), 0n);
  const ownCents = effectiveCents === undefined || !Number.isSafeInteger(Number(effectiveCents)) ? null : Number(effectiveCents);
  const amounts = first?.amounts;
  const components = [
    { key: "base", title: "Grundzulage", cents: amounts?.base, test: "a1-base-grant" },
    { key: "child", title: "Kinderzulage", cents: first?.knownChildCents, test: "a1-child-grant" },
    { key: "bonus", title: "Berufseinsteigerbonus", cents: amounts?.bonus, test: "a1-bonus" },
  ];
  const knownGrant = components.reduce((sum, item) => sum + (item.cents ?? 0), 0);
  const incomplete = amounts == null || amounts.total === null;
  const total = ownCents === null || !Number.isSafeInteger(ownCents + knownGrant) ? null : ownCents + knownGrant;
  const totalLabel = dossier || assessed || holdings ? "Eigenbeitrag" : incomplete && ownCents !== null
    ? "Eigenbeitrag und berechenbare Zulagen" : "Gesamtbeitrag";
  const draftOnly = Boolean(own?.usesDossier || own?.issue || own?.booked.length);
  const canUseAge = validContributionYear(plan.birthYear) && plan.birthYear <= capital.start.slice(0, 4);
  const usingAge = timing.mode === "end_age";
  const usableModel = !dossier && !assessed && !holdings;
  const applicableGoals = first?.check.eligible && !first.check.otherContract && !draftOnly && usableModel
    ? goals.filter(([cents]) => cents === 12000 || first.check.status === "direct"
      && (cents !== 30000 || (first.check.childCount ?? 0) > 0)) : [];
  const taxRelief = first && usableModel ? additionalTaxRelief(first, tax) : null;
  const canEstimateTax = first && usableModel && additionalTaxRelief(first, "0") !== null;
  const enteredTax = parseEuroCents(tax);
  const invalidTax = tax !== "" && (enteredTax === null || enteredTax > 10000);
  const paymentError = payments.status === "invalid_input" ? payments : null;
  const update = (key: "monthly" | "end" | "oneOff" | "oneOffMonth", value: string) => change(p => {
    const updated = { ...p.capital, [key]: value };
    return key === "monthly" ? editMonthlyContribution(p, updated) : editCustomerCapital(p, updated);
  });
  const field = (key: "monthly" | "start" | "end" | "oneOff" | "oneOffMonth", label: string, type = "text") => {
    const error = paymentError?.field === key ? paymentError.message : null;
    return <div className="avd-savings-field"><label htmlFor={`${id}-field-${key}`}>{label}</label>
      <input id={`${id}-field-${key}`} type={type} inputMode={type === "text" ? "decimal" : undefined} value={key === "monthly" && payments.status === "valid" && plan.contribution
        ? centsInput(payments.monthly) : capital[key]} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-${key}` : undefined}
        onChange={event => key === "start" ? changeStart(event.target.value) : update(key, event.target.value)} />
      {error && <small className="retirement-field-error" id={`${id}-${key}`}>{error}</small>}
    </div>;
  };
  const toggleOneOff = () => change(p => editCustomerCapital(p, { ...p.capital, oneOffEnabled: !p.capital.oneOffEnabled,
    oneOff: p.capital.oneOff || "0", oneOffMonth: p.capital.oneOffMonth || p.capital.start }));
  const firstCheck = first?.check;
  const insufficientFundingBasis = usableModel && !amounts && first !== undefined;
  const missingChildren = usableModel && amounts?.child === null && firstCheck?.childCount === null;
  const missingPartner = usableModel && firstCheck?.status === "indirect" && amounts?.base === null && parseEuroCents(answers.partnerContribution) === null;
  const childCount = usableModel ? firstCheck?.childCount ?? 0 : 0;
  const childProjection = childCount > 0 && (years.length > 1 || Boolean(first?.childEndErrors.size));
  return <form ref={form} className="retirement-customer avd-savings" data-testid="customer-retirement" noValidate onSubmit={event => {
    event.preventDefault();
    if (!next()) requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  }}>
    <div className="panel avd-savings-sheet">
      <section className="avd-savings-plan" aria-label="Sparplan">
        <h2>Ihr Sparplan</h2>
        {!holdings && <>
          <div className="avd-savings-rate">
            {field("monthly", "Monatsrate in Euro")}
            <input type="range" min={0} max={Math.max(30000, Math.min(1_000_000, Math.ceil((parseEuroCents(capital.monthly) ?? 0) / 100) * 100))}
              step={100} aria-label="Monatsrate einstellen" aria-valuetext={money(parseEuroCents(capital.monthly))}
              value={parseEuroCents(capital.monthly) ?? 0}
              onChange={event => update("monthly", centsInput(Number(event.target.value)))} />
          </div>
          {applicableGoals.length > 0 && payments.status === "valid" && <div className="avd-savings-goals" role="group" aria-label={`Beitragsziele ${year}`}>
            {applicableGoals.filter(([cents]) => cents >= payments.firstOneOff).map(([cents, title]) =>
              <button type="button" className="secondary" key={cents} aria-pressed={plan.contribution?.kind === "target" && payments.goal === cents}
                onClick={() => change(p => setContributionGoal(p, centsInput(cents), "target"))}>
                <strong>{euro(cents).replace(",00", "")}</strong><span>{title}</span>
              </button>)}
          </div>}
          <p className="avd-savings-muted" data-testid="customer-annual">{payments.status === "valid"
            ? <>{payments.months} Monatsraten im Jahr {year}{payments.firstOneOff > 0 && <> · {euro(payments.firstOneOff)} einmalig</>}
              {payments.remainder > 0 && <> · {euro(payments.remainder)} Centausgleich</>}</> : "Der Jahresbeitrag folgt aus Rate und Laufzeit."}</p>
        </>}
        <div className="avd-savings-dates">
          {field("start", "Sparbeginn", "month")}
          {usingAge ? <label className="avd-savings-field">Spar-Endalter
            <input inputMode="numeric" value={timing.endAge} aria-invalid={!timeline}
              onChange={event => changeTiming({ ...timing, endAge: event.target.value })} />
          </label> : !holdings && field("end", "Letzter Sparmonat", "month")}
        </div>
        {usingAge && <div className="avd-savings-end">
          <p>{term?.kind === "regular" ? <>Letzter Sparmonat <strong>{monthLabel(term.last)}</strong></> : paymentError?.message}
            {timing.override && !timeline && <> · bisher {monthLabel(timing.override.month)}</>}</p>
          <div className="avd-savings-birth-month"><label htmlFor={`${id}-birth-month`}>Geburtsmonat</label>
            <select id={`${id}-birth-month`} value={timing.birthMonth} onChange={event => changeTiming({ ...timing, birthMonth: event.target.value })}>
              <option value="">Offen</option>
              {Array.from({ length: 12 }, (_, i) => <option value={i + 1} key={i}>
                {months.format(new Date(Date.UTC(2000, i, 1)))}
              </option>)}
            </select>
          </div>
          {timing.birthMonth === "1" && <small>Januar ist als Modellwert vorbelegt.</small>}
          {timing.override && !timeline && <button className="secondary" type="button" onClick={() => changeTiming({ ...timing, override: null })}>Abgeleitetes Sparende verwenden</button>}
        </div>}
        {canUseAge && !holdings && <button className="avd-savings-link" type="button"
          onClick={() => changeTiming({ ...timing, mode: usingAge ? "dated" : "end_age", directEnd: usingAge,
            birthMonth: timing.birthMonth || "1", override: null })}>
          {usingAge ? "Sparmonat direkt festlegen" : "Sparende aus Alter ableiten"}
        </button>}
        {!canUseAge && !holdings && <p className="avd-savings-muted">Ohne Geburtsjahr gilt der gewählte Sparmonat.</p>}
        {holdings && <p className="avd-savings-muted">Bestandsprojektion ohne laufende Monatsraten.</p>}
        <div className="avd-savings-extra">
          {capital.oneOffEnabled && <div className="avd-savings-dates">
            {field("oneOff", "Einmalzahlung in Euro")}{field("oneOffMonth", "Monat der Einmalzahlung", "month")}
          </div>}
          <button type="button" className="avd-savings-link" onClick={toggleOneOff}>
            {capital.oneOffEnabled ? "Einmalzahlung entfernen" : "+ Einmalzahlung ergänzen"}
          </button>
        </div>
        <div className="retirement-action-row">
          <button type="button" className="secondary" onClick={back}>Zurück zum Fördercheck</button>
          <button type="submit" className="primary">Weiter zum Produktvergleich</button>
        </div>
      </section>
      <section className="avd-savings-result" aria-label="Beitrag und Förderung">
        <h2>Ihr Beitrag {year}</h2>
        <div className="avd-savings-live" aria-live="polite" data-testid="funding-from-a1">
          <p className="avd-savings-total"><span>{totalLabel}</span><strong data-testid="total-inflow">{money(total)}</strong></p>
          {total !== null && total > 0 && <div className="avd-savings-bar" aria-hidden="true">
            <span style={{ flexGrow: ownCents ?? 0 }} />
            {components.map(item => item.cents ? <span key={item.key} data-part={item.key} style={{ flexGrow: item.cents }} /> : null)}
          </div>}
          <dl className="avd-savings-breakdown">
            <div><dt>Eigenbeitrag</dt><dd data-testid="a2-own">{money(ownCents)}</dd></div>
            {usableModel && components.map(item => (item.key !== "bonus" || item.cents === null && firstCheck?.status === "direct" || Boolean(item.cents))
              && <div key={item.key}><dt>{item.title}{item.key === "bonus" && <small> · einmalig</small>}</dt>
                <dd data-testid={item.test}>{item.key === "child" && amounts?.child === null
                  ? item.cents ? `${euro(item.cents)} berechenbar · Rest offen` : "Offen" : money(item.cents)}</dd></div>)}
            {usableModel && amounts?.total != null && <div><dt>Zulagen gesamt</dt><dd data-testid="total-grant">{euro(amounts.total)}</dd></div>}
            {usableModel && amounts && <div><dt>{incomplete ? "Berechenbare Zulagen im Verhältnis zum Eigenbeitrag" : "Förderquote auf den Eigenbeitrag"}</dt>
              <dd>{ownCents ? percent.format(knownGrant / ownCents) : "–"}</dd></div>}
          </dl>
          {draftOnly && <p className="avd-savings-muted">{own?.issue ? ownPaymentIssueText(own.issue) : "Der Jahresbeitrag folgt den erfassten Vertragszahlungen."}</p>}
          {dossier && <p className="avd-savings-muted">Für die Zulagen gelten die Buchungen und Annahmen der Förderakte.</p>}
          {assessed && <p className="avd-savings-muted">Für A4 gilt die Förderbuchung aus der Berateransicht.</p>}
          {insufficientFundingBasis && <p className="avd-savings-muted">{firstCheck?.otherContract
            ? "Die Zulagenzuordnung bei mehreren Verträgen ist offen."
            : (ownCents ?? 0) > 684000 ? "Über 6.840 € jährlich bleibt die Förderung für diesen Vertrag offen."
            : Number(year) < 2027 ? "Das neue Altersvorsorgedepot wird ab 2027 gefördert."
            : "Für die Zulagen fehlen Angaben zur Berechtigung."}</p>}
        </div>
        {missingPartner && <label className="avd-savings-field">Förderfähiger Jahresbeitrag der Partnerin oder des Partners in Euro
          <input inputMode="decimal" value={answers.partnerContribution}
            onChange={event => changeAnswer("partnerContribution", event.target.value)} />
        </label>}
        {missingChildren && (answers.childBenefit === "yes" ? <label className="avd-savings-field">Anzahl Ihnen zugeordneter Kinder
          <input inputMode="numeric" value={answers.assignedChildren} onChange={event => changeAnswer("assignedChildren", event.target.value)} />
        </label> : <label className="avd-savings-field">Kinder mit Kindergeld
          <select value={answers.childBenefit} onChange={event => changeAnswer("childBenefit", event.target.value as RetirementAnswers["childBenefit"])}>
            <option value="">Offen</option><option value="yes">Ja</option><option value="no">Nein</option>
          </select>
        </label>)}
        {usableModel && amounts?.bonus === null && firstCheck?.needsBonusHistory && <label className="avd-savings-field">Berufseinsteigerbonus bereits erhalten?
          <select value={answers.priorBonus} onChange={event => changeAnswer("priorBonus", event.target.value as RetirementAnswers["priorBonus"])}>
            <option value="">Offen</option><option value="yes">Ja</option><option value="no">Nein</option>
          </select>
        </label>}
        {usableModel && amounts?.bonus === null && !canUseAge && <label className="avd-savings-field">Geburtsjahr für den Bonus
          <input inputMode="numeric" placeholder="JJJJ" maxLength={4} value={plan.birthYear} onChange={event => changeBirth(event.target.value)} />
        </label>}
        {usableModel && amounts?.bonus === null && canUseAge && !firstCheck?.needsBonusHistory
          && <small className="avd-savings-muted">Die Angaben zum Bonus lassen sich im Fördercheck ergänzen.</small>}
        {childProjection && <div className="avd-savings-children">
          <small>Ohne Endjahr zählt die Kinderzulage nur im Startjahr.</small>
          {Array.from({ length: childCount }, (_, index) => index + 1).map(child => {
            const fieldId = `${id}-child-end-${child}`;
            const error = first?.childEndErrors.get(child);
            return <div className="avd-savings-field" key={child}>
              <label htmlFor={fieldId}>Letztes Kindergeldjahr{childCount > 1 && ` · Kind ${child}`}</label>
              <input id={fieldId} inputMode="numeric" maxLength={4} placeholder="JJJJ" value={childEndYears[child] ?? ""}
                aria-invalid={Boolean(error)} aria-describedby={error ? `${fieldId}-error` : undefined}
                onChange={event => changeChildEnd(child, event.target.value)} />
              {error && <small className="retirement-field-error" id={`${fieldId}-error`} role="status">{error}</small>}
            </div>;
          })}
        </div>}
        <div className="avd-savings-tax">
          <h3>Zusätzliche Steuerentlastung {year}</h3>
          {canEstimateTax && <label className="avd-savings-field">Grenzsteuersatz bei Einzelveranlagung in %
            <input inputMode="decimal" placeholder="z. B. 35" value={tax} aria-invalid={invalidTax} aria-describedby={invalidTax ? `${id}-tax-error` : undefined}
              onChange={event => changeTax(event.target.value)} />
            {invalidTax && <small className="retirement-field-error" id={`${id}-tax-error`}>Bitte einen Prozentsatz von 0 bis 100 eingeben.</small>}
          </label>}
          <p><strong data-testid="a2-tax">{taxRelief === null ? "Offen" : `ca. ${euro(taxRelief)}`}</strong>
            <small>{canEstimateTax ? "Schätzung nach Anrechnung der Zulagen · außerhalb des Vertrags"
              : firstCheck?.status === "indirect" ? "Dafür sind die Steuer- und Förderdaten beider Personen nötig."
              : "Für eine Schätzung fehlt die Steuer- oder Fördergrundlage."}</small></p>
        </div>
      </section>
    </div>
    <p className="avd-savings-muted avd-savings-note">{usableModel && years.length > 0
      ? <>Unverbindliches Modell. Zulagen fließen rechnerisch zum Ende des jeweiligen Beitragsjahrs oder im letzten Sparmonat zu.
        {years.length > 1 && " Berechtigung und Zuordnung werden für die Folgejahre als gleichbleibend angenommen."}
        {years.some(row => row.year > 2028) && " Ab 2029 wird der geprüfte Regelstand 2028 fortgeschrieben."}</>
      : "Unverbindliche Modellrechnung."}</p>
  </form>;
}
