-- 69 BABO: test-only candidate. Never apply to the official project.
-- Run only with the project checked independently and with the transaction-local
-- target marker described in BETA-MONETIZACAO-DB.md. The QA release starts OFF.
do $$begin
 if current_setting('babo.monetizacao_beta_target',true) is distinct from 'qbqwppcpihcunmdbcodv'
 or to_regclass('beta_internal.rtc_pair_release') is null
 or to_regclass('beta_internal.invites') is null
 or to_regclass('beta_internal.payout_lab_creators') is null
 or to_regclass('public.bab_payouts') is not null
 or to_regnamespace('babo_internal') is not null
 or not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and (rolsuper or rolbypassrls))
 then raise exception 'Exclusivo ao Beta isolado do 69 BABO'; end if;
end$$;

create schema monetizacao_beta;
revoke all on schema monetizacao_beta from public,anon,authenticated,service_role;

create table monetizacao_beta.mon_release (
 singleton boolean primary key check(singleton),
 enabled boolean not null default false
);
insert into monetizacao_beta.mon_release values(true,false);
create table monetizacao_beta.mon_catalog (
 code text primary key,
 kind text not null check(kind in ('ads','boost','vip')),
 label text not null,
 cents int not null check(cents>0),
 duration_days int check(duration_days>0),
 benefits text[] not null default '{}',
 enabled boolean not null default true,
 check ((kind='vip')=(duration_days is null))
);
insert into monetizacao_beta.mon_catalog(code,kind,label,cents,duration_days,benefits) values
 ('ads-week','ads','Divulgação semanal',9990,7,'{}'),
 ('ads-month','ads','Patrocínio mensal',39990,30,'{}'),
 ('ads-premium','ads','Patrocínio premium',79990,30,'{}'),
 ('ads-official','ads','Patrocinador oficial',149990,30,'{}'),
 ('boost-24h','boost','Boost · 24 horas',990,1,'{}'),
 ('boost-3d','boost','Boost · 3 dias',2490,3,'{}'),
 ('boost-7d','boost','Boost · 7 dias',4990,7,'{}'),
 ('boost-30d','boost','Boost · 30 dias',14990,30,'{}'),
 ('vip-gold','vip','VIP Gold',1990,null,array['vip_badge','profile_customization','no_ads','exclusive_animations']),
 ('vip-diamond','vip','VIP Diamond',3990,null,array['vip_badge','profile_customization','no_ads','exclusive_animations','live_entrance','custom_name','exclusive_gifts_purchase']);

create table monetizacao_beta.mon_orders (
 id uuid primary key default gen_random_uuid(),
 purchaser uuid not null references auth.users(id),
 request_id uuid not null,
 code text not null references monetizacao_beta.mon_catalog(code),
 kind text not null check(kind in ('ads','boost','vip')),
 label text not null,
 cents int not null check(cents>0),
 duration_days int check(duration_days>0),
 benefits text[] not null,
 subject text,
 status text not null default 'pending_payment' check(status in ('pending_payment','pending_review','active','revoked')),
 created_at timestamptz not null default clock_timestamp(),
 starts_at timestamptz,
 ends_at timestamptz,
 payment_ref text unique check(payment_ref ~ '^QA-[A-Za-z0-9_-]{8,96}$'),
 paid_at timestamptz,
 unique (purchaser, request_id),
 check ((kind='vip')=(duration_days is null)),
 check ((kind='vip')=(subject is null)),
 check ((payment_ref is null)=(paid_at is null)),
 check ((starts_at is null)=(ends_at is null)),
 check (ends_at is null or ends_at>starts_at),
 check (status<>'active' or (starts_at is not null and paid_at is not null)),
 check (status<>'pending_review' or (kind='ads' and paid_at is not null and starts_at is null)),
 check (status<>'pending_payment' or (paid_at is null and starts_at is null))
);
create index mon_orders_owner_recent_idx on monetizacao_beta.mon_orders(purchaser,created_at desc);
create index mon_orders_active_idx on monetizacao_beta.mon_orders(kind,ends_at) where status='active';
create index mon_orders_recent_idx on monetizacao_beta.mon_orders(created_at desc);
create table monetizacao_beta.mon_audit (
 order_id uuid not null references monetizacao_beta.mon_orders(id),
 actor uuid references auth.users(id),
 action text not null check(action in ('create','confirm_simulated','approve_campaign','revoke')),
 at timestamptz not null default clock_timestamp(),
 primary key(order_id,action)
);
do $$declare n text;begin
 foreach n in array array['mon_release','mon_catalog','mon_orders','mon_audit'] loop
  execute format('alter table monetizacao_beta.%I enable row level security',n);
  execute format('alter table monetizacao_beta.%I force row level security',n);
  execute format('revoke all on table monetizacao_beta.%I from public,anon,authenticated,service_role',n);
 end loop;
