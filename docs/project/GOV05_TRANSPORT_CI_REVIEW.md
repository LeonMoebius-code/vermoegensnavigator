# GOV-05 · Transport, vollständige CI und unabhängige Abnahme

Mit [PR #89](https://github.com/LeonMoebius-code/vermoegensnavigator/pull/89)
nach zwei unabhängigen GO und gesonderter Freigabe integriert. Zur heutigen
Anwendung gelten die Fortschreibungen durch [GOV-06](GOV06_BROWSER_SHARDS.md)
[GOV-07](OPERATING_MODEL.md#gov-07-übergang-und-wirksamkeit) und
[GOV-08](GOV08_CI_RELEASE_PERFORMANCE.md).

## D-22 · Transport

- Der konkrete Work-Auftrag bestimmt Branch, Scope und Befugnis. Bei neuen
  Branches die Abwesenheit des autorisierten Namens und die Basis frisch prüfen.
  Direktes Parentpaar ist lokal und remote identisch: bei der Erstanlage der
  verifizierte main-Stand, bei der Korrektur der frisch bestätigte Feature-Head.
- Neue Refs exklusiv anlegen. Für Korrekturen die erwartete alte Head-SHA beim
  tatsächlichen Ref-Update atomar oder gleichwertig absichern und nur einen
  direkten Fast-forward zulassen. Eine Vorabprüfung allein bindet den Ref nicht.
  Jeden Folgecommit erneut binden. Lokale Originalobjekte prüfbar erhalten.
- Vor und nach Transport tatsächliche Commit- und Tree-Objekte prüfen. Die
  vollständige rekursive Identität schließt Pfade, Struktur, Bytes und
  Dateimodi ein. Original, Remote, Parent und Tree transparent festhalten.
  Abweichende Commitmetadaten allein brauchen keine weitere Einzelgenehmigung.
- Bei unerwartetem Ref-/Base-Wechsel, fremder Arbeit, fehlenden Originalen,
  fehlender Bindung, fehlenden Rechten oder neuer Scope-/Fachentscheidung
  anhalten. Bestehende Arbeit schützen und Basiswechsel beurteilen.
  Rebase, Squash, Force-Push, Direkt-main, Merge und Sonderoperationen
  brauchen ihre eigenen geltenden Voraussetzungen und Befugnisse.
- Die einmalige historische Transportausnahme zum PR-#88-Original
  `5384c0a6282b82565c4e3ae50235d1d302b919a2` bleibt ausschließlich diesem
  Fall zugeordnet. Governance-Transport und Governance-Merge sind jeweils
  konkret zu autorisieren. D-21 verlangt weiterhin finale Push- und PR-CI.

## D-23 · Vollständige PR-Prüfung

Die Tabelle beschreibt den ursprünglichen GOV-05-Stand mit vier Shards.
GOV-06 führte fünf gewichtete Shards ein. [GOV-08](GOV08_CI_RELEASE_PERFORMANCE.md)
führt sie mit zwölf Shards, automatisch aktualisierten Laufzeitdaten und
einer gemeinsamen Prüfpipeline für PR und Release fort.

| Job | Verbindliche Prüfung |
| --- | --- |
| Build, Browserinventar und R1 | Ein Pages-Build auf dem synthetischen PR-Merge. R1 prüft die versiegelten Buildbytes und führt die vollständigen Operationalregressionen mit Wegwerfkopien aus. Playwright liefert das vollständige Inventar und vier Zuordnungen. Ein Run-/Attempt-Artefakt enthält Build und Plan. |
| Fachtests und Typecheck | Der Fach- und Typecheck-Teil von `npm run verify` läuft auf einem eigenen Runner. GOV-03/04-Regressionsschutz und Diffcheck bleiben Pflicht. |
| Browser-Shards 1–4 | Eigene Runner, je ein Worker, eigene Server und Diagnosen. Der Build wird vor und nach dem Lauf anhand von R1-Manifest, Build- und Planprüfsumme geprüft. Das Inventar identifiziert Fälle über Playwright-ID, Projekt, Datei und vollständigen internen Titelpfad. Ergebnisse müssen für jeden zugeordneten Fall genau einmal `passed` sein. |
| Tests, Typecheck, Build und Browser | Einziger Pflichtstatus, `always()` nach allen drei Jobgruppen. Prüft GitHub-Jobresultate und veröffentlichte Pflichtstep-Abschlüsse des exakten Attempts, `outcome` und `conclusion` in den Receipts, die vollständige Shard-Menge und Buildbindung. Prüft tatsächliche Git-Objekte und aktuelle main-/PR-Head-/Merge-Refs erneut. |

Die Artefaktnamen binden Run und Attempt. Fehlende oder fremde Receipts, Jobs
oder Testidentitäten sperren das Gate. Bei Wiederholung den vollständigen
regulären Lauf ausführen. Job- oder Fehlerruns allein liefern keinen
vollständigen neuen Attempt. Der Abschluss verwendet ein auf Lesen begrenztes
Actions-Token für die strukturierten Jobdaten. Der Required Check bleibt an
GitHub Actions (App 15368) und das bestehende strikte main-Ruleset gebunden.

Der lokale Einstieg `npm run verify` bleibt vollständig. Der Releasepfad
führt seinen vollständigen Prüfumfang seit GOV-08 in parallelen Jobs aus. Development CI bleibt der schnelle Push-Pfad. Die verteilte
Browserprüfung verwendet die bestehende Suite und den echten Pages-Server.
Bereits vorhandene fachliche Vergleichs-Fixtures behalten ihre Aufgabe.
Testdateien, CP0B, Retry-Verhalten, Release- und Rollback-Verträge bleiben
unverändert. Laufzeiten werden an erfolgreichen regulären Läufen verglichen.

## D-24 · Unabhängige Abnahme und Übergabe

D-24 führte risikobezogene Gegenproben, Wiederverwendung belegbar gültiger
Teilnachweise nach HOLD und kompakte Übergaben ein. Die ursprüngliche
Review-Anzahl und Übergabeform sind historisch in [DECISIONS](DECISIONS.md#gov-05--25112026)
eingeordnet. Die R88-Ausnahmen A04/A05 bleiben auf PR #88 beschränkt.
Für aktuelle Aufträge ab GOV-07 gelten das
[Reviewverfahren](OPERATING_MODEL.md#risikoeinstufung-und-unabhängige-reviews)
und die [kompakte Übergabe](OPERATING_MODEL.md#review-abschlussbericht-und-übergabe).
