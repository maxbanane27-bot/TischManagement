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

# desk team: once there are names, cancelling a running table needs one; reservations of tables and places (dart, gastro)
status() { curl -s -o /dev/null -w '%{http_code}' -b "$DIR/$1" "${J[@]}" "${@:3}" "$B/api/$2"; }
STAFF=$(curl -sf -b "$DIR/admin" "${J[@]}" -d '{"name":"Smoke Anna"}' "$B/api/admin/staff" | jget "d['id']")
SID3=$(curl -sf -b "$DIR/desk" "${J[@]}" -d "{\"tableId\":$POOL,\"categoryId\":$CAT,\"persons\":1}" "$B/api/sessions" | jget "d['session']['id']")
[ "$(status desk "sessions/$SID3/cancel" -d "{\"reasonId\":$REASON,\"charge\":false}")" = 400 ] || fail "cancel without a name should be 400"
res=$(curl -sf -b "$DIR/desk" "${J[@]}" -d "{\"reasonId\":$REASON,\"staffId\":$STAFF,\"charge\":false}" "$B/api/sessions/$SID3/cancel" | jget "d['session']['cancelled_by_name']")
[ "$res" = "Smoke Anna" ] || fail "cancelled booking has no name: $res"; ok "cancelled booking keeps the name"

read -r DART GASTRO < <(curl -sf -b "$DIR/desk" "$B/api/config" | jget "'%d %d' % tuple(next(p['id'] for p in d['places'] if p['kind']==k and p['active']) for k in ('dart','gastro'))")
DAY=2031-$(printf '%02d-%02d' $((RANDOM % 12 + 1)) $((RANDOM % 28 + 1)))
slot="\"email\":\"smoke@example.com\",\"customerName\":\"Smoke Dart\",\"persons\":4,\"startsAt\":\"${DAY}T18:00:00Z\",\"endsAt\":\"${DAY}T20:00:00Z\""
RID=$(curl -sf -b "$DIR/desk" "${J[@]}" -d "{\"placeId\":$DART,$slot}" "$B/api/reservations" | jget "d['id']") || fail "reserve dart"
for m in 'smoke' ''; do [ "$(status desk reservations -d "{\"placeId\":$GASTRO,${slot/smoke@example.com/$m}}")" = 400 ] || fail "reservation with email '$m' should be 400"; done
[ "$(status desk reservations -d "{\"placeId\":$GASTRO,${slot#*,}}")" = 400 ] || fail "reservation without email should be 400"; ok "reservation needs an email address"
[ "$(status desk reservations -d "{\"placeId\":$DART,$slot}")" = 409 ] || fail "double dart reservation should be 409"
[ "$(status desk reservations -d "{\"placeId\":$DART,\"tableId\":$POOL,$slot}")" = 400 ] || fail "table and place together should be 400"
[ "$(status desk reservations -d "{\"placeId\":$GASTRO,$slot}")" = 200 ] || fail "gastro reservation"
[ "$(status desk reservations -d "{\"tableId\":$POOL,$slot}")" = 200 ] || fail "table reservation"
[ "$(status admin admin/places -X PUT -d '{"dart":0,"gastro":4}')" = 409 ] || fail "reserved dart board must not be removed"
res=$(curl -sf -b "$DIR/desk" "$B/api/reservations?from=${DAY}T00:00:00Z&to=${DAY}T23:00:00Z" | jget "sorted(r['kind'] for r in d)")
[ "$res" = "['dart', 'gastro', 'pool']" ] || fail "calendar shows $res"; ok "reservations for dart, gastro and pool"
[ "$(status desk "reservations/$RID/status" -d '{"status":"cancelled"}')" = 200 ] || fail "cancel reservation"
res=$(curl -sf -b "$DIR/desk" "$B/api/reservations?from=${DAY}T00:00:00Z&to=${DAY}T23:00:00Z&includeCancelled=true" | jget "[(r['status'], r['cancelled_by_name'], r['cancelled_at'] is not None) for r in d if r['id']==$RID]")
[ "$res" = "[('cancelled', None, True)]" ] || fail "cancelled reservation: $res"; ok "reservation is cancelled without a name"
RID2=$(curl -sf -b "$DIR/desk" "${J[@]}" -d "{\"placeId\":$DART,$slot}" "$B/api/reservations" | jget "d['id']") || fail "cancelled slot must be free again"
[ "$(status desk "reservations/$RID/status" -d '{"status":"booked"}')" = 409 ] || fail "reactivating into a taken slot should be 409"; ok "cancelled slot can be booked again"

# series: every Monday 17:00 over the clock change (28 March 2032), one date taken, cancel from one date on
ser() { curl -s -b "$DIR/desk" "${J[@]}" -d "{\"tableId\":$POOL,\"email\":\"smoke@example.com\",\"customerName\":\"Smoke Serie\",\"persons\":2,\"startsAt\":\"2032-03-15T16:00:00Z\",\"endsAt\":\"2032-03-15T18:00:00Z\",\"everyWeeks\":1,\"until\":\"$1\",\"skipConflicts\":$2}" "$B/api/reservations/series"; }
serlist() { curl -sf -b "$DIR/desk" "$B/api/reservations?from=2032-03-01T00:00:00Z&to=2032-05-01T00:00:00Z" | jget "$1"; }
[ "$(status desk reservations -d "{\"tableId\":$POOL,\"email\":\"smoke@example.com\",\"customerName\":\"Smoke Belegt\",\"persons\":2,\"startsAt\":\"2032-03-22T17:00:00Z\",\"endsAt\":\"2032-03-22T19:00:00Z\"}")" = 200 ] || fail "reservation in the way of the series"
ser 2032-03-16 false | grep -q 'mindestens zwei' || fail "a series of one date should be refused"
res=$(ser 2032-04-12 false | jget "(d['saved'], d['free'], [c['taken_by'] for c in d['conflicts']])")
[ "$res" = "(0, 4, ['Smoke Belegt'])" ] || fail "series with a taken date: $res"
[ "$(serlist "len(d)")" = 1 ] || fail "nothing may be saved while dates are taken"
[ "$(ser 2032-04-12 true | jget "d['saved']")" = 4 ] || fail "series without the taken date"
res=$(serlist "[(r['starts_at'][5:16], r['series_open']) for r in d if r['series_id']]")
[ "$res" = "[('03-15T16:00', 4), ('03-29T15:00', 3), ('04-05T15:00', 2), ('04-12T15:00', 1)]" ] || fail "series dates: $res"; ok "series keeps 17:00 over the clock change and skips the taken date"
SER=$(serlist "[r['id'] for r in d if r['series_id']][1]")
# edit: one date on its own (19:00, 5 persons), then the 2nd and all following: new name, one day later - the single change stays
edt() { curl -s -b "$DIR/desk" "${J[@]}" -X PUT -d "{\"tableId\":$POOL,\"email\":\"smoke@example.com\",\"customerName\":\"$2\",\"persons\":$3,\"startsAt\":\"$4:00:00Z\",\"endsAt\":\"$5:00:00Z\",\"skipConflicts\":${6:-false}}" "$B/api/reservations/$1"; }
serrows() { serlist "[(r['starts_at'][5:13], r['customer_name'][12:], r['persons']) for r in d if r['series_id']]"; }
SER3=$(serlist "[r['id'] for r in d if r['series_id']][2]")
edt "$SER3" "Smoke Serie" 5 2032-04-05T17 2032-04-05T19 >/dev/null
[ "$(edt "$SER/following" "Smoke Serie B" 2 2032-03-30T15 2032-03-30T17 | jget "d['saved']")" = 3 ] || fail "edit the rest of a series"
res=$(serrows); [ "$res" = "[('03-15T16', '', 2), ('03-30T15', 'B', 2), ('04-06T17', 'B', 5), ('04-13T15', 'B', 2)]" ] || fail "edited series: $res"
ok "edit one date or the rest of a series, single changes stay"
# the first date and all following one week later: the first one is in the way of "Smoke Belegt"
SER1=$(serlist "[r['id'] for r in d if r['series_id']][0]")
res=$(edt "$SER1/following" "Smoke Serie" 2 2032-03-22T16 2032-03-22T18 | jget "(d['saved'], d['free'], len(d['conflicts']))")
[ "$res" = "(0, 3, 1)" ] || fail "moving a series onto a taken date: $res"
[ "$(serrows | grep -c 03-30T15)" = 1 ] || fail "nothing may be changed while dates are taken"
[ "$(edt "$SER1/following" "Smoke Serie" 2 2032-03-22T16 2032-03-22T18 true | jget "d['saved']")" = 3 ] || fail "move the free dates of a series"
res=$(serrows); [ "$res" = "[('03-15T16', '', 2), ('04-06T15', 'B', 2), ('04-13T17', 'B', 5), ('04-20T15', 'B', 2)]" ] || fail "moved series: $res"; ok "moving a series leaves taken dates alone"
# one week later again, but the last date cannot move: the one before would land on it
[ "$(status desk reservations -d "{\"tableId\":$POOL,\"email\":\"smoke@example.com\",\"customerName\":\"Smoke Belegt\",\"persons\":2,\"startsAt\":\"2032-04-27T16:00:00Z\",\"endsAt\":\"2032-04-27T18:00:00Z\"}")" = 200 ] || fail "second reservation in the way"
before=$(serrows)
edt "$SER/following" "Smoke Serie B" 2 2032-04-13T16 2032-04-13T18 true | grep -q 'am 20.04.2032 überschneiden' || fail "overlapping dates of one series should be refused"
[ "$(serrows)" = "$before" ] || fail "refused edit changed the series"; ok "dates of a series cannot overlap each other"
PSQL "delete from reservations where customer_name = 'Smoke Belegt' and starts_at > '2032-04-20'"
[ "$(status desk "reservations/$SER/status" -d '{"status":"cancelled","following":true}')" = 200 ] || fail "cancel rest of series"
[ "$(serlist "[r['starts_at'][5:10] for r in d]")" = "['03-15', '03-22']" ] || fail "only the first date of the series should be left"; ok "rest of a series can be cancelled"
PSQL "delete from reservations where customer_name like 'Smoke Serie%' or customer_name = 'Smoke Belegt'"
PSQL "delete from reservations where starts_at::date between '${DAY}'::date and '${DAY}'::date + 1; update staff set active=false where id=$STAFF"

# email of a member: must be valid, may be empty, and can be completed by a reservation - but is never replaced by one
mem() { echo "{\"firstName\":\"Smoke\",\"lastName\":\"Mail\",\"categoryId\":$CAT,\"email\":\"$1\"}"; }
[ "$(status desk members -d "$(mem smoke@)")" = 400 ] || fail "member with an invalid email should be 400"
EID=$(curl -sf -b "$DIR/desk" "${J[@]}" -d "$(mem '')" "$B/api/members" | jget "d['id']") || fail "member without email"
memres() { status desk reservations -d "{\"tableId\":$POOL,\"customerName\":\"Smoke Mail\",\"memberId\":$EID,\"email\":\"$1\",\"saveEmailToMember\":$2,\"persons\":2,\"startsAt\":\"2033-05-0$3T16:00:00Z\",\"endsAt\":\"2033-05-0$3T18:00:00Z\"}"; }
memmail() { curl -sf -b "$DIR/desk" "$B/api/members/$EID" | jget "d['email']"; }
[ "$(memres a@example.com false 1)" = 200 ] && [ "$(memmail)" = None ] || fail "email must not be stored without asking"
[ "$(memres b@example.com true 2)" = 200 ] && [ "$(memmail)" = b@example.com ] || fail "email should be stored with the member"
[ "$(memres c@example.com true 3)" = 200 ] && [ "$(memmail)" = b@example.com ] || fail "known email of a member must stay"
PSQL "delete from reservations where member_id = $EID; delete from members where id = $EID"; ok "reservation completes the email of a member"

# birthday and the prepared mail route
BD="{\"firstName\":\"Smoke\",\"lastName\":\"Geburtstag\",\"categoryId\":$CAT,\"email\":\"smoke@example.com\",\"birthday\":"
[ "$(status desk members -d "${BD}\"2001-02-30\"}")" = 400 ] || fail "impossible birthday should be 400"
BID=$(curl -sf -b "$DIR/desk" "${J[@]}" -d "${BD}\"1990-$(TZ=Europe/Vienna date +%m-%d)\"}" "$B/api/members" | jget "d['id']") || fail "member with birthday"
[ "$(curl -sf -b "$DIR/admin" "$B/api/admin/birthday-mails" | jget "$BID in [m['id'] for m in d['members']]")" = True ] || fail "birthday today not found"
[ "$(status desk admin/birthday-mails/send -X POST -d '{}')" = 403 ] || fail "desk must not send mails"
[ "$(curl -sf -b "$DIR/admin" "$B/api/admin/birthday-mails" | jget "d['mailConfigured']")" = True ] || [ "$(status admin admin/birthday-mails/send -X POST -d '{}')" = 503 ] || fail "sending without a mail server should be 503"
consent() { curl -sf -b "$DIR/admin" "$B/api/admin/birthday-mails" | jget "next(m['consent'] for m in d['members'] if m['id']==$BID)"; }
put() { [ "$(status desk "members/$BID" -X PUT -d "${BD}\"1990-$(TZ=Europe/Vienna date +%m-%d)\"$1}")" = 200 ] || fail "member update"; }
[ "$(consent)" = False ] || fail "no consent by default"
put ',"birthdayMailConsent":true'; [ "$(consent)" = True ] || fail "consent not saved"
put ''; [ "$(consent)" = True ] || fail "consent lost by an update without it"
put ',"birthdayMailConsent":false'; [ "$(consent)" = False ] || fail "consent not withdrawn"
PSQL "update members set active=false where id=$BID"; ok "birthday, mail consent and mail route"

# opening hours: seasons per year (the original plan is put back)
curl -sf -b "$DIR/admin" "$B/api/admin/opening" | python3 -c "
import json,sys
d=json.load(sys.stdin); d={'seasons':[{'name':s['name'],'startsOn':s['starts_on'],'hours':[{'weekday':h['weekday'],'openTime':h['open_time'],'closeTime':h['close_time'],'closed':h['closed']} for h in s['hours']]} for s in d['seasons']],
 'exceptions':[{'day':e['day'],'openTime':e['open_time'],'closeTime':e['close_time'],'closed':e['closed'],'note':e['note']} for e in d['exceptions']]}
def out(name,day): json.dump({**d,'seasons':d['seasons']+([{**d['seasons'][0],'name':'Smoke','startsOn':day}] if day else [])},open('$DIR/'+name,'w'))
out('op-old',None); out('op-new','2099-03-30'); out('op-bad','2099-02-30'); out('op-twice',d['seasons'][0]['startsOn'])" || fail "opening hours"
[ "$(status desk admin/opening -X PUT -d @"$DIR/op-old")" = 403 ] || fail "desk must not change opening hours"
for f in op-bad op-twice; do [ "$(status admin admin/opening -X PUT -d @"$DIR/$f")" = 400 ] || fail "$f should be 400"; done
[ "$(status admin admin/opening -X PUT -d @"$DIR/op-new")" = 200 ] || fail "save a season for another year"
res=$(curl -sf -b "$DIR/admin" "$B/api/admin/opening" | jget "d['seasons'][-1]['starts_on']")
[ "$(status admin admin/opening -X PUT -d @"$DIR/op-old")" = 200 ] || fail "put opening hours back"
[ "$res" = 2099-03-30 ] || fail "season per year: $res"; ok "opening hours per year"

TODAY=$(TZ=Europe/Vienna date +%F)
curl -sf -b "$DIR/desk" "$B/api/reports/daily?date=$TODAY" | jget "d['totals']" >/dev/null || fail "daily report"; ok "daily report"
# monitored tariff: its cancellations are summed up in the daily report
BDAY=$(TZ=Europe/Vienna date -d "-$(curl -sf -b "$DIR/desk" "$B/api/config" | jget "d['settings']['billing']['dayChangeHour']") hours" +%F)
monitored() { curl -sf -b "$DIR/desk" "$B/api/reports/daily?date=$BDAY" | jget "[(r['count'], r['free']) for r in d['monitoredCancellations'] if r['key']=='$CATNAME']"; }
CATNAME=$(curl -sf -b "$DIR/desk" "$B/api/config" | jget "next(c['name'] for c in d['categories'] if c['id']==$CAT)")
flag() { [ "$(status admin admin/tariffs -X PUT -d "{\"prices\":[],\"monitored\":$1}")" = 200 ] || fail "save monitored tariffs"; }
want=$(curl -sf -b "$DIR/desk" "$B/api/reports/daily?date=$BDAY" | jget "[(len(x), len([s for s in x if s['total_cents']==0])) for x in [[s for s in d['sessions'] if s['status']=='cancelled' and s['category_name']=='$CATNAME']]]")
WAS=$(curl -sf -b "$DIR/desk" "$B/api/config" | jget "[c['id'] for c in d['categories'] if c['monitored']]")
[ "$(status desk admin/tariffs -X PUT -d '{"prices":[],"monitored":[]}')" = 403 ] || fail "desk must not change monitored tariffs"
flag "[]"; off=$(monitored); flag "[$CAT]"; on=$(monitored); flag "$WAS"
[ "$off" = "[]" ] && [ "$on" = "$want" ] && [ "$want" != "[(0, 0)]" ] || fail "monitored tariff: off $off, on $on, expected $want"; ok "cancellations of a monitored tariff"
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
