#!/usr/bin/env bash
# Spielt den Stand von main auf den Server ein. Fasst dort nur ~/fahrplan und die Container "fahrplan" und "fahrplan-modell" an.
set -euo pipefail
cd "$(dirname "$0")/.."
HOST=${DEPLOY_HOST:-alpha} URL=${DEPLOY_URL:-https://fahrplan.ainex.dev}
run() { ssh -o BatchMode=yes "$HOST" "$@"; }
others() { run 'docker ps --no-trunc --format "{{.ID}} {{.Names}}"' | grep -vE ' fahrplan(-modell)?$' | sort; }

git fetch -q origin
[ "$(git branch --show-current)" = main ] || { echo "Nicht auf main."; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Es gibt Änderungen, die noch nicht committet sind."; exit 1; }
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || { echo "Lokaler Stand und GitHub unterscheiden sich."; exit 1; }
npm test --silent >/dev/null || { echo "Tests schlagen fehl."; exit 1; }
# Ohne neue Nummer wüsste niemand, welche Version auf dem Handy läuft
if curl -fs "$URL/version.js" | cmp -s - public/version.js; then echo "Diese Version ist schon live. Erst erhöhen: npm version patch --no-git-tag-version (oder minor)"; exit 1; fi

before=$(others)
rsync -a -e 'ssh -o BatchMode=yes' Dockerfile .dockerignore compose.yaml package.json README.md "$HOST:fahrplan/"
rsync -a --delete -e 'ssh -o BatchMode=yes' public server "$HOST:fahrplan/"
rsync -a --delete --exclude node_modules --exclude models -e 'ssh -o BatchMode=yes' modell "$HOST:fahrplan/" # das Modell selbst liegt schon dort, siehe README
run 'cd ~/fahrplan && docker compose up -d --build 2>&1 | tail -1'
for _ in $(seq 60); do curl -fs -o /dev/null "$URL/healthz" && break; sleep 1; done
curl -fs "$URL/app.js" | cmp - public/app.js || { echo "Der Server liefert nicht den neuen Stand!"; exit 1; }
[ "$before" = "$(others)" ] || { echo "ACHTUNG: Andere Container haben sich verändert."; exit 1; }
echo "Live: $(git log -1 --format='%h %s')"
