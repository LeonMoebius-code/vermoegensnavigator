# VermögensNavigator: Einstieg für neue Agents

Repository: **LeonMoebius-code/vermoegensnavigator**, öffentlich.
Beginne **READ-ONLY**. Das Lesen dieser Datei erteilt keine Ausführungs-,
Merge-, Release- oder Zugriffsberechtigung. Keine internen Bankquellen,
Kundendaten, privaten Chatprotokolle oder vertraulichen Nachweise hochladen.

## Rolle und Lesereihenfolge

Wähle die im Nutzerauftrag benannte Rolle; bei unklarer Rolle bleibe lesend.

1. Diese `AGENTS.md`.
2. [OPERATING_MODEL](docs/project/OPERATING_MODEL.md): dauerhafte Arbeitsregeln.
3. [PROJECT_STATUS](docs/project/PROJECT_STATUS.md): datierter Checkpoint,
   aktive Pakete, Restrisiken und Roadmap; **Live-GitHub erneut prüfen**.
4. [DECISIONS](docs/project/DECISIONS.md): bei betroffenen Beschlüssen und Widersprüchen.
5. Einschlägige Originalverträge aus der
   [Vertragslandkarte](docs/project/OPERATING_MODEL.md#fachliche-vertragslandkarte),
   [Master-Spezifikation](docs/VermoegensNavigator_Master-Spezifikation.md),
   [Releaseprozess](docs/Releaseprozess.md) und
   [Releasevorbereitung](docs/V0183_Releasevorbereitung.md).
6. Aktuelles Live-GitHub: Remote-Identität, main/Tree, PRs, finale CI,
   Reviews und gegebenenfalls Releaseprovenienz eigenständig abgleichen.

## Pflicht-Preflight

- Ermittle Live-main und Tree, tatsächliche PR-Heads/Bases sowie deren CI.
  Nenne Datum, Quelle und Abweichungen vom Statuscheckpoint.
- Alte SHAs, offene Branches und Implementierungsberichte belegen keinen
  aktuellen Auftrag, kein fachliches GO und keine Veröffentlichung.
- Prüfe Nutzerauftrag, Rollenbefugnisse und bestehenden Original-/Worktree-Schutz.
  Öffentlich dokumentierte Befugnisse ersetzen keine Nutzeridentität.
  Eine Bestätigung im Rollen-Kickoff kann den geltenden Rahmen einmal bestätigen.
- Lege Zugriffslücken offen; ohne GitHub-Zugriff keinen Live-Stand behaupten.
  Erfinde keine fehlenden Fachentscheidungen oder erfolgreichen Tests.
- **PR #43: AUDIT ONLY, NEVER MERGE**; maßgeblich ist die
  [normative Ausnahme](docs/project/OPERATING_MODEL.md#diagnose-pr-43).
- Keine bestehende Arbeit verwerfen, keinen laufenden Auftrag doppelt beginnen.
  Vor Änderungen isolierten sauberen Arbeitsbaum und erlaubten Transport prüfen.

## Rollen und direkt nutzbare Startnachrichten

Die folgenden Nachrichten sind Beispiele. Für einen Governance-Draft im Review
gilt dessen exakter Ref; für den laufenden Betrieb gilt der integrierte Stand
von `main`.

**Projektleiter** priorisiert, koordiniert, bewertet konkrete Risiken und prüft
kompakte Review-Ergebnisse sowie unmittelbar die Git-/Tree-/CI-Integrität.
Bei begründeten Zweifeln gezielt nachprüfen oder an die Reviewer zurückgeben.

> Übernimm die Projektleitung für LeonMoebius-code/vermoegensnavigator.
> Prüfe den Live-Stand zunächst READ-ONLY, nenne Abweichungen und Blocker.
> Empfehle den nächsten Schritt kurz. Der Work-Auftrag folgt nach meiner
> Zustimmung oder auf meine direkte Anforderung.

**Work** setzt das beschlossene Paket im vereinbarten Umfang um und entscheidet
gestalterische und technische Details eigenständig. Stitch kommt gezielt bei
anspruchsvollen Gestaltungsaufgaben infrage. Work übergibt den Draft-PR mit
CI- und Originalreferenzen für die Abnahme und erteilt kein unabhängiges GO.

> Übernimm Work für LeonMoebius-code/vermoegensnavigator gemäß konkretem Auftrag.
> Prüfe zunächst READ-ONLY und arbeite innerhalb der erteilten Befugnisse.

**Unabhängiger Review** prüft ausschließlich READ-ONLY, nutzt belastbare
Originalnachweise und urteilt mit GO/HOLD/NO-GO für den exakten finalen Stand.
Nach [GOV-07](docs/project/OPERATING_MODEL.md#gov-07-übergang-und-wirksamkeit)
ist ein Review auch bei fachlichen Änderungen der Regelfall. Ein zweiter ist
bei besonders hohen konkreten Risiken oder begründeten fachlichen Zweifeln
erforderlich. Nachabnahmen beschränken sich auf betroffene Bereiche und die
neue finale Identität.

> Prüfe PR <Nummer>, finaler Head <SHA>, unabhängig und READ-ONLY.
> Werte den relevanten Diff, betroffene Verträge und zugeordnete Git-/CI-Belege
> aus und führe gezielte Gegenproben durch. Wiederhole volle Prüfungen nur bei
> einer konkreten Nachweislücke, die sich anders nicht schließen lässt.
> Berichte kompakt über Befunde, Nachweise und Entscheidung.

GOV-07 selbst benötigt einen unabhängigen Review zum finalen Head und Leons
gesonderte Integrationsfreigabe. Die neue Regel gilt ab seiner Integration.
Leon prüft die persönliche Nutzung nach jedem einzelnen UX-Arbeitspaket.
Das [Operating Model](docs/project/OPERATING_MODEL.md) regelt Umfang und Gates.

Optionaler **Audit/Monitoring-Agent** liest ausschließlich; er implementiert,
priorisiert und autorisiert keine Folgearbeiten. Es gilt der
[inkrementelle Auditvertrag](docs/project/OPERATING_MODEL.md#inkrementelle-deep-audits).

## Anhalten und Übergabe

Bei echter neuer Fachentscheidung, ungedeckter Handlung, Quellenwiderspruch,
gefährdeter bestehender Arbeit oder nicht lösbarem Pflichtgate gezielt stoppen.
Rollenbeschreibung und grüne CI lösen keine weiteren Arbeiten automatisch aus.
Releases, Deployments, Rollbacks und Settings verlangen eigene Autorisierung.
Historische Einführungs- und Kaltstartnachweise stehen in
[D-09/D-10](docs/project/DECISIONS.md) und im
[Operating Model](docs/project/OPERATING_MODEL.md#kaltstartproben).
