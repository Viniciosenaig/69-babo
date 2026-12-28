#!/usr/bin/env bash
set -euo pipefail
[[ "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == babo_gift_qa && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" == qa-gift-disposable-only ]]
psql=(psql -X -v ON_ERROR_STOP=1 -qAt)
qa=$(mktemp -d)
holder=''; contender=''
trap 'test -z "$holder" || kill "$holder" 2>/dev/null || true; test -z "$contender" || kill "$contender" 2>/dev/null || true; rm -rf "$qa"' EXIT
"${psql[@]}" -f tests/beta-gift-session-fixture.sql
"${psql[@]}" -f supabase-beta-live-gift-lab.sql
"${psql[@]}" -f tests/beta-live-gift-lab-integration.sql | tee "$qa/integration.log"
grep -F 'PASS: two QA identities' "$qa/integration.log"
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.live_gift_lab_rooms')" == 0 ]]
[[ "$("${psql[@]}" -c 'select count(*) from auth.sessions')" == 0 ]]
# The tests below exclusively change synthetic local sessions and room data.
"${psql[@]}" <<'SQL'
update beta_internal.invites set active=true;
insert into beta_internal.live_gift_lab_testers select id from auth.users;
update beta_internal.live_gift_lab_release set enabled=true;
insert into auth.sessions(id,user_id,not_after,aal) values
 ('00000000-0000-4000-8000-000000009101','00000000-0000-4000-8000-000000000001',clock_timestamp()+interval '1 hour','aal1'),
 ('00000000-0000-4000-8000-000000009102','00000000-0000-4000-8000-000000000002',clock_timestamp()+interval '1 hour','aal1');
SQL
cat > "$qa/host.sql" <<'SQL'
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000009101","role":"authenticated"}',false);
set role authenticated;
SQL
cat > "$qa/guest.sql" <<'SQL'
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000009102","role":"authenticated"}',false);
set role authenticated;
SQL
wait_true() {
  local sql="$1"
  for ((i=0;i<50;i++)); do
    if [[ "$("${psql[@]}" -c "$sql")" == t ]]; then return 0; fi
    sleep .1
  done
  echo "Contention was not observed" >&2
  return 1
}
start_hold() {
  PGAPPNAME=qa_gift_holder "${psql[@]}" > "$qa/holder.log" 2>&1 <<SQL &
begin;
$1
select pg_sleep(9);
commit;
SQL
  holder=$!
  wait_true "select exists(select 1 from pg_stat_activity where application_name='qa_gift_holder' and wait_event='PgSleep')"
}
start_contender() {
  PGAPPNAME=qa_gift_contender "${psql[@]}" > "$qa/contender.log" 2>&1 <<SQL &
\set VERBOSITY verbose
\i $qa/$1.sql
$2
SQL
  contender=$!
  wait_true "select exists(select 1 from pg_stat_activity c join pg_stat_activity h on h.pid=any(pg_blocking_pids(c.pid)) where c.application_name='qa_gift_contender' and h.application_name='qa_gift_holder' and c.pid<>h.pid)"
}
assert_denied() {
  wait "$holder"; holder=''
  if wait "$contender"; then echo 'Unexpected authorization' >&2; exit 1; fi
  contender=''
  grep -F "$1" "$qa/contender.log"
}

# A request authenticated before waiting cannot create a room after logout.
start_hold "select pg_advisory_xact_lock(hashtextextended('00000000-0000-4000-8000-000000000001',71830));"
start_contender host "select public.beta_live_gift_lab('create',p_peer=>'qa_moderator');"
"${psql[@]}" -c "delete from auth.sessions where id='00000000-0000-4000-8000-000000009101'"
assert_denied '42501: Sessão LIVE indisponível'
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.live_gift_lab_rooms')" == 0 ]]
echo 'PASS: current host session revoked while waiting on create lock; no room created.'

# Restore only the synthetic host and establish a valid invitation.
"${psql[@]}" -c "insert into auth.sessions(id,user_id,not_after,aal) values ('00000000-0000-4000-8000-000000009101','00000000-0000-4000-8000-000000000001',clock_timestamp()+interval '1 hour','aal1')"
room=$("${psql[@]}" <<SQL | tail -1
\i $qa/host.sql
select public.beta_live_gift_lab('create',p_peer=>'qa_moderator')->>'room_id';
SQL
)
[[ "$room" =~ ^[a-f0-9-]{36}$ ]]
"${psql[@]}" <<SQL
\i $qa/guest.sql
select public.beta_live_gift_lab('accept','$room');
SQL
start_hold "select id from beta_internal.live_gift_lab_rooms where id='$room' for update;"
start_contender guest "select public.beta_live_gift_lab('send','$room',p_gift=>10,p_operation=>'00000000-0000-4000-8000-000000000610');"
"${psql[@]}" -c "delete from auth.sessions where id='00000000-0000-4000-8000-000000009102'"
assert_denied '42501: Sessão LIVE indisponível'
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.live_gift_lab_events')" == 0 ]]
echo 'PASS: guest session revoked while waiting on room lock; no gift created.'

# With a current session, the wall-clock deadline can still expire during the wait.
"${psql[@]}" <<SQL
insert into auth.sessions(id,user_id,not_after,aal) values ('00000000-0000-4000-8000-000000009102','00000000-0000-4000-8000-000000000002',clock_timestamp()+interval '1 hour','aal1');
update beta_internal.live_gift_lab_rooms set expires_at=clock_timestamp()+interval '6 seconds' where id='$room';
SQL
start_hold "select id from beta_internal.live_gift_lab_rooms where id='$room' for update;"
start_contender guest "select public.beta_live_gift_lab('send','$room',p_gift=>10,p_operation=>'00000000-0000-4000-8000-000000000611');"
assert_denied '42501: Sala indisponível'
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.live_gift_lab_events')" == 0 ]]
echo 'PASS: room deadline crossed while guest waited; no late gift created.'

# Verify normal acceptance, stable receipt and net result after restoring test deadline.
"${psql[@]}" -c "update beta_internal.live_gift_lab_rooms set expires_at=clock_timestamp()+interval '1 hour' where id='$room'"
receipt=$("${psql[@]}" <<SQL | tail -1
\i $qa/guest.sql
select public.beta_live_gift_lab('send','$room',p_gift=>10,p_operation=>'00000000-0000-4000-8000-000000000612')->>'event_id';
SQL
)
replay=$("${psql[@]}" <<SQL | tail -1
\i $qa/guest.sql
select public.beta_live_gift_lab('send','$room',p_gift=>10,p_operation=>'00000000-0000-4000-8000-000000000612')->>'event_id';
SQL
)
[[ -n "$receipt" && "$receipt" == "$replay" ]]
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.live_gift_lab_events')" == 1 ]]
"${psql[@]}" <<SQL
\i $qa/host.sql
select public.beta_live_gift_lab('end','$room');
SQL
net=$("${psql[@]}" <<SQL | tail -1
\i $qa/host.sql
select (public.beta_live_gift_lab('details','$room')->>'net_coins')::numeric=30;
SQL
)
[[ "$net" == t ]]
echo 'PASS: new valid session, idempotent receipt, exactly one gift and 30% simulated creator total.'
