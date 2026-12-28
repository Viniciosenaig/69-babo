#!/usr/bin/env bash
set -euo pipefail
[[ "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == babo_events_qa && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" == qa-events-disposable-only ]]
psql=(psql -X -v ON_ERROR_STOP=1 -qAt)
qa=$(mktemp -d)
holder=''; contender=''
trap 'test -z "$holder" || kill "$holder" 2>/dev/null || true; test -z "$contender" || kill "$contender" 2>/dev/null || true; rm -rf "$qa"' EXIT
# Exact synthetic role/schema fixture used by the existing event database suite.
node --input-type=module -e 'import {readFileSync} from "node:fs";const s=readFileSync("tests/aurora-events-db.test.mjs","utf8");const a=s.match(/const fixture=`([\s\S]*?)`;/);if(!a)throw Error("fixture missing");process.stdout.write(a[1])' > "$qa/fixture.sql"
"${psql[@]}" -f "$qa/fixture.sql"
a=00000000-0000-4000-8000-000000000001
b=00000000-0000-4000-8000-000000000002
m=00000000-0000-4000-8000-000000000003
sa=00000000-0000-4000-8000-000000019101
sb=00000000-0000-4000-8000-000000019102
sm=00000000-0000-4000-8000-000000019103
fm=00000000-0000-4000-8000-000000019104
o1=00000000-0000-4000-8000-000000020001
o2=00000000-0000-4000-8000-000000020002
req=00000000-0000-4000-8000-000000020010
reqtime=00000000-0000-4000-8000-000000020011
"${psql[@]}" <<SQL
insert into auth.users(id,email,email_confirmed_at) values ('$a','buyer@example.test',now()),('$b','viewer@example.test',now()),('$m','moderator@example.test',now());
insert into beta_internal.invites values ('buyer@example.test',true,false),('viewer@example.test',true,false),('moderator@example.test',true,true);
insert into auth.mfa_factors values ('$fm','$m','verified');
insert into auth.sessions values ('$sa','$a','aal1',null,now()+interval '1 hour'),('$sb','$b','aal1',null,now()+interval '1 hour'),('$sm','$m','aal2','$fm',now()+interval '1 hour');
begin;
set local babo.monetizacao_beta_target = 'qbqwppcpihcunmdbcodv';
\i supabase-beta-monetizacao.sql
\i supabase-beta-aurora-events.sql
\i supabase-beta-aurora-events-hardening.sql
\i supabase-beta-aurora-events-session-guard.sql
commit;
SQL
claims() { printf "select set_config('request.jwt.claims','{\"sub\":\"%s\",\"session_id\":\"%s\",\"role\":\"authenticated\",\"aal\":\"%s\"}',false);\nset role authenticated;\n" "$1" "$2" "$3" > "$qa/$4.sql"; }
claims "$a" "$sa" aal1 buyer
claims "$b" "$sb" aal1 viewer
claims "$m" "$sm" aal2 admin
claims "$a" "$sb" aal1 wrong
cat > "$qa/service.sql" <<'SQL'
select set_config('request.jwt.claims','{"role":"service_role"}',false);
set role service_role;
SQL
client() { "${psql[@]}" <<SQL | tail -1
\i $qa/$1.sql
select $2;
SQL
}
if client admin "public.beta_aurora_events()" >"$qa/closed.log" 2>&1; then echo 'Gate opened by migration' >&2;exit 1;fi
[[ "$("${psql[@]}" -c "select enabled from monetizacao_beta.event_release")" == f ]]
[[ "$("${psql[@]}" -c "select enabled from monetizacao_beta.mon_release")" == f ]]
echo 'PASS: incremental migration leaves both closed fixture switches closed'
# Gates opened only on the disposable test service; all orders and receipts are fictitious.
"${psql[@]}" -c 'update monetizacao_beta.mon_release set enabled=true; update monetizacao_beta.event_release set enabled=true'
c1=$(client buyer "public.beta_mon_create('ads-week','$o1','Marca ficticia A')->>'id'")
c2=$(client buyer "public.beta_mon_create('ads-week','$o2','Marca ficticia B')->>'id'")
[[ "$c1" =~ ^[a-f0-9-]{36}$ && "$c2" =~ ^[a-f0-9-]{36}$ && "$c1" != "$c2" ]]
client service "public.beta_mon_confirm_simulated('$c1','QA-EVENT000001',9990,'$m','$sm')->>'status'"
client service "public.beta_mon_confirm_simulated('$c2','QA-EVENT000002',9990,'$m','$sm')->>'status'"
[[ "$(client admin "public.beta_mon_admin_decide('$c1','approve_campaign')->>'status'")" == active ]]
[[ "$(client admin "public.beta_mon_admin_decide('$c2','approve_campaign')->>'status'")" == active ]]
start=$("${psql[@]}" -c "select clock_timestamp()+interval '1 hour'")
schedule="public.beta_aurora_events('schedule','$c1','Evento QA','$start',null,'$req')"
count_events(){ [[ "$("${psql[@]}" -c 'select count(*) from monetizacao_beta.events')" == "$1" ]]; }
restore_admin() { "${psql[@]}" -c "insert into auth.sessions values ('$sm','$m','aal2','$fm',clock_timestamp()+interval '1 hour')"; }
wait_true(){
 for ((i=0;i<60;i++));do
  if [[ "$("${psql[@]}" -c "$1")" == t ]];then return 0;fi
  sleep .1
 done
 echo 'Expected contention not observed' >&2;cat "$qa/holder.log" "$qa/contender.log" 2>/dev/null || true;exit 1
}
hold(){
 PGAPPNAME=qa_events_holder "${psql[@]}" >"$qa/holder.log" 2>&1 <<SQL &
begin;
$1
select pg_sleep(9);
commit;
SQL
 holder=$!
 wait_true "select exists(select 1 from pg_stat_activity where application_name='qa_events_holder' and wait_event='PgSleep')"
}
contend(){
 PGAPPNAME=qa_events_contender "${psql[@]}" >"$qa/contender.log" 2>&1 <<SQL &
\set VERBOSITY verbose
\i $qa/$1.sql
select $2;
SQL
 contender=$!
 wait_true "select exists(select 1 from pg_stat_activity c join pg_stat_activity h on h.pid=any(pg_blocking_pids(c.pid)) where c.application_name='qa_events_contender' and h.application_name='qa_events_holder' and c.pid<>h.pid)"
}
deny(){
 wait "$holder";holder=''
 if wait "$contender";then echo 'Unexpected event action' >&2;cat "$qa/contender.log";exit 1;fi
 contender=''
 grep -F "$1" "$qa/contender.log"
}
hold "select singleton from monetizacao_beta.event_release for update;"
contend viewer "public.beta_aurora_events()"
"${psql[@]}" -c "delete from auth.sessions where id='$sb'"
deny '42501: Sessão de eventos indisponível'
"${psql[@]}" -c "insert into auth.sessions values ('$sb','$b','aal1',null,clock_timestamp()+interval '1 hour')"
echo 'PASS: member session revoked during release-lock wait, list denied'
hold "select id from monetizacao_beta.mon_orders where id='$c1' for update;"
contend admin "$schedule"
"${psql[@]}" -c "delete from auth.sessions where id='$sm'"
deny '42501: Administração de eventos indisponível'
count_events 0
restore_admin
echo 'PASS: admin session revoked during campaign lock, no event'
hold "select id from monetizacao_beta.mon_orders where id='$c1' for update;"
contend admin "$schedule"
"${psql[@]}" -c "update auth.mfa_factors set status='unverified' where id='$fm'"
deny '42501: Administração de eventos indisponível'
count_events 0
"${psql[@]}" -c "update auth.mfa_factors set status='verified' where id='$fm'"
echo 'PASS: verified MFA removed while waiting, no event'
hold "select id from monetizacao_beta.mon_orders where id='$c1' for update;"
contend admin "$schedule"
"${psql[@]}" -c "update beta_internal.invites set moderator=false where email='moderator@example.test'"
deny '42501: Administração de eventos indisponível'
count_events 0
"${psql[@]}" -c "update beta_internal.invites set moderator=true where email='moderator@example.test'"
echo 'PASS: administrative permission removed during campaign lock, no event'

