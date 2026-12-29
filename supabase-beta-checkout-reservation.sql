-- Beta only; private server candidate. No public or service-role grants.
do $$begin
 if to_regclass('beta_internal.recharge_lab_release') is null or to_regclass('public.babo_recharge_orders') is not null
 or (select enabled from beta_internal.recharge_lab_release where singleton) is distinct from false then raise exception 'Closed beta only';end if;
end$$;

create table beta_internal.recharge_lab_checkouts (
 order_id uuid primary key references beta_internal.recharge_lab_orders(id),
 collector_id text not null check(collector_id ~ '^[1-9][0-9]{0,24}$'),
 reservation_id uuid not null unique default gen_random_uuid(),
 state text not null default 'creating' check(state in ('creating','ready','uncertain')),
 preference_id text unique check(preference_id ~ '^[1-9][0-9]{0,24}-[a-zA-Z0-9-]{8,100}$'),
 created_at timestamptz not null default clock_timestamp(),
 resolved_at timestamptz,
 check((state='ready')=(preference_id is not null)),
 check((state='creating')=(resolved_at is null)),
 check(preference_id is null or split_part(preference_id,'-',1)=collector_id)
);
alter table beta_internal.recharge_lab_checkouts enable row level security;
alter table beta_internal.recharge_lab_checkouts force row level security;
revoke all on table beta_internal.recharge_lab_checkouts from public,anon,authenticated,service_role;

create function beta_internal.recharge_lab_checkout_reserve(
 p_buyer uuid,p_session uuid,p_operation uuid,p_coins int,p_price_cents int,p_collector text,p_confirmed boolean
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare g beta_internal.recharge_lab_release%rowtype; o beta_internal.recharge_lab_orders%rowtype; c beta_internal.recharge_lab_checkouts%rowtype; oid uuid; have_checkout boolean; session_until timestamptz;
begin
 if p_confirmed is distinct from true or p_price_cents is null or p_price_cents<=0 or p_collector is null
 or not exists(select 1 from auth.sessions s where s.id=p_session and s.user_id=p_buyer and (s.not_after is null or s.not_after>clock_timestamp())) then
 raise exception using errcode='55000',message='Checkout lab unavailable';end if;
 select * into g from beta_internal.recharge_lab_release where singleton for share;
 if not coalesce(g.enabled,false) or g.collector_id is distinct from p_collector then raise exception using errcode='55000',message='Checkout lab unavailable';end if;
 oid:=beta_internal.recharge_lab_create(p_buyer,p_operation,p_coins);
 select * into strict o from beta_internal.recharge_lab_orders where id=oid for update;
 if o.price_cents is distinct from p_price_cents or o.status<>'pending' then raise exception using errcode='55000',message='Checkout lab unavailable';end if;
 select * into c from beta_internal.recharge_lab_checkouts where order_id=oid for update;
 have_checkout:=found;
 -- The order/buyer/checkout locks may have delayed a valid initial request.
 -- Revalidate and hold the buyer's actual session before creating or releasing
 -- any checkout. Failure rolls back a newly-created order in this transaction.
 select s.not_after into session_until from auth.sessions s
  where s.id=p_session and s.user_id=p_buyer for share;
 if not found or (session_until is not null and session_until<=clock_timestamp())
 or not beta_internal.recharge_lab_eligible(p_buyer) then
  raise exception using errcode='55000',message='Checkout lab unavailable';end if;
 if have_checkout then
  if c.collector_id is distinct from p_collector then raise exception using errcode='55000',message='Checkout lab unavailable';end if;
  return jsonb_build_object('orderId',oid,'state',case when c.state='creating' then 'in_progress' else c.state end,'preferenceId',c.preference_id);
 end if;
 insert into beta_internal.recharge_lab_checkouts(order_id,collector_id) values(oid,p_collector) returning * into c;
 return jsonb_build_object('orderId',oid,'state','reserved','reservationId',c.reservation_id,'coins',o.coins,'priceCents',o.price_cents);
end$$;

-- Only the original reservation holder can record a provider result. No retry
-- after an unknown outcome: provider-side reconciliation is required first.
create function beta_internal.recharge_lab_checkout_finish(p_order uuid,p_reservation uuid,p_collector text,p_preference text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c beta_internal.recharge_lab_checkouts%rowtype; actual text;
begin
 select * into c from beta_internal.recharge_lab_checkouts where order_id=p_order for update;
 if not found or c.reservation_id is distinct from p_reservation or c.collector_id is distinct from p_collector then raise exception using errcode='55000',message='Checkout lab unavailable';end if;
 if p_preference is not null and (p_preference !~ '^[1-9][0-9]{0,24}-[a-zA-Z0-9-]{8,100}$' or split_part(p_preference,'-',1)<>c.collector_id) then raise exception using errcode='55000',message='Checkout lab unavailable';end if;
 actual:=case when p_preference is null then 'uncertain' else 'ready' end;
 if c.state='creating' then
  update beta_internal.recharge_lab_checkouts set state=actual,preference_id=p_preference,resolved_at=clock_timestamp() where order_id=p_order returning * into c;
 elsif c.state is distinct from actual or c.preference_id is distinct from p_preference then raise exception using errcode='55000',message='Checkout lab unavailable';end if;
 return jsonb_build_object('orderId',p_order,'state',c.state,'preferenceId',c.preference_id);
end$$;

create function beta_internal.recharge_lab_checkout_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' and new.state='creating' then return new;end if;
 if tg_op='UPDATE' and old.state='creating' and new.state in ('ready','uncertain') and
 (old.order_id,old.collector_id,old.reservation_id,old.created_at) is not distinct from (new.order_id,new.collector_id,new.reservation_id,new.created_at) then return new;end if;
 raise exception using errcode='55000',message='Checkout reservation immutable';
end$$;
create trigger recharge_lab_checkout_guard before insert or update or delete on beta_internal.recharge_lab_checkouts for each row execute function beta_internal.recharge_lab_checkout_guard();

-- Route only independently verified test-mode payment snapshots received by a
-- future authenticated server. Existing lab settlement functions stay private.
create function beta_internal.recharge_lab_checkout_settle(
 p_order uuid,p_payment text,p_collector text,p_reference uuid,p_currency text,p_amount_cents int,p_refunded_cents int,p_status text,p_status_detail text,p_live_mode boolean
) returns uuid language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from beta_internal.recharge_lab_checkouts where order_id=p_order and collector_id=p_collector and state='ready') then
 raise exception using errcode='55000',message='Verified checkout required';end if;
 if p_status='approved' and p_status_detail='accredited' and p_refunded_cents=0 then
 return beta_internal.recharge_lab_settle(p_order,p_payment,p_collector,p_reference,p_currency,p_amount_cents,p_refunded_cents,p_status,p_status_detail,p_live_mode);
 end if;
 return beta_internal.recharge_lab_record_adverse(p_order,p_payment,p_collector,p_reference,p_currency,p_amount_cents,p_refunded_cents,p_status,p_status_detail,p_live_mode);
end$$;
revoke all on function beta_internal.recharge_lab_checkout_reserve(uuid,uuid,uuid,int,int,text,boolean),
 beta_internal.recharge_lab_checkout_finish(uuid,uuid,text,text),beta_internal.recharge_lab_checkout_guard(),
 beta_internal.recharge_lab_checkout_settle(uuid,text,text,uuid,text,int,int,text,text,boolean) from public,anon,authenticated,service_role;
