-- Closed beta only. Restrict the transport to the server's service_role.
do $$begin
 if to_regclass('beta_internal.recharge_lab_checkouts') is null or to_regclass('public.babo_recharge_orders') is not null
 or (select enabled from beta_internal.recharge_lab_release where singleton) is distinct from false then raise exception 'Closed beta only';end if;
end$$;

create table beta_internal.recharge_lab_notifications(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references beta_internal.recharge_lab_checkouts(order_id),
 payment_id text not null check(payment_id ~ '^[1-9][0-9]{0,24}$'),
 collector_id text not null check(collector_id ~ '^[1-9][0-9]{0,24}$'),
 currency text not null check(currency ~ '^[A-Z]{3}$'),
 amount_cents int not null check(amount_cents>0),
 refunded_cents int not null check(refunded_cents between 0 and amount_cents),
 status text not null check(status ~ '^[a-z_]{1,64}$'),
 status_detail text not null check(status_detail ~ '^[a-z_0-9]{1,80}$'),
 outcome text not null check(outcome in ('credited','adverse','not_approved','review')),
 observed_at timestamptz not null default clock_timestamp(),
 unique(order_id,payment_id,collector_id,currency,amount_cents,refunded_cents,status,status_detail)
);
create index recharge_lab_notifications_payment_idx on beta_internal.recharge_lab_notifications(payment_id);
alter table beta_internal.recharge_lab_notifications enable row level security;
alter table beta_internal.recharge_lab_notifications force row level security;
revoke all on table beta_internal.recharge_lab_notifications from public,anon,authenticated,service_role;
create function beta_internal.recharge_lab_notifications_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin raise exception using errcode='55000',message='Notification immutable';end$$;
create trigger recharge_lab_notifications_guard before update or delete on beta_internal.recharge_lab_notifications for each row execute function beta_internal.recharge_lab_notifications_guard();
revoke all on function beta_internal.recharge_lab_notifications_guard() from public,anon,authenticated,service_role;

-- Definer bridges remain in private schema, check the service JWT and use only typed,
-- fixed SQL. No client role may directly execute any bridge or read the lab tables.
create function beta_internal.recharge_transport_preflight(p_buyer uuid,p_session uuid,p_collector text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception using errcode='42501',message='Server only';end if;
 return coalesce((select enabled and collector_id=p_collector from beta_internal.recharge_lab_release where singleton),false)
 and beta_internal.recharge_lab_eligible(p_buyer)
 and exists(select 1 from auth.sessions s where s.user_id=p_buyer and s.id=p_session and (s.not_after is null or s.not_after>clock_timestamp()));
end$$;

create function beta_internal.recharge_transport_reserve(p_buyer uuid,p_session uuid,p_operation uuid,p_coins int,p_price_cents int,p_collector text,p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not beta_internal.recharge_transport_preflight(p_buyer,p_session,p_collector) then raise exception using errcode='55000',message='Closed beta';end if;
 return beta_internal.recharge_lab_checkout_reserve(p_buyer,p_session,p_operation,p_coins,p_price_cents,p_collector,p_confirmed);
end$$;

create function beta_internal.recharge_transport_finish(p_order uuid,p_reservation uuid,p_collector text,p_preference text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception using errcode='42501',message='Server only';end if;
 return beta_internal.recharge_lab_checkout_finish(p_order,p_reservation,p_collector,p_preference);
end$$;

-- Called ONLY after handler checks HMAC and fetches the current test payment from
-- the official API. This SQL stores just reconciliation fields, no payer identity.
create function beta_internal.recharge_transport_receive(p_order uuid,p_payment text,p_collector text,p_currency text,p_amount_cents int,p_refunded_cents int,p_status text,p_status_detail text,p_live_mode boolean)
returns text language plpgsql security definer set search_path='' as $$
declare c beta_internal.recharge_lab_checkouts%rowtype; n beta_internal.recharge_lab_notifications%rowtype; o beta_internal.recharge_lab_orders%rowtype; result text;
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception using errcode='42501',message='Server only';end if;
 if current_setting('transaction_isolation')<>'read committed' or p_live_mode is distinct from false or p_order is null
 or p_payment is null or p_payment !~ '^[1-9][0-9]{0,24}$' or p_collector is null or p_collector !~ '^[1-9][0-9]{0,24}$'
 or p_currency is null or p_currency !~ '^[A-Z]{3}$' or p_amount_cents is null or p_amount_cents<=0
 or p_refunded_cents is null or p_refunded_cents<0 or p_refunded_cents>p_amount_cents
 or p_status is null or p_status !~ '^[a-z_]{1,64}$' or p_status_detail is null or p_status_detail !~ '^[a-z_0-9]{1,80}$' then
 raise exception using errcode='55000',message='Invalid test snapshot';end if;
 -- Serialize all notifications for this order and payment. Independent from
 -- existing ledger advisory lock namespaces. No external call within locks.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_order::text,73803));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_payment,73804));
 select * into c from beta_internal.recharge_lab_checkouts where order_id=p_order;
 if not found or c.collector_id<>p_collector then return 'unmatched';end if;
 select * into strict o from beta_internal.recharge_lab_orders where id=p_order;
 select * into n from beta_internal.recharge_lab_notifications where (order_id,payment_id,collector_id,currency,amount_cents,refunded_cents,status,status_detail)
  =(p_order,p_payment,p_collector,p_currency,p_amount_cents,p_refunded_cents,p_status,p_status_detail);
 if found then return n.outcome;end if;
 result:='review';
 if p_currency='BRL' and p_amount_cents=o.price_cents and c.state='ready'
 and not exists(select 1 from beta_internal.recharge_lab_notifications e where e.payment_id=p_payment and e.order_id<>p_order)
 then
  if p_status='approved' and p_status_detail='accredited' and p_refunded_cents=0 then
   -- Don't credit after any adverse/out-of-order snapshot or a held review.
   if not exists(select 1 from beta_internal.recharge_lab_notifications e where e.order_id=p_order
    and (e.outcome in ('adverse','review') or e.refunded_cents>0 or e.status in ('refunded','charged_back','in_mediation'))) then
    begin
     perform beta_internal.recharge_lab_checkout_settle(p_order,p_payment,p_collector,p_order,p_currency,p_amount_cents,p_refunded_cents,p_status,p_status_detail,false);
     result:='credited';
    exception when sqlstate '55000' then result:='review';end;
   end if;
  elsif p_refunded_cents>0 or p_status in ('refunded','charged_back','in_mediation') then
   begin
    perform beta_internal.recharge_lab_checkout_settle(p_order,p_payment,p_collector,p_order,p_currency,p_amount_cents,p_refunded_cents,p_status,p_status_detail,false);
    result:='adverse';
   exception when sqlstate '55000' then result:='review';end;
  elsif p_status in ('pending','in_process','authorized','rejected','cancelled') then result:='not_approved';
  end if;
 end if;
 insert into beta_internal.recharge_lab_notifications(order_id,payment_id,collector_id,currency,amount_cents,refunded_cents,status,status_detail,outcome)
 values(p_order,p_payment,p_collector,p_currency,p_amount_cents,p_refunded_cents,p_status,p_status_detail,result);
 return result;
