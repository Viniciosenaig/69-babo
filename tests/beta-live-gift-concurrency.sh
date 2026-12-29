#!/usr/bin/env bash
# Runs ONLY against the short-lived GitHub Actions PostgreSQL service container.
# No project URL, database credentials from production or external API.
set -euo pipefail
container="${1:-}"
[[ "${GITHUB_ACTIONS:-}" == true && "$container" =~ ^[a-f0-9]{12,64}$ ]] || {
  echo 'This test requires the isolated CI service container.' >&2; exit 2;
}
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
psql_ci() {
  local app="$1"; shift
  docker exec -i -e "PGAPPNAME=babo_qa_$app" "$container" psql -X -U babo_qa -d babo_qa -v ON_ERROR_STOP=1 -Atq "$@"
}
sql() { psql_ci monitor -c "$1"; }
assert_eq() {
  local actual="$1" expected="$2" description="$3"
  if [[ "$actual" != "$expected" ]]; then
    printf 'FAIL: %s (expected %s, got %s)\n' "$description" "$expected" "$actual" >&2; exit 1
  fi
  echo "PASS: $description"
}
wait_until() {
  local condition="$1" description="$2"
  for ((i=0;i<50;i++)); do
    if [[ "$(sql "$condition")" == t ]]; then echo "PASS: $description"; return; fi
    sleep 0.2
  done
  echo "FAIL: never observed $description" >&2
  cat "$work"/*.log >&2 || true
  exit 1
}
# A hard safety boundary: this is the newly initialized disposable DB.
assert_eq "$(sql "select current_database()||'/'||current_user")" "babo_qa/babo_qa" "isolated database identity"
assert_eq "$(sql "select count(*) from pg_namespace where nspname='qa_concurrency'")" "0" "no pre-existing test schema"
# Reuse the same candidate SQL tested previously in pg_temp, now using a
# shared test-only schema so *independent backend processes* can contend.
# The original one-session scenario begins at its first anonymous DO block.
{
  printf 'begin;\ncreate schema qa_concurrency;\n'
  awk '/^do \$\$/{exit} !/^begin;$/ {print}' tests/live-gift-atomic-pg-temp.sql |
    sed -E 's/pg_temp\./qa_concurrency./g;s/^create temp table ([a-z_]+)/create table qa_concurrency.\1/'
  printf 'commit;\n'
} > "$work/setup.sql"
psql_ci setup < "$work/setup.sql"

buyer=00000000-0000-4000-8000-000000000001
creator=00000000-0000-4000-8000-000000000002
session=00000000-0000-4000-8000-000000000003
room=00000000-0000-4000-8000-000000000004
credit=00000000-0000-4000-8000-000000000005
credit2=00000000-0000-4000-8000-000000000006
op1=00000000-0000-4000-8000-000000000011
op2=00000000-0000-4000-8000-000000000012
op3=00000000-0000-4000-8000-000000000013
op4=00000000-0000-4000-8000-000000000014
psql_ci seed <<SQL
insert into qa_concurrency.qa_context values('$buyer','$session',true,true,false);
insert into qa_concurrency.qa_sessions values('$session','$buyer',null);
insert into qa_concurrency.qa_users values('$buyer',true),('$creator',true);
insert into qa_concurrency.qa_transport values('$room','$buyer','$session');
insert into qa_concurrency.official_live_gift_release values(true,true);
insert into qa_concurrency.official_live_gift_catalog values(1,7,30),(1,10,100);
insert into qa_concurrency.live_broadcasts values('$room','$creator','live',now()-interval '1 minute',null,now());
insert into qa_concurrency.bab_finance_settings values(true,30,70);
insert into qa_concurrency.babo_identity_cases values('$creator','production','verified');
insert into qa_concurrency.babo_recharge_orders values('$credit','$buyer',150,'approved');
insert into qa_concurrency.babo_recharge_credits values('$credit');
SQL
# Keep A's actual database transaction open, then prove B is blocked by A
# with pg_blocking_pids before waiting for either outcome.
race() {
  local name="$1" a_command="$2" b_command="$3"
  psql_ci a >"$work/$name-a.log" 2>&1 <<SQL &
begin;
set local statement_timeout='30s';
$a_command;
select pg_sleep(12);
commit;
SQL
  local pid_a=$!
  wait_until "select exists(select 1 from pg_stat_activity where application_name='babo_qa_a' and wait_event='PgSleep')" "$name: transaction A holds locks"
  psql_ci b >"$work/$name-b.log" 2>&1 <<SQL &
begin;
set local statement_timeout='30s';
$b_command;
commit;
SQL
  local pid_b=$!
  wait_until "select exists(select 1 from pg_stat_activity b join pg_stat_activity a on a.pid=any(pg_blocking_pids(b.pid)) where a.application_name='babo_qa_a' and b.application_name='babo_qa_b' and b.wait_event_type='Lock' and b.pid<>a.pid)" "$name: independent transaction B is blocked by A"
  if ! wait "$pid_a"; then cat "$work/$name-a.log" >&2; exit 1; fi
  if ! wait "$pid_b"; then cat "$work/$name-b.log" >&2; exit 1; fi
}
totals() {
  sql "select (select count(*) from qa_concurrency.babo_coin_debits)||'/'||(select count(*) from qa_concurrency.babo_gift_receipts)||'/'||(select count(*) from qa_concurrency.official_live_gift_allocations)||'/'||(select coalesce(sum(coins),0) from qa_concurrency.babo_coin_debits)"
}
# Two different gifts each cost 100, but the starting balance is only 150.
race overspend "select qa_concurrency.official_live_gift_send('$room',1,10,100,'$op1')" "select qa_concurrency.qa_reject('$room',10,100,'$op2')"
assert_eq "$(totals)" "1/1/1/100" "overspend: one debit, one receipt, one attribution"

# Two independent requests for the identical operation must return one receipt.
race replay "select qa_concurrency.official_live_gift_send('$room',1,7,30,'$op3')" "select qa_concurrency.official_live_gift_send('$room',1,7,30,'$op3')"
id_a="$(grep -E '^[0-9a-f-]{36}$' "$work/replay-a.log")"
id_b="$(grep -E '^[0-9a-f-]{36}$' "$work/replay-b.log")"
assert_eq "$id_a" "$id_b" "identical request returns the exact same receipt"
assert_eq "$(totals)" "2/2/2/130" "replay did not debit twice"

# Ensure enough funds before testing the race between room closure and a gift.
psql_ci seed2 <<SQL
insert into qa_concurrency.babo_recharge_orders values('$credit2','$buyer',100,'approved');
insert into qa_concurrency.babo_recharge_credits values('$credit2');
update qa_concurrency.live_broadcasts set heartbeat_at=now() where id='$room';
SQL
race closure "update qa_concurrency.live_broadcasts set status='ended',ended_at=clock_timestamp() where id='$room'" "select qa_concurrency.qa_reject('$room',7,30,'$op4')"
assert_eq "$(totals)" "2/2/2/130" "gift after locked room closure is denied, despite sufficient funds"
assert_eq "$(sql "select status from qa_concurrency.live_broadcasts where id='$room'")" "ended" "closure committed"
echo 'PASS: verified real PostgreSQL lock contention in three synthetic scenarios; no Supabase or provider connected.'
