-- 69 BABO official: isolated consent-based text chat. Dark launch, release defaults FALSE.
-- Never remove legacy message/attachment holds as part of this migration.
create table babo_internal.official_chat_release (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into babo_internal.official_chat_release(singleton,enabled) values(true,false);
alter table babo_internal.official_chat_release enable row level security;
revoke all on babo_internal.official_chat_release from public,anon,authenticated;

create table public.babo_chat_threads (
 id uuid primary key default gen_random_uuid(),
 requester_id uuid not null references auth.users(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 state text not null default 'pending' check(state in ('pending','accepted','declined','closed')),
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 accepted_at timestamptz,
 check(requester_id<>recipient_id)
);
create unique index babo_official_chat_pair on public.babo_chat_threads(least(requester_id,recipient_id),greatest(requester_id,recipient_id));
create index babo_official_chat_requester_idx on public.babo_chat_threads(requester_id,created_at desc);
create index babo_official_chat_recipient_idx on public.babo_chat_threads(recipient_id,created_at desc);
create table public.babo_chat_texts (
 id uuid primary key default gen_random_uuid(),
 thread_id uuid not null references public.babo_chat_threads(id) on delete cascade,
 sender_id uuid not null references auth.users(id) on delete cascade,
 body text not null check(char_length(btrim(body)) between 1 and 2000),
 reply_to uuid,
 created_at timestamptz not null default now(),
 unique(thread_id,id),
 foreign key(thread_id,reply_to) references public.babo_chat_texts(thread_id,id) on delete cascade
);
create index babo_chat_texts_thread_time on public.babo_chat_texts(thread_id,created_at,id);
create index babo_chat_texts_sender_time on public.babo_chat_texts(sender_id,created_at desc);
alter table public.babo_chat_threads enable row level security;
alter table public.babo_chat_texts enable row level security;
revoke all on public.babo_chat_threads,public.babo_chat_texts from public,anon,authenticated;
grant select on public.babo_chat_threads,public.babo_chat_texts to authenticated;

create function babo_internal.official_chat_enabled() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select enabled from babo_internal.official_chat_release where singleton),false)
$$;
revoke all on function babo_internal.official_chat_enabled() from public,anon,authenticated;
grant execute on function babo_internal.official_chat_enabled() to authenticated;
-- Eligibility is derived from verified server records, not client metadata.
create function babo_internal.official_chat_eligible(p_user uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join public.babo_identity_cases i on i.user_id=u.id
 where u.id=p_user and u.email_confirmed_at is not null and not u.is_anonymous
 and i.environment='production' and i.access_status in ('age_verified','verified'))
 and not exists(select 1 from public.babo_penalties p where p.target_id=p_user
 and (p.kind='ban' or (p.kind='suspension' and p.expires_at>now())))
$$;
revoke all on function babo_internal.official_chat_eligible(uuid) from public,anon,authenticated;
create function babo_internal.official_chat_ready() returns boolean language sql stable security definer set search_path='' as $$
 select babo_internal.official_chat_enabled() and auth.uid() is not null
 and babo_internal.official_chat_eligible(auth.uid())
 and exists(select 1 from auth.sessions s where s.user_id=auth.uid()
 and s.id=case when coalesce(auth.jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 then (auth.jwt()->>'session_id')::uuid else null end
 and (s.not_after is null or s.not_after>now()))
$$;
revoke all on function babo_internal.official_chat_ready() from public,anon,authenticated;
grant execute on function babo_internal.official_chat_ready() to authenticated;
create function public.babo_official_chat_ready() returns boolean language sql stable security invoker set search_path='' as $$ select babo_internal.official_chat_ready() $$;
revoke all on function public.babo_official_chat_ready() from public,anon,authenticated;
grant execute on function public.babo_official_chat_ready() to authenticated;

-- No admin override: only participants with eligible active sessions may read their threads.
create policy babo_official_chat_own_threads on public.babo_chat_threads for select to authenticated using (
 (select babo_internal.official_chat_ready()) and (select auth.uid()) in (requester_id,recipient_id)
);
create policy babo_official_chat_own_messages on public.babo_chat_texts for select to authenticated using (
 exists(select 1 from public.babo_chat_threads t where t.id=thread_id and t.accepted_at is not null)
);

create function babo_internal.official_chat_check(p_other uuid) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); released boolean;
begin
 select enabled into released from babo_internal.official_chat_release where singleton for share;
 if released is distinct from true or not babo_internal.official_chat_ready() or p_other is null or actor=p_other then raise exception 'Chat indisponível' using errcode='42501';end if;
 if not babo_internal.official_chat_eligible(p_other)
 or not coalesce(babo_internal.can_send_message(p_other),false)
 or exists(select 1 from public.babo_blocks b where (b.blocker_id=actor and b.blocked_id=p_other) or (b.blocked_id=p_other and b.blocker_id=actor)) then raise exception 'Chat indisponível' using errcode='42501';end if;
end $$;
revoke all on function babo_internal.official_chat_check(uuid) from public,anon,authenticated;

