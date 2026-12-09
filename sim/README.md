# Persona-Simulation für die Autopoietic Agora

Simulierte Menschen („Personas“) benutzen die echte Plattform: Sie schreiben Statements, argumentieren, bewerten, machen Proposals, delegieren und stimmen ab. Du schaust ihnen in der App zu und bekommst danach einen Bericht.

Die Personas melden sich wie normale Nutzer an. Jede ihrer Aktionen läuft durch dieselben Sicherheitsregeln wie bei einem Menschen im Browser. Dadurch findet die Simulation auch Fehler in der Plattform.

![Beiträge der Personas in der App](docs/app-screenshot.png)

> ⚠ Personas sind keine echten Menschen. Die Simulation zeigt, ob die Mechanik hält und wo die Plattform verwirrt. Sie sagt nicht voraus, wie Auroville entscheiden würde.

---

## Schnellstart: in 1 Minute ausprobieren (ohne alles)

```bash
npm install
npm run sim:offline
```

Das läuft komplett ohne Datenbank und ohne KI, mit einfachen Regeln statt echter Personas. Es dient nur zum Anschauen. Den Bericht findest du danach unter `sim/runs/<datum>_wasser_offline/bericht.md`.

---

## Persona Lab: eine eigene Plattform nur für dich, die Bots und ein paar Gäste

Die Migration `20261201000002_persona_lab_platform.sql` legt die Plattform **„Persona Lab“** an (Kürzel `lab`). Sie ist nur mit Einladung erreichbar, und nichts davon erscheint auf „Auroville Community“. Admins der App werden automatisch Admins dieser Plattform.

- **Die Bots heißen nach ihrer Rolle**, nicht mit Namen: „Newcomer 🤖“, „Provocateur 🤖“, „Water engineer 🤖“ … Ändern kannst du das im Feld `label` der Persona-Dateien.
- **Du eröffnest Themen ganz normal in der App** (Plattform „Persona Lab“ → New Topic). Die Bots besuchen Themen von Menschen dreimal so oft wie ihre eigenen.
- **Die Bots eröffnen selbst Themen**, höchstens eines pro 24 Stunden (`--topics-per-day 2` für mehr). Die Themen kommen aus ihren `interests` in den Persona-Dateien (Wohnen, Schule, Straßen, Essen, Gesundheit …), damit nicht alles um Wasser kreist.
- **Die Bots erinnern sich** zwischen den Läufen an das, was sie geschrieben haben (`sim/runs/memory_lab.json`). So wiederholen sie sich nicht, auch wenn jede geplante Runde ein eigener Lauf ist. Wortgleiche Wiederholungen werden außerdem vor dem Speichern übersprungen.
- **Die Bots können nur reden:** schreiben, argumentieren, bewerten, abstimmen, delegieren, Themen eröffnen. Sie sind normale Mitglieder ohne Admin-Rechte. `npm run sim:check` prüft, dass sie keine Einstellungen, Rollen, Module oder Phasen ändern können.
- **Gäste einladen:** Die Gäste registrieren sich in der App. Danach trägst du unter **Admin → Platforms** ihre E-Mail-Adresse bei „Persona Lab“ ein.

```bash
npm run sim:lab                    # 5 Runden, dann Schluss
npm run sim:lab -- --rounds 10     # mehr Runden
npm run sim:lab -- --live 30       # Dauerbetrieb: alle 30 Minuten eine Runde, bis Strg+C
```

In der App wählst du oben die Plattform **Persona Lab**. Der Bericht liegt unter `sim/runs/<datum>_lab/bericht.md` und wird nach jeder Runde aktualisiert.

> Hinweis: „Nur mit Einladung“ steuert, wer die Plattform in der Auswahl betreten kann. Wer den direkten Link zu einem Thema kennt, kann es technisch trotzdem lesen. Das gilt für alle Plattformen der App und ist eine eigene Baustelle.

---

## Die Personas auf deiner Plattform laufen lassen

Du brauchst zwei Dinge:

1. **Eine Supabase-Datenbank zum Testen.** Wähle unten Weg A oder B.
2. **Einen Groq-API-Key** (console.groq.com). Hat eure App schon einen in `.env.local`, wird der automatisch genommen.

### Weg A: Eure vorhandene Supabase und Vercel, Plattform „test“ (am einfachsten)

