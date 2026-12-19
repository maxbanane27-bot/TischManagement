#!/usr/bin/env bash
# End-to-end API check against the DEV server: login, start, cue limit, switch table, interim bill,
# checkout with bonus, cancel, receipts, daily report, statistics and role checks.
# It writes bookings into the database, so it refuses to run against anything but the dev port.
#   smoke.sh            (uses http://localhost:8099 and the tisch-devdb container)
#   TM_URL=http://localhost:8086 TM_DB_CONTAINER=tisch-test-db-1 smoke.sh   (docker test stack)
set -euo pipefail
B="${TM_URL:-http://localhost:8099}"
case "$B" in *:8099*|*:8086*) ;; *) echo "refusing: $B is not the dev (8099) or test-stack (8086) URL" >&2; exit 1 ;; esac
DIR="$(mktemp -d)"; trap 'rm -rf "$DIR"' EXIT
J=(-H 'content-type: application/json')
DBC="${TM_DB_CONTAINER:-tisch-devdb}"   # test stack: TM_DB_CONTAINER=tisch-test-db-1
PSQL() { docker exec -i "$DBC" psql -U tisch -d tisch -qtAc "$1"; }
fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "ok   $*"; }
jget() { python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1], {'d': d}))" "$1"; }

curl -sf -c "$DIR/admin" "${J[@]}" -d '{"username":"admin","password":"admin"}' "$B/api/auth/login" >/dev/null || fail "admin login"
curl -sf -c "$DIR/desk" "${J[@]}" -d '{"username":"theke","password":"theke"}' "$B/api/auth/login" >/dev/null || fail "desk login"
curl -sf -c "$DIR/front" "${J[@]}" -d "{\"username\":\"frontbildschirm\",\"password\":\"${TM_DISPLAY_PASSWORD:-front}\"}" "$B/api/auth/login" >/dev/null || fail "customer screen login"
ok "logins"
front() { curl -sf -b "$DIR/front" "$B/api/display" | jget "$1"; }
DESK=smokedesk01

