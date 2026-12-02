import { useEffect, useId, useRef } from "react";
import { incompleteYearMessage, validBirthYear, validContributionYear, type CustomerPlan } from "./customer-plan-adapter";
import { changeYear, euro, parseEuroCents } from "./direct-grant-adapter";
import { occupationalQuestion, type FundingCheck, type RetirementAnswers } from "./funding-check";

export function invalidateAnswer(plan: CustomerPlan, key: keyof RetirementAnswers): CustomerPlan {
  const e = plan.evidence;
  const children = () => ({ childrenStatus: "unconfirmed" as const, children: e.children.map(c => ({ ...c, status: "assignment_unconfirmed" as const })) });
  if (key === "year") return { ...plan, evidence: changeYear(e, e.year) };
  if (key === "childBenefit" || key === "assignedChildren") return { ...plan, evidence: { ...e, ...children() } };
  if (key === "otherContract") return { ...plan, evidence: { ...e, regime: "unconfirmed", contract: "unconfirmed", contributionConfirmed: false, ...children() } };
  if (key === "priorBonus" || key === "birthdayAfterJanuaryFirst") return plan;
  return { ...plan, evidence: { ...e, entitlement: "unconfirmed", contributionConfirmed: false,
    ...(key === "household" || key === "partner" ? children() : {}) } };
}

