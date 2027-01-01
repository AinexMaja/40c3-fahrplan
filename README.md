# 40C3 Planlos

An unofficial, offline-first schedule app for the 40th Chaos Communication Congress (40C3). Browse the full programme, plan your days, and share your favourites with friends.

**Live instance:** <https://planlos.ainex.dev> (the schedule is public, anyone can create an account)

> This is a community project and is not affiliated with or endorsed by the CCC.

## Features

- **Full programme:** main stages, assemblies and self-organized sessions, shown as a timetable with one column per room or as a list
- **Search and filters:** full-text search across all days, plus filters for track, language, room and recording status
- **Suggestions:** events related to your favourites, similar events for every talk, and search by meaning below the exact matches (optional, needs the model service)
- **Appearance:** dark or light, with a choice of accent colours from the 40C3 style guide
- **Favourites:** visible to friends, or private and encrypted on the device
- **Friends:** mutual friend requests, shared favourites, blocking
- **Notes:** personal Markdown notes on any event, shareable as text, synchronised between your own devices and always encrypted
- **Map and sharing:** opens the room of an event on [c3nav](https://40c3.c3nav.de/) and shares direct links to events
- **Link previews:** shared links show title, time, room and a generated image in messengers
- **Schedule changes:** new, changed and cancelled events are highlighted when the app opens and remain available in a history
- **Recordings:** talks published on [media.ccc.de](https://media.ccc.de/) are matched to the schedule and can be watched in the app, with a favourites filter and a choice of language and quality
- **Languages:** German (default), English and Spanish
- **Offline support:** installable as a progressive web app on Android, iOS and desktop
- **Import:** accepts favourites shared from the [EventFahrplan](https://github.com/EventFahrplan/EventFahrplan) Android app, as JSON or text, by sharing, pasting or choosing a file (up to 5 MiB, read in the browser only)

## Tech stack

| Component | Technology |
|---|---|
| Client | Vanilla JavaScript (ES modules), IndexedDB, Service Worker, Web Crypto |
| Server | Node.js 24 or later, using its built-in HTTP server and SQLite module |
| Suggestions | Optional separate service running EmbeddingGemma with Transformers.js |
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

Admins can open registration to everyone in the settings, so that no invitation is needed.

### Suggestions (optional)

Suggestions, similar events and search by meaning need the service in `modell/`. Without it the app hides these features. The first start downloads the model (about 320 MB) to `modell/models`:

```bash
cd modell && npm ci && npm start    # listens on port 3100
MODEL_URL=http://localhost:3100/ npm start           # in the project directory, in a second terminal
```

The model is [EmbeddingGemma](https://huggingface.co/onnx-community/embeddinggemma-300m-ONNX). It is subject to the [Gemma Terms of Use](https://ai.google.dev/gemma/terms), including the [prohibited use policy](https://ai.google.dev/gemma/prohibited_use_policy), and is not part of this repository.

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
| `PUBLIC_URL` | `http://localhost:3000` | Public address, used in invitation links and link previews |
| `DATA_DIR` | `./data` | Location of the database and backups |
| `REFRESH_MINUTES` | `5` | Interval between schedule updates |
| `SCHEDULE_URL` | official `schedule.v2.json` | Schedule source |
| `RECORDING_URL` | official `schedule.json` | Source for the recording status of individual talks |
| `C3NAV_URL` | c3nav locations API | Source for matching rooms to the map |
| `MEDIA_URL` | media.ccc.de API, conference `40c3` | Source for published recordings |
| `MODEL_URL` | not set | Address of the model service; enables suggestions |

## Deployment

The included `compose.yaml` is written for an existing [Traefik](https://traefik.io/) instance on an external Docker network named `web`. Adjust the hostname, labels and network to match your environment.

```bash
docker compose up -d --build
docker compose exec fahrplan node server/admin.js einladung
```

The model service runs in its own container and downloads the model to `modell/models` on its first start. The directory must be writable for user ID 1000. To run without suggestions, remove the `modell` service and `MODEL_URL` from `compose.yaml`. Calculating all events for the first time can take more than an hour on a small server. The results are stored in `DATA_DIR/semantik.db`, which is not part of the backup because it can be recalculated.

HTTPS is mandatory in production, because browsers only provide service workers and the Web Crypto API in secure contexts.

### Releasing

A version tag on `main` is all it takes:

```bash
npm version patch    # or minor for new features; commits the new number and creates the tag
git push --follow-tags
```

The [release workflow](.github/workflows/release.yml) runs the server tests and publishes the images together with the manifests in `deploy/kubernetes`. [Flux](https://fluxcd.io) picks them up and updates <https://planlos.ainex.dev> within a minute or two. The version number is shown at the bottom of the settings. To roll back, revert the change and release a new version.

Updates cause no downtime: the new version starts next to the old one with the same database, and the old one leaves once the new one answers. If the new version does not start, the old one stays. A new version must therefore not break the one before it. Only add tables and columns, and remove something one release after it was last used. The workflow tests this handover before publishing.

The model service is released the same way, but its image does not contain the model. The service downloads it to the volume `modelle` when it is missing and verifies the checksums. To switch to another model, change `MODEL` in `modell/server.js` and release a new version. The old service keeps answering until the new model is ready, then the app recalculates all events in the background.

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
- **Suggestions.** The device calculates them itself from a list of related events, so private favourites stay private. Search queries are sent to the server for search by meaning, but neither stored nor logged nor passed on to third parties.
- **Shared links.** Opening a shared link such as `/talk/<id>` tells the server which event was requested. The app does not log this, but a reverse proxy in front of it might. Invitation codes stay in the part of the address after `#`, which browsers never send.
- **Server operator.** The operator can technically access nicknames, friendships and all favourites that are not private.

## Project structure

```text
public/           Client application
  app.js          Views, navigation and actions
  calendar.js     Room grid and personal calendar
  cards.js        Event and video cards, lists by time
  tiles.js        Fits text into calendar tiles after drawing
  dialog.js       Dialogs and short messages
  data.js         Lookups in the loaded schedule, friends and videos
  html.js, text.js, icons.js, screen.js   Small shared helpers
  store.js        Local storage, encryption and synchronisation
  schedule.js     Schedule parsing and change detection, shared with the server
  merge.js        Combines favourites and notes when several tabs are open
  limits.js       Limits shared with the server
  import.js       Import from other schedule apps
  semantik.js     Suggestions and similar events
  videos.js       Recordings from media.ccc.de, shared with the server
  markdown.js     Safe subset of Markdown for event descriptions
  notes.js        Full Markdown for notes, based on markdown-it
  i18n.js         Translations, keyed by the German source text
  sw.js           Service worker
server/           API, database, schedule updates, link previews, backups and admin commands
tools/            Generates the pixel font table for the preview images
modell/           Optional service that turns text into vectors
test/             Server and schedule tests
browser-tests/    End-to-end and layout tests with sample data
.github/          Release workflow
deploy/           Kubernetes manifests
```

## Credits

- Schedule data: [40C3 schedule](https://events.ccc.de/congress/2026/hub/en/wiki/schedule/), published by the CCC
- Visual design and logo: [40C3 style guide](https://events.ccc.de/congress/2026/infos/styleguide/) (CC0)
- Recordings: [media.ccc.de](https://media.ccc.de/), streamed directly from its servers
- Fonts: Jersey 10 and Hack, licences included in `public/fonts`
- Suggestions: [EmbeddingGemma](https://ai.google.dev/gemma) by Google ([Gemma Terms of Use](https://ai.google.dev/gemma/terms))
- Map: [c3nav](https://c3nav.de/)
- Markdown: [markdown-it](https://github.com/markdown-it/markdown-it) (MIT)
- QR codes: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT), [jsQR](https://github.com/cozmo/jsQR) (Apache 2.0)
