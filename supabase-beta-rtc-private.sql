-- Beta only, real direct WebRTC transport test, no billing and no recording.
create table beta_internal.rtc_release(singleton boolean primary key default true check(singleton),enabled boolean not null default false);
insert into beta_internal.rtc_release values(true,false);
create table beta_internal.rtc_sessions(
 id uuid primary key default gen_random_uuid(),
 thread_id uuid not null references public.beta_chat_threads(id) on delete cascade,
 caller_id uuid not null references auth.users(id) on delete cascade,
 callee_id uuid not null references auth.users(id) on delete cascade,
 state text not null default 'pending' check(state in('pending','accepted','ended','declined','cancelled','expired')),
 requested_at timestamptz not null default clock_timestamp(),
 accepted_at timestamptz,
 closed_at timestamptz,
 caller_ready boolean not null default false,callee_ready boolean not null default false,
 caller_seen timestamptz,callee_seen timestamptz,
 offer_sent boolean not null default false,answer_sent boolean not null default false,
 offer_sdp text,answer_sdp text,
 caller_ack boolean not null default false,
 caller_connected boolean not null default false,callee_connected boolean not null default false,
 check(caller_id<>callee_id),
 check(offer_sdp is null or char_length(offer_sdp)<=65536),
 check(answer_sdp is null or char_length(answer_sdp)<=65536),
 check(state in('pending','accepted') or (offer_sdp is null and answer_sdp is null and closed_at is not null)),
 check(state<>'accepted' or accepted_at is not null)
);
create unique index rtc_one_open_per_thread on beta_internal.rtc_sessions(thread_id) where state in('pending','accepted');
create index rtc_thread_latest on beta_internal.rtc_sessions(thread_id,requested_at desc,id);
create index rtc_caller_time on beta_internal.rtc_sessions(caller_id,requested_at);
alter table beta_internal.rtc_release enable row level security;
alter table beta_internal.rtc_sessions enable row level security;
revoke all on beta_internal.rtc_release,beta_internal.rtc_sessions from public,anon,authenticated;

create function beta_internal.rtc_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select beta_internal.chat_enabled() and beta_internal.beta_status()
 and coalesce((select enabled from beta_internal.rtc_release where singleton),false)
 and exists(select 1 from auth.sessions s where s.user_id=(select auth.uid())
  and s.id::text=auth.jwt()->>'session_id'
  and (s.not_after is null or s.not_after>statement_timestamp()))
$$;

-- Database-clock expiry, cancellable by either participant. SDP is erased when
-- exchanged, on close, or during cleanup. No media or recording is stored.
create function beta_internal.rtc_expire() returns void language plpgsql security definer set search_path='' as $$
begin
 update beta_internal.rtc_sessions set state='expired',closed_at=clock_timestamp(),offer_sdp=null,answer_sdp=null
 where (state='pending' and requested_at+interval '180 seconds'<=clock_timestamp())
 or (state='accepted' and (accepted_at+interval '180 seconds'<=clock_timestamp()
   or (caller_ready and coalesce(caller_seen,accepted_at)+interval '20 seconds'<=clock_timestamp())
   or (callee_ready and coalesce(callee_seen,accepted_at)+interval '20 seconds'<=clock_timestamp())))
 or (state in('pending','accepted') and (
  not coalesce((select enabled from beta_internal.rtc_release where singleton),false)
  or not coalesce((select enabled from beta_internal.chat_release where singleton),false)
  or not exists(select 1 from public.beta_chat_threads t where t.id=thread_id and t.state='accepted')
  or (select count(*) from beta_internal.chat_testers ct join auth.users u on u.id=ct.user_id join beta_internal.invites i on i.email=lower(u.email) where ct.user_id in(caller_id,callee_id) and i.active and u.email_confirmed_at is not null and not u.is_anonymous)<>2
  or exists(select 1 from public.babo_blocks b where (b.blocker_id=caller_id and b.blocked_id=callee_id) or (b.blocker_id=callee_id and b.blocked_id=caller_id))
 ));
end $$;
revoke all on function beta_internal.rtc_expire() from public,anon,authenticated;

