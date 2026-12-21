-- DRAFT: execute only inside a rollback rehearsal in the isolated Beta project.
-- No production schema. No credential, no enabling gate, no public-client grant.
do $$
begin
 if not exists(select 1 from beta_internal.recharge_lab_release where singleton and not enabled and collector_id is null)
 or exists(select 1 from beta_internal.recharge_lab_orders)
 or exists(select 1 from beta_internal.recharge_lab_checkouts)
 or exists(select 1 from beta_internal.recharge_lab_credits)
 or exists(select 1 from beta_internal.recharge_lab_notifications) then
  raise exception 'Requires clean, disabled Beta recharge lab';
 end if;
end $$;

alter table beta_internal.recharge_lab_release
 add column orders_application_id text check(orders_application_id ~ '^[1-9][0-9]{0,24}$');
alter table beta_internal.recharge_lab_checkouts
 add column orders_application_id text check(orders_application_id ~ '^[1-9][0-9]{0,24}$'),
 add column provider_order_id text unique check(provider_order_id ~ '^ORDTST[0-9A-Z]{26}$');
alter table beta_internal.recharge_lab_checkouts drop constraint recharge_lab_checkouts_check,
 add constraint recharge_checkout_ready_ref check(
 (state='ready')=(preference_id is not null or provider_order_id is not null)),
 add constraint recharge_checkout_exclusive_api check(
 (orders_application_id is null and provider_order_id is null) or
 (orders_application_id is not null and preference_id is null));
alter table beta_internal.recharge_lab_credits drop constraint recharge_lab_credits_payment_id_check,
 add constraint recharge_credit_provider_id check(payment_id ~ '^([1-9][0-9]{0,24}|PAY[0-9A-Z]{26})$');

create table beta_internal.recharge_orders_observations(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references beta_internal.recharge_lab_checkouts(order_id),
 provider_order_id text not null check(provider_order_id ~ '^ORDTST[0-9A-Z]{26}$'),
 application_id text not null check(application_id ~ '^[1-9][0-9]{0,24}$'),
 collector_id text not null check(collector_id ~ '^[1-9][0-9]{0,24}$'),
 payment_id text check(payment_id ~ '^PAY[0-9A-Z]{26}$'),
 provider_at timestamptz not null,
 amount_cents int not null check(amount_cents>0),
 paid_cents int not null check(paid_cents between 0 and amount_cents),
 provider_status text not null check(provider_status ~ '^[a-z_]{1,64}$'),
 provider_detail text not null check(provider_detail ~ '^[a-z_0-9]{1,80}$'),
 evaluation text not null check(evaluation in ('credit_candidate','pending','terminal_review','review')),
 outcome text not null check(outcome in ('credited','duplicate','pending','review','stale')),
 observed_at timestamptz not null default clock_timestamp(),
 unique nulls not distinct(order_id,provider_order_id,application_id,collector_id,payment_id,provider_at,amount_cents,paid_cents,provider_status,provider_detail,evaluation)
);
alter table beta_internal.recharge_orders_observations enable row level security;
alter table beta_internal.recharge_orders_observations force row level security;
revoke all on beta_internal.recharge_orders_observations from public,anon,authenticated,service_role;
create trigger recharge_orders_observations_immutable before update or delete on beta_internal.recharge_orders_observations
 for each row execute function beta_internal.recharge_lab_notifications_guard();

-- Legacy preference settlement must never touch the new Orders checkout.
create or replace function beta_internal.recharge_lab_checkout_settle(p_order uuid,p_payment text,p_collector text,p_reference uuid,p_currency text,p_amount_cents integer,p_refunded_cents integer,p_status text,p_status_detail text,p_live_mode boolean)
 returns uuid language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from beta_internal.recharge_lab_checkouts where order_id=p_order and collector_id=p_collector and state='ready' and preference_id is not null and orders_application_id is null) then
  raise exception using errcode='55000',message='Verified legacy checkout required';end if;
 if p_status='approved' and p_status_detail='accredited' and p_refunded_cents=0 then
  return beta_internal.recharge_lab_settle(p_order,p_payment,p_collector,p_reference,p_currency,p_amount_cents,p_refunded_cents,p_status,p_status_detail,p_live_mode);
 end if;
 return beta_internal.recharge_lab_record_adverse(p_order,p_payment,p_collector,p_reference,p_currency,p_amount_cents,p_refunded_cents,p_status,p_status_detail,p_live_mode);
