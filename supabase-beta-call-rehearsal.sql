-- Beta closed: timed video-call REHEARSAL only. No media transport or real payments.
create table beta_internal.call_release(
 singleton boolean primary key default true check(singleton), enabled boolean not null default false
);
insert into beta_internal.call_release values(true,false);
create table beta_internal.call_wallets(
 user_id uuid primary key references beta_internal.chat_testers(user_id) on delete cascade,
 test_coins integer not null default 300 check(test_coins>=0)
);
insert into beta_internal.call_wallets(user_id) select user_id from beta_internal.chat_testers;
create table beta_internal.call_sessions(
 id uuid primary key default gen_random_uuid(),
 thread_id uuid not null references public.beta_chat_threads(id) on delete cascade,
 caller_id uuid not null references auth.users(id) on delete cascade,
 callee_id uuid not null references auth.users(id) on delete cascade,
 state text not null default 'pending' check(state in('pending','active','ended','declined','cancelled','expired')),
 requested_at timestamptz not null default clock_timestamp(),
 started_at timestamptz,
 closed_at timestamptz,
 duration_seconds integer not null default 0 check(duration_seconds between 0 and 120),
 charged_coins integer not null default 0 check(charged_coins between 0 and 60),
 creator_coins numeric(12,2) generated always as (charged_coins*0.30) stored,
 platform_coins numeric(12,2) generated always as (charged_coins*0.70) stored,
 check(caller_id<>callee_id),
 check(started_at is null or started_at>=requested_at),
 check(closed_at is null or closed_at>=requested_at),
 check((state='pending' and started_at is null and closed_at is null) or
       (state='active' and started_at is not null and closed_at is null) or
       (state='ended' and started_at is not null and closed_at is not null) or
       (state in('declined','cancelled','expired') and closed_at is not null)),
 check((state='ended' and charged_coins=duration_seconds/2) or (state<>'ended' and charged_coins=0 and duration_seconds=0))
);
create unique index call_one_open_per_thread on beta_internal.call_sessions(thread_id) where state in('pending','active');
create index call_thread_latest on beta_internal.call_sessions(thread_id,requested_at desc,id);
create index call_caller_time on beta_internal.call_sessions(caller_id,requested_at);
create index call_callee_earned on beta_internal.call_sessions(callee_id) where state='ended';
alter table beta_internal.call_release enable row level security;
alter table beta_internal.call_wallets enable row level security;
alter table beta_internal.call_sessions enable row level security;
revoke all on beta_internal.call_release,beta_internal.call_wallets,beta_internal.call_sessions from public,anon,authenticated;

create function beta_internal.call_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select beta_internal.chat_enabled() and beta_internal.beta_status()
  and coalesce((select enabled from beta_internal.call_release where singleton),false)
  and exists(select 1 from beta_internal.call_wallets where user_id=(select auth.uid()))
 and exists(select 1 from auth.sessions s where s.user_id=(select auth.uid())
  and s.id::text=auth.jwt()->>'session_id'
  and (s.not_after is null or s.not_after>statement_timestamp()))
$$;

