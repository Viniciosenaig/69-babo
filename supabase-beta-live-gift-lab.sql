-- Apply ONLY to the existing isolated 69 BABO Beta database.
-- No financial, video, storage or production objects are accessed.
create table beta_internal.live_gift_lab_release (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into beta_internal.live_gift_lab_release values(true,false);
create table beta_internal.live_gift_lab_testers (
 user_id uuid primary key references auth.users(id) on delete cascade
);
create table beta_internal.live_gift_lab_rooms (
 id uuid primary key default gen_random_uuid(),
 host_id uuid not null references auth.users(id) on delete cascade,
 guest_id uuid not null references auth.users(id) on delete cascade,
 state text not null default 'pending' check(state in ('pending','open','ended','cancelled')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '2 hours'),
 ended_at timestamptz,
 check(host_id<>guest_id),
 check((state in ('ended','cancelled'))=(ended_at is not null))
);
create index live_gift_lab_rooms_host_idx on beta_internal.live_gift_lab_rooms(host_id,created_at desc);
create index live_gift_lab_rooms_guest_idx on beta_internal.live_gift_lab_rooms(guest_id,created_at desc);
create table beta_internal.live_gift_lab_events (
 id bigint generated always as identity primary key,
 room_id uuid not null references beta_internal.live_gift_lab_rooms(id) on delete cascade,
 operation_id uuid not null,
 gift_id integer not null check(gift_id in (7,10,17,18)),
 coins integer not null check((gift_id,coins) in ((7,30),(10,100),(17,400),(18,500))),
 created_at timestamptz not null default now(),
 unique(room_id,operation_id)
);
alter table beta_internal.live_gift_lab_release enable row level security;
alter table beta_internal.live_gift_lab_testers enable row level security;
alter table beta_internal.live_gift_lab_rooms enable row level security;
alter table beta_internal.live_gift_lab_events enable row level security;
alter table beta_internal.live_gift_lab_release force row level security;
alter table beta_internal.live_gift_lab_testers force row level security;
alter table beta_internal.live_gift_lab_rooms force row level security;
alter table beta_internal.live_gift_lab_events force row level security;
revoke all on beta_internal.live_gift_lab_release,beta_internal.live_gift_lab_testers,beta_internal.live_gift_lab_rooms,beta_internal.live_gift_lab_events from public,anon,authenticated,service_role;
revoke all on sequence beta_internal.live_gift_lab_events_id_seq from public,anon,authenticated,service_role;

create function beta_internal.live_gift_lab_eligible(p_user uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from beta_internal.live_gift_lab_testers t
 join auth.users u on u.id=t.user_id join beta_internal.invites i on i.email=lower(u.email)
 where t.user_id=p_user and i.active and u.email_confirmed_at is not null and not u.is_anonymous)
$$;
revoke all on function beta_internal.live_gift_lab_eligible(uuid) from public,anon,authenticated,service_role;

create function beta_internal.live_gift_lab_rpc(p_action text,p_room uuid,p_peer text,p_gift integer,p_operation uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); other uuid; enabled_now boolean; ready_now boolean;
 item beta_internal.live_gift_lab_rooms%rowtype; previous integer; value_coins integer; result jsonb; event_id bigint;
 session_until timestamptz; at_ timestamptz;
begin
 select enabled into enabled_now from beta_internal.live_gift_lab_release where singleton for share;
 ready_now:=coalesce(enabled_now,false) and actor is not null and coalesce(beta_internal.beta_status(),false)
  and beta_internal.live_gift_lab_eligible(actor) and exists(
    select 1 from auth.sessions s where s.user_id=actor and s.id::text=auth.jwt()->>'session_id'
     and (s.not_after is null or s.not_after>clock_timestamp()));
 if p_action='ready' then return jsonb_build_object('ready',ready_now); end if;
 if not ready_now then raise exception 'Ensaio LIVE indisponível' using errcode='42501';end if;

 if p_action='list' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into result from (
   select r.id,case when r.state in ('pending','open') and r.expires_at<=clock_timestamp() then 'expired' else r.state end as state,
    case when r.host_id=actor then 'host' else 'guest' end as role,p.username as peer,r.created_at,r.expires_at
   from beta_internal.live_gift_lab_rooms r
   join public.profiles p on p.user_id=case when r.host_id=actor then r.guest_id else r.host_id end
   where (r.host_id=actor or r.guest_id=actor)
    and beta_internal.live_gift_lab_eligible(p.user_id)
    and not exists(select 1 from public.babo_blocks b where (b.blocker_id=actor and b.blocked_id=p.user_id) or (b.blocker_id=p.user_id and b.blocked_id=actor))
   order by r.created_at desc limit 20
  ) x;
  return jsonb_build_object('rooms',result);
 end if;
 if p_action='create' then
  if p_peer is null or p_peer !~ '^[a-z0-9_]{3,24}$' then raise exception 'Perfil indisponível' using errcode='42501';end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,71830));
  -- Recheck the actor after waiting; hold the current session row for the action.
  select s.not_after into session_until from auth.sessions s
   where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' for share;
  at_:=clock_timestamp();
  if not found or (session_until is not null and session_until<=at_) or not beta_internal.live_gift_lab_eligible(actor)
   then raise exception 'Sessão LIVE indisponível' using errcode='42501';end if;
  select p.user_id into other from public.profiles p where p.username=p_peer;
  if other is null or other=actor or not beta_internal.live_gift_lab_eligible(other)
    or exists(select 1 from public.babo_blocks b where (b.blocker_id=actor and b.blocked_id=other) or (b.blocker_id=other and b.blocked_id=actor))
   then raise exception 'Perfil indisponível' using errcode='42501';end if;
  select * into item from beta_internal.live_gift_lab_rooms r where r.host_id=actor and r.state in ('pending','open') and r.expires_at>at_ order by r.created_at desc limit 1;
  if found then
   if item.guest_id<>other then raise exception 'Encerre a sala anterior' using errcode='55000';end if;
   return jsonb_build_object('room_id',item.id);
  end if;
  if (select count(*) from beta_internal.live_gift_lab_rooms r where r.host_id=actor and r.created_at>at_-interval '1 day')>=12 then raise exception 'Limite de ensaios' using errcode='55000';end if;
  insert into beta_internal.live_gift_lab_rooms(host_id,guest_id,created_at,expires_at) values(actor,other,at_,at_+interval '2 hours') returning * into item;
  return jsonb_build_object('room_id',item.id);
 end if;
 if p_action not in ('details','accept','send','end','cancel','leave') or p_action is null then raise exception 'Operação inválida' using errcode='22023';end if;
 -- A single row lock serializes acceptance, sends and termination, including retries.
 select * into item from beta_internal.live_gift_lab_rooms r where r.id=p_room and (r.host_id=actor or r.guest_id=actor) for update;
 if not found then raise exception 'Sala indisponível' using errcode='42501';end if;
 -- Room locking can delay a send or read beyond logout or room expiration.
 select s.not_after into session_until from auth.sessions s
  where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' for share;
 at_:=clock_timestamp();
 if not found or (session_until is not null and session_until<=at_) or not beta_internal.live_gift_lab_eligible(actor)
  then raise exception 'Sessão LIVE indisponível' using errcode='42501';end if;
 other:=case when item.host_id=actor then item.guest_id else item.host_id end;
 if not beta_internal.live_gift_lab_eligible(other) or exists(select 1 from public.babo_blocks b where
   (b.blocker_id=actor and b.blocked_id=other) or (b.blocker_id=other and b.blocked_id=actor))
  then raise exception 'Sala indisponível' using errcode='42501';end if;
 if p_action='details' then
  result:=jsonb_build_object('room_id',item.id,'state',case when item.state in ('pending','open') and item.expires_at<=at_ then 'expired' else item.state end,
      'role',case when item.host_id=actor then 'host' else 'guest' end,'expires_at',item.expires_at);
  if item.state='open' and item.expires_at>at_ then
   result:=result||jsonb_build_object('events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'gift_id',e.gift_id,'coins',e.coins,'created_at',e.created_at) order by e.id) from beta_internal.live_gift_lab_events e where e.room_id=item.id),'[]'::jsonb));
  elsif item.state='ended' and actor=item.host_id then
   -- Final creator result is exact, net only; guest cannot read it.
   result:=result||jsonb_build_object('net_coins',coalesce((select sum(e.coins)::numeric*30/100 from beta_internal.live_gift_lab_events e where e.room_id=item.id),0));
  end if;
  return result;
 end if;
 if p_action='accept' then
  if actor<>item.guest_id or item.state<>'pending' or item.expires_at<=at_ then raise exception 'Convite indisponível' using errcode='42501';end if;
  update beta_internal.live_gift_lab_rooms set state='open' where id=item.id;
 elsif p_action='cancel' then
  if item.state<>'pending' then raise exception 'Convite indisponível' using errcode='42501';end if;
  update beta_internal.live_gift_lab_rooms set state='cancelled',ended_at=at_ where id=item.id;
 elsif p_action in ('end','leave') then
  if item.state<>'open' or (p_action='end' and actor<>item.host_id) or (p_action='leave' and actor<>item.guest_id)
   then raise exception 'Encerramento indisponível' using errcode='42501';end if;
  update beta_internal.live_gift_lab_rooms set state='ended',ended_at=at_ where id=item.id;
 elsif p_action='send' then
  if actor<>item.guest_id or p_operation is null or p_gift is null then raise exception 'Presente indisponível' using errcode='42501';end if;
  value_coins:=case p_gift when 7 then 30 when 10 then 100 when 17 then 400 when 18 then 500 else null end;
  if value_coins is null then raise exception 'Presente inexistente' using errcode='22023';end if;
  select e.id,e.gift_id into event_id,previous from beta_internal.live_gift_lab_events e where e.room_id=item.id and e.operation_id=p_operation;
  if found then
   if previous<>p_gift then raise exception 'Operação incompatível' using errcode='22023';end if;
   return jsonb_build_object('accepted',true,'event_id',event_id,'duplicate',true);
  end if;
  if item.state<>'open' or item.expires_at<=at_ then raise exception 'Sala indisponível' using errcode='42501';end if;
  if (select count(*) from beta_internal.live_gift_lab_events e where e.room_id=item.id)>=60
    or (select count(*) from beta_internal.live_gift_lab_events e where e.room_id=item.id and e.created_at>at_-interval '1 minute')>=15
   then raise exception 'Limite de presentes de teste' using errcode='55000';end if;
  insert into beta_internal.live_gift_lab_events(room_id,operation_id,gift_id,coins,created_at) values(item.id,p_operation,p_gift,value_coins,at_) returning id into event_id;
  return jsonb_build_object('accepted',true,'event_id',event_id,'duplicate',false);
 end if;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function beta_internal.live_gift_lab_rpc(text,uuid,text,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function beta_internal.live_gift_lab_rpc(text,uuid,text,integer,uuid) to authenticated;

-- The exposed wrapper runs as the caller. The internal implementation checks the allowlist,
-- invite, roles, blocks and room ownership on every request.
create function public.beta_live_gift_lab(p_action text,p_room uuid default null,p_peer text default null,p_gift integer default null,p_operation uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
 select beta_internal.live_gift_lab_rpc(p_action,p_room,p_peer,p_gift,p_operation)
$$;
revoke all on function public.beta_live_gift_lab(text,uuid,text,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.beta_live_gift_lab(text,uuid,text,integer,uuid) to authenticated;
-- No seed testers, no activation, no real coins.
