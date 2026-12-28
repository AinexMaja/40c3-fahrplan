#!/usr/bin/env bash
# Benutzung: modell-test.sh <Image>
#
# Startet den Dienst ohne Modell. Er muss es selbst laden und danach auch ohne Internet laufen.
set -euo pipefail
n="modell-test-$$"
trap 'code=$?; [ $code = 0 ] || docker logs "$n" 2>&1 | tail -20; docker rm -f "$n" >/dev/null 2>&1 || true; docker volume rm "$n" >/dev/null 2>&1 || true; exit $code' EXIT
probe() {
	docker rm -f "$n" >/dev/null 2>&1 || true
	docker run -d --name "$n" --read-only --cap-drop ALL --security-opt no-new-privileges --memory 2g "$@" >/dev/null
	for _ in $(seq 300); do
		docker logs "$n" 2>&1 | grep -q 'Modell bereit' && break
		[ "$(docker inspect --format '{{.State.Running}}' "$n")" = true ] || return 1
		sleep 1
	done
	docker exec "$n" node -e 'fetch("http://localhost:3100/", { method: "POST", body: JSON.stringify({ kind: "query", text: "Kryptographie" }) }).then(async (r) => { const v = new Float32Array(await r.arrayBuffer()); console.log(r.status, r.headers.get("x-modell"), v.length, "Werte"); process.exit(r.ok && r.headers.get("x-modell") && v.length > 100 && v.every(Number.isFinite) ? 0 : 1); })'
}
docker volume create "$n" >/dev/null
docker run --rm --user 0 -v "$n:/models" "$1" chown node:node /models
probe -v "$n:/models" "$1"
probe --network none -v "$n:/models" "$1"
