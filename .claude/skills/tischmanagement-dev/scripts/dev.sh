#!/usr/bin/env bash
# Development environment for TischManagement.
#   dev.sh up        start throwaway Postgres (127.0.0.1:55440) + API server (tsx watch, :8099)
#   dev.sh down      stop server and delete the dev database container (all dev data is lost)
#   dev.sh restart   restart only the API server
#   dev.sh status    show what is running
#   dev.sh log       tail the server log
#   dev.sh shot ...  screenshot via headless Chromium (args as in screenshot.cjs)
#   dev.sh psql ...  psql into the dev database (e.g. dev.sh psql -c 'select count(*) from sessions')
# Logs, pid file and the puppeteer install live in $TM_DEV_DIR (set it to your session scratchpad).
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEV_DIR="${TM_DEV_DIR:-${TMPDIR:-/tmp}/tischmanagement-dev}"
DB_CONTAINER=tisch-devdb
DB_PORT=55440
API_PORT=8099
mkdir -p "$DEV_DIR"

db_up() {
  if ! docker ps --format '{{.Names}}' | grep -qx "$DB_CONTAINER"; then
    docker rm -f "$DB_CONTAINER" >/dev/null 2>&1 || true
    docker run -d --name "$DB_CONTAINER" -e POSTGRES_USER=tisch -e POSTGRES_PASSWORD=tisch -e POSTGRES_DB=tisch \
      -e TZ=Europe/Vienna -p 127.0.0.1:$DB_PORT:5432 postgres:16-alpine >/dev/null
    echo "dev DB started on 127.0.0.1:$DB_PORT"
  fi
  for _ in $(seq 1 30); do
    docker exec "$DB_CONTAINER" pg_isready -U tisch -d tisch >/dev/null 2>&1 && return 0
    sleep 1
  done
  echo "dev DB not ready" >&2
  return 1
}

server_stop() {
  if [ -f "$DEV_DIR/server.pid" ]; then
    kill "$(cat "$DEV_DIR/server.pid")" 2>/dev/null || true
    rm -f "$DEV_DIR/server.pid"
  fi
  # tsx watch spawns a child; make sure nothing keeps the port
  pkill -f "tsx watch src/index.ts" 2>/dev/null || true
  sleep 1
}

server_start() {
  [ -d "$REPO/node_modules" ] || (cd "$REPO" && npm install)
  # The server serves web/dist if it exists; build it so the UI is reachable on :$API_PORT
  [ -d "$REPO/web/dist" ] || (cd "$REPO/web" && npx vite build >/dev/null)
  cd "$REPO/server"
  DATABASE_URL="postgres://tisch:tisch@127.0.0.1:$DB_PORT/tisch" JWT_SECRET=dev-secret-dev-secret-123 DISPLAY_PASSWORD=front \
    PORT=$API_PORT TZ=Europe/Vienna LOG_LEVEL=warn \
    nohup npx tsx watch src/index.ts >"$DEV_DIR/server.log" 2>&1 &
  echo $! >"$DEV_DIR/server.pid"
  for _ in $(seq 1 40); do
    curl -sf "http://localhost:$API_PORT/api/health" >/dev/null && { echo "API on http://localhost:$API_PORT (log: $DEV_DIR/server.log)"; return 0; }
    sleep 1
  done
  echo "server did not come up - last log lines:" >&2
  tail -20 "$DEV_DIR/server.log" >&2
  return 1
}

case "${1:-status}" in
  up) db_up; server_stop; server_start ;;
  down)
    server_stop
    docker rm -f "$DB_CONTAINER" >/dev/null 2>&1 || true
    echo "dev server stopped, dev DB removed"
    ;;
  restart) server_stop; server_start ;;
  status)
    docker ps --filter "name=^${DB_CONTAINER}$" --format 'db: {{.Names}} {{.Status}}' || true
    curl -sf "http://localhost:$API_PORT/api/health" >/dev/null && echo "api: up on :$API_PORT" || echo "api: down"
    ;;
  log) tail -n "${2:-40}" "$DEV_DIR/server.log" ;;
  psql) shift; docker exec -i "$DB_CONTAINER" psql -U tisch -d tisch "$@" ;;
  shot)
    shift
    if [ ! -d "$DEV_DIR/shot/node_modules/puppeteer-core" ]; then
      mkdir -p "$DEV_DIR/shot"
      (cd "$DEV_DIR/shot" && npm init -y >/dev/null && npm install --no-audit --no-fund puppeteer-core@^23 >/dev/null)
    fi
    NODE_PATH="$DEV_DIR/shot/node_modules" node "$SKILL_DIR/scripts/screenshot.cjs" "$@"
    ;;
  *) sed -n '2,12p' "$0"; exit 1 ;;
esac
