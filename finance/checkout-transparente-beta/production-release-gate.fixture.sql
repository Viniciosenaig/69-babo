-- Somente bancos descartáveis de teste. Nunca aplicar a um projeto conectado.
create table babo_internal.pix_wallet_release_gate (
 singleton boolean primary key check(singleton),
 owner_user_id uuid not null,
 app_id text not null,
 seller_id text not null,
 public_issuance boolean not null default false,
 private_issuance boolean not null default false,
 settlement_enabled boolean not null default false,
 staged_at timestamptz not null default clock_timestamp()
);
insert into babo_internal.pix_wallet_release_gate(singleton,owner_user_id,app_id,seller_id,settlement_enabled)
 values(true,'11111111-1111-4111-8111-111111111111','123','456',true);