end $$;

-- Legacy preflight must fail as soon as the application is configured for Orders.
create or replace function beta_internal.recharge_transport_preflight(p_buyer uuid,p_session uuid,p_collector text)
 returns boolean language plpgsql security definer set search_path='' as $$
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception using errcode='42501',message='Server only';end if;
 return coalesce((select enabled and collector_id=p_collector and orders_application_id is null from beta_internal.recharge_lab_release where singleton),false)
 and beta_internal.recharge_lab_eligible(p_buyer)
 and exists(select 1 from auth.sessions s where s.user_id=p_buyer and s.id=p_session and (s.not_after is null or s.not_after>clock_timestamp()));
end $$;

create function beta_internal.recharge_orders_reserve(p_buyer uuid,p_session uuid,p_operation uuid,p_coins int,p_price_cents int,p_collector text,p_application text,p_confirmed boolean)
 returns jsonb language plpgsql security definer set search_path='' as $$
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
end $$;

-- Legacy checkout guard enforced original immutable columns; also protect new fields.
create or replace function beta_internal.recharge_lab_checkout_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' and new.state='creating' and new.provider_order_id is null and new.preference_id is null then return new;end if;
 if tg_op='UPDATE' and old.state='creating' and new.state in ('ready','uncertain') and
 (old.order_id,old.collector_id,old.reservation_id,old.created_at,old.orders_application_id)
 is not distinct from (new.order_id,new.collector_id,new.reservation_id,new.created_at,new.orders_application_id) then return new;end if;
 raise exception using errcode='55000',message='Checkout reservation immutable';
end $$;

create function beta_internal.recharge_orders_finish(p_order uuid,p_reservation uuid,p_collector text,p_application text,p_provider_order text)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare c beta_internal.recharge_lab_checkouts%rowtype; desired text;
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception using errcode='42501',message='Server only';end if;
 if p_application is null or p_collector is null or (p_provider_order is not null and p_provider_order !~ '^ORDTST[0-9A-Z]{26}$')
 then raise exception using errcode='55000',message='Invalid Orders reference';end if;
 select * into c from beta_internal.recharge_lab_checkouts where order_id=p_order for update;
 if not found or c.reservation_id is distinct from p_reservation or c.collector_id is distinct from p_collector
 or c.orders_application_id is distinct from p_application or c.preference_id is not null then raise exception using errcode='55000',message='Invalid Orders reference';end if;
 desired:=case when p_provider_order is null then 'uncertain' else 'ready' end;
 if c.state='creating' then
  update beta_internal.recharge_lab_checkouts set state=desired,provider_order_id=p_provider_order,resolved_at=clock_timestamp() where order_id=p_order returning * into c;
 elsif c.state is distinct from desired or c.provider_order_id is distinct from p_provider_order then raise exception using errcode='55000',message='Immutable Orders reference';end if;
 return jsonb_build_object('orderId',p_order,'state',c.state,'providerOrderId',c.provider_order_id);
end $$;

-- Read only the intended order metadata after verifying the provider association.
create function beta_internal.recharge_orders_context(p_provider_order text,p_collector text,p_application text)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception using errcode='42501',message='Server only';end if;
 select jsonb_build_object('externalReference',o.id,'providerOrderId',c.provider_order_id,'priceCents',o.price_cents,
  'createdAtEpochMs',floor(extract(epoch from o.created_at)*1000)::bigint)
 into result from beta_internal.recharge_lab_checkouts c join beta_internal.recharge_lab_orders o on o.id=c.order_id
 where c.state='ready' and c.provider_order_id=p_provider_order and c.collector_id=p_collector and c.orders_application_id=p_application;
 return result;