-- Only invoked by the checked, locking RPC; no user-supplied clock or amount.
create function beta_internal.call_settle(p_id uuid,p_now timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare c beta_internal.call_sessions%rowtype; seconds integer; cost integer;
begin
 select * into c from beta_internal.call_sessions where id=p_id for update;
 if not found or c.state<>'active' then return;end if;
 seconds:=greatest(0,least(120,floor(extract(epoch from (p_now-c.started_at)))::integer));
 cost:=seconds/2;
 update beta_internal.call_wallets set test_coins=test_coins-cost
 where user_id=c.caller_id and test_coins>=cost;
 if not found then raise exception 'Saldo de ensaio insuficiente' using errcode='P0001';end if;
 update beta_internal.call_sessions set state='ended',closed_at=least(p_now,c.started_at+interval '120 seconds'),
 duration_seconds=seconds,charged_coins=cost where id=c.id;
end $$;
revoke all on function beta_internal.call_settle(uuid,timestamptz) from public,anon,authenticated;

create function beta_internal.call_action(p_thread uuid,p_action text,p_call uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t public.beta_chat_threads%rowtype; c beta_internal.call_sessions%rowtype;
 other_user uuid; current_timepoint timestamptz; seconds integer:=0; balance integer; earned numeric;
 enabled_gate boolean; found_call boolean; session_until timestamptz;
begin
 if p_thread is null or p_action is null or p_action not in('state','request','accept','decline','cancel','end')
 then raise exception 'Ação inválida' using errcode='22023';end if;
 select enabled into enabled_gate from beta_internal.call_release where singleton for share;
 if enabled_gate is distinct from true or not beta_internal.call_ready() then raise exception 'Ensaio indisponível' using errcode='42501';end if;
 select * into t from public.beta_chat_threads where id=p_thread and actor in(requester_id,recipient_id) for share;
 if not found or t.state<>'accepted' or not beta_internal.chat_pair_allowed(t.requester_id,t.recipient_id)
 then raise exception 'Conversa não autorizada' using errcode='42501';end if;
 other_user:=case when t.requester_id=actor then t.recipient_id else t.requester_id end;
 perform beta_internal.chat_check(other_user);
 if not exists(select 1 from beta_internal.call_wallets where user_id=other_user)
 then raise exception 'Perfil fora do ensaio' using errcode='42501';end if;
 -- All actions on the one conversation are serialized, including settlement and duplicate clicks.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_thread::text,71306));
 if not beta_internal.chat_pair_allowed(t.requester_id,t.recipient_id) then raise exception 'Conversa não autorizada' using errcode='42501';end if;
 select * into c from beta_internal.call_sessions where thread_id=p_thread order by requested_at desc,id desc limit 1 for update;
 found_call:=found;
 -- Guard the actual actor after the invitation and row wait, including state/settlement.
 select s.not_after into session_until from auth.sessions s
  where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' for share;
 current_timepoint:=clock_timestamp();
 if not found or (session_until is not null and session_until<=current_timepoint) or not beta_internal.call_ready()
 or not beta_internal.chat_pair_allowed(t.requester_id,t.recipient_id)
 then raise exception 'Sessão de ensaio indisponível' using errcode='42501';end if;
 if found_call and c.state='pending' and c.requested_at+interval '3 minutes'<=current_timepoint then
  update beta_internal.call_sessions set state='expired',closed_at=current_timepoint where id=c.id returning * into c;
 elsif found_call and c.state='active' and c.started_at+interval '120 seconds'<=current_timepoint then
  perform beta_internal.call_settle(c.id,current_timepoint);
  select cs.* into c from beta_internal.call_sessions cs where cs.id=c.id;
 end if;
 if p_action='request' then
  if not found_call or c.state not in ('pending','active') then
   if (select test_coins from beta_internal.call_wallets where user_id=actor)<60
   then raise exception 'Mínimo de 60 moedas fictícias para o ensaio' using errcode='P0001';end if;
   if (select count(*) from beta_internal.call_sessions where caller_id=actor and requested_at>current_timepoint-interval '1 hour')>=15
   then raise exception 'Limite de ensaios por hora' using errcode='P0001';end if;
   insert into beta_internal.call_sessions(thread_id,caller_id,callee_id,requested_at)
   values(p_thread,actor,other_user,current_timepoint) returning * into c;
   found_call:=true;
  end if;
 elsif p_action<>'state' then
  if not found_call or p_call is null or c.id<>p_call then raise exception 'Chamada desatualizada' using errcode='22023';end if;
  if p_action='accept' then
   if actor<>c.callee_id then raise exception 'Somente o destinatário aceita' using errcode='42501';end if;
   if c.state='pending' then
    if (select test_coins from beta_internal.call_wallets where user_id=c.caller_id)<60
    then raise exception 'Saldo de ensaio insuficiente' using errcode='P0001';end if;
    update beta_internal.call_sessions set state='active',started_at=current_timepoint where id=c.id returning * into c;
   elsif c.state<>'active' then raise exception 'Convite encerrado' using errcode='22023';end if;
  elsif p_action='decline' then
   if actor<>c.callee_id then raise exception 'Somente o destinatário recusa' using errcode='42501';end if;
   if c.state='pending' then update beta_internal.call_sessions set state='declined',closed_at=current_timepoint where id=c.id returning * into c;
   elsif c.state<>'declined' then raise exception 'Convite encerrado' using errcode='22023';end if;
  elsif p_action='cancel' then
   if actor<>c.caller_id then raise exception 'Somente quem convidou cancela' using errcode='42501';end if;
   if c.state='pending' then update beta_internal.call_sessions set state='cancelled',closed_at=current_timepoint where id=c.id returning * into c;
   elsif c.state<>'cancelled' then raise exception 'Convite encerrado' using errcode='22023';end if;
  elsif p_action='end' then
   if c.state='active' then
    perform beta_internal.call_settle(c.id,current_timepoint);
    select cs.* into c from beta_internal.call_sessions cs where cs.id=c.id;
   elsif c.state<>'ended' then raise exception 'A chamada não iniciou' using errcode='22023';end if;
  end if;
 end if;
 select test_coins into balance from beta_internal.call_wallets where user_id=actor;
 select coalesce(sum(creator_coins),0) into earned from beta_internal.call_sessions where callee_id=actor and state='ended';
 if not found_call then return jsonb_build_object('call',null,'test_coins',balance,'earned_test_coins',earned);end if;
 if c.state='active' then seconds:=greatest(0,least(120,floor(extract(epoch from (clock_timestamp()-c.started_at)))::integer));
 else seconds:=c.duration_seconds;end if;
 return jsonb_build_object('call',jsonb_build_object('id',c.id,'state',c.state,'is_caller',c.caller_id=actor,
 'seconds',seconds,'estimated_coins',case when c.state='active' then seconds/2 else c.charged_coins end,
 'charged_coins',c.charged_coins,'creator_coins',c.creator_coins,'platform_coins',c.platform_coins),
 'test_coins',balance,'earned_test_coins',earned);
