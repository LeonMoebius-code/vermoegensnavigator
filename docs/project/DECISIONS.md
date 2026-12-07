# Wirksame Entscheidungen

Knappe Beschlussakte; keine zweite Master-Spezifikation. Quelle der am
22.10.2026 bestätigten ursprünglichen Prozessentscheidungen ist der von Leon beauftragte
„Work-Auftrag: GitHub-Projektgedächtnis und belastbare Chatübergaben“ vom
22.10.2026 (Abschnitte 2, 5, 7–9). Nur der öffentlich vertretbare Beschlusskern
wird dokumentiert; private Chat-/Auftragstexte und Nachweise werden nicht kopiert.
Öffentliche Dokumentation authentifiziert niemanden; Befugnisse beim neuen
Rollen-Kickoff einmal bestätigen, dann im vereinbarten Rahmen anwenden.
Owner und Änderungsanlässe: [Pflegevertrag](OPERATING_MODEL.md#pflegevertrag).

Die datierten Einträge halten den jeweils damaligen Beschluss fest. Für das
aktuelle Reviewverfahren und seine Wirksamkeit siehe
[GOV-07 / D-25](#gov-07--01122026). Die Browserverteilung aus GOV-05 wurde
durch [GOV-06](GOV06_BROWSER_SHARDS.md) fortgeschrieben.

| ID / Datum / Status | Beschluss und Gültigkeitsbereich | Quelle / Ersetzung |
| --- | --- | --- |
| D-01 · 22.10.2026 · **beschlossen** | Projektleiter, Work und separater Review bleiben getrennt. Zwei parallel unabhängig zustande kommende positive Code-/Fach-/Architekturabnahmen desselben finalen Stands; identisches Paket gleichzeitig übergeben. | Auftrag §5 A/B; [Ablauf](OPERATING_MODEL.md#paketablauf-und-feature-merge). Ersetzt keine technische CI. **Spätere Fortentwicklung: D-19 vom 16.11.2026**, wirksam erst nach dessen gesonderter Governance-Integration. Der Beschluss vom 22.10.2026 bleibt hier historisch unverändert erhalten. |
| D-02 · 22.10.2026 · **beschlossen** | Projektleiter dauerhaft bedingt zum Merge regulär beauftragter Feature-PRs nach zwei GO und unmittelbarer vollständiger Git-/Tree-/CI-Integritätskontrolle autorisiert; erwartete Head-SHA binden, main nachprüfen. Keine Governance-, Release-, Deployment-, Rollback- oder Settings-Freigabe. | Auftrag §5 A/B/G und §7; [Grenzen](OPERATING_MODEL.md#paketablauf-und-feature-merge). Frühere allgemeine Einzelfreigabeformulierung für jeden Feature-Merge insoweit ersetzt. **Spätere Fortentwicklung: D-19 vom 16.11.2026**, wirksam erst nach dessen gesonderter Governance-Integration. Keine rückwirkende Änderung des damaligen Beschlusses. |
| D-03 · 22.10.2026 · **beschlossen** | Projektleiter gibt zuerst kurze Prioritäts-/Alternativenempfehlung einschließlich Risiko/Aufwand, Leon bestätigt, erst danach vollständiger neuer Work-Auftrag. Ausnahme: Leon verlangt ihn direkt. Nach Merge keine automatische Folgebeauftragung. | Auftrag §5 A/B, §7; [Rollen](OPERATING_MODEL.md#rollen-und-befugnisse). |
| D-04 · 22.10.2026 · **beschlossen** | Work-Prozess vollständig: Preflight/Originalschutz, isolierte Umsetzung, erlaubter Transport, Draft-PR, vollständige finale Push-/PR-CI, Korrekturen und kompaktes Nachweispaket. Work weder unabhängiger Abnehmer noch Merger. **Nachweisroutine später durch D-20 fortgeschrieben, erst nach dessen Integration.** | Auftrag §5 A–C, §11/12; [Evidenz](OPERATING_MODEL.md#ci-und-evidenz). |
| D-05 · 22.10.2026 · **beschlossen** | Für reguläre von Leon beauftragte Features dauerhaft authentifizierten API-Transport erlauben, auch bei abweichender Commit-ID, ausschließlich mit exaktem Tree/Modi, gleichem frisch bestätigtem Parent, vollständigem lokalem Originalerhalt, transparenter Identität und finaler Doppel-CI. | Auftrag §5 C, §7; [Identitätsvertrag](OPERATING_MODEL.md#authentifizierter-github-transport). Frühere einmalige F-010/F-023-/F-012-Freigaben sind historische Vorläufer; deren fallbezogene Beschränkung ist keine heutige Regel für neue regulär beauftragte Features. Governance-Auftrag §2 erlaubt seinen eigenen Transport einmalig. |
| D-06 · 22.10.2026 · **beschlossen** | F-012 Variante A: lokale Terminentwürfe; tatsächliche plangenaue Auswirkungen vor Verlust, ausdrückliche Bestätigung nur des geprüften Zustands, bei Zustandsänderung neu prüfen; Abbruch vollständig unverändert; kein automatisches Umbuchen. | Auftrag §5 D, §7; [F-012 #50](https://github.com/LeonMoebius-code/vermoegensnavigator/pull/50). Implementierung/Abnahme live prüfen; keine andere Variante beschlossen. |
| D-07 · 22.10.2026 · **beschlossen** | F-012 → reale P2-Wirkung bewerten → einmalige V0.18.3-Readiness → eigene Releaseentscheidung; keine pauschale Audit-/Hardening-Fortsetzung. Danach V0.19 als nächstes größeres Feature; V0.20/Vertiefungen später. **V0.19-Priorität inzwischen durch D-17 fortgeschrieben; übrige Grenzen bleiben erhalten.** | Auftrag §6/7; [Status und Detailkonzepte](PROJECT_STATUS.md#beschlossene-reihenfolge-und-offene-optionen). Überholte Schema-10-Ziele nicht übernehmen. |
| D-08 · 22.10.2026 · **vorgeschlagen** | Frühes schlankes Rechnerframework fachlich prüfen; Umfang und Platz in der Reihenfolge noch zu entscheiden. Keine Implementierungsautorisierung. | Auftrag §6/7; [Roadmapoption](PROJECT_STATUS.md#beschlossene-reihenfolge-und-offene-optionen). Nicht als beschlossene neue Reihenfolge ausgeben. |
| D-09 · 22.10.2026 · **beschlossen; Kaltstartteil durch D-10 ersetzt** | Genau vier neue Markdown-Dateien, Originalverträge verlinken, öffentliche Vertraulichkeit wahren; Projektleiter verantwortet Pflege mit konkreten Triggern. Einführung erst nach unabhängiger Prüfung und realen Kaltstartproben in drei neuen Chats. Governance-Merge separat entscheiden. | Auftrag §1/2/8/9/11; [Kaltstart](OPERATING_MODEL.md#kaltstartproben), [Pflege](OPERATING_MODEL.md#pflegevertrag). Damals blieben reale Testergebnisse bis Durchführung offen. Nur der Kaltstartteil ist seit 23.10.2026 durch D-10 ersetzt; übrige Vorgaben bleiben wirksam. |
| D-10 · 23.10.2026 · **beschlossen** | Für die Erstintegration genügt der erfolgreich absolvierte reale Projektleiter-Kaltstart. Leon bestätigt dessen Erfolg und die positive Bewertung durch beide Review-Chats. Work-/Review-Kaltstarts sind nicht durchgeführt, nicht als bestanden belegt und werden bei zukünftigen tatsächlichen Chatwechseln regulär erprobt. Keine zusätzlichen künstlichen Erstintegrationsproben. Zwei unabhängige Abnahmen des finalen Stands und gesonderte Governance-Mergeentscheidung bleiben unverändert. | Quelle: Leons ausdrücklicher Nachführungsauftrag „PR #51: Abschließende Anpassung der Kaltstartanforderung“ vom 23.10.2026; ersetzt ausschließlich die Drei-Test-Einführungsanforderung aus D-09/ursprünglichem Auftrag. Kein eigenständiger Work-/Review-Kaltstartnachweis behauptet. |

| D-11 · 23.10.2026 · **beschlossen** | F-026: gültige vierstellige Kalenderjahre 0100–9999 für festes Fallreferenzdatum und tatsächlichen Bedarfstermin; bisherige Monatsrundung, Schaltjahrbehandlung und Priorität gültiger expliziter Termine erhalten. Numerische Überläufe und ungültige Ergebnisse kontrolliert ablehnen, Originale schützen. Keine zusätzliche fachliche Höchstlaufzeit (insbesondere keine 100-/120-Jahre-Grenze); zulässige relative Dauer folgt aus Referenzdatum und technischem Kalenderende. | Leons konkreter F-026-Workauftrag vom 23.10.2026, Abschnitt 2; entscheidet die zuvor offene technische Domäne aus der [READ-ONLY-Bewertung](../P2_F007_XLSX_F026_Bewertung.md). [Umsetzung/Prüfumfang](../F026_KALENDERDOMAENE.md); kein Releasebeschluss. |


## Fortschreibung 26.10.2026

| ID / Datum / Status | Beschluss und Gültigkeitsbereich | Quelle / Ersetzung |
| --- | --- | --- |
| D-12 · 26.10.2026 · **beschlossen** | F-019 ist für den vorgesehenen regulären CSV-Import über das vollständige unterstützte agree21-Profil mit 29 Spalten fachlich geklärt. Die bereits am 21.09.2026 bestätigte EUR-Berichtswährung und bestehende technische Umsetzung gelten fort. Generische/andere Profile erhalten dadurch keine EUR-Herkunftsbestätigung; ihre Sicherheitsgrenzen bleiben bestehen. Keine zusätzliche Benutzerbestätigung, Währungsarchitektur oder erneute F-019-Implementierung. | Leons Auftrag „V0.18.4: Versionsvorbereitung und Projektstatus“ vom 26.10.2026, §1; bestätigt den [Quellvertrag vom 21.09.2026](../V0182_ZeroTouch_CSV_Only_Verbindlicher_Nachtrag.md#präzisierung-21092026-bestätigtes-agree21-exportprofil). Ersetzt die offene Quellenentscheidung aus der früheren [P2-Bewertung](../P2_RELEASE_INTEGRITAET.md#f-019--festgestellte-quellen--und-entscheidungsgrenze) ausschließlich für diesen Anwendungsbereich; historische Erkenntnisstände bleiben erhalten. |
| D-13 · 26.10.2026 · **beschlossen, keine Releasefreigabe** | Nächste Veröffentlichung als V0.18.4 vorbereiten; Schema 11 unverändert. Versions-/Dokumentations-Draft, zwei unabhängige Abnahmen, dann gesonderte Integrationsentscheidung durch Leon. Keine bedingte Feature-Merge-Erlaubnis für diesen Versions-PR; Release und Deployment benötigen weitere ausdrückliche Autorisierung. | Derselbe konkrete Auftrag, §3–8 und anschließender Ablauf; [V0.18.4-Vorbereitung](../V0184_Releasevorbereitung.md). Frühere V0.18.3-Nachweise werden nicht umgeschrieben. |

| D-14 · 26.10.2026 · **beschlossen** | Vier UX-Nachkorrekturen nach V0.18.4: H5b/Originaldownloads/Sicherungen unter „Mehr & Einstellungen“ im Seitenleistenfuß; rein optionale Bestandsdiagnosen ohne geschützte Fälle nicht automatisch anzeigen; vollständiges responsives Vermögenshaus ohne horizontales Scrollen; Navigationsstart „Neue Beratung“ entfernen, Schnellstart und „Neuer Fall“ erhalten. Sicherheits-, Speicher- und Fachverträge unverändert; Version 0.18.4 / Schema 11. | Konkreter UX-Workauftrag vom 26.10.2026; [Umfang und Nachweise](../UX_Navigation_Recovery_Vermoegenshaus.md). Ersetzt ausschließlich die frühere Scrollpflicht und den automatischen optionalen Statushinweis aus PR #40. Kein Merge-/Release-/Deploymentbeschluss. |

## Fortschreibung 10.11.2026

| ID / Datum / Status | Beschluss und Gültigkeitsbereich | Quelle / Ersetzung |
| --- | --- | --- |
| D-15 · 10.11.2026 · **beschlossen, keine Releasefreigabe; V0.19-Priorität durch D-17 fortgeschrieben** | Nach Integration von UX-03a/03b zunächst V0.18.5 bei unverändertem Schema 11 technisch vorbereiten; danach V0.19 freier Planvergleich als nächstes größeres Feature priorisieren. Zwei unabhängige Abnahmen desselben finalen Stands und gesonderter Integrationsbeschluss für den Versions-PR; Readiness des dann aktuellen main sowie ausdrückliche Release- und Deploymentautorisierung bleiben getrennt. | Bestätigter V0.18.5-Vorbereitungsauftrag vom 10.11.2026; [Umfang](../V0185_Releasevorbereitung.md). Fortschreibung der Versionsreihenfolge nach D-13, keine Änderung von D-01 bis D-14 und keine Erweiterung der Prozessbefugnisse. V0.19 erhält einen gesonderten Featureauftrag. |

## Fortschreibung 13.11.2026

| ID / Datum / Status | Beschluss und Gültigkeitsbereich | Quelle / Ersetzung |
| --- | --- | --- |
| D-16 · 13.11.2026 · **beschlossen; einmalige Ausnahme nur für PR #71** | Die menschliche Nutzungsprüfung mit fachfremder Testperson und Berater ist ausschließlich für PR #71 keine Merge-Voraussetzung. Sie ist **nicht durchgeführt und nicht bestanden**. Die vollständige menschliche E2E-/Usability-Abnahme bleibt für AP-07c verpflichtend und offen. Zwei voneinander unabhängige positive fachlich-technische Abnahmen desselben finalen Heads, vollständige Push-/PR-CI samt R1 und unmittelbare Git-/Tree-/CI-Integritätsprüfung bleiben erforderlich. Keine allgemeine Änderung der dauerhaften Doppelabnahme-Governance oder Merge-Befugnisse. | [Öffentlicher Projektleiterbeschluss](https://github.com/LeonMoebius-code/vermoegensnavigator/pull/71#issuecomment-6852006273), von Leon im Nachführungsauftrag bestätigt. Ersetzt nur die menschliche Nutzungsprüfung als Merge-Voraussetzung dieses UX1-Bausteins; D-01/D-02/D-04 und AP-07c bleiben unverändert. |
| D-17 · 13.11.2026 · **beschlossen; Priorität fortgeschrieben** | V0.19 freier Planvergleich wird vorerst zurückgestellt. Schwerpunkt bleibt die Fertigstellung des Altersvorsorge-Spezialberatungstools. Kein neuer Implementierungsumfang und keine Änderung der dauerhaften Governance. | Ausdrücklich bestätigter Projektbeschluss, im Nachführungsauftrag vom 13.11.2026 übernommen. Ersetzt ausschließlich die frühere Priorität „V0.19 als nächstes größeres Feature“ aus D-07/D-15 und älteren Statuscheckpointen; frühere Entscheidungen bleiben mit ihrem damaligen Gültigkeitsbereich erhalten. |
| D-18 · 13.11.2026 · **Veröffentlichungsstand verbindlich korrigiert; keine neue Freigabe** | Öffentlich veröffentlicht ist **V0.18.5**, Source `e444d612d5ba5194d2816a592603744e4234aee3`, erfolgreicher R1-Lauf `42851919439` vom 10.11.2026. PR #70 ist integriert und veröffentlicht. PR #71 ist nach abgeschlossener Doppelabnahme als `ba0dbd422575280e74e4899bacf1f1990e3ce30b` integriert, aber **nicht veröffentlicht**; Entwicklungsversion 0.18.5 / Schema 11. Für den Entwicklungsstand einschließlich #71 besteht keine Release- oder Deploymentfreigabe. | Leons verbindliche Fortsetzungsentscheidung nach Preflight-STOP vom 13.11.2026; [R1](https://github.com/LeonMoebius-code/vermoegensnavigator/actions/runs/42851919439), [Integration #71](https://github.com/LeonMoebius-code/vermoegensnavigator/commit/ba0dbd422575280e74e4899bacf1f1990e3ce30b), [aktueller Status](PROJECT_STATUS.md). Korrigiert ausschließlich die ursprüngliche Nachführungsvorgabe „öffentlich weiterhin V0.18.4“. Historische Release- und Vorbereitungsbeschlüsse bleiben erhalten; keine rückwirkende Freigabe aus diesem Eintrag. |

Historische Einordnung zu D-10: Die Aussage zu fehlenden Work-/Review-Kaltstarts
beschreibt den Stand vom 23.10.2026. Leon bestätigt die erfolgreiche reale
Übernahme des unabhängigen Review-Chats am 13.11.2026; ein eigenständiger
Work-Kaltstart ist weiterhin nicht als durchgeführt belegt. Der damalige
Einführungsbeschluss wird dadurch nicht geändert.

Für diesen Dokumentationsauftrag gilt unverändert: zwei getrennte Abnahmen,
danach gesonderte Integrationsentscheidung durch Leon. Keine Integration allein
aufgrund der bedingten Feature-Mergebefugnis; kein eigenes GO, Merge, Release
oder Deployment durch Work. Quelle: Nachführungsauftrag und Fortsetzungsentscheidung
vom 13.11.2026; bestehender Pflegevertrag.

## Fortschreibung 16.11.2026

| ID / Datum / Status | Beschluss und Gültigkeitsbereich | Quelle / Ersetzung |
| --- | --- | --- |
| D-19 · 16.11.2026 · **fachlich beschlossen, Umsetzung freigegeben; Wirksamkeit erst nach gesonderter Integration** | GOV-02 entwickelt D-01/D-02 ausschließlich für künftige regulär beauftragte Features fort: Standardfeatures benötigen einen vollständigen organisatorisch unabhängigen Review, kritische Änderungen zwei vollständige, voneinander und von Work unabhängige Reviews desselben finalen Stands. Tatsächliche Auswirkungen bestimmen die Risikoklasse. Projektleitung stuft vorläufig ein, Work prüft fortlaufend, Reviewer prüfen mit Hochstufungsrecht. Unsicherheit bedeutet kritisch. Keine Umgehung durch Herabstufung nach Review oder künstliche Paketaufteilung. Neu erkannte kritische Auswirkungen erfordern Doppelabnahme, relevante Änderungen erneute betroffene Prüfungen und Abnahmen. NO-GO, Widersprüche oder fehlende Nachweise bedeuten HOLD. Projektleitung übernimmt Konzeption, Priorisierung, Koordination, Einstufung, Prüfung belastbarer kompakter Berichte, Blocker-/Restrisikobewertung, unmittelbare Integritätskontrolle und zulässige Feature-Merges. Keine routinemäßige vollständige Code-/Diff-/CI-Originalprotokollprüfung durch die Projektleitung, gezielte Nachprüfung bei konkreten Zweifeln bleibt verpflichtend. Vollständige unabhängige Fach-/Technikabnahme ausschließlich in Review-Chats. Bedingte Feature-Mergebefugnis nach risikogemäß einem oder zwei ausdrücklichen unabhängigen GO, gleicher finaler Identität, unveränderten vollständigen Push-/PR-/R1-Gates, Originalnachweisen sowie Git-/Tree-/Parent-Kontrolle, Head-SHA-Bindung und main-Nachprüfung. Work prüft selbst vollständig, erteilt kein unabhängiges GO und mergt nicht. Governance, Release, Deployment, Rollback und Settings bleiben gesonderten Autorisierungen vorbehalten. AP-07c bleibt verpflichtend und offen. | Leons freigegebener GOV-02-Work-Auftrag vom 16.11.2026, §§2–6 und 10. [Rollen und Verfahren](OPERATING_MODEL.md#rollen-und-befugnisse), [Risikoklassen](OPERATING_MODEL.md#risikoeinstufung-und-unabhängige-reviews), [Berichtsformat](OPERATING_MODEL.md#review-abschlussbericht-und-übergabe), [Integritätskontrolle](OPERATING_MODEL.md#unmittelbare-integritätskontrolle-und-feature-merge). Fortschreibung ausschließlich der Review-Aufgabenverteilung und erforderlichen Review-Anzahl aus D-01/D-02. D-05, technische Sicherheits-/Evidenzanforderungen, Sonderfreigaben und übrige Fachentscheidungen bleiben erhalten. |

**Übergang:** Zwei organisatorisch unabhängige vollständige GO-Entscheidungen
für den identischen finalen GOV-02-Stand und danach Leons gesonderte ausdrückliche
Integrationsentscheidung bleiben erforderlich. Erst nach erfolgter Integration
gilt D-19 für künftige Feature-Aufträge. Bis dahin gelten die bisherigen D-01/D-02.
Keine eigene Erleichterung für GOV-02, keine automatische Integration durch die
Projektleitung, kein Merge durch Work. Abgeschlossene Reviews und historische
Merges werden nicht nachträglich umklassifiziert.

## GOV-03 16.11.2026

| ID / Datum / Status | Beschluss und Gültigkeitsbereich | Quelle / Ersetzung |
| --- | --- | --- |
| D-20 · 16.11.2026 · **fachlich beschlossen, Umsetzung freigegeben; Wirksamkeit erst nach gesonderter Integration** | GOV-03 führt verpflichtende automatische Checkout-Identitätsprüfung anhand tatsächlicher Git-Objekte und kleine JSON-Nachweise mit Run-/Attempt-Zuordnung ein. Strukturierte GitHub-Run-/Job-/Artefaktquellen sind künftig bei vollständig erfolgreichen, widerspruchsfreien finalen Push-/PR-Läufen der reguläre Evidenzweg. Pauschale vollständige Originaljoblogauswertung und zusätzliche Routinearchive, große ZIP-Abnahmepakete und Git-Bundles entfallen. Alle bisherigen Tests und CI-Gates bleiben unverändert verpflichtend. Fehlende, unzuverlässige oder widersprüchliche Belege, Fehler, unklare Ausführung oder begründete Zweifel erfordern vertiefte Originalquellenprüfung und HOLD. Nachweislich gleichwertige alternative Originalbelege sind bei ausdrücklich dokumentierter Beweiskraft und Standzuordnung zulässig, keine bloßen Behauptungen. D-05, Originalschutz, Review-Tiefe, D-19 mit risikobasierten Review-Anzahlen und sämtliche Merge-/Sonderfreigabebefugnisse bleiben erhalten. Originalerhalt verlangt keine zusätzliche Routinekopie. Vorhandene Archive nicht pauschal löschen. GitHub-Artefakte sind zeitlich begrenzt verfügbar, bei expliziter Langfristpflicht gezielt sichern. | Leons freigegebener GOV-03-Auftrag vom 16.11.2026. [CI und Evidenz](OPERATING_MODEL.md#ci-und-evidenz), [Übergang](OPERATING_MODEL.md#gov-03-übergang-und-wirksamkeit). Fortschreibung ausschließlich der manuellen Nachweis-/Archivierungsroutine aus D-04 und bisherigen Evidenzregeln, keine Aufhebung technischer Gates oder des D-05-Identitätsvertrags. D-01 bis D-19 bleiben historisch nachvollziehbar. |

**Übergang:** GOV-03 benötigt zwei organisatorisch unabhängige vollständige
GO-Reviews desselben finalen Stands und danach Leons gesonderte ausdrückliche
Integrationsentscheidung. Work erteilt kein unabhängiges GO und mergt nicht.
Bis zur Integration gelten die bisherigen Nachweispflichten auch für GOV-03
selbst. Neue JSON-Belege sind zusätzliche Evidenz, keine eigene Befreiung.
Technisch nicht verfügbare bisherige Pflichtoriginale bedeuten HOLD und Vorlage
zur gesonderten Entscheidung, keine automatische Ausnahme. Keine rückwirkende
Umdeutung früherer Reviews, HOLD-Entscheidungen oder Ausnahmen.

## GOV-04 17.11.2026

| ID / Datum / Status | Beschluss und Gültigkeitsbereich | Quelle / Ersetzung |
| --- | --- | --- |
| D-21 · 17.11.2026 · **Umsetzung freigegeben, Wirksamkeit erst nach gesonderter Integration und wirksamem Merge-Schutz** | Gewöhnliche Entwicklungs-Pushes nutzen Checkout-Identität, gezielte Sicherheitsregressionen, schnelle Fachkernprüfungen, Typecheck und Diffcheck. Erforderlich sind die erfolgreiche schnelle finale Push-CI auf dem tatsächlichen finalen Remote-Head und die erfolgreiche vollständige finale PR-CI auf dem aktuell geprüften synthetischen Merge gegen aktuelles main einschließlich unverändertem Verify, sämtlichen vorhandenen Fach-/Regressionstests, Build, Browser, R1 und maschinenlesbarer Identität. Der bisherige erforderliche Status bleibt exklusiv dem vollständigen PR-Abschlussgate zugeordnet. Fehlgeschlagene, übersprungene, fehlende oder veraltete Vollprüfungen dürfen nicht freigeben. Strikter aktueller Base-Schutz, Head-/Merge-Zuordnung und PR-Pflicht ohne direkten main-Push müssen wirksam sein. Settings zunächst ausschließlich lesen, erforderliche Änderungen gesondert entscheiden. | Leons freigegebener WORK-AUFTRAG C – GOV-04, präzisiert durch Nachbesserung G04-R1-01. D-21 ist die spätere Fortschreibung der CI-Anforderungen aus D-05, D-04, D-19 und D-20 ausschließlich insoweit, als diese eine vollständige Push-CI voraussetzen. Der ursprüngliche D-05-Beschluss und die übrigen historischen Beschlüsse bleiben unverändert. Originalerhalt, identischer Git-Tree einschließlich Bytes und Modi, identischer direkter Parent, transparente Identitäten und sonstige Transportbedingungen bleiben verbindlich. GOV-02-Risikomodell, GOV-03-Identitätsnachweise und R1-Release-/Rollback bleiben erhalten. [Vertrag](GOV04_CI_MODELL.md), [Übergang](OPERATING_MODEL.md#gov-04-übergang-und-wirksamkeit). |

**Übergang:** GOV-04 ist kritisch. Zwei organisatorisch unabhängige vollständige
Reviews mit GO für denselben finalen Stand und Leons gesonderte ausdrückliche
Integrationsentscheidung sind erforderlich. Die neue Routine gilt erst nach
Integration und wirksamem Merge-Schutz. Bis dahin bleibt die vollständige
Push-/PR-Routine auf main gültig. Der isolierte Draft dient der beauftragten
technischen Erprobung. Work erteilt kein unabhängiges GO und mergt nicht.
Keine Settings-, Release-, Deployment- oder Rollbackfreigabe.

Neue Einträge nur für tatsächlich bestätigte Grundsatz-/Fachentscheidungen:
Datum, beschlossen/vorgeschlagen/ersetzt, Inhalt, Gültigkeit, Quelle und explizite
Ersetzung vermerken. Eine technische Zwischenkorrektur ist kein neuer Grundsatz.
Bei Ersetzung alten Eintrag sichtbar erhalten und auf Nachfolger verweisen.

## GOV-05 · 25.11.2026

| Beschluss | Fortschreibung | Grundlage |
| --- | --- | --- |
| D-22 · **Umsetzung freigegeben, Wirksamkeit erst nach gesonderter Integration** | Präzisiert D-05 für beauftragte reguläre Features. Die im konkreten Work-Auftrag erteilte Transportbefugnis umfasst den initialen Transport und notwendige Fast-forward-Korrekturen desselben Pakets. Initial ist der frisch bestätigte direkte Parent `main`, bei Fortsetzungen der frisch bestätigte bisherige Feature-Head. Original und Remote müssen denselben Parent und den identischen rekursiven Tree haben. Branchanlage bindet die Abwesenheit des autorisierten Namens, Aktualisierung bindet atomar oder gleichwertig den erwarteten bisherigen Head und bewahrt die Historie. Originalobjekte bleiben überprüfbar erhalten. | [GOV-05-Vertrag](GOV05_TRANSPORT_CI_REVIEW.md#d-22--transport), [Übergang](OPERATING_MODEL.md#gov-05-übergang-und-wirksamkeit). GOV-05 nutzt ausschließlich seine eigene konkrete Transportautorisierung. D-21 und die getrennten Sonderfreigaben gelten fort. |
| D-23 · **Umsetzung freigegeben, Wirksamkeit erst nach gesonderter Integration** | Führt das vollständige D-21-PR-Gate mit einem versiegelten Pages-Build und vier isolierten Playwright-Shards aus. Fachtests, Typecheck, R1, Diff und CI-Regressionsschutz bleiben verpflichtend. Der einzige Required Check verlangt vollständige, erfolgreiche, aktuelle PR-Prüfungen mit nachgewiesener exakter Testfallmenge und Build-/Checkout-Identität desselben Laufs und Attempts. | [GOV-05-Vertrag](GOV05_TRANSPORT_CI_REVIEW.md#d-23--vollständige-pr-prüfung). Fortschreibung der Ausführungsform von D-21. Ursprünglich blieb `npm run verify` auch der sequenzielle Release-Einstieg. [GOV-08](GOV08_CI_RELEASE_PERFORMANCE.md) beschreibt die parallele Fortschreibung des Releasepfads. |
| D-24 · **Umsetzung freigegeben, Wirksamkeit erst nach gesonderter Integration** | Führt D-19/D-20 bei unveränderter Review-Anzahl, Unabhängigkeit und fachlich-technischer Tiefe fort. Eigenständig verifizierte vollständige CI ist Ausführungsbeleg. Eigene risikobezogene Gegenproben bleiben Pflicht. Nach HOLD können Reviewer ihre eigenen weiterhin belegbar gültigen Teilnachweise übernehmen. Der neue finale Head und alle betroffenen Anforderungen sind neu zu bewerten. Übergaben bleiben knapp. | [GOV-05-Vertrag](GOV05_TRANSPORT_CI_REVIEW.md#d-24--unabhängige-abnahme-und-übergabe). R88-A01 bis A03 dienen als Erfahrung. A04/A05 und die historische Transportausnahme bleiben auf PR #88 beschränkt. |

## GOV-07 · 01.12.2026

**D-25 · beschlossen, wirksam nach gesondert freigegebener Integration.**
Quelle ist Leons GOV-07-Auftrag vom 01.12.2026. D-25 führt D-19 und D-24
bei Review-Anzahl, Prüfumfang und Übergabe fort. Frühere Beschlüsse und
einmalige Freigaben bleiben in ihrem damaligen Geltungsbereich nachvollziehbar.

- Ein unabhängiger Review ist auch bei fachlichen Änderungen der Regelfall.
  Ein zweiter ist bei besonders hohen konkreten Risiken oder begründeten
  fachlichen Zweifeln erforderlich. Alle erforderlichen GO binden den finalen
  Stand. Die Trennung von Work, Projektleitung und unabhängiger Abnahme gilt fort.
- Belastbare Originalnachweise weiterverwenden und redundante Vollprüfungen
  vermeiden. Nachabnahmen auf betroffene Bereiche und die Prüfung der neuen
  finalen Identität beschränken.
- Work entscheidet technische und gestalterische Details innerhalb des
  vereinbarten Umfangs. Stitch kann bei anspruchsvollen Gestaltungsaufgaben
  gezielt eingesetzt werden. Work-Aufträge, Review-Berichte und Übergaben
  bleiben kompakt. Leon prüft persönlich die Nutzung nach jedem UX-Arbeitspaket.
- Alle technischen Pflichtgates, Sicherheitsmechanismen, Originalnachweise,
  Git-Integritätsanforderungen und gesonderten Freigabebefugnisse gelten fort.

GOV-07 selbst erfordert genau einen unabhängigen Review zum finalen Head
und nach GO die gesonderte Integrationsfreigabe. GOV-06 ist abgeschlossen.
Die nächste Priorität ist A1, danach A2, A3, A4.1, A4.2 und A4.3.
[Ablauf und Übergang](OPERATING_MODEL.md#gov-07-übergang-und-wirksamkeit),
[Projektstatus](PROJECT_STATUS.md).

## ORG-O01 · Freigabe des Produktkatalogs für A3 · 04.12.2026

Der Projekteigner hat für [PR #100](https://github.com/LeonMoebius-code/vermoegensnavigator/pull/100)
die öffentliche Anzeige aller veröffentlichungsberechtigten Produktmerkmale sowie der sechs
K1-Effektivkosten-Arbeitswerte freigegeben. Die Annahmen werden als Modellwerte ausgewiesen.
Herstellerplanung, verbindliche Tarifkosten und projektspezifische Modellannahmen bleiben
fachlich getrennt. Die öffentliche A3-Anwendung lädt den freigegebenen Bestand direkt.
A4.2, A4.3 und A5 können denselben versionierten Katalog verwenden.

Die Freigabe gilt für den Produktdatenbestand in Quellcode, Build und Anzeige. Sie umfasst
keine Herausgabe von Herstellerunterlagen mit einem Vermerk zur ausschließlich internen
Verwendung. Bei R+V betrifft das unter anderem die tarifbezogene Zuordnung konkreter ETF-Anteilklassen
mit ISIN und TER sowie einzelne nur intern belegte Auszahlungsfristen und die Anpassungsformel.
Bei Union bleiben konkret intern belegte Herstellerpreisdetails für Pro und Garantie sowie einzelne Zeit- und Steuerungsdetails separat.
Für sämtliche sechs Produkte sind die freigegebenen K1-Modellwerte verfügbar.
Produktmerkmale aus Unterlagen für Beratende sind verwendbar, soweit die Datensätze
keiner konkreten Veröffentlichungsbeschränkung unterliegen.

Der private Fachbestand und die freigegebene Projektion werden getrennt ausgeliefert. Im
öffentlichen Checkout liegt ausschließlich die freigegebene Projektion im Format
`avd.catalog.v1`. Ein neuer Katalogstand muss als Ganzes mit seinen versionierten Referenzen
validiert sein. Veröffentlichungsrechte und Gültigkeit werden pro Datensatz geprüft.
Kundendaten, Zugangsdaten, fallbezogene Modell- und Exportrechte sowie Freigaben für
produktbezogene Rechenläufe unterliegen weiterhin ihren eigenen Schutzverträgen.
