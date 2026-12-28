-- beta only, no real coins or financial accounts. Release stays closed.
create table if not exists beta_internal.chat_media_release(singleton boolean primary key default true check(singleton), enabled boolean not null default false);
insert into beta_internal.chat_media_release(singleton,enabled) values(true,false) on conflict do nothing;
alter table beta_internal.chat_media_release enable row level security;
create table if not exists beta_internal.chat_media_wallets(
 user_id uuid primary key references beta_internal.chat_testers(user_id) on delete cascade,
 test_coins integer not null default 1500 check(test_coins>=0)
);
insert into beta_internal.chat_media_wallets(user_id) select user_id from beta_internal.chat_testers on conflict do nothing;
alter table beta_internal.chat_media_wallets enable row level security;
create table if not exists beta_internal.chat_media_attachments(
 id uuid primary key default gen_random_uuid(),
 thread_id uuid not null references public.beta_chat_threads(id) on delete cascade,
 sender_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('image','video','audio')),
 mime text not null,
 byte_size integer not null check(byte_size between 1 and 52428800),
 object_path text not null unique,
 gift_id integer,
 gift_coins integer not null default 0 check(gift_coins>=0),
 state text not null default 'reserved' check(state in ('reserved','sent')),
 message_id uuid unique references public.beta_chat_messages(id) on delete cascade,
 created_at timestamptz not null default now(),
 sent_at timestamptz,
 check((gift_id is null and gift_coins=0) or (gift_id is not null and gift_coins>0)),
 check(kind<>'video' or gift_coins>0), check(kind<>'audio' or gift_coins=0),
 check((state='reserved' and message_id is null and sent_at is null) or (state='sent' and message_id is not null and sent_at is not null))
);
create index if not exists chat_media_thread_idx on beta_internal.chat_media_attachments(thread_id,state,created_at);
create index if not exists chat_media_sender_idx on beta_internal.chat_media_attachments(sender_id,created_at);
alter table beta_internal.chat_media_attachments enable row level security;
create table if not exists beta_internal.chat_media_unlocks(
 attachment_id uuid primary key references beta_internal.chat_media_attachments(id) on delete cascade,
 payer_id uuid not null references auth.users(id) on delete cascade,
 coins integer not null check(coins>0),
 creator_coins numeric(12,2) generated always as (coins*0.30) stored,
 platform_coins numeric(12,2) generated always as (coins*0.70) stored,
 created_at timestamptz not null default now()
);
alter table beta_internal.chat_media_unlocks enable row level security;
revoke all on beta_internal.chat_media_release,beta_internal.chat_media_wallets,beta_internal.chat_media_attachments,beta_internal.chat_media_unlocks from public,anon,authenticated;
-- A private bucket; no public object URLs or direct anonymous access.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('beta-chat-media','beta-chat-media',false,52428800,array['image/jpeg','image/png','image/webp','video/mp4','video/webm','audio/mpeg','audio/mp4','audio/ogg','audio/webm','audio/wav','audio/x-wav','audio/aac'])
on conflict(id) do nothing;

create or replace function beta_internal.chat_media_ready()
returns boolean language sql stable security definer set search_path=''
as $$ select beta_internal.chat_enabled() and beta_internal.beta_status()
 and coalesce((select enabled from beta_internal.chat_media_release where singleton),false)
 and exists(select 1 from auth.sessions s where s.user_id=(select auth.uid())
    and s.id::text=auth.jwt()->>'session_id'
    and (s.not_after is null or s.not_after>statement_timestamp())) $$;
create or replace function beta_internal.chat_media_thread_allowed(p_thread uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select beta_internal.chat_media_ready() and exists(
 select 1 from public.beta_chat_threads t where t.id=p_thread and t.state='accepted' and (select auth.uid()) in(t.requester_id,t.recipient_id)
 and beta_internal.chat_pair_allowed(t.requester_id,t.recipient_id)
) $$;
create or replace function beta_internal.chat_media_upload_ok(p_path text)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from beta_internal.chat_media_attachments a
 where a.object_path=p_path and a.sender_id=(select auth.uid()) and a.state='reserved'
 and a.created_at>statement_timestamp()-interval '15 minutes' and beta_internal.chat_media_thread_allowed(a.thread_id)) $$;
