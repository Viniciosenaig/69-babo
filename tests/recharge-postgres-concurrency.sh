#!/usr/bin/env bash
# Never target an actual Supabase project. Dedicated, disposable CI service only.
set -euo pipefail
[[ "${BABO_RECHARGE_DISPOSABLE:-}" == 1 && "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == babo_recharge_rehearsal && "${PGUSER:-}" == postgres ]] || { echo 'Disposable local PostgreSQL configuration required'; exit 2; }
unset PGSERVICE PGSERVICEFILE PGOPTIONS
export PGCONNECT_TIMEOUT=5
cd "$(dirname "$0")/.."
psql_cmd=(psql -X -qAt -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -d babo_recharge_rehearsal)
sql(){ "${psql_cmd[@]}" -c "$1"; }
expect(){ [[ "$1" == "$2" ]] || { printf 'Expected <%s>, got <%s>\n' "$2" "$1"; exit 1; }; }
D=babo_recharge_draft
expect "$(sql "select current_database() || ':' || (to_regnamespace('$D') is null)::text")" 'babo_recharge_rehearsal:true'
sql 'create role anon nologin; create role authenticated nologin; create role service_role nologin;'
{ sed '$d' server/recharge-postgres-draft.sql; cat tests/recharge-postgres-rehearsal.sql; echo 'rollback;'; } | "${psql_cmd[@]}"
expect "$(sql "select to_regnamespace('$D') is null")" t
{ sed '$d' server/recharge-postgres-draft.sql; echo 'commit;'; } | "${psql_cmd[@]}"
uid(){ printf '00000000-0000-4000-8000-%012d' "$1"; }
account(){ sql "insert into $D.accounts(buyer_id,session_id,expires_at) values('$(uid "$1")','$(uid "$((100+$1))")',$D.ms()+600000)"; }
reserve(){ printf "select coalesce(%s.reserve('%s','%s','%s','sandbox',100,599,true)->>'result','conflict')" "$D" "$(uid "$2")" "$(uid "$1")" "$(uid "$((100+$1))")"; }
order(){ sql "select id from $D.orders where request_id='$(uid "$1")'"; }
attach(){ printf "select %s.attach_preference('%s','%s','pref_%s')" "$D" "$1" "$(uid "$2")" "$2"; }
prepare(){
 account "$1"; expect "$(sql "$(reserve "$1" "$2")")" reserved
 local o; o="$(order "$2")"; expect "$(sql "$(attach "$o" "$2")")" t; printf '%s' "$o"
}
pay(){ local status="${4:-approved}" refund="${5:-0}" offset="${6:-0}"
 printf "select %s.reconcile('%s','sandbox','12345','%s','pref_%s',599,%s,'%s',(select created_at+%s from %s.orders where id='%s'))" "$D" "$1" "$3" "$2" "$refund" "$status" "$offset" "$D" "$1"
}
spend(){ printf "select %s.spend_credit('%s','%s','%s','%s',%s)" "$D" "$(uid "$1")" "$(uid "$((100+$1))")" "$2" "$(uid "$3")" "$4"; }
coins(){ sql "select $D.wallet('$(uid "$1")')->>'purchasedCoins'"; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
await_activity(){
 for _ in $(seq 1 60); do
  [[ "$(sql "select exists(select 1 from pg_stat_activity where application_name='$1' and wait_event_type='$2')")" == t ]] && return 0
  sleep .05
 done
 echo "Did not observe expected $2 wait for $1" >&2; return 1
}
race(){
 local name="$1" first="$2" second="$3" want1="$4" want2="$5"
 local winner="babo_recharge_winner_$name" loser="babo_recharge_loser_$name"
 PGAPPNAME="$winner" "${psql_cmd[@]}" -c "begin; $first; select pg_sleep(4); commit;" >"$tmp/$name.first" & local p1=$!
 if ! await_activity "$winner" Timeout; then wait "$p1" || true; exit 1; fi
 PGAPPNAME="$loser" "${psql_cmd[@]}" -c "$second" >"$tmp/$name.second" & local p2=$!
 if ! await_activity "$loser" Lock; then wait "$p1" "$p2" || true; exit 1; fi
 wait "$p1"; wait "$p2"
 expect "$(sed '/^$/d' "$tmp/$name.first")" "$want1"
 expect "$(sed '/^$/d' "$tmp/$name.second")" "$want2"
 echo "PASS $name (independent database connection waited on lock)"
}
account 1
race same_buyer_reserve "$(reserve 1 201)" "$(reserve 1 202)" reserved conflict
expect "$(sql "select count(*) from $D.orders where buyer_id='$(uid 1)'")" 1
account 2; account 3
race cross_buyer_request "$(reserve 2 203)" "$(reserve 3 203)" reserved conflict
expect "$(sql "select count(*) from $D.orders where request_id='$(uid 203)'")" 1
o4="$(prepare 4 204)"
race repeated_approval "$(pay "$o4" 204 9004)" "$(pay "$o4" 204 9004)" credited duplicate
expect "$(coins 4)" 100
expect "$(sql "select count(*) from $D.movements where order_id='$o4' and kind='credit'")" 1
o5="$(prepare 5 205)"; o6="$(prepare 6 206)"
race shared_payment "$(pay "$o5" 205 9005)" "$(pay "$o6" 206 9005)" credited review
expect "$(coins 5)" 100; expect "$(coins 6)" 0
expect "$(sql "select frozen from $D.accounts where buyer_id='$(uid 6)'")" t
o7="$(prepare 7 207)"; expect "$(sql "$(pay "$o7" 207 9007)")" credited
race repeated_spend "$(spend 7 "$o7" 307 60)" "$(spend 7 "$o7" 307 60)" spent duplicate
expect "$(coins 7)" 40
race double_spend "$(spend 7 "$o7" 308 40)" "$(spend 7 "$o7" 309 40)" spent conflict
expect "$(coins 7)" 0
o8="$(prepare 8 208)"; expect "$(sql "$(pay "$o8" 208 9008)")" credited
sleep .02
race refund_first "$(pay "$o8" 208 9008 refunded 599 1)" "$(spend 8 "$o8" 310 1)" reversed conflict
expect "$(coins 8)" 0
o9="$(prepare 9 209)"; expect "$(sql "$(pay "$o9" 209 9009)")" credited
sleep .02
race spend_first "$(spend 9 "$o9" 311 1)" "$(pay "$o9" 209 9009 refunded 599 1)" spent review
expect "$(coins 9)" 99
expect "$(sql "select frozen from $D.accounts where buyer_id='$(uid 9)'")" t
o10="$(prepare 10 210)"; expect "$(sql "$(pay "$o10" 210 9010)")" credited
sleep .02
race repeated_refund "$(pay "$o10" 210 9010 refunded 599 1)" "$(pay "$o10" 210 9010 refunded 599 1)" reversed duplicate
expect "$(coins 10)" 0
expect "$(sql "select count(*) from $D.movements where order_id='$o10' and kind='refund'")" 1
expect "$(sql "select not exists(select 1 from $D.credits c where c.remaining<>(select coalesce(sum(m.delta),0) from $D.movements m where m.order_id=c.order_id))")" t
echo 'PASS all nine concurrent scenarios and lot reconciliation.'
