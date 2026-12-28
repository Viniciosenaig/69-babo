-- Aurora Events: candidate for the isolated Beta only. Run inside a transaction
-- with the same independently verified target marker as BETA-MONETIZACAO-DB.md.
-- The separate release remains OFF; no charge, public stream or external ad is created.
do $$begin
 if current_setting('babo.monetizacao_beta_target',true) is distinct from 'qbqwppcpihcunmdbcodv'
 or to_regclass('monetizacao_beta.mon_orders') is null
 or to_regclass('beta_internal.invites') is null
 or to_regclass('public.bab_payouts') is not null
 or to_regnamespace('babo_internal') is not null
 or not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and (rolsuper or rolbypassrls))
 then raise exception 'Exclusivo ao Beta isolado do 69 BABO'; end if;
end$$;

create table monetizacao_beta.event_release(singleton boolean primary key check(singleton),enabled boolean not null default false);
insert into monetizacao_beta.event_release values(true,false);
create table monetizacao_beta.events (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references monetizacao_beta.mon_orders(id),
 request_id uuid unique not null,
 title text not null check(char_length(title) between 3 and 80),
 starts_at timestamptz not null,
 ends_at timestamptz not null check(ends_at=starts_at+interval '30 minutes'),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 cancelled_at timestamptz,
 cancelled_by uuid references auth.users(id),
 check((cancelled_at is null)=(cancelled_by is null))
);
create unique index events_one_per_campaign on monetizacao_beta.events(campaign_id) where cancelled_at is null;
alter table monetizacao_beta.events enable row level security;
alter table monetizacao_beta.events force row level security;
alter table monetizacao_beta.event_release enable row level security;
alter table monetizacao_beta.event_release force row level security;
revoke all on monetizacao_beta.events,monetizacao_beta.event_release from public,anon,authenticated,service_role;

create function public.beta_aurora_events(p_action text default 'list',p_order uuid default null,p_title text default null,p_start timestamptz default null,p_event uuid default null,p_request uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); admin_ok boolean; hide_ads boolean;
 o monetizacao_beta.mon_orders%rowtype; e monetizacao_beta.events%rowtype; title_ text:=btrim(p_title);
begin
 if actor is null or not monetizacao_beta.mon_eligible(actor)
 or not monetizacao_beta.mon_is_released()
 or not coalesce((select enabled from monetizacao_beta.event_release where singleton for share),false)
 then raise exception 'Eventos Beta indisponíveis' using errcode='42501'; end if;
 admin_ok:=monetizacao_beta.mon_admin_allowed(actor);
 if p_action='list' then
  hide_ads:=exists(select 1 from monetizacao_beta.mon_orders x where x.purchaser=actor and x.kind='vip'
   and 'no_ads'=any(x.benefits) and monetizacao_beta.mon_is_active(x));
  return jsonb_build_object('can_manage',admin_ok,'events',case when hide_ads then '[]'::jsonb else
    coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_at) from (
      select e_.id,e_.title,e_.starts_at,e_.ends_at,o_.subject as sponsor
      from monetizacao_beta.events e_ join monetizacao_beta.mon_orders o_ on o_.id=e_.campaign_id
      where e_.cancelled_at is null and e_.ends_at>now() and o_.kind='ads' and monetizacao_beta.mon_is_active(o_)
       and e_.starts_at>=o_.starts_at and e_.ends_at<=o_.ends_at
      order by e_.starts_at limit 25) q),'[]'::jsonb) end,
   'campaigns',case when admin_ok then coalesce((select jsonb_agg(to_jsonb(q) order by q.ends_at) from (
     select x.id,x.subject,x.ends_at from monetizacao_beta.mon_orders x where x.kind='ads'
      and monetizacao_beta.mon_is_active(x) and x.ends_at>now()+interval '35 minutes'
      and not exists(select 1 from monetizacao_beta.events y where y.campaign_id=x.id and y.cancelled_at is null)
     order by x.ends_at limit 50) q),'[]'::jsonb) else '[]'::jsonb end,
   'managed',case when admin_ok then coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_at) from (
     select y.id,y.title,y.starts_at,y.ends_at,x.subject as sponsor
     from monetizacao_beta.events y join monetizacao_beta.mon_orders x on x.id=y.campaign_id
     where y.cancelled_at is null and y.ends_at>now() order by y.starts_at limit 50) q),'[]'::jsonb) else '[]'::jsonb end);
 end if;
 if not admin_ok then raise exception 'Ação administrativa indisponível' using errcode='42501'; end if;
 if p_action='lookup' then
  if p_request is null then raise exception 'Solicitação inválida' using errcode='22023'; end if;
  select * into e from monetizacao_beta.events where request_id=p_request and created_by=actor;
  if not found then return jsonb_build_object('found',false,'simulated',true); end if;
  return jsonb_build_object('found',true,'id',e.id,'cancelled',(e.cancelled_at is not null),'simulated',true);
 end if;
 if p_action='schedule' then
  if p_order is null or p_request is null or p_start is null or title_ is null
   or char_length(title_) not between 3 and 80 or title_ !~ '^[[:alnum:]À-ÿ][[:alnum:]À-ÿ .&,!()_-]*$'
   then raise exception 'Dados de evento inválidos' using errcode='22023'; end if;
  select * into o from monetizacao_beta.mon_orders where id=p_order for update;
  if not found or o.kind<>'ads' or not monetizacao_beta.mon_is_active(o)
   then raise exception 'Campanha não está ativa' using errcode='55000'; end if;
  select * into e from monetizacao_beta.events where request_id=p_request;
  if found then
   if e.campaign_id<>p_order or e.title<>title_ or e.starts_at<>p_start or e.created_by<>actor
    then raise exception 'Requisição conflitante' using errcode='22023'; end if;
   return jsonb_build_object('id',e.id,'simulated',true);
  end if;
  if p_start<now()+interval '5 minutes' or p_start<o.starts_at
   or p_start+interval '30 minutes'>o.ends_at
   then raise exception 'Evento fora do período da campanha' using errcode='22023'; end if;
  insert into monetizacao_beta.events(campaign_id,request_id,title,starts_at,ends_at,created_by)
   values(p_order,p_request,title_,p_start,p_start+interval '30 minutes',actor) returning * into e;
  return jsonb_build_object('id',e.id,'simulated',true);
 elsif p_action='cancel' then
  update monetizacao_beta.events x set cancelled_at=clock_timestamp(),cancelled_by=actor
   where x.id=p_event and x.cancelled_at is null returning * into e;
  if not found then raise exception 'Evento indisponível' using errcode='55000'; end if;
  return jsonb_build_object('id',e.id,'simulated',true);
 end if;
 raise exception 'Ação inválida' using errcode='22023';
end$$;
revoke all on function public.beta_aurora_events(text,uuid,text,timestamptz,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.beta_aurora_events(text,uuid,text,timestamptz,uuid,uuid) to authenticated;
