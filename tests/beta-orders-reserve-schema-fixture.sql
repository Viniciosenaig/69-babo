-- Minimal synthetic schema delta matching the deployed Orders reservation contract.
-- This is not an Orders deployment migration.
alter table beta_internal.recharge_lab_release
 add column orders_application_id text check(orders_application_id ~ '^[1-9][0-9]{0,24}$');
alter table beta_internal.recharge_lab_checkouts
 add column orders_application_id text check(orders_application_id ~ '^[1-9][0-9]{0,24}$'),
 add column provider_order_id text unique check(provider_order_id ~ '^ORDTST[0-9A-Z]{26}$');
alter table beta_internal.recharge_lab_checkouts drop constraint recharge_lab_checkouts_check;
alter table beta_internal.recharge_lab_checkouts
 add constraint recharge_checkout_exclusive_api check((orders_application_id is null and provider_order_id is null) or (orders_application_id is not null and preference_id is null)),
 add constraint recharge_checkout_ready_ref check((state='ready')=(preference_id is not null or provider_order_id is not null));
create or replace function beta_internal.recharge_lab_checkout_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' and new.state='creating' and new.provider_order_id is null and new.preference_id is null then return new;end if;
 if tg_op='UPDATE' and old.state='creating' and new.state in ('ready','uncertain') and
 (old.order_id,old.collector_id,old.reservation_id,old.created_at,old.orders_application_id)
 is not distinct from (new.order_id,new.collector_id,new.reservation_id,new.created_at,new.orders_application_id) then return new;end if;
 raise exception using errcode='55000',message='Checkout reservation immutable';
end$$;
\i tests/beta-orders-reserve-original-fixture.sql
revoke all on function beta_internal.recharge_orders_reserve(uuid,uuid,uuid,int,int,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function beta_internal.recharge_orders_reserve(uuid,uuid,uuid,int,int,text,text,boolean) to service_role;
create function public.babo_beta_orders_reserve(p_buyer uuid,p_session uuid,p_operation uuid,p_coins int,p_price_cents int,p_collector text,p_application text,p_confirmed boolean)
returns jsonb language sql security invoker set search_path='' as $$
 select beta_internal.recharge_orders_reserve(p_buyer,p_session,p_operation,p_coins,p_price_cents,p_collector,p_application,p_confirmed)
$$;
revoke all on function public.babo_beta_orders_reserve(uuid,uuid,uuid,int,int,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.babo_beta_orders_reserve(uuid,uuid,uuid,int,int,text,text,boolean) to service_role;
