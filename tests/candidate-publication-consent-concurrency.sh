#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ${PGHOST:-} == 127.0.0.1 && ${PGDATABASE:-} == babo_publication_consent_qa ]] || { echo 'Refuse non-disposable database';exit 1; }
run(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
run -f tests/candidate-publication-consent-seed.sql
run -c 'update babo_internal.publication_consent_release set enabled=true'
a=70000000-0000-4000-8000-000000000001
u=10000000-0000-4000-8000-000000000002
s=30000000-0000-4000-8000-000000000002
c=40000000-0000-4000-8000-000000000002
claims='{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1","session_id":"30000000-0000-4000-8000-000000000002"}'
work=$(mktemp -d);trap 'run -c "update babo_internal.publication_consent_release set enabled=false" || true;rm -rf "$work"' EXIT
wait_value(){ local sql=$1;for _ in {1..100};do [[ $(run -Atc "$sql") == 1 ]] && return;sleep .1;done;echo "Timed out: $sql" >&2;return 1; }
reset(){ run <<SQL
insert into auth.sessions values('$s','$u',null,'aal1',clock_timestamp()+interval '30 minutes') on conflict(id) do update set not_after=excluded.not_after;
update public.babo_identity_cases set provider_outcome='completed' where id='$c';
SQL
}
race(){ local label=$1 invalidate=$2;reset
 if [[ "$label" == expiry ]];then run -c "update auth.sessions set not_after=clock_timestamp()+interval '5 seconds' where id='$s'";fi
 local fifo="$work/$label.fifo";mkfifo "$fifo"
 PGAPPNAME="hold_$label" run <"$fifo" >"$work/hold_$label.log" 2>&1 & local hold=$!
 exec 7>"$fifo"
 printf "begin;select id from babo_internal.publication_consent_assets where id='%s' for update;select pg_advisory_xact_lock(4375081);\n" "$a" >&7
 wait_value "select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='hold_$label' and l.locktype='advisory' and l.granted"
 PGAPPNAME="caller_$label" run >"$work/caller_$label.log" 2>&1 <<SQL &
set statement_timeout='20s';set role authenticated;
select set_config('request.jwt.claims','$claims',false);
do \$\$begin begin perform public.babo_candidate_publication_consent('$a',repeat('a',64),'public_preview','accept');raise exception 'Revoked consent accepted';exception when insufficient_privilege then null;end;end\$\$;
SQL
 local client=$!
 wait_value "select count(*) from pg_stat_activity where application_name='caller_$label' and wait_event_type='Lock'"
 if [[ "$label" == expiry ]];then sleep 5;fi
 printf '%s;commit;\n' "$invalidate" >&7;exec 7>&-
 wait "$hold" || { cat "$work/hold_$label.log";return 1; }
 wait "$client" || { cat "$work/caller_$label.log";return 1; }
 [[ $(run -Atc 'select count(*) from babo_internal.publication_participant_consents') == 0 ]]
 echo "PASS concurrent $label: authorization rechecked after waiting, no consent"
}
race logout "delete from auth.sessions where id='$s'"
race identity "update public.babo_identity_cases set provider_outcome='revoked' where id='$c'"
race expiry "select 1"
reset
run -c 'update babo_internal.publication_consent_release set enabled=false'
echo 'PASS concurrency suite ended with gate closed (disposable database)'
