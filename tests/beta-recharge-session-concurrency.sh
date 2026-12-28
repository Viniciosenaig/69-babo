#!/usr/bin/env bash
set -euo pipefail
[[ "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == babo_recharge_qa && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" == qa-recharge-disposable-only ]]
psql=(psql -X -v ON_ERROR_STOP=1 -qAt)
qa=$(mktemp -d)
holder=''; contender=''
trap 'test -z "$holder" || kill "$holder" 2>/dev/null || true; test -z "$contender" || kill "$contender" 2>/dev/null || true; rm -rf "$qa"' EXIT
"${psql[@]}" -f tests/beta-recharge-session-fixture.sql
for migration in recharge-lab recharge-adverse checkout-reservation recharge-transport recharge-client-status; do
  "${psql[@]}" -f "supabase-beta-$migration.sql"
done
for suite in recharge-lab recharge-adverse checkout-reservation recharge-transport recharge-client-status; do
  "${psql[@]}" -f "tests/beta-$suite-integration.sql" | tee "$qa/$suite.log"
  grep -F 'PASS:' "$qa/$suite.log"
done
"${psql[@]}" -f tests/beta-orders-reserve-schema-fixture.sql
"${psql[@]}" -f supabase-beta-orders-session-guard.sql
"${psql[@]}" <<'SQL'
update beta_internal.recharge_lab_release set enabled=true,collector_id='555555',orders_application_id='123456';
update beta_internal.invites set active=true;
insert into beta_internal.recharge_lab_testers select id from auth.users;
do $$begin
 if has_function_privilege('authenticated','public.babo_beta_orders_reserve(uuid,uuid,uuid,int,int,text,text,boolean)','EXECUTE')
 or has_function_privilege('anon','beta_internal.recharge_orders_reserve(uuid,uuid,uuid,int,int,text,text,boolean)','EXECUTE')
 or has_function_privilege('service_role','beta_internal.recharge_lab_approval_guard()','EXECUTE')
 or has_function_privilege('authenticated','beta_internal.recharge_lab_approval_guard()','EXECUTE')
 or has_table_privilege('service_role','beta_internal.recharge_lab_credits','SELECT')
 or has_table_privilege('service_role','beta_internal.recharge_lab_credits','INSERT')
 then raise exception 'Orders grant widened';end if;
