#!/usr/bin/env bash
set -euo pipefail
[[ "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == babo_rtc_qa && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" == qa-rtc-disposable-only ]]
psql=(psql -X -v ON_ERROR_STOP=1 -qAt)
qa=$(mktemp -d)
holder=''; contender=''
trap 'test -z "$holder" || kill "$holder" 2>/dev/null || true; test -z "$contender" || kill "$contender" 2>/dev/null || true; rm -rf "$qa"' EXIT
"${psql[@]}" -f tests/beta-chat-media-session-fixture.sql
"${psql[@]}" <<'SQL'
alter table public.babo_blocks enable row level security;
grant insert on public.babo_blocks to authenticated;
create policy own_block on public.babo_blocks for insert to authenticated with check(blocker_id=auth.uid());
SQL
"${psql[@]}" -f supabase-beta-chat-tester-guard.sql
"${psql[@]}" -f supabase-beta-call-rehearsal.sql
"${psql[@]}" -f tests/beta-call-rehearsal-integration.sql | tee "$qa/rehearsal.log"
grep -F 'PASS:' "$qa/rehearsal.log"
# The vanilla service has no pg_cron. Execute the exact candidate SQL except
# the scheduler-registration footer; the existing integration calls expiration.
grep -Fq -- '-- Internal cleanup even when both browsers disappear.' supabase-beta-rtc-private.sql
sed '/^-- Internal cleanup even when both browsers disappear\./,$d' supabase-beta-rtc-private.sql > "$qa/rtc.sql"
"${psql[@]}" -f "$qa/rtc.sql"
"${psql[@]}" -f tests/beta-rtc-integration.sql | tee "$qa/rtc.log"
grep -F 'PASS:' "$qa/rtc.log"
"${psql[@]}" -c 'update beta_internal.rtc_release set enabled=true'
"${psql[@]}" -f supabase-beta-rtc-meter.sql
"${psql[@]}" -f tests/beta-rtc-meter-integration.sql | tee "$qa/meter.log"
grep -F 'PASS:' "$qa/meter.log"
"${psql[@]}" -c 'update beta_internal.rtc_meter_release set enabled=true'
"${psql[@]}" -f supabase-beta-rtc-hardware.sql
"${psql[@]}" -f tests/beta-rtc-hardware-integration.sql | tee "$qa/hardware.log"
grep -F 'PASS:' "$qa/hardware.log"
"${psql[@]}" -c 'update beta_internal.rtc_hardware_release set enabled=true'
"${psql[@]}" -f supabase-beta-rtc-device-pair.sql
"${psql[@]}" -f tests/beta-rtc-device-pair-integration.sql | tee "$qa/pair.log"
grep -F 'PASS:' "$qa/pair.log"
"${psql[@]}" -f relay/beta-rtc-relay-hold.sql
[[ "$("${psql[@]}" -c 'select count(*) from auth.sessions')" == 0 ]]
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.rtc_sessions')" == 0 ]]
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.call_sessions')" == 0 ]]
"${psql[@]}" <<'SQL'
update beta_internal.call_release set enabled=true;
update beta_internal.rtc_meter_release set enabled=true;
update beta_internal.rtc_hardware_release set enabled=true;
update beta_internal.rtc_pair_release set enabled=true;
update beta_internal.rtc_relay_release set enabled=true;
insert into auth.sessions(id,user_id,not_after,aal) values
 ('00000000-0000-4000-8000-000000009101','00000000-0000-4000-8000-000000000001',clock_timestamp()+interval '1 hour','aal1'),
 ('00000000-0000-4000-8000-000000009102','00000000-0000-4000-8000-000000000002',clock_timestamp()+interval '1 hour','aal1');