Die App trennt Inhalte nach Plattformen (`auroville`, `test`, `private`). Die Personas schreiben nur auf die Plattform **test**. Auf „Auroville Community“ sieht man ihre Topics nicht.

**Was du dabei wissen musst:**
- Die Bot-Konten liegen in derselben Datenbank. Im Admin-Bereich und in Mitgliederlisten (zum Beispiel bei der Delegation) tauchen sie auf. Man erkennt sie am 🤖 hinter dem Namen.
- Mit `npm run sim:cleanup` löschst du danach alle Bots und ihre Topics wieder.
- Spiel vorher die neuen Migrationen ein (Schritt 2). Sie schließen Sicherheitslücken, die der Bug-Check gefunden hat.

**Schritte:**

1. Einstellungen anlegen:
   ```bash
   cp sim/.env.sim.example sim/.env.sim
   ```
   Dann `sim/.env.sim` öffnen und eintragen. Die Werte stehen in Supabase unter **Project Settings → API**:
   - `SIM_SUPABASE_URL` = Project URL
   - `SIM_SUPABASE_ANON_KEY` = `anon` / `public` key
   - `SIM_SUPABASE_SERVICE_ROLE_KEY` = `service_role` key (geheim! nur in diese Datei)
   - `SIM_ALLOW_SHARED_DB=1` einkommentieren. Das ist die bewusste Bestätigung, dass es eure echte Datenbank ist. Ohne diese Zeile verweigert die Simulation den Start, sobald mehr als 20 echte Mitglieder da sind.

2. Neue Migrationen einspielen (einmalig):
   ```bash
   npx supabase link --project-ref DEIN-PROJEKT-REF
   npx supabase db push
   ```
   Alternativ kopierst du den Inhalt von `supabase/migrations/20261201000001_security_fixes.sql` in den **SQL Editor** von Supabase und führst ihn aus.

3. Prüfen, ob alles sicher ist:
   ```bash
   npm run sim:check
   ```
   Alle Zeilen sollen ✓ zeigen (eine ⚠ ist bekannt, siehe `docs/bugcheck.md`).

4. Personas loslassen:
   ```bash
   npm run sim:run -- --delay 3000
   ```
   `--delay 3000` heißt: 3 Sekunden Pause nach jeder Aktion. So kannst du im Browser zuschauen.

5. Zuschauen: Öffne eure Vercel-Adresse, wähle oben die Plattform **Test** und öffne das Topic **„[Sim] Water meters …“**. Seite neu laden, um neue Beiträge zu sehen.

6. Am Ende steht im Terminal, wo der Bericht liegt (`sim/runs/…/bericht.md`).

### Weg B: Eigenes Supabase-Projekt nur für Tests (sauberer)

Wie Weg A, mit drei Unterschieden:
- Lege auf supabase.com ein **neues Projekt** an (zum Beispiel `agora-test`). Das ist kostenlos.
- Datenbank einrichten: Kopiere im **SQL Editor** zuerst den Inhalt von `supabase/schema.sql`, dann `npx supabase link --project-ref NEUES-PROJEKT` und `npx supabase db push`.
- Kein `SIM_ALLOW_SHARED_DB` nötig.

Zum Zuschauen startest du die App lokal gegen das Test-Projekt: In `.env.local` stehen dann URL und anon-Key des Test-Projekts, danach `npm run dev` und http://localhost:3000. Alternativ legst du eine Vercel-Preview mit diesen Werten an.

### Weg C: Alles lokal mit Docker (für Entwickler)

```bash
npm run sim:local:up              # startet Supabase in Docker und spielt alle Migrationen ein
cp sim/.env.sim.docker sim/.env.sim
npm run sim:check
npm run sim:run
```
`npm run sim:local:down` stoppt alles, `npm run sim:local:reset` startet mit leerer Datenbank neu.

---

## Token sparen (Groq gratis)

