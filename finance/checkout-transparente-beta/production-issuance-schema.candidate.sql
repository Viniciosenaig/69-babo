-- Candidate; requires production-credit-schema.candidate.sql, private worker and reviewed activation.
create table babo_internal.pix_wallet_attempts(
 recharge_order_id uuid primary key references public.babo_recharge_orders(id) on delete restrict,
 buyer_operation_id uuid not null,
 environment text not null check(environment='production'),
 application_id text not null check(application_id ~ '^[1-9][0-9]{0,24}$'),
 seller_id text not null check(seller_id ~ '^[1-9][0-9]{0,24}$'),
 state text not null default 'reserved' check(state in ('reserved','attempted','bound','review','cancelled')),
 attempted_at timestamptz
);
create index pix_wallet_attempt_operation on babo_internal.pix_wallet_attempts(buyer_operation_id);
alter table babo_internal.pix_wallet_attempts enable row level security;
revoke all on table babo_internal.pix_wallet_attempts from public, anon, authenticated;
