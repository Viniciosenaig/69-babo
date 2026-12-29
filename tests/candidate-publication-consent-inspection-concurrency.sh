#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ${PGHOST:-} == 127.0.0.1 && ${PGDATABASE:-} == babo_publication_consent_qa ]] || { echo 'Refuse non-disposable database';exit 1; }
run(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
writer="babo_internal.register_publication_inspection('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000001','v1','post-images','10000000-0000-4000-8000-000000000003/fixture.png','public_preview','image/png',12,repeat('a',64))"
obj=60000000-0000-4000-8000-000000000001
work=$(mktemp -d)
trap 'run -c "update babo_internal.publication_inspection_release set enabled=false" || true;rm -rf "$work"' EXIT
wait_value(){ local sql=$1;for _ in {1..100};do [[ $(run -Atc "$sql") == 1 ]] && return;sleep .1;done;echo "Timed out: $sql" >&2;return 1; }
run -c 'update babo_internal.publication_inspection_release set enabled=true'
# Canonical object changes while the proof writer waits on its row lock.
mkfifo "$work/lock.fifo"
PGAPPNAME=inspection_blocker run <"$work/lock.fifo" >"$work/blocker.log" 2>&1 & hold=$!
exec 7>"$work/lock.fifo"
printf "begin;update storage.objects set version='v2' where id='%s';select pg_advisory_xact_lock(4375082);\n" "$obj" >&7
wait_value "select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='inspection_blocker' and l.locktype='advisory' and l.granted"
PGAPPNAME=inspection_writer run >"$work/writer.log" 2>&1 <<SQL &
set statement_timeout='20s';
do \$\$begin begin perform $writer;raise exception 'Stale inspection accepted';exception when insufficient_privilege then null;end;end\$\$;
SQL
client=$!
wait_value "select count(*) from pg_stat_activity where application_name='inspection_writer' and wait_event_type='Lock'"
printf 'commit;\n' >&7;exec 7>&-
wait "$hold" || { cat "$work/blocker.log";exit 1; }
wait "$client" || { cat "$work/writer.log";exit 1; }
[[ $(run -Atc 'select count(*) from babo_internal.publication_inspection_proofs') == 0 ]]
run -c "update storage.objects set version='v1' where id='$obj'"
echo 'PASS concurrent version replacement: stale proof rejected after lock'
# Simultaneous retries for the same inspected bytes converge to one receipt.
mkfifo "$work/retry.fifo"
PGAPPNAME=inspection_first run -At <"$work/retry.fifo" >"$work/first.log" 2>&1 & first=$!
exec 7>"$work/retry.fifo"
printf "begin;select %s->>'proofId';select pg_advisory_xact_lock(4375083);\n" "$writer" >&7
wait_value "select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='inspection_first' and l.locktype='advisory' and l.granted"
PGAPPNAME=inspection_retry run -At >"$work/retry.log" 2>&1 <<SQL &
set statement_timeout='20s';
select $writer->>'proofId';
SQL
retry=$!
wait_value "select count(*) from pg_stat_activity where application_name='inspection_retry' and wait_event_type='Lock'"
printf 'commit;\n' >&7;exec 7>&-
wait "$first" || { cat "$work/first.log";exit 1; }
wait "$retry" || { cat "$work/retry.log";exit 1; }
id=$(run -Atc 'select id from babo_internal.publication_inspection_proofs')
[[ -n "$id" && $(run -Atc 'select count(*) from babo_internal.publication_inspection_proofs') == 1 ]]
grep -Fx "$id" "$work/first.log";grep -Fx "$id" "$work/retry.log"
echo 'PASS concurrent identical retry: one immutable committed receipt'
# Roll back the simulated proof state before the existing consent suite.
run -c 'delete from babo_internal.publication_inspection_proofs'
run -c 'update babo_internal.publication_inspection_release set enabled=false'