end$$;

create function monetizacao_beta.mon_is_released()
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select enabled from monetizacao_beta.mon_release where singleton),false)
$$;
create function monetizacao_beta.mon_eligible(p_actor uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(
 select 1 from auth.users u join beta_internal.invites i on i.email=lower(u.email) and i.active
 where u.id=p_actor and u.email_confirmed_at is not null and not u.is_anonymous
 and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
$$;
create function monetizacao_beta.mon_admin_session_ok(p_actor uuid,p_session text)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(
 select 1 from auth.users u join beta_internal.invites i on i.email=lower(u.email) and i.active and i.moderator
 join auth.sessions s on s.user_id=u.id
 join auth.mfa_factors f on f.id=s.factor_id and f.user_id=u.id and f.status='verified'
 where u.id=p_actor and s.id::text=p_session and s.aal='aal2'
 and (s.not_after is null or s.not_after>now()))
$$;
create function monetizacao_beta.mon_admin_allowed(p_actor uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(p_actor=auth.uid() and auth.jwt()->>'aal'='aal2'
 and monetizacao_beta.mon_admin_session_ok(p_actor,auth.jwt()->>'session_id'),false)
$$;
create function monetizacao_beta.mon_creator_subject(p_actor uuid)
returns text language sql stable security invoker set search_path='' as $$
 select '@'||p.username from public.profiles p
 join beta_internal.payout_lab_creators c on c.user_id=p.user_id and c.verified
 where p.user_id=p_actor and p.username ~ '^[a-zA-Z0-9_]{3,24}$'
$$;
create function monetizacao_beta.mon_effective_status(o monetizacao_beta.mon_orders)
returns text language sql stable security invoker set search_path='' as $$
 select case when o.status='active' and o.ends_at<=now() then 'expired'
 when o.status='pending_payment' and o.created_at<=now()-interval '24 hours' then 'expired' else o.status end
$$;
create function monetizacao_beta.mon_order_json(o monetizacao_beta.mon_orders)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',o.id,'code',o.code,'kind',o.kind,'label',o.label,
 'status',monetizacao_beta.mon_effective_status(o),'cents',o.cents,'starts_at',o.starts_at,
 'ends_at',o.ends_at,'subject',o.subject,'created_at',o.created_at,
 'paid_at',o.paid_at,'simulated',true)
$$;
create function monetizacao_beta.mon_end_at(p_started timestamptz,p_days int)
returns timestamptz language sql immutable security invoker set search_path='' as $$
 select case when p_days is null then ((p_started at time zone 'America/Sao_Paulo')+interval '1 month') at time zone 'America/Sao_Paulo'
 else p_started+pg_catalog.make_interval(hours=>p_days*24) end
$$;
create function monetizacao_beta.mon_is_active(o monetizacao_beta.mon_orders)
returns boolean language sql stable security invoker set search_path='' as $$
 select o.status='active' and o.starts_at<=now() and o.ends_at>now()
 and monetizacao_beta.mon_eligible(o.purchaser)
 and (o.kind<>'boost' or monetizacao_beta.mon_creator_subject(o.purchaser) is not null)
$$;
create function monetizacao_beta.mon_api(p_action text,p_code text default null,p_request uuid default null,p_subject text default null,p_order uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid();
 c monetizacao_beta.mon_catalog%rowtype;
 o monetizacao_beta.mon_orders%rowtype;
 subject_ text;
 at_ timestamptz;
 session_until timestamptz;
 result jsonb;
begin
 -- JWTs may remain cryptographically valid after logout. Require their
 -- actual session and ownership on every member-facing RPC, even reads.
 if a is null or not monetizacao_beta.mon_eligible(a) or not exists(
  select 1 from auth.sessions s where s.user_id=a and s.id::text=auth.jwt()->>'session_id'
  and (s.not_after is null or s.not_after>clock_timestamp()))
 then raise exception 'Acesso Beta indisponível' using errcode='42501'; end if;

 if p_action='catalog' then
  select coalesce(jsonb_agg(jsonb_build_object('code',m.code,'kind',m.kind,'label',m.label,'cents',m.cents,
    'duration_days',m.duration_days,'benefits',to_jsonb(array(
      select case f when 'vip_badge' then 'Selo VIP exclusivo'
      when 'profile_customization' then 'Personalização de perfil'
      when 'no_ads' then 'Sem anúncios'
      when 'exclusive_animations' then 'Animações exclusivas'
      when 'live_entrance' then 'Entrada animada nas lives'
      when 'custom_name' then 'Nome personalizado'
      when 'exclusive_gifts_purchase' then 'Presentes exclusivos disponíveis para compra' end
      from unnest(m.benefits) with ordinality as benefits(f,ord) order by ord
    )),'enabled',(m.enabled and monetizacao_beta.mon_is_released()))
    order by m.kind,m.cents),'[]') into result from monetizacao_beta.mon_catalog m;
  return result;
 end if;
 if not monetizacao_beta.mon_is_released() then raise exception 'Monetização Beta indisponível' using errcode='42501'; end if;

 if p_action='orders' then
  select coalesce(jsonb_agg(monetizacao_beta.mon_order_json(q) order by q.created_at desc),'[]') into result
  from (select * from monetizacao_beta.mon_orders where purchaser=a order by created_at desc limit 100) q;
  return result;
 elsif p_action='benefits' then
  select coalesce(jsonb_agg(to_jsonb(b) order by b),'[]') into result from (
   select distinct unnest(o_.benefits) as b from monetizacao_beta.mon_orders o_
   where o_.purchaser=a and o_.kind='vip' and monetizacao_beta.mon_is_active(o_)
  ) z;
  return result;
 elsif p_action='placements' then
  return jsonb_build_object(
  'ads',case when exists(select 1 from monetizacao_beta.mon_orders x where x.purchaser=a and x.kind='vip'
    and 'no_ads'=any(x.benefits) and monetizacao_beta.mon_is_active(x)) then '[]'::jsonb
    else coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'subject',q.subject,'ends_at',q.ends_at,'label',q.label)
    order by q.starts_at desc) from (select * from monetizacao_beta.mon_orders x where x.kind='ads'
    and monetizacao_beta.mon_is_active(x) order by x.starts_at desc limit 10) q),'[]'::jsonb) end,
  'boosts',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'subject',monetizacao_beta.mon_creator_subject(q.purchaser),
    'ends_at',q.ends_at,'label',q.label) order by q.starts_at desc)
    from (select * from monetizacao_beta.mon_orders x where x.kind='boost'
    and monetizacao_beta.mon_is_active(x) order by x.starts_at desc limit 10) q),'[]'::jsonb));
 elsif p_action='create' then
  if not coalesce((select enabled from monetizacao_beta.mon_release where singleton for share),false)
  then raise exception 'Monetização Beta indisponível' using errcode='42501'; end if;
  if current_setting('transaction_isolation')<>'read committed' or p_request is null or p_code is null
  then raise exception 'Pedido inválido' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a::text,690027));
  -- Repeat authorization after waiting for the account lock, and hold the
  -- session row through the write. A concurrent sign-out cannot race it.
  select s.not_after into session_until from auth.sessions s
   where s.user_id=a and s.id::text=auth.jwt()->>'session_id' for share;
  if not found or (session_until is not null and session_until<=clock_timestamp())
   or not monetizacao_beta.mon_eligible(a)
  then raise exception 'Sessão Beta indisponível' using errcode='42501'; end if;
  select * into c from monetizacao_beta.mon_catalog where code=p_code;
  if not found then raise exception 'Plano indisponível' using errcode='22023'; end if;
  if c.kind='ads' then
   subject_:=nullif(btrim(p_subject),'');
   if subject_ is null or char_length(subject_) not between 3 and 80 or subject_ !~ '^[[:alnum:]À-ÿ][[:alnum:]À-ÿ .&,!()_-]*$'
   then raise exception 'Informe o nome da marca (3 a 80 caracteres)' using errcode='22023'; end if;
  elsif c.kind='boost' then
   subject_:=monetizacao_beta.mon_creator_subject(a);
   if subject_ is null or (nullif(btrim(p_subject),'') is not null and btrim(p_subject)<>subject_)
   then raise exception 'Perfil Beta próprio e verificado obrigatório' using errcode='42501'; end if;
  elsif nullif(btrim(p_subject),'') is not null then
   raise exception 'Assinatura não aceita um perfil de destino' using errcode='22023';
  end if;
  select * into o from monetizacao_beta.mon_orders where purchaser=a and request_id=p_request;
  if found then
   if o.code<>p_code or (c.kind<>'boost' and o.subject is distinct from subject_)
   then raise exception 'Pedido já usado com outros dados' using errcode='55000'; end if;
   return monetizacao_beta.mon_order_json(o);
  end if;
  if not c.enabled then raise exception 'Plano indisponível' using errcode='22023'; end if;
   -- The per-purchaser transaction lock above covers all tabs/devices. A
   -- different UUID cannot produce a second unpaid copy of the same Ads
   -- campaign, or another pending period of the same VIP/Boost kind.
   -- BM001 is emitted ONLY after checking the exact purchaser/request UUID;
   -- it proves this UUID created no order, even when retried after a timeout.
   if exists(select 1 from monetizacao_beta.mon_orders x
    where x.purchaser=a and x.status='pending_payment'
    and x.created_at>now()-interval '24 hours'
    and ((c.kind='ads' and x.kind='ads' and x.code=c.code and x.subject=subject_)
      or (c.kind in ('vip','boost') and x.kind=c.kind)))
   then raise exception 'Já existe pedido de teste pendente. Consulte Meus pedidos.' using errcode='BM001'; end if;
  if (select count(*) from monetizacao_beta.mon_orders where purchaser=a and created_at>now()-interval '24 hours')>=12
  then raise exception 'Limite de pedidos de teste atingido' using errcode='55000'; end if;
  if c.kind in ('vip','boost') and exists(select 1 from monetizacao_beta.mon_orders x
   where x.purchaser=a and x.kind=c.kind and monetizacao_beta.mon_effective_status(x) in ('active','pending_payment'))
  then raise exception 'Já há um período ativo ou pedido pendente' using errcode='55000'; end if;
  insert into monetizacao_beta.mon_orders(purchaser,request_id,code,kind,label,cents,duration_days,benefits,subject)
   values(a,p_request,c.code,c.kind,c.label,c.cents,c.duration_days,c.benefits,subject_) returning * into o;
  insert into monetizacao_beta.mon_audit(order_id,actor,action) values(o.id,a,'create');
  return monetizacao_beta.mon_order_json(o);
 end if;

 if not monetizacao_beta.mon_admin_allowed(a)
 then raise exception 'Administração Beta indisponível' using errcode='42501'; end if;
 if p_action='admin_overview' then
  return jsonb_build_object('orders',coalesce((select jsonb_agg(monetizacao_beta.mon_order_json(q) order by q.created_at desc)
    from (select * from monetizacao_beta.mon_orders order by created_at desc limit 100) q),'[]'),
   'totals',(select jsonb_agg(to_jsonb(t) order by t.kind) from (
     select k.kind,count(x.id) as orders,count(x.paid_at) as paid_orders,
     coalesce(sum(x.cents) filter(where x.paid_at is not null),0) as simulated_cents,
     count(x.id) filter(where monetizacao_beta.mon_is_active(x)) as active
     from (values ('ads'),('boost'),('vip')) k(kind) left join monetizacao_beta.mon_orders x on x.kind=k.kind group by k.kind) t));
 end if;
 if not coalesce((select enabled from monetizacao_beta.mon_release where singleton for share),false)
 then raise exception 'Monetização Beta indisponível' using errcode='42501'; end if;
  if p_action not in ('approve_campaign','revoke','cancel_pending') or p_action is null then raise exception 'Operação inválida' using errcode='22023'; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'Operação inválida' using errcode='55000'; end if;
 select x.purchaser into a from monetizacao_beta.mon_orders x where x.id=p_order;
 if not found then raise exception 'Pedido indisponível' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a::text,690027));
 -- The purchaser lock may have delayed a moderator action. Validate and
 -- lock that moderator's own session and verified factor, not the purchaser.
 select s.not_after into session_until from auth.sessions s
  join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id and f.status='verified'
  where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id' and s.aal='aal2'
  for share of s,f;
 if not found or (session_until is not null and session_until<=clock_timestamp())
 or not monetizacao_beta.mon_eligible(auth.uid()) or not monetizacao_beta.mon_admin_allowed(auth.uid())
 then raise exception 'Administração Beta indisponível' using errcode='42501'; end if;
 select * into strict o from monetizacao_beta.mon_orders where id=p_order for update;
 if p_action='approve_campaign' then
  if o.kind='ads' and o.status='active' then return monetizacao_beta.mon_order_json(o); end if;
  if o.kind<>'ads' or o.status<>'pending_review' or not monetizacao_beta.mon_eligible(o.purchaser)
  then raise exception 'Campanha não pode ser aprovada' using errcode='55000'; end if;
  at_:=clock_timestamp();
  update monetizacao_beta.mon_orders set status='active',starts_at=at_,ends_at=monetizacao_beta.mon_end_at(at_,o.duration_days)
   where id=o.id returning * into o;
 else
  if p_action='cancel_pending' then
   -- Never let a stale "cancel unpaid" button revoke a paid benefit.
   if o.status='revoked' and o.paid_at is null then return monetizacao_beta.mon_order_json(o); end if;
   if o.status<>'pending_payment' or o.paid_at is not null
   then raise exception 'Pedido não está pendente e sem pagamento' using errcode='55000'; end if;
  end if;
  if o.status='revoked' then return monetizacao_beta.mon_order_json(o); end if;
  update monetizacao_beta.mon_orders set status='revoked' where id=o.id returning * into o;
 end if;
 insert into monetizacao_beta.mon_audit(order_id,actor,action) values(o.id,auth.uid(),case when p_action='cancel_pending' then 'revoke' else p_action end);
 return monetizacao_beta.mon_order_json(o);
