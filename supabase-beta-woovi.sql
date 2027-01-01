-- Candidate for Supabase project qbqwppcpihcunmdbcodv only.
do $$begin
 if to_regclass('beta_internal.recharge_lab_packages') is null
    or to_regclass('beta_internal.recharge_lab_testers') is null
    or to_regclass('public.babo_recharge_orders') is not null
 then raise exception 'Beta only'; end if;
end$$;
create table beta_internal.woovi_release(singleton boolean primary key check(singleton),enabled boolean not null default false);
insert into beta_internal.woovi_release values(true,false);
create table beta_internal.woovi_orders(
 id uuid primary key default gen_random_uuid(),
 buyer uuid not null references auth.users(id),
 coins int not null, amount int not null,
 transaction_id text unique check(transaction_id ~ '^[0-9A-Za-z-]{12,100}$'),
 foreign key(coins,amount) references beta_internal.recharge_lab_packages(coins,price_cents)
);
create table beta_internal.woovi_credits(
 order_id uuid primary key references beta_internal.woovi_orders(id),
 end_to_end_id text not null unique check(end_to_end_id ~ '^(E[0-9]{8}[0-9A-Za-z]{23}|E555[0-9]{12}[0-9A-Za-z]{11})$'),
 credited_at timestamptz not null default clock_timestamp()
);
do $$declare t text; begin
 foreach t in array array['woovi_release','woovi_orders','woovi_credits'] loop
  execute format('alter table beta_internal.%I enable row level security',t);
  execute format('alter table beta_internal.%I force row level security',t);
  execute format('revoke all on beta_internal.%I from public,anon,authenticated,service_role',t);
 end loop;
end$$;
-- Orders are provisioned by a trusted Beta database operator only; there is no public minting or reservation RPC.
create or replace function public.beta_woovi_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o beta_internal.woovi_orders;
begin
 select * into o from beta_internal.woovi_orders where id=p_order;
 if not found then return null; end if;
 -- A known order must remain retryable while the Beta is paused.
 -- An RPC error maps to 503, never to a successful ignored webhook.
 if not exists(select 1 from beta_internal.woovi_release where singleton and enabled)
    or beta_internal.recharge_lab_eligible(o.buyer) is not true
 then raise exception 'beta order unavailable'; end if;
 return jsonb_build_object('id',o.id,'coins',o.coins,'amount',o.amount,'provider','woovi-sandbox','transactionId',o.transaction_id);
end$$;
create function public.beta_woovi_bind(p_order uuid,p_transaction text) returns boolean
language plpgsql security definer set search_path='' as $$
declare o beta_internal.woovi_orders;
begin
 perform 1 from beta_internal.woovi_release where singleton and enabled for share;
 if not found then raise exception 'beta disabled';end if;
 select * into strict o from beta_internal.woovi_orders where id=p_order for update;
 if not beta_internal.recharge_lab_eligible(o.buyer)
 or p_transaction is null or p_transaction !~ '^[0-9A-Za-z-]{12,100}$'
 or (o.transaction_id is not null and o.transaction_id<>p_transaction) then raise exception 'invalid binding'; end if;
 update beta_internal.woovi_orders set transaction_id=p_transaction where id=p_order and transaction_id is null;
 return true;
end$$;
create function public.beta_woovi_credit(p_order uuid,p_amount int,p_transaction text,p_payment text) returns text
language plpgsql security definer set search_path='' as $$
declare o beta_internal.woovi_orders; credited beta_internal.woovi_credits;
begin
 perform 1 from beta_internal.woovi_release where singleton and enabled for share;
 if not found then raise exception 'beta disabled';end if;
 select * into strict o from beta_internal.woovi_orders where id=p_order for update;
 if not beta_internal.recharge_lab_eligible(o.buyer) or p_amount is distinct from o.amount
 or o.transaction_id is null or p_transaction is distinct from o.transaction_id
 or p_payment is null or p_payment !~ '^(E[0-9]{8}[0-9A-Za-z]{23}|E555[0-9]{12}[0-9A-Za-z]{11})$' then raise exception 'invalid settlement';end if;
 insert into beta_internal.woovi_credits(order_id,end_to_end_id) values(o.id,p_payment) on conflict do nothing;
 if found then return 'credited';end if;
 select * into credited from beta_internal.woovi_credits where order_id=o.id;
 if found and credited.end_to_end_id=p_payment then return 'already_credited';end if;
 raise exception 'credit conflict';
end$$;
revoke all on function public.beta_woovi_order(uuid),public.beta_woovi_bind(uuid,text),public.beta_woovi_credit(uuid,int,text,text) from public,anon,authenticated,service_role;
grant execute on function public.beta_woovi_order(uuid),public.beta_woovi_bind(uuid,text),public.beta_woovi_credit(uuid,int,text,text) to service_role;

