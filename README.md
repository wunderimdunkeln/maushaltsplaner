# Maushaltsplaner

Gemeinsame Haushalts-App für zwei: Einkaufsliste, Rezepte, Aufgaben und Kostenteilung.
Läuft als installierbare Web-App (PWA) auf iPhone und Android, Daten liegen in Firebase (kostenloser Spark-Tarif).

## Technik
- React + TypeScript + Vite, PWA über `vite-plugin-pwa`
- Firebase Authentication (E-Mail/Passwort, optional Google)
- Cloud Firestore mit Offline-Cache, Sicherheitsregeln in `firestore.rules`

## Datenmodell
- `users/{uid}`: Name, `householdId`
- `households/{id}`: Name, `members` (UIDs), `memberNames` (UID → Vorname), `inviteCode`
- `households/{id}/expenseGroups`: Ausgabengruppen (Name, Symbol); Ausgaben ohne `groupId` gehören zu "Allgemein"
- `households/{id}/expenses`: Ausgaben und Ausgleichszahlungen (Beträge in Cent, `paidBy`, `shares` je UID)
- `households/{id}/...`: alle Haushaltsdaten (Einkaufsliste, Rezepte, ...), nur für Mitglieder
- `invites/{code}`: verweist auf den Haushalt, damit der Partner per Code beitreten kann

## Rezepte hinzufügen
- **Link:** Webseite wird auf dem Server gelesen (`api/import-recipe.ts`, schema.org/Recipe).
- **Screenshot/Foto:** Texterkennung mit Tesseract.js direkt im Browser (`src/recipes/ocr.ts`, kostenlos, Sprachdaten werden beim ersten Mal geladen), danach Aufteilung in Titel, Zutaten und Schritte (`src/recipes/textParser.ts`).
- **Andere Rezept-Apps:** Export-Dateien von Paprika, Mela, Crouton, Recipe Keeper sowie schema.org-JSON/HTML (`src/recipes/appImport.ts`).
- **Text:** eingefügter oder per „Teilen“ geschickter Text.
- Fotos werden verkleinert und direkt im Rezept gespeichert (kein Bild-Speicher nötig).

## Entwickeln
```bash
npm install
npm run dev     # lokal starten
npm run build   # Produktions-Build nach dist/
```

## Einrichtung
1. Firebase-Konfiguration in `src/firebaseConfig.ts` eintragen.
2. In der Firebase Console unter Firestore → Regeln den Inhalt von `firestore.rules` einfügen und veröffentlichen.
3. Unter Authentication → Anmeldemethode "E-Mail/Passwort" (und optional Google) aktivieren.
4. Unter Authentication → Einstellungen → Autorisierte Domains die Domain der gehosteten App hinzufügen.
5. In Vercel unter Settings → Environment Variables `FIREBASE_SERVICE_ACCOUNT` (Push) und `CRON_SECRET` (beliebiges langes Zufallswort, schützt die tägliche Aufgaben-Erinnerung `api/task-reminders.ts`) eintragen, danach neu deployen.

## Automatische Sicherung in pCloud (optional)
1. Unter https://docs.pcloud.com/my_apps/ eine neue App anlegen (kostenlos), Zugriff auf alle Dateien mit Schreibrecht.
2. Als Redirect-URI `https://maushaltsplaner.vercel.app/api/pcloud` eintragen.
3. Client ID und Client Secret in Vercel als `PCLOUD_CLIENT_ID` und `PCLOUD_CLIENT_SECRET` eintragen, neu deployen.
4. In der App unter Haushalt → Datensicherung „Mit pCloud verbinden“. Danach legt `api/pcloud-backup.ts` jeden Montag früh eine Sicherung in `/Maushaltsplaner-Sicherungen` ab. Der Zugangsschlüssel liegt in `secrets/{haushalt}`, das die Sicherheitsregeln für die App sperren.

## Auf dem Handy installieren
- **iPhone (Safari):** App-Adresse öffnen → Teilen-Symbol → "Zum Home-Bildschirm".
- **Android (Chrome):** App-Adresse öffnen → Menü ⋮ → "App installieren".
