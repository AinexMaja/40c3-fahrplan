# 40C3 Fahrplan mit Freunden

Inoffizielle PWA für den 40C3: Fahrplan durchsuchen, Favoriten (auch private), Freunde, Änderungsverlauf, offline nutzbar.
Kein Build-Schritt, keine Laufzeit-Abhängigkeiten (nur Node ≥ 24).

**App:** https://fahrplan.ainex.dev (Konten nur mit Einladung)

## Entwickeln

    npm start              # http://localhost:3000, Daten in ./data
    npm test               # Servertests
    npm install && npx playwright install chromium
    npm run test:browser   # kompletter Durchlauf im Browser, Screenshots in browser-tests/shots
    npm run deploy         # main auf den Server einspielen

`main` ist das, was live läuft. Zurück zu einem früheren Stand: `git revert <commit>`, pushen, `npm run deploy`.

## Auf dem Server

    docker compose up -d --build
    docker compose exec fahrplan node server/admin.js einladung        # Einladungslink anzeigen
    docker compose exec fahrplan node server/admin.js admin <spitzname> # Konto zum Admin machen

Davor gehört ein Reverse Proxy mit HTTPS (ohne HTTPS funktionieren Offline-Modus und Verschlüsselung nicht).

| Variable | Standard | Zweck |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:3000` | Adresse für Einladungslinks |
| `DATA_DIR` | `./data` | SQLite-Datenbank |
| `REFRESH_MINUTES` | `5` | Wie oft der Fahrplan geprüft wird |
| `SCHEDULE_URL` | offizielles `schedule.v2.json` | Datenquelle |
| `RECORDING_URL` | offizielles `schedule.json` | Aufzeichnung ja/nein pro Talk |

## Backup

Der Server sichert die Datenbank beim Start und danach alle sechs Stunden nach `/data/backups` (eine Datei pro Tag, die letzten sieben bleiben).
Gelöschte Konten verschwinden aus den Backups also erst nach sieben Tagen. Wiederherstellen:

    docker compose stop
    docker compose run --rm fahrplan sh -c 'rm -f /data/fahrplan.db-wal /data/fahrplan.db-shm; cp /data/backups/fahrplan-JJJJ-MM-TT.db /data/fahrplan.db'
    docker compose up -d

## Aufbau

- `public/schedule.js` – Fahrplan einlesen und vergleichen (nutzen App **und** Server)
- `public/store.js` – lokaler Speicher, Schlüssel, Verschlüsselung, Abgleich
- `public/app.js` – Oberfläche
- `server/` – API, Datenbank, Fahrplan-Abruf, Admin-Befehle

Anmeldung: Das Gerät erzeugt ein Kontogeheimnis und leitet daraus einen Anmeldeschlüssel (der Server speichert nur den Hash)
und einen Schlüssel für private Favoriten ab (verlässt das Gerät nie).

Gestaltung und Logo: 40C3-Styleguide (CC0). Schriften: Jersey 10 und Hack, Lizenzen in `public/fonts`. QR-Codes: qrcode-generator (MIT).

## Wer sieht was?

- Alle angemeldeten Konten können die Spitznamen der anderen suchen, sehen aber sonst nichts.
- Freunde sehen gegenseitig ihre Favoriten, außer den privaten.
- Wer den Server betreibt, kann Spitznamen, Freundschaften und nicht private Favoriten einsehen. Private sind verschlüsselt.
