-- Beta only. Immutable adverse-event register; no refund API, withdrawal, or spending.
do $$begin
 if to_regclass('beta_internal.recharge_lab_credits') is null or to_regclass('public.babo_recharge_orders') is not null
 or (select enabled from beta_internal.recharge_lab_release where singleton) is distinct from false
 or exists(select 1 from beta_internal.recharge_lab_credits) then raise exception 'Closed beta only';end if;
end$$;
create table beta_internal.recharge_lab_adverse(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references beta_internal.recharge_lab_credits(order_id),
 kind text not null check(kind in ('partial_review','dispute_review','chargeback_review','full_reversal')),
 refunded_cents int not null check(refunded_cents>=0),
 observed_at timestamptz not null default clock_timestamp(),
 unique(order_id,kind,refunded_cents)
);
alter table beta_internal.recharge_lab_adverse enable row level security;
alter table beta_internal.recharge_lab_adverse force row level security;
revoke all on beta_internal.recharge_lab_adverse from public,anon,authenticated,service_role;

-- This accepts only a server-verified provider snapshot. No API privileges.
-- The gate can halt NEW settlements but must not hide adverse events for
-- already credited orders. Collector remains bound and required.
create function beta_internal.recharge_lab_record_adverse(
 p_order uuid,p_payment text,p_collector text,p_reference uuid,p_currency text,p_amount_cents int,
 p_refunded_cents int,p_status text,p_status_detail text,p_live_mode boolean
) returns uuid language plpgsql security invoker set search_path='' as $$
declare g beta_internal.recharge_lab_release%rowtype; c beta_internal.recharge_lab_credits%rowtype; v_kind text; v_id uuid;
begin
 if current_setting('transaction_isolation')<>'read committed' or p_order is null or p_payment is null
 or p_reference is distinct from p_order or p_currency is distinct from 'BRL' or p_live_mode is distinct from false
 or p_amount_cents is null or p_refunded_cents is null or p_refunded_cents<0 or p_refunded_cents>p_amount_cents
 then raise exception using errcode='55000',message='Adverse snapshot unavailable';end if;
 select * into g from beta_internal.recharge_lab_release where singleton for share;
 if g.collector_id is null or g.collector_id is distinct from p_collector then raise exception using errcode='55000',message='Adverse snapshot unavailable';end if;
 select * into c from beta_internal.recharge_lab_credits where order_id=p_order;
 if not found or c.payment_id<>p_payment or c.price_cents<>p_amount_cents then raise exception using errcode='55000',message='Adverse snapshot unavailable';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(c.buyer_id::text,73800));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_payment,73802));
 -- A full refund requires both provider status and exact total amount; a partial
 -- or disputed payment freezes all its coins, rather than guessing a conversion.
 v_kind:=case
  when p_status='refunded' and p_refunded_cents=p_amount_cents then 'full_reversal'
  when p_status='charged_back' then 'chargeback_review'
  when p_status='in_mediation' then 'dispute_review'
  when p_status='approved' and p_status_detail in ('partially_refunded','partially_bpp_refunded','partially_bpp_covered') and p_refunded_cents between 1 and p_amount_cents-1 then 'partial_review'
  else null end;
 if v_kind is null then raise exception using errcode='55000',message='Adverse snapshot unavailable';end if;
 select id into v_id from beta_internal.recharge_lab_adverse where order_id=p_order and kind=v_kind and refunded_cents=p_refunded_cents;
 if found then return v_id;end if;
 insert into beta_internal.recharge_lab_adverse(order_id,kind,refunded_cents) values(p_order,v_kind,p_refunded_cents) returning id into v_id;
 return v_id;
end$$;
create function beta_internal.recharge_lab_adverse_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare price int;
begin
 if tg_op<>'INSERT' then raise exception using errcode='55000',message='Adverse event immutable';end if;
 select price_cents into price from beta_internal.recharge_lab_credits where order_id=new.order_id;
 if price is null or new.refunded_cents>price or (new.kind='full_reversal' and new.refunded_cents<>price)
 or (new.kind='partial_review' and new.refunded_cents not between 1 and price-1)
 then raise exception using errcode='55000',message='Invalid adverse event';end if;
 return new;
end$$;
create trigger recharge_lab_adverse_guard before insert or update or delete on beta_internal.recharge_lab_adverse for each row execute function beta_internal.recharge_lab_adverse_guard();

-- Replays, older events and restored status do not clear an adverse review.
-- A full reversal supersedes a hold. "Unheld" is informational, NOT spendable.
create function beta_internal.recharge_lab_reconciliation(p_buyer uuid)
returns table(credited_coins bigint,reversed_coins bigint,held_coins bigint,unheld_coins bigint)
language sql stable security invoker set search_path='' as $$
 with x as (
  select c.coins,exists(select 1 from beta_internal.recharge_lab_adverse a where a.order_id=c.order_id and a.kind='full_reversal') as reversed,
   exists(select 1 from beta_internal.recharge_lab_adverse a where a.order_id=c.order_id) as adverse
  from beta_internal.recharge_lab_credits c where c.buyer_id=p_buyer
 )
 select coalesce(sum(coins),0),coalesce(sum(coins) filter(where reversed),0),
 coalesce(sum(coins) filter(where adverse and not reversed),0),coalesce(sum(coins) filter(where not adverse),0) from x
$$;
revoke all on function beta_internal.recharge_lab_record_adverse(uuid,text,text,uuid,text,int,int,text,text,boolean),beta_internal.recharge_lab_adverse_guard(),beta_internal.recharge_lab_reconciliation(uuid) from public,anon,authenticated,service_role;
