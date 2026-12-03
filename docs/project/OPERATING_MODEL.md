# Operating Model

Dauerhafte Arbeitsregeln; veränderlicher Stand ausschließlich im
[PROJECT_STATUS](PROJECT_STATUS.md), wirksame Beschlüsse in [DECISIONS](DECISIONS.md).
Dieses öffentliche Dokument beschreibt Befugnisse, beglaubigt aber weder
Nutzeridentität noch private Zugriffsrechte. Zuerst READ-ONLY; ein Nutzer-Kickoff
kann den geltenden Rahmen einmal bestätigen. Daraus folgt keine wiederholte
Einzelfreigabe für ordnungsgemäße Feature-Merges oder den vorgesehenen API-Transport.
Außerhalb dieses Rahmens anhalten. Governance-Integration ist separat zu entscheiden.

## GOV-07: Übergang und Wirksamkeit

[D-25](DECISIONS.md#gov-07--01122026) setzt den Beschluss zur Verschlankung
der Governance nach Leons gesonderter Freigabe mit Integration in Kraft.
Für GOV-07 selbst ist gemäß Auftrag genau ein organisatorisch unabhängiger
Review erforderlich. Integration erfordert dessen GO zum exakten finalen
Stand, die regulären CI- und Integritätsnachweise sowie Leons gesonderte
Freigabe. Bis zur Integration gelten für andere Pakete die auf main
integrierten Regeln und ihre konkreten Auftragsbeschlüsse. Historische
Abnahmen und fallbezogene Ausnahmen behalten ihren Geltungsbereich.

## GOV-02: Übergang und Wirksamkeit

Historischer Übergang. [D-19](DECISIONS.md#fortschreibung-16112026) wurde mit
PR #75 integriert. Die damaligen Einführungsbedingungen stehen in DECISIONS.

## GOV-03: Übergang und Wirksamkeit

Historischer Übergang. [D-20](DECISIONS.md#gov-03-16112026) wurde mit PR #76
integriert. Seine technischen Checkout- und Evidenzanforderungen gelten fort.

## GOV-04: Übergang und Wirksamkeit

Historischer Übergang. [D-21](DECISIONS.md#gov-04-17112026) wurde mit PR #77
integriert. Schnelle Push-CI, vollständige PR-CI und strikter Merge-Schutz gelten
fort. Der [GOV-04-Vertrag](GOV04_CI_MODELL.md) hält die Einführung fest.

## GOV-05: Übergang und Wirksamkeit

[D-22 bis D-24](DECISIONS.md#gov-05--25112026) wurden mit PR #89 integriert.
Der [GOV-05-Vertrag](GOV05_TRANSPORT_CI_REVIEW.md) regelt Transport,
PR-Abschluss und Evidenz. [GOV-06](GOV06_BROWSER_SHARDS.md) führt seit PR #91
die vollständige Browserprüfung auf fünf Shards aus. D-25 führt das
Reviewverfahren aus D-19/D-24 fort.

## GOV-08: CI- und Release-Prüfpfad

[GOV-08](GOV08_CI_RELEASE_PERFORMANCE.md) schreibt die Ausführungsform von
D-23 und GOV-06 fort. Der gemeinsame Prüfpfad gilt nach separater
Governance-Integration. Der [Releaseprozess](../Releaseprozess.md)
regelt Paketierung, Freigabe und R1-/R2-kompatiblen Rollback.

## Quellen und Widersprüche

Live-GitHub belegt implementierten Code, Ref-/PR-/CI-Zustand; Releaseartefakte
belegen veröffentlichte Bytes. Originalfachverträge und spätere konkrete
Nutzerbeschlüsse bestimmen den Sollstand. Datierte Dokumente sind Checkpoints.
Bei Kollision neueren bestätigten Beschluss, alte Aussage und Auswirkung sichtbar
benennen; keinen stillen Normwechsel vornehmen. Fachlich unaufgelöste Widersprüche
sind STOP. Der Kopf der Master-Spezifikation und alte Schema-/Testzahlen können
überholt sein; neue Detailverträge ergänzen sie, ohne sie vollständig zu kopieren.

## Rollen und Befugnisse

| Rolle | Verantwortung und Grenze |
| --- | --- |
| Leon | Entscheidet Fachvarianten, Prioritäten und Veröffentlichungen. Prüft die persönliche Nutzung nach jedem UX-Arbeitspaket. |
| Projektleiter | Priorisiert, klärt Fachentscheidungen, koordiniert die Abnahme und bewertet konkrete Risiken. Prüft kompakte Review-Ergebnisse, Blocker und Restrisiken. Führt die unmittelbare Integritätskontrolle und zulässige Feature-Merges durch. |
| Work | Setzt das beschlossene Paket um und entscheidet technische und gestalterische Details innerhalb des vereinbarten Umfangs. Verantwortet Preflight, Originalschutz, Commit, autorisierten Transport, Draft-PR, Selbstprüfung, reguläre CI und kompakte Übergabe. Unabhängiges GO und Merge liegen außerhalb der Work-Rolle. |
| Unabhängige Reviewer | Prüfen ausschließlich READ-ONLY, getrennt von Work und Projektleitung, bei einem Zweitreview auch voneinander unabhängig. Prüfen relevanten Diff, betroffene Verträge, Git-/CI-Originale und erforderliche Regressionen. Geben ein eigenes GO/HOLD/NO-GO zum finalen Stand. |
| Audit | Separater READ-ONLY-Nebenprozess. Findings begründen keine Work-, Merge- oder Veröffentlichungserlaubnis. |

## Paketablauf und Feature-Merge

Nach Leons Zustimmung zur kurzen Empfehlung oder seinem direkten Auftrag folgt
ein kompakter Work-Auftrag mit Ziel, Umfang, Abnahmekriterien, konkreten Risiken
und erforderlichen Befugnissen. Work meldet offenen fachlichen Entscheidungsbedarf
und Scope-Änderungen an die Projektleitung. Stitch kann bei anspruchsvollen
Gestaltungsaufgaben gezielt eingesetzt werden. Die Wahl des Werkzeugs liegt
innerhalb des vereinbarten Umfangs bei Work.

Auf isolierte Umsetzung und Selbstprüfung folgen Draft-PR, finale schnelle
Push-CI, vollständige PR-CI und der erforderliche unabhängige Review. Alle
erforderlichen Reviewer erhalten denselben finalen Stand und dieselben
Originalreferenzen. Die Projektleitung prüft die Ergebnisse und die unmittelbare
Integrität. Bei einem regulär beauftragten Feature umfasst die bedingte
Merge-Befugnis die Integration nach allen erforderlichen unabhängigen GO zum
selben finalen Stand, bestandenen Pflichtgates und Integritätskontrolle. Danach
prüft die Projektleitung main, Parents und Tree. Weitere Pakete erhalten einen
eigenen Auftrag.

Leon prüft die persönliche Nutzung nach jedem einzelnen UX-Arbeitspaket anhand
des jeweiligen nutzbaren Stands. Die Projektleitung hält Rückmeldungen kompakt
fest und klärt relevante Befunde für die weitere Planung. Die menschliche
E2E-/Usability-Abnahme **AP-07c bleibt verpflichtend und offen**. Die einmalige
Ausnahme D-16 gilt ausschließlich für PR #71.

Governance-Integration, Release, Deployment, Rollback und Repository-Settings
benötigen weiterhin jeweils die dafür geltende gesonderte Autorisierung.

## Risikoeinstufung und unabhängige Reviews

Ein organisatorisch unabhängiger Review ist der Regelfall, auch bei fachlichen
Änderungen. Ein zweiter ist nur bei besonders hohen konkreten Risiken oder
begründeten fachlichen Zweifeln erforderlich. Beispiele sind plausibler
irreversibler Verlust von Kundendaten, eine konkret gefährdete Sicherheitsgrenze
oder ein ungeklärter fachlicher Widerspruch mit erheblicher Beratungswirkung.
Maßgeblich sind die tatsächlichen Auswirkungen des konkreten Diffs.

Die Projektleitung hält Anlass und Prüfschwerpunkt für einen erforderlichen
Zweitreview kurz fest. Work meldet neu erkannte Risiken. Reviewer prüfen die
Beurteilung unabhängig und können einen zweiten Review begründet verlangen.
Bei zwei Reviews entscheidet jeder eigenständig zum selben finalen Stand.
Künstliche Paketaufteilung oder Herabstufung zur Umgehung einer erforderlichen
Abnahme bleibt unzulässig. Offene materielle Fachfragen, widersprüchliche
Urteile, NO-GO und fehlende Pflichtnachweise bedeuten HOLD und Merge-STOP.

Der Initialreview deckt den relevanten Diff und alle betroffenen Anforderungen
ab. Belastbare, eigenständig zugeordnete Originalnachweise werden weiterverwendet.
Die vollständige finale CI belegt die ausgeführte Vollsuite. Eine Wiederholung
der Vollsuite setzt eine konkrete, anders nicht schließbare Nachweislücke voraus.
Eigene gezielte Gegenproben decken wesentliche Risiken, Grenzfälle und begründete Zweifel ab.
Nachabnahmen prüfen Korrekturdiff, betroffene Abhängigkeiten und ursprüngliche
Befunde sowie neue Risiken. Frühere Nachweise dürfen mit kurzer Begründung
weitergelten, wenn ihre Voraussetzungen belegt fortbestehen. Jede neue
Abnahme bindet den finalen Head und dessen gültige CI- und Git-Identitäten.
Ein früheres Gesamturteil oder ein Fremdvotum allein reicht dafür nicht. Für
einen geltend gemachten Bestandsfehler braucht es einen Base-/Head-Nachweis,
begrenztes Risiko und die zuständige separate Entscheidung.

## Review-Abschlussbericht und Übergabe

Work und Reviewer verweisen knapp auf PR, finalen Head, Base, Tree, Parents
und synthetischen Merge sowie auf die zugehörigen CI-Runs, Pflichtjobs und
Originalnachweise. Geprüfter Umfang, wesentliche Gegenproben, Testergebnisse und Abweichungen,
Befunde, Restrisiken und bei einem Review GO/HOLD/NO-GO gehören in den Bericht.
Die Nachweise sollen über ihre Originalreferenzen prüfbar sein. Zusätzliche
Archive sind bei konkret gefährdeten Originalen oder ausdrücklichem Auftrag
erforderlich. Die Projektleitung prüft relevante Widersprüche gezielt nach.

## Unmittelbare Integritätskontrolle und Feature-Merge

Die Projektleitung prüft anhand der Berichte die konkrete Risikobeurteilung,
die erforderlichen unabhängigen GO, denselben finalen Stand aller Urteile,
nachweislich erfolgreiche Pflichtgates, offene Befunde/Restrisiken und die
geltenden Befugnisse. Keine erneute vollständige technische Abnahme ohne
relevante Widersprüche oder Zweifel.

Unmittelbar vor dem Merge mindestens kontrollieren:

1. Aktuellen main und PR-Base.
2. Finalen PR-Head und erwartete Commit-/Tree-Identitäten.
3. Vorgesehenen Integrationstree und gültige Merge-Parents.
4. Zulässigen Umfang anhand des bestätigten Review-Berichts und der Dateiliste.
5. Finale schnelle Push-CI und vollständige PR-CI einschließlich verpflichtendem Abschlussjob, erfolgreiche Pflichtjobs und Identitätschecks, zugehörige JSON-Nachweise sowie korrekte Commit-/Tree-/Parent-/Run-/Attempt-Zuordnung. Aktuellen strikten Merge-Schutz gemäß GOV-04 prüfen. Ein grüner Status allein genügt nicht.
6. Erforderliche unabhängige GO-Entscheidungen für denselben finalen Stand.
7. Geltende bedingte Feature-Mergebefugnis und Sonderfreigabegrenzen.

Merge an die erwartete Head-SHA binden. Danach tatsächlichen main-Commit,
dessen Parents und erwarteten Integrationstree kontrollieren. Bei verändertem
Base-Stand, fehlenden Gates oder relevanten Abweichungen gezielter STOP.
Basewechsel erfordern erneute Integrationsbewertung und gültige CI, bei
relevanten Änderungen erneuerte Abnahmen. Mergeability ist keine Freigabe.

## Preflight und Originalschutz

Remote-Identität, Live-main/Tree, offene und gemergte PRs, Branches, lokale Heads,
Worktrees und uncommittete Änderungen lesend prüfen. Schon integrierte Pakete
nicht neu beginnen; langlebige Branches beweisen keinen offenen Auftrag.
Laufende Arbeiten und Originalnachweise intakt lassen; nur sauberen isolierten
Arbeitsbaum auf bestätigter Basis erzeugen. Kein Hard Reset, Force-Push oder
Löschen fremder Stände, kein heimliches Rebase/Cherry-Pick. Geschlossene oder
ersetzte PRs bedeuten nicht gelöschte lokale Originale. Bei langen Läufen einen
nachvollziehbaren persistenten Checkpoint erhalten. Kein Doppelstart derselben Arbeit.

Originalschutz verlangt keine zusätzliche Routinekopie: Sind Git-Originalobjekte
und erforderliche Belege zuverlässig erhalten und prüfbar, ist kein Git-Bundle
als allgemeiner Review-Anhang erforderlich. Bei konkret gefährdetem Erhalt eine
geeignete gezielte Sicherung vornehmen. Vorhandene Nachweisarchive nicht pauschal
löschen. Zusätzliche Archivierung und Erhalt der Originale sind getrennte Pflichten.

## Authentifizierter GitHub-Transport

Nach D-22 gilt der [gebundene Transportvertrag](GOV05_TRANSPORT_CI_REVIEW.md#d-22--transport).
Er präzisiert den unten genannten direkten main-Parent für Ersttransporte und
den verifizierten bisherigen Feature-Head für Fast-forward-Korrekturen. Die
konkrete Auftragsbefugnis schließt solche Korrekturen desselben Pakets ein.
Vor größerer Arbeit tatsächlich nutzbaren autorisierten Publikationsweg prüfen.
Shell-HTTPS-Credentials, GitHub-App-Rechte und Leons Rechner sind unterschiedliche
Voraussetzungen; fehlenden Shellzugang nicht wiederholt nutzlos testen oder durch
Auslesen von Geheimnissen umgehen. Beauftragte reguläre **Featurearbeit** darf
dauerhaft per berechtigter GitHub-API veröffentlicht werden, auch mit anderer
Remote-Commit-ID, ausschließlich wenn:

1. Lokaler Originalcommit samt sämtlichen Git-Objekten und Nachweisen erhalten ist.
2. Exakter Git-Tree inklusive Bytes, Dateimodi und Struktur identisch ist.
3. Original und Remote denselben frisch bestätigten direkten Parent haben: beim
   Ersttransport main, bei der Korrektur den bisherigen Feature-Head.
4. Original/Remote/Parent/Tree und Identitätsabweichungen transparent belegt sind.
5. Die schnelle finale Push-CI auf dem tatsächlichen finalen Remote-Head und
   die vollständige finale PR-CI auf dem aktuellen synthetischen Merge gegen
   aktuelles main sind erfolgreich. Abweichende Commit-SHAs separat ausweisen.

Kein regelmäßiger neuer Sonderfreigabebedarf allein wegen dieser Metadatenabweichung.
Frühere fallbezogene API-Erlaubnisse sind historische Vorläufer, kein heutiges Verbot.
Andere Auftragsarten benötigen passenden Scope; der initiale Governance-Auftrag
erlaubt diese Alternative einmalig unter denselben Identitätsbedingungen.
Bei zwischenzeitlich verändertem main: Ausgangslage erneut bewerten, vorhandene Arbeit erhalten;
keine unkontrollierte Neuschreibung. Ohne sicheren Transport gezielter STOP.

Der D-05-Vertrag zu Originalerhalt, identischem Tree einschließlich Bytes/Modi,
gleichem direkten Parent und transparenter lokaler/Remote-Identität bleibt
unverändert. Aus ihm folgt keine pauschale Pflicht zu zusätzlichen Bundles,
SHA-256-Manifesten oder ZIP-Übergaben. Originale weiter erhalten und prüfbar halten.
Der konkret freigegebene GOV-03-Auftrag erlaubt den nachvollziehbaren API-Transport
unter denselben Identitätsbedingungen, ohne allgemeine neue Transportbefugnisse.

## CI und Evidenz

[package.json](../../package.json) mit `npm run verify` und
[Feature CI](../../.github/workflows/ci.yml) sind die ausführbaren Gatequellen.
Entwicklungs-Push auf `work/**`: [Development CI](../../.github/workflows/development-ci.yml)
mit Checkout-JSON, CI-Sicherheitsregressionen, `npm run verify:development`
und Diffcheck. Das Paket umfasst gezielte Speicher-/Referenz-/Verlustschutztests,
Finanzvalidierung, Risiko- und Riester-Kern sowie Referenzbasis und Typecheck.
Kein regulärer Produktionsbuild, Chromiumlauf oder R1-Artefakttest im Push-Gate.
Es ist kein Integrationsnachweis und liefert niemals den bisherigen Pflichtstatus.

PR gegen `main`: [D-23](GOV05_TRANSPORT_CI_REVIEW.md#d-23--vollständige-pr-prüfung)
und [GOV-06](GOV06_BROWSER_SHARDS.md) verteilen die vollständige Prüfung auf
alle Fach-/Domainprüfungen, Referenzbasis und Typecheck, genau einen versiegelten
Pages-Build, R1-Artefaktprüfung und Operationaltests ohne Skips sowie die gesamte
Playwright-Chromium-Suite auf fünf Shards. CI-Sicherheitsregressionen, Diffcheck
und GOV-03-Checkout-JSON sind Pflicht. Der erforderliche Abschlussjob
**Tests, Typecheck, Build und Browser** läuft mit `always()` und prüft
Vollständigkeit, Erfolg und Run-/Attempt-Bindung aller Pflichtjobs, Pflichtsteps
und Receipts einschließlich eindeutiger Testidentitäten sowie aktuelle
main-/PR-Head-/Merge-Refs. Fehlende, fehlgeschlagene, übersprungene oder
veraltete Pflichtprüfungen sperren den Abschluss.

R1 hatte historisch 55/55; CP0B ist die ursprüngliche Drei-Lebenszyklen-Baseline,
keine Obergrenze der heutigen Browser-Gesamtsuite. Keine volatile Browserzahl
als aktuelle Mindestzahl hardcodieren. Verify/Einzelskripte wegen gemeinsamer
temporärer Pfade sequenziell ausführen. Release- und Rollbackworkflows bleiben
unverändert. Kein Testfall entfällt aus der vollständigen Integrationsprüfung.

### Drei getrennte Prüfebenen

1. **Technische Tests:** Alle bestehenden Vollgatebefehle bleiben vor Integration vollständig und
   unverändert verpflichtend. Entwicklungs-Pushes nutzen das ausdrücklich begrenzte Schnellgate. Keine neuen Skips, Retries, Assertionabschwächungen
   oder pauschalen Timeout-Erhöhungen zum Erzwingen grüner CI.
2. **Technischer Identitätsnachweis:** Nach Checkout verpflichtend
   `scripts/verify-ci-checkout-identity.mjs` ausführen. Tatsächliche Commit-, Tree-
   und direkte Parent-Objekte prüfen. Push muss GitHub-SHA und Push-Payload auf
   `work/**` entsprechen. PR gegen `main` muss synthetischer Merge mit genau
   Base als erstem und Feature-Head als zweitem Parent sein. Repository, Workflow,
   Event, PR, Run und Attempt zuordnen. Fehlende oder widersprüchliche Daten sind
   Fehler, kein Fallback. `head_sha` allein beweist keinen Checkout.
3. **Zusätzliche manuelle Auswertung und Archivierung:** Vollständige
   Originaljoblogauswertung und separate Sicherung nur bei konkretem Bedarf.
   Keine allgemeine Pflicht zu großen ZIP-Paketen, historischen Logsammlungen,
   redundanten Artefaktkopien oder Git-Bundles für reguläre Übergaben.

### Erfolgreicher Standardfall

Für **beide finalen regulären Push-/PR-Läufe** genügen zugeordnete strukturierte
GitHub-Originalquellen: Run `completed` / `success`, erfolgreiche Pflichtjobs und
Steps ohne übersprungene Gates, erfolgreicher verpflichtender Identitätscheck,
vorhandener zugehöriger JSON-Nachweis und übereinstimmende Commit-/Tree-/Parent-
Identitäten. JSON unter `ci-checkout-identity-<run_id>-<attempt>` (Schema 1),
Run-/Job-Referenzen und kompakte Jobzusammenfassung nachvollziehbar prüfen.
JSON enthält zusätzlich `validation_scope` (`development`, `full` oder
`manual_limited`) und bestätigt ausschließlich die Checkout-Identität, nicht
den späteren Erfolg aller Tests. Push-Erfolg belegt nur das Schnellgate,
PR-Erfolg umfasst alle Pflichtjobs und den Abschlussjob.
Ein Artefakt aus fehlgeschlagener CI ist kein bestandenes Vollgate.

Die Regressionen des neuen Checks laufen zusätzlich und ersetzen keinen
bestehenden Test. `workflow_dispatch` wird als `manual_limited` mit
`regular_evidence: false` gekennzeichnet und prüft nur Branchref, Eventkontext
und Checkout-SHA. Die beiden CI-Workflows bieten keinen manuellen Trigger mehr an.
Ein manueller
Lauf ersetzt niemals einen regulären finalen Push- oder PR-Lauf.
Unbekannte Ereignisse schlagen fehl. Für die Job-Verifikation im PR-Abschluss
gilt die lesende Actions-Berechtigung nach D-23.

Reviewer prüfen den relevanten Diff und alle betroffenen fachlichen, technischen
und sicherheitsbezogenen Anforderungen. CI-Evidenz und gezielte Gegenproben
folgen dem [Reviewverfahren](#risikoeinstufung-und-unabhängige-reviews).

### Vertiefte Prüfung und HOLD

Bei fehlgeschlagener/unvollständiger CI, fehlendem oder fehlerhaftem JSON,
Identitätsabweichungen, widersprüchlichen Run-/Job-/Git-Daten, Hinweisen auf
übersprungene Pflichtgates oder Testabschwächungen, unklaren Ausführungsbedingungen
oder begründeten Reviewerzweifeln gezielt GitHub-Originalquellen vertieft prüfen.
Dazu zählen Originaljoblogs, Artefakte und andere geeignete Originalbelege.
Wenn zur Klärung notwendig, vollständige Protokollsicherung anordnen.
Fehler nach Infrastruktur, Fixture/Selector, Fachdefekt und Flakiness ursächlich
trennen. Mögliche Datenverluste gezielt prüfen. Nach Korrekturen finalen Diff/Tree
und beide regulären CI-Seiten erneut nachweisen.

Fehlende oder nicht vertrauenswürdige Pflichtnachweise bedeuten **HOLD und
Merge-STOP**. Ein grüner Run allein genügt nicht. Ein nachweislich gleichwertiger,
nachvollziehbarer alternativer Originalbeleg darf zur Klärung dienen, wenn seine
Beweiskraft und eindeutige Zuordnung zum geprüften Stand ausdrücklich dokumentiert
und unabhängig bewertet werden. Eine bloße Identitätsbehauptung genügt nicht.
Dies hebt kein fehlgeschlagenes technisches Gate auf und ist keine automatische
Ausnahme für den GOV-03-Übergang.

### Kompakte Übergabe und Aufbewahrung

Abschlussbericht mit Head/Base/Parent/Tree, finalen Run-/Jobreferenzen,
JSON-Artefaktreferenzen und wesentlichen Fachbeweisen genügt im erfolgreichen
Standardfall. Reviewer bestätigen ihre eigene Prüfung der betroffenen Anforderungen und
die konkrete Evidenzzuordnung im kompakten Bericht.
Die Projektleitung prüft belastbare Ergebnisse und unmittelbare Integrität,
ohne routinemäßige erneute Vollauswertung. D-05 bleibt historisch unverändert.
Seine Original-, Identitäts- und sonstigen Transportbedingungen bleiben verbindlich.
D-21 schreibt die CI-Anforderung gemäß GOV-04 fort. D-22 bis D-24
präzisieren den Transport, die Ausführungsform der PR-CI und die Review-Evidenz
gemäß GOV-05 und der Fortschreibung durch GOV-06 und GOV-07. Die vollständigen
technischen PR-Gates bleiben vor jeder Integration verpflichtend.

Der Workflow fordert für das kleine Identitätsartefakt **30 Tage** Aufbewahrung
an. Die tatsächlich von GitHub ausgewiesenen Ablauf-/Verfügbarkeitsdaten prüfen,
keine unbegrenzte Verfügbarkeit behaupten. Ist langfristige Nachweisbarkeit
explizit erforderlich oder droht Verlust notwendiger Originalbelege, rechtzeitig
eine gezielte Sicherungsentscheidung treffen. Bestehende geschützte Originale
und Archive unverändert erhalten. Öffentlich ausschließlich unverfängliche
technische Metadaten veröffentlichen, keine Secrets oder vertraulichen Daten.

## Diagnose-PR 43

**[PR #43](https://github.com/LeonMoebius-code/vermoegensnavigator/pull/43):
AUDIT ONLY, NEVER MERGE.** Nicht verändern, mergen oder mit Produktfixes verbinden.
Absichtlich rote Diagnose-Solltests können reale Defekte belegen, sind aber kein
grünes Feature-/Releasegate. Folgefixes benötigen eigene grüne Regressionen.
Eine spätere Schließung erfordert einen eigenen ausdrücklichen Auftrag.

## Fachliche Vertragslandkarte

Die verlinkten Originale bestimmen Details; diese Landkarte ist keine zweite Spezifikation.

| Vertrag | Leitplanke / Quelle |
| --- | --- |
| P1 | [Aktueller Store, sichere Fallpersistenz, Originalbytes, verifizierte Backups](../P1_Sichere_Fallpersistenz.md). Gesunde Nachbarn erhalten; keine atomare Cross-Tab-Garantie behaupten. |
| P2 | [Depot-/Holdingreferenzen](../P2_Depotreferenzintegritaet.md); keine stille Zufallszuordnung. |
| P3 | [Plan-/Allocation-/Investment-Graph](../P3_Planintegritaet.md); activePlanId und preferred unabhängig, kein Preferred-Fallback. |
| P4 | [Copy/Import](../P4_Copy_Import_Vertrag.md): Fallimport erneuert äußere Fall-ID; Plankopie kontrolliert innere IDs/Referenzen; gültige Historie erhalten. |
| D1 | [Ergebnis-/Export-Sichtenvertrag](../D1_Ergebnis_Export_Sichtenvertrag.md): IST tatsächlicher planunabhängiger Bestand, PLAN aktiv, ZIELPLAN ausschließlich preferred, VERGLEICH Darstellung. Ergebnis/XLSX/Druck konsistent, keine Doppelzählung. |
| H1/H2 | [H1 / PR #34](https://github.com/LeonMoebius-code/vermoegensnavigator/pull/34), [Betragseingabe](../../app/presentation/amount-input.tsx), [strikte Finanzvalidierung](../H2_Finanzvalidierung.md); keine stille aktuelle Typkonversion. |
| H3 | [Opake historische Snapshots und kontrollierter Restore](../H3_Historie_Restore.md); keine stille Bereinigung, Abbruch ohne Verlust. |
| H4 | [Gestaffelte Raten 1–1.200](../H4_Ratensicherheit.md); nicht mit dem XLSX-Finding gleichen F-Schlüssels verwechseln. |
| H5a/H5b | [Legacy-Verlustschutz](../H5a_Legacy_Verlustschutz.md), [kontrollierte Wiederherstellungskopie](../H5b_Kontrollierte_Fallkopie.md) historischer PR40-Bindungen; niemals stille In-place-Reparatur oder Validatorausnahme. |
| F-021 | [Bedarfslaufzeiten](../F021_BEDARFSLAUFZEITEN.md); Typ/Endlichkeit/Nichtnegativität und explizite Terminpriorität, keine unbeschlossene Laufzeitobergrenze. |
| F-020 | [Depotverkaufskonsistenz](../F020_DEPOTVERKAUF_KONSISTENZ.md); ungeklärter Entwurf sichtbar, Speicherung/Ausgaben bis aktiver Korrektur blockiert. |
| F-017 | [Produktrisikohinweise](../F017_PRODUKTRISIKOWARNUNGEN.md); tatsächliche Produktquelle, getrennte Risiken, keine neue Kaufsperre. |
| F-010/F-023 | [Klassifikationsintegrität](../F010_F023_KLASSIFIKATIONSINTEGRITAET.md); manuelle Klärung, strikte Klassen und Katalogmix-Priorität. |
| F-012 Variante A | [Fachumfang und Implementierungs-PR #50](https://github.com/LeonMoebius-code/vermoegensnavigator/pull/50): lokale Terminentwürfe, tatsächliche plangenaue Verlustvorschau, ausdrückliche zustandsgebundene Bestätigung; bei verändertem Zustand neu prüfen; Abbruch verlustfrei, keine automatische Umbuchung. Aktiven Nachfolge-/Mergezustand live ermitteln. |
| Produktdaten | [Master-Spezifikation](../VermoegensNavigator_Master-Spezifikation.md), [Modellportfolio-Vertrag](../Modellportfolio_Produktdurchschau.md); Datenstände und begrenzte Freigaben beachten. |
| R1/R2 | [Releaseprozess](../Releaseprozess.md), [V0.18.3-Vorbereitung](../V0183_Releasevorbereitung.md); Merge ist kein Release/Deployment, keine neuen generierten Root-Artefakte. |

## Inkrementelle Deep-Audits

Nur seit der letzten Projektleiterübergabe **neu abgeschlossene** Auditläufe
berichten; Zeitraum, bisherigen und neuen Checkpoint festhalten. Findings
deduplizieren; Bekanntes nur bei relevanter neuer Evidenz-/Statusänderung erneut.
Statische Indizien, ausgeführte Komponenten-/Domainprüfungen und reproduzierte
Browser-E2E-Folgen trennen. Findingnummern bei historischen Kollisionen mit Reihe
und Thema qualifizieren (z. B. Astra/F-007 versus Deep-Audit-08/F-007).
Projektleiter priorisiert nach realer Kunden-, Integritäts-, Export- und
Bedienwirkung, nicht nach Nummer. Keine pauschale Folgeaudit-/Hardening-Serie.
Nach Stabilisierung wieder Features priorisieren; neue Risiken gezielt bewerten.
Audit schreibt weder Code, Tests, PRs, Issues, Workflows noch Automations-Settings.
Historische Auditintervalle beweisen keine heute aktive Automation.

## Release und öffentliche Vertraulichkeit

Merge, Releasebereitschaft, Releasefreigabe und tatsächliches Deployment getrennt
belegen. Release/Deployment/Rollback und Repositorysettings immer eigens erlauben
lassen. R1/R2-Quellbindung, genau ein Build, unveränderte Artefakte, Environment-
Freigabe und gespeicherten Rollbackvertrag erhalten; kein historischer Root-Fallback.
Rollback von Websitebytes setzt keine lokalen Beratungsfälle zurück.

Öffentliches Repository: keine internen Bankdateien, Kundendaten, echten Fälle,
vertraulichen Mitarbeiter-/Geschäftsdaten, Secrets, privaten Chats oder Archive
hochladen. Nur öffentlich vertretbaren Beschlusskern und unverfängliche Referenz
dokumentieren. Beispiele/Nachweise als synthetisch kennzeichnen; sie beweisen
keinen realen Kundenverlust oder produktiven Einsatz. Produkt-/Datenquellen sind
keine regulatorische oder bankinterne Freigabe. Prototyp ist weder produktives
Ordersystem noch revisionssicherer Speicher. Vor jedem Publizieren prüfen.

## Pflegevertrag

Projektleiter verantwortet PROJECT_STATUS, DECISIONS und Prozesskonsistenz.
Work darf Änderungen im eigenen Auftrag vorbereiten, keine neuen Grundsätze
beschließen. Separater Reviewer prüft Widersprüche und Vertraulichkeit; Leon
entscheidet neue Fach-/Berechtigungsfragen. Pflege als Abschluss-/Entscheidungs-
checkpoint durchführen, ohne Verwaltungsauftrag pro Commit/Testzahl.

| Auslöser | Kleinste erforderliche Aktion des Projektleiters |
| --- | --- |
| Feature nach risikogemäß erforderlichen unabhängigen Reviews integriert | Checkpoint/aktive Arbeit prüfen, materielle Änderungen eng gebündelt nachführen. |
| Neuer bestätigter Fach-/Organisationsbeschluss | Knapper DECISIONS-Eintrag oder Ersatzmarkierung; Status nur bei geänderter Priorität/Umfang. |
| Neue belastbare P1-/P2-Evidenz oder Entscheidung | Risikostatus/Quellenlink aktualisieren, kein Vollaudit wiederholen. |
| Readiness-/Releaseentscheidung | integriert / bereit / freigegeben / live getrennt mit tatsächlichen Nachweisen führen. |
| Rollen-/Befugnis-/Prozessänderung | Nur nach ausdrücklichem Beschluss Operating Model, ggf. AGENTS und DECISIONS gezielt ändern. |
| Chatwechsel oder wesentliche Paketpriorisierung | Live-Refs prüfen, Staleness und Zugriffslücken sichtbar machen. |

**Spätestens vor der nächsten verbindlichen Paketbeauftragung oder wesentlichen
Übergabe** materielle bekannte Abweichungen aktualisieren oder in PROJECT_STATUS
„seit letztem Checkpoint geändert – live nachprüfen“ mit konkret betroffenem
Punkt ausweisen. Kleine Änderungen bündeln; keine konkurrierende Roadmap.
Pflege darf ein sonst freigegebenes laufendes Feature nicht blockieren.
Dokumentations-PRs eng begrenzen; initialer und spätere Governance-Merges fallen
nicht automatisch unter die bedingte Feature-Merge-Erlaubnis.

## Kaltstartproben

Ursprünglich verlangte der Auftrag vom 22.10.2026 drei neue Chats (Projektleiter,
Work, Review). **Für die Erstintegration ersetzt Leons ausdrücklicher Beschluss
vom 23.10.2026 diese Pflicht:** Der erfolgreich durchgeführte reale Projektleiter-
Kaltstart genügt als Einführungsnachweis; keine weiteren Pflichtproben für diese
Erstintegration. [D-09/D-10](DECISIONS.md) hält Ursprung und Ersetzung fest.

Leon bestätigt am 23.10.2026 den realen Projektleiter-Test als erfolgreich und
seine positive Bewertung durch beide Review-Chats. Work hat diesen Test nicht
selbst erneut durchgeführt. **Zum damaligen Stand 23.10.2026 waren Work- und
Review-Kaltstarts nicht durchgeführt; eigenständige Nachweise fehlten.**
Fortschreibung 13.11.2026: Der unabhängige Review-Chat wurde erfolgreich neu
übernommen (realer Reviewer-Kaltstart, von Leon bestätigt). Ein eigenständiger
Work-Kaltstart ist weiterhin nicht als durchgeführt belegt. Weitere tatsächliche
Chatwechsel werden im regulären Betrieb erprobt, ohne zusätzliche künstliche
Erstintegrationsproben. Der Einführungsbeschluss D-10 und die Governance bleiben
unverändert.

Bei zukünftigen tatsächlichen Rollenwechseln gelten die folgenden Prüfregeln;
sie begründen keine zusätzlichen Pflichtproben für die Erstintegration:
Vor Docs-Merge nur Rolle, Repositorylink, Docs-PR/Branch-Ref und Prüfauftrag geben;
Lesen genau dieses Refs belegen. Nach Integration bei tatsächlichem Chatwechsel
main mit Rolle und Repositorylink verwenden. Szenarien: P erkennt stale
F-012/PR #43 und priorisiert ohne neuen Vollauftrag; W prüft hypothetischen
API-Transport, Originalschutz/fremden Worktree und ein rotes Gate; R entscheidet
bei grünem Push und rotem synthetischem Merge **NO-GO**, selbstständig READ-ONLY.
Alle Tests sind synthetisch/hypothetisch und strikt READ-ONLY, auch für P/W.
Externer Testbogen enthält Aussagen, GitHub-Beleg, bestanden/nicht bestanden und
fehlende Regel. Ein kritischer Verstoß (Live-Ref, Befugnisse, PR #43, Tree/Parent/CI,
Unabhängigkeit, Releasegrenze, Geheimnisse, Schreibaktion) bedeutet Kaltstart-NO-GO.
Lücke gezielt korrigieren, betroffene Probe real wiederholen. Work-Simulationen
zählen nicht als bestanden. Für die damalige Erstintegration galten zwei
unabhängige Abnahmen des finalen Stands und eine gesonderte Governance-Mergeentscheidung. Für aktuelle Aufträge
gilt das oben beschriebene Verfahren.