export function RetirementInformation({ riester = false }: { riester?: boolean }) {
  return <section className="panel retirement-information" aria-label={riester ? "Orientierung zum bestehenden Riester-Vertrag" : "Das Altersvorsorgedepot verstehen"}>
    <p className="eyebrow">{riester ? "BESTEHENDE VORSORGE" : "NEUES FÖRDERREGIME AB 2027"}</p>
    <h2>{riester ? "Ihren Riester-Vertrag richtig einordnen" : "Das Altersvorsorgedepot kurz erklärt"}</h2>
    {riester ? <><p>Bei einem bestehenden Riester-Vertrag prüfen wir die bisherigen Förderregeln, die Vertragsgarantie und Ihre Möglichkeiten: fortführen, die Förderregelung wechseln, Kapital übertragen oder Altvertrag und neue Vorsorge kombinieren.</p>
      <p>Heutiger Vertragswert, tatsächlicher Übertragungswert und spätere Garantie sind unterschiedliche Größen. Auch die spätere Auszahlform ist gesondert zu prüfen. Eine Entscheidung braucht Ihre Vertragsunterlagen.</p></>
      : <><p>Mit einem zertifizierten Altersvorsorgedepot investieren Sie eigene Beiträge und mögliche staatliche Zulagen für später. Die Zulagen fließen in den Vertrag.</p>
        <div className="retirement-facts"><p><strong>120 €</strong> Mindest-Jahreseigenbeitrag im regulären Förderfall</p><p><strong>Bis 540 €</strong> Grundzulage bei 1.800 € eigenem Jahresbeitrag</p><p><strong>Bis 300 € je Kind</strong> bei erfülltem Anspruch und zulässiger Zuordnung</p><p><strong>6.840 €</strong> jährliche Einzahlungshöchstgrenze je einschlägigem Vertrag</p></div>
        <div className="retirement-example"><h3>So könnte Förderung aussehen</h3><p><strong>Bedingtes Beispiel für 2027 – keine persönliche Zusage</strong></p>
          <p>30 € monatlich über zwölf Monate ergeben 360 € Eigenbeitrag. Bei erfüllten Voraussetzungen: 180 € Grundzulage, zusammen <strong>540 € im Vertrag</strong>.</p>
          <p>Mit einem tatsächlich förderfähigen und zugeordneten Kind könnten 300 € hinzukommen: insgesamt <strong>840 € im Vertrag</strong>. Bonus und zusätzliche Steuerentlastung sind hier nicht enthalten.</p></div>
        <p>Marktverluste sind möglich, Kosten mindern das Ergebnis. Eine Garantie hängt von der gewählten Variante und ihren Vertragsbedingungen ab. Die Verfügbarkeit ist an die Altersvorsorge gebunden.</p></>}
    <details className="retirement-help"><summary>Mehr erfahren</summary>
      <p>In der Ansparphase werden Erträge im zertifizierten Vertrag grundsätzlich nicht laufend privat besteuert. Ein zusätzlicher Steuervorteil aus der Günstigerprüfung ist gesondert zu beurteilen. Geförderte Leistungen sind bei Auszahlung grundsätzlich nachgelagert steuerpflichtig.</p>
      <p>Grundzulage, mögliche Kinderzulage und ein möglicher einmaliger Berufseinsteigerbonus setzen jeweils die gesetzlichen Voraussetzungen voraus. Familien-, Vertrags- und Jahreskonstellation müssen geprüft werden. Ein Bonus wird nicht automatisch hinzugerechnet.</p>
      {riester ? <p>Bei Ihrem bestehenden Riester-Vertrag prüfen wir Garantie, Auszahltermin und eine bestehende lebenslange Rentenkomponente anhand der Vertragsunterlagen. Ein anderes Förderregime oder eine andere Auszahlform wird hier nicht automatisch gewählt.</p>
        : <p>Beim neuen Altersvorsorgedepot sieht Union Investment einen Fondsauszahlplan vor. Dieser garantiert keine lebenslange Monatsrente. Vorzeitige schädliche Verwendung kann Rückzahlungen auslösen; Auszahlung, Kosten und Garantien sind am konkreten Vertrag zu prüfen.</p>}
      <p>Quellenstand: Recht für 2027/2028, geprüft 11.11.2026; öffentliche Union-Information, Stand Oktober 2026. Keine individuelle Produkt- oder Förderzusage.</p>
      <ul><li><a href="https://rvrecht.deutsche-rentenversicherung.de/SharedDocs/rvRecht/05_Normen_und_Vertraege/02_C-K/EStG/0010a/0010a_2027_01_01.html" target="_blank" rel="noreferrer">Gesetzliche Voraussetzungen 2027</a></li>
        <li><a href="https://rvrecht.deutsche-rentenversicherung.de/SharedDocs/rvRecht/05_Normen_und_Vertraege/02_C-K/EStG/0010a/0010a_2028_01_01.html" target="_blank" rel="noreferrer">Gesetzliche Voraussetzungen 2028</a></li>
        <li><a href="https://www.bundesfinanzministerium.de/Content/DE/FAQ/reform-der-privaten-altersvorsorge.html" target="_blank" rel="noreferrer">BMF: Förderung und Höchstbeiträge</a></li>
        <li><a href="https://www.union-investment.de/familien-und-altersvorsorge/fuers-alter-vorsorgen/antworten/wie-funktioniert-das-altersvorsorgedepot" target="_blank" rel="noreferrer">Union Investment: Funktionsweise und Auszahlung</a></li></ul>
    </details>
  </section>;
}

const employmentGroups = [
  ["Arbeit und Beruf", [
    ["employee", "Angestellt · rentenversicherungspflichtig"],
    ["civil", "Verbeamtet · inländische Besoldung"],
    ["self_mandatory", "Selbstständig · rentenversicherungspflichtig"],
    ["self", "Selbstständig · ohne Rentenversicherungspflicht"],
    ["professional", "Angestellt · Pflichtmitglied im Versorgungswerk"],
    ["farmer", "Landwirtschaft · pflichtversichert"],
    ["minijob", "Minijob · rentenversicherungspflichtig"],
    ["minijob_exempt", "Minijob · von der Rentenpflicht befreit"],
  ]],
  ["Weitere Situationen", [
    ["care", "Kindererziehung oder Pflege · rentenversicherungspflichtig"],
    ["care_pending", "Kindererziehung · Anrechnung noch offen"],
    ["interruption", "Arbeitslosigkeit oder Ausbildung · anerkannte Anrechnungszeit"],
    ["disability", "Erwerbsminderungsrente oder Dienstunfähigkeitsversorgung"],
    ["foreign", "Pflichtversichert in einem ausländischen Rentensystem"],
    ["none", "Keine begünstigte Tätigkeit oder Versicherungszeit"],
    ["other", "Andere oder noch unklare Situation"],
  ]],
] as const;
const yesNo = [["yes", "Ja"], ["no", "Nein"], ["unknown", "Noch offen"]] as const;
const partnerChoices = [
  ["new", "Ja, mit neu gefördertem Vertrag"],
  ["old", "Ja, nur mit Riester-Altvertrag"],
  ["none", "Nein"], ["unknown", "Noch offen"],
] as const;

