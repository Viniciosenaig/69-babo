-- QA sandbox only. Applied in 69 BABO Beta; never run on production.
create table beta_internal.asaas_pix_lab_orders (
 reference text primary key check(reference='69babo-asaas-pix-wallet-lab-v1'),
 payment_id text not null unique check(payment_id ~ '^pay_[a-zA-Z0-9_-]{1,100}$'),
 customer_id text not null check(customer_id ~ '^cus_[a-zA-Z0-9_-]{1,100}$'),
 coins integer not null check(coins=180),
 price_cents integer not null check(price_cents=864),
 created_at timestamptz not null default now(),
 unique(reference,payment_id,coins,price_cents)
);
create table beta_internal.asaas_pix_lab_credits (
 reference text primary key,
 payment_id text not null unique,
 coins integer not null check(coins=180),
 price_cents integer not null check(price_cents=864),
 credited_at timestamptz not null default now(),
 foreign key(reference,payment_id,coins,price_cents) references beta_internal.asaas_pix_lab_orders(reference,payment_id,coins,price_cents)
);
alter table beta_internal.asaas_pix_lab_orders enable row level security;
alter table beta_internal.asaas_pix_lab_credits enable row level security;
revoke all on beta_internal.asaas_pix_lab_orders,beta_internal.asaas_pix_lab_credits from public,anon,authenticated,service_role;
grant select,insert on beta_internal.asaas_pix_lab_orders,beta_internal.asaas_pix_lab_credits to service_role;
create function public.asaas_pix_lab_register(p_ref text,p_payment text,p_customer text) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare o beta_internal.asaas_pix_lab_orders%rowtype;
begin
 if p_ref is distinct from '69babo-asaas-pix-wallet-lab-v1' then raise exception 'invalid lab reference'; end if;
 if not exists(select 1 from beta_internal.recharge_lab_packages where coins=180 and price_cents=864 and first_purchase_only=false) then raise exception 'catalog mismatch'; end if;
 insert into beta_internal.asaas_pix_lab_orders(reference,payment_id,customer_id,coins,price_cents)
 values(p_ref,p_payment,p_customer,180,864) on conflict(reference) do nothing;
 select * into strict o from beta_internal.asaas_pix_lab_orders where reference=p_ref;
 if o.payment_id is distinct from p_payment or o.customer_id is distinct from p_customer then raise exception 'order binding mismatch'; end if;
 return jsonb_build_object('registered',true,'test_only',true);
end $$;
create function public.asaas_pix_lab_settle(p_ref text,p_payment text,p_customer text,p_cents integer,p_billing text,p_status text) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare o beta_internal.asaas_pix_lab_orders%rowtype; affected integer;
begin
 if p_ref is distinct from '69babo-asaas-pix-wallet-lab-v1' or p_billing is distinct from 'PIX' or p_status is distinct from 'RECEIVED' then raise exception 'not confirmed sandbox pix'; end if;
 select * into strict o from beta_internal.asaas_pix_lab_orders where reference=p_ref;
 if o.payment_id is distinct from p_payment or o.customer_id is distinct from p_customer or o.price_cents is distinct from p_cents then raise exception 'payment mismatch'; end if;
 insert into beta_internal.asaas_pix_lab_credits(reference,payment_id,coins,price_cents) values(o.reference,o.payment_id,o.coins,o.price_cents) on conflict(reference) do nothing;
 get diagnostics affected = row_count;
 return jsonb_build_object('credited_now',affected=1,'test_coins',o.coins,'test_only',true,'real_wallet_credited',false);
end $$;
revoke all on function public.asaas_pix_lab_register(text,text,text),public.asaas_pix_lab_settle(text,text,text,integer,text,text) from public,anon,authenticated;
grant execute on function public.asaas_pix_lab_register(text,text,text),public.asaas_pix_lab_settle(text,text,text,integer,text,text) to service_role;
grant select on beta_internal.recharge_lab_packages to service_role;