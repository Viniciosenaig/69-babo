-- Isolated beta-only RTC meter. No real money; separate fictional wallet.
create table beta_internal.rtc_meter_release(singleton boolean primary key default true check(singleton),enabled boolean not null default false);
insert into beta_internal.rtc_meter_release values(true,false);
create table beta_internal.rtc_meter_wallets(user_id uuid primary key references beta_internal.chat_testers(user_id) on delete cascade,available_test_coins integer not null default 300 check(available_test_coins between 0 and 300));
insert into beta_internal.rtc_meter_wallets(user_id) select user_id from beta_internal.chat_testers;
alter table beta_internal.rtc_meter_release enable row level security;
alter table beta_internal.rtc_meter_wallets enable row level security;
revoke all on beta_internal.rtc_meter_release,beta_internal.rtc_meter_wallets from public,anon,authenticated;
alter table beta_internal.rtc_sessions
 add column meter_paid boolean not null default false,
 add column meter_started_at timestamptz,
 add column caller_media_seen timestamptz,
 add column callee_media_seen timestamptz,
 add column meter_seconds integer not null default 0 check(meter_seconds between 0 and 120),
 add column meter_charged integer not null default 0 check(meter_charged between 0 and 60),
 add column meter_creator numeric(12,2) generated always as (meter_charged*0.30) stored,
 add column meter_platform numeric(12,2) generated always as (meter_charged*0.70) stored,
 add constraint rtc_meter_amount_check check(meter_charged=meter_seconds/2 and (meter_paid or (meter_seconds=0 and meter_started_at is null and caller_media_seen is null and callee_media_seen is null)) and (state not in('pending','accepted') or meter_charged=0));

-- Charge only jointly verified media time, never after either last report or the cap.
-- Browser reports are not trusted proof for real payments.
create function beta_internal.rtc_meter_seconds(c beta_internal.rtc_sessions,p_now timestamptz) returns integer
language sql immutable set search_path='' as $$
 select case when not c.meter_paid or c.meter_started_at is null or c.caller_media_seen is null or c.callee_media_seen is null then 0
 else greatest(0,least(120,floor(extract(epoch from (least(p_now,c.caller_media_seen,c.callee_media_seen)-c.meter_started_at)))::integer)) end
$$;
create function beta_internal.rtc_meter_timeout(c beta_internal.rtc_sessions,p_now timestamptz) returns boolean
language sql immutable set search_path='' as $$
 select c.meter_paid and c.meter_started_at is not null and (c.meter_started_at+interval '120 seconds'<=p_now or least(c.caller_media_seen,c.callee_media_seen)+interval '12 seconds'<=p_now)
$$;
-- Row transitions are serialized, including expiry/kill switch/block. Reserve once,
-- refund once, and never debit the previous rehearsal wallet, cash or gift balance.
create function beta_internal.rtc_meter_transition() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.meter_paid then
   if not coalesce((select enabled from beta_internal.rtc_meter_release where singleton),false) or not exists(select 1 from beta_internal.rtc_meter_wallets where user_id=new.callee_id) then raise exception 'Ensaio tarifado indisponível' using errcode='42501';end if;
   update beta_internal.rtc_meter_wallets set available_test_coins=available_test_coins-60 where user_id=new.caller_id and available_test_coins>=60;
   if not found then raise exception 'Mínimo de 60 moedas fictícias' using errcode='P0001';end if;
  end if;
  return new;
 end if;
 if not old.meter_paid then return new;end if;
 if old.state='accepted' and new.state='accepted' and old.meter_started_at is null and new.caller_connected and new.callee_connected and new.caller_media_seen is not null and new.callee_media_seen is not null then
  new.meter_started_at:=clock_timestamp();
 end if;
 if old.state in('pending','accepted') and new.state not in('pending','accepted') then
  new.meter_seconds:=case when new.state in('ended','expired') then beta_internal.rtc_meter_seconds(old,new.closed_at) else 0 end;
  new.meter_charged:=new.meter_seconds/2;
  update beta_internal.rtc_meter_wallets set available_test_coins=available_test_coins+60-new.meter_charged where user_id=old.caller_id;
  -- A revoked tester's wallet may have cascaded away. No credit outside the tester wallet.
 end if;
 return new;
