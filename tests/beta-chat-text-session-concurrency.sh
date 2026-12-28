#!/usr/bin/env bash
set -euo pipefail
[[ "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == babo_chat_text_qa && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" == qa-chat-text-disposable-only ]]
psql=(psql -X -v ON_ERROR_STOP=1 -qAt)
qa=$(mktemp -d)
holder=''; contender=''
trap 'test -z "$holder" || kill "$holder" 2>/dev/null || true; test -z "$contender" || kill "$contender" 2>/dev/null || true; rm -rf "$qa"' EXIT
"${psql[@]}" -f tests/beta-chat-media-session-fixture.sql
"${psql[@]}" -f supabase-beta-chat-tester-guard.sql
"${psql[@]}" -f tests/beta-chat-text-schema-fixture.sql
"${psql[@]}" -f supabase-beta-chat-text-session-guard.sql
"${psql[@]}" -c 'update beta_internal.chat_release set enabled=false'
"${psql[@]}" -f tests/beta-chat-tester-guard-integration.sql | tee "$qa/base.log"
grep -F 'PASS:' "$qa/base.log"
[[ "$("${psql[@]}" -c 'select count(*) from public.beta_chat_threads')" == 0 ]]
[[ "$("${psql[@]}" -c 'select count(*) from auth.sessions')" == 0 ]]
"${psql[@]}" -c 'update beta_internal.chat_release set enabled=true'
a=00000000-0000-4000-8000-000000000001
b=00000000-0000-4000-8000-000000000002
c=00000000-0000-4000-8000-000000000003
sa=00000000-0000-4000-8000-000000019101
sb=00000000-0000-4000-8000-000000019102
sc=00000000-0000-4000-8000-000000019103
session() { "${psql[@]}" -c "insert into auth.sessions(id,user_id,not_after,aal) values ('$1','$2',clock_timestamp()+interval '1 hour','aal1')"; }
session "$sa" "$a"
session "$sb" "$b"
session "$sc" "$c"
claims() { printf "select set_config('request.jwt.claims','{\"sub\":\"%s\",\"session_id\":\"%s\",\"role\":\"authenticated\"}',false);\nset role authenticated;\n" "$1" "$2" > "$qa/$3.sql"; }
claims "$a" "$sa" a
claims "$b" "$sb" b
claims "$c" "$sc" c
claims "$a" "$sb" wrong
claims "$a" "not-a-uuid" malformed
claims "$a" "" missing
client() { "${psql[@]}" <<SQL | tail -1
\i $qa/$1.sql
select $2;
SQL
}
wait_true() {
 local sql="$1"
 for ((i=0;i<60;i++)); do
  if [[ "$("${psql[@]}" -c "$sql")" == t ]]; then return 0; fi
  sleep .1
 done
 echo 'Expected contention not observed' >&2; cat "$qa/holder.log" "$qa/contender.log" 2>/dev/null || true; exit 1
}
hold() {
 PGAPPNAME=qa_text_holder "${psql[@]}" > "$qa/holder.log" 2>&1 <<SQL &
begin;
$1
select pg_sleep(9);
commit;
SQL
 holder=$!
 wait_true "select exists(select 1 from pg_stat_activity where application_name='qa_text_holder' and wait_event='PgSleep')"
}
contend() {
 PGAPPNAME=qa_text_contender "${psql[@]}" > "$qa/contender.log" 2>&1 <<SQL &
\set VERBOSITY verbose
\i $qa/$1.sql
select $2;
SQL
 contender=$!
 wait_true "select exists(select 1 from pg_stat_activity c join pg_stat_activity h on h.pid=any(pg_blocking_pids(c.pid)) where c.application_name='qa_text_contender' and h.application_name='qa_text_holder' and c.pid<>h.pid)"
}
deny() {
 wait "$holder"; holder=''
 if wait "$contender"; then echo 'Unexpected access' >&2; cat "$qa/contender.log"; exit 1; fi
 contender=''
 grep -F "$1" "$qa/contender.log"
}
count_admin() { [[ "$("${psql[@]}" -c "select count(*) from public.$1")" == "$2" ]]; }
for who in wrong malformed missing c; do
 [[ "$(client "$who" 'public.beta_chat_ready()')" == f ]]
 if client "$who" "public.beta_chat_request('$b')" >"$qa/denied.log" 2>&1; then echo 'Bad session admitted' >&2; exit 1;fi