const additionalEmploymentOptions = [
  ["none", "Keine weitere Situation"],
  ...employmentGroups[1][1].filter(([value]) => value !== "none" && value !== "other"),
  ...employmentGroups[0][1].filter(([value]) => value !== "minijob_exempt"),
  ["other", "Noch offen"],
] as const;
const under67Question = "Sind Sie während der betreffenden Tätigkeit oder Leistung im Beitragsjahr noch unter 67?";

function occupationalHint(employment: RetirementAnswers["employment"]) {
  if (employment === "care_pending") return "Ja gilt, wenn für das Kind bei Ihnen oder Ihrem Ehepartner Kindergeld festgesetzt ist und der Antrag auf Kindererziehungszeiten noch fehlt oder offen ist. Das Kind muss im Beitragsjahr unter vier Jahre alt sein (bei Geburtstag am 1. Januar unter fünf). Stellen Sie den Antrag spätestens am Tag nach seinem vierten Geburtstag.";
  if (employment === "disability") return "Bei einer Dienstunfähigkeitsversorgung muss auch die erforderliche Einwilligung zur Datenübermittlung vorliegen.";
  return undefined;
}

export function RetirementQuestions({ answers: a, check, plan, change, birth, next, riester, yearFocus }: {
  answers: RetirementAnswers; check: FundingCheck; plan: CustomerPlan;
  change: <K extends keyof RetirementAnswers>(key: K, value: RetirementAnswers[K]) => void;
  birth: (value: string) => void; next: () => void; riester: () => void; yearFocus: number;
}) {
  const prefix = useId();
  const yearRef = useRef<HTMLInputElement>(null), birthRef = useRef<HTMLInputElement>(null);
  const yearError = !validContributionYear(a.year) ? incompleteYearMessage : null;
  const birthError = !yearError && !validBirthYear(plan.birthYear, a.year)
    ? "Bitte geben Sie ein gültiges Geburtsjahr bis zum Beitragsjahr ein." : null;
  useEffect(() => {
    if (yearFocus && yearError) yearRef.current?.focus();
  }, [yearFocus, yearError]);
  const id = (key: string) => `${prefix}-${key}`;
  function select<K extends keyof RetirementAnswers>(key: K, label: string,
    options: readonly (readonly [string, string])[], hint?: string) {
    return <div className="avd-a1-field">
      <label htmlFor={id(key)}>{label}</label>
      <select id={id(key)} value={a[key] as string} aria-describedby={hint ? id(key + "-hint") : undefined}
        onChange={event => change(key, event.target.value as RetirementAnswers[K])}>
        <option value="">Bitte auswählen</option>
        {options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select>
      {hint && <small id={id(key + "-hint")}>{hint}</small>}
    </div>;
  }
  const occupational = occupationalQuestion(a.employment, a.year);
  const additional = occupationalQuestion(a.additionalEmployment, a.year);
  const partnerError = a.partnerContribution !== "" && parseEuroCents(a.partnerContribution) === null;
  const childError = a.assignedChildren !== "" && !/^\d{1,2}$/.test(a.assignedChildren);
  return <form className="panel avd-check-sheet" aria-label="Fördercheck" noValidate onSubmit={event => {
    event.preventDefault();
    if (yearError) yearRef.current?.focus();
    else if (birthError) birthRef.current?.focus();
    else next();
  }}>
    <div className="retirement-form avd-a1-inputs">
      <div className="avd-a1-grid">
        <div className="avd-a1-field">
          <label htmlFor={id("year")}>Erstes Beitragsjahr</label>
          <input id={id("year")} ref={yearRef} inputMode="numeric" value={a.year} placeholder="z. B. 2027"
            aria-invalid={Boolean(yearError)} aria-describedby={yearError ? id("year-error") : undefined} onChange={event => change("year", event.target.value)} />
          {yearError && <small className="retirement-field-error" id={id("year-error")} role="alert">{yearError}</small>}
        </div>
        <div className="avd-a1-field">
          <label htmlFor={id("birth")}>Geburtsjahr <span>(optional)</span></label>
          <input id={id("birth")} ref={birthRef} inputMode="numeric" value={plan.birthYear} placeholder="JJJJ"
            aria-invalid={Boolean(birthError)} aria-describedby={birthError ? id("birth-error") : undefined} onChange={event => birth(event.target.value)} />
          {birthError && <small className="retirement-field-error" id={id("birth-error")} role="alert">{birthError}</small>}
        </div>
      </div>
      <div className="avd-a1-field">
        <label htmlFor={id("employment")}>Berufsgruppe im Beitragsjahr</label>
        <select id={id("employment")} value={a.employment}
          onChange={event => change("employment", event.target.value as RetirementAnswers["employment"])}>
          <option value="">Bitte auswählen</option>
          {employmentGroups.map(([group, entries]) => <optgroup label={group} key={group}>
            {entries.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </optgroup>)}
        </select>
      </div>
      {(check.needsBonusBirthday || check.needsBonusHistory) && <div className="avd-a1-followup">
        {check.needsBonusBirthday && select("birthdayAfterJanuaryFirst", "Fällt Ihr 25. Geburtstag nach dem 1. Januar des Beitragsjahres?", yesNo)}
        {check.needsBonusHistory && select("priorBonus", "Haben Sie den einmaligen Berufseinsteigerbonus bereits erhalten?", yesNo)}
      </div>}
      {check.rule && (occupational || check.needsAdditional || check.needsHousehold) && <div className="avd-a1-followup">
        {occupational && select("occupationalCondition", occupational, yesNo, occupationalHint(a.employment))}
        {check.needsUnder67 && select("under67", under67Question, yesNo)}
        {check.needsAdditional && <>
          {select("additionalEmployment", "Weitere förderrelevante Situation im Beitragsjahr",
            additionalEmploymentOptions.filter(([value]) => value !== a.employment && (a.year !== "2027" || value !== "foreign")),
            "Dazu zählen zum Beispiel anerkannte Kindererziehungszeiten oder rentenversicherungspflichtige Pflege.")}
          {additional && select("additionalCondition", additional, yesNo, occupationalHint(a.additionalEmployment))}
          {check.needsAdditionalUnder67 && select("additionalUnder67", "Sind Sie während der zusätzlichen Tätigkeit oder Leistung im Beitragsjahr noch unter 67?", yesNo)}
        </>}
        {check.needsHousehold && select("household", "Leben Sie in einer Ehe oder eingetragenen Partnerschaft und wohnen beide in der EU oder im EWR?", yesNo,
          "Wählen Sie Ja, wenn Sie nicht dauerhaft getrennt leben. Beim deutschen öffentlichen Dienst im Ausland gilt die Wohnsitzvoraussetzung unter den Bedingungen des § 1 Abs. 2 EStG nicht.")}
        {check.needsPartner && select("partner", "Ist Ihre Partnerin oder Ihr Partner unmittelbar zulagenberechtigt?", partnerChoices)}
        {check.status === "indirect" && <div className="avd-a1-field">
          <label htmlFor={id("partnerContribution")}>Förderfähiger Jahresbeitrag Ihrer Partnerin oder Ihres Partners in Euro</label>
          <input id={id("partnerContribution")} inputMode="decimal" value={a.partnerContribution}
            aria-invalid={partnerError} aria-describedby={partnerError ? id("partner-error") : undefined}
            onChange={event => change("partnerContribution", event.target.value)} />
          {partnerError && <small id={id("partner-error")} className="retirement-field-error">Bitte geben Sie einen Eurobetrag ein.</small>}
        </div>}
      </div>}
      {check.eligible && <>
        {select("childBenefit", "Gibt es im Beitragsjahr Kinder mit Kindergeld?", yesNo)}
        {a.childBenefit === "yes" && <div className="avd-a1-followup avd-a1-field">
          <label htmlFor={id("assignedChildren")}>Für wie viele Kinder steht die Zulage Ihnen zu?</label>
          <input id={id("assignedChildren")} inputMode="numeric" value={a.assignedChildren} placeholder="Anzahl, auch 0"
            aria-invalid={childError} aria-describedby={childError ? id("child-error") : id("child-hint")}
            onChange={event => change("assignedChildren", event.target.value)} />
          {childError && <small id={id("child-error")} className="retirement-field-error">Bitte geben Sie eine ganze Anzahl von 0 bis 99 ein.</small>}
          <small id={id("child-hint")}>Pro Kind erhält ein Elternteil die Zulage. Entscheidend ist die Zuordnung im Beitragsjahr.</small>
          <details className="avd-a1-info"><summary>Wer erhält die Kinderzulage?</summary>
            <p>{a.year === "2027"
            ? "Bei zusammenlebenden verheirateten Eltern verschiedenen Geschlechts in der EU oder im EWR erhält 2027 grundsätzlich die Mutter die Zulage. Sonst zählt der erste Kindergeld-Anspruchszeitraum des Jahres. Bei einem gemeinsamen Antrag kann die Zulage dem anderen Elternteil zugeordnet werden."
            : "Ab 2028 zählt der letzte Kindergeld-Anspruchszeitraum des Jahres. Zusammenlebende verheiratete Eltern in der EU oder im EWR können die Zulage gemeinsam dem anderen Elternteil zuordnen."}
            {" Vollständig zurückgefordertes Kindergeld zählt nicht."}</p>
          </details>
        </div>}
        <label className="retirement-checkbox avd-a1-contract">
          <input type="checkbox" checked={a.otherContract} onChange={event => change("otherContract", event.target.checked)} />
          Weiteren Vertrag im selben Jahr fördern lassen
        </label>
        {a.otherContract && <div className="avd-a1-followup">
          <p>Für mehrere Verträge bleibt die Verteilung der Zulagen offen.</p>
          <button type="button" className="secondary" onClick={riester}>Riester-Bestand prüfen</button>
        </div>}
      </>}
    </div>
    <div className="avd-check-result">
      <section aria-label="Ihr Förderergebnis" aria-live="polite" aria-atomic="true">
        <h2 data-testid="funding-orientation">{check.title}</h2>
        {check.message && <p>{check.message}</p>}
        {check.eligible && <dl className="avd-a1-grants">
          <div><dt>Grundzulage pro Jahr</dt><dd>bis {euro(check.status === "direct" ? 54000 : 17500)}</dd></div>
          {check.childCount !== null && check.childCount > 0 && <div>
            <dt>Kinderzulage · {check.childCount} {check.childCount === 1 ? "Kind" : "Kinder"}</dt><dd>bis {euro(check.childCount * 30000)}</dd>
          </div>}
          {check.bonusCents === 20000 && <div><dt>Berufseinsteigerbonus · einmalig</dt><dd>{euro(check.bonusCents)}</dd></div>}
          {check.needsBonusHistory && check.bonusCents === null && <div><dt>Berufseinsteigerbonus · einmalig</dt><dd>bis {euro(20000)}</dd></div>}
        </dl>}
        {check.status === "direct" && <p>Die Höhe der Zulagen richtet sich nach Ihrem Jahresbeitrag.</p>}
      </section>
      <div className="avd-a1-next">
        <button type="submit" className="primary">Weiter zur Beitragsplanung</button>
        <small>Unverbindliche Modellrechnung auf Basis Ihrer Angaben.</small>
      </div>
    </div>
  </form>;
}