create or replace function beta_internal.chat_media_read_ok(p_path text)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from beta_internal.chat_media_attachments a where a.object_path=p_path
 and beta_internal.chat_media_thread_allowed(a.thread_id)
 and (a.sender_id=(select auth.uid()) or (a.state='sent' and (a.gift_coins=0 or exists(select 1 from beta_internal.chat_media_unlocks u where u.attachment_id=a.id and u.payer_id=(select auth.uid())))))) $$;
create or replace function beta_internal.chat_media_delete_ok(p_path text)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from beta_internal.chat_media_attachments a where a.object_path=p_path and a.sender_id=(select auth.uid()) and a.state='reserved'
 and beta_internal.chat_media_thread_allowed(a.thread_id)) $$;
drop policy if exists beta_chat_media_insert on storage.objects;
create policy beta_chat_media_insert on storage.objects for insert to authenticated with check(bucket_id='beta-chat-media' and beta_internal.chat_media_upload_ok(name));
drop policy if exists beta_chat_media_select on storage.objects;
create policy beta_chat_media_select on storage.objects for select to authenticated using(bucket_id='beta-chat-media' and beta_internal.chat_media_read_ok(name));
drop policy if exists beta_chat_media_delete on storage.objects;
create policy beta_chat_media_delete on storage.objects for delete to authenticated using(bucket_id='beta-chat-media' and beta_internal.chat_media_delete_ok(name));

create or replace function beta_internal.chat_media_prepare(p_thread uuid,p_mime text,p_size integer,p_gift integer default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
 declare actor uuid:=auth.uid(); media_id uuid:=gen_random_uuid(); extension text; media_kind text; cost integer:=0; object_name text; release_ok boolean; session_until timestamptz; at_ timestamptz;
begin
 select enabled into release_ok from beta_internal.chat_media_release where singleton for share;
 if release_ok is distinct from true or not beta_internal.chat_media_thread_allowed(p_thread) then raise exception 'Anexos indisponíveis' using errcode='42501';end if;
 media_kind:=case when p_mime in ('image/jpeg','image/png','image/webp') then 'image' when p_mime in ('video/mp4','video/webm') then 'video' when p_mime in ('audio/mpeg','audio/mp4','audio/ogg','audio/webm','audio/wav','audio/x-wav','audio/aac') then 'audio' else null end;
 extension:=case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'video/mp4' then 'mp4' when 'video/webm' then 'webm' when 'audio/mpeg' then 'mp3' when 'audio/mp4' then 'm4a' when 'audio/ogg' then 'ogg' when 'audio/webm' then 'webm' when 'audio/wav' then 'wav' when 'audio/x-wav' then 'wav' when 'audio/aac' then 'aac' else null end;
 if media_kind is null or p_size is null or p_size<1 or p_size>(case when media_kind='video' then 52428800 else 15728640 end) then raise exception 'Formato ou tamanho inválido' using errcode='22023';end if;
 if (media_kind='video' and p_gift is null) or (media_kind='audio' and p_gift is not null) then raise exception 'Selecione o presente correto' using errcode='22023';end if;
 if p_gift is not null then
  select coins into cost from beta_internal.payout_lab_gifts where gift_id=p_gift and gift_id in(7,10,17,18);
  if not found or cost<=0 then raise exception 'Presente inválido' using errcode='22023';end if;
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,71203));
 -- Recheck after competing reservations; hold the actor's current session through the write.
 select s.not_after into session_until from auth.sessions s
  where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' for share;
 at_:=clock_timestamp();
 if not found or (session_until is not null and session_until<=at_) or not beta_internal.chat_media_thread_allowed(p_thread)
  then raise exception 'Sessão de mídia indisponível' using errcode='42501';end if;
 if (select count(*) from beta_internal.chat_media_attachments where sender_id=actor and created_at>at_-interval '1 hour')>=20 then raise exception 'Limite de anexos de teste' using errcode='P0001';end if;
 object_name:=actor::text||'/'||media_id::text||'.'||extension;
 insert into beta_internal.chat_media_attachments(id,thread_id,sender_id,kind,mime,byte_size,object_path,gift_id,gift_coins,created_at)
 values(media_id,p_thread,actor,media_kind,p_mime,p_size,object_name,p_gift,cost,at_);
 return jsonb_build_object('id',media_id,'path',object_name);