end$$;

create function monetizacao_beta.mon_confirm(p_order uuid,p_payment_ref text,p_cents integer,p_admin uuid,p_admin_session uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid; o monetizacao_beta.mon_orders%rowtype; at_ timestamptz; session_until timestamptz;
begin
 if auth.role() is distinct from 'service_role' or not monetizacao_beta.mon_eligible(p_admin)
 or not monetizacao_beta.mon_admin_session_ok(p_admin,p_admin_session::text)
 or not coalesce((select enabled from monetizacao_beta.mon_release where singleton for share),false)
 or current_setting('transaction_isolation')<>'read committed'
 then raise exception 'Confirmação simulada indisponível' using errcode='42501'; end if;
 if p_payment_ref is null or p_payment_ref !~ '^QA-[A-Za-z0-9_-]{8,96}$' or p_cents is null
 then raise exception 'Comprovante de simulação inválido' using errcode='22023'; end if;
 select x.purchaser into a from monetizacao_beta.mon_orders x where x.id=p_order;
 if not found then raise exception 'Pedido indisponível' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a::text,690027));
 -- The trusted Edge passes its validated moderator/session; recheck it
 -- after lock acquisition, including just-expired or removed MFA sessions.
 select s.not_after into session_until from auth.sessions s
  join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id and f.status='verified'
  where s.user_id=p_admin and s.id=p_admin_session and s.aal='aal2'
  for share of s,f;
 if not found or (session_until is not null and session_until<=clock_timestamp())
 or not monetizacao_beta.mon_eligible(p_admin) or not monetizacao_beta.mon_admin_session_ok(p_admin,p_admin_session::text)
 then raise exception 'Confirmação simulada indisponível' using errcode='42501'; end if;
 select * into strict o from monetizacao_beta.mon_orders where id=p_order for update;
 if o.cents<>p_cents then raise exception 'Valor divergente' using errcode='55000'; end if;
 if o.payment_ref=p_payment_ref then return monetizacao_beta.mon_order_json(o); end if;
 if monetizacao_beta.mon_effective_status(o)<>'pending_payment'
  or not monetizacao_beta.mon_eligible(a)
  or (o.kind='boost' and monetizacao_beta.mon_creator_subject(a) is null)
 then raise exception 'Pedido não aceita confirmação' using errcode='55000'; end if;
 if o.kind in ('vip','boost') and exists(select 1 from monetizacao_beta.mon_orders x
  where x.purchaser=a and x.kind=o.kind and x.id<>o.id and x.status='active' and x.ends_at>now())
 then raise exception 'Já há um período ativo' using errcode='55000'; end if;
 at_:=clock_timestamp();
 update monetizacao_beta.mon_orders set
 status=case when o.kind='ads' then 'pending_review' else 'active' end,
 payment_ref=p_payment_ref,paid_at=at_,
 starts_at=case when o.kind<>'ads' then at_ end,
 ends_at=case when o.kind<>'ads' then monetizacao_beta.mon_end_at(at_,o.duration_days) end
 where id=o.id returning * into o;
 insert into monetizacao_beta.mon_audit(order_id,actor,action) values(o.id,p_admin,'confirm_simulated');
 return monetizacao_beta.mon_order_json(o);
