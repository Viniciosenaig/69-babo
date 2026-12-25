
-- PRIVATE SCHEMA CONTRACT FOR DISPOSABLE LABS ONLY.
begin;
do $$begin if current_setting('babo.transparent_test',true) is distinct from 'offline-only' then raise exception 'Offline test only'; end if; end$$;
create schema babo_owner_pix_pilot;
revoke all on schema babo_owner_pix_pilot from public, anon, authenticated;
create table babo_owner_pix_pilot.slot (
 singleton boolean primary key default true check(singleton),
 owner_id uuid not null,
 reference uuid not null unique,
 price_cents int not null check(price_cents=599),
 coins int not null check(coins=100),
 app_id text not null check(app_id ~ '^[1-9][0-9]{0,24}$'),
 receiver_id text not null check(receiver_id ~ '^[1-9][0-9]{0,24}$'),
 currency text not null default 'BRL' check(currency='BRL'),
 provider_order_id text unique,
 provider_payment_id text unique,
 review_required boolean not null default false,
 review_reason text check(review_reason is null or review_reason in ('identity_or_amount','provider_review')),
 operation_id uuid,
 activated boolean not null default false,
 claimed_until timestamptz not null,
 check ((provider_payment_id is null) = (provider_order_id is null)),
 check(provider_order_id is null or operation_id is not null)
);
revoke all on babo_owner_pix_pilot.slot from public,anon,authenticated;
commit;
