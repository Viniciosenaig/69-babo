-- Incremental Aurora Events security patch. Only the verified isolated Beta.
-- Preserve both gates and all tables, balances and campaign/event history.
do $$begin
 if current_user<>'postgres' or to_regnamespace('babo_internal') is not null
 or to_regclass('public.bab_payouts') is not null or to_regclass('beta_internal.invites') is null
 or to_regclass('monetizacao_beta.event_release') is null
 or (select enabled from monetizacao_beta.event_release where singleton) is distinct from false
 or not exists(select 1 from pg_proc where oid=to_regprocedure('monetizacao_beta.event_api(text,uuid,text,timestamptz,uuid,uuid)')
 and md5(prosrc)='a80ec73e777a49c6c9b0e9949c5bf18b' and proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
 and prosecdef and proowner='postgres'::regrole and proconfig=array['search_path=""'])
 or not exists(select 1 from pg_proc where oid=to_regprocedure('public.beta_aurora_events(text,uuid,text,timestamptz,uuid,uuid)')
 and not prosecdef and md5(prosrc)='8344f4050ba28cf16a600caac7350954' and proacl::text='{postgres=X/postgres,authenticated=X/postgres}')
 or (select count(*) from pg_class where oid in ('monetizacao_beta.events'::regclass,'monetizacao_beta.event_release'::regclass,'monetizacao_beta.mon_orders'::regclass)
 and relrowsecurity and relforcerowsecurity and relacl::text='{postgres=arwdDxtm/postgres}')<>3
 then raise exception 'Unexpected closed Beta Events baseline';end if;