end $$;
create trigger rtc_meter_transition before insert or update on beta_internal.rtc_sessions for each row execute function beta_internal.rtc_meter_transition();
create function beta_internal.rtc_meter_cancel() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.enabled and not new.enabled then update beta_internal.rtc_sessions set state='cancelled',closed_at=clock_timestamp(),offer_sdp=null,answer_sdp=null where meter_paid and state in('pending','accepted');end if;
 return new;
end $$;
create trigger rtc_meter_release_cancel after update of enabled on beta_internal.rtc_meter_release for each row execute function beta_internal.rtc_meter_cancel();
revoke all on function beta_internal.rtc_meter_seconds(beta_internal.rtc_sessions,timestamptz),beta_internal.rtc_meter_timeout(beta_internal.rtc_sessions,timestamptz),beta_internal.rtc_meter_transition(),beta_internal.rtc_meter_cancel() from public,anon,authenticated;

create or replace function beta_internal.rtc_expire() returns void language plpgsql security definer set search_path='' as $$
begin
 update beta_internal.rtc_sessions set state='expired',closed_at=clock_timestamp(),offer_sdp=null,answer_sdp=null
 where (state='pending' and requested_at+interval '180 seconds'<=clock_timestamp())
 or (state='accepted' and (accepted_at+interval '180 seconds'<=clock_timestamp() or beta_internal.rtc_meter_timeout(rtc_sessions,clock_timestamp())
   or (caller_ready and coalesce(caller_seen,accepted_at)+interval '20 seconds'<=clock_timestamp())
   or (callee_ready and coalesce(callee_seen,accepted_at)+interval '20 seconds'<=clock_timestamp())))
 or (state in('pending','accepted') and (
  (meter_paid and not coalesce((select enabled from beta_internal.rtc_meter_release where singleton),false))
  or not coalesce((select enabled from beta_internal.rtc_release where singleton),false)
  or not coalesce((select enabled from beta_internal.chat_release where singleton),false)
  or not exists(select 1 from public.beta_chat_threads t where t.id=thread_id and t.state='accepted')
  or (select count(*) from beta_internal.chat_testers ct join auth.users u on u.id=ct.user_id join beta_internal.invites i on i.email=lower(u.email) where ct.user_id in(caller_id,callee_id) and i.active and u.email_confirmed_at is not null and not u.is_anonymous)<>2
  or exists(select 1 from public.babo_blocks b where (b.blocker_id=caller_id and b.blocked_id=callee_id) or (b.blocker_id=callee_id and b.blocked_id=caller_id))
 ));
end $$;

