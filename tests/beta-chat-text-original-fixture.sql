CREATE OR REPLACE FUNCTION beta_internal.chat_check(p_other uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 declare actor uuid:=auth.uid(); released boolean;
 begin
  select enabled into released from beta_internal.chat_release where singleton for share;
  if released is distinct from true or not coalesce(beta_internal.chat_pair_allowed(actor,p_other),false)
  then raise exception 'Chat indisponível' using errcode='42501'; end if;
 end $function$;

CREATE OR REPLACE FUNCTION beta_internal.chat_decide(p_thread uuid, p_accept boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.beta_chat_threads%rowtype;
begin
 select * into t from public.beta_chat_threads where id=p_thread and recipient_id=auth.uid() for update;
 if not found or t.state<>'pending' or p_accept is null then raise exception 'Solicitação indisponível' using errcode='42501';end if;
 perform beta_internal.chat_check(t.requester_id);
 update public.beta_chat_threads set state=case when p_accept then 'accepted' else 'declined' end,decided_at=now() where id=p_thread;
end $function$;

CREATE OR REPLACE FUNCTION beta_internal.chat_enabled()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select coalesce((select enabled from beta_internal.chat_release where singleton),false)
 and exists(select 1 from beta_internal.chat_testers where user_id=(select auth.uid())) $function$;

CREATE OR REPLACE FUNCTION beta_internal.chat_pair_allowed(p_a uuid, p_b uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select auth.uid()) in (p_a,p_b),false) and p_a is not null and p_b is not null and p_a<>p_b
 and beta_internal.chat_enabled() and beta_internal.beta_status()
 and (select count(*) from beta_internal.chat_testers ct join auth.users u on u.id=ct.user_id
 join beta_internal.invites i on i.email=lower(u.email)
 where ct.user_id in(p_a,p_b) and i.active and u.email_confirmed_at is not null and not u.is_anonymous)=2
 and not exists(select 1 from public.babo_blocks b where (b.blocker_id=p_a and b.blocked_id=p_b) or (b.blocker_id=p_b and b.blocked_id=p_a))
 $function$;

CREATE OR REPLACE FUNCTION beta_internal.chat_request(p_peer uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION beta_internal.chat_send(p_thread uuid, p_body text, p_reply uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.beta_chat_decide(p_thread uuid, p_accept boolean)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select beta_internal.chat_decide(p_thread,p_accept) $function$;

CREATE OR REPLACE FUNCTION public.beta_chat_ready()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select coalesce(beta_internal.beta_status() and beta_internal.chat_enabled(), false) $function$;

CREATE OR REPLACE FUNCTION public.beta_chat_request(p_peer uuid)
 RETURNS uuid
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select beta_internal.chat_request(p_peer) $function$;

CREATE OR REPLACE FUNCTION public.beta_chat_send(p_thread uuid, p_body text, p_reply uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select beta_internal.chat_send(p_thread,p_body,p_reply) $function$;
