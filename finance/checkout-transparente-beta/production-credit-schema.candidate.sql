-- Candidata: não aplicar em produção até conectar emissor, verificação e reversões.
-- Sem permissões para clientes, sem migração automática, sem ativar fluxos.
create table babo_internal.pix_wallet_bindings (
 recharge_order_id uuid primary key references public.babo_recharge_orders(id) on delete restrict,
 environment text not null check (environment='production'),
 external_order_id text not null unique check (external_order_id ~ '^ORD[A-Z0-9]{12,48}$' and external_order_id !~ '^ORDTST'),
 external_payment_id text not null unique check (external_payment_id ~ '^PAY[A-Z0-9]{12,48}$' and external_payment_id !~ '^PAYTST'),
 application_id text not null check (application_id ~ '^[1-9][0-9]{0,24}$'),
 seller_id text not null check (seller_id ~ '^[1-9][0-9]{0,24}$')
);
alter table babo_internal.pix_wallet_bindings enable row level security;
revoke all on table babo_internal.pix_wallet_bindings from public,anon,authenticated;
