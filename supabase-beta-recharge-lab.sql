-- Only the isolated 69 BABO beta project. No live-mode payments, public RPC or provider credentials.
do $$begin
 if to_regclass('beta_internal.invites') is null or to_regclass('public.babo_recharge_orders') is not null then raise exception 'Beta only';end if;
end$$;
create table beta_internal.recharge_lab_release (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 collector_id text check(collector_id ~ '^[1-9][0-9]{0,24}$'),
 check(not enabled or collector_id is not null)
);
insert into beta_internal.recharge_lab_release values(true,false,null);
create table beta_internal.recharge_lab_testers(user_id uuid primary key references auth.users(id) on delete cascade);
create table beta_internal.recharge_lab_packages(coins int primary key check(coins>0),price_cents int not null check(price_cents>0),first_purchase_only boolean not null,unique(coins,price_cents));
insert into beta_internal.recharge_lab_packages values
(100,599,true),(180,864,false),(605,2835,false),(1230,5658,false),(3125,14313,false),(6250,28500,false),(10000,45500,false),(19800,89892,false),(41250,186863,false),(97020,436590,false);
create table beta_internal.recharge_lab_orders(
 id uuid primary key default gen_random_uuid(),
 buyer_id uuid not null references auth.users(id),operation_id uuid not null unique,
 coins int not null,price_cents int not null,
 status text not null default 'pending' check(status in ('pending','approved')),
 created_at timestamptz not null default clock_timestamp(),approved_at timestamptz,
 foreign key(coins,price_cents) references beta_internal.recharge_lab_packages(coins,price_cents),
 check((status='approved')=(approved_at is not null)),
 unique(id,buyer_id,coins,price_cents)
);
create unique index recharge_lab_one_pending_per_buyer on beta_internal.recharge_lab_orders(buyer_id) where status='pending';
create index recharge_lab_orders_buyer_idx on beta_internal.recharge_lab_orders(buyer_id);
create table beta_internal.recharge_lab_credits(
 order_id uuid primary key,buyer_id uuid not null,coins int not null,price_cents int not null,
 payment_id text not null unique check(payment_id ~ '^[1-9][0-9]{0,24}$'),
 credited_at timestamptz not null,
 foreign key(order_id,buyer_id,coins,price_cents) references beta_internal.recharge_lab_orders(id,buyer_id,coins,price_cents)
);
create index recharge_lab_credits_buyer_idx on beta_internal.recharge_lab_credits(buyer_id);
do $$declare name text;begin
 foreach name in array array['recharge_lab_release','recharge_lab_testers','recharge_lab_packages','recharge_lab_orders','recharge_lab_credits'] loop
  execute format('alter table beta_internal.%I enable row level security',name);
  execute format('alter table beta_internal.%I force row level security',name);
  execute format('revoke all on table beta_internal.%I from public,anon,authenticated,service_role',name);
 end loop;
end$$;

create function beta_internal.recharge_lab_eligible(p_buyer uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from beta_internal.recharge_lab_testers t join auth.users u on u.id=t.user_id
 join beta_internal.invites i on i.email=lower(u.email)
 where t.user_id=p_buyer and i.active and u.email_confirmed_at is not null and not u.is_anonymous)
$$;

create function beta_internal.recharge_lab_create(p_buyer uuid,p_operation uuid,p_coins int)
returns uuid language plpgsql security invoker set search_path='' as $$
declare g beta_internal.recharge_lab_release%rowtype; o beta_internal.recharge_lab_orders%rowtype; p beta_internal.recharge_lab_packages%rowtype; result_id uuid;
begin
 if current_setting('transaction_isolation')<>'read committed' or p_buyer is null or p_operation is null or p_coins is null then raise exception using errcode='55000',message='Recharge lab unavailable';end if;
 select * into g from beta_internal.recharge_lab_release where singleton for share;
 if not coalesce(g.enabled,false) or not beta_internal.recharge_lab_eligible(p_buyer) then raise exception using errcode='55000',message='Recharge lab unavailable';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_buyer::text,73800));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation::text,73801));
 -- A buyer may lose the invitation/eligibility while waiting. Do not create
 -- or return an order using the authorization observed before contention.
 if not beta_internal.recharge_lab_eligible(p_buyer) then
  raise exception using errcode='55000',message='Recharge lab unavailable';end if;
 select * into o from beta_internal.recharge_lab_orders where operation_id=p_operation;
 if found then
  if o.buyer_id=p_buyer and o.coins=p_coins then return o.id;end if;
  raise exception using errcode='55000',message='Recharge lab unavailable';
 end if;
 select * into p from beta_internal.recharge_lab_packages where coins=p_coins;
 if not found or (p.first_purchase_only and exists(select 1 from beta_internal.recharge_lab_orders where buyer_id=p_buyer and status='approved'))
 or exists(select 1 from beta_internal.recharge_lab_orders where buyer_id=p_buyer and status='pending') then raise exception using errcode='55000',message='Recharge lab unavailable';end if;
 insert into beta_internal.recharge_lab_orders(buyer_id,operation_id,coins,price_cents)
 values(p_buyer,p_operation,p.coins,p.price_cents) returning id into result_id;
 return result_id;
end$$;