end $$;

-- Append-only snapshots; the trusted backend supplies a fresh authenticated Orders GET.
-- Fail closed for stale/ambiguous/review states. No live-mode operations.
create function beta_internal.recharge_orders_receive(p_order uuid,p_provider_order text,p_collector text,p_application text,p_payment text,p_amount int,p_paid int,p_provider_at timestamptz,p_status text,p_detail text,p_evaluation text)
 returns text language plpgsql security definer set search_path='' as $$
declare g beta_internal.recharge_lab_release%rowtype; o beta_internal.recharge_lab_orders%rowtype; c beta_internal.recharge_lab_checkouts%rowtype;
 previous beta_internal.recharge_orders_observations%rowtype; credit beta_internal.recharge_lab_credits%rowtype; prior_at timestamptz; outcome text; at_time timestamptz;
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' then raise exception using errcode='42501',message='Server only';end if;
 if current_setting('transaction_isolation')<>'read committed' or p_order is null or p_provider_order is null or p_provider_order !~ '^ORDTST[0-9A-Z]{26}$'
 or p_collector is null or p_application is null or (p_payment is not null and p_payment !~ '^PAY[0-9A-Z]{26}$')
 or p_amount is null or p_amount<=0 or p_paid is null or p_paid not between 0 and p_amount
 or p_provider_at is null or p_provider_at>clock_timestamp()+interval '5 seconds'
 or p_status is null or p_status !~ '^[a-z_]{1,64}$' or p_detail is null or p_detail !~ '^[a-z_0-9]{1,80}$'
 or p_evaluation is null or p_evaluation not in ('credit_candidate','pending','terminal_review','review') then
 raise exception using errcode='55000',message='Invalid Orders snapshot';end if;
 select * into g from beta_internal.recharge_lab_release where singleton for share;
 if g.collector_id is distinct from p_collector or g.orders_application_id is distinct from p_application then return 'unmatched';end if;
 select * into o from beta_internal.recharge_lab_orders where id=p_order;
 if not found then return 'unmatched';end if;
 -- Same lock ordering as existing wallet: gate, buyer, payment, order.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(o.buyer_id::text,73800));
 if p_payment is not null then perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_payment,73802));end if;
 select * into strict o from beta_internal.recharge_lab_orders where id=p_order for update;
 select * into c from beta_internal.recharge_lab_checkouts where order_id=p_order for share;
 if not found or c.state<>'ready' or c.collector_id is distinct from p_collector or c.orders_application_id is distinct from p_application or c.provider_order_id is distinct from p_provider_order
 then return 'unmatched';end if;
 if p_amount<>o.price_cents or p_provider_at<date_trunc('milliseconds',o.created_at) then
  raise exception using errcode='55000',message='Invalid bound Orders snapshot';end if;
 select * into previous from beta_internal.recharge_orders_observations e where
 (e.order_id,e.provider_order_id,e.application_id,e.collector_id,e.payment_id,e.provider_at,e.amount_cents,e.paid_cents,e.provider_status,e.provider_detail,e.evaluation)
 is not distinct from (p_order,p_provider_order,p_application,p_collector,p_payment,p_provider_at,p_amount,p_paid,p_status,p_detail,p_evaluation);
 if found then return case when previous.outcome='credited' then 'duplicate' else previous.outcome end;end if;
 select max(provider_at) into prior_at from beta_internal.recharge_orders_observations where order_id=p_order;
 select * into credit from beta_internal.recharge_lab_credits where order_id=p_order;
 outcome:='review';
 if prior_at is not null and p_provider_at<prior_at then
  -- A stale adverse snapshot is still a financial anomaly requiring review.
  outcome:=case when p_evaluation in ('review','terminal_review') then 'review' else 'stale' end;
 elsif prior_at=p_provider_at then outcome:='review';
 elsif p_evaluation='credit_candidate' and p_status='processed' and p_detail='accredited' and p_paid=p_amount and p_payment is not null then
  if credit.order_id is not null and credit.payment_id=p_payment then outcome:='duplicate';
  elsif credit.order_id is null and o.status='pending' and g.enabled and beta_internal.recharge_lab_eligible(o.buyer_id)
  and not exists(select 1 from beta_internal.recharge_orders_observations e where e.order_id=p_order and e.outcome='review')
  and not exists(select 1 from beta_internal.recharge_lab_credits where payment_id=p_payment)
  and not exists(select 1 from beta_internal.recharge_orders_observations where payment_id=p_payment and order_id<>p_order) then
   at_time:=clock_timestamp();
   update beta_internal.recharge_lab_orders set status='approved',approved_at=at_time where id=p_order;
   insert into beta_internal.recharge_lab_credits(order_id,buyer_id,coins,price_cents,payment_id,credited_at)
    values(o.id,o.buyer_id,o.coins,o.price_cents,p_payment,at_time);
   outcome:='credited';
  end if;
 elsif p_evaluation='pending' and p_paid=0 and p_status in ('created','processing','action_required') and credit.order_id is null then outcome:='pending';
 end if;
 -- Anything ambiguous after credit holds ALL synthetic coins for review.
 -- No automatic refund conversion; adverse reconciliation already excludes held coins.
 if outcome='review' and credit.order_id is not null then
  insert into beta_internal.recharge_lab_adverse(order_id,kind,refunded_cents)
   values(p_order,'dispute_review',0) on conflict(order_id,kind,refunded_cents) do nothing;
 end if;
 insert into beta_internal.recharge_orders_observations(order_id,provider_order_id,application_id,collector_id,payment_id,provider_at,amount_cents,paid_cents,provider_status,provider_detail,evaluation,outcome)
 values(p_order,p_provider_order,p_application,p_collector,p_payment,p_provider_at,p_amount,p_paid,p_status,p_detail,p_evaluation,outcome);
 return outcome;