done
echo 'PASS: missing/malformed/wrong session and unapproved third account denied'
hold "select pg_advisory_xact_lock(hashtextextended('$a',71201));"
contend a "public.beta_chat_request('$b')"
"${psql[@]}" -c "delete from auth.sessions where id='$sa'"
deny '42501: Sessão de chat indisponível'
count_admin beta_chat_threads 0
session "$sa" "$a"
echo 'PASS: session revoked during requester lock; no thread created'
hold "select pg_advisory_xact_lock(hashtextextended('$a:$b',71209));"
contend b "public.beta_chat_request('$a')"
"${psql[@]}" -c "update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='$sb'"
deny '42501: Sessão de chat indisponível'
count_admin beta_chat_threads 0
"${psql[@]}" -c "update auth.sessions set not_after=clock_timestamp()+interval '1 hour' where id='$sb'"
echo 'PASS: opposite-pair request expired during shared pair lock; no thread'
t=$(client a "public.beta_chat_request('$b')")
[[ "$t" =~ ^[a-f0-9-]{36}$ && "$(client b "public.beta_chat_request('$a')")" == "$t" ]]
count_admin beta_chat_threads 1
hold "select id from public.beta_chat_threads where id='$t' for update;"
contend b "public.beta_chat_decide('$t',true)"
"${psql[@]}" -c "delete from auth.sessions where id='$sb'"
deny '42501: Chat indisponível'
[[ "$("${psql[@]}" -c "select state from public.beta_chat_threads where id='$t'")" == pending ]]
session "$sb" "$b"
echo 'PASS: recipient revoked while waiting for thread; consent remains pending'
client b "public.beta_chat_decide('$t',true)"
m=$(client a "public.beta_chat_send('$t','Synthetic QA message')")
[[ "$m" =~ ^[a-f0-9-]{36}$ ]]
reply=$(client b "public.beta_chat_send('$t','Synthetic QA reply','$m')")
[[ "$reply" =~ ^[a-f0-9-]{36}$ ]]
count_admin beta_chat_messages 2
[[ "$(client a '(select count(*) from public.beta_chat_messages)')" == 2 ]]
[[ "$(client b '(select count(*) from public.beta_chat_messages)')" == 2 ]]
hold "select pg_advisory_xact_lock(hashtextextended('$a',71202));"
contend a "public.beta_chat_send('$t','Must not commit after logout')"
"${psql[@]}" -c "delete from auth.sessions where id='$sa'"
deny '42501: Sessão de chat indisponível'
count_admin beta_chat_messages 2
[[ "$(client a 'public.beta_chat_ready()')" == f ]]
[[ "$(client a '(select count(*) from public.beta_chat_threads)')" == 0 ]]
[[ "$(client a '(select count(*) from public.beta_chat_messages)')" == 0 ]]
[[ "$(client b '(select count(*) from public.beta_chat_messages)')" == 2 ]]
session "$sa" "$a"
echo 'PASS: logout while send waits; no message, revoked RLS hides threads and messages'
hold "select pg_advisory_xact_lock(hashtextextended('$a',71202));"
contend a "public.beta_chat_send('$t','Must not commit after block')"
"${psql[@]}" <<SQL
\i $qa/b.sql
insert into public.babo_blocks(blocked_id) values('$a');
SQL
deny '42501: Chat indisponível'
count_admin beta_chat_messages 2
[[ "$(client a '(select count(*) from public.beta_chat_messages)')" == 0 ]]
[[ "$(client b '(select count(*) from public.beta_chat_messages)')" == 0 ]]
"${psql[@]}" -c "delete from public.babo_blocks where blocker_id='$b' and blocked_id='$a'"
echo 'PASS: block during send contention; neither side reads the chat and no message commits'
hold "select pg_advisory_xact_lock(hashtextextended('$b',71202));"
# The session is initially valid and naturally expires before release of the lock.
"${psql[@]}" -c "update auth.sessions set not_after=clock_timestamp()+interval '4 seconds' where id='$sb'"
contend b "public.beta_chat_send('$t','Must not commit after expiry')"
deny '42501: Sessão de chat indisponível'
count_admin beta_chat_messages 2
[[ "$(client b 'public.beta_chat_ready()')" == f ]]
[[ "$(client b '(select count(*) from public.beta_chat_threads)')" == 0 ]]
[[ "$(client b '(select count(*) from public.beta_chat_messages)')" == 0 ]]
"${psql[@]}" -c "update auth.sessions set not_after=clock_timestamp()+interval '1 hour' where id='$sb'"
echo 'PASS: natural expiration while sending; no message or subsequent RLS read'
[[ "$(client a '(select count(*) from public.beta_chat_messages)')" == 2 ]]
[[ "$(client b '(select count(*) from public.beta_chat_messages)')" == 2 ]]
# Cross-module smoke tests: the stricter shared chat gate must preserve approved
# media and RTC operations with real synthetic session IDs.
"${psql[@]}" -f supabase-beta-chat-media.sql
"${psql[@]}" -f tests/beta-chat-media-integration.sql | tee "$qa/media.log"
grep -F 'PASS:' "$qa/media.log"
"${psql[@]}" -c 'update beta_internal.chat_media_release set enabled=true'
"${psql[@]}" -f tests/beta-chat-audio-sample-integration.sql | tee "$qa/audio.log"
grep -F 'PASS:' "$qa/audio.log"
"${psql[@]}" -f supabase-beta-call-rehearsal.sql
"${psql[@]}" -f tests/beta-call-rehearsal-integration.sql | tee "$qa/call.log"
grep -F 'PASS:' "$qa/call.log"
# Vanilla PostgreSQL service lacks pg_cron; the integration tests exercise expiry.
grep -Fq -- '-- Internal cleanup even when both browsers disappear.' supabase-beta-rtc-private.sql
sed '/^-- Internal cleanup even when both browsers disappear\./,$d' supabase-beta-rtc-private.sql > "$qa/rtc.sql"
"${psql[@]}" -f "$qa/rtc.sql"
"${psql[@]}" -f tests/beta-rtc-integration.sql | tee "$qa/rtc.log"
grep -F 'PASS:' "$qa/rtc.log"
"${psql[@]}" -c 'update beta_internal.rtc_release set enabled=true'
"${psql[@]}" -f supabase-beta-rtc-meter.sql
"${psql[@]}" -f tests/beta-rtc-meter-integration.sql | tee "$qa/meter.log"
grep -F 'PASS:' "$qa/meter.log"
