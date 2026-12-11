# Änderungen für den Update-Hinweis

Jede Änderung, die Nutzer bemerken, bekommt hier eine eigene Datei:

- Name: `JJJJ-MM-TT-kurzer-name.txt` (Datum des Merges, z. B. `2026-12-12-update-knopf.txt`)
- Inhalt: eine Zeile pro Punkt, kurz und auf Deutsch, aus Sicht der Nutzer

Beim Bauen werden alle Dateien zu `/changelog.json` zusammengefasst. Liegt ein Update bereit,
zeigt der Haushalt-Tab die Punkte aller Dateien, die die laufende Version noch nicht kannte.
Eigene Dateien pro Änderung vermeiden Konflikte, wenn mehrere Pull Requests gleichzeitig offen sind.