SQL
cat > "$qa/a.sql" <<'SQL'
select set_config('request.jwt.claims',json_build_object('sub','00000000-0000-4000-8000-000000000001','session_id','00000000-0000-4000-8000-000000009101','role','authenticated','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,false);
set role authenticated;
SQL
cat > "$qa/b.sql" <<'SQL'
select set_config('request.jwt.claims',json_build_object('sub','00000000-0000-4000-8000-000000000002','session_id','00000000-0000-4000-8000-000000009102','role','authenticated','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,false);
set role authenticated;
SQL
t=00000000-0000-4000-8000-000000000100
wait_true() {
  local sql="$1"
  for ((i=0;i<50;i++)); do
    if [[ "$("${psql[@]}" -c "$sql")" == t ]]; then return 0; fi
    sleep .1
  done
  echo "Expected lock contention was not observed" >&2; cat "$qa/holder.log" "$qa/contender.log" 2>/dev/null || true; exit 1
}
start_hold() {
  PGAPPNAME=qa_rtc_holder "${psql[@]}" > "$qa/holder.log" 2>&1 <<SQL &
begin;
$1
select pg_sleep(9);
commit;
SQL
  holder=$!
  wait_true "select exists(select 1 from pg_stat_activity where application_name='qa_rtc_holder' and wait_event='PgSleep')"
}
start_contender() {
  PGAPPNAME=qa_rtc_contender "${psql[@]}" > "$qa/contender.log" 2>&1 <<SQL &
\set VERBOSITY verbose
\i $qa/$1.sql
$2
SQL
  contender=$!
  wait_true "select exists(select 1 from pg_stat_activity c join pg_stat_activity h on h.pid=any(pg_blocking_pids(c.pid)) where c.application_name='qa_rtc_contender' and h.application_name='qa_rtc_holder' and c.pid<>h.pid)"
}
assert_denied() {
  wait "$holder"; holder=''
  if wait "$contender"; then echo 'Unexpected authorization' >&2; exit 1; fi
  contender=''
  grep -F "$1" "$qa/contender.log"
}

# A paid RTC invite waiting on a thread cannot reserve fictional funds after logout.
start_hold "select pg_advisory_xact_lock(hashtextextended('$t',71307));"
start_contender a "select public.beta_rtc_action('$t','request_paid');"
"${psql[@]}" -c "delete from auth.sessions where id='00000000-0000-4000-8000-000000009101'"
assert_denied '42501: Sessão RTC indisponível'
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.rtc_sessions')" == 0 && "$("${psql[@]}" -c 'select sum(available_test_coins) from beta_internal.rtc_meter_wallets')" == 600 ]]
echo 'PASS: revoked session during RTC invite wait; no call and all simulated funds preserved.'
"${psql[@]}" <<SQL
\i $qa/a.sql
do \$\$begin
 if public.beta_call_ready() or public.beta_rtc_ready() or public.beta_rtc_hardware_available() or public.beta_rtc_pair_available() then raise exception 'Revoked session ready';end if;
 begin perform public.beta_rtc_action('$t','state');raise exception 'State disclosed';exception when insufficient_privilege then null;end;
end\$\$;
SQL
"${psql[@]}" -c "insert into auth.sessions(id,user_id,not_after,aal) values ('00000000-0000-4000-8000-000000009101','00000000-0000-4000-8000-000000000001',clock_timestamp()+interval '1 hour','aal1')"
# Same guarantee for the original rehearsal (independent fictional wallet).
start_hold "select pg_advisory_xact_lock(hashtextextended('$t',71306));"
start_contender a "select public.beta_call_action('$t','request');"
"${psql[@]}" -c "delete from auth.sessions where id='00000000-0000-4000-8000-000000009101'"
assert_denied '42501: Sessão de ensaio indisponível'
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.call_sessions')" == 0 && "$("${psql[@]}" -c 'select sum(test_coins) from beta_internal.call_wallets')" == 600 ]]
echo 'PASS: session revoked during rehearsal wait; no rehearsal or debit.'
"${psql[@]}" -c "insert into auth.sessions(id,user_id,not_after,aal) values ('00000000-0000-4000-8000-000000009101','00000000-0000-4000-8000-000000000001',clock_timestamp()+interval '1 hour','aal1')"

call=$("${psql[@]}" <<SQL | tail -1
\i $qa/a.sql
select public.beta_rtc_action('$t','request')->'call'->>'id';
SQL
)
[[ "$call" =~ ^[a-f0-9-]{36}$ ]]
"${psql[@]}" <<SQL
\i $qa/b.sql
select public.beta_rtc_action('$t','accept','$call');
select public.beta_rtc_hardware_mark_ready('$t','$call','camera_pair');
SQL
"${psql[@]}" <<SQL
\i $qa/a.sql
select public.beta_rtc_hardware_mark_ready('$t','$call','camera_pair');
SQL
# No provider network or actual ICE credentials; reserve only in the fixture DB.
start_hold 'select pg_advisory_xact_lock(69402712);'
start_contender b "select public.beta_rtc_relay_reserve('$t','$call');"
"${psql[@]}" -c "delete from auth.sessions where id='00000000-0000-4000-8000-000000009102'"
assert_denied '42501: Sessão relay indisponível'
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.rtc_relay_issues')" == 0 ]]
echo 'PASS: revoked receiver during relay quota wait; no provider reservation.'

# A current short-lived session can reserve only up to its own deadline.
"${psql[@]}" -c "insert into auth.sessions(id,user_id,not_after,aal) values ('00000000-0000-4000-8000-000000009102','00000000-0000-4000-8000-000000000002',clock_timestamp()+interval '90 seconds','aal1')"
"${psql[@]}" <<SQL
\i $qa/a.sql
select public.beta_rtc_action('$t','state');
SQL
grant=$("${psql[@]}" <<SQL | tail -1
\i $qa/b.sql
select public.beta_rtc_action('$t','state');
select public.beta_rtc_relay_reserve('$t','$call')->>'expiresAt';
SQL
)
[[ "$grant" =~ ^[0-9]+$ ]]
[[ "$("${psql[@]}" -c "select $grant <= floor(extract(epoch from not_after)*1000)::bigint from auth.sessions where id='00000000-0000-4000-8000-000000009102'")" == t ]]
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.rtc_relay_issues')" == 1 ]]
echo 'PASS: valid short-lived session reserves once; grant expiry capped by actual auth session.'
"${psql[@]}" <<SQL
\i $qa/a.sql
select public.beta_rtc_action('$t','end','$call');
SQL

# The RTC row itself can be locked by cleanup. Read the clock only after
# acquisition: an invitation whose deadline passed must become expired.
newcall=$("${psql[@]}" <<SQL | tail -1
\i $qa/a.sql
select public.beta_rtc_action('$t','request')->'call'->>'id';
SQL
)
[[ "$newcall" =~ ^[a-f0-9-]{36}$ ]]
# The RPC chooses the latest requested_at. Move the ended fixture further
# into the past too, so the aged pending invitation remains the latest row.
"${psql[@]}" <<SQL
update beta_internal.rtc_sessions set requested_at=clock_timestamp()-interval '250 seconds' where id='$call';
update beta_internal.rtc_sessions set requested_at=clock_timestamp()-interval '174 seconds' where id='$newcall';
SQL
[[ "$("${psql[@]}" -c "select id from beta_internal.rtc_sessions where thread_id='$t' order by requested_at desc,id desc limit 1")" == "$newcall" ]]
start_hold "select id from beta_internal.rtc_sessions where id='$newcall' for update;"
start_contender b "select public.beta_rtc_action('$t','state')->'call'->>'state';"
wait "$holder"; holder=''
wait "$contender"; contender=''
grep -x 'expired' "$qa/contender.log"
[[ "$("${psql[@]}" -c "select state from beta_internal.rtc_sessions where id='$newcall'")" == expired ]]
echo 'PASS: invitation deadline crossed during RTC row lock; state becomes expired.'