end$$;

revoke all on function monetizacao_beta.mon_is_released(),monetizacao_beta.mon_eligible(uuid),monetizacao_beta.mon_admin_allowed(uuid),monetizacao_beta.mon_admin_session_ok(uuid,text),
 monetizacao_beta.mon_creator_subject(uuid),monetizacao_beta.mon_effective_status(monetizacao_beta.mon_orders),monetizacao_beta.mon_order_json(monetizacao_beta.mon_orders),
 monetizacao_beta.mon_end_at(timestamptz,int),monetizacao_beta.mon_is_active(monetizacao_beta.mon_orders),
 monetizacao_beta.mon_api(text,text,uuid,text,uuid),monetizacao_beta.mon_confirm(uuid,text,integer,uuid,uuid)
 from public,anon,authenticated,service_role;
-- PostgREST must NOT expose monetizacao_beta. These roles receive only schema
-- USAGE for the wrapper call; permissions in beta_internal are unchanged.
grant usage on schema monetizacao_beta to authenticated,service_role;
grant execute on function monetizacao_beta.mon_api(text,text,uuid,text,uuid) to authenticated;
grant execute on function monetizacao_beta.mon_confirm(uuid,text,integer,uuid,uuid) to service_role;

create function public.beta_mon_catalog() returns jsonb language sql security invoker set search_path='' as $$select monetizacao_beta.mon_api('catalog')$$;
create function public.beta_mon_orders() returns jsonb language sql security invoker set search_path='' as $$select monetizacao_beta.mon_api('orders')$$;
create function public.beta_mon_benefits() returns jsonb language sql security invoker set search_path='' as $$select monetizacao_beta.mon_api('benefits')$$;
create function public.beta_mon_placements() returns jsonb language sql security invoker set search_path='' as $$select monetizacao_beta.mon_api('placements')$$;
create function public.beta_mon_create(p_code text,p_request_id uuid,p_subject text default null) returns jsonb language sql security invoker set search_path='' as $$
 select monetizacao_beta.mon_api('create',p_code,p_request_id,p_subject)
