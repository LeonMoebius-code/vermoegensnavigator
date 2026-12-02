import { useId, useState } from "react";
import { directGrantRuleContext } from "../../domain/retirement/direct-grant-rules";
import { euro, hasAssignmentConflict, invalidateGrantChildren, invalidateGrantReview, type GrantDraft } from "./direct-grant-adapter";
import { conditionalBaseGrant, customerGrant, paymentYear, type ChangeCustomerPlan, type CustomerPlan } from "./customer-plan-adapter";
import { DEFAULT_TIMELINE_DRAFT, type TimelineDraft } from "./premium-timeline";
import { deriveFunding, claimVersion } from "../../domain/retirement/premium-funding";
import { boundFundingRegister, currentBoundFunding, type effectiveOwnPayments, type timedPaymentBasis, type BoundFundingEvidence } from "./premium-plan-adapter";

export function RetirementAdvisorFunding({ plan, change, fundingSelection = null, chooseFunding, timing = DEFAULT_TIMELINE_DRAFT,
  boundFunding = null, basis, own, modeled = false, childAnswerKnown = false, modeledChildCount = null }: {
  plan: CustomerPlan; change: ChangeCustomerPlan;
  fundingSelection?: string | null; chooseFunding?: (month: string | null) => boolean;
  timing?: TimelineDraft; boundFunding?: BoundFundingEvidence | null;
  basis: ReturnType<typeof timedPaymentBasis>; own?: ReturnType<typeof effectiveOwnPayments> | null; modeled?: boolean; childAnswerKnown?: boolean; modeledChildCount?: number | null;
}) {
  const prefix = useId();
  const [modelBooking, setModelBooking] = useState<string | null>(fundingSelection);
  const [bookingError, setBookingError] = useState(false);
  const id = (key: string) => `${prefix}-${key}`;
  const samePersonYear = (current: CustomerPlan) => current.birthYear === plan.birthYear
    && current.evidence.year === plan.evidence.year
    && paymentYear(current.capital.start) === String(plan.evidence.year);
  const evidence = <K extends keyof GrantDraft>(key: K, value: GrantDraft[K]) => change(current => {
    if (current.evidence[key] === value) return current;
    if (key === "contributionConfirmed" && value === true && (!samePersonYear(current) || current.evidence !== plan.evidence)) return current;
    // A positive legal assessment only applies to the rendered person and year.
    if ((key === "entitlement" && value === "direct_confirmed" || key === "regime" && value === "new_confirmed"
      || key === "contract" && value === "single_eligible_confirmed")
      && !samePersonYear(current)) return current;
    const next = { ...current.evidence, [key]: value };
    if (key === "entitlement" || key === "regime" || key === "contract") next.contributionConfirmed = false;
    if (key === "entitlement") {
      if (value === "ineligible" || value === "unconfirmed" && current.evidence.entitlement === "ineligible") next.entitlementDenied = true;
      else if (value !== "unconfirmed") delete next.entitlementDenied;
    }
    if (key === "regime" || key === "contract") Object.assign(next, invalidateGrantChildren(current.evidence));
    return { ...current, evidence: next };
  });
  const updateFunding = (funding: CustomerPlan["funding"]) => change(current => funding === current.funding
    ? current : { ...current, funding, evidence: invalidateGrantReview(current.evidence) });
  const updateChildren = (children: CustomerPlan["children"]) => change(current => children === current.children ? current : {
    ...current, children, evidence: { ...current.evidence, ...invalidateGrantChildren(current.evidence) },
  });
  const confirmNoChildren = (checked: boolean) => change(current => {
    if (current.children !== "no" || checked && (!samePersonYear(current) || current.evidence !== plan.evidence)) return current;
    const { children } = current.evidence;
    // Keep disputed assignments in their original positions so a later inclusion reopens them.
    const lastDispute = children.reduce((last, child, index) => hasAssignmentConflict(child) ? index : last, -1);
    const retained = children.slice(0, lastDispute + 1).map(child => hasAssignmentConflict(child) || child.removedFromReview
      ? child : { ...child, removedFromReview: { modeledChildCount } });
    return { ...current, evidence: { ...current.evidence, childrenStatus: checked ? "none_confirmed" : "unconfirmed", children: retained } };
  });
  const sameChildContext = (current: CustomerPlan) => current.children === plan.children
    && samePersonYear(current) && current.funding === plan.funding
    && current.evidence.entitlement === plan.evidence.entitlement
    && current.evidence.regime === plan.evidence.regime && current.evidence.contract === plan.evidence.contract;
  const updateChild = (id: string, status: GrantDraft["children"][number]["status"]) => change(current => {
    const child = current.evidence.children.find(c => c.id === id);
    if (current.children !== "yes" || !child || child.removedFromReview || child.status === status) return current;
    if (status === "eligible_assigned_confirmed" && (!sameChildContext(current)
      || child.status !== plan.evidence.children.find(c => c.id === id)?.status)) return current;
    const assignmentConflict = status === "conflicting_assignment"
      || status !== "eligible_assigned_confirmed" && hasAssignmentConflict(child);
    return { ...current, evidence: { ...current.evidence,
      childrenStatus: current.evidence.childrenStatus === "conflicting" ? "conflicting" : "assigned_confirmed",
      children: current.evidence.children.map(c => c.id === id ? { id, status, ...(assignmentConflict ? { assignmentConflict: true } : {}) } : c) } };
  });
  const removeChild = (id: string) => change(current => {
    const { children } = current.evidence;
    const position = children.findIndex(child => child.id === id && !child.removedFromReview);
    if (position === -1) return current;
    // Keep the affected positions stable until their assignments are resolved.
    const retainPosition = children.slice(position).some(hasAssignmentConflict);
    return { ...current, evidence: { ...current.evidence, children: retainPosition
      ? children.map((child, index) => index === position ? { ...child, removedFromReview: { modeledChildCount } } : child)
      : children.filter(child => child.id !== id) } };
  });
  const addChild = () => {
    const id = crypto.randomUUID();
    change(current => {
      if (current.children !== "yes") return current;
      const children = [...current.evidence.children];
      const position = children.findIndex(child => child.removedFromReview);
      const previouslyDisputed = position !== -1 && hasAssignmentConflict(children[position]!);
      const child: GrantDraft["children"][number] = { id, status: "assignment_unconfirmed",
        ...(previouslyDisputed ? { assignmentConflict: true } : {}) };
      if (position === -1) children.push(child);
      else children[position] = child;
      return { ...current, evidence: { ...current.evidence, children,
        childrenStatus: current.evidence.childrenStatus === "conflicting" ? "conflicting" : "assigned_confirmed" } };
    });
  };
  const { timeline, effective, issue } = basis;
  const holdings = timing.mode === "holdings_only";
  const endIssue = { status: "review_required" as const, message: issue ?? "Bestandsprojektion: Keine regulären Beiträge oder daraus abgeleitete Förderannahme aktiv." };
  const grant = !effective || holdings ? endIssue : customerGrant(effective, modeledChildCount);
  const possible = !effective || holdings ? endIssue : conditionalBaseGrant(effective);
  const year = plan.capital.start.slice(0, 4);
  const importedCurrent = !own?.issue && currentBoundFunding(plan, timeline, boundFunding ?? null);
  const fiscalYear = /^\d{4}$/.test(year) && year >= "0100";
  const from = timeline && timeline.valuationStart > year + "-01" ? timeline.valuationStart : year + "-01";
  const through = timeline && timeline.valuationEnd < year + "-12" ? timeline.valuationEnd : year + "-12";
  const funding = boundFunding && timeline && fiscalYear && from <= through && deriveFunding(
    boundFundingRegister(plan, timeline, boundFunding, own?.issue ?? null),
    { from, through, lastFundingYear: null },
  );
  const historical = funding ? funding.perspectives.NUR_BELEGTE_HISTORIE : null;
  const combined = funding && timeline ? funding.perspectives.BEDINGT_KOMBINIERT : null;
  const sum = (payments: readonly { cents: number }[]) => {
    const total = payments.reduce((result, event) => result + BigInt(event.cents), 0n);
    const amount = Number(total);
    return Number.isSafeInteger(amount) ? euro(amount) : "Offen";
  };
  const claims = new Map(boundFunding?.data.register.claims.map(claim => [claimVersion(claim), claim]));
  const components = { base: "Grundzulage", child: "Kinderzulage", bonus: "Berufseinsteigerbonus · einmalig" } as const;
  const rules = year === "2027" || year === "2028" ? directGrantRuleContext(year === "2027" ? "estg-2027-v1" : "estg-2028-v1") : null;
  const legalSelect = <K extends keyof GrantDraft>(key: K, label: string, choices: readonly (readonly [string, string])[]) => <div className="retirement-capital-field">
    <label htmlFor={id(`evidence-${key}`)}>{label}</label><select id={id(`evidence-${key}`)} value={String(plan.evidence[key])}
      onChange={e => evidence(key, e.target.value as GrantDraft[K])}>{choices.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select>
  </div>;

  const inYear = (event: { month: string }) => event.month.slice(0, 4) === year;
  return <>
    <details className="retirement-customer-details">
      <summary>Beraterprüfung: Förderung und Sonderfälle</summary>
      <div className="retirement-form">
        <p>Beruf, Familienstand und Geburtsjahr ersetzen keine fachliche Prüfung von Berechtigung, Vertrag und Kinderzuordnung für {year}.</p>
        <label htmlFor={id("funding")}>Wurde Ihre Förderberechtigung bereits geklärt?</label>
        <select id={id("funding")} value={plan.funding} onChange={e => updateFunding(e.target.value as CustomerPlan["funding"])}>
          <option value="open">Noch nicht</option><option value="checked">Ja – gesonderte Prüfung erforderlich</option><option value="special">Unklarer Sonderfall</option>
        </select>
        {!childAnswerKnown && <>
          <label htmlFor={id("children")}>Gibt es Kinder, für die eine Kinderzulage infrage kommt?</label>
          <select id={id("children")} value={plan.children} onChange={e => updateChildren(e.target.value as CustomerPlan["children"])}>
            <option value="unknown">Unklar</option><option value="no">Nein</option><option value="yes">Ja</option>
          </select>
        </>}
        {legalSelect("entitlement", "Geprüfte unmittelbare Berechtigung", [["unconfirmed", "Noch zu prüfen"], ["direct_confirmed", "Für Person und Jahr fachlich bestätigt"], ["indirect", "Mittelbare Berechtigung"], ["ineligible", "Nicht berechtigt"]])}
        {legalSelect("regime", "Geprüfte Förderregelung", [["unconfirmed", "Noch zu prüfen"], ["new_confirmed", "Neues Regime einschließlich etwaigem Wechsel fachlich bestätigt"], ["old", "Altes Riester-Regime"]])}
        {legalSelect("contract", "Geprüfte Vertragszuordnung", [["unconfirmed", "Noch zu prüfen"], ["single_eligible_confirmed", "Genau ein zulässiger Vertrag fachlich bestätigt"], ["multiple", "Mehrere Verträge"], ["transition_unconfirmed", "Übergang offen"]])}
        {plan.children === "no" ? <label className="retirement-checkbox"><input type="checkbox" checked={plan.evidence.childrenStatus === "none_confirmed"}
          onChange={e => confirmNoChildren(e.target.checked)} />Für Person und Jahr geprüft: keine einzubeziehenden Kinder</label> : plan.children === "yes" ? <fieldset><legend>Kinder einzeln prüfen</legend>
          {plan.evidence.children.map((child, i) => !child.removedFromReview && <div className="retirement-child" key={child.id}><label htmlFor={id(child.id)}>Kind {i + 1}: Förderfähigkeit und Zuordnung</label>
            <select id={id(child.id)} value={child.status} onChange={e => updateChild(child.id, e.target.value as typeof child.status)}>
              <option value="assignment_unconfirmed">Noch zu prüfen</option><option value="eligible_assigned_confirmed">Für Person und Jahr fachlich bestätigt</option><option value="conflicting_assignment">Widersprüchliche Zuordnung</option><option value="eligibility_unconfirmed">Förderfähigkeit offen</option>
            </select><button type="button" onClick={() => removeChild(child.id)}>Kind {i + 1} entfernen</button>
          </div>)}
          <button type="button" onClick={addChild}>Kind zur Prüfung hinzufügen</button>
        </fieldset> : <p>Die Kinderfrage ist noch offen. Es wird keine kinderlose Förderkonstellation angenommen.</p>}
        <label className="retirement-checkbox"><input type="checkbox" checked={plan.evidence.contributionConfirmed} onChange={e => evidence("contributionConfirmed", e.target.checked)} />Den geplanten Jahres-Eigenbeitrag für Person, Vertrag und Jahr fachlich als förderfähig geprüft</label>
        {grant.status !== "calculated" && <p data-testid="grant-review-message">Prüfhinweis: {grant.status === "unsupported" ? "Derzeit nicht unterstützt. " : "Fachlich prüfen. "}{grant.message}</p>}
      </div>
      {!boundFunding && (grant.status === "calculated" ? <div data-testid="grant-result" className="retirement-form">
        <p className="retirement-state">Geprüfte Eingaben · regelbasiert modelliert</p>
        <dl className="retirement-funding-totals">
          <div><dt>Grundzulage</dt><dd data-testid="customer-base-grant">{euro(grant.result.baseGrantCents)}</dd></div>
          {grant.result.childGrants.map((child, i) => <div key={child.childId}><dt>Kinderzulage Kind {i + 1}</dt><dd data-testid="child-grant">{euro(child.grantCents)}</dd></div>)}
          <div><dt>Summe Kinderzulagen</dt><dd>{euro(grant.result.childrenGrantCents)}</dd></div>
          <div><dt>Geprüfte Zulagen insgesamt</dt><dd data-testid="advisor-total-grant">{euro(grant.result.totalGrantCents)}</dd></div>
          <div><dt>Eigenbeitrag mit geprüften Zulagen</dt><dd data-testid="advisor-total-inflow">{euro(grant.annualCents + grant.result.totalGrantCents)}</dd></div>
        </dl>
        <dl className="retirement-funding-totals"><div><dt>Berufseinsteigerbonus · einmalig</dt><dd>Gesondert prüfen</dd></div></dl>
        <p>Diese gesonderte Förderprüfung enthält keinen Einmalbonus.</p>
        {chooseFunding && <details className="avd-disclosure avd-booking-panel">
          <summary>Förderbuchung für die Kapitalentwicklung</summary>
          <label htmlFor={id("model-booking")}>Angenommener Buchungsmonat der Förderung</label>
          <input id={id("model-booking")} type="month" value={modelBooking ?? `${Number(year) + 1}-06`}
            aria-invalid={bookingError} onChange={event => {
              setModelBooking(event.target.value); setBookingError(false);
              if (fundingSelection) chooseFunding(null);
            }} />
          <button type="button" className="secondary" disabled={timing.mode === "holdings_only"} onClick={() => setBookingError(!chooseFunding(modelBooking ?? `${Number(year) + 1}-06`))}>
            Förderannahme im Kapitalmodell verwenden
          </button>
          {fundingSelection && <button type="button" className="secondary" onClick={() => chooseFunding(null)}>Förderannahme abwählen</button>}
          {bookingError && <p role="alert">Bitte einen Buchungsmonat ab dem Beitragsjahr wählen.</p>}
        </details>}
        {fundingSelection && <p role="status">A4 übernimmt die gewählte Förderannahme · {fundingSelection}.</p>}
      </div> : !modeled && <>
        <p className="retirement-state" data-testid="customer-grant-status">Gemeinsam prüfen</p>
        {possible.status === "calculated" ? <div data-testid="conditional-funding">
          <h3>Förderung · bedingtes Beispiel</h3>
          <p>Bei unmittelbarer Berechtigung, neuem Förderregime und einem zulässigen Vertrag wären <strong data-testid="conditional-base-grant">{euro(possible.result.baseGrantCents)}</strong> Grundzulage möglich.</p>
          <p>Kinderzulagen und Einmalbonus werden gesondert geprüft. Das Kapitalmodell übernimmt dieses bedingte Szenario nicht automatisch.</p>
        </div> : <p data-testid="conditional-funding-status">{possible.message}</p>}
      </>)}
    </details>
    {boundFunding && <details className="retirement-customer-details">
      <summary>Belegte und modellierte Beträge</summary>
      {own && <dl className="retirement-funding-totals" aria-label="Eigenzahlungen nach Herkunft">
        <div><dt>Belegte Eigenzahlungen im Modellfenster {year}</dt><dd>{sum(own.booked.filter(inYear))}</dd></div>
        <div><dt>Geplante Eigenzahlungen im Modellfenster {year}</dt><dd>{sum(own.planned.filter(inYear))}</dd></div>
      </dl>}
      {!importedCurrent && <p className="avd-open" role="status">{own?.issue ? "Die Fördergrundlage ist offen." : "Die Förderprüfung ist veraltet."} Belegte Buchungen bleiben erhalten.</p>}
      {historical && <dl className="retirement-funding-totals">
        <div><dt>Belegte Buchungen im Kalenderjahr</dt><dd>{historical.issues.length ? "Offen" : historical.payments.length ? sum(historical.payments) : "Keine Buchungen im Zeitraum"}</dd></div>
        <div><dt>Vertragszulagen einschließlich gewählter Annahmen</dt><dd>{combined && combined.issues.length === 0 ? sum(combined.payments) + " · modelliert" : "Offen"}</dd></div>
      </dl>}
      {combined && combined.issues.length > 0 && <p className="avd-open" role="status">Der vollständige Förderzufluss bleibt offen. Prüfen Sie Anspruch, Vertragszuordnung und mögliche Rückbuchungen.</p>}
      {importedCurrent && <ul className="avd-funding-components">{boundFunding.data.people.filter(person => String(person.year) === year).flatMap(person =>
        person.claims.map((claim, i) => <li key={claimVersion(claim) + i}><strong>{components[claim.key.component]}</strong>
          <span>{claim.amount ? euro(claim.amount.cents) + (claim.amount.evidence.class === "B" ? " · belegt" : " · bedingt") : "Offen"}</span>
          <small>Personenbezogener Anspruch · {person.personId}</small></li>))}</ul>}
      {historical && historical.payments.length > 0 && <details className="avd-disclosure"><summary>Belegter Anteil nach Buchungsmonat</summary>
        <ul>{historical.payments.map(event => {
          const claim = "claimVersion" in event ? claims.get(String(event.claimVersion)) : undefined;
          return <li key={event.id}>{event.month} · {claim ? components[claim.key.component] : "Zulage"} · {event.contractId ?? "Vertrag offen"} · {euro(event.cents)}</li>;
        })}</ul>
      </details>}
    </details>}
    <details className="retirement-help"><summary>Regelstand und Quellen</summary>
      {rules ? <><p>Beitragsjahr {rules.contributionYear} · {rules.id} · geprüft am {rules.checkedOn} · {rules.calculationVersion}</p>
        <ul>{rules.sources.map(source => <li key={source}><a href={source} target="_blank" rel="noreferrer">{source}</a></li>)}</ul></> : <p>Für dieses Jahr liegt hier kein geprüfter Förderregelstand vor.</p>}
    </details>
  </>;
}
