# GOV-08 · CI und Release-Prüfung

GOV-08 tritt nach unabhängiger Abnahme und gesondert freigegebener Integration
in Kraft. Ausgangspunkt ist `bd14631d56b5d91a2f5ec87ce07e50c053b268d9`.
D-22 bis D-25, die Regeln des Main-Rulesets und die getrennte Veröffentlichung
gelten fort.

## Prüfpfad

- Development CI führt weiterhin die Checkout- und Sicherheitsregressionen,
  `npm run verify:development` und den Diffcheck aus. Der npm-Cache von
  `setup-node` entfällt hier und in der Prüfpipeline. Die kleine Dependency-Menge
  wurde in den Originalruns in 2–3 s installiert. Cache-Setup und -Nachlauf
  kosteten teils länger. `npm ci` erzwingt weiterhin Lockfile und Integrität.
  Jeder Browser-Shard läuft im offiziellen Playwright-Noble-Image für
  die Lockfile-Version, gebunden an den Linux-amd64-Manifest-Digest. Der
  Pflichtschritt startet Chromium und prüft Paket und Browserversion.
  Chromium und die Systembibliotheken kommen aus dem Image.
- PR-CI, Release und GOV-08-Release-Probe rufen dieselbe Prüfpipeline auf.
  Build und vollständiger Fach-/Typecheck-Teil von `npm run verify` laufen
  parallel. Der Build prüft R1 samt Betriebsregressionen und erstellt Inventar
  und Plan. Alle Browserjobs prüfen vor und nach der Ausführung dieselben
  Buildbytes. Je Shard laufen ein Worker und der vorhandene Pages-Testserver.
  Der lokale Einstieg `npm run verify` bleibt vollständig und sequenziell.
- Der Abschluss liest die tatsächlichen Jobs und Pflichtsteps des exakten
  Attempts, verlangt eindeutige Artefakte desselben Runs und Source-SHA sowie
  vollständige, erfolgreiche Receipts. Der reguläre PR-Abschluss allein führt
  den Required Check und prüft erneut die aktuellen Main-, Head- und Merge-Refs.
  Der Live-Releaseabschluss akzeptiert nur den beim manuellen Main-Dispatch
  gebundenen SHA im ersten Attempt. Der Probeabschluss nutzt seinen tatsächlichen
  Push-SHA, dieselben Prüfprimitive und einen ausdrücklich nicht veröffentlichbaren
  Nachweis. Die Probe ist auf den GOV-08-Work-Branch beschränkt.

## Verteilung und Messdaten

Die Startmessung umfasst 1.034 Einzelläufe aus
[PR-CI 47091052237, Attempt 1](https://github.com/LeonMoebius-code/vermoegensnavigator/actions/runs/47091052237/attempts/1).
Ein langlebiger Worker pro Runner und zwölf Shards begrenzen den Aufwand.
Die aus Run 47091052237 simulierten Maxima reiner Testzeit auf Dateiebene
betragen bei 5 / 8 / 10 / 12 / 16 Shards 246 / 199 / 199 / 199 / 199 s.
Mit Einzelfällen aus den drei längsten isolationsgeprüften Dateien ergeben
sich 245 / 153 / 123 / 103 / 77 s. Zwölf Shards sparen gegenüber zehn etwa
20 s Testzeit. Sechzehn sparen weitere 26 s bei vier zusätzlichen Chromium-
Installationen und größerem Risiko überlappender Runner-Warteschlangen.
Die übrigen Tests bleiben nach Datei gruppiert. Die freigegebenen
Split-Dateien und Browser-Fixtures werden per Git-Blob bzw. Digest gebunden.
Änderungen daran fallen auf Dateiverteilung zurück. Playwright-Discovery
bestätigt alle selektierten Projekte, Titelpfade und Test-IDs vor der Ausführung.

Jeder grüne Abschluss veröffentlicht numerische Testzeiten und Identität im
Run-/Attempt-Artefakt. Der Build liest bis zu drei frische erfolgreiche
Stichproben aus demselben Repository, deren Head in der Main-Historie des
Kandidaten liegt. Er prüft Archivdigest, Herkunft, Run und Attempt sowie
Quellfingerabdrücke des ursprünglichen Checkouts. Der historische GitHub-
Pflichtabschluss und der getrennt archivierte Originalplan binden Inventar,
Shard-Gruppierung, Build und jede Laufzeit-ID. Die Messwerte benötigen
einen separaten Archiv-Digest. Frühere Laufzeitdaten ohne diese Bindung
werden verworfen. Probe-, Fremd- und fehlgeschlagene Läufe kommen nicht in
die Historie. Ein Timeout oder ungültiger Datensatz führt zur versionierten
Startmessung für unveränderte Tests. Neue und geänderte Tests erhalten
deterministische Schätzungen. Ein Median aus kompatiblen Stichproben und
begrenzte Werte dämpfen Ausreißer. Die absteigend gewichteten Einheiten
werden deterministisch dem jeweils leichtesten Shard zugeordnet. Die
Zeitdaten verändern die Pflichtmenge nicht. Ausbleibende Runner-Kapazität
führt zu einer Warteschlange. Der Abschluss verlangt auch dann jeden Shard.

Der Releaseabschluss archiviert den versionierten, bereits geprüften
Originalplan zusammen mit seiner Gate-Bindung für 90 Tage. Beim Rollback
stammen Sollinventar und Shard-Anzahl aus diesem getrennt verifizierten
Artefakt und den ursprünglichen erfolgreichen GitHub-Jobs. Die
Release-Evidenz muss exakt damit übereinstimmen. Sequenzielle R1-v1-Releases
bleiben anhand ihres ursprünglichen Manifests und Run-Kontexts prüfbar.
