-- Isolated beta only. No transfer, PIX key, provider call or public RPC.
do $$begin
 if to_regclass('beta_internal.recharge_lab_adverse') is null or to_regclass('public.bab_payouts') is not null
 or (select enabled from beta_internal.recharge_lab_release where singleton) is distinct from false
 or exists(select 1 from beta_internal.recharge_lab_credits) or exists(select 1 from beta_internal.recharge_lab_adverse)
 then raise exception 'Closed beta only';end if;
end$$;
create table beta_internal.payout_lab_release(singleton boolean primary key default true check(singleton),enabled boolean not null default false);
insert into beta_internal.payout_lab_release values(true,false);
-- Synthetic verification records only: no actual PIX or identity details.
create table beta_internal.payout_lab_creators(user_id uuid primary key references auth.users(id),destination uuid not null unique,verified boolean not null default false,unique(user_id,destination));
create table beta_internal.payout_lab_reviewers(user_id uuid primary key references auth.users(id));
create table beta_internal.payout_lab_gifts(gift_id int primary key,coins int not null check(coins>0));
insert into beta_internal.payout_lab_gifts values(7,30),(10,100),(17,400),(18,500);
create table beta_internal.payout_lab_earnings(
 operation_id uuid primary key,
 credit_id uuid not null references beta_internal.recharge_lab_credits(order_id),
 buyer_id uuid not null references auth.users(id),creator_id uuid not null references beta_internal.payout_lab_creators(user_id),
 gift_id int not null references beta_internal.payout_lab_gifts(gift_id),coins int not null check(coins>0),
 gross_micros bigint generated always as (coins::bigint*45000) stored,
 creator_micros bigint generated always as (coins::bigint*13500) stored,
 platform_micros bigint generated always as (coins::bigint*31500) stored,
 created_at timestamptz not null default clock_timestamp(),check(buyer_id<>creator_id)
);
create index payout_lab_earnings_credit_idx on beta_internal.payout_lab_earnings(credit_id);
create index payout_lab_earnings_creator_idx on beta_internal.payout_lab_earnings(creator_id);
create index payout_lab_earnings_buyer_idx on beta_internal.payout_lab_earnings(buyer_id);
create index payout_lab_earnings_gift_idx on beta_internal.payout_lab_earnings(gift_id);
create table beta_internal.payout_lab_requests(
 id uuid primary key default gen_random_uuid(),operation_id uuid not null unique,
 creator_id uuid not null,destination uuid not null,
 amount_cents bigint not null check(amount_cents between 1 and 100000000),
 status text not null default 'pending' check(status in ('pending','approved','rejected','paid_test')),
 created_at timestamptz not null default clock_timestamp(),
 approved_by uuid references beta_internal.payout_lab_reviewers(user_id),
 resolved_by uuid references beta_internal.payout_lab_reviewers(user_id),
 evidence text unique check(evidence ~ '^QA-[A-Z0-9]{8,64}$'),
 foreign key(creator_id,destination) references beta_internal.payout_lab_creators(user_id,destination),
 check((status='paid_test')=(evidence is not null)),
 check(status not in ('approved','paid_test') or approved_by is not null),
 check(status not in ('rejected','paid_test') or resolved_by is not null)
);
create unique index payout_lab_one_open on beta_internal.payout_lab_requests(creator_id) where status in ('pending','approved');
create index payout_lab_requests_creator_idx on beta_internal.payout_lab_requests(creator_id);
create index payout_lab_requests_approved_idx on beta_internal.payout_lab_requests(approved_by);
create index payout_lab_requests_resolved_idx on beta_internal.payout_lab_requests(resolved_by);
create table beta_internal.payout_lab_audit(
 id uuid primary key default gen_random_uuid(),request_id uuid not null references beta_internal.payout_lab_requests(id),
 actor_id uuid not null references auth.users(id),status text not null check(status in ('pending','approved','rejected','paid_test')),
 created_at timestamptz not null default clock_timestamp(),unique(request_id,status)
);
create index payout_lab_audit_actor_idx on beta_internal.payout_lab_audit(actor_id);
do $$declare n text;begin
 foreach n in array array['payout_lab_release','payout_lab_creators','payout_lab_reviewers','payout_lab_gifts','payout_lab_earnings','payout_lab_requests','payout_lab_audit'] loop
 execute format('alter table beta_internal.%I enable row level security',n);
 execute format('alter table beta_internal.%I force row level security',n);
 execute format('revoke all on table beta_internal.%I from public,anon,authenticated,service_role',n);
 end loop;
