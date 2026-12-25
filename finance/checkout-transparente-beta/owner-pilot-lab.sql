
-- Local simulation ONLY: never install on a shared or production database.
begin;
do $$begin if current_setting('babo.transparent_test',true) is distinct from 'offline-only' then raise exception 'Offline test only'; end if; end$$;
create schema transparent_owner_pilot_lab;
revoke all on schema transparent_owner_pilot_lab from public,anon,authenticated;

create table transparent_owner_pilot_lab.slot(
 id boolean primary key default true check(id),
 owner_id uuid not null,
 reference uuid not null unique,
 app_id text not null check(app_id ~ '^[1-9][0-9]{0,24}$'),
 receiver text not null check(receiver ~ '^[1-9][0-9]{0,24}$'),
 coins int not null check(coins between 1 and 1000),
 cents int not null check(cents between 1 and 10000),
 activated boolean not null default false,
 expires_at timestamptz not null,
 operation_id uuid,
 provider_order_id text,
 provider_payment_id text,
 review_required boolean not null default false,
 check((provider_order_id is null)=(provider_payment_id is null)),
 check(provider_order_id is null or operation_id is not null)
);
create table transparent_owner_pilot_lab.credits(
 reference uuid primary key,
 owner_id uuid not null,
 coins int not null check(coins>0),
 provider_payment_id text unique not null,
 credited_at timestamptz not null default clock_timestamp()
);
revoke all on all tables in schema transparent_owner_pilot_lab from public,anon,authenticated;

-- Backend-only access. Verified identity and AAL are derived from a signed user session, never a request body.
create function transparent_owner_pilot_lab.claim(p_buyer uuid,p_aal text,p_operation uuid,p_cents int,p_coins int) returns uuid
language plpgsql security invoker set search_path='' as $$
declare s transparent_owner_pilot_lab.slot%rowtype;
begin
 if p_aal is distinct from 'aal2' or p_operation is null then return null; end if;
 select * into s from transparent_owner_pilot_lab.slot where id=true for update;
 if not found or not s.activated or s.review_required or s.expires_at<=clock_timestamp() or s.owner_id is distinct from p_buyer or s.cents is distinct from p_cents or s.coins is distinct from p_coins then return null; end if;
 if s.operation_id is not null then
   if s.operation_id is not distinct from p_operation then return s.reference; end if;
   return null;
 end if;
 update transparent_owner_pilot_lab.slot set operation_id=p_operation where id=true;
 return s.reference;
end$$;
create function transparent_owner_pilot_lab.bind_order(p_ref uuid,p_app text,p_receiver text,p_order text,p_payment text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare s transparent_owner_pilot_lab.slot%rowtype;
begin
 select * into s from transparent_owner_pilot_lab.slot where id=true for update;
 if not found or s.operation_id is null or s.review_required or s.reference is distinct from p_ref then return false; end if;
 if s.app_id is distinct from p_app or s.receiver is distinct from p_receiver or p_order is null or p_payment is null
 or p_order !~ '^ORDTST[A-Z0-9]{26}$' or p_payment !~ '^PAY[A-Z0-9]{12,64}$'
 or (s.provider_order_id is not null and (s.provider_order_id,s.provider_payment_id) is distinct from (p_order,p_payment)) then
   update transparent_owner_pilot_lab.slot set review_required=true where id=true;
   return false;
 end if;
 update transparent_owner_pilot_lab.slot set provider_order_id=p_order,provider_payment_id=p_payment where id=true;
 return true;
end$$;
-- Called only after the server independently reads a Sandbox fixture order. No initiation or credit on an unverified callback alone.
create function transparent_owner_pilot_lab.settle(p_ref uuid,p_app text,p_receiver text,p_order text,p_payment text,p_cents int,p_state text,p_mode text,p_method text) returns text
language plpgsql security invoker set search_path='' as $$
declare s transparent_owner_pilot_lab.slot%rowtype;
begin
 select * into s from transparent_owner_pilot_lab.slot where id=true for update;
 if not found or s.provider_order_id is null or s.reference is distinct from p_ref or s.review_required then return 'review'; end if;
 if p_mode is distinct from 'fixture_sandbox' or p_method is distinct from 'pix' or s.app_id is distinct from p_app or s.receiver is distinct from p_receiver
 or s.provider_order_id is distinct from p_order or s.provider_payment_id is distinct from p_payment or s.cents is distinct from p_cents
 or p_state is null or p_state not in ('waiting_transfer','accredited') then
   update transparent_owner_pilot_lab.slot set review_required=true where id=true;
   return 'review';
 end if;
 if exists(select 1 from transparent_owner_pilot_lab.credits where reference=p_ref) then return 'credited'; end if;
 if p_state='waiting_transfer' then return 'pending'; end if;
 insert into transparent_owner_pilot_lab.credits(reference,owner_id,coins,provider_payment_id) values(s.reference,s.owner_id,s.coins,s.provider_payment_id);
 return 'credited';
end$$;
revoke execute on function transparent_owner_pilot_lab.claim(uuid,text,uuid,int,int),transparent_owner_pilot_lab.bind_order(uuid,text,text,text,text),transparent_owner_pilot_lab.settle(uuid,text,text,text,text,int,text,text,text) from public,anon,authenticated;
commit;
