-- Disposable PostgreSQL fixture: no Supabase connection, no real users, no vendor calls.
create role anon;
create role authenticated;
create schema auth;
create schema beta_internal;
grant usage on schema auth,beta_internal to authenticated;
create table auth.users(id uuid primary key);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users,not_after timestamptz);
create function auth.jwt() returns jsonb language sql stable as
 $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
create table public.beta_chat_threads(id uuid primary key,requester_id uuid,recipient_id uuid,state text);
create table public.profiles(user_id uuid primary key,username text);
create table beta_internal.chat_testers(user_id uuid primary key);
create table beta_internal.rtc_sessions(id uuid primary key,thread_id uuid,caller_id uuid,callee_id uuid,state text,
 requested_at timestamptz default clock_timestamp(),accepted_at timestamptz default clock_timestamp(),
 meter_paid boolean default false,caller_ready boolean default true,callee_ready boolean default true,
 caller_seen timestamptz default clock_timestamp(),callee_seen timestamptz default clock_timestamp());
create table beta_internal.rtc_hardware_checks(rtc_id uuid,participant_id uuid,source text);
create function beta_internal.rtc_pair_available() returns boolean language sql stable as $$select auth.uid() is not null$$;
create function beta_internal.chat_pair_allowed(a uuid,b uuid) returns boolean language sql stable as
 $$select auth.uid() in(a,b) and a<>b and current_setting('qa.blocked',true) is distinct from 'yes'$$;
\ir ../relay/beta-rtc-relay-hold.sql
insert into auth.users values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002'),('10000000-0000-4000-8000-000000000003');
insert into auth.sessions values ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',now()+interval '1 hour'),('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',now()+interval '1 hour');
insert into public.profiles values ('10000000-0000-4000-8000-000000000001','king1'),('10000000-0000-4000-8000-000000000002','king2');
insert into beta_internal.chat_testers select user_id from public.profiles;
insert into public.beta_chat_threads values ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','accepted');
insert into beta_internal.rtc_sessions(id,thread_id,caller_id,callee_id,state) select '40000000-0000-4000-8000-000000000001',id,requester_id,recipient_id,'accepted' from public.beta_chat_threads;
insert into beta_internal.rtc_hardware_checks select '40000000-0000-4000-8000-000000000001',user_id,'camera_pair' from public.profiles;
create function public.qa_claim(slot integer) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub','10000000-0000-4000-8000-00000000000'||slot,'session_id','20000000-0000-4000-8000-00000000000'||slot,'exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,false);end $$;
create function public.qa_expect_denied() returns void language plpgsql as $$
begin
 begin perform public.beta_rtc_relay_reserve('30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001');
 exception when insufficient_privilege then return; end;
 raise exception 'expected denial';
end $$;
select public.qa_claim(1);
select public.qa_expect_denied(); -- default deny
update beta_internal.rtc_relay_release set enabled=true;
select public.qa_claim(3);
select public.qa_expect_denied(); -- no actual auth session
select public.qa_claim(1);
update beta_internal.rtc_sessions set meter_paid=true;
select public.qa_expect_denied();
update beta_internal.rtc_sessions set meter_paid=false,callee_seen=clock_timestamp()-interval '21 seconds';
select public.qa_expect_denied();
update beta_internal.rtc_sessions set callee_seen=clock_timestamp();
update beta_internal.rtc_hardware_checks set source='camera' where participant_id='10000000-0000-4000-8000-000000000002';
select public.qa_expect_denied();
update beta_internal.rtc_hardware_checks set source='camera_pair';
select set_config('qa.blocked','yes',false);
select public.qa_expect_denied();
select set_config('qa.blocked','no',false);
do $$ begin
 if has_function_privilege('anon','public.beta_rtc_relay_reserve(uuid,uuid)','execute')
 or has_table_privilege('authenticated','beta_internal.rtc_relay_issues','select')
 or has_table_privilege('authenticated','beta_internal.rtc_relay_release','update') then raise exception 'unsafe privilege'; end if;
 if (select count(*) from beta_internal.rtc_relay_issues)<>0 then raise exception 'denied request reserved'; end if;
end $$;
set role authenticated;
select public.beta_rtc_relay_reserve('30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001')->>'roomId' as first_grant;
select public.qa_expect_denied(); -- one grant per participant/call
select public.qa_claim(2);
select public.beta_rtc_relay_reserve('30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001')->>'roomId' as second_grant;
reset role;
do $$ begin if (select count(*) from beta_internal.rtc_relay_issues)<>2 then raise exception 'wrong reservation count'; end if; end $$;
select 'PASS' as relay_reservation;
