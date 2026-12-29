#!/usr/bin/env bash
set -euo pipefail
[[ "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == babo_media_qa && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" == qa-media-disposable-only ]]
psql=(psql -X -v ON_ERROR_STOP=1 -qAt)
qa=$(mktemp -d)
holder=''; contender=''
trap 'test -z "$holder" || kill "$holder" 2>/dev/null || true; test -z "$contender" || kill "$contender" 2>/dev/null || true; rm -rf "$qa"' EXIT
"${psql[@]}" -f tests/beta-chat-media-session-fixture.sql
"${psql[@]}" -f supabase-beta-chat-tester-guard.sql
"${psql[@]}" -f supabase-beta-chat-media.sql
"${psql[@]}" -f tests/beta-chat-media-integration.sql | tee "$qa/media.log"
grep -F 'PASS: accepted chat' "$qa/media.log"
"${psql[@]}" -c 'update beta_internal.chat_media_release set enabled=true'
"${psql[@]}" -f tests/beta-chat-audio-sample-integration.sql | tee "$qa/audio.log"
grep -F 'PASS: audio/wav' "$qa/audio.log"
[[ "$("${psql[@]}" -c 'select count(*) from auth.sessions')" == 0 ]]
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.chat_media_attachments')" == 0 ]]
"${psql[@]}" <<'SQL'
insert into auth.sessions(id,user_id,not_after,aal) values
 ('00000000-0000-4000-8000-000000009101','00000000-0000-4000-8000-000000000001',clock_timestamp()+interval '1 hour','aal1'),
 ('00000000-0000-4000-8000-000000009102','00000000-0000-4000-8000-000000000002',clock_timestamp()+interval '1 hour','aal1');
SQL
cat > "$qa/sender.sql" <<'SQL'
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","session_id":"00000000-0000-4000-8000-000000009101","role":"authenticated"}',false);
set role authenticated;
SQL
cat > "$qa/receiver.sql" <<'SQL'
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000009102","role":"authenticated"}',false);
set role authenticated;
SQL
t=00000000-0000-4000-8000-000000000100
wait_true() {
  local sql="$1"
  for ((i=0;i<50;i++)); do
    if [[ "$("${psql[@]}" -c "$sql")" == t ]]; then return 0; fi
    sleep .1
  done
  echo "Expected lock contention was not observed" >&2
  exit 1
}
start_hold() {
  PGAPPNAME=qa_media_holder "${psql[@]}" > "$qa/holder.log" 2>&1 <<SQL &
begin;
$1
select pg_sleep(9);
commit;
SQL
  holder=$!
  wait_true "select exists(select 1 from pg_stat_activity where application_name='qa_media_holder' and wait_event='PgSleep')"
}
start_contender() {
  PGAPPNAME=qa_media_contender "${psql[@]}" > "$qa/contender.log" 2>&1 <<SQL &
\set VERBOSITY verbose
\i $qa/$1.sql
$2
SQL
  contender=$!
  wait_true "select exists(select 1 from pg_stat_activity c join pg_stat_activity h on h.pid=any(pg_blocking_pids(c.pid)) where c.application_name='qa_media_contender' and h.application_name='qa_media_holder' and c.pid<>h.pid)"
}
assert_denied() {
  wait "$holder"; holder=''
  if wait "$contender"; then echo 'Unexpected operation' >&2; exit 1; fi
  contender=''
  grep -F "$1" "$qa/contender.log"
}
start_hold "select pg_advisory_xact_lock(hashtextextended('00000000-0000-4000-8000-000000000001',71203));"
start_contender sender "select public.beta_chat_media_prepare('$t','image/png',20);"
"${psql[@]}" -c "delete from auth.sessions where id='00000000-0000-4000-8000-000000009101'"
assert_denied '42501: Sessão de mídia indisponível'
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.chat_media_attachments')" == 0 ]]
echo 'PASS: sender logout while waiting for reservation; zero attachments.'
"${psql[@]}" -c "insert into auth.sessions(id,user_id,not_after,aal) values ('00000000-0000-4000-8000-000000009101','00000000-0000-4000-8000-000000000001',clock_timestamp()+interval '1 hour','aal1')"
"${psql[@]}" <<SQL
\i $qa/sender.sql
select set_config('qa.video',public.beta_chat_media_prepare('$t','video/mp4',24,10)::text,false);
select set_config('qa.image',public.beta_chat_media_prepare('$t','image/png',20)::text,false);
select set_config('qa.later',public.beta_chat_media_prepare('$t','audio/wav',12)::text,false);
insert into storage.objects(bucket_id,name,metadata) values
 ('beta-chat-media',current_setting('qa.video')::jsonb->>'path','{"size":24,"mimetype":"video/mp4"}'),
 ('beta-chat-media',current_setting('qa.image')::jsonb->>'path','{"size":20,"mimetype":"image/png"}'),
 ('beta-chat-media',current_setting('qa.later')::jsonb->>'path','{"size":12,"mimetype":"audio/wav"}');