end $$;

-- Public RPC wrappers are SECURITY INVOKER, not granted to clients.
create function public.babo_beta_orders_reserve(p_buyer uuid,p_session uuid,p_operation uuid,p_coins int,p_price_cents int,p_collector text,p_application text,p_confirmed boolean)
 returns jsonb language sql set search_path='' as $$select beta_internal.recharge_orders_reserve(p_buyer,p_session,p_operation,p_coins,p_price_cents,p_collector,p_application,p_confirmed)$$;
create function public.babo_beta_orders_finish(p_order uuid,p_reservation uuid,p_collector text,p_application text,p_provider_order text)
 returns jsonb language sql set search_path='' as $$select beta_internal.recharge_orders_finish(p_order,p_reservation,p_collector,p_application,p_provider_order)$$;
create function public.babo_beta_orders_context(p_provider_order text,p_collector text,p_application text)
 returns jsonb language sql set search_path='' as $$select beta_internal.recharge_orders_context(p_provider_order,p_collector,p_application)$$;
create function public.babo_beta_orders_receive(p_order uuid,p_provider_order text,p_collector text,p_application text,p_payment text,p_amount int,p_paid int,p_provider_at timestamptz,p_status text,p_detail text,p_evaluation text)
 returns text language sql set search_path='' as $$select beta_internal.recharge_orders_receive(p_order,p_provider_order,p_collector,p_application,p_payment,p_amount,p_paid,p_provider_at,p_status,p_detail,p_evaluation)$$;

do $$
declare f record;
begin
 for f in select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='beta_internal' and p.proname in ('recharge_orders_reserve','recharge_orders_finish','recharge_orders_context','recharge_orders_receive'))
     or (n.nspname='public' and p.proname in ('babo_beta_orders_reserve','babo_beta_orders_finish','babo_beta_orders_context','babo_beta_orders_receive'))
 loop
  execute format('revoke all on function %I.%I(%s) from public,anon,authenticated,service_role',f.nspname,f.proname,f.args);
  execute format('grant execute on function %I.%I(%s) to service_role',f.nspname,f.proname,f.args);
 end loop;
