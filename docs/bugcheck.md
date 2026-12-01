# Bug-Check, 1. Dezember 2026

**Wie geprüft:**
- `supabase/schema.sql` und alle Migrationen auf einer frischen, echten Supabase eingespielt (Postgres + Auth + REST in Docker, siehe `sim/local-supabase/`).
- Danach mit echten Nutzer-Konten genau die Anfragen geschickt, die auch der Browser schickt.
- Dazu Lint, TypeScript und `next build`.

Den Check kannst du jederzeit wiederholen: `npm run sim:check` (siehe `sim/README.md`).

**Ergebnis vorher → nachher** (gleicher Check, ohne und mit den Reparaturen):

| Prüfung | vorher | nachher |
|---|---|---|
| Mitglied macht sich selbst zum Admin | ✗ möglich | ✓ blockiert |
| Mitglied schaltet sich selbst frei | ✗ möglich | ✓ blockiert |
| Statement unter fremdem Namen posten | ✗ möglich | ✓ blockiert |
| Klassische Stimme im Namen eines anderen | ✗ möglich | ✓ blockiert |
| Gemeldetes Statement für alle sichtbar | ✗ sichtbar | ✓ nur Autor + Admins |
| Zustimmen ohne vorherige Bewertung | ✗ Fehler 500 | ✓ geht |
| Delegierte Stimmen werden gezählt | ✗ nie | ✓ ja |
| E-Mail-Adressen für jeden lesbar | ✗ | ✗ **noch offen** |

---

## Repariert

Die Reparaturen sind in Code (`app/`, `lib/`) und in einer neuen Migration: `supabase/migrations/20261201000001_security_fixes.sql`. **Die Migration muss noch in eure Supabase eingespielt werden** (`npx supabase db push` oder über den SQL-Editor). Vorher sind die Lücken in der echten Datenbank weiter offen.

### Kritisch

1. **Jedes Mitglied konnte sich selbst zum Admin machen.** Die Regel „eigenes Profil bearbeiten“ hatte keine Spalten-Grenze, also funktionierte `update member set is_admin = true` für jeden. Genauso ließen sich Freischaltung, Moderator-Rolle, Verifizierung und Reputation selbst setzen.
   → Ein Trigger erlaubt Änderungen an diesen Feldern nur noch Admins und Server-Code.

2. **Stimmen im Namen anderer.** In den Tabellen `vote`, `ranked_vote` und `supporter` prüfte die Regel nur „ist eingeloggt“, nicht „ist das deine Stimme“.
   → Die Regeln verlangen jetzt `member_id = auth.uid()`.

3. **Delegierte Stimmen wurden nie gezählt.** `applyProxyVotes` schreibt Stimmen für *andere* Mitglieder mit der Sitzung des Abstimmenden. Die Datenbank-Regeln blockieren das, und der Fehler wurde verschluckt. Liquid Democracy hat also nie gewirkt.
   → Die Abstimmungs-Routen schreiben Proxy-Stimmen jetzt serverseitig mit dem Service-Key (`lib/supabase/admin.ts`, `createAdminClientIfConfigured`). Dafür muss `SUPABASE_SERVICE_ROLE_KEY` in Vercel gesetzt sein. Für die Admin-Cron-Route ist er es vermutlich schon.

### Wichtig

4. **Beiträge unter fremdem Namen.** Bei Statements, Argumenten, Proposals, Verbesserungen, Opinions, Initiativen, Topics und Kommentaren wurde `author_id` nicht geprüft.
   → Jetzt gilt `author_id = auth.uid()`. Die bestehenden Freischalt-Regeln bleiben unverändert.

5. **Delegationslogik falsch** (`lib/delegation/resolveProxy.ts`), mit Tests in `sim/tests/delegation.test.ts`:
   - Delegationen für eine *Einheit* wurden wie *globale* behandelt.
   - Die spezifischste Delegation hatte keinen Vorrang (Thema > Bereich > Einheit > global).
   - Bei Ketten (C → B → A) bekam C die Stimme von A, obwohl B selbst abgestimmt hatte.

6. **Hate-Speech-Filter wirkungslos.** Gemeldete Statements blieben für alle sichtbar, weil die alte Regel „alle dürfen alles lesen“ nie gelöscht wurde.
   → Sie ist jetzt gelöscht. Gemeldete Statements sehen nur Autor, Admins und Moderatoren.