create or replace function beta_internal.rtc_action(p_thread uuid,p_action text,p_call uuid default null,p_sdp text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();t public.beta_chat_threads%rowtype;c beta_internal.rtc_sessions%rowtype;
 peer uuid;gate boolean;now_at timestamptz;session_until timestamptz;have_call boolean;is_caller boolean;meter_gate boolean;wallet integer;earned numeric;meter jsonb;seconds integer;
begin
 if p_thread is null or p_action is null or p_action not in('state','request','request_paid','accept','accept_paid','decline','cancel','end','ready','offer','answer','ack','connected','meter')
 then raise exception 'Ação inválida' using errcode='22023';end if;
 if p_action in('offer','answer') then
  if p_sdp is null or char_length(p_sdp)>65536 or char_length(p_sdp)<10 or left(p_sdp,3)<>'v=0'
  or position('m=video ' in p_sdp)=0 or position('m=audio ' in p_sdp)=0
  then raise exception 'Sinal inválido' using errcode='22023';end if;
 elsif p_sdp is not null then raise exception 'Sinal inesperado' using errcode='22023';end if;
 select enabled into gate from beta_internal.rtc_release where singleton for share;
 if gate is distinct from true or not beta_internal.rtc_ready() then raise exception 'Transmissão beta indisponível' using errcode='42501';end if;
 select enabled into meter_gate from beta_internal.rtc_meter_release where singleton for share;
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
 or (c.state='accepted' and (c.accepted_at+interval '180 seconds'<=now_at or beta_internal.rtc_meter_timeout(c,now_at)
 or (c.caller_ready and coalesce(c.caller_seen,c.accepted_at)+interval '20 seconds'<=now_at)
 or (c.callee_ready and coalesce(c.callee_seen,c.accepted_at)+interval '20 seconds'<=now_at)))) then
  update beta_internal.rtc_sessions set state='expired',closed_at=now_at,offer_sdp=null,answer_sdp=null where id=c.id returning * into c;
 end if;
 if p_action in('request','request_paid') then
  if p_action='request_paid' and not meter_gate then raise exception 'Ensaio tarifado indisponível' using errcode='42501';end if;
  if have_call and c.state in('pending','accepted') and c.meter_paid<>(p_action='request_paid') then raise exception 'Encerre o ensaio atual antes de mudar a modalidade' using errcode='22023';end if;
  if not have_call or c.state not in('pending','accepted') then
   if (select count(*) from beta_internal.rtc_sessions where caller_id=actor and requested_at>now_at-interval '1 hour')>=15
   then raise exception 'Limite de ensaios' using errcode='P0001';end if;
   insert into beta_internal.rtc_sessions(thread_id,caller_id,callee_id,requested_at,meter_paid) values(p_thread,actor,peer,now_at,p_action='request_paid') returning * into c;
   have_call:=true;
  end if;
 elsif p_action<>'state' then
  if not have_call or p_call is null or p_call<>c.id then raise exception 'Chamada desatualizada' using errcode='22023';end if;
  is_caller:=actor=c.caller_id;
  if p_action in('accept','accept_paid') then
   if c.meter_paid<>(p_action='accept_paid') or (c.meter_paid and not meter_gate) then raise exception 'Aceite explícito da modalidade necessário' using errcode='22023';end if;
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
    if is_caller then update beta_internal.rtc_sessions set caller_connected=true,caller_media_seen=case when meter_paid and not caller_connected then now_at else caller_media_seen end where id=c.id returning * into c;
    else update beta_internal.rtc_sessions set callee_connected=true,callee_media_seen=case when meter_paid and not callee_connected then now_at else callee_media_seen end where id=c.id returning * into c;end if;
   elsif p_action='meter' then
    if not meter_gate or not c.meter_paid or not c.caller_connected or not c.callee_connected or c.meter_started_at is null then raise exception 'Medidor não iniciado' using errcode='22023';end if;
    if is_caller then update beta_internal.rtc_sessions set caller_media_seen=now_at where id=c.id returning * into c;
    else update beta_internal.rtc_sessions set callee_media_seen=now_at where id=c.id returning * into c;end if;
   end if;
  end if;
 end if;
 select available_test_coins into wallet from beta_internal.rtc_meter_wallets where user_id=actor;
 if not have_call then return jsonb_build_object('call',null,'meter_enabled',meter_gate,'meter_balance',wallet);end if;
 is_caller:=actor=c.caller_id;
 if c.state='accepted' then
  if is_caller and c.caller_ready then update beta_internal.rtc_sessions set caller_seen=now_at where id=c.id returning * into c;
  elsif not is_caller and c.callee_ready then update beta_internal.rtc_sessions set callee_seen=now_at where id=c.id returning * into c;end if;
 end if;
 seconds:=case when c.state='accepted' then beta_internal.rtc_meter_seconds(c,clock_timestamp()) else c.meter_seconds end;
 meter:=jsonb_build_object('paid',c.meter_paid,'started',c.meter_started_at is not null,'seconds',seconds,
 'held',case when c.meter_paid and is_caller and c.state in('pending','accepted') then 60 else 0 end,
 'cost',case when is_caller then seconds/2 else null end,
 'net',case when not is_caller then (seconds/2)*0.30 else null end);
 return jsonb_build_object('meter_enabled',meter_gate,'meter_balance',wallet,'meter',meter,'call',jsonb_build_object('id',c.id,'state',c.state,'is_caller',is_caller,
 'my_ready',case when is_caller then c.caller_ready else c.callee_ready end,
 'peer_ready',case when is_caller then c.callee_ready else c.caller_ready end,
 'offer_sent',c.offer_sent,'answer_sent',c.answer_sent,'ack',c.caller_ack,
 'my_connected',case when is_caller then c.caller_connected else c.callee_connected end,
 'peer_connected',case when is_caller then c.callee_connected else c.caller_connected end,
 'remote_sdp',case when c.state='accepted' and c.caller_ready and c.callee_ready then case when is_caller then c.answer_sdp else c.offer_sdp end else null end));
end $$;