end $$;
create or replace function beta_internal.chat_media_finish(p_attachment uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
 declare a beta_internal.chat_media_attachments%rowtype; result uuid; metadata jsonb; release_ok boolean; t public.beta_chat_threads%rowtype; session_until timestamptz; at_ timestamptz;
begin
 select enabled into release_ok from beta_internal.chat_media_release where singleton for share;
 select * into a from beta_internal.chat_media_attachments where id=p_attachment and sender_id=auth.uid() for update;
 if not found or release_ok is distinct from true or not beta_internal.chat_media_thread_allowed(a.thread_id) then raise exception 'Anexo não autorizado' using errcode='42501';end if;
 select * into t from public.beta_chat_threads where id=a.thread_id for share;
 if not found or t.state<>'accepted' or not beta_internal.chat_pair_allowed(t.requester_id,t.recipient_id)
  then raise exception 'Conversa indisponível' using errcode='42501';end if;
 select s.not_after into session_until from auth.sessions s
  where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id' for share;
 at_:=clock_timestamp();
 if not found or (session_until is not null and session_until<=at_) or not beta_internal.chat_media_thread_allowed(a.thread_id)
  then raise exception 'Sessão de mídia indisponível' using errcode='42501';end if;
 if a.state='sent' then return a.message_id;end if;
 if a.created_at<=at_-interval '15 minutes'  then raise exception 'Reserva expirada' using errcode='22023';end if;
 select o.metadata into metadata from storage.objects o where o.bucket_id='beta-chat-media' and o.name=a.object_path;
 if not found or metadata->>'mimetype' is distinct from a.mime or coalesce(metadata->>'size','') !~ '^[0-9]+$' then raise exception 'Arquivo ausente ou inválido' using errcode='22023';end if;
 if (metadata->>'size')::numeric<>a.byte_size then raise exception 'Tamanho diferente do reservado' using errcode='22023';end if;
 insert into public.beta_chat_messages(thread_id,sender_id,body) values(a.thread_id,a.sender_id,
 case a.kind when 'image' then 'Foto fictícia' when 'video' then 'Vídeo fictício' else 'Áudio fictício' end) returning id into result;
 update beta_internal.chat_media_attachments set state='sent',message_id=result,sent_at=at_ where id=a.id;
 return result;
end $$;
create or replace function beta_internal.chat_media_list(p_thread uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$ declare result jsonb; actor uuid:=auth.uid();begin
 if not beta_internal.chat_media_thread_allowed(p_thread) then raise exception 'Conversas indisponíveis' using errcode='42501';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'message_id',a.message_id,'kind',a.kind,'gift_id',a.gift_id,'gift_coins',a.gift_coins,'is_mine',a.sender_id=actor,'unlocked',a.sender_id=actor or a.gift_coins=0 or u.payer_id=actor,
 'path',case when a.sender_id=actor or a.gift_coins=0 or u.payer_id=actor then a.object_path else null end) order by a.created_at),'[]'::jsonb) into result
 from beta_internal.chat_media_attachments a left join beta_internal.chat_media_unlocks u on u.attachment_id=a.id
 where a.thread_id=p_thread and a.state='sent';
 return result;end $$;
create or replace function beta_internal.chat_media_balance()
returns jsonb language plpgsql stable security definer set search_path=''
as $$ declare actor uuid:=auth.uid(); coins integer; earned numeric; begin
 if not beta_internal.chat_media_ready() then raise exception 'Saldo de teste indisponível' using errcode='42501';end if;
 select test_coins into coins from beta_internal.chat_media_wallets where user_id=actor;
 select coalesce(sum(u.creator_coins),0) into earned from beta_internal.chat_media_unlocks u join beta_internal.chat_media_attachments a on a.id=u.attachment_id where a.sender_id=actor;
 return jsonb_build_object('test_coins',coins,'earned_test_coins',earned);