create function beta_internal.rtc_action(p_thread uuid,p_action text,p_call uuid default null,p_sdp text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();t public.beta_chat_threads%rowtype;c beta_internal.rtc_sessions%rowtype;
 peer uuid;gate boolean;now_at timestamptz;session_until timestamptz;have_call boolean;is_caller boolean;
begin
 if p_thread is null or p_action is null or p_action not in('state','request','accept','decline','cancel','end','ready','offer','answer','ack','connected')
 then raise exception 'Ação inválida' using errcode='22023';end if;
 if p_action in('offer','answer') then
  if p_sdp is null or char_length(p_sdp)>65536 or char_length(p_sdp)<10 or left(p_sdp,3)<>'v=0'
  or position('m=video ' in p_sdp)=0 or position('m=audio ' in p_sdp)=0
  then raise exception 'Sinal inválido' using errcode='22023';end if;
 elsif p_sdp is not null then raise exception 'Sinal inesperado' using errcode='22023';end if;
 select enabled into gate from beta_internal.rtc_release where singleton for share;
 if gate is distinct from true or not beta_internal.rtc_ready() then raise exception 'Transmissão beta indisponível' using errcode='42501';end if;
 select * into t from public.beta_chat_threads where id=p_thread and actor in(requester_id,recipient_id) for share;
 if not found or t.state<>'accepted' or not beta_internal.chat_pair_allowed(t.requester_id,t.recipient_id)
 then raise exception 'Conversa não autorizada' using errcode='42501';end if;
 peer:=case when actor=t.requester_id then t.recipient_id else t.requester_id end;
 perform beta_internal.chat_check(peer);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_thread::text,71307));
 if not beta_internal.chat_pair_allowed(t.requester_id,t.recipient_id) then raise exception 'Conversa não autorizada' using errcode='42501';end if;
 select * into c from beta_internal.rtc_sessions where thread_id=p_thread order by requested_at desc,id desc limit 1 for update;
 have_call:=found;
 -- An invitation, state read, signalling or heartbeat may have waited on a
 -- thread/session row. Recheck and hold the actor's actual authentication session.
 select s.not_after into session_until from auth.sessions s
  where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' for share;
 now_at:=clock_timestamp();
 if not found or (session_until is not null and session_until<=now_at) or not beta_internal.rtc_ready()
 or not beta_internal.chat_pair_allowed(t.requester_id,t.recipient_id)
 then raise exception 'Sessão RTC indisponível' using errcode='42501';end if;
 if have_call and ((c.state='pending' and c.requested_at+interval '180 seconds'<=now_at)
 or (c.state='accepted' and (c.accepted_at+interval '180 seconds'<=now_at
 or (c.caller_ready and coalesce(c.caller_seen,c.accepted_at)+interval '20 seconds'<=now_at)
 or (c.callee_ready and coalesce(c.callee_seen,c.accepted_at)+interval '20 seconds'<=now_at)))) then
  update beta_internal.rtc_sessions set state='expired',closed_at=now_at,offer_sdp=null,answer_sdp=null where id=c.id returning * into c;
 end if;
 if p_action='request' then
  if not have_call or c.state not in('pending','accepted') then
   if (select count(*) from beta_internal.rtc_sessions where caller_id=actor and requested_at>now_at-interval '1 hour')>=15
   then raise exception 'Limite de ensaios' using errcode='P0001';end if;
   insert into beta_internal.rtc_sessions(thread_id,caller_id,callee_id,requested_at) values(p_thread,actor,peer,now_at) returning * into c;
   have_call:=true;
  end if;
 elsif p_action<>'state' then
  if not have_call or p_call is null or p_call<>c.id then raise exception 'Chamada desatualizada' using errcode='22023';end if;
  is_caller:=actor=c.caller_id;
  if p_action='accept' then
   if is_caller then raise exception 'Somente destinatário aceita' using errcode='42501';end if;
   if c.state='pending' then update beta_internal.rtc_sessions set state='accepted',accepted_at=now_at where id=c.id returning * into c;
   elsif c.state<>'accepted' then raise exception 'Convite encerrado' using errcode='22023';end if;
  elsif p_action='decline' or p_action='cancel' then
   if (p_action='decline' and is_caller) or (p_action='cancel' and not is_caller) then raise exception 'Ação não autorizada' using errcode='42501';end if;
   if c.state<>'pending' then raise exception 'Convite encerrado' using errcode='22023';end if;
   update beta_internal.rtc_sessions set state=case when p_action='decline' then 'declined' else 'cancelled' end,closed_at=now_at,offer_sdp=null,answer_sdp=null where id=c.id returning * into c;
  elsif p_action='end' then
   if c.state='accepted' then update beta_internal.rtc_sessions set state='ended',closed_at=now_at,offer_sdp=null,answer_sdp=null where id=c.id returning * into c;
   elsif c.state not in('ended','expired','cancelled') then raise exception 'Chamada não iniciada' using errcode='22023';end if;
  else
   if c.state<>'accepted' then raise exception 'Chamada fora do prazo' using errcode='22023';end if;
   if p_action='ready' then
    if is_caller then update beta_internal.rtc_sessions set caller_ready=true,caller_seen=now_at where id=c.id returning * into c;
    else update beta_internal.rtc_sessions set callee_ready=true,callee_seen=now_at where id=c.id returning * into c;end if;
   elsif p_action='offer' then
    if not is_caller or not c.caller_ready or not c.callee_ready then raise exception 'Oferta não autorizada' using errcode='42501';end if;
    if not c.offer_sent then update beta_internal.rtc_sessions set offer_sent=true,offer_sdp=p_sdp where id=c.id returning * into c;
    elsif c.offer_sdp is not null and c.offer_sdp<>p_sdp then raise exception 'Oferta já registrada' using errcode='22023';end if;
   elsif p_action='answer' then
    if is_caller or not c.offer_sent or not c.caller_ready or not c.callee_ready then raise exception 'Resposta não autorizada' using errcode='42501';end if;
    if not c.answer_sent then update beta_internal.rtc_sessions set answer_sent=true,answer_sdp=p_sdp,offer_sdp=null where id=c.id returning * into c;
    elsif c.answer_sdp is not null and c.answer_sdp<>p_sdp then raise exception 'Resposta já registrada' using errcode='22023';end if;
   elsif p_action='ack' then
    if not is_caller or not c.answer_sent then raise exception 'Confirmação não autorizada' using errcode='42501';end if;
    update beta_internal.rtc_sessions set caller_ack=true,answer_sdp=null where id=c.id returning * into c;
   elsif p_action='connected' then
    if not c.answer_sent or not c.caller_ack or not c.caller_ready or not c.callee_ready then raise exception 'Sinalização incompleta' using errcode='22023';end if;
    if is_caller then update beta_internal.rtc_sessions set caller_connected=true where id=c.id returning * into c;
    else update beta_internal.rtc_sessions set callee_connected=true where id=c.id returning * into c;end if;
   end if;
  end if;
 end if;
 if not have_call then return jsonb_build_object('call',null);end if;
 is_caller:=actor=c.caller_id;
 if c.state='accepted' then
  if is_caller and c.caller_ready then update beta_internal.rtc_sessions set caller_seen=now_at where id=c.id returning * into c;
  elsif not is_caller and c.callee_ready then update beta_internal.rtc_sessions set callee_seen=now_at where id=c.id returning * into c;end if;
 end if;
 return jsonb_build_object('call',jsonb_build_object('id',c.id,'state',c.state,'is_caller',is_caller,
 'my_ready',case when is_caller then c.caller_ready else c.callee_ready end,
 'peer_ready',case when is_caller then c.callee_ready else c.caller_ready end,
 'offer_sent',c.offer_sent,'answer_sent',c.answer_sent,'ack',c.caller_ack,
 'my_connected',case when is_caller then c.caller_connected else c.callee_connected end,
 'peer_connected',case when is_caller then c.callee_connected else c.caller_connected end,
 'remote_sdp',case when c.state='accepted' and c.caller_ready and c.callee_ready then case when is_caller then c.answer_sdp else c.offer_sdp end else null end));
