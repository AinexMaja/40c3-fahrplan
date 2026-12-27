# 40C3 Fahrplan

An unofficial, offline-first schedule app for the 40th Chaos Communication Congress (40C3). Browse the full programme, plan your days, and share your favourites with friends.

**Live instance:** <https://fahrplan.ainex.dev> (the schedule is public, accounts are by invitation only)

> This is a community project and is not affiliated with or endorsed by the CCC.

## Features

- **Full programme:** main stages, assemblies and self-organized sessions, shown as a timetable with one column per room or as a list
- **Search and filters:** full-text search across all days, plus filters for track, language, room, recording status and event status. Event status can show only hidden events or only visible, unstarred events.
- **Favourites:** visible to friends, or private and encrypted on the device
- **Hidden events:** use the eye next to the star to hide or unhide an event. Hidden cards are shown with their colours reversed by default. The header eye controls whether they appear, and the app saves both your event choices and header preference on this device.
- **Friends:** mutual friend requests, shared favourites, blocking
- **Notes:** personal Markdown notes on any event, shareable as text, synchronised between your own devices and always encrypted
- **Map and sharing:** opens the room of an event on [c3nav](https://40c3.c3nav.de/) and shares direct links to events
- **Schedule changes:** new, changed and cancelled events are highlighted when the app opens and remain available in a history
- **Recordings:** talks published on [media.ccc.de](https://media.ccc.de/) are matched to the schedule and can be watched in the app, with a favourites filter and a choice of language and quality
- **Languages:** German (default), English and Spanish
- **Offline support:** installable as a progressive web app on Android, iOS and desktop
- **Import:** accepts favourites shared from the [EventFahrplan](https://github.com/EventFahrplan/EventFahrplan) Android app, as JSON or text, and can import hidden events from JSON.

### Import from another app

Open **Import favourites** in **My Plan** and paste the export or select a JSON or text file. Files are read in your browser. Both inputs accept UTF-8 text up to 5 MiB. For JSON exports, use the schedule's event GUID as each `lecture_id`:

```json
{
  "lectures": [{ "lecture_id": "<GUID of a starred event>" }],
  "hidden_lectures": [{ "lecture_id": "<GUID of a hidden event>" }]
}
```

Either array can be omitted. Review the counts and any unmatched events before confirming. For new favourites, choose whether to import them as visible to friends or private. Hidden marks are saved on this device. Existing favourites keep their privacy settings, and re-importing the same file leaves the marks as they are.

## Tech stack

| Component | Technology |
|---|---|
| Client | Vanilla JavaScript (ES modules), IndexedDB, Service Worker, Web Crypto |
| Server | Node.js 24 or later, using its built-in HTTP server and SQLite module |
| Deployment | Docker Compose behind a TLS-terminating reverse proxy |
| Tests | Node.js test runner, Playwright |

There is no build step, and the server has no npm runtime dependencies.

## Getting started

Requires Node.js 24 or later.

```bash
git clone https://github.com/AinexMaja/40c3-fahrplan.git
cd 40c3-fahrplan
npm start
```

The app is then available at <http://localhost:3000>. To create the first account, generate an invitation link:

```bash
node server/admin.js einladung           # print the invitation link, creating one if necessary
node server/admin.js admin <nickname>    # grant admin rights to an existing account
```

### Tests

```bash
npm install
npx playwright install chromium

npm test                # server and schedule logic
npm run test:browser    # end-to-end tests, screenshots in browser-tests/shots
```

## Configuration

The server is configured through environment variables:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Port the server listens on |
| `PUBLIC_URL` | `http://localhost:3000` | Public address, used in invitation links |
| `DATA_DIR` | `./data` | Location of the database and backups |
| `REFRESH_MINUTES` | `5` | Interval between schedule updates |
| `SCHEDULE_URL` | official `schedule.v2.json` | Schedule source |
| `RECORDING_URL` | official `schedule.json` | Source for the recording status of individual talks |
| `C3NAV_URL` | c3nav locations API | Source for matching rooms to the map |
| `MEDIA_URL` | media.ccc.de API, conference `40c3` | Source for published recordings |

## Deployment

The included `compose.yaml` is written for an existing [Traefik](https://traefik.io/) instance on an external Docker network named `web`. Adjust the hostname, labels and network to match your environment.

```bash
docker compose up -d --build
docker compose exec fahrplan node server/admin.js einladung
```

HTTPS is mandatory in production, because browsers only provide service workers and the Web Crypto API in secure contexts.

### Releasing

The `main` branch reflects the version running in production. The maintainer deploys it with:

```bash
npm version patch --no-git-tag-version    # or minor for new features; commit and push the result
npm run deploy
```

The version number is shown at the bottom of the settings. The script requires a new version number and a clean working tree that matches `origin/main`, runs the server tests, updates the container and verifies the result. The target can be changed with `DEPLOY_HOST` and `DEPLOY_URL`. To roll back, revert the commit, push, and deploy again.

### Backup and restore

The server writes a copy of the database to `DATA_DIR/backups` on startup and every six hours. It keeps one file per day for the seven most recent days, so data from deleted accounts can remain in backups for a while. Backups are stored on the same volume as the database. Copy them to another machine as well.

To restore a backup:

```bash
docker compose stop
docker compose run --rm fahrplan sh -c 'rm -f /data/fahrplan.db-wal /data/fahrplan.db-shm && cp /data/backups/fahrplan-YYYY-MM-DD.db /data/fahrplan.db'
docker compose up -d
```

## Privacy and security

- **No passwords or email addresses.** Each account is based on a random secret generated on the device, which can be exported as a recovery code. If the code and all connected devices are lost, the account cannot be recovered.
- **Authentication.** The client derives an access token from the account secret using HKDF. The server stores only a hash of that token.
- **Private favourites and notes.** These are encrypted on the device with AES-256-GCM. The key is derived from the account secret and never sent to the server.
- **Visibility.** Registered users can search for each other's nicknames. Favourites that are not private are visible to accepted friends only.
- **Server operator.** The operator can technically access nicknames, friendships and all favourites that are not private.

## Project structure

```text
public/           Client application
  app.js          User interface
  store.js        Local storage, encryption and synchronisation
  schedule.js     Schedule parsing and change detection, shared with the server
  import.js       Import from other schedule apps
  videos.js       Recordings from media.ccc.de, shared with the server
  markdown.js     Safe subset of Markdown for event descriptions
  notes.js        Full Markdown for notes, based on markdown-it
  i18n.js         Translations, keyed by the German source text
  sw.js           Service worker
server/           API, database, schedule updates, backups and admin commands
test/             Server and schedule tests
browser-tests/    End-to-end and layout tests with sample data
tools/deploy.sh   Deployment script
```

## Credits

- Schedule data: [40C3 schedule](https://events.ccc.de/congress/2026/hub/en/wiki/schedule/), published by the CCC
- Visual design and logo: [40C3 style guide](https://events.ccc.de/congress/2026/infos/styleguide/) (CC0)
- Recordings: [media.ccc.de](https://media.ccc.de/), streamed directly from its servers
- Fonts: Jersey 10 and Hack, licences included in `public/fonts`
- Map: [c3nav](https://c3nav.de/)
- Markdown: [markdown-it](https://github.com/markdown-it/markdown-it) (MIT)
- QR codes: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT)
