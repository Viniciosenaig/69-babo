-- Offline PostgreSQL fixture only, never run in the shared Beta project or production.
begin;
do $$begin if current_setting('babo.transparent_test',true) is distinct from 'offline-only' then raise exception 'Offline test only'; end if; end$$;
create schema transparent_beta_ledger;
revoke all on schema transparent_beta_ledger from public, anon, authenticated;
create table transparent_beta_ledger.orders (
 id uuid primary key, operation_id uuid not null, buyer_id uuid not null,
 reference uuid not null unique, app_id text not null, receiver text not null,
 coins int not null check(coins>0), cents int not null check(cents>0),
 provider_order_id text unique, provider_payment_id text unique, opened_at timestamptz not null,
 expires_at timestamptz not null check(expires_at>opened_at), unique(buyer_id,operation_id)
);
create table transparent_beta_ledger.credits (
 order_id uuid primary key references transparent_beta_ledger.orders,
 provider_payment_id text unique not null, coins int not null check(coins>0), settled_at timestamptz not null
);
create table transparent_beta_ledger.observations (
 order_id uuid references transparent_beta_ledger.orders,
 result text not null check(result in ('credited','review','pending')),
 provider_at timestamptz not null, observed_at timestamptz not null default statement_timestamp(),
 primary key(order_id,result,provider_at)
);
revoke all on all tables in schema transparent_beta_ledger from public, anon, authenticated;
create function transparent_beta_ledger.settle(
 p_order uuid,p_provider_order text,p_ref uuid,p_app text,p_receiver text,p_payment text,p_amount int,
 p_state text,p_updated timestamptz
) returns text language plpgsql security invoker set search_path='' as $$
declare o transparent_beta_ledger.orders%rowtype; c transparent_beta_ledger.credits%rowtype; applied bool;
begin
 select * into o from transparent_beta_ledger.orders where id=p_order for update;
 if not found then return 'review'; end if;
 if p_updated is null or p_updated>statement_timestamp()+interval '30 seconds' then return 'review'; end if;
 if o.provider_order_id is null or o.provider_payment_id is null or o.provider_order_id is distinct from p_provider_order
 or o.provider_payment_id is distinct from p_payment or o.reference is distinct from p_ref
 or o.app_id is distinct from p_app or o.receiver is distinct from p_receiver or o.cents is distinct from p_amount
 or p_updated<o.opened_at-interval '30 seconds' or p_updated>o.expires_at+interval '5 minutes' or p_state is distinct from 'credit_candidate' then
  insert into transparent_beta_ledger.observations(order_id,result,provider_at)
  values(o.id,case when p_state='pending' then 'pending' else 'review' end,p_updated) on conflict do nothing;
  return 'review';
 end if;
 select * into c from transparent_beta_ledger.credits where order_id=p_order;
 if found then return case when c.provider_payment_id=p_payment then 'credited' else 'review' end; end if;
 insert into transparent_beta_ledger.credits(order_id,provider_payment_id,coins,settled_at)
 values(o.id,p_payment,o.coins,p_updated) on conflict do nothing returning true into applied;
 if applied then
  insert into transparent_beta_ledger.observations(order_id,result,provider_at) values(o.id,'credited',p_updated) on conflict do nothing;
  return 'credited';
 end if;
 return 'review';
end$$;
revoke execute on function transparent_beta_ledger.settle(uuid,text,uuid,text,text,text,int,text,timestamptz) from public,anon,authenticated;
commit;