hold "select pg_advisory_xact_lock(hashtextextended('$req',690028));"
"${psql[@]}" -c "update auth.sessions set not_after=clock_timestamp()+interval '4 seconds' where id='$sm'"
contend admin "$schedule"
deny '42501: Administração de eventos indisponível'
count_events 0
"${psql[@]}" -c "update auth.sessions set not_after=clock_timestamp()+interval '1 hour' where id='$sm'"
echo 'PASS: natural expiration during request lock, no event'
hold "select id from monetizacao_beta.mon_orders where id='$c1' for update;"
soon=$("${psql[@]}" -c "select clock_timestamp()+interval '5 minutes 3 seconds'")
contend admin "public.beta_aurora_events('schedule','$c1','QA Too Soon','$soon',null,'$reqtime')"
deny '22023: Evento fora do período da campanha'
count_events 0
echo 'PASS: real clock after waiting enforces five-minute lead time'
# Two independent requests reuse the same request UUID on different campaigns.
# Hold actual first schedule until transaction commit; second must resolve
# the UUID conflict via the application contract, not duplicate insertion.
hold "\i $qa/admin.sql
select $schedule;"
contend admin "public.beta_aurora_events('schedule','$c2','Evento QA','$start',null,'$req')"
deny '22023: Requisição conflitante'
count_events 1
e=$("${psql[@]}" -c 'select id from monetizacao_beta.events')
[[ "$(client admin "$schedule->>'id'")" == "$e" ]]
[[ "$(client admin "public.beta_aurora_events('lookup',null,null,null,null,'$req')->>'id'")" == "$e" ]]
[[ "$(client viewer "jsonb_array_length(public.beta_aurora_events()->'events')")" == 1 ]]
echo 'PASS: cross-campaign UUID contention yields one event; valid replay and lookup preserved'
hold "select id from monetizacao_beta.events where id='$e' for update;"
contend admin "public.beta_aurora_events('cancel',null,null,null,'$e')"
"${psql[@]}" -c "update auth.mfa_factors set status='unverified' where id='$fm'"
deny '42501: Administração de eventos indisponível'
[[ "$("${psql[@]}" -c 'select count(*) from monetizacao_beta.events where cancelled_at is not null')" == 0 ]]
"${psql[@]}" -c "update auth.mfa_factors set status='verified' where id='$fm'"
[[ "$(client admin "public.beta_aurora_events('cancel',null,null,null,'$e')->>'id'")" == "$e" ]]
[[ "$(client admin "public.beta_aurora_events('lookup',null,null,null,null,'$req')->>'cancelled'")" == true ]]
[[ "$(client viewer "jsonb_array_length(public.beta_aurora_events()->'events')")" == 0 ]]
count_events 1
[[ "$("${psql[@]}" -c 'select count(*) from monetizacao_beta.mon_orders')" == 2 ]]
[[ "$("${psql[@]}" -c 'select count(*) from monetizacao_beta.mon_audit')" == 6 ]]
echo 'PASS: cancel revalidates MFA after event lock; valid cancel preserves history and unrelated ledger'
