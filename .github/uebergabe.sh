#!/usr/bin/env bash
# Benutzung: uebergabe.sh <neues Image> [voriges Image]
#
# Spielt ein Update nach: Die neue Version startet mit denselben Daten, während die vorige noch
# läuft. Beide müssen lesen und schreiben können, danach beendet sich die vorige sauber.
set -euo pipefail
neu=$1 alt=${2:-$1} n="uebergabe-$$" p=${PORT:-3900}
ende() {
	local code=$?
	[ $code = 0 ] || for c in "$n-alt" "$n-neu"; do echo "--- $c"; docker logs "$c" 2>&1 | tail -20 || true; done
	docker rm -f "$n-alt" "$n-neu" >/dev/null 2>&1 || true
	docker volume rm "$n" >/dev/null 2>&1 || true
	exit $code
}
trap ende EXIT
start() { # <Name> <Image> <Port>; Fahrplan-Quellen sind absichtlich nicht erreichbar
	docker run -d --name "$n-$1" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges --memory 512m \
		-e SCHEDULE_URL=http://127.0.0.1:9 -e RECORDING_URL=http://127.0.0.1:9 -e MEDIA_URL=http://127.0.0.1:9 -e C3NAV_URL=http://127.0.0.1:9 \
		-v "$n:/data" -p "127.0.0.1:$3:3000" "$2" >/dev/null
	for _ in $(seq 60); do curl -fs "http://127.0.0.1:$3/healthz" >/dev/null 2>&1 && return; sleep 0.5; done
	echo "$1 antwortet nicht"; return 1
}
neues_token() { openssl rand -base64 32 | tr '+/' '-_' | tr -d '='; }
konto() { curl -fsS -H 'Content-Type: application/json' -d "{\"invite\":\"$einladung\",\"name\":\"$2\",\"token\":\"$3\"}" "http://127.0.0.1:$1/api/register" >/dev/null; }
lesen() { curl -fsS -H 'Content-Type: application/json' -H "Authorization: Bearer $2" -d '{}' "http://127.0.0.1:$1/api/sync" | grep -q "\"name\":\"$3\""; }

start alt "$alt" "$p"
einladung=$(docker exec "$n-alt" node server/admin.js einladung | sed 's/.*einladung=//')
a=$(neues_token) b=$(neues_token) c=$(neues_token)
konto "$p" anna "$a"
start neu "$neu" $((p + 1))
lesen $((p + 1)) "$a" anna      # die neue kennt die Daten der vorigen
konto $((p + 1)) bo "$b"
lesen "$p" "$b" bo              # und umgekehrt
konto "$p" cem "$c"
docker stop "$n-alt" >/dev/null
[ "$(docker inspect --format '{{.State.ExitCode}}' "$n-alt")" = 0 ] || { echo "Die vorige Version hat sich nicht sauber beendet"; exit 1; }
lesen $((p + 1)) "$c" cem
if docker logs "$n-alt" 2>&1 | grep -i sqlite || docker logs "$n-neu" 2>&1 | grep -i sqlite; then exit 1; fi
echo "Übergabe klappt"
