#!/usr/bin/env bash
set -euo pipefail
# Deliberately refuse any server other than the job's disposable service.
[[ "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == babo_mon_qa && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" == qa-disposable-only ]]
psql=(psql -X -v ON_ERROR_STOP=1 -qAt)
qa=$(mktemp -d)
holder=''; contender=''
trap 'test -z "$holder" || kill "$holder" 2>/dev/null || true; test -z "$contender" || kill "$contender" 2>/dev/null || true; rm -rf "$qa"' EXIT
# Reuse exactly the auth/role schemas from the isolated database test.
node --input-type=module -e 'import {readFileSync} from "node:fs";const s=readFileSync("tests/beta-monetizacao-db.test.mjs","utf8");const a=s.match(/const fixture=`([\s\S]*?)`;/);if(!a)throw Error("fixture missing");process.stdout.write(a[1])' > "$qa/fixture.sql"
"${psql[@]}" -f "$qa/fixture.sql"
"${psql[@]}" <<'SQL'
insert into auth.users values ('00000000-0000-4000-8000-000000000001','buyer@example.test',now(),false,null,null);
insert into beta_internal.invites values ('buyer@example.test',true,false);
insert into auth.sessions values ('00000000-0000-4000-8000-000000009101','00000000-0000-4000-8000-000000000001','aal1',null,now()+interval '1 hour');
begin;
set local babo.monetizacao_beta_target = 'qbqwppcpihcunmdbcodv';
\i supabase-beta-monetizacao.sql
commit;
update monetizacao_beta.mon_release set enabled=true;
SQL
cat > "$qa/auth.sql" <<'SQL'
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000009101","role":"authenticated"}',false);
set role authenticated;
SQL
PGAPPNAME=babo_mon_holder "${psql[@]}" > "$qa/holder.log" 2>&1 <<SQL &
begin;
\i $qa/auth.sql
select public.beta_mon_create('ads-week','00000000-0000-4000-8000-000000000610','Marca Aurora')->>'id';
select pg_sleep(9);
commit;
SQL
holder=$!
for ((i=0;i<50;i++)); do
  if [[ "$("${psql[@]}" -c "select exists(select 1 from pg_stat_activity where application_name='babo_mon_holder' and wait_event='PgSleep')")" == t ]]; then break; fi
  sleep .1
done
[[ "$("${psql[@]}" -c "select exists(select 1 from pg_stat_activity where application_name='babo_mon_holder' and wait_event='PgSleep')")" == t ]]
PGAPPNAME=babo_mon_contender "${psql[@]}" > "$qa/contender.log" 2>&1 <<SQL &
\set VERBOSITY verbose
\i $qa/auth.sql
select public.beta_mon_create('ads-week','00000000-0000-4000-8000-000000000611','Marca Aurora');
SQL
contender=$!
blocked=false
for ((i=0;i<50;i++)); do
  if [[ "$("${psql[@]}" -c "select exists(select 1 from pg_stat_activity c join pg_stat_activity h on h.pid=any(pg_blocking_pids(c.pid)) where c.application_name='babo_mon_contender' and h.application_name='babo_mon_holder' and c.pid<>h.pid)")" == t ]]; then blocked=true; break; fi
  sleep .1
done
[[ "$blocked" == true ]]
wait "$holder"; holder=''
if wait "$contender"; then echo 'Duplicate unexpectedly accepted'; exit 1; fi
contender=''
grep -F 'BM001' "$qa/contender.log"
[[ "$("${psql[@]}" -c 'select count(*) from monetizacao_beta.mon_orders')" == 1 ]]
[[ "$("${psql[@]}" -c "select count(*) from monetizacao_beta.mon_audit where action='create'")" == 1 ]]
original=$("${psql[@]}" -c 'select id from monetizacao_beta.mon_orders')
replay=$("${psql[@]}" <<SQL | tail -1
\i $qa/auth.sql
select public.beta_mon_create('ads-week','00000000-0000-4000-8000-000000000610','Marca Aurora')->>'id';
SQL
)
[[ "$replay" == "$original" ]]
echo 'PASS: separate PostgreSQL sessions contended; a distinct UUID was rejected, one order and one audit remained, original UUID replayed exactly.'

# Race: new request passes initial authorization, waits on the purchaser
# lock, then the session is revoked before the lock is released.
PGAPPNAME=babo_mon_revoke_holder "${psql[@]}" > "$qa/holder.log" 2>&1 <<'SQL' &
begin;
select pg_advisory_xact_lock(hashtextextended('00000000-0000-4000-8000-000000000001',690027));
select pg_sleep(9);
commit;
SQL
holder=$!
for ((i=0;i<50;i++)); do
  if [[ "$("${psql[@]}" -c "select exists(select 1 from pg_stat_activity where application_name='babo_mon_revoke_holder' and wait_event='PgSleep')")" == t ]]; then break; fi
  sleep .1
done
[[ "$("${psql[@]}" -c "select exists(select 1 from pg_stat_activity where application_name='babo_mon_revoke_holder' and wait_event='PgSleep')")" == t ]]
PGAPPNAME=babo_mon_revoked "${psql[@]}" > "$qa/contender.log" 2>&1 <<SQL &
\set VERBOSITY verbose
\i $qa/auth.sql
select public.beta_mon_create('ads-month','00000000-0000-4000-8000-000000000612','Marca Independente');
SQL
contender=$!
blocked=false
for ((i=0;i<50;i++)); do
  if [[ "$("${psql[@]}" -c "select exists(select 1 from pg_stat_activity c join pg_stat_activity h on h.pid=any(pg_blocking_pids(c.pid)) where c.application_name='babo_mon_revoked' and h.application_name='babo_mon_revoke_holder' and c.pid<>h.pid)")" == t ]]; then blocked=true; break; fi
  sleep .1
done
[[ "$blocked" == true ]]
"${psql[@]}" -c "delete from auth.sessions where id='00000000-0000-4000-8000-000000009101'"
wait "$holder"; holder=''
if wait "$contender"; then echo 'Revoked session unexpectedly accepted'; exit 1; fi
contender=''
grep -F '42501: Sessão Beta indisponível' "$qa/contender.log"
[[ "$("${psql[@]}" -c 'select count(*) from monetizacao_beta.mon_orders')" == 1 ]]
[[ "$("${psql[@]}" -c "select count(*) from monetizacao_beta.mon_audit where action='create'")" == 1 ]]
echo 'PASS: session revoked while a validated request waited on another PostgreSQL PID; no order or audit was created.'
