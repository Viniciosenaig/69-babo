-- SANDBOX REHEARSAL ONLY. No official wallet, auth users, gateway, or production money.
-- Run this complete file as a rollback transaction. A disposable CI database may
-- deliberately replace the final rollback with commit to test independent connections.
begin;
create schema babo_recharge_draft;
revoke all on schema babo_recharge_draft from public, anon, authenticated, service_role;
create table babo_recharge_draft.packages(
 coins integer primary key check(coins>0), price_cents integer not null check(price_cents>0),
 first_only boolean not null, unique(coins,price_cents,first_only)
);
insert into babo_recharge_draft.packages values
 (100,599,true),(180,864,false),(605,2835,false),(1230,5658,false),(3125,14313,false),
 (6250,28500,false),(10000,45500,false),(19800,89892,false),(41250,186863,false),(97020,436590,false);
create table babo_recharge_draft.accounts(
 buyer_id uuid primary key, session_id uuid not null unique, environment text not null default 'sandbox' check(environment='sandbox'),
 test_only boolean not null default true check(test_only), expires_at bigint not null, frozen boolean not null default false
);
create table babo_recharge_draft.orders(
 id uuid primary key default gen_random_uuid(), request_id uuid not null unique,
 buyer_id uuid not null references babo_recharge_draft.accounts(buyer_id),session_id uuid not null,
 environment text not null default 'sandbox' check(environment='sandbox'),
 coins integer not null,price_cents integer not null,first_only boolean not null,
 created_at bigint not null, status text not null default 'creating'
 check(status in ('creating','awaiting_payment','uncertain','pending','credited','reversed','review')),
 preference_id text unique check(preference_id ~ '^[A-Za-z0-9_-]{1,200}$'),
 primary_payment_id text unique check(primary_payment_id ~ '^[0-9]{1,30}$'),
 last_observed bigint check(last_observed>=created_at),last_status text,last_refund integer,
 foreign key(coins,price_cents,first_only) references babo_recharge_draft.packages(coins,price_cents,first_only),
 unique(id,buyer_id),unique(id,coins)
);
create index recharge_orders_buyer on babo_recharge_draft.orders(buyer_id);
create unique index recharge_single_active on babo_recharge_draft.orders(buyer_id)
 where status in ('creating','awaiting_payment','uncertain','pending','review');
-- A credited order can later enter review while another order is pending. Instead
-- of demoting that credited order into a second open order, review is tracked in
-- the account freeze and an append-only audit table; the order stays credited.
create table babo_recharge_draft.payment_claims(
 payment_id text primary key check(payment_id ~ '^[0-9]{1,30}$'),
 order_id uuid not null references babo_recharge_draft.orders(id)
);
create index recharge_payment_claim_order on babo_recharge_draft.payment_claims(order_id);
create table babo_recharge_draft.observations(
 id bigint generated always as identity primary key,
 order_id uuid not null references babo_recharge_draft.orders(id),payment_id text not null,
 observed_at bigint not null,provider_status text not null,amount_cents integer not null,refunded_cents integer not null,
 result text not null,received_at timestamptz not null default clock_timestamp(),
 unique(order_id,payment_id,observed_at,provider_status,amount_cents,refunded_cents,result)
);
create table babo_recharge_draft.review_cases(
 order_id uuid not null references babo_recharge_draft.orders(id), payment_id text not null,
 reason text not null, other_order_id uuid references babo_recharge_draft.orders(id),
 opened_at timestamptz not null default clock_timestamp(),primary key(order_id,payment_id,reason)
);
create table babo_recharge_draft.credits(
 order_id uuid primary key,coins integer not null,remaining integer not null,
 reversed boolean not null default false,
 check(remaining between 0 and coins),check(not reversed or remaining=0),
 foreign key(order_id,coins) references babo_recharge_draft.orders(id,coins)
);
create table babo_recharge_draft.movements(
 id bigint generated always as identity primary key,order_id uuid not null,buyer_id uuid not null,
 kind text not null check(kind in ('credit','refund','spend')),delta integer not null,
 request_id uuid unique,created_at timestamptz not null default clock_timestamp(),
 foreign key(order_id,buyer_id) references babo_recharge_draft.orders(id,buyer_id),
 check((kind='credit' and delta>0 and request_id is null) or (kind='refund' and delta<0 and request_id is null) or (kind='spend' and delta<0 and request_id is not null))
);
create unique index recharge_one_credit on babo_recharge_draft.movements(order_id) where kind='credit';
create unique index recharge_one_refund on babo_recharge_draft.movements(order_id) where kind='refund';
create index recharge_movement_buyer on babo_recharge_draft.movements(buyer_id);
create index recharge_movement_order on babo_recharge_draft.movements(order_id);
do $$ declare t text; begin
 foreach t in array array['packages','accounts','orders','payment_claims','observations','review_cases','credits','movements'] loop
  execute format('alter table babo_recharge_draft.%I enable row level security',t);
  execute format('alter table babo_recharge_draft.%I force row level security',t);
 end loop;
