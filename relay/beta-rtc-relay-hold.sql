-- Restricted to the closed Beta database. Disabled by default and never seeds test users or funds.
begin;
create table beta_internal.rtc_relay_release (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false
);
insert into beta_internal.rtc_relay_release(singleton,enabled) values(true,false);
create table beta_internal.rtc_relay_issues (
 call_id uuid not null references beta_internal.rtc_sessions(id),
 participant_id uuid not null references auth.users(id),
 issued_at timestamptz not null default clock_timestamp(),
 primary key(call_id,participant_id)
);
alter table beta_internal.rtc_relay_release enable row level security;
alter table beta_internal.rtc_relay_issues enable row level security;
revoke all on beta_internal.rtc_relay_release,beta_internal.rtc_relay_issues from public,anon,authenticated;

create function beta_internal.rtc_relay_reserve(p_thread uuid,p_call uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); claim jsonb:=auth.jwt(); session_id uuid;
 jwt_expires timestamptz; session_until timestamptz; have_call boolean; t public.beta_chat_threads%rowtype;
 c beta_internal.rtc_sessions%rowtype; at_now timestamptz; exp_at timestamptz;
begin
 if actor is null or p_thread is null or p_call is null or claim->>'role' is distinct from 'authenticated'
 then raise exception 'Relay indisponível' using errcode='42501'; end if;
 begin
  session_id:=(claim->>'session_id')::uuid;
  jwt_expires:=pg_catalog.to_timestamp((claim->>'exp')::double precision);
 exception when others then raise exception 'Relay indisponível' using errcode='42501'; end;
 if session_id is null or jwt_expires is null or jwt_expires<=clock_timestamp()
 or not exists(select 1 from auth.sessions s where s.id=session_id and s.user_id=actor
               and (s.not_after is null or s.not_after>clock_timestamp()))
 then raise exception 'Relay indisponível' using errcode='42501'; end if;
 if not coalesce((select enabled from beta_internal.rtc_relay_release where singleton for share),false)
 or not coalesce(beta_internal.rtc_pair_available(),false)
 then raise exception 'Relay indisponível' using errcode='42501'; end if;
 -- Existing server-side call membership, pair rules, block checks and consent.
 -- One global transaction lock for quota, then the existing thread lock.
 perform pg_catalog.pg_advisory_xact_lock(69402712);
 select * into t from public.beta_chat_threads where id=p_thread and actor in(requester_id,recipient_id) for share;
 if not found or t.state<>'accepted' or not coalesce(beta_internal.chat_pair_allowed(t.requester_id,t.recipient_id),false)
 then raise exception 'Relay indisponível' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_thread::text,71307));
 if not coalesce(beta_internal.chat_pair_allowed(t.requester_id,t.recipient_id),false) then
  raise exception 'Relay indisponível' using errcode='42501'; end if;
 select * into c from beta_internal.rtc_sessions where thread_id=p_thread order by requested_at desc,id desc limit 1 for update;
 have_call:=found;
 -- Do not reserve a provider slot using a session that was revoked while
 -- waiting on the quota/thread locks. Keep the session locked through reservation.
 select s.not_after into session_until from auth.sessions s where s.id=session_id and s.user_id=actor for share;
 at_now:=clock_timestamp();
 if not found or jwt_expires<=at_now or (session_until is not null and session_until<=at_now)
 or not coalesce(beta_internal.rtc_pair_available(),false)
 or not coalesce(beta_internal.chat_pair_allowed(t.requester_id,t.recipient_id),false)
 then raise exception 'Sessão relay indisponível' using errcode='42501';end if;
 if not have_call or c.id<>p_call or c.state<>'accepted' or c.meter_paid or not c.caller_ready or not c.callee_ready
 or actor not in(c.caller_id,c.callee_id)
 or not ((c.caller_id=t.requester_id and c.callee_id=t.recipient_id) or (c.caller_id=t.recipient_id and c.callee_id=t.requester_id))
 or c.caller_seen is null or c.callee_seen is null
 or c.caller_seen+interval '20 seconds'<=at_now or c.callee_seen+interval '20 seconds'<=at_now
 or c.accepted_at is null or c.accepted_at+interval '100 seconds'<=at_now
 or (select count(*) from beta_internal.chat_testers)!=2
 or (select count(*) from public.profiles p join beta_internal.chat_testers a on a.user_id=p.user_id
     where p.user_id in(c.caller_id,c.callee_id) and p.username in('king1','king2'))<>2
 or (select count(*) from beta_internal.rtc_hardware_checks h where h.rtc_id=p_call and h.participant_id in(c.caller_id,c.callee_id) and h.source='camera_pair')<>2
 then raise exception 'Relay indisponível' using errcode='42501'; end if;
 exp_at:=least(c.accepted_at+interval '180 seconds',jwt_expires,session_until,at_now+interval '120 seconds');
 if exp_at<at_now+interval '70 seconds' then raise exception 'Relay indisponível' using errcode='42501';end if;
 -- Limits: once per participant/call, six credentials per UTC day, twenty per UTC month.
 -- Count even failed upstream requests; Xirsys Free provider quota is separate.
 if (select count(*) from beta_internal.rtc_relay_issues where issued_at>=date_trunc('day',at_now,'UTC'))>=6
 or (select count(*) from beta_internal.rtc_relay_issues where issued_at>=date_trunc('month',at_now,'UTC'))>=20
 then raise exception 'Limite de teste atingido' using errcode='42501';end if;
 insert into beta_internal.rtc_relay_issues(call_id,participant_id,issued_at) values(p_call,actor,at_now)
 on conflict do nothing;
 if not found then raise exception 'Relay indisponível' using errcode='42501';end if;
 return jsonb_build_object('userId',actor,'sessionId',session_id,'roomId',p_call,
  'expiresAt',floor(extract(epoch from exp_at)*1000)::bigint);
end $$;
revoke all on function beta_internal.rtc_relay_reserve(uuid,uuid) from public,anon,authenticated;
grant execute on function beta_internal.rtc_relay_reserve(uuid,uuid) to authenticated;
create function public.beta_rtc_relay_reserve(p_thread uuid,p_call uuid) returns jsonb
language sql security invoker set search_path='' as $$
 select beta_internal.rtc_relay_reserve(p_thread,p_call)
$$;
revoke all on function public.beta_rtc_relay_reserve(uuid,uuid) from public,anon,authenticated;
grant execute on function public.beta_rtc_relay_reserve(uuid,uuid) to authenticated;
commit;
