import { useId, useRef, useState } from "react";
import { directContributionThresholds, newContractContributionLimits } from "../../domain/retirement/direct-grant-rules";
import { centsInput, editCustomerCapital, editMonthlyContribution, setContributionGoal, spreadAnnualContribution, validContributionYear,
  type ChangeCustomerPlan, type CustomerPlan } from "./customer-plan-adapter";
import { euro, parseEuroCents } from "./direct-grant-adapter";
import type { RetirementAnswers } from "./funding-check";
import { monthLabel } from "./premium-chart";
import { ownPaymentIssueText, type effectiveOwnPayments, type timedPaymentBasis } from "./premium-plan-adapter";
import type { TimelineDraft } from "./premium-timeline";
import { additionalTaxRelief, type SavingsFundingYear } from "./savings-funding";

const money = (cents: number | null | undefined) => cents == null ? "Offen" : euro(cents);
const { minimum, fullChild, firstBaseTier, fullBase } = directContributionThresholds;
const shortEuro = (cents: number) => euro(cents).replace(",00", "");
const percent = new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 1 });
const months = new Intl.DateTimeFormat("de-DE", { month: "long", timeZone: "UTC" });

export function RetirementSavings({ plan, timing, basis, own, years, answers, dossier, assessed, advisor, tax, childEndYears, change, changeTiming,
  changeStart, changeAnswer, changeBirth, changeTax, changeChildEnd, back, next }: {
  plan: CustomerPlan; timing: TimelineDraft; basis: ReturnType<typeof timedPaymentBasis>;
  own: ReturnType<typeof effectiveOwnPayments> | null; years: readonly SavingsFundingYear[]; answers: RetirementAnswers;
  dossier: boolean; assessed: string | null; advisor: boolean; tax: string; childEndYears: Readonly<Record<number, string>>;
  change: ChangeCustomerPlan; changeTiming: (draft: TimelineDraft) => void; changeStart: (month: string) => void;
  changeAnswer: <K extends keyof RetirementAnswers>(key: K, value: RetirementAnswers[K]) => void;
  changeBirth: (value: string) => void; changeTax: (value: string) => void; changeChildEnd: (child: number, value: string) => void;
  back: () => void; next: () => boolean;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [editingChildCount, setEditingChildCount] = useState(false);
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
  const usableModel = !dossier && !assessed && !holdings;
  const knownGrant = usableModel ? components.reduce((sum, item) => sum + (item.cents ?? 0), 0) : 0;
  const incomplete = amounts == null || amounts.total === null;
  const total = ownCents === null || !Number.isSafeInteger(ownCents + knownGrant) ? null : ownCents + knownGrant;
  const totalLabel = dossier || assessed || holdings ? "Eigenbeitrag" : incomplete && ownCents !== null
    ? "Eigenbeitrag und berechenbare Zulagen" : "Gesamtbeitrag";
  const draftOnly = Boolean(own?.usesDossier || own?.issue || own?.booked.length);
  const canUseAge = validContributionYear(plan.birthYear) && plan.birthYear <= capital.start.slice(0, 4);
  const usingAge = timing.mode === "end_age";
  const firstCheck = first?.check;
  const isNewContract = plan.evidence.regime !== "old" && plan.evidence.contract !== "multiple"
    && plan.evidence.contract !== "transition_unconfirmed" && !answers.otherContract;
  const rule = firstCheck?.rule ?? (Number(year) >= 2028 ? "estg-2028-v1" : Number(year) === 2027 ? "estg-2027-v1" : null);
  const annualLimit = rule && isNewContract && !dossier && !draftOnly ? newContractContributionLimits[rule] : null;
  const monthly = payments.status === "valid" ? payments.monthly : parseEuroCents(capital.monthly) ?? 0;
  // A range describes the checked contribution frame. The free input can keep
  // a broader draft, including a rate entered before the payment basis changed.
  const remaining = payments.status === "valid" ? payments.months : 12;
  const oneOff = payments.status === "valid" ? payments.firstOneOff : 0;
  const sliderLimit = annualLimit === null ? 100000 : spreadAnnualContribution(annualLimit, oneOff, remaining).monthly;
  const rangeMax = Math.max(sliderLimit, monthly);
  const canPlanGoals = !dossier && !holdings && !draftOnly;
  const canOfferFundingTargets = firstCheck?.eligible && !firstCheck.otherContract && isNewContract && canPlanGoals;
  const direct = canOfferFundingTargets && firstCheck?.status === "direct";
  const reviewedChildren = plan.evidence.children.filter(child => !child.removedFromReview);
  const reviewedChild = canPlanGoals && isNewContract && firstCheck?.status === "open"
    && answers.childBenefit !== "no" && plan.funding === "checked" && plan.children === "yes"
    && plan.evidence.year === Number(year) && plan.evidence.entitlement === "direct_confirmed"
    && plan.evidence.regime === "new_confirmed" && plan.evidence.contract === "single_eligible_confirmed"
    && plan.evidence.childrenStatus === "assigned_confirmed" && reviewedChildren.length > 0
    && reviewedChildren.every(child => child.status === "eligible_assigned_confirmed");
  const goals = [
    ...(canOfferFundingTargets ? [[minimum, "Mindestbeitrag"]] as const : []),
    ...(!first?.childAssignmentConflict && (direct && first && first.childIds.length > 0 || reviewedChild) ? [[fullChild, "Kinderzulage voll"]] as const : []),
    ...(direct ? [[firstBaseTier, "Erste Förderstufe"], [fullBase, "Volle Grundzulage"]] as const : []),
    ...(annualLimit !== null && canPlanGoals ? [[annualLimit, "Höchstbeitrag"]] as const : []),
  ];
  const laterOverLimit = annualLimit === null ? undefined : years.slice(1).find(row =>
    row.own !== null && row.check.rule && row.own > newContractContributionLimits[row.check.rule]);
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
  const insufficientFundingBasis = usableModel && !amounts && first !== undefined;
  const missingChildren = Boolean(usableModel && firstCheck?.eligible && !firstCheck.otherContract
    && firstCheck.childCount === null && payments.status === "valid" && (annualLimit === null || payments.total <= annualLimit));
  const missingPartner = usableModel && firstCheck?.status === "indirect" && !firstCheck.otherContract
    && parseEuroCents(answers.partnerContribution) === null;
  const childCount = usableModel ? firstCheck?.childCount ?? 0 : 0;
  const childProjection = childCount > 0 && (years.length > 1 || Boolean(first?.childEndErrors.size));
  return <form ref={form} className="retirement-customer avd-savings" data-testid="customer-retirement" noValidate onSubmit={event => {
    event.preventDefault();
    if (!next()) requestAnimationFrame(() => {
      const field = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      const details = field?.closest("details");
      if (details) details.open = true;
      field?.focus();
    });
  }}>
    <div className="panel avd-savings-sheet">
      <section className="avd-savings-plan" aria-label="Sparplan">
        <h2>Ihr Sparplan</h2>
        {!holdings && <>
          <div className="avd-savings-rate">
            {field("monthly", "Monatsrate in Euro")}
            <input type="range" min={0} max={rangeMax} step={1}
              aria-label="Monatsrate einstellen" aria-valuetext={money(monthly)}
              value={monthly} disabled={rangeMax === 0}
              onKeyDown={event => {
                const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
                if (!direction) return;
                event.preventDefault();
                update("monthly", centsInput(Math.min(rangeMax, Math.max(0, monthly + 100 * direction))));
              }}
              onChange={event => update("monthly", centsInput(Number(event.target.value)))} />
          </div>
          {goals.length > 0 && payments.status === "valid" && <div className="avd-savings-goals" role="group" aria-label={`Beitragsziele ${year}`}>
            {goals.map(([cents, title]) => {
              const selected = plan.contribution?.kind === "target" && payments.goal === cents;
              if (cents < oneOff && !selected && !(cents === fullChild && (annualLimit === null || oneOff <= annualLimit))) return null;
              const { monthly: amount } = spreadAnnualContribution(cents, oneOff, remaining);
              const annual = Math.max(cents, oneOff);
              return <button type="button" className="secondary" key={title} aria-pressed={selected}
                aria-label={`${title}, ${shortEuro(amount)} pro Monat, Jahresziel ${shortEuro(cents)}${annual > cents ? `, wirksam ${shortEuro(annual)} pro Jahr` : ""}`}
                onClick={() => change(p => setContributionGoal(p, centsInput(cents), "target"))}>
                <span>{title}</span>
                <strong>{shortEuro(amount)} <small>/ Monat</small></strong>
                <small>{shortEuro(annual)} / Jahr{annual > cents && <> · Ziel {shortEuro(cents)}</>}</small>
              </button>;
            })}
          </div>}
          <div className="avd-savings-payment-note" data-testid="contribution-explanation">
            <p className="avd-savings-muted" data-testid="customer-annual">{own?.issue ? ownPaymentIssueText(own.issue) : payments.status === "valid"
              ? <>{draftOnly && ownCents !== null ? <><strong>{euro(ownCents)}</strong> Eigenbeitrag {year} aus Vertragszahlungen · </>
                : !draftOnly && <><strong>{euro(payments.total)}</strong> Eigenbeitrag {year} · </>}
                {payments.months} Monatsraten{draftOnly && " im Entwurf"}{oneOff > 0 && <> · {euro(oneOff)} einmalig</>}
                {payments.remainder > 0 && <> · {euro(payments.remainder)} Centausgleich im Monat {payments.remainderMonth}</>}</>
              : "Der Jahresbeitrag folgt aus Rate und Laufzeit."}</p>
            {payments.status === "valid" && payments.goal !== null && oneOff > payments.goal && <p className="avd-open" role="status">
              Die Einmalzahlung überschreitet Ihr Jahresziel. Die Einmalzahlung von {euro(oneOff)} bleibt erhalten. Die Monatsrate beträgt {euro(payments.monthly)}.
            </p>}
            {canOfferFundingTargets && ownCents !== null && ownCents < minimum && <p className="avd-savings-muted">
              Zum Jahresmindestbeitrag fehlen {euro(minimum - ownCents)}.
            </p>}
            {annualLimit !== null && ownCents !== null && ownCents > annualLimit && <p className="avd-open" role="status">
              Der Eigenbeitrag {year} liegt über {euro(annualLimit)}. Die Förderung bleibt offen.
            </p>}
            {laterOverLimit && <p className="avd-open" role="status">Die geplanten Zahlungen überschreiten {laterOverLimit.year} den Jahresrahmen. Die Förderung für dieses Jahr bleibt offen.</p>}
          </div>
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
            <select id={`${id}-birth-month`} value={timing.birthMonth}
              onChange={event => changeTiming({ ...timing, birthMonth: event.target.value, birthMonthAssumed: false })}>
              <option value="">Offen</option>
              {Array.from({ length: 12 }, (_, i) => <option value={i + 1} key={i}>
                {months.format(new Date(Date.UTC(2000, i, 1)))}
              </option>)}
            </select>
          </div>
          {timing.birthMonthAssumed && <small>Januar ist als Modellwert vorbelegt.</small>}
          {timing.override && !timeline && <button className="secondary" type="button" onClick={() => changeTiming({ ...timing, override: null })}>Abgeleitetes Sparende verwenden</button>}
        </div>}
        {canUseAge && !holdings && <button className="avd-savings-link" type="button"
          onClick={() => changeTiming({ ...timing, mode: usingAge ? "dated" : "end_age", directEnd: usingAge,
            birthMonth: timing.birthMonth || "1", birthMonthAssumed: !timing.birthMonth || Boolean(timing.birthMonthAssumed), override: null })}>
          {usingAge ? "Sparmonat direkt festlegen" : "Sparende aus Alter ableiten"}
        </button>}
        {!canUseAge && !holdings && <p className="avd-savings-muted">Ohne Geburtsjahr gilt der gewählte Sparmonat.</p>}
        {holdings && <p className="avd-savings-muted" data-testid="customer-annual">
          <span data-testid="contribution-optimizer">Bestandsprojektion ohne laufende Monatsraten. Ihr Beitragsentwurf bleibt erhalten.</span>
          {own?.issue && <> {ownPaymentIssueText(own.issue)}</>}
        </p>}
        {basis.issue && !usingAge && <p className="avd-open" role="status">{basis.issue}</p>}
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
            {usableModel && first && components.map(item => (item.key !== "bonus" || item.cents === null && firstCheck?.status === "direct" || Boolean(item.cents))
              && <div key={item.key}><dt>{item.title}{item.key === "bonus" && <small> · einmalig</small>}</dt>
                <dd data-testid={item.test}>{item.key === "child" && amounts?.child === null
                  ? item.cents ? `${euro(item.cents)} berechenbar · Rest offen` : "Offen" : money(item.cents)}</dd></div>)}
            {usableModel && amounts?.total != null && <div><dt>Zulagen gesamt</dt><dd data-testid="total-grant">{euro(amounts.total)}</dd></div>}
            {usableModel && amounts && <div><dt>{incomplete ? "Berechenbare Zulagen im Verhältnis zum Eigenbeitrag" : "Förderquote auf den Eigenbeitrag"}</dt>
              <dd>{ownCents ? percent.format(knownGrant / ownCents) : "–"}</dd></div>}
          </dl>
          {draftOnly && !own?.issue && <p className="avd-savings-muted">Der Jahresbeitrag folgt den erfassten Vertragszahlungen.</p>}
          {dossier && <p className="avd-savings-muted">Für die Zulagen gelten die Buchungen und Annahmen der Förderakte.</p>}
          {assessed && <p className="avd-savings-muted">Für A4 gilt die gewählte Förderbuchung im Monat {monthLabel(assessed)}.</p>}
          {usableModel && first?.eligibilityDenied && <p className="avd-savings-muted">Die fachliche Prüfung ergibt keine Förderberechtigung.</p>}
          {usableModel && !first?.eligibilityDenied && first?.childAssignmentConflict
            && <p className="avd-savings-muted">Die Kinderzuordnung ist widersprüchlich.</p>}
          {insufficientFundingBasis && (annualLimit === null || (ownCents ?? 0) <= annualLimit) && <p className="avd-savings-muted">{firstCheck?.otherContract
            ? "Die Zulagenzuordnung bei mehreren Verträgen ist offen."
            : Number(year) < 2027 ? "Das neue Altersvorsorgedepot wird ab 2027 gefördert."
            : "Für die Zulagen fehlen Angaben zur Berechtigung."}</p>}
        </div>
        {missingPartner && <label className="avd-savings-field">Förderfähiger Jahresbeitrag der Partnerin oder des Partners in Euro
          <input inputMode="decimal" value={answers.partnerContribution}
            onChange={event => changeAnswer("partnerContribution", event.target.value)} />
        </label>}
        {(missingChildren || editingChildCount) && (answers.childBenefit === "yes" ? <label className="avd-savings-field">Anzahl Ihnen zugeordneter Kinder
          <input inputMode="numeric" value={answers.assignedChildren} onFocus={() => setEditingChildCount(true)}
            onBlur={() => setEditingChildCount(false)} onChange={event => changeAnswer("assignedChildren", event.target.value)} />
        </label> : <div className="avd-savings-field">
          <label htmlFor={`${id}-child-benefit`}>Kinder mit Kindergeld</label>
          <select id={`${id}-child-benefit`} value={answers.childBenefit}
            onChange={event => changeAnswer("childBenefit", event.target.value as RetirementAnswers["childBenefit"])}>
            <option value="">Offen</option><option value="yes">Ja</option><option value="no">Nein</option>
            {answers.childBenefit === "unknown" && <option value="unknown">Noch offen</option>}
          </select>
        </div>)}
        {usableModel && amounts?.bonus === null && firstCheck?.needsBonusHistory && <div className="avd-savings-field">
          <label htmlFor={`${id}-prior-bonus`}>Berufseinsteigerbonus bereits erhalten?</label>
          <select id={`${id}-prior-bonus`} value={answers.priorBonus}
            onChange={event => changeAnswer("priorBonus", event.target.value as RetirementAnswers["priorBonus"])}>
            <option value="">Offen</option><option value="yes">Ja</option><option value="no">Nein</option>
            {answers.priorBonus === "unknown" && <option value="unknown">Noch offen</option>}
          </select>
        </div>}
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
          {canEstimateTax && <details className="avd-savings-info"><summary>Was ist der Grenzsteuersatz?</summary>
            <p>Der Grenzsteuersatz gibt an, wie viel Einkommensteuer auf den nächsten Euro zu versteuerndes Einkommen entfällt.</p>
          </details>}
          <p><strong className="avd-savings-tax-amount" data-testid="a2-tax">{taxRelief === null ? "Offen" : `ca. ${euro(taxRelief)}`}</strong>
            <small>{canEstimateTax ? "Schätzung nach Anrechnung der Zulagen · außerhalb des Vertrags"
              : firstCheck?.status === "indirect" ? "Dafür sind die Steuer- und Förderdaten beider Personen nötig."
              : "Für eine Schätzung fehlt die Steuer- oder Fördergrundlage."}</small></p>
        </div>
      </section>
    </div>
    <p className="avd-savings-muted avd-savings-note">{usableModel && years.length > 0
      ? <>Unverbindliches Modell. Zulagen zum Jahresende oder im letzten Sparmonat.
        {years.length > 1 && " Berechtigung und Zuordnung gelten im Modell auch für Folgejahre."}
        {years.some(row => row.year > 2028) && " Ab 2029 gilt im Modell der Regelstand 2028."}</>
      : "Unverbindliche Modellrechnung."}</p>
    {!holdings && (advisor || paymentError?.field === "annual") && <details className="avd-savings-annual" open={!advisor || undefined}>
      <summary>Jahresziel direkt eingeben</summary>
      <label className="avd-savings-field">Jahresziel für das erste Kalenderjahr in Euro
        <input data-testid="customer-annual-input" inputMode="decimal" aria-invalid={paymentError?.field === "annual"}
          aria-describedby={`${id}-annual-help`} value={plan.contribution?.annual ?? (payments.status === "valid" ? centsInput(payments.total) : "")}
          onChange={event => { const annual = event.target.value; change(p => setContributionGoal(p, annual, "annual")); }} />
      </label>
      <small id={`${id}-annual-help`}>{paymentError?.field === "annual" ? paymentError.message
        : "Die Monatsrate ergibt sich aus Jahresziel, Einmalzahlung und verbleibenden Raten."}</small>
    </details>}
  </form>;
}
