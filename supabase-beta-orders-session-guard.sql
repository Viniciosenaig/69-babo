-- Beta Orders API: narrow patch of the deployed reservation function.
-- Apply only over the verified deployed definition or in the disposable fixture.
do $$begin
 if to_regclass('beta_internal.invites') is null or to_regclass('public.babo_recharge_orders') is not null
 or not exists(select 1 from pg_proc where oid=to_regprocedure('beta_internal.recharge_orders_reserve(uuid,uuid,uuid,integer,integer,text,text,boolean)')
 and md5(prosrc)='9892a5052d97b9e194af0bff358af457'
 and prosecdef and proowner='postgres'::regrole
 and proconfig=array['search_path=""'] and provolatile='v' and prorettype='jsonb'::regtype
 and proacl::text='{postgres=X/postgres,service_role=X/postgres}')
 then raise exception 'Unexpected Orders lab baseline';end if;
end$$;
CREATE OR REPLACE FUNCTION beta_internal.recharge_orders_reserve(p_buyer uuid, p_session uuid, p_operation uuid, p_coins integer, p_price_cents integer, p_collector text, p_application text, p_confirmed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g beta_internal.recharge_lab_release%rowtype; o beta_internal.recharge_lab_orders%rowtype; c beta_internal.recharge_lab_checkouts%rowtype; oid uuid; have_checkout boolean; session_until timestamptz;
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
 have_checkout:=found;
 -- Authorization may have changed during the buyer, order or checkout wait.
 select s.not_after into session_until from auth.sessions s
  where s.id=p_session and s.user_id=p_buyer for share;
 if not found or (session_until is not null and session_until<=clock_timestamp())
 or not beta_internal.recharge_lab_eligible(p_buyer) then
  raise exception using errcode='55000',message='Closed Orders lab';end if;
 if have_checkout then
  if c.collector_id is distinct from p_collector or c.orders_application_id is distinct from p_application or c.preference_id is not null
  then raise exception using errcode='55000',message='Invalid reservation';end if;
  return jsonb_build_object('orderId',oid,'state',case when c.state='creating' then 'in_progress' else c.state end,'providerOrderId',c.provider_order_id);
 end if;
 insert into beta_internal.recharge_lab_checkouts(order_id,collector_id,orders_application_id) values(oid,p_collector,p_application) returning * into c;
 return jsonb_build_object('orderId',oid,'state','reserved','reservationId',c.reservation_id,'coins',o.coins,'priceCents',o.price_cents);
end $function$;