end $$;

-- Preserve existing client response shape; never expose provider IDs.
CREATE OR REPLACE FUNCTION beta_internal.recharge_client_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=(select auth.uid()); sid_text text:=auth.jwt()->>'session_id'; eligible boolean;
 gate boolean; pending jsonb; packages jsonb; history jsonb; totals jsonb;
begin
 if uid is null or (auth.jwt()->>'role') is distinct from 'authenticated'
 or sid_text is null or sid_text !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
 then raise exception using errcode='42501',message='Session required';end if;
 if not beta_internal.beta_status() or not exists(select 1 from auth.sessions s where s.id=sid_text::uuid and s.user_id=uid and (s.not_after is null or s.not_after>now()))
 then raise exception using errcode='42501',message='Session required';end if;
 eligible:=beta_internal.recharge_lab_eligible(uid);
 select coalesce(enabled and collector_id is not null and orders_application_id is not null,false) into gate from beta_internal.recharge_lab_release where singleton;
 select coalesce(jsonb_agg(jsonb_build_object('coins',p.coins,'priceCents',p.price_cents,'firstPurchaseOnly',p.first_purchase_only,
 'available',not p.first_purchase_only or not exists(select 1 from beta_internal.recharge_lab_orders o where o.buyer_id=uid and o.status='approved'))
 order by p.coins),'[]'::jsonb) into packages from beta_internal.recharge_lab_packages p;
 select jsonb_build_object('orderId',o.id,'operationId',o.operation_id,'coins',o.coins,'priceCents',o.price_cents,
 'state',case
 when c.state is null or c.state='uncertain' then 'review'
 when exists(select 1 from beta_internal.recharge_lab_notifications n where n.order_id=o.id and n.outcome='review') or exists(select 1 from beta_internal.recharge_orders_observations e where e.order_id=o.id and e.outcome='review') then 'review'
 when exists(select 1 from beta_internal.recharge_lab_notifications n where n.order_id=o.id and n.status in ('pending','in_process','authorized')) or exists(select 1 from beta_internal.recharge_orders_observations e where e.order_id=o.id and e.outcome='pending' and e.provider_status<>'created') then 'payment_pending'
 when exists(select 1 from beta_internal.recharge_lab_notifications n where n.order_id=o.id) then 'review'
 when c.state='ready' then 'ready'
 else 'in_progress' end)
 into pending from beta_internal.recharge_lab_orders o left join beta_internal.recharge_lab_checkouts c on c.order_id=o.id
 where o.buyer_id=uid and o.status='pending';
 select coalesce(jsonb_agg(row_data order by created_at desc),'[]'::jsonb) into history from (
  select o.created_at,jsonb_build_object('orderId',o.id,'coins',o.coins,'priceCents',o.price_cents,'createdAt',o.created_at,
  'state',case when o.status='pending' then coalesce(pending->>'state','review')
   when exists(select 1 from beta_internal.recharge_lab_adverse a where a.order_id=o.id and a.kind='full_reversal') then 'reversed'
   when exists(select 1 from beta_internal.recharge_lab_adverse a where a.order_id=o.id) then 'held'
   else 'credited' end,
  'needsReview',exists(select 1 from beta_internal.recharge_lab_notifications n where n.order_id=o.id and n.outcome='review') or exists(select 1 from beta_internal.recharge_orders_observations e where e.order_id=o.id and e.outcome='review')) as row_data
  from beta_internal.recharge_lab_orders o where o.buyer_id=uid order by o.created_at desc,o.id desc limit 10
 ) rows;
 select jsonb_build_object('credited',credited_coins,'reversed',reversed_coins,'held',held_coins)
 into totals from beta_internal.recharge_lab_reconciliation(uid);
 return jsonb_build_object('mode','sandbox','eligible',eligible,'enabled',coalesce(gate,false) and eligible,
 'packages',packages,'pending',pending,'history',history,'totals',totals);
end$function$;
