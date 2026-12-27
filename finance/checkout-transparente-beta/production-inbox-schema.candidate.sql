-- Internal receiver inbox. Apply only as part of the reviewed full deployment.
-- An authenticated delivery is a request to consult the provider, not proof of funds.
create table babo_internal.pix_wallet_delivery_inbox (
 request_id text primary key check (request_id ~ '^[A-Za-z0-9_-]{8,120}$'),
 external_order_id text not null references babo_internal.pix_wallet_bindings(external_order_id) on delete restrict,
 action text not null check (action ~ '^order[.][a-z_]{2,35}$'),
 signed_at timestamptz not null,
 received_at timestamptz not null default clock_timestamp()
);
alter table babo_internal.pix_wallet_delivery_inbox enable row level security;
revoke all on table babo_internal.pix_wallet_delivery_inbox from public, anon, authenticated;