end$$;
-- Single global transaction lock for the closed lab. Existing recarga adverse
-- writer takes the same lock before insertion, serializing risk with gifts/payouts.
create function beta_internal.payout_lab_lock()
returns void language sql volatile security invoker set search_path='' as $$
 select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('beta-payout-lab-global',73810))
$$;
create function beta_internal.payout_lab_lock_adverse() returns trigger language plpgsql security invoker set search_path='' as $$begin
 perform beta_internal.payout_lab_lock();return new;
end$$;
create trigger aa_payout_lab_lock_adverse before insert on beta_internal.recharge_lab_adverse for each row execute function beta_internal.payout_lab_lock_adverse();
create function beta_internal.payout_lab_enabled() returns boolean language sql volatile security invoker set search_path='' as $$
 select enabled from beta_internal.payout_lab_release where singleton for share
$$;
create function beta_internal.payout_lab_creator_ok(p_actor uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select beta_internal.recharge_lab_eligible(p_actor) and exists(select 1 from beta_internal.payout_lab_creators where user_id=p_actor and verified)
$$;
create function beta_internal.payout_lab_reviewer_ok(p_actor uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(auth.uid()=p_actor and auth.jwt()->>'aal'='aal2',false) and beta_internal.recharge_lab_eligible(p_actor)
 and exists(select 1 from beta_internal.payout_lab_reviewers where user_id=p_actor)
$$;
create function beta_internal.payout_lab_record_gift(p_operation uuid,p_credit uuid,p_creator uuid,p_gift int)
returns uuid language plpgsql security invoker set search_path='' as $$
declare a uuid:=auth.uid(); c beta_internal.recharge_lab_credits%rowtype; e beta_internal.payout_lab_earnings%rowtype; v int;
begin
 if current_setting('transaction_isolation')<>'read committed' or a is null or p_operation is null or p_credit is null or p_creator is null or a=p_creator
 then raise exception using errcode='55000',message='Payout lab unavailable';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a::text,73800));
 perform beta_internal.payout_lab_lock();
 if not coalesce(beta_internal.payout_lab_enabled(),false) or not beta_internal.recharge_lab_eligible(a) or not beta_internal.payout_lab_creator_ok(p_creator) then raise exception using errcode='55000',message='Payout lab unavailable';end if;
 select * into c from beta_internal.recharge_lab_credits where order_id=p_credit and buyer_id=a;
 if not found or exists(select 1 from beta_internal.recharge_lab_adverse where order_id=p_credit) then raise exception using errcode='55000',message='Credit unavailable';end if;
 select * into e from beta_internal.payout_lab_earnings where operation_id=p_operation;
 if found then
  if e.credit_id=p_credit and e.buyer_id=a and e.creator_id=p_creator and e.gift_id=p_gift then return e.operation_id;end if;
  raise exception using errcode='55000',message='Operation mismatch';
 end if;
 select coins into v from beta_internal.payout_lab_gifts where gift_id=p_gift;
 if v is null or (select coalesce(sum(coins),0) from beta_internal.payout_lab_earnings where credit_id=p_credit)+v>c.coins then raise exception using errcode='55000',message='Credit unavailable';end if;
 insert into beta_internal.payout_lab_earnings(operation_id,credit_id,buyer_id,creator_id,gift_id,coins) values(p_operation,p_credit,a,p_creator,p_gift,v);
 return p_operation;
end$$;
-- Exact integer micro-BRL, floor only at the final cent. Adverse sources excluded;
-- historical test settlements remain debited, so a deficit remains visible.
create function beta_internal.payout_lab_balance(p_creator uuid)
returns table(gross_micros numeric,eligible_creator_micros numeric,platform_micros numeric,held_creator_micros numeric,reserved_cents numeric,paid_cents numeric,available_cents numeric)
language sql stable security invoker set search_path='' as $$
 with e as (
 select e.*,exists(select 1 from beta_internal.recharge_lab_adverse a where a.order_id=e.credit_id) as adverse
 from beta_internal.payout_lab_earnings e where e.creator_id=p_creator
 ),g as (
 select coalesce(sum(e.gross_micros) filter(where not adverse),0) as gross,
 coalesce(sum(e.creator_micros) filter(where not adverse),0) as creator,
 coalesce(sum(e.platform_micros) filter(where not adverse),0) as platform,
 coalesce(sum(e.creator_micros) filter(where adverse),0) as held from e
 ),p as (
 select coalesce(sum(amount_cents) filter(where status in ('pending','approved')),0) as reserved,
 coalesce(sum(amount_cents) filter(where status='paid_test'),0) as paid
 from beta_internal.payout_lab_requests where creator_id=p_creator
 )
 select g.gross,g.creator,g.platform,g.held,p.reserved,p.paid,floor(g.creator/10000)-p.reserved-p.paid from g,p
