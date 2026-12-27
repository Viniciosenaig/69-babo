-- Internal candidate: lease signed inbox jobs, with capped retry. No scheduler in this migration.
alter table babo_internal.pix_wallet_delivery_inbox
 add column state text not null default 'ready' check(state in ('ready','leased','done','review')),
 add column attempt integer not null default 0 check(attempt between 0 and 10),
 add column due_at timestamptz not null default clock_timestamp(),
 add column lease_until timestamptz,
 add column outcome text check(outcome in ('confirmed','pending','credit_retry','requires_review','attempt_limit','deadline')),
 add constraint pix_wallet_delivery_lease_state check((state='leased')=(lease_until is not null));
create index pix_wallet_delivery_ready on babo_internal.pix_wallet_delivery_inbox(due_at,request_id) where state='ready';
create index pix_wallet_delivery_leased on babo_internal.pix_wallet_delivery_inbox(lease_until,request_id) where state='leased';
create function babo_internal.pix_wallet_delivery_claim() returns jsonb language plpgsql security invoker set search_path='' as $$
declare j babo_internal.pix_wallet_delivery_inbox%rowtype; n timestamptz:=clock_timestamp(); i int;
begin
 for i in 1..8 loop
  select q.* into j from babo_internal.pix_wallet_delivery_inbox q where (q.state='ready' and q.due_at<=n) or (q.state='leased' and q.lease_until<=n)
   order by coalesce(q.lease_until,q.due_at),q.request_id limit 1 for update of q skip locked;
  if not found then return null;end if;
  if j.attempt>=10 or j.received_at+interval '24 hours'<=n then
   update babo_internal.pix_wallet_delivery_inbox set state='review',lease_until=null,outcome=case when j.attempt>=10 then 'attempt_limit' else 'deadline' end where request_id=j.request_id;
  else
   update babo_internal.pix_wallet_delivery_inbox set state='leased',attempt=attempt+1,lease_until=clock_timestamp()+interval '2 minutes'
    where request_id=j.request_id returning * into j;
   return jsonb_build_object('requestId',j.request_id,'orderId',j.external_order_id,'attempt',j.attempt);
  end if;
 end loop;
 return null;
end$$;
create function babo_internal.pix_wallet_delivery_finish(p_request text,p_attempt int,p_result text,p_outcome text) returns boolean language plpgsql security invoker set search_path='' as $$
declare j babo_internal.pix_wallet_delivery_inbox%rowtype; st text; why text;
begin
 if not coalesce((p_result='retry' and p_outcome in ('pending','credit_retry')) or (p_result='review' and p_outcome='requires_review') or (p_result='done' and p_outcome='confirmed'),false) then return false;end if;
 select * into j from babo_internal.pix_wallet_delivery_inbox where request_id=p_request for update;
 if not found or j.state<>'leased' or j.attempt is distinct from p_attempt or j.lease_until<=clock_timestamp() then return false;end if;
 st:=p_result;why:=p_outcome;
 if st='retry' then if j.attempt>=10 then st:='review';why:='attempt_limit'; else st:='ready';end if;end if;
 update babo_internal.pix_wallet_delivery_inbox set state=st,lease_until=null,outcome=why,
  due_at=case when st='ready' then clock_timestamp()+make_interval(secs=>least(1800,60*(1<<(j.attempt-1)))) else clock_timestamp() end
  where request_id=j.request_id;
 return true;
end$$;
revoke execute on function babo_internal.pix_wallet_delivery_claim(),babo_internal.pix_wallet_delivery_finish(text,int,text,text) from public,anon,authenticated;