create function babo_internal.official_chat_request(p_peer uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid;
begin
 perform babo_internal.official_chat_check(p_peer);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,71201));
 select id into result from public.babo_chat_threads where least(requester_id,recipient_id)=least(actor,p_peer) and greatest(requester_id,recipient_id)=greatest(actor,p_peer);
 if result is not null then return result;end if;
 if (select count(*) from public.babo_chat_threads where requester_id=actor and created_at>now()-interval '1 hour')>=20 then raise exception 'Limite de solicitações' using errcode='P0001';end if;
 insert into public.babo_chat_threads(requester_id,recipient_id) values(actor,p_peer) on conflict do nothing returning id into result;
 if result is null then select id into result from public.babo_chat_threads where least(requester_id,recipient_id)=least(actor,p_peer) and greatest(requester_id,recipient_id)=greatest(actor,p_peer);end if;
 return result;
end $$;
create function babo_internal.official_chat_decide(p_thread uuid,p_accept boolean) returns void language plpgsql security definer set search_path='' as $$
declare t public.babo_chat_threads%rowtype;
begin
 select * into t from public.babo_chat_threads where id=p_thread and recipient_id=auth.uid() for update;
 if not found or t.state<>'pending' or p_accept is null then raise exception 'Solicitação indisponível' using errcode='42501';end if;
 perform babo_internal.official_chat_check(t.requester_id);
 update public.babo_chat_threads set state=case when p_accept then 'accepted' else 'declined' end,decided_at=now(),accepted_at=case when p_accept then now() else null end where id=p_thread;
end $$;
create function babo_internal.official_chat_send(p_thread uuid,p_body text,p_reply uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); t public.babo_chat_threads%rowtype; other uuid; result uuid;
begin
 select * into t from public.babo_chat_threads where id=p_thread and actor in (requester_id,recipient_id) for share;
 if not found or t.state<>'accepted' then raise exception 'Conversa não autorizada' using errcode='42501';end if;
 other:=case when t.requester_id=actor then t.recipient_id else t.requester_id end;
 perform babo_internal.official_chat_check(other);
 if p_body is null or char_length(btrim(p_body)) not between 1 and 2000 then raise exception 'Mensagem inválida' using errcode='22023';end if;
 if p_reply is not null and not exists(select 1 from public.babo_chat_texts where id=p_reply and thread_id=p_thread) then raise exception 'Resposta inválida' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,71202));
 if (select count(*) from public.babo_chat_texts where sender_id=actor and created_at>now()-interval '1 minute')>=60 then raise exception 'Limite de mensagens' using errcode='P0001';end if;
 insert into public.babo_chat_texts(thread_id,sender_id,body,reply_to) values(p_thread,actor,btrim(p_body),p_reply) returning id into result;
 return result;
end $$;

create function public.babo_official_chat_request(p_peer uuid) returns uuid language sql security invoker set search_path='' as $$ select babo_internal.official_chat_request(p_peer) $$;
create function public.babo_official_chat_decide(p_thread uuid,p_accept boolean) returns void language sql security invoker set search_path='' as $$ select babo_internal.official_chat_decide(p_thread,p_accept) $$;
create function public.babo_official_chat_send(p_thread uuid,p_body text,p_reply uuid default null) returns uuid language sql security invoker set search_path='' as $$ select babo_internal.official_chat_send(p_thread,p_body,p_reply) $$;
revoke all on function babo_internal.official_chat_request(uuid),babo_internal.official_chat_decide(uuid,boolean),babo_internal.official_chat_send(uuid,text,uuid),public.babo_official_chat_request(uuid),public.babo_official_chat_decide(uuid,boolean),public.babo_official_chat_send(uuid,text,uuid) from public,anon,authenticated;
grant execute on function babo_internal.official_chat_request(uuid),babo_internal.official_chat_decide(uuid,boolean),babo_internal.official_chat_send(uuid,text,uuid),public.babo_official_chat_request(uuid),public.babo_official_chat_decide(uuid,boolean),public.babo_official_chat_send(uuid,text,uuid) to authenticated;
notify pgrst,'reload schema';
-- Either participant can withdraw consent. Withdrawal never deletes evidence/history.
create function babo_internal.official_chat_close(p_thread uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not babo_internal.official_chat_ready() then raise exception 'Chat indisponível' using errcode='42501';end if;
 update public.babo_chat_threads set state='closed',decided_at=now() where id=p_thread and auth.uid() in (requester_id,recipient_id) and state in ('pending','accepted');
 if not found then raise exception 'Conversa indisponível' using errcode='42501';end if;
end $$;
create function public.babo_official_chat_close(p_thread uuid) returns void language sql security invoker set search_path='' as $$ select babo_internal.official_chat_close(p_thread) $$;
revoke all on function babo_internal.official_chat_close(uuid),public.babo_official_chat_close(uuid) from public,anon,authenticated;
grant execute on function babo_internal.official_chat_close(uuid),public.babo_official_chat_close(uuid) to authenticated;
notify pgrst,'reload schema';