select public.beta_chat_media_finish((current_setting('qa.video')::jsonb->>'id')::uuid);
select public.beta_chat_media_finish((current_setting('qa.image')::jsonb->>'id')::uuid);
SQL
video=$("${psql[@]}" -c "select id from beta_internal.chat_media_attachments where kind='video'")
later=$("${psql[@]}" -c "select id from beta_internal.chat_media_attachments where kind='audio'")
[[ "$video" =~ ^[a-f0-9-]{36}$ && "$later" =~ ^[a-f0-9-]{36}$ ]]
# A competing debit holds the receiver wallet. Revocation must be observed
# after that lock: no debit, no paid receipt.
start_hold "select user_id from beta_internal.chat_media_wallets where user_id='00000000-0000-4000-8000-000000000002' for update;"
start_contender receiver "select public.beta_chat_media_unlock('$video');"
"${psql[@]}" -c "delete from auth.sessions where id='00000000-0000-4000-8000-000000009102'"
assert_denied '42501: Sessão de mídia indisponível'
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.chat_media_unlocks')" == 0 ]]
[[ "$("${psql[@]}" -c "select test_coins from beta_internal.chat_media_wallets where user_id='00000000-0000-4000-8000-000000000002'")" == 1500 ]]
echo 'PASS: receiver logout during wallet wait; 1500 coins preserved and no receipt.'
# Even free media, known object names, list and wallet cannot be retrieved
# with the retired session, or with another account's session.
"${psql[@]}" <<SQL
\i $qa/receiver.sql
do \$\$begin
 if public.beta_chat_media_ready() or exists(select 1 from storage.objects where bucket_id='beta-chat-media') then raise exception 'Retired session still reads files';end if;
 begin perform public.beta_chat_media_list('$t');raise exception 'Retired session listed media';exception when insufficient_privilege then null;end;
 begin perform public.beta_chat_media_balance();raise exception 'Retired session read balance';exception when insufficient_privilege then null;end;
end\$\$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002","session_id":"00000000-0000-4000-8000-000000009101","role":"authenticated"}',false);
do \$\$begin
 if public.beta_chat_media_ready() or exists(select 1 from storage.objects where bucket_id='beta-chat-media') then raise exception 'Foreign session accessed files';end if;
end\$\$;
SQL
echo 'PASS: revoked and foreign sessions cannot list media, access Storage or read balance.'
# Real wall time, not transaction start, controls expiration after a blocked finalization.
"${psql[@]}" -c "update beta_internal.chat_media_attachments set created_at=clock_timestamp()-interval '14 minutes 54 seconds' where id='$later'"
start_hold "select id from beta_internal.chat_media_attachments where id='$later' for update;"
start_contender sender "select public.beta_chat_media_finish('$later');"
assert_denied '22023: Reserva expirada'
[[ "$("${psql[@]}" -c "select state from beta_internal.chat_media_attachments where id='$later'")" == reserved ]]
[[ "$("${psql[@]}" -c 'select count(*) from public.beta_chat_messages')" == 2 ]]
echo 'PASS: reservation expired during lock wait; no message created.'
"${psql[@]}" -c "insert into auth.sessions(id,user_id,not_after,aal) values ('00000000-0000-4000-8000-000000009102','00000000-0000-4000-8000-000000000002',clock_timestamp()+interval '1 hour','aal1')"
"${psql[@]}" <<SQL
\i $qa/receiver.sql
do \$\$declare a jsonb; b jsonb;begin
 a:=public.beta_chat_media_unlock('$video');
 b:=public.beta_chat_media_unlock('$video');
 if (a->>'test_coins')::int<>1400 or (b->>'test_coins')::int<>1400 or not (b->>'duplicate')::boolean then raise exception 'Receipt not idempotent';end if;
 if (select count(*) from storage.objects where bucket_id='beta-chat-media')<>2 then raise exception 'Exactly two sent items expected';end if;
end\$\$;
SQL
[[ "$("${psql[@]}" -c 'select count(*) from beta_internal.chat_media_unlocks where coins=100 and creator_coins=30 and platform_coins=70')" == 1 ]]
"${psql[@]}" -c "update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='00000000-0000-4000-8000-000000009102'"
"${psql[@]}" <<SQL
\i $qa/receiver.sql
do \$\$begin
 if public.beta_chat_media_ready() or exists(select 1 from storage.objects where bucket_id='beta-chat-media') then raise exception 'Expired session reads unlocked media';end if;
 begin perform public.beta_chat_media_unlock('$video');raise exception 'Expired session queried receipt';exception when insufficient_privilege then null;end;
end\$\$;
SQL
echo 'PASS: valid session debit exactly once with 30/70 split; expired session cannot access paid files or receipt.'