end $$;
create or replace function beta_internal.chat_media_unlock(p_attachment uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
 declare actor uuid:=auth.uid(); a beta_internal.chat_media_attachments%rowtype; coins integer; release_ok boolean; session_until timestamptz;
begin
 select enabled into release_ok from beta_internal.chat_media_release where singleton for share;
 select * into a from beta_internal.chat_media_attachments where id=p_attachment for update;
 if not found or release_ok is distinct from true or a.sender_id=actor or a.state<>'sent' or a.gift_coins<=0 or not beta_internal.chat_media_thread_allowed(a.thread_id) then raise exception 'Presente não autorizado' using errcode='42501';end if;
 -- Serialize on the wallet before rechecking the session; a logout during
 -- the wait must not produce a debit or disclose a previous paid receipt.
 select test_coins into coins from beta_internal.chat_media_wallets where user_id=actor for update;
 if not found then raise exception 'Saldo de teste indisponível' using errcode='42501';end if;
 select s.not_after into session_until from auth.sessions s
  where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' for share;
 if not found or (session_until is not null and session_until<=clock_timestamp()) or not beta_internal.chat_media_thread_allowed(a.thread_id)
  then raise exception 'Sessão de mídia indisponível' using errcode='42501';end if;
 if exists(select 1 from beta_internal.chat_media_unlocks u where u.attachment_id=a.id and u.payer_id=actor) then
  return jsonb_build_object('unlocked',true,'duplicate',true,'test_coins',coins);
 end if;
 update beta_internal.chat_media_wallets set test_coins=test_coins-a.gift_coins where user_id=actor and test_coins>=a.gift_coins returning test_coins into coins;
 if not found then raise exception 'Moedas fictícias insuficientes' using errcode='P0001';end if;
 insert into beta_internal.chat_media_unlocks(attachment_id,payer_id,coins) values(a.id,actor,a.gift_coins);
 return jsonb_build_object('unlocked',true,'duplicate',false,'test_coins',coins);
end $$;
-- API wrappers are invokers; all permission checks are inside non-exposed schema.
create or replace function public.beta_chat_media_ready() returns boolean language sql stable set search_path='' as $$select beta_internal.chat_media_ready()$$;
create or replace function public.beta_chat_media_prepare(p_thread uuid,p_mime text,p_size integer,p_gift integer default null) returns jsonb language sql set search_path='' as $$select beta_internal.chat_media_prepare(p_thread,p_mime,p_size,p_gift)$$;
create or replace function public.beta_chat_media_finish(p_attachment uuid) returns uuid language sql set search_path='' as $$select beta_internal.chat_media_finish(p_attachment)$$;
create or replace function public.beta_chat_media_list(p_thread uuid) returns jsonb language sql stable set search_path='' as $$select beta_internal.chat_media_list(p_thread)$$;
create or replace function public.beta_chat_media_balance() returns jsonb language sql stable set search_path='' as $$select beta_internal.chat_media_balance()$$;
create or replace function public.beta_chat_media_unlock(p_attachment uuid) returns jsonb language sql set search_path='' as $$select beta_internal.chat_media_unlock(p_attachment)$$;
revoke all on function beta_internal.chat_media_ready(),beta_internal.chat_media_thread_allowed(uuid),beta_internal.chat_media_upload_ok(text),beta_internal.chat_media_read_ok(text),beta_internal.chat_media_delete_ok(text),beta_internal.chat_media_prepare(uuid,text,integer,integer),beta_internal.chat_media_finish(uuid),beta_internal.chat_media_list(uuid),beta_internal.chat_media_balance(),beta_internal.chat_media_unlock(uuid) from public,anon,authenticated;
grant execute on function beta_internal.chat_media_ready(),beta_internal.chat_media_upload_ok(text),beta_internal.chat_media_read_ok(text),beta_internal.chat_media_delete_ok(text),beta_internal.chat_media_prepare(uuid,text,integer,integer),beta_internal.chat_media_finish(uuid),beta_internal.chat_media_list(uuid),beta_internal.chat_media_balance(),beta_internal.chat_media_unlock(uuid) to authenticated;
revoke all on function public.beta_chat_media_ready(),public.beta_chat_media_prepare(uuid,text,integer,integer),public.beta_chat_media_finish(uuid),public.beta_chat_media_list(uuid),public.beta_chat_media_balance(),public.beta_chat_media_unlock(uuid) from public,anon,authenticated;
grant execute on function public.beta_chat_media_ready(),public.beta_chat_media_prepare(uuid,text,integer,integer),public.beta_chat_media_finish(uuid),public.beta_chat_media_list(uuid),public.beta_chat_media_balance(),public.beta_chat_media_unlock(uuid) to authenticated;
