#!/usr/bin/env bash
# Run only on the isolated PostgreSQL service created by CI. Never use Supabase.
set -euo pipefail
[[ "${BABO_IDENTITY_DISPOSABLE:-}" == 1 && "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == babo_identity_rehearsal && "${PGUSER:-}" == postgres ]] || { echo 'Disposable local PostgreSQL configuration required'; exit 2; }
unset PGSERVICE PGSERVICEFILE PGOPTIONS
export PGCONNECT_TIMEOUT=5
cd "$(dirname "$0")/.."
psql_cmd=(psql -X -qAt -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -d babo_identity_rehearsal)
sql(){ "${psql_cmd[@]}" -c "$1"; }
expect(){ [[ "$1" == "$2" ]] || { printf 'Expected %s, got %s\n' "$2" "$1"; exit 1; }; }
expect "$(sql "select current_database() || ':' || (to_regnamespace('babo_identity_intake_draft') is null)::text")" 'babo_identity_rehearsal:true'
# These disposable roles mirror access boundaries, but have no login and no grants.
sql 'create role anon nologin; create role authenticated nologin; create role service_role nologin;'
# First run the sequential assertion suite with its rollback unchanged.
{ sed '$d' server/identity-provider-receipts-draft.sql; cat tests/identity-provider-receipts-rehearsal.sql; echo 'rollback;'; } | "${psql_cmd[@]}"
expect "$(sql "select to_regnamespace('babo_identity_intake_draft') is null")" t
# Only this disposable service persists the draft for multiple connections.
{ sed '$d' server/identity-provider-receipts-draft.sql; echo 'commit;'; } | "${psql_cmd[@]}"
D=babo_identity_intake_draft
uid(){ printf '00000000-0000-4000-8000-%012d' "$1"; }
register(){
 local c="$1" u="$2"
 printf "select %s.register_attempt('%s','%s','synthetic','sandbox','session_%03d','subject_%03d','version_001','identity')" "$D" "$(uid "$c")" "$(uid "$u")" "$c" "$c"
}
decide(){
 local c="$1" u="$2" event="$3" rev="$4" outcome="${5:-completed}"
 printf "select %s.record_decision('%s','%s','%s','synthetic','sandbox','session_%03d','subject_%03d','version_001','identity',%s,(select created_at from %s.attempts where case_id='%s'),(select created_at+120000 from %s.attempts where case_id='%s'),'%s',true,true,true,null,true,true)" "$D" "$event" "$(uid "$c")" "$(uid "$u")" "$c" "$c" "$rev" "$D" "$(uid "$c")" "$D" "$(uid "$c")" "$outcome"
}
tmp="$(mktemp -d)"
cleanup(){ rm -rf "$tmp"; }
trap cleanup EXIT
# Use pg_stat_activity to prove the second independent connection actually waited on a database lock.
await_activity(){
 local name="$1" waittype="$2"
 for _ in $(seq 1 80); do
  if [[ "$(sql "select exists(select 1 from pg_stat_activity where application_name='$name' and wait_event_type='$waittype')")" == t ]]; then return 0; fi
  sleep .05
 done
 echo "Did not observe expected $waittype wait for $name" >&2; return 1
}
race(){
 local name="$1" first="$2" second="$3" expected1="$4" expected2="$5"
 local winner="babo_winner_$name" loser="babo_loser_$name"
 # Winner holds its lock after applying the state change; the loser cannot see uncommitted rows.
 PGAPPNAME="$winner" "${psql_cmd[@]}" -c "begin; $first; select pg_sleep(4); commit;" >"$tmp/$name.first" & local p1=$!
 if ! await_activity "$winner" Timeout; then wait "$p1" || true; exit 1; fi
 PGAPPNAME="$loser" "${psql_cmd[@]}" -c "$second" >"$tmp/$name.second" & local p2=$!
 if ! await_activity "$loser" Lock; then wait "$p1" "$p2" || true; exit 1; fi
 wait "$p1"; wait "$p2"
 expect "$(sed '/^$/d' "$tmp/$name.first")" "$expected1"
 expect "$(sed '/^$/d' "$tmp/$name.second")" "$expected2"
 printf 'PASS %s (independent connection lock observed)\n' "$name"
}
expect "$(sql "$(register 1 101)")" applied
race duplicate_event "$(decide 1 101 event_001 1)" "$(decide 1 101 event_001 1)" applied duplicate
expect "$(sql "select count(*) from $D.event_receipts where event_id='event_001'")" 1
race newer_revision "$(decide 1 101 event_002 3)" "$(decide 1 101 event_003 2)" applied stale
expect "$(sql "select revision from $D.attempts where case_id='$(uid 1)'")" 3
race revocation "$(decide 1 101 event_004 4 revoked)" "$(decide 1 101 event_005 5 completed)" applied conflict
expect "$(sql "select provider_outcome from $D.attempts where case_id='$(uid 1)'")" revoked
expect "$(sql "$(register 2 102)")" applied
race supersede "$(register 3 102)" "$(decide 2 102 event_006 1)" applied conflict
expect "$(sql "select count(*) from $D.attempts where user_id='$(uid 102)' and superseded_at is null")" 1
expect "$(sql "$(register 4 103)")" applied
expect "$(sql "$(register 5 104)")" applied
race cross_account_event "$(decide 4 103 event_007 1)" "$(decide 5 104 event_007 1)" applied conflict
expect "$(sql "select count(*) from $D.event_receipts where event_id='event_007'")" 1
expect "$(sql "select revision is null from $D.attempts where case_id='$(uid 5)'")" t
# Two attempts racing for the same account cannot both remain current.
race current_attempt "$(register 6 105)" "$(register 7 105)" applied applied
expect "$(sql "select count(*) from $D.attempts where user_id='$(uid 105)' and superseded_at is null")" 1
expect "$(sql "select case_id from $D.attempts where user_id='$(uid 105)' and superseded_at is null")" "$(uid 7)"
# Authorization stays entirely sandbox; roles cannot even enter the schema.
expect "$(sql "select count(*) from $D.attempts where environment<>'sandbox'")" 0
expect "$(sql "select not has_schema_privilege('authenticated','$D','USAGE') and not has_schema_privilege('anon','$D','USAGE') and not has_schema_privilege('service_role','$D','USAGE')")" t
echo 'PASS sequential assertions and all six concurrent PostgreSQL scenarios.'