end $$;
revoke all on all tables in schema babo_recharge_draft from public, anon, authenticated, service_role;
revoke all on all sequences in schema babo_recharge_draft from public, anon, authenticated, service_role;
create function babo_recharge_draft.ms() returns bigint language sql volatile security invoker set search_path='' as $$
 select floor(extract(epoch from clock_timestamp())*1000)::bigint
$$;
create function babo_recharge_draft.order_json(o babo_recharge_draft.orders) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',o.id,'requestId',o.request_id,'buyerId',o.buyer_id,'sessionId',o.session_id,
 'environment',o.environment,'coins',o.coins,'priceCents',o.price_cents,'firstOnly',o.first_only,'createdAt',o.created_at,
 'status',o.status,'preferenceId',o.preference_id,'checkoutUrl',
 case when o.preference_id is not null then 'https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id='||o.preference_id end)
$$;
create function babo_recharge_draft.reserve(p_request uuid,p_buyer uuid,p_session uuid,p_environment text,p_coins integer,p_price integer,p_first boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a babo_recharge_draft.accounts%rowtype; o babo_recharge_draft.orders%rowtype;
begin
 if p_request is null or p_buyer is null or p_session is null or p_environment is distinct from 'sandbox' or
 not exists(select 1 from babo_recharge_draft.packages where coins=p_coins and price_cents=p_price and first_only=p_first) then return null; end if;
 select * into a from babo_recharge_draft.accounts where buyer_id=p_buyer for update;
 if not found or a.frozen or a.session_id<>p_session or a.expires_at<=babo_recharge_draft.ms() then return null; end if;
 select * into o from babo_recharge_draft.orders where request_id=p_request;
 if found then
  if o.buyer_id=p_buyer and o.session_id=p_session and o.coins=p_coins and o.price_cents=p_price and o.first_only=p_first then
   return jsonb_build_object('result','existing','order',babo_recharge_draft.order_json(o));
  end if;
  return null;
 end if;
 if exists(select 1 from babo_recharge_draft.orders where buyer_id=p_buyer and status in ('creating','awaiting_payment','uncertain','pending','review'))
 or (p_first and exists(select 1 from babo_recharge_draft.credits c join babo_recharge_draft.orders x on x.id=c.order_id where x.buyer_id=p_buyer)) then return null; end if;
 begin
 insert into babo_recharge_draft.orders(request_id,buyer_id,session_id,coins,price_cents,first_only,created_at)
 values(p_request,p_buyer,p_session,p_coins,p_price,p_first,babo_recharge_draft.ms()) returning * into o;
 exception when unique_violation then return null; end;
 return jsonb_build_object('result','reserved','order',babo_recharge_draft.order_json(o));
end $$;
create function babo_recharge_draft.attach_preference(p_order uuid,p_request uuid,p_pref text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare b uuid; a babo_recharge_draft.accounts%rowtype;
begin
 if p_pref is null or p_pref !~ '^[A-Za-z0-9_-]{1,200}$' then return false; end if;
 select buyer_id into b from babo_recharge_draft.orders where id=p_order and request_id=p_request;
 if not found then return false; end if;
 select * into a from babo_recharge_draft.accounts where buyer_id=b for update;
 if a.frozen or a.expires_at<=babo_recharge_draft.ms() then return false; end if;
 begin
 update babo_recharge_draft.orders set preference_id=p_pref,status='awaiting_payment'
 where id=p_order and request_id=p_request and status='creating' and session_id=a.session_id;
 return found;
 exception when unique_violation then return false; end;
end $$;
create function babo_recharge_draft.mark_uncertain(p_order uuid,p_request uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare b uuid;
begin
 select buyer_id into b from babo_recharge_draft.orders where id=p_order and request_id=p_request;
 if not found then return false; end if;
 perform 1 from babo_recharge_draft.accounts where buyer_id=b for update;
 update babo_recharge_draft.orders set status='uncertain' where id=p_order and request_id=p_request and status='creating';
 return found;
end $$;
-- All wallet operations lock the synthetic buyer first. Unique payment claims arbitrate cross-account races.
-- No caller-supplied amount can establish a payment. Invoke only after authenticated provider lookup.
create function babo_recharge_draft.reconcile(p_order uuid,p_environment text,p_collector text,p_payment text,p_pref text,p_amount integer,p_refund integer,p_status text,p_observed bigint)
returns text language plpgsql security invoker set search_path='' as $$
declare b uuid; a babo_recharge_draft.accounts%rowtype; o babo_recharge_draft.orders%rowtype; c babo_recharge_draft.credits%rowtype;
 other uuid; res text; reason text;
begin
 if p_environment is distinct from 'sandbox' or p_collector is distinct from '12345' -- synthetic collector ONLY
 or p_payment is null or p_payment !~ '^[0-9]{1,30}$' or p_pref is null or p_pref !~ '^[A-Za-z0-9_-]{1,200}$'
 or p_amount is null or p_amount<=0 or p_refund is null or p_refund<0 or p_refund>p_amount
 or p_status is null or p_status not in ('pending','in_process','approved','rejected','cancelled','refunded','charged_back','in_mediation')
 or p_observed is null or p_observed<0 or p_observed>babo_recharge_draft.ms() then return 'conflict'; end if;
 select buyer_id into b from babo_recharge_draft.orders where id=p_order;
 if not found then return 'conflict'; end if;
 select * into a from babo_recharge_draft.accounts where buyer_id=b for update;
 select * into o from babo_recharge_draft.orders where id=p_order for update;
 if o.preference_id is distinct from p_pref or o.price_cents<>p_amount or p_observed<o.created_at then return 'conflict'; end if;
 select * into c from babo_recharge_draft.credits where order_id=p_order;
 insert into babo_recharge_draft.payment_claims(payment_id,order_id) values(p_payment,p_order) on conflict do nothing;
 select order_id into other from babo_recharge_draft.payment_claims where payment_id=p_payment;
 if other<>p_order then reason:='payment_claimed_by_other_order';
 elsif o.primary_payment_id is not null and o.primary_payment_id<>p_payment then reason:='multiple_payments';
 elsif o.last_observed is not null and p_observed<o.last_observed then res:='stale';
 elsif o.last_observed=p_observed then
  if o.last_status=p_status and o.last_refund=p_refund then res:='duplicate'; else reason:='conflicting_revision'; end if;
 elsif o.status='reversed' then
  if p_status='refunded' and p_refund=o.price_cents then res:='duplicate'; else reason:='after_reversal'; end if;
 elsif a.frozen or o.status='review' then reason:='account_in_review';
 elsif p_status in ('refunded','charged_back','in_mediation') or p_refund>0 then
  if p_status='refunded' and p_refund=o.price_cents and c.order_id is not null and not c.reversed and c.remaining=c.coins then
   update babo_recharge_draft.credits set remaining=0,reversed=true where order_id=p_order;
   insert into babo_recharge_draft.movements(order_id,buyer_id,kind,delta) values(p_order,b,'refund',-o.coins);
   update babo_recharge_draft.orders set status='reversed' where id=p_order; res:='reversed';
  else reason:='refund_or_dispute_requires_review'; end if;
 elsif c.order_id is not null then
  if p_status='approved' then res:='duplicate'; else reason:='unexpected_status_after_credit'; end if;
 elsif p_status='approved' then
  insert into babo_recharge_draft.credits(order_id,coins,remaining) values(p_order,o.coins,o.coins);
  insert into babo_recharge_draft.movements(order_id,buyer_id,kind,delta) values(p_order,b,'credit',o.coins);
  update babo_recharge_draft.orders set status='credited' where id=p_order; res:='credited';
 elsif p_status in ('rejected','cancelled') then reason:='checkout_requires_reconciliation';
 else update babo_recharge_draft.orders set status='pending' where id=p_order; res:='pending';
 end if;
 if reason is not null then
  update babo_recharge_draft.accounts set frozen=true where buyer_id=b;
  insert into babo_recharge_draft.review_cases(order_id,payment_id,reason,other_order_id)
  values(p_order,p_payment,reason,case when other<>p_order then other end) on conflict do nothing;
  -- Preserve historical terminal state, avoid conflicting with a newer active checkout.
  update babo_recharge_draft.orders set status='review' where id=p_order and status in ('creating','awaiting_payment','uncertain','pending','review');
  res:='review';
 end if;
 if other=p_order and (o.primary_payment_id is null or o.primary_payment_id=p_payment)
 and (o.last_observed is null or p_observed>o.last_observed) then
  update babo_recharge_draft.orders set primary_payment_id=p_payment,last_observed=p_observed,last_status=p_status,last_refund=p_refund where id=p_order;
 end if;
 insert into babo_recharge_draft.observations(order_id,payment_id,observed_at,provider_status,amount_cents,refunded_cents,result)
 values(p_order,p_payment,p_observed,p_status,p_amount,p_refund,res) on conflict do nothing;
 return res;
end $$;
-- Synthetic spending ONLY, consumes a specified credit lot and creates no creator earnings.
create function babo_recharge_draft.spend_credit(p_buyer uuid,p_session uuid,p_order uuid,p_request uuid,p_coins integer)
returns text language plpgsql security invoker set search_path='' as $$
declare a babo_recharge_draft.accounts%rowtype; x babo_recharge_draft.movements%rowtype; c babo_recharge_draft.credits%rowtype;
begin
 if p_request is null or p_coins is null or p_coins<=0 then return 'conflict'; end if;
 select * into a from babo_recharge_draft.accounts where buyer_id=p_buyer for update;
 if not found or a.frozen or a.session_id is distinct from p_session or a.expires_at<=babo_recharge_draft.ms() then return 'conflict'; end if;
 select * into x from babo_recharge_draft.movements where request_id=p_request;
 if found then
  if x.buyer_id=p_buyer and x.order_id=p_order and x.kind='spend' and x.delta=-p_coins then return 'duplicate'; end if;
  return 'conflict';
 end if;
 if not exists(select 1 from babo_recharge_draft.orders where id=p_order and buyer_id=p_buyer and status='credited') then return 'conflict'; end if;
 select * into c from babo_recharge_draft.credits where order_id=p_order for update;
 if not found or c.reversed or c.remaining<p_coins then return 'conflict'; end if;
 begin
  insert into babo_recharge_draft.movements(order_id,buyer_id,kind,delta,request_id) values(p_order,p_buyer,'spend',-p_coins,p_request);
  update babo_recharge_draft.credits set remaining=remaining-p_coins where order_id=p_order;
 exception when unique_violation then return 'conflict'; end;
 return 'spent';
end $$;
create function babo_recharge_draft.wallet(p_buyer uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('testOnly',true,'purchasedCoins',coalesce((select sum(delta) from babo_recharge_draft.movements where buyer_id=p_buyer),0),'withdrawableCents',0,'frozen',a.frozen)
 from babo_recharge_draft.accounts a where a.buyer_id=p_buyer
$$;
revoke all on all functions in schema babo_recharge_draft from public, anon, authenticated, service_role;
rollback;
