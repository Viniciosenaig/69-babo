#!/usr/bin/env bash
# Disposable local CI database only, not a connected Supabase database.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PGDATABASE:?}"
[[ "$PGDATABASE" == babo_reports_qa && "$PGHOST" == 127.0.0.1 ]] || { echo 'Refusing non-disposable DB'; exit 1; }
psql -X -q -v ON_ERROR_STOP=1 -f tests/beta-report-session-fixture.sql -f supabase-beta-report-session-guard.sql
m=10000000-0000-4000-8000-000000000001
a=10000000-0000-4000-8000-000000000002
o=10000000-0000-4000-8000-000000000003
s=30000000-0000-4000-8000-000000000001
sa=30000000-0000-4000-8000-000000000002
f=20000000-0000-4000-8000-000000000001
r=40000000-0000-4000-8000-000000000001
claims(){ printf '{"sub":"%s","role":"authenticated","aal":"%s","session_id":"%s"}' "$1" "$2" "$3"; }
mc=$(claims "$m" aal2 "$s")
ac=$(claims "$a" aal1 "$sa")
run(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
run <<SQL
begin;
set local role authenticated;
select set_config('request.jwt.claims','$mc',true);
do \$\$begin
 if not public.beta_can_moderate() or (select count(*) from public.babo_reports)<>1 then raise exception 'valid moderator denied';end if;
 perform public.babo_decide_report('$r','reviewing','Synthetic review');
end\$\$;
reset role;
do \$\$begin if (select status from public.babo_reports where id='$r')<>'reviewing' or (select count(*) from beta_internal.report_audit)<>1 then raise exception 'audit not atomic';end if;end\$\$;
rollback;
begin;
set local role authenticated;
select set_config('request.jwt.claims','$ac',true);
do \$\$begin
 if public.beta_can_moderate() or (select count(*) from public.babo_reports)<>1 then raise exception 'own read or moderation wrong';end if;
 insert into public.babo_reports(target_id,category,details) values('$o','underage','synthetic own report');
 begin perform public.babo_decide_report('$r','resolved','Invalid reviewer');raise exception 'ordinary user decided';exception when insufficient_privilege then null;end;
end\$\$;
select set_config('request.jwt.claims','$(claims "$a" aal1 invalid)',true);
do \$\$begin
 if (select count(*) from public.babo_reports)<>0 or public.beta_can_moderate() then raise exception 'invalid session can read';end if;
 begin insert into public.babo_reports(target_id,category,details) values('$o','underage','stale own report');raise exception 'stale session submitted';exception when insufficient_privilege then null;end;
end\$\$;
select set_config('request.jwt.claims','$(claims "$m" aal2 "$sa")',true);
do \$\$begin if public.beta_can_moderate() or (select count(*) from public.babo_reports)<>0 then raise exception 'session belongs to other account';end if;end\$\$;
rollback;
SQL
echo 'PASS: moderation, own report read and submit, stale and foreign sessions, atomic audit'
# Verify moderator privilege is denied when the invite no longer designates a moderator.
run <<SQL
begin;
update beta_internal.invites set moderator=false where email='qa-moderator@example.test';
set local role authenticated;
select set_config('request.jwt.claims','$mc',true);
do \$\$begin if public.beta_can_moderate() or (select count(*) from public.babo_reports)<>0 then raise exception 'invite demotion still reads';end if;end\$\$;
rollback;
SQL
echo 'PASS: moderator invitation revocation denies reading'
# Reproduce the exact time-of-check/time-of-use defect: one transaction holds
# the report, then revokes authorization atomically before releasing the lock.
# Poll actual lock wait before letting the first transaction commit.
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
reset(){ run <<SQL
update beta_internal.invites set active=true,moderator=true where email='qa-moderator@example.test';
update auth.users set email_confirmed_at=now(),is_anonymous=false where id='$m';
update auth.mfa_factors set status='verified' where id='$f';
insert into public.babo_staff_permissions values('$m','reports.review') on conflict do nothing;
insert into auth.sessions values('$s','$m','$f','aal2',now()+interval '30 minutes') on conflict(id) do update set aal='aal2',not_after=excluded.not_after;
SQL
}
wait_value(){ local sql=$1; for _ in {1..100}; do [[ $(run -Atc "$sql") == 1 ]] && return; sleep .1; done; echo "Lock check timed out: $sql" >&2; return 1; }
race(){ local label=$1 invalidate=$2; reset
 if [[ "$label" == expiry ]]; then run -c "update auth.sessions set not_after=clock_timestamp()+interval '5 seconds' where id='$s'"; fi
 # A psql stdin FIFO permits deterministic release after the blocked caller is observed.
 local fifo="$work/$label.fifo"; mkfifo "$fifo"
 PGAPPNAME="hold_$label" run <"$fifo" >"$work/hold_$label.log" 2>&1 & local hold=$!
 exec 7>"$fifo"
 printf "begin; select id from public.babo_reports where id='%s' for update; select pg_advisory_xact_lock(4375001);\n" "$r" >&7
 wait_value "select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='hold_$label' and l.locktype='advisory' and l.granted"
 PGAPPNAME="caller_$label" run >"$work/caller_$label.log" 2>&1 <<SQL &
set statement_timeout='20s';
set role authenticated;
select set_config('request.jwt.claims','$mc',false);
do \$\$begin
 begin perform public.babo_decide_report('$r','resolved','Synthetic revoked after lock');raise exception 'revoked moderator decided';exception when insufficient_privilege then null;end;
end\$\$;
SQL
 local caller=$!
 wait_value "select count(*) from pg_stat_activity where application_name='caller_$label' and wait_event_type='Lock'"
 if [[ "$label" == expiry ]]; then sleep 5; fi
 printf '%s; commit;\n' "$invalidate" >&7; exec 7>&-
 wait "$hold" || { cat "$work/hold_$label.log"; return 1; }
 wait "$caller" || { cat "$work/caller_$label.log"; return 1; }
 [[ $(run -Atc "select status||':'||(select count(*) from beta_internal.report_audit) from public.babo_reports where id='$r'") == pending:0 ]]
 echo "PASS after report lock: $label denied, no decision or audit"
}
race logout "delete from auth.sessions where id='$s'"
race mfa "update auth.mfa_factors set status='unverified' where id='$f'"
race permission "delete from public.babo_staff_permissions where user_id='$m' and permission='reports.review'"
race invite "update beta_internal.invites set active=false where email='qa-moderator@example.test'"
race demotion "update beta_internal.invites set moderator=false where email='qa-moderator@example.test'"
race expiry "select 1"
reset
run <<SQL
begin;
set local role authenticated;
select set_config('request.jwt.claims','$mc',true);
select public.babo_decide_report('$r','resolved','Synthetic final valid decision');
reset role;
do \$\$begin if (select status from public.babo_reports where id='$r')<>'resolved' or (select count(*) from beta_internal.report_audit)<>1 then raise exception 'valid transition lost';end if;end\$\$;
rollback;
SQL
echo 'PASS: service restored only when legitimate authorization returns'