end $$;

-- A gate change or a block erases signalling and terminates the session.
create function beta_internal.rtc_cancel_on_release() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.enabled and not new.enabled then
  update beta_internal.rtc_sessions set state='cancelled',closed_at=clock_timestamp(),offer_sdp=null,answer_sdp=null where state in('pending','accepted');
 end if;return new;
end $$;
create trigger rtc_release_cancel after update of enabled on beta_internal.rtc_release for each row execute function beta_internal.rtc_cancel_on_release();
create trigger rtc_chat_release_cancel after update of enabled on beta_internal.chat_release for each row execute function beta_internal.rtc_cancel_on_release();
create function beta_internal.rtc_cancel_on_block() returns trigger language plpgsql security definer set search_path='' as $$
declare tid uuid;
begin
 for tid in select t.id from public.beta_chat_threads t where (t.requester_id=new.blocker_id and t.recipient_id=new.blocked_id) or (t.recipient_id=new.blocker_id and t.requester_id=new.blocked_id) order by t.id loop
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(tid::text,71307));
  update beta_internal.rtc_sessions set state='cancelled',closed_at=clock_timestamp(),offer_sdp=null,answer_sdp=null where thread_id=tid and state in('pending','accepted');
 end loop;return new;
end $$;
create trigger beta_rtc_cancel_on_block after insert on public.babo_blocks for each row execute function beta_internal.rtc_cancel_on_block();
revoke all on function beta_internal.rtc_cancel_on_release(),beta_internal.rtc_cancel_on_block() from public,anon,authenticated;

create function public.beta_rtc_ready() returns boolean language sql stable set search_path='' as $$select beta_internal.rtc_ready()$$;
create function public.beta_rtc_action(p_thread uuid,p_action text,p_call uuid default null,p_sdp text default null) returns jsonb language sql set search_path='' as $$select beta_internal.rtc_action(p_thread,p_action,p_call,p_sdp)$$;
revoke all on function beta_internal.rtc_ready(),beta_internal.rtc_action(uuid,text,uuid,text),public.beta_rtc_ready(),public.beta_rtc_action(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function beta_internal.rtc_ready(),beta_internal.rtc_action(uuid,text,uuid,text),public.beta_rtc_ready(),public.beta_rtc_action(uuid,text,uuid,text) to authenticated;
-- Internal cleanup even when both browsers disappear. No external HTTP requests.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
select cron.schedule('beta-rtc-expiry','* * * * *','select beta_internal.rtc_expire()');