$$;
create function beta_internal.payout_lab_request(p_operation uuid,p_amount bigint,p_destination uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare a uuid:=auth.uid(); r beta_internal.payout_lab_requests%rowtype; v_id uuid; v_min bigint; v_available numeric;
begin
 if current_setting('transaction_isolation')<>'read committed' or a is null or p_operation is null or p_amount is null or p_amount<1 or p_destination is null then raise exception using errcode='55000',message='Payout lab unavailable';end if;
 perform beta_internal.payout_lab_lock();
 if not coalesce(beta_internal.payout_lab_enabled(),false) or not beta_internal.payout_lab_creator_ok(a)
 or not exists(select 1 from beta_internal.payout_lab_creators where user_id=a and destination=p_destination and verified) then raise exception using errcode='55000',message='Payout lab unavailable';end if;
 select * into r from beta_internal.payout_lab_requests where operation_id=p_operation;
 if found then
  if r.creator_id=a and r.destination=p_destination and r.amount_cents=p_amount then return r.id;end if;
  raise exception using errcode='55000',message='Operation mismatch';
 end if;
 v_min:=case when exists(select 1 from beta_internal.payout_lab_requests where creator_id=a and status='paid_test') then 10000 else 5000 end;
 select available_cents into v_available from beta_internal.payout_lab_balance(a);
 if p_amount<v_min or p_amount>v_available or exists(select 1 from beta_internal.payout_lab_requests where creator_id=a and status in ('pending','approved'))
 then raise exception using errcode='55000',message='Payout lab unavailable';end if;
 insert into beta_internal.payout_lab_requests(operation_id,creator_id,destination,amount_cents) values(p_operation,a,p_destination,p_amount) returning id into v_id;
 insert into beta_internal.payout_lab_audit(request_id,actor_id,status) values(v_id,a,'pending');
 return v_id;
end$$;
create function beta_internal.payout_lab_decide(p_request uuid,p_decision text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare a uuid:=auth.uid(); r beta_internal.payout_lab_requests%rowtype; v_available numeric;
begin
 if current_setting('transaction_isolation')<>'read committed' or not beta_internal.payout_lab_reviewer_ok(a) or p_decision is null or p_decision not in ('approved','rejected') then raise exception using errcode='55000',message='Payout lab unavailable';end if;
 perform beta_internal.payout_lab_lock();
 select * into r from beta_internal.payout_lab_requests where id=p_request for update;
 if not found or r.creator_id=a then raise exception using errcode='55000',message='Payout lab unavailable';end if;
 if r.status=p_decision then return r.id;end if;
 if r.status not in ('pending','approved') or (p_decision='approved' and r.status<>'pending') then raise exception using errcode='55000',message='Payout lab unavailable';end if;
 if p_decision='approved' then
  select available_cents into v_available from beta_internal.payout_lab_balance(r.creator_id);
  if not coalesce(beta_internal.payout_lab_enabled(),false) or not beta_internal.payout_lab_creator_ok(r.creator_id) or v_available<0 then raise exception using errcode='55000',message='Payout lab unavailable';end if;
  update beta_internal.payout_lab_requests set status='approved',approved_by=a where id=r.id;
 else update beta_internal.payout_lab_requests set status='rejected',resolved_by=a where id=r.id;
 end if;
 insert into beta_internal.payout_lab_audit(request_id,actor_id,status) values(r.id,a,p_decision);
 return r.id;
end$$;
-- A synthetic settlement observation, NOT a bank instruction. No live mode.
create function beta_internal.payout_lab_record_paid(p_request uuid,p_destination uuid,p_amount bigint,p_evidence text,p_live_mode boolean)
returns uuid language plpgsql security invoker set search_path='' as $$
declare a uuid:=auth.uid(); r beta_internal.payout_lab_requests%rowtype; v_available numeric;
begin
 if current_setting('transaction_isolation')<>'read committed' or not beta_internal.payout_lab_reviewer_ok(a) or p_live_mode is distinct from false
 or p_evidence is null or p_evidence !~ '^QA-[A-Z0-9]{8,64}$' then raise exception using errcode='55000',message='Payout lab unavailable';end if;
 perform beta_internal.payout_lab_lock();
 select * into r from beta_internal.payout_lab_requests where id=p_request for update;
 if not found or r.creator_id=a or r.amount_cents is distinct from p_amount or r.destination is distinct from p_destination then raise exception using errcode='55000',message='Payout lab unavailable';end if;
 if r.status='paid_test' and r.evidence=p_evidence then return r.id;end if;
 select available_cents into v_available from beta_internal.payout_lab_balance(r.creator_id);
 if not coalesce(beta_internal.payout_lab_enabled(),false) or not beta_internal.payout_lab_creator_ok(r.creator_id) or r.status<>'approved' or v_available<0
 or exists(select 1 from beta_internal.payout_lab_requests where evidence=p_evidence) then raise exception using errcode='55000',message='Payout lab unavailable';end if;
 update beta_internal.payout_lab_requests set status='paid_test',resolved_by=a,evidence=p_evidence where id=r.id;
 insert into beta_internal.payout_lab_audit(request_id,actor_id,status) values(r.id,a,'paid_test');
 return r.id;
end$$;
-- Preserve event history and bind each state transition to its audit event.
create function beta_internal.payout_lab_immutable() returns trigger language plpgsql security invoker set search_path='' as $$begin
 raise exception using errcode='55000',message='Payout lab history immutable';
end$$;
create trigger payout_lab_earnings_immutable before update or delete on beta_internal.payout_lab_earnings for each row execute function beta_internal.payout_lab_immutable();
create trigger payout_lab_audit_immutable before update or delete on beta_internal.payout_lab_audit for each row execute function beta_internal.payout_lab_immutable();
create function beta_internal.payout_lab_transition_guard() returns trigger language plpgsql security invoker set search_path='' as $$begin
 if tg_op='INSERT' then
  if new.status='pending' and new.approved_by is null and new.resolved_by is null and new.evidence is null then return new;end if;
 elsif tg_op='UPDATE' then
  if (new.id,new.operation_id,new.creator_id,new.destination,new.amount_cents,new.created_at) is not distinct from (old.id,old.operation_id,old.creator_id,old.destination,old.amount_cents,old.created_at)
   and ((old.status='pending' and new.status in ('approved','rejected')) or (old.status='approved' and new.status in ('paid_test','rejected')))
   and (old.approved_by is null or old.approved_by is not distinct from new.approved_by) then return new;end if;
 end if;
 raise exception using errcode='55000',message='Payout lab invalid transition';
end$$;
create trigger payout_lab_transition_guard before insert or update or delete on beta_internal.payout_lab_requests for each row execute function beta_internal.payout_lab_transition_guard();
create function beta_internal.payout_lab_audit_guard() returns trigger language plpgsql security invoker set search_path='' as $$begin
 if not exists(select 1 from beta_internal.payout_lab_audit a where a.request_id=new.id and a.status=new.status and a.actor_id=case new.status when 'pending' then new.creator_id when 'approved' then new.approved_by else new.resolved_by end)
 then raise exception using errcode='55000',message='Payout lab missing audit';end if;return null;
end$$;
create constraint trigger payout_lab_audit_guard after insert or update on beta_internal.payout_lab_requests deferrable initially deferred for each row execute function beta_internal.payout_lab_audit_guard();
revoke all on function beta_internal.payout_lab_lock(),beta_internal.payout_lab_lock_adverse(),beta_internal.payout_lab_enabled(),beta_internal.payout_lab_creator_ok(uuid),beta_internal.payout_lab_reviewer_ok(uuid),beta_internal.payout_lab_record_gift(uuid,uuid,uuid,int),beta_internal.payout_lab_balance(uuid),beta_internal.payout_lab_request(uuid,bigint,uuid),beta_internal.payout_lab_decide(uuid,text),beta_internal.payout_lab_record_paid(uuid,uuid,bigint,text,boolean),beta_internal.payout_lab_immutable(),beta_internal.payout_lab_transition_guard(),beta_internal.payout_lab_audit_guard() from public,anon,authenticated,service_role;
