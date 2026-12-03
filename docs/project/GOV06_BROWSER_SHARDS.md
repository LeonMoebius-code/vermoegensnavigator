# GOV-06 · Laufzeitbalancierte Browser-Shards

Seit 01.12.2026 mit
[PR #91](https://github.com/LeonMoebius-code/vermoegensnavigator/pull/91)
integriert. Für GOV-06 galt die einmalige Freigabe eines unabhängigen GO
zum finalen Head mit gesonderter Integrationsentscheidung. Der Merge
`440a0aad7f8a01a363fc2adf75071bd18fd75642` dokumentiert beide Voraussetzungen,
1.008 erhaltene Test-IDs und den erfolgreichen
[PR-Lauf in 6:15 Minuten](https://github.com/LeonMoebius-code/vermoegensnavigator/actions/runs/46628545151/attempts/1).
Die folgende Beschreibung hält den integrierten GOV-06-Stand fest.
[GOV-08](GOV08_CI_RELEASE_PERFORMANCE.md) beschreibt die Fortführung mit
automatischer Aktualisierung und gemeinsamer Release-Prüfung.
Der [GOV-05-Vertrag](GOV05_TRANSPORT_CI_REVIEW.md) bleibt Grundlage für
PR-Abschluss und Nachweise.

Playwright entdeckt das vollständige Inventar einmal beim kanonischen
Pages-Build. Alle Fälle einer Datei bleiben einschließlich aller Projekte
und ihrer Reihenfolge innerhalb der Datei auf einem Runner. Beim
Ausgangsbestand haben die Dateien eigene Fixtures, Hooks und gegebenenfalls
isolierte Browserzustände oder temporäre Arbeitsverzeichnisse. Die Prüfung
der Helferimporte, Host-/Servernutzung und Schreibpfade ergab keine
Abhängigkeit zwischen Testdateien.

Die [versionierten Gewichte](../../scripts/ci-browser-weights.json) summieren
die gerundeten Testzeiten aus den 1.008 erfolgreichen Playwright-Logzeilen
von [Run 46603019848, Attempt 1](https://github.com/LeonMoebius-code/vermoegensnavigator/actions/runs/46603019848/attempts/1).
Pro unbekanntem oder zusätzlichem Fall kommen 60.000 ms hinzu, entsprechend
dem konfigurierten Test-Timeout. Die Planung sortiert ganze Dateien nach
absteigendem Gewicht, bei Gleichstand nach Pfad, und weist jede Datei dem
leichtesten der fünf Shards zu. Bei Gleichstand erhält der Shard mit der
niedrigsten Nummer die Datei. Die Schätzung umfasst die Testzeit.

Der versiegelte Plan wird an das vollständige Inventar, den Build und die
Checkout-Identität gebunden. Die Build-Bindung hat Schema 2 für den
gewichteten Plan. Run-/Attempt-Artefaktnamen und der Receipt-Umschlag nach
GOV-05 bleiben gültig. Jeder Browser-Runner prüft zunächst seine exakte
Dateiselektion mit Playwright-Discovery. Die tatsächliche Ausführung
bestätigt die vollständige Fallidentität und jedes Einzelergebnis.
Der Abschlussjob fordert fünf aktuelle Shard-Jobs und fünf zugehörige
Receipts und bestätigt seine eigenen vorangehenden Pflichtschritte.
Jeder Shard arbeitet mit einem Worker und einem eigenen Pages-Server.

Gemessen wird der reguläre PR-Lauf vom Runstart bis zum Pflichtabschluss.
Die Übergabe weist Browserstep, übrige Jobzeit, Wartezeiten und gesamte
Runnerzeit getrennt aus. Die Referenz beträgt 681 s. Das Ziel liegt unter
420 s. Der schnelle Development-Push sowie der lokale und der Release-Einstieg
über `npm run verify` behalten ihren bisherigen Umfang.
