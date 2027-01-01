-- Candidate, isolated Beta only. No real wallet or payout integration.
-- This file is intended for a dedicated QA transaction or a reviewed Beta migration.
create table beta_internal.asaas_static_orders_v2 (
  reference text primary key,
  user_ref text not null,
  qr_id text not null unique,
  price_cents integer not null check (price_cents=100),
  test_coins integer not null check (test_coins=10),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check(expires_at>issued_at),
  state text not null default 'issued' check(state in ('issued','credited','review'))
);
create table beta_internal.asaas_static_credits_v2 (
  reference text primary key references beta_internal.asaas_static_orders_v2(reference),
  payment_id text unique not null,
  statement_id text unique not null,
  price_cents integer not null check(price_cents=100),
  test_coins integer not null check(test_coins=10),
  credited_at timestamptz not null default now()
);
alter table beta_internal.asaas_static_orders_v2 enable row level security;
alter table beta_internal.asaas_static_credits_v2 enable row level security;
revoke all on beta_internal.asaas_static_orders_v2,beta_internal.asaas_static_credits_v2 from public,anon,authenticated;
-- Only the trusted QA backend may write validated evidence; no browser grant.
grant select,insert,update on beta_internal.asaas_static_orders_v2 to service_role;
grant select,insert on beta_internal.asaas_static_credits_v2 to service_role;

create function beta_internal.asaas_static_settle_v2(
 p_reference text,p_qr_id text,p_payment_id text,p_statement_id text,
 p_price_cents integer,p_status text,p_billing text,p_statement_type text,
 p_received_at timestamptz
) returns text language plpgsql security invoker set search_path='' as $$
declare o beta_internal.asaas_static_orders_v2%rowtype;
        c beta_internal.asaas_static_credits_v2%rowtype;
        inserted integer;
begin
 select * into o from beta_internal.asaas_static_orders_v2 where reference=p_reference for update;
 if not found then return 'unknown_order'; end if;
 if o.state='review' then return 'review'; end if;
 -- Backend must independently verify bank responses, account and absence of refund;
 -- the SQL layer never treats a client claim as proof and grants no client execution.
 if p_qr_id is distinct from o.qr_id or p_price_cents is distinct from o.price_cents or
    p_status is distinct from 'RECEIVED' or p_billing is distinct from 'PIX' or
    p_statement_type is distinct from 'PAYMENT_RECEIVED' or
    p_received_at is null or p_received_at<o.issued_at or p_received_at>=o.expires_at or p_received_at>now() or
    p_payment_id is null or p_payment_id !~ '^pay_[A-Za-z0-9_-]{4,96}$' or
    p_statement_id is null or p_statement_id !~ '^[A-Za-z0-9_-]{8,100}$' then
    return 'not_verified';
 end if;
 select * into c from beta_internal.asaas_static_credits_v2 where reference=o.reference;
 if found then
    if c.payment_id=p_payment_id and c.statement_id=p_statement_id then return 'already_credited'; end if;
    update beta_internal.asaas_static_orders_v2 set state='review' where reference=o.reference;
    return 'review';
 end if;
 insert into beta_internal.asaas_static_credits_v2(reference,payment_id,statement_id,price_cents,test_coins)
 values(o.reference,p_payment_id,p_statement_id,o.price_cents,o.test_coins)
 on conflict do nothing;
 get diagnostics inserted=row_count;
 if inserted=0 then
    update beta_internal.asaas_static_orders_v2 set state='review' where reference=o.reference;
    return 'review';
 end if;
 update beta_internal.asaas_static_orders_v2 set state='credited' where reference=o.reference;
 return 'credited';
end $$;
revoke all on function beta_internal.asaas_static_settle_v2(text,text,text,text,integer,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function beta_internal.asaas_static_settle_v2(text,text,text,text,integer,text,text,text,timestamptz) to service_role;