end$$;
CREATE OR REPLACE FUNCTION monetizacao_beta.event_api(p_action text DEFAULT 'list'::text, p_order uuid DEFAULT NULL::uuid, p_title text DEFAULT NULL::text, p_start timestamp with time zone DEFAULT NULL::timestamp with time zone, p_event uuid DEFAULT NULL::uuid, p_request uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$

declare actor uuid:=auth.uid(); admin_ok boolean; hide_ads boolean;
 o monetizacao_beta.mon_orders%rowtype; e monetizacao_beta.events%rowtype;
 title_ text:=btrim(p_title); session_until timestamptz; at_ timestamptz; campaign uuid;
begin
 -- Fast rejection before taking locks. The real session, not just its JWT, is required.
 if current_setting('transaction_isolation')<>'read committed'
 or actor is null or not monetizacao_beta.mon_eligible(actor)
 or not exists(select 1 from auth.sessions s where s.user_id=actor
    and s.id::text=auth.jwt()->>'session_id'
    and (s.not_after is null or s.not_after>clock_timestamp()))
 then raise exception 'Eventos Beta indisponíveis' using errcode='42501'; end if;
 -- Match the monetization release lock order and keep both switches unchanged.
 if not coalesce((select enabled from monetizacao_beta.mon_release where singleton for share),false)
 then raise exception 'Eventos Beta indisponíveis' using errcode='42501'; end if;
 if not coalesce((select enabled from monetizacao_beta.event_release where singleton for share),false)
 then raise exception 'Eventos Beta indisponíveis' using errcode='42501'; end if;
 admin_ok:=monetizacao_beta.mon_admin_allowed(actor);

 if p_action='list' then
  -- A list with administrative details requires a still-verified factor.
  if admin_ok then
   select s.not_after into session_until from auth.sessions s
    join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id and f.status='verified'
    join auth.users u on u.id=s.user_id
    join beta_internal.invites i on i.email=lower(u.email) and i.active and i.moderator
    where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' and s.aal='aal2' for share of s,f,i;
   admin_ok:=found and (session_until is null or session_until>clock_timestamp())
    and monetizacao_beta.mon_admin_allowed(actor);
  end if;
  select s.not_after into session_until from auth.sessions s
   where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' for share;
  at_:=clock_timestamp();
  if not found or (session_until is not null and session_until<=at_) or not monetizacao_beta.mon_eligible(actor)
   then raise exception 'Sessão de eventos indisponível' using errcode='42501'; end if;
  admin_ok:=admin_ok and monetizacao_beta.mon_admin_allowed(actor);
  hide_ads:=exists(select 1 from monetizacao_beta.mon_orders x where x.purchaser=actor and x.kind='vip'
   and 'no_ads'=any(x.benefits) and x.status='active' and x.starts_at<=at_ and x.ends_at>at_);
  return jsonb_build_object('can_manage',admin_ok,'events',case when hide_ads then '[]'::jsonb else
    coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_at) from (
      select e_.id,e_.title,e_.starts_at,e_.ends_at,o_.subject as sponsor
      from monetizacao_beta.events e_ join monetizacao_beta.mon_orders o_ on o_.id=e_.campaign_id
      where e_.cancelled_at is null and e_.ends_at>at_ and o_.kind='ads' and o_.status='active'
       and o_.starts_at<=at_ and o_.ends_at>at_ and monetizacao_beta.mon_eligible(o_.purchaser)
       and e_.starts_at>=o_.starts_at and e_.ends_at<=o_.ends_at
      order by e_.starts_at limit 25) q),'[]'::jsonb) end,
   'campaigns',case when admin_ok then coalesce((select jsonb_agg(to_jsonb(q) order by q.ends_at) from (
     select x.id,x.subject,x.ends_at from monetizacao_beta.mon_orders x where x.kind='ads' and x.status='active'
      and x.starts_at<=at_ and x.ends_at>at_+interval '35 minutes' and monetizacao_beta.mon_eligible(x.purchaser)
      and not exists(select 1 from monetizacao_beta.events y where y.campaign_id=x.id and y.cancelled_at is null)
     order by x.ends_at limit 50) q),'[]'::jsonb) else '[]'::jsonb end,
   'managed',case when admin_ok then coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_at) from (
     select y.id,y.title,y.starts_at,y.ends_at,x.subject as sponsor
     from monetizacao_beta.events y join monetizacao_beta.mon_orders x on x.id=y.campaign_id
     where y.cancelled_at is null and y.ends_at>at_ order by y.starts_at limit 50) q),'[]'::jsonb) else '[]'::jsonb end);
 end if;
 if not admin_ok then raise exception 'Ação administrativa indisponível' using errcode='42501'; end if;
 -- Take potentially contended resource locks BEFORE the final MFA/session check.
 if p_action='lookup' then
  if p_request is null then raise exception 'Solicitação inválida' using errcode='22023'; end if;
 elsif p_action='schedule' then
  if p_order is null or p_request is null or p_start is null or title_ is null
   or char_length(title_) not between 3 and 80 or title_ !~ '^[[:alnum:]À-ÿ][[:alnum:]À-ÿ .&,!()_-]*$'
   then raise exception 'Dados de evento inválidos' using errcode='22023'; end if;
  -- The request UUID is global: serialize duplicates even across campaigns.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request::text,690028));
  select * into o from monetizacao_beta.mon_orders where id=p_order for update;
  if not found then raise exception 'Campanha não está ativa' using errcode='55000'; end if;
 elsif p_action='cancel' then
  select x.campaign_id into campaign from monetizacao_beta.events x where x.id=p_event;
  if not found then raise exception 'Evento indisponível' using errcode='55000'; end if;
  -- Same campaign-before-event ordering as scheduling; retain cancellation of revoked campaigns.
  perform 1 from monetizacao_beta.mon_orders where id=campaign for update;
  select * into e from monetizacao_beta.events x where x.id=p_event and x.cancelled_at is null for update;
  if not found then raise exception 'Evento indisponível' using errcode='55000'; end if;
 else raise exception 'Ação inválida' using errcode='22023'; end if;
 select s.not_after into session_until from auth.sessions s
  join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id and f.status='verified'
  join auth.users u on u.id=s.user_id
  join beta_internal.invites i on i.email=lower(u.email) and i.active and i.moderator
  where s.user_id=actor and s.id::text=auth.jwt()->>'session_id' and s.aal='aal2' for share of s,f,i;
 at_:=clock_timestamp();
 if not found or (session_until is not null and session_until<=at_)
 or not monetizacao_beta.mon_eligible(actor) or not monetizacao_beta.mon_admin_allowed(actor)
 then raise exception 'Administração de eventos indisponível' using errcode='42501'; end if;
 if p_action='lookup' then
  select * into e from monetizacao_beta.events where request_id=p_request and created_by=actor;
  if not found then return jsonb_build_object('found',false,'simulated',true); end if;
  return jsonb_build_object('found',true,'id',e.id,'cancelled',(e.cancelled_at is not null),'simulated',true);
 elsif p_action='schedule' then
  if o.kind<>'ads' or o.status<>'active' or o.starts_at is null or o.ends_at is null
   or o.starts_at>at_ or o.ends_at<=at_ or not monetizacao_beta.mon_eligible(o.purchaser)
   then raise exception 'Campanha não está ativa' using errcode='55000'; end if;
  select * into e from monetizacao_beta.events where request_id=p_request;
  if found then
   if e.campaign_id<>p_order or e.title<>title_ or e.starts_at<>p_start or e.created_by<>actor
    then raise exception 'Requisição conflitante' using errcode='22023'; end if;
   return jsonb_build_object('id',e.id,'simulated',true);
  end if;
  if p_start<at_+interval '5 minutes' or p_start<o.starts_at
   or p_start+interval '30 minutes'>o.ends_at
   then raise exception 'Evento fora do período da campanha' using errcode='22023'; end if;
  insert into monetizacao_beta.events(campaign_id,request_id,title,starts_at,ends_at,created_by)
   values(p_order,p_request,title_,p_start,p_start+interval '30 minutes',actor) returning * into e;
  if (session_until is not null and session_until<=clock_timestamp()) or not monetizacao_beta.mon_eligible(actor)
   then raise exception 'Administração de eventos indisponível' using errcode='42501'; end if;
  if p_start<clock_timestamp()+interval '5 minutes' or not monetizacao_beta.mon_eligible(o.purchaser)
   then raise exception 'Evento fora do período da campanha' using errcode='22023'; end if;
  return jsonb_build_object('id',e.id,'simulated',true);
 elsif p_action='cancel' then
  update monetizacao_beta.events x set cancelled_at=at_,cancelled_by=actor
   where x.id=p_event and x.cancelled_at is null returning * into e;
  if not found then raise exception 'Evento indisponível' using errcode='55000'; end if;
  if (session_until is not null and session_until<=clock_timestamp()) or not monetizacao_beta.mon_eligible(actor)
   then raise exception 'Administração de eventos indisponível' using errcode='42501'; end if;
  return jsonb_build_object('id',e.id,'simulated',true);
 end if;
 raise exception 'Ação inválida' using errcode='22023';
end$function$;

do $$begin
 if (select enabled from monetizacao_beta.event_release where singleton) is distinct from false
 or not exists(select 1 from pg_proc where oid='monetizacao_beta.event_api(text,uuid,text,timestamptz,uuid,uuid)'::regprocedure
 and prosecdef and proacl::text='{postgres=X/postgres,authenticated=X/postgres}' and proowner='postgres'::regrole and proconfig=array['search_path=""'])
 or has_function_privilege('anon','public.beta_aurora_events(text,uuid,text,timestamptz,uuid,uuid)','EXECUTE')
 or has_table_privilege('authenticated','monetizacao_beta.events','SELECT')
 or has_table_privilege('authenticated','monetizacao_beta.events','INSERT')
 or has_table_privilege('authenticated','monetizacao_beta.events','UPDATE')
 then raise exception 'Unexpected changes in Events privileges';end if;
end$$;