- `SIM_DAILY_TOKENS=150000` in `sim/.env.sim` ist das Tageslimit für alle Bot-Läufe zusammen (Standard 150.000, 0 = kein Limit; Groq gratis erlaubt für `gpt-oss-120b` 200.000 pro Tag). Ist es erreicht, pausieren die Bots bis zum nächsten Tag.
- `SIM_REASONING=medium` lässt die Bots vor dem Antworten länger nachdenken (bessere Beiträge, etwa doppelt so viele Tokens). Standard ist `low`.
- `SIM_ACTIVITY_BOOST=0.3` (oder `--boost 0.3`) macht im Lab-Modus alle Bots aktiver: 0 = so oft wie in der Persona-Datei, 1 = alle Bots bei jeder Runde.
- Eine Runde mit 12 Bots braucht etwa 8.000–12.000 Tokens.
- Sparsamer: `SIM_MODEL=openai/gpt-oss-20b`, weniger Bots (`--personas lena,marco,karthik`) oder seltener (`--live 120`).

## Ohne Service-Key

Statt `SIM_SUPABASE_SERVICE_ROLE_KEY` kann `SIM_BOT_PASSWORD` gesetzt sein. Dann müssen die Bot-Konten schon existieren (angelegt per SQL, wie für Persona Lab geschehen). Einschränkungen: Bot-Themen wechseln die Phase nicht automatisch, und Delegations-Stimmen der Bots werden nicht übernommen.

Läuft die Simulation hinter einem Proxy (zum Beispiel in Claude Code im Web), starte sie mit `NODE_USE_ENV_PROXY=1`.

## Alle Befehle

| Befehl | Was er tut |
|---|---|
| `npm run sim:offline` | Ausprobieren ohne Datenbank und KI |
| `npm run sim:check` | Bug- und Sicherheits-Check (legt 3 Testkonten an und löscht sie wieder) |
| `npm run sim:lab` | Bots leben auf der Plattform „Persona Lab“ (mehrere Themen, du schreibst mit) |
| `npm run sim:run` | Ein Szenario durchspielen (ein Thema, feste Phasen, ausführlicher Bericht) |
| `npm run sim:run -- --no-llm` | Echte Datenbank, aber Regeln statt KI (kostenlos, für Technik-Tests) |
| `npm run sim:interview -- joost "Warum wolltest du so viele Stimmen?"` | Eine Persona zum letzten Lauf befragen |
| `npm run sim:cleanup -- --yes` | Alle Bot-Konten und ihre Topics löschen |
| `npm run sim:test` | Automatische Tests der Simulation und der Delegationslogik |

Optionen für `sim:run` (nach `--`):

| Option | Bedeutung |
|---|---|
| `--scenario mobilitaet` | anderes Szenario (`wasser` ist Standard) |
| `--rounds 6` | weniger oder mehr Runden |
| `--personas lena,marco,joost` | nur diese Personas |
| `--delay 3000` | Pause nach jeder Aktion (zum Zuschauen) |
| `--topic <id>` | ein bestehendes Topic weiterführen, zum Beispiel nachdem du selbst mitgeschrieben hast |
| `--seed 42` | wiederholbarer Ablauf |

**Mitspielen:** Du und deine Freunde könnt euch mit euren normalen Konten auf der Plattform „test“ anmelden und im selben Topic mitschreiben. Mit `--topic <id>` reagieren die Personas in der nächsten Runde auf eure Beiträge. Ihr könnt auch eure Stimme an eine Persona delegieren oder umgekehrt.

---

## Wie ein Lauf funktioniert

1. Für jede Persona wird ein Konto angelegt (`<id>@agora-sim.example.com`, Name mit 🤖) und auf der Plattform freigeschaltet.
2. Die Persona aus `initiator` im Szenario eröffnet das Topic.
3. Jede **Runde** entspricht einem simulierten Tag. Die Phasen kommen aus dem Szenario: Discussion → Proposition → Voting.
4. In jeder Runde öffnet jede Persona die Plattform nur mit ihrer Wahrscheinlichkeit `activity`. Wer da ist, sieht nur einen Ausschnitt (`attention`): die neuesten Beiträge, die aktivsten, Antworten auf eigene Beiträge und ein paar zufällige.
5. Die KI entscheidet in der Rolle der Persona, was sie tut: höchstens `maxActions` Aktionen oder gar nichts. Sie schreibt auch einen Gedanken auf, ihre Meinung (−1 … +1) und was sie verwirrt.
6. Die Aktion wird genau so gespeichert, wie es die App tut. Abstimmungen laufen über dieselbe Delegationslogik (`lib/delegation/resolveProxy.ts`).
7. Am Ende entsteht `bericht.md` mit diesen Abschnitten: Fehler der Plattform, Verwirrung, Beteiligung, Diskussion, Abstimmung, Delegation, Meinungsänderungen und Verlauf.