end$$;
SQL
a=00000000-0000-4000-8000-000000000001
b=00000000-0000-4000-8000-000000000002
sa=00000000-0000-4000-8000-000000001001
sb=00000000-0000-4000-8000-000000001002
opa=00000000-0000-4000-8000-000000002001
opb=00000000-0000-4000-8000-000000002002
session() { "${psql[@]}" -c "insert into auth.sessions(id,user_id,not_after,aal) values ('$1','$2',clock_timestamp()+interval '1 hour','aal1')"; }
session "$sa" "$a"
session "$sb" "$b"
cat > "$qa/server.sql" <<'SQL'
select set_config('request.jwt.claims','{"role":"service_role"}',false);
set role service_role;
SQL
legacy="public.babo_beta_recharge_reserve('$a','$sa','$opa',100,599,'555555',true)"
orders="public.babo_beta_orders_reserve('$b','$sb','$opb',180,864,'555555','123456',true)"
wait_true() {
 local sql="$1"
 for ((i=0;i<60;i++)); do
  if [[ "$("${psql[@]}" -c "$sql")" == t ]]; then return 0; fi
  sleep .1
 done
 echo 'Expected contention not observed' >&2; cat "$qa/holder.log" "$qa/contender.log" 2>/dev/null || true; exit 1
}
hold() {
 PGAPPNAME=qa_recharge_holder "${psql[@]}" > "$qa/holder.log" 2>&1 <<SQL &
begin;
$1
select pg_sleep(9);
commit;
SQL
 holder=$!
 wait_true "select exists(select 1 from pg_stat_activity where application_name='qa_recharge_holder' and wait_event='PgSleep')"
}
contend() {
 PGAPPNAME=qa_recharge_contender "${psql[@]}" > "$qa/contender.log" 2>&1 <<SQL &
\set VERBOSITY verbose
\i $qa/server.sql
select $1;
SQL
 contender=$!
 wait_true "select exists(select 1 from pg_stat_activity c join pg_stat_activity h on h.pid=any(pg_blocking_pids(c.pid)) where c.application_name='qa_recharge_contender' and h.application_name='qa_recharge_holder' and c.pid<>h.pid)"
}
deny() {
 wait "$holder"; holder=''
 if wait "$contender"; then echo 'Unexpected reservation or disclosure' >&2; cat "$qa/contender.log"; exit 1; fi
 contender=''
 grep -F "$1" "$qa/contender.log"
}
server() { "${psql[@]}" <<SQL | tail -1
\i $qa/server.sql
select $1;
SQL
}
count_rows() {
 [[ "$("${psql[@]}" -c 'select count(*) from beta_internal.recharge_lab_orders')" == "$1" ]]
 [[ "$("${psql[@]}" -c 'select count(*) from beta_internal.recharge_lab_checkouts')" == "$1" ]]
}
hold "select pg_advisory_xact_lock(hashtextextended('$a',73800));"
contend "$legacy"
"${psql[@]}" -c "delete from auth.sessions where id='$sa'"
deny '55000: Checkout lab unavailable'
count_rows 0
session "$sa" "$a"
echo 'PASS: legacy session revoked during buyer lock; no order or checkout'
hold "select pg_advisory_xact_lock(hashtextextended('$a',73800));"
contend "$legacy"
"${psql[@]}" -c "update beta_internal.invites set active=false where email='qa-author@example.test'"
deny '55000: Recharge lab unavailable'
count_rows 0
"${psql[@]}" -c "update beta_internal.invites set active=true where email='qa-author@example.test'"
echo 'PASS: invite revoked during buyer lock; no order or checkout'
oa=$(server "$legacy->>'orderId'")
ra=$("${psql[@]}" -c "select reservation_id from beta_internal.recharge_lab_checkouts where order_id='$oa'")
[[ "$(server "public.babo_beta_recharge_finish('$oa','$ra','555555','555555-fixture-0001')->>'state'")" == ready ]]
hold "select order_id from beta_internal.recharge_lab_checkouts where order_id='$oa' for update;"
contend "$legacy"
"${psql[@]}" -c "delete from auth.sessions where id='$sa'"
deny '55000: Checkout lab unavailable'
count_rows 1
echo 'PASS: revoked session during checkout row lock; no preference disclosure or duplicate'
session "$sa" "$a"
[[ "$(server "$legacy->>'preferenceId'")" == 555555-fixture-0001 ]]
"${psql[@]}" -c "delete from auth.sessions where id='$sa'"
for i in 1 2; do
 [[ "$(server "public.babo_beta_recharge_receive('$oa','111111','555555','BRL',599,0,'approved','accredited',false)")" == credited ]]
done
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.recharge_lab_credits')" == 1 ]]
echo 'PASS: valid checkout replay; twice-simulated settlement after logout credits once'
hold "select pg_advisory_xact_lock(hashtextextended('$b',73800));"
contend "$orders"
"${psql[@]}" -c "delete from auth.sessions where id='$sb'"
deny '55000: Closed Orders lab'
count_rows 1
session "$sb" "$b"
echo 'PASS: Orders session revoked during buyer lock; no order or checkout'
ob=$(server "$orders->>'orderId'")
[[ "$(server "$orders->>'state'")" == in_progress ]]
"${psql[@]}" -c "update beta_internal.recharge_lab_checkouts set state='ready',resolved_at=clock_timestamp(),provider_order_id='ORDTST00000000000000000000000000' where order_id='$ob'"
hold "select order_id from beta_internal.recharge_lab_checkouts where order_id='$ob' for update;"
contend "$orders"
"${psql[@]}" -c "delete from auth.sessions where id='$sb'"
deny '55000: Closed Orders lab'
count_rows 2
session "$sb" "$b"
[[ "$(server "$orders->>'providerOrderId'")" == ORDTST00000000000000000000000000 ]]
echo 'PASS: Orders revoked session cannot replay provider order; valid session can'
hold "select order_id from beta_internal.recharge_lab_checkouts where order_id='$ob' for update;"
contend "$orders"
"${psql[@]}" -c "update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='$sb'"
deny '55000: Closed Orders lab'
count_rows 2
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.recharge_lab_credits')" == 1 ]]
echo 'PASS: Orders session expired during checkout lock; no new credit or duplicate order'
