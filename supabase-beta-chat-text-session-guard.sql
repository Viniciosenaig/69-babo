-- Incremental chat-text hardening for the verified isolated Beta baseline.
-- No table changes, grants, new rows, messages, or production deployment.
do $$begin
 if current_user<>'postgres' or to_regnamespace('babo_internal') is not null
 or to_regclass('beta_internal.invites') is null or to_regclass('public.beta_chat_threads') is null
 or (select count(*) from pg_proc p join (values
 ('beta_internal.chat_decide(uuid,boolean)','2b07660e0c880f16c69c67189c20cff9','{postgres=X/postgres,authenticated=X/postgres}'),
 ('beta_internal.chat_enabled()','0136b2d1c95b4586ad4f481ed22511b9','{postgres=X/postgres,authenticated=X/postgres}'),
 ('beta_internal.chat_request(uuid)','aedf6f16bfc98ab8703634d7f5703728','{postgres=X/postgres,authenticated=X/postgres}'),
 ('beta_internal.chat_send(uuid,text,uuid)','4ca67308799b3271b9b1f0c5afb057d6','{postgres=X/postgres,authenticated=X/postgres}')
 ) as expected(sig,body_hash,acl) on p.oid=to_regprocedure(expected.sig)
 and md5(p.prosrc)=expected.body_hash and p.proacl::text=expected.acl
 where p.proowner='postgres'::regrole and p.prosecdef and p.proconfig=array['search_path=""'])<>4
 then raise exception 'Unexpected Beta chat baseline';end if;
 if not exists(select 1 from pg_class where oid='public.beta_chat_threads'::regclass and relrowsecurity)
 or not exists(select 1 from pg_class where oid='public.beta_chat_messages'::regclass and relrowsecurity)
 or has_table_privilege('authenticated','public.beta_chat_messages','INSERT')
 or has_table_privilege('authenticated','public.beta_chat_threads','UPDATE')
 then raise exception 'Unexpected chat table permissions';end if;
end$$;

CREATE OR REPLACE FUNCTION beta_internal.chat_decide(p_thread uuid, p_accept boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); t public.beta_chat_threads%rowtype; session_until timestamptz; at_ timestamptz;
begin
 select * into t from public.beta_chat_threads where id=p_thread and recipient_id=auth.uid() for update;
 if not found or t.state<>'pending' or p_accept is null then raise exception 'Solicitação indisponível' using errcode='42501';end if;
 perform beta_internal.chat_check(t.requester_id);
 select s.not_after into session_until from auth.sessions s
  where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' for share;
 at_:=clock_timestamp();
 if not found or (session_until is not null and session_until<=at_) then
  raise exception 'Sessão de chat indisponível' using errcode='42501';end if;
 perform beta_internal.chat_check(t.requester_id);
 update public.beta_chat_threads set state=case when p_accept then 'accepted' else 'declined' end,decided_at=at_ where id=p_thread;
end $function$;

CREATE OR REPLACE FUNCTION beta_internal.chat_enabled()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select coalesce((select enabled from beta_internal.chat_release where singleton),false)
 and exists(select 1 from beta_internal.chat_testers where user_id=(select auth.uid()))
 and exists(select 1 from auth.sessions s where s.user_id=(select auth.uid())
  and s.id::text=auth.jwt()->>'session_id'
  and (s.not_after is null or s.not_after>statement_timestamp())) $function$;

CREATE OR REPLACE FUNCTION beta_internal.chat_request(p_peer uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); result uuid; session_until timestamptz; at_ timestamptz;
begin
 perform beta_internal.chat_check(p_peer);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,71201));
 -- Serialize simultaneous opposite-direction requests before holding the session.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(least(actor,p_peer)::text||':'||greatest(actor,p_peer)::text,71209));
 select s.not_after into session_until from auth.sessions s
  where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' for share;
 at_:=clock_timestamp();
 if not found or (session_until is not null and session_until<=at_) then
  raise exception 'Sessão de chat indisponível' using errcode='42501';end if;
 perform beta_internal.chat_check(p_peer);
 select id into result from public.beta_chat_threads where least(requester_id,recipient_id)=least(actor,p_peer) and greatest(requester_id,recipient_id)=greatest(actor,p_peer);
 if result is not null then return result;end if;
 if (select count(*) from public.beta_chat_threads where requester_id=actor and created_at>at_-interval '1 hour')>=20 then raise exception 'Limite de solicitações' using errcode='P0001';end if;
 insert into public.beta_chat_threads(requester_id,recipient_id,created_at) values(actor,p_peer,at_) on conflict do nothing returning id into result;
 if result is null then select id into result from public.beta_chat_threads where least(requester_id,recipient_id)=least(actor,p_peer) and greatest(requester_id,recipient_id)=greatest(actor,p_peer);end if;
 -- Recheck after any unique/FK wait before returning a newly inserted thread.
 if session_until is not null and session_until<=clock_timestamp() then
  raise exception 'Sessão de chat indisponível' using errcode='42501';end if;
 perform beta_internal.chat_check(p_peer);
 return result;
end $function$;

CREATE OR REPLACE FUNCTION beta_internal.chat_send(p_thread uuid, p_body text, p_reply uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); t public.beta_chat_threads%rowtype; other uuid; result uuid; session_until timestamptz; at_ timestamptz;
begin
 select * into t from public.beta_chat_threads where id=p_thread and actor in (requester_id,recipient_id) for share;
 if not found or t.state<>'accepted' then raise exception 'Conversa não autorizada' using errcode='42501';end if;
 other:=case when t.requester_id=actor then t.recipient_id else t.requester_id end;
 perform beta_internal.chat_check(other);
 if p_body is null or char_length(btrim(p_body)) not between 1 and 2000 then raise exception 'Mensagem inválida' using errcode='22023';end if;
 if p_reply is not null and not exists(select 1 from public.beta_chat_messages where id=p_reply and thread_id=p_thread) then raise exception 'Resposta inválida' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,71202));
 select s.not_after into session_until from auth.sessions s
  where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' for share;
 at_:=clock_timestamp();
 if not found or (session_until is not null and session_until<=at_) then
  raise exception 'Sessão de chat indisponível' using errcode='42501';end if;
 perform beta_internal.chat_check(other);
 if (select count(*) from public.beta_chat_messages where sender_id=actor and created_at>at_-interval '1 minute')>=60 then raise exception 'Limite de mensagens' using errcode='P0001';end if;
 insert into public.beta_chat_messages(thread_id,sender_id,body,reply_to,created_at) values(p_thread,actor,btrim(p_body),p_reply,at_) returning id into result;
 if session_until is not null and session_until<=clock_timestamp() then
  raise exception 'Sessão de chat indisponível' using errcode='42501';end if;
 perform beta_internal.chat_check(other);
 return result;
end $function$;

do $$begin
 if (select count(*) from pg_proc p join (values
 ('beta_internal.chat_decide(uuid,boolean)','{postgres=X/postgres,authenticated=X/postgres}'),
 ('beta_internal.chat_enabled()','{postgres=X/postgres,authenticated=X/postgres}'),
 ('beta_internal.chat_request(uuid)','{postgres=X/postgres,authenticated=X/postgres}'),
 ('beta_internal.chat_send(uuid,text,uuid)','{postgres=X/postgres,authenticated=X/postgres}')
 ) as expected(sig,acl) on p.oid=to_regprocedure(expected.sig) and p.proacl::text=expected.acl
 where p.proowner='postgres'::regrole and p.prosecdef and p.proconfig=array['search_path=""'])<>4
 then raise exception 'Unexpected change in chat function permissions';end if;
end$$;