-- Must be called only after independently authenticated provider API lookup in a trusted server.
-- This function does not itself prove the supplied snapshot originated from Mercado Pago.
create function beta_internal.recharge_lab_settle(p_order uuid,p_payment text,p_collector text,p_reference uuid,p_currency text,p_amount_cents int,p_refunded_cents int,p_status text,p_status_detail text,p_live_mode boolean)
returns uuid language plpgsql security invoker set search_path='' as $$
declare g beta_internal.recharge_lab_release%rowtype; o beta_internal.recharge_lab_orders%rowtype; c beta_internal.recharge_lab_credits%rowtype; at_time timestamptz;
begin
 if current_setting('transaction_isolation')<>'read committed' or p_order is null or p_payment is null or p_payment !~ '^[1-9][0-9]{0,24}$'
 or p_reference is distinct from p_order or p_currency is distinct from 'BRL' or p_refunded_cents is distinct from 0
 or p_status is distinct from 'approved' or p_status_detail is distinct from 'accredited' or p_live_mode is distinct from false
 then raise exception using errcode='55000',message='Recharge lab unavailable';end if;
 select * into g from beta_internal.recharge_lab_release where singleton for share;
 if not coalesce(g.enabled,false) or g.collector_id is distinct from p_collector then raise exception using errcode='55000',message='Recharge lab unavailable';end if;
 select * into o from beta_internal.recharge_lab_orders where id=p_order;
 if not found then raise exception using errcode='55000',message='Recharge lab unavailable';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(o.buyer_id::text,73800));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_payment,73802));
 select * into o from beta_internal.recharge_lab_orders where id=p_order for update;
 if not found or not beta_internal.recharge_lab_eligible(o.buyer_id) or o.price_cents is distinct from p_amount_cents then raise exception using errcode='55000',message='Recharge lab unavailable';end if;
 select * into c from beta_internal.recharge_lab_credits where payment_id=p_payment;
 if found then
  if c.order_id=o.id and o.status='approved' and c.buyer_id=o.buyer_id and c.coins=o.coins and c.price_cents=o.price_cents and c.credited_at=o.approved_at then return c.order_id;end if;
  raise exception using errcode='55000',message='Recharge lab unavailable';
 end if;
 if o.status<>'pending' or exists(select 1 from beta_internal.recharge_lab_credits where order_id=o.id) then raise exception using errcode='55000',message='Recharge lab unavailable';end if;
 at_time:=clock_timestamp();
 update beta_internal.recharge_lab_orders set status='approved',approved_at=at_time where id=o.id;
 insert into beta_internal.recharge_lab_credits(order_id,buyer_id,coins,price_cents,payment_id,credited_at) values(o.id,o.buyer_id,o.coins,o.price_cents,p_payment,at_time);
 return o.id;
end$$;

create function beta_internal.recharge_lab_order_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.status='pending' and new.approved_at is null then return new;end if;
 elsif tg_op='UPDATE' then
  if old.status='pending' and new.status='approved' and new.approved_at is not null
   and (new.id,new.buyer_id,new.operation_id,new.coins,new.price_cents,new.created_at) is not distinct from (old.id,old.buyer_id,old.operation_id,old.coins,old.price_cents,old.created_at) then return new;end if;
 end if;
 raise exception using errcode='55000',message='Recharge lab order immutable';
end$$;
create trigger recharge_lab_order_guard before insert or update or delete on beta_internal.recharge_lab_orders for each row execute function beta_internal.recharge_lab_order_guard();
create function beta_internal.recharge_lab_credit_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' and exists(select 1 from beta_internal.recharge_lab_orders o where o.id=new.order_id and o.status='approved' and o.approved_at=new.credited_at and o.buyer_id=new.buyer_id and o.coins=new.coins and o.price_cents=new.price_cents) then return new;end if;
 raise exception using errcode='55000',message='Recharge lab credit immutable';
end$$;
create trigger recharge_lab_credit_guard before insert or update or delete on beta_internal.recharge_lab_credits for each row execute function beta_internal.recharge_lab_credit_guard();
-- A deferred constraint trigger fires at transaction commit, after the
-- service-role settlement bridge has returned. Its read must run as the
-- private function owner, not the caller; execution remains revoked.
create function beta_internal.recharge_lab_approval_guard()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='approved' and not exists(select 1 from beta_internal.recharge_lab_credits c where c.order_id=new.id and c.credited_at=new.approved_at and c.coins=new.coins and c.buyer_id=new.buyer_id and c.price_cents=new.price_cents) then raise exception using errcode='55000',message='Approval requires atomic credit';end if;
 return null;
end$$;
create constraint trigger recharge_lab_approval_guard after insert or update on beta_internal.recharge_lab_orders deferrable initially deferred for each row execute function beta_internal.recharge_lab_approval_guard();

revoke all on function beta_internal.recharge_lab_eligible(uuid),beta_internal.recharge_lab_create(uuid,uuid,int),beta_internal.recharge_lab_settle(uuid,text,text,uuid,text,int,int,text,text,boolean),beta_internal.recharge_lab_order_guard(),beta_internal.recharge_lab_credit_guard(),beta_internal.recharge_lab_approval_guard() from public,anon,authenticated,service_role;
-- No public API, provider network access, spendable balance or financial transaction.