**Kosten:** Ein Lauf mit 12 Personas und 12 Runden braucht etwa 60–90 KI-Aufrufe, das sind ein paar hunderttausend Tokens. Das kostenlose Groq-Kontingent hat Tageslimits. Wird es knapp, wartet die Simulation automatisch. Für größere Läufe nimmst du weniger Runden, weniger Personas oder `SIM_MODEL=openai/gpt-oss-20b` (günstiger, aber weniger realistisch).

---

## Eigene Personas und Szenarien

**Persona hinzufügen:** Kopiere eine Datei in `sim/personas/`, zum Beispiel `yuki.json`, und ändere sie. Die Felder:

| Feld | Bedeutung |
|---|---|
| `id` | kurz, klein, ohne Leerzeichen (wird Teil der E-Mail-Adresse) |
| `name`, `age`, `role`, `background` | wer die Person ist |
| `values`, `personality` | was ihr wichtig ist und wie sie tickt |
| `writingStyle` | wie sie schreibt: Sprache, Länge, Ton, Tippfehler … |
| `techSkill` | `low` / `medium` / `high` |
| `behavior` | `normal`, `lurker` (liest nur), `troll`, `delegator` (delegiert gern), `collector` (sammelt Stimmen) |
| `activity` | 0–1: Chance, pro Runde vorbeizuschauen |
| `attention` | wie viele Beiträge sie pro Besuch liest |
| `maxActions` | höchstens so viele Aktionen pro Besuch |
| `stubbornness` | 0 = lässt sich leicht überzeugen, 1 = nie |
| `trusts` / `distrusts` | IDs anderer Personas (beeinflusst Delegation und Ton) |
| `talkingPoints` | typische Sätze (für den Offline-Modus und als Inspiration für die KI) |

Bitte nur **erfundene** Personen anlegen, keine echten, erkennbaren Menschen nachbauen.

**Szenario hinzufügen:** Kopiere `sim/scenarios/wasser.json`. Wichtig sind `title`, `description`, `scope`, `area` (Name eines Bereichs aus der App), `initiator`, `axis` (die Frage, zu der jede Persona eine Meinung hat), `phases` (ab welcher Runde welche Phase gilt), `events` (Nachrichten, die in bestimmten Runden „passieren“) und `initialPositions`.

---

## Wenn etwas nicht klappt

| Meldung | Lösung |
|---|---|
| `Es fehlen Einstellungen: …` | `sim/.env.sim` anlegen (siehe oben) |
| `Diese Datenbank hat N echte Mitglieder` | Schutz vor der echten Datenbank. Weg B nehmen oder bewusst `SIM_ALLOW_SHARED_DB=1` setzen (Weg A) |
| `Plattform "test" gibt es nicht` | Migrationen fehlen: `npx supabase db push` |
| `Benutzerliste nicht lesbar: Database error finding users` | Migration `20261201000001_security_fixes.sql` einspielen (repariert die Demo-Konten) |
| `Groq lehnt den API-Key ab` | `GROQ_API_KEY` prüfen |
| `Groq-Limit erreicht, warte …` | normal, die Simulation macht von selbst weiter |
| Topic in der App nicht sichtbar | oben in der App die Plattform **Test** wählen |

---

## Dateien

```
sim/
  personas/*.json        die 12 Personas
  scenarios/*.json       Szenarien (wasser, mobilitaet)
  src/cli.ts             Befehle
  src/runner.ts          Rundenablauf
  src/view.ts            was eine Persona „sieht“ und wie Antworten geprüft werden
  src/brain/             KI-Gehirn (Groq) und Regel-Gehirn (offline)
  src/world/supabase.ts  echte Plattform (gleiche Abfragen wie die App)
  src/world/memory.ts    Plattform im Speicher (offline, Tests)
  src/checks.ts          Bug- und Sicherheits-Check
  src/report.ts          Bericht
  tests/                 automatische Tests
  local-supabase/        Supabase in Docker (Weg C)
  runs/                  Ergebnisse (nicht im Git)
```
