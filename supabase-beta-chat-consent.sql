-- Beta isolated Supabase only. No changes to main or commercial operations.
create table beta_internal.chat_release (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into beta_internal.chat_release(singleton,enabled) values(true,false);
alter table beta_internal.chat_release enable row level security;
revoke all on beta_internal.chat_release from public,anon,authenticated;

create table public.beta_chat_threads (
 id uuid primary key default gen_random_uuid(),
 requester_id uuid not null references auth.users(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 state text not null default 'pending' check(state in ('pending','accepted','declined')),
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 check(requester_id<>recipient_id)
);
create unique index beta_chat_pair on public.beta_chat_threads(least(requester_id,recipient_id),greatest(requester_id,recipient_id));
create index beta_chat_requester_idx on public.beta_chat_threads(requester_id,created_at desc);
create index beta_chat_recipient_idx on public.beta_chat_threads(recipient_id,created_at desc);
create table public.beta_chat_messages (
 id uuid primary key default gen_random_uuid(),
 thread_id uuid not null references public.beta_chat_threads(id) on delete cascade,
 sender_id uuid not null references auth.users(id) on delete cascade,
 body text not null check(char_length(btrim(body)) between 1 and 2000),
 reply_to uuid,
 created_at timestamptz not null default now(),
 unique(thread_id,id),
 foreign key(thread_id,reply_to) references public.beta_chat_messages(thread_id,id) on delete cascade
);
create index beta_chat_messages_thread_time on public.beta_chat_messages(thread_id,created_at,id);
create index beta_chat_messages_sender_time on public.beta_chat_messages(sender_id,created_at desc);
alter table public.beta_chat_threads enable row level security;
alter table public.beta_chat_messages enable row level security;
revoke all on public.beta_chat_threads,public.beta_chat_messages from public,anon,authenticated;
grant select on public.beta_chat_threads,public.beta_chat_messages to authenticated;

create function beta_internal.chat_enabled() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select enabled from beta_internal.chat_release where singleton),false)
$$;
revoke all on function beta_internal.chat_enabled() from public,anon,authenticated;
grant execute on function beta_internal.chat_enabled() to authenticated;
create policy beta_chat_own_threads on public.beta_chat_threads for select to authenticated using (
 (select beta_internal.chat_enabled()) and (select beta_internal.beta_status()) and (select auth.uid()) in (requester_id,recipient_id)
);
create policy beta_chat_own_messages on public.beta_chat_messages for select to authenticated using (
 exists(select 1 from public.beta_chat_threads t where t.id=thread_id and t.state='accepted')
);

create function beta_internal.chat_check(p_other uuid) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); released boolean;
begin
 select enabled into released from beta_internal.chat_release where singleton for share;
 if released is distinct from true or actor is null or not coalesce(beta_internal.beta_status(),false) or p_other is null or actor=p_other then raise exception 'Chat indisponível' using errcode='42501';end if;
 if not exists(select 1 from auth.users u join beta_internal.invites i on i.email=lower(u.email) where u.id=p_other and i.active and u.email_confirmed_at is not null and not u.is_anonymous)
 or exists(select 1 from public.babo_blocks b where (b.blocker_id=actor and b.blocked_id=p_other) or (b.blocker_id=p_other and b.blocked_id=actor)) then raise exception 'Chat indisponível' using errcode='42501';end if;
end $$;
revoke all on function beta_internal.chat_check(uuid) from public,anon,authenticated;

create function beta_internal.chat_request(p_peer uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid;
begin
 perform beta_internal.chat_check(p_peer);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,71201));
 select id into result from public.beta_chat_threads where least(requester_id,recipient_id)=least(actor,p_peer) and greatest(requester_id,recipient_id)=greatest(actor,p_peer);
 if result is not null then return result;end if;
 if (select count(*) from public.beta_chat_threads where requester_id=actor and created_at>now()-interval '1 hour')>=20 then raise exception 'Limite de solicitações' using errcode='P0001';end if;
 insert into public.beta_chat_threads(requester_id,recipient_id) values(actor,p_peer) on conflict do nothing returning id into result;
 if result is null then select id into result from public.beta_chat_threads where least(requester_id,recipient_id)=least(actor,p_peer) and greatest(requester_id,recipient_id)=greatest(actor,p_peer);end if;
 return result;
end $$;
create function beta_internal.chat_decide(p_thread uuid,p_accept boolean) returns void language plpgsql security definer set search_path='' as $$
declare t public.beta_chat_threads%rowtype;
begin
 select * into t from public.beta_chat_threads where id=p_thread and recipient_id=auth.uid() for update;
 if not found or t.state<>'pending' or p_accept is null then raise exception 'Solicitação indisponível' using errcode='42501';end if;
 perform beta_internal.chat_check(t.requester_id);
 update public.beta_chat_threads set state=case when p_accept then 'accepted' else 'declined' end,decided_at=now() where id=p_thread;
end $$;
create function beta_internal.chat_send(p_thread uuid,p_body text,p_reply uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t public.beta_chat_threads%rowtype; other uuid; result uuid;
begin
 select * into t from public.beta_chat_threads where id=p_thread and actor in (requester_id,recipient_id) for share;
 if not found or t.state<>'accepted' then raise exception 'Conversa não autorizada' using errcode='42501';end if;
 other:=case when t.requester_id=actor then t.recipient_id else t.requester_id end;
 perform beta_internal.chat_check(other);
 if p_body is null or char_length(btrim(p_body)) not between 1 and 2000 then raise exception 'Mensagem inválida' using errcode='22023';end if;
 if p_reply is not null and not exists(select 1 from public.beta_chat_messages where id=p_reply and thread_id=p_thread) then raise exception 'Resposta inválida' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,71202));
 if (select count(*) from public.beta_chat_messages where sender_id=actor and created_at>now()-interval '1 minute')>=60 then raise exception 'Limite de mensagens' using errcode='P0001';end if;
 insert into public.beta_chat_messages(thread_id,sender_id,body,reply_to) values(p_thread,actor,btrim(p_body),p_reply) returning id into result;
 return result;
end $$;

create function public.beta_chat_request(p_peer uuid) returns uuid language sql security invoker set search_path='' as $$ select beta_internal.chat_request(p_peer) $$;
create function public.beta_chat_decide(p_thread uuid,p_accept boolean) returns void language sql security invoker set search_path='' as $$ select beta_internal.chat_decide(p_thread,p_accept) $$;
create function public.beta_chat_send(p_thread uuid,p_body text,p_reply uuid default null) returns uuid language sql security invoker set search_path='' as $$ select beta_internal.chat_send(p_thread,p_body,p_reply) $$;
revoke all on function beta_internal.chat_request(uuid),beta_internal.chat_decide(uuid,boolean),beta_internal.chat_send(uuid,text,uuid),public.beta_chat_request(uuid),public.beta_chat_decide(uuid,boolean),public.beta_chat_send(uuid,text,uuid) from public,anon,authenticated;
grant execute on function beta_internal.chat_request(uuid),beta_internal.chat_decide(uuid,boolean),beta_internal.chat_send(uuid,text,uuid),public.beta_chat_request(uuid),public.beta_chat_decide(uuid,boolean),public.beta_chat_send(uuid,text,uuid) to authenticated;
notify pgrst,'reload schema';