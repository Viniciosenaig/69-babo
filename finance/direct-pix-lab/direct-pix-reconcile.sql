-- Isolated simulation only. No API, QR, key, charge, real transfer or spendable balance.
-- The future caller must obtain structured settlement from the bank's authenticated API;
-- never construct this object from a user's message, upload, receipt or frontend.
begin;
do $$begin
 if current_setting('babo.simulated_direct_pix',true) is distinct from 'local-tests-only' then
  raise exception 'Isolated local test only';
 end if;
end$$;
create schema babo_direct_pix_sim;
revoke all on schema babo_direct_pix_sim from public;
create table babo_direct_pix_sim.orders (
 id uuid primary key,
 bank_reference text unique not null check(bank_reference like 'SIM-ORDER-%'),
 account_id text not null check(account_id like 'SIM-ACCOUNT-%'),
 buyer_id uuid not null,
 coins int not null check(coins>0),
 cents int not null check(cents>0),
 opened_at timestamptz not null
);
create table babo_direct_pix_sim.credits (
 order_id uuid primary key references babo_direct_pix_sim.orders,
 bank_transfer_id text unique not null check(bank_transfer_id like 'SIM-TRANSFER-%'),
 coins int not null,
 verified_at timestamptz not null
);
revoke all on all tables in schema babo_direct_pix_sim from public;
create function babo_direct_pix_sim.reconcile(
 p_ref text, p_account text, p_transfer text, p_amount int, p_currency text,
 p_direction text, p_status text, p_settled_at timestamptz
) returns text language plpgsql security invoker set search_path='' as $$
declare o babo_direct_pix_sim.orders%rowtype; c babo_direct_pix_sim.credits%rowtype; done bool;
begin
 if p_ref is null or p_transfer is null or p_transfer not like 'SIM-TRANSFER-%' then return 'review'; end if;
 select * into o from babo_direct_pix_sim.orders where bank_reference=p_ref for update;
 if not found then return 'review'; end if;
 if p_account is distinct from o.account_id or p_amount is distinct from o.cents
  or p_currency is distinct from 'BRL' or p_direction is distinct from 'incoming'
  or p_status is distinct from 'settled' or p_settled_at is null
  or p_settled_at < o.opened_at or p_settled_at > statement_timestamp() then return 'review'; end if;
 select * into c from babo_direct_pix_sim.credits where order_id=o.id;
 if found then
  return case when c.bank_transfer_id=p_transfer then 'already_credited' else 'review' end;
 end if;
 insert into babo_direct_pix_sim.credits(order_id,bank_transfer_id,coins,verified_at)
 values(o.id,p_transfer,o.coins,statement_timestamp())
 on conflict do nothing returning true into done;
 return case when done then 'credited' else 'review' end;
end$$;
revoke execute on function babo_direct_pix_sim.reconcile(text,text,text,int,text,text,text,timestamptz) from public;
commit;