end$$;

-- Exposed entrypoints use SECURITY INVOKER, do not grant to web clients.
create function public.babo_beta_recharge_preflight(p_buyer uuid,p_session uuid,p_collector text)
returns boolean language sql security invoker set search_path='' as $$
 select beta_internal.recharge_transport_preflight(p_buyer,p_session,p_collector)
$$;
create function public.babo_beta_recharge_reserve(p_buyer uuid,p_session uuid,p_operation uuid,p_coins int,p_price_cents int,p_collector text,p_confirmed boolean)
returns jsonb language sql security invoker set search_path='' as $$
 select beta_internal.recharge_transport_reserve(p_buyer,p_session,p_operation,p_coins,p_price_cents,p_collector,p_confirmed)
$$;
create function public.babo_beta_recharge_finish(p_order uuid,p_reservation uuid,p_collector text,p_preference text)
returns jsonb language sql security invoker set search_path='' as $$
 select beta_internal.recharge_transport_finish(p_order,p_reservation,p_collector,p_preference)
$$;
create function public.babo_beta_recharge_receive(p_order uuid,p_payment text,p_collector text,p_currency text,p_amount_cents int,p_refunded_cents int,p_status text,p_status_detail text,p_live_mode boolean)
returns text language sql security invoker set search_path='' as $$
 select beta_internal.recharge_transport_receive(p_order,p_payment,p_collector,p_currency,p_amount_cents,p_refunded_cents,p_status,p_status_detail,p_live_mode)
$$;
do $$declare f record;begin
 for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where (n.nspname='public' and p.proname in ('babo_beta_recharge_preflight','babo_beta_recharge_reserve','babo_beta_recharge_finish','babo_beta_recharge_receive'))
 or (n.nspname='beta_internal' and p.proname in ('recharge_transport_preflight','recharge_transport_reserve','recharge_transport_finish','recharge_transport_receive'))
 loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',f.sig);
 execute format('grant execute on function %s to service_role',f.sig);
 end loop;
end$$;
-- Both SQL and handler gates remain closed. No real payment path or payout API.