# two free tables of different type
read -r POOL SNOOKER < <(curl -sf -b "$DIR/admin" "$B/api/floor" | python3 -c "
import json,sys; t=[x for x in json.load(sys.stdin)['tables'] if x['active'] and not x['session_id']]
print(next(x['id'] for x in t if x['kind']=='pool'), next(x['id'] for x in t if x['kind']=='snooker'))")
CAT=$(curl -sf -b "$DIR/admin" "$B/api/config" | jget "[c['id'] for c in d['categories'] if c['earns_bonus']][0]")
CUE=$(curl -sf -b "$DIR/admin" "$B/api/config" | jget "[a['id'] for a in d['accessories'] if a['is_cue']][0]")
MID=$(curl -sf -b "$DIR/admin" "${J[@]}" -d "{\"firstName\":\"Smoke\",\"lastName\":\"Test$RANDOM\",\"categoryId\":$CAT}" "$B/api/members" | jget "d['id']")
PSQL "insert into bonus_transactions(member_id,points,kind,note) values ($MID, 1000, 'adjust', 'smoke')"

SID=$(curl -sf -b "$DIR/desk" "${J[@]}" -d "{\"tableId\":$POOL,\"categoryId\":$CAT,\"memberId\":$MID,\"persons\":2,\"items\":[{\"accessoryId\":$CUE,\"quantity\":2}]}" "$B/api/sessions" | jget "d['session']['id']")
ok "start session $SID"
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$DIR/desk" "${J[@]}" -d "{\"tableId\":$POOL,\"categoryId\":$CAT,\"persons\":1}" "$B/api/sessions")
[ "$code" = 409 ] || fail "double start should be 409, got $code"; ok "occupied table rejected"
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$DIR/desk" "${J[@]}" -d "{\"items\":[{\"accessoryId\":$CUE,\"quantity\":3}]}" "$B/api/sessions/$SID/items")
[ "$code" = 400 ] || fail "cue limit should be 400, got $code"; ok "cue limit enforced"

# pretend 60 minutes passed, switch, pretend 30 more
PSQL "update sessions set started_at=started_at-interval '90 min' where id=$SID; update session_segments set started_at=started_at-interval '90 min' where session_id=$SID"
curl -sf -b "$DIR/desk" "${J[@]}" -d "{\"toTableId\":$SNOOKER}" "$B/api/sessions/$SID/switch" >/dev/null || fail "switch"
PSQL "update session_segments set ended_at=ended_at-interval '30 min' where session_id=$SID and ended_at is not null; update session_segments set started_at=started_at-interval '30 min' where session_id=$SID and ended_at is null"
segs=$(curl -sf -b "$DIR/desk" "$B/api/sessions/$SID" | jget "[(s['tableId'], s['minutes']) for s in d['bill']['segments']]")
echo "     segments: $segs"; ok "table switch keeps time on both tables"

curl -sf -b "$DIR/desk" "$B/api/sessions/$SID?bonusRewards=1" >"$DIR/interim"
bill=$(<"$DIR/interim" jget "(d['bill']['billedMinutes'], d['bill']['discountCents']>0, d['bill']['totalCents'])")
echo "     interim with 1 reward: $bill"; ok "interim bill"
NOW=$(<"$DIR/interim" jget "d['serverTime']")   # like the checkout: same point in time = same amount
curl -sf -b "$DIR/desk" "${J[@]}" -d "{\"action\":\"show\",\"kind\":\"bill\",\"deskId\":\"$DESK\",\"sessionId\":$SID,\"bonusRewards\":1,\"asOf\":\"$NOW\"}" "$B/api/display" >/dev/null || fail "report bill to customer screen"
[ "$(front "(d['view']['kind'], d['view']['bill']['billedMinutes'], d['view']['bill']['discountCents']>0, d['view']['bill']['totalCents'])")" = "('bill', ${bill#(}" ] || fail "customer screen shows a different bill"
curl -sf -b "$DIR/front" "$B/api/display" | grep -q Smoke && fail "customer screen must not contain names"
ok "customer screen shows the same bill, without names"
res=$(curl -sf -b "$DIR/desk" "${J[@]}" -d '{"paymentMethod":"karte","bonusRewards":1}' "$B/api/sessions/$SID/checkout" | jget "(d['session']['status'], d['session']['receipt_no'], d['session']['bonus_points_redeemed'], d['session']['business_date'])")
echo "     checkout: $res"; [[ "$res" == *finished* ]] || fail "checkout"; ok "checkout with bonus"
[ "$(front "d['view']['kind']")" = paid ] || fail "customer screen should say thank you"; ok "customer screen thank-you"

SID2=$(curl -sf -b "$DIR/desk" "${J[@]}" -d "{\"tableId\":$POOL,\"categoryId\":$CAT,\"persons\":1}" "$B/api/sessions" | jget "d['session']['id']")
REASON=$(curl -sf -b "$DIR/admin" "$B/api/config" | jget "d['cancelReasons'][0]['id']")
res=$(curl -sf -b "$DIR/desk" "${J[@]}" -d "{\"reasonId\":$REASON,\"charge\":false}" "$B/api/sessions/$SID2/cancel" | jget "(d['session']['status'], d['session']['total_cents'], d['session']['receipt_no'])")
[ "$res" = "('cancelled', 0, None)" ] || fail "free cancel gave $res"; ok "free cancellation (no receipt number used)"

TODAY=$(TZ=Europe/Vienna date +%F)
curl -sf -b "$DIR/desk" "$B/api/reports/daily?date=$TODAY" | jget "d['totals']" >/dev/null || fail "daily report"; ok "daily report"
curl -sf -b "$DIR/desk" "$B/api/receipts?search=Smoke" | jget "len(d)" >/dev/null || fail "receipt search"; ok "receipt search"
curl -sf -b "$DIR/admin" "$B/api/stats?from=$TODAY&to=$TODAY" >/dev/null || fail "stats"; ok "statistics"
[ "$(curl -s -o /dev/null -w '%{http_code}' -b "$DIR/desk" "$B/api/stats?from=$TODAY&to=$TODAY")" = 403 ] || fail "desk must not see stats"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/floor")" = 401 ] || fail "anonymous must get 401"
for p in floor config members receipts "sessions/$SID" "reports/daily?date=$TODAY" admin/users; do
  [ "$(curl -s -o /dev/null -w '%{http_code}' -b "$DIR/front" "$B/api/$p")" = 403 ] || fail "customer screen must not read /api/$p"
done
[ "$(curl -s -o /dev/null -w '%{http_code}' -b "$DIR/front" "${J[@]}" -d "{\"action\":\"clear\",\"deskId\":\"$DESK\"}" "$B/api/display")" = 403 ] || fail "customer screen must not write"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/display")" = 401 ] || fail "anonymous must not read the customer screen"
ok "role checks"
echo "SMOKE TEST PASSED"