7. **Zustimmen / Ablehnen bei Statements gab Fehler 500** für alle, die das Statement vorher nicht 0–10 bewertet hatten (`rating` war Pflicht).
   → Die Spalte darf jetzt leer sein. Die App behandelt das schon als „keine Bewertung“.

8. **Demo-Konten machten die Benutzerliste kaputt.** Die Seed-Migration hat Auth-Konten mit leeren (NULL) Feldern angelegt. Die Supabase-Benutzerverwaltung scheitert daran mit „Database error finding users“, vermutlich auch im Dashboard.
   → Die Felder werden repariert.

9. **Neue Datenbank ließ sich nicht aufsetzen.** `20260501000000_fix_ev_sections_rls.sql` legte Regeln doppelt an, und `supabase db push` brach auf einem neuen Projekt ab.
   → Die Migration ist jetzt idempotent. Auf bestehenden Datenbanken ändert das nichts.

### Kleiner

10. **Team-Regel im Execution Workspace** verglich eine Spalte mit sich selbst. Dadurch durfte die Leitung *irgendeines* Plans Leute zu *jedem* Plan hinzufügen. → Repariert.
11. **„Max. eingehende Delegationen“** im Profil wurde gespeichert, aber nie durchgesetzt. → Trigger ergänzt (leer = unbegrenzt wie bisher).
12. **Beitritt zu einer offenen Plattform** (`/api/platform/join`) scheiterte still an den Datenbank-Regeln. → Repariert: Offene Plattformen schalten serverseitig frei, Plattformen nur mit Einladung bleiben „pending“.
13. **`next build` brach ohne `GROQ_API_KEY` ab**, zum Beispiel beim lokalen Testen. → Platzhalter, Fehler kommt erst beim Aufruf.

---

### Nachtrag (später am selben Tag)

14. **Alle KI-Funktionen der App waren kaputt:** Groq hat die Modelle `llama-3.3-70b-versatile` und `llama-3.1-8b-instant` abgeschaltet (Fehler 404 `model_not_found`).
    → Umgestellt auf `openai/gpt-oss-120b` und `openai/gpt-oss-20b` (`lib/ai/client.ts`). Getestet mit echtem Groq. Wirkt erst nach dem Merge und Deploy auf Vercel.
15. **Eingespielt in Supabase** (Projekt liquid-democracy-auroville, 1. Dezember 2026): beide neuen Migrationen. Die 8 Demo-Mitglieder samt ihrer 4 Themen und 8 Initiativen sind gelöscht.

## Noch offen (bewusst nicht angefasst)

Diese Punkte brauchen eine Entscheidung oder größere Umbauten:

1. **E-Mails öffentlich (wichtig, Datenschutz).** Jeder, auch ohne Login, kann über den öffentlichen anon-Key alle E-Mail-Adressen aus `member` lesen. Viele Seiten laden `member(*)` oder `member(display_name, email)`.
   *Vorschlag:* E-Mail in eine eigene, geschützte Tabelle oder View verschieben und die Abfragen auf `display_name` umstellen.
2. **„Anonyme“ Opinions sind nicht anonym.** Der Browser bekommt trotzdem die Autor-Daten mit, nur die Anzeige versteckt sie.
3. **Moderation lässt sich umgehen.** Der Hate-Speech-Check läuft im Browser. Wer die Seite umgeht, kann direkt `approved` speichern.
   *Vorschlag:* Statements über eine Server-Route speichern, die prüft.
4. **`/api/moderate/content` und andere KI-Routen brauchen keinen Login.** Damit kann jeder euer Groq-Kontingent verbrauchen.
5. **Freischaltung uneinheitlich.** Statements darf jeder Eingeloggte schreiben, Argumente und Proposals nur freigeschaltete Mitglieder. Das ist eine Produktentscheidung.
6. **Proxy-Stimmen werden nicht zurückgenommen,** wenn jemand eine Delegation widerruft. Sie bleiben, bis neu abgestimmt wird.
7. **Demo-Mitglieder** (Priya, Ravi, Meera …) stehen aus den Seed-Migrationen in der echten Datenbank.
8. `lib/delegation/resolve.ts` wird nirgends benutzt (toter Code).

Lint: nur Warnungen (unbenutzte Variablen), keine Fehler. TypeScript: keine Fehler. `next build`: erfolgreich.
