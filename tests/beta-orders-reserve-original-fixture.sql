CREATE OR REPLACE FUNCTION beta_internal.recharge_orders_reserve(p_buyer uuid, p_session uuid, p_operation uuid, p_coins integer, p_price_cents integer, p_collector text, p_application text, p_confirmed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g beta_internal.recharge_lab_release%rowtype; o beta_internal.recharge_lab_orders%rowtype; c beta_internal.recharge_lab_checkouts%rowtype; oid uuid;
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception using errcode='42501',message='Server only';end if;
 if p_confirmed is distinct from true or p_application is null or p_collector is null or p_price_cents is null or p_price_cents<=0
 or not exists(select 1 from auth.sessions s where s.id=p_session and s.user_id=p_buyer and (s.not_after is null or s.not_after>clock_timestamp()))
 then raise exception using errcode='55000',message='Closed Orders lab';end if;
 select * into g from beta_internal.recharge_lab_release where singleton for share;
 if not coalesce(g.enabled,false) or g.collector_id is distinct from p_collector or g.orders_application_id is distinct from p_application
 then raise exception using errcode='55000',message='Closed Orders lab';end if;
 oid:=beta_internal.recharge_lab_create(p_buyer,p_operation,p_coins);
 select * into strict o from beta_internal.recharge_lab_orders where id=oid for update;
 if o.price_cents is distinct from p_price_cents or o.status<>'pending' then raise exception using errcode='55000',message='Invalid reservation';end if;
 select * into c from beta_internal.recharge_lab_checkouts where order_id=oid for update;
 if found then
  if c.collector_id is distinct from p_collector or c.orders_application_id is distinct from p_application or c.preference_id is not null
  then raise exception using errcode='55000',message='Invalid reservation';end if;
  return jsonb_build_object('orderId',oid,'state',case when c.state='creating' then 'in_progress' else c.state end,'providerOrderId',c.provider_order_id);
 end if;
 insert into beta_internal.recharge_lab_checkouts(order_id,collector_id,orders_application_id) values(oid,p_collector,p_application) returning * into c;
 return jsonb_build_object('orderId',oid,'state','reserved','reservationId',c.reservation_id,'coins',o.coins,'priceCents',o.price_cents);
end $function$;