end $$;

-- Safety: disabling this gate or blocking a participant cancels unfinished rehearsals at no charge.
create function beta_internal.call_cancel_on_release() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not new.enabled and old.enabled then
  update beta_internal.call_sessions set state='cancelled',closed_at=clock_timestamp()
  where state in('pending','active');
 end if;
 return new;
end $$;
create trigger call_release_cancel after update of enabled on beta_internal.call_release for each row execute function beta_internal.call_cancel_on_release();
create trigger call_chat_release_cancel after update of enabled on beta_internal.chat_release for each row execute function beta_internal.call_cancel_on_release();
create function beta_internal.call_cancel_on_block() returns trigger
language plpgsql security definer set search_path='' as $$
declare tid uuid;
begin
 for tid in select t.id from public.beta_chat_threads t where
  (t.requester_id=new.blocker_id and t.recipient_id=new.blocked_id) or
  (t.recipient_id=new.blocker_id and t.requester_id=new.blocked_id)
  order by t.id
 loop
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(tid::text,71306));
  update beta_internal.call_sessions set state='cancelled',closed_at=clock_timestamp()
  where thread_id=tid and state in('pending','active');
 end loop;
 return new;
end $$;
create trigger beta_call_cancel_on_block after insert on public.babo_blocks for each row execute function beta_internal.call_cancel_on_block();
revoke all on function beta_internal.call_cancel_on_release(),beta_internal.call_cancel_on_block() from public,anon,authenticated;

-- API wrappers are SECURITY INVOKER, internal functions do explicit authorization.
create function public.beta_call_ready() returns boolean language sql stable set search_path='' as $$select beta_internal.call_ready()$$;
create function public.beta_call_action(p_thread uuid,p_action text,p_call uuid default null) returns jsonb language sql set search_path='' as $$select beta_internal.call_action(p_thread,p_action,p_call)$$;
revoke all on function beta_internal.call_ready(),beta_internal.call_action(uuid,text,uuid),public.beta_call_ready(),public.beta_call_action(uuid,text,uuid) from public,anon,authenticated;
grant execute on function beta_internal.call_ready(),beta_internal.call_action(uuid,text,uuid),public.beta_call_ready(),public.beta_call_action(uuid,text,uuid) to authenticated;