$$;
create function public.beta_mon_admin_overview() returns jsonb language sql security invoker set search_path='' as $$select monetizacao_beta.mon_api('admin_overview')$$;
create function public.beta_mon_admin_decide(p_order uuid,p_action text) returns jsonb language sql security invoker set search_path='' as $$
 select monetizacao_beta.mon_api(case when p_action in ('approve_campaign','revoke','cancel_pending') then p_action end,p_order=>p_order)
$$;
create function public.beta_mon_confirm_simulated(p_order uuid,p_payment_ref text,p_cents integer,p_admin uuid,p_admin_session uuid) returns jsonb language sql security invoker set search_path='' as $$
 select monetizacao_beta.mon_confirm(p_order,p_payment_ref,p_cents,p_admin,p_admin_session)
$$;
revoke all on function public.beta_mon_catalog(),public.beta_mon_orders(),public.beta_mon_benefits(),public.beta_mon_placements(),
 public.beta_mon_create(text,uuid,text),public.beta_mon_admin_overview(),public.beta_mon_admin_decide(uuid,text),
 public.beta_mon_confirm_simulated(uuid,text,integer,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.beta_mon_catalog(),public.beta_mon_orders(),public.beta_mon_benefits(),public.beta_mon_placements(),
 public.beta_mon_create(text,uuid,text),public.beta_mon_admin_overview(),public.beta_mon_admin_decide(uuid,text) to authenticated;
grant execute on function public.beta_mon_confirm_simulated(uuid,text,integer,uuid,uuid) to service_role;
