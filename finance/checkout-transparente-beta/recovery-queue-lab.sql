
begin;
do $$begin if current_setting('babo.transparent_test',true) is distinct from 'offline-only' then raise exception 'Offline test only'; end if; end$$;
create table transparent_beta_ledger.recovery_queue (
 order_id uuid primary key references transparent_beta_ledger.orders(id),
 state text not null default 'ready' check(state in ('ready','leased','credited','review','expired')),
 attempts int not null default 0 check(attempts between 0 and 10),
 due_at timestamptz not null default clock_timestamp(),
 lease_until timestamptz,
 reason text,
 check((state='leased')=(lease_until is not null)),
 check(reason is null or reason in ('reservation_binding','observation_binding','confirmed','ledger_rejected','not_confirmed','pending','provider_review','provider_identity','provider_or_ledger_error','attempt_limit','recovery_deadline'))
);
revoke all on transparent_beta_ledger.recovery_queue from public,anon,authenticated;
create index recovery_ready_idx on transparent_beta_ledger.recovery_queue(due_at,order_id) where state='ready';
create index recovery_lease_idx on transparent_beta_ledger.recovery_queue(lease_until,order_id) where state='leased';

create function transparent_beta_ledger.recovery_enqueue() returns trigger language plpgsql security invoker set search_path='' as $$begin
 if tg_op='UPDATE' then
  if (old.id,old.operation_id,old.buyer_id,old.reference,old.app_id,old.receiver,old.coins,old.cents,old.opened_at,old.expires_at)
     is distinct from (new.id,new.operation_id,new.buyer_id,new.reference,new.app_id,new.receiver,new.coins,new.cents,new.opened_at,new.expires_at)
     or (old.provider_order_id is not null and (old.provider_order_id,old.provider_payment_id) is distinct from (new.provider_order_id,new.provider_payment_id))
  then raise exception 'Immutable recovery order'; end if;
 end if;
 if (new.provider_order_id is null) <> (new.provider_payment_id is null) then raise exception 'Incomplete recovery binding'; end if;
 if new.provider_order_id is not null then
  if new.provider_order_id !~ '^ORD[A-Z0-9]{12,64}$' or new.provider_payment_id !~ '^PAY[A-Z0-9]{12,64}$'
   or new.app_id !~ '^[1-9][0-9]{0,24}$' or new.receiver !~ '^[1-9][0-9]{0,24}$' then raise exception 'Invalid recovery binding'; end if;
  insert into transparent_beta_ledger.recovery_queue(order_id) values (new.id) on conflict do nothing;
 end if;
 return new;
end$$;
create trigger enqueue_recovery after insert or update on transparent_beta_ledger.orders for each row execute function transparent_beta_ledger.recovery_enqueue();

create function transparent_beta_ledger.recovery_claim() returns jsonb language plpgsql security invoker set search_path='' as $$
declare n timestamptz:=clock_timestamp(); q transparent_beta_ledger.recovery_queue%rowtype; o transparent_beta_ledger.orders%rowtype; i int;
begin
 for i in 1..8 loop
  select j.* into q from transparent_beta_ledger.recovery_queue j
   where (j.state='ready' and j.due_at<=n) or (j.state='leased' and j.lease_until<=n)
   order by coalesce(j.lease_until,j.due_at),j.order_id limit 1 for update of j skip locked;
  if not found then return null; end if;
  select * into strict o from transparent_beta_ledger.orders where id=q.order_id;
  if exists(select 1 from transparent_beta_ledger.credits c where c.order_id=q.order_id) then
   update transparent_beta_ledger.recovery_queue set state='credited',lease_until=null,reason='confirmed' where order_id=q.order_id;
  elsif q.attempts>=10 or n>=o.expires_at+interval '40 minutes' then
   update transparent_beta_ledger.recovery_queue set state='review',lease_until=null,reason=case when q.attempts>=10 then 'attempt_limit' else 'recovery_deadline' end where order_id=q.order_id;
  else
   update transparent_beta_ledger.recovery_queue set state='leased',attempts=attempts+1,lease_until=n+interval '2 minutes' where order_id=q.order_id returning * into q;
   return jsonb_build_object('id',q.order_id,'attempt',q.attempts,'leaseToken',q.attempts,'reservation',jsonb_build_object('id',o.id,'environment','sandbox','flow','checkout_transparente_orders','currency','BRL','applicationId',o.app_id,'sellerId',o.receiver,'reference',o.reference,'operationId',o.operation_id,'createdAt',floor(extract(epoch from o.opened_at)*1000),'providerOrderId',o.provider_order_id,'providerPaymentId',o.provider_payment_id,'coins',o.coins,'cents',o.cents));
  end if;
 end loop;
 return null;
end$$;
create function transparent_beta_ledger.recovery_finish(p_id uuid,p_fence int,p_kind text,p_reason text) returns boolean language plpgsql security invoker set search_path='' as $$
declare n timestamptz:=clock_timestamp(); q transparent_beta_ledger.recovery_queue%rowtype; v_state text; v_reason text;
begin
 if p_kind is null or p_kind not in ('retry','credited','review','expired') or p_reason is null or p_reason not in ('reservation_binding','observation_binding','confirmed','ledger_rejected','not_confirmed','pending','provider_review','provider_identity','provider_or_ledger_error') then return false; end if;
 select * into q from transparent_beta_ledger.recovery_queue where order_id=p_id for update;
 if not found or q.state<>'leased' or q.attempts is distinct from p_fence or q.lease_until<=clock_timestamp() then return false; end if;
 v_state:=p_kind;v_reason:=p_reason;
 if exists(select 1 from transparent_beta_ledger.credits c where c.order_id=p_id) then v_state:='credited';v_reason:='confirmed';
 elsif p_kind='credited' then return false;
 elsif p_kind='retry' and q.attempts>=10 then v_state:='review';v_reason:='attempt_limit';
 elsif p_kind='retry' then v_state:='ready'; end if;
 update transparent_beta_ledger.recovery_queue set state=v_state,reason=v_reason,lease_until=null,due_at=case when v_state='ready' then clock_timestamp()+make_interval(secs=>least(900,60*(1<<(q.attempts-1)))) else n end where order_id=p_id;
 return true;
end$$;
revoke execute on function transparent_beta_ledger.recovery_enqueue(),transparent_beta_ledger.recovery_claim(),transparent_beta_ledger.recovery_finish(uuid,int,text,text) from public,anon,authenticated;
commit;
