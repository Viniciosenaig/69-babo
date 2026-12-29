-- This file creates temporary synthetic fixtures ONLY. Never point it at production.
begin;
set local transaction isolation level read committed;
create temp table qa_context(actor uuid, session_id uuid, atomic_on boolean, transport_on boolean, fail_write boolean);
create temp table qa_sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
create temp table qa_users(id uuid primary key,eligible boolean not null);
create temp table qa_transport(room_id uuid,viewer_id uuid,session_id uuid);
create temp table official_live_gift_release(singleton boolean primary key,enabled boolean not null);
create temp table official_live_gift_catalog(revision int,gift_id int,coins int,primary key(revision,gift_id));
create temp table live_broadcasts(id uuid primary key,host_id uuid,status text,started_at timestamptz,ended_at timestamptz,heartbeat_at timestamptz);
create temp table bab_finance_settings(id boolean primary key,creator_share numeric,platform_commission numeric);
create temp table babo_recharge_orders(id uuid primary key,buyer_id uuid,coins int,status text);
create temp table babo_recharge_credits(order_id uuid primary key references pg_temp.babo_recharge_orders(id));
create temp table babo_coin_debits(id uuid primary key default gen_random_uuid(),buyer_id uuid not null,operation_id uuid not null unique,coins int not null check(coins>0),purpose text,created_at timestamptz);
create temp table babo_gift_receipts(debit_id uuid primary key references pg_temp.babo_coin_debits(id),recipient_id uuid not null,coins int,created_at timestamptz);
create temp table official_live_gift_allocations(debit_id uuid primary key references pg_temp.babo_gift_receipts(debit_id),broadcast_id uuid references pg_temp.live_broadcasts(id),creator_share numeric,allocated_at timestamptz,catalog_revision int,catalog_gift_id int,catalog_coins int);
create temp table babo_blocks(blocker_id uuid,blocked_id uuid);
create temp table babo_identity_cases(user_id uuid,environment text,access_status text);
create temp table coin_reversal_entries(debit_id uuid primary key);
create temp table babo_coin_reversal_reviews(debit_id uuid primary key);
create temp table official_chat_video_confirmations(operation_id uuid primary key,gift_receipt_debit_id uuid);
create function pg_temp.qa_uid() returns uuid language sql stable as $$select actor from pg_temp.qa_context$$;
create function pg_temp.qa_jwt() returns jsonb language sql stable as $$select jsonb_build_object('session_id',session_id) from pg_temp.qa_context$$;
-- Only synthetic authorization dependencies are stubbed. No live gate is touched.
create function pg_temp.official_live_gift_atomic_enabled() returns boolean language sql stable as $$select atomic_on from pg_temp.qa_context$$;
create function pg_temp.official_live_gift_transport_authorized(p_broadcast uuid,p_viewer uuid,p_session uuid) returns boolean language sql stable as $$select (select transport_on from pg_temp.qa_context) and exists(select 1 from pg_temp.qa_transport where room_id=p_broadcast and viewer_id=p_viewer and session_id=p_session)$$;
create function pg_temp.official_chat_eligible(p_user uuid) returns boolean language sql stable as $$select coalesce((select eligible from pg_temp.qa_users where id=p_user),false)$$;

CREATE OR REPLACE FUNCTION pg_temp.guard_coin_debit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ declare available bigint; begin if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Unsupported transaction isolation'; end if; perform pg_advisory_xact_lock(hashtextextended(new.buyer_id::text,6901)); select coalesce(sum(o.coins),0) into available from pg_temp.babo_recharge_orders o join pg_temp.babo_recharge_credits c on c.order_id=o.id where o.buyer_id=new.buyer_id and o.status='approved'; available := available - (select coalesce(sum(d.coins),0) from pg_temp.babo_coin_debits d where d.buyer_id=new.buyer_id and not exists(select 1 from pg_temp.coin_reversal_entries e where e.debit_id=d.id)); if available < new.coins then raise exception 'Insufficient coins'; end if; return new; end; $function$;
CREATE OR REPLACE FUNCTION pg_temp.official_live_net_coins(p_gross numeric, p_creator_share numeric)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case when p_gross between 0 and 9223372036854775807 and p_gross=trunc(p_gross)
  and p_creator_share between 0 and 100 and p_creator_share=round(p_creator_share,2)
 then p_gross*p_creator_share/100 else null end
$function$;
CREATE OR REPLACE FUNCTION pg_temp.require_gift_receipt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ begin if new.purpose='gift' and not exists(select 1 from pg_temp.babo_gift_receipts r where r.debit_id=new.id and r.coins=new.coins and r.recipient_id<>new.buyer_id) then raise exception 'Gift debit requires matching receipt in same transaction'; end if; return null; end; $function$;
CREATE OR REPLACE FUNCTION pg_temp.validate_gift_receipt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ declare sender uuid; kind text; amount integer; begin select buyer_id,purpose,coins into sender,kind,amount from pg_temp.babo_coin_debits where id=new.debit_id for update; if sender is null or sender=new.recipient_id or kind is distinct from 'gift' then raise exception 'Invalid gift debit'; end if; new.coins:=amount; return new; end; $function$;

create function pg_temp.official_live_gift_catalog_matches(p_revision integer,p_gift integer,p_expected_coins integer)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(p_expected_coins>0,false) and exists(
  select 1 from pg_temp.official_live_gift_catalog g
  where g.revision=p_revision and g.gift_id=p_gift and g.coins=p_expected_coins)
$$;
create function pg_temp.official_live_gift_preflight(p_broadcast uuid,p_revision integer,p_gift integer,p_expected_coins integer,p_operation uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select enabled from pg_temp.official_live_gift_release where singleton),false)
 and pg_temp.qa_uid() is not null and p_operation is not null
 and p_revision=1 -- explicit candidate revision; a future revision requires review
 and pg_temp.official_live_gift_catalog_matches(p_revision,p_gift,p_expected_coins)
 and pg_temp.official_chat_eligible(pg_temp.qa_uid())
 and exists(
  select 1 from pg_temp.live_broadcasts b
  join pg_temp.qa_sessions s on s.user_id=pg_temp.qa_uid()
  and s.id=case when coalesce(pg_temp.qa_jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (pg_temp.qa_jwt()->>'session_id')::uuid else null end
  where b.id=p_broadcast and b.host_id<>pg_temp.qa_uid()
  and b.status='live' and b.ended_at is null and b.started_at<=now()
  and b.heartbeat_at between now()-interval '90 seconds' and now()
  and (s.not_after is null or s.not_after>now())
  and pg_temp.official_live_gift_transport_authorized(b.id,pg_temp.qa_uid(),s.id)
  and pg_temp.official_chat_eligible(b.host_id)
  and exists(select 1 from pg_temp.babo_identity_cases i where i.user_id=b.host_id and i.environment='production' and i.access_status='verified')
  and not exists(select 1 from pg_temp.babo_blocks bl where (bl.blocker_id=pg_temp.qa_uid() and bl.blocked_id=b.host_id) or (bl.blocker_id=b.host_id and bl.blocked_id=pg_temp.qa_uid()))
  and not exists(select 1 from pg_temp.babo_coin_debits d where d.operation_id=p_operation)
  and not exists(select 1 from pg_temp.official_chat_video_confirmations c where c.operation_id=p_operation)
  and (select coalesce(sum(r.coins),0) from pg_temp.babo_recharge_orders r
      join pg_temp.babo_recharge_credits rc on rc.order_id=r.id where r.buyer_id=pg_temp.qa_uid() and r.status='approved')
      -(select coalesce(sum(d.coins),0) from pg_temp.babo_coin_debits d where d.buyer_id=pg_temp.qa_uid()
        and not exists(select 1 from pg_temp.coin_reversal_entries e where e.debit_id=d.id))>=p_expected_coins
 )
 and exists(select 1 from pg_temp.bab_finance_settings f where f.id and f.creator_share=30 and f.platform_commission=70)
$$;
create function pg_temp.official_live_gift_allocation_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
 v_debit pg_temp.babo_coin_debits%rowtype;
 v_receipt pg_temp.babo_gift_receipts%rowtype;
 v_broadcast pg_temp.live_broadcasts%rowtype;
 v_finance pg_temp.bab_finance_settings%rowtype;
 v_enabled boolean; v_session uuid;
begin
 if tg_op<>'INSERT' then raise exception using errcode='55000',message='LIVE attribution is immutable';end if;
 if current_setting('transaction_isolation')<>'read committed'
 or not pg_temp.official_live_gift_atomic_enabled()
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select enabled into v_enabled from pg_temp.official_live_gift_release where singleton for share;
 if v_enabled is distinct from true then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_debit from pg_temp.babo_coin_debits d where d.id=new.debit_id for update;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_receipt from pg_temp.babo_gift_receipts r where r.debit_id=new.debit_id;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_broadcast from pg_temp.live_broadcasts b where b.id=new.broadcast_id for share;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_finance from pg_temp.bab_finance_settings f where f.id for share;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select sess.id into v_session from pg_temp.qa_sessions sess
 where sess.user_id=pg_temp.qa_uid() and sess.id=case when coalesce(pg_temp.qa_jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then (pg_temp.qa_jwt()->>'session_id')::uuid else null end
 and (sess.not_after is null or sess.not_after>clock_timestamp());
 if v_session is null or v_debit.buyer_id is distinct from pg_temp.qa_uid()
 or not coalesce(pg_temp.official_live_gift_transport_authorized(v_broadcast.id,v_debit.buyer_id,v_session),false)
 or not pg_temp.official_chat_eligible(v_debit.buyer_id)
 or not pg_temp.official_chat_eligible(v_broadcast.host_id)
 or not exists(select 1 from pg_temp.babo_identity_cases i where i.user_id=v_broadcast.host_id and i.environment='production' and i.access_status='verified')
 or exists(select 1 from pg_temp.babo_blocks bl where (bl.blocker_id=v_debit.buyer_id and bl.blocked_id=v_broadcast.host_id) or (bl.blocker_id=v_broadcast.host_id and bl.blocked_id=v_debit.buyer_id))
 or v_debit.purpose<>'gift' or v_debit.buyer_id=v_broadcast.host_id
 or v_receipt.recipient_id<>v_broadcast.host_id
 or v_debit.coins<>v_receipt.coins or v_receipt.coins<>new.catalog_coins
 or not pg_temp.official_live_gift_catalog_matches(new.catalog_revision,new.catalog_gift_id,new.catalog_coins)
 or v_debit.created_at is distinct from v_receipt.created_at
 or v_debit.created_at is distinct from new.allocated_at
 or new.creator_share is distinct from v_finance.creator_share
 or v_finance.creator_share<>30 or v_finance.platform_commission<>70
 or v_broadcast.status<>'live' or v_broadcast.ended_at is not null
 or v_broadcast.started_at is null or new.allocated_at<v_broadcast.started_at
 or new.allocated_at>clock_timestamp()
 or v_broadcast.heartbeat_at is null or v_broadcast.heartbeat_at<clock_timestamp()-interval '90 seconds'
 or v_broadcast.heartbeat_at>clock_timestamp()
 or exists(select 1 from pg_temp.coin_reversal_entries e where e.debit_id=v_debit.id)
 or exists(select 1 from pg_temp.babo_coin_reversal_reviews r where r.debit_id=v_debit.id)
 or exists(select 1 from pg_temp.official_chat_video_confirmations c where c.gift_receipt_debit_id=v_debit.id or c.operation_id=v_debit.operation_id)
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 return new;
end $$;
create function pg_temp.official_media_gift_live_exclusion_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if old.gift_receipt_debit_id is not null and new.gift_receipt_debit_id is distinct from old.gift_receipt_debit_id
   then raise exception using errcode='55000',message='Gift attribution is immutable';end if;
 end if;
 if new.gift_receipt_debit_id is null then return new;end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception using errcode='55000',message='Gift unavailable';end if;
 perform 1 from pg_temp.babo_coin_debits d where d.id=new.gift_receipt_debit_id for update;
 if not found or exists(select 1 from pg_temp.official_live_gift_allocations a where a.debit_id=new.gift_receipt_debit_id)
 then raise exception using errcode='55000',message='Gift unavailable';end if;
 return new;
end $$;
create function pg_temp.official_live_gift_receipt_match(p_broadcast uuid,p_revision integer,p_gift integer,p_expected_coins integer,p_operation uuid)
returns uuid language sql volatile security invoker set search_path='' as $$
 select d.id
 from pg_temp.babo_coin_debits d
 join pg_temp.babo_gift_receipts r on r.debit_id=d.id
 join pg_temp.official_live_gift_allocations a on a.debit_id=d.id
 join pg_temp.live_broadcasts b on b.id=a.broadcast_id
 join pg_temp.qa_sessions s on s.user_id=d.buyer_id
  and s.id=case when coalesce(pg_temp.qa_jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   then (pg_temp.qa_jwt()->>'session_id')::uuid else null end
 where d.buyer_id=pg_temp.qa_uid() and d.operation_id=p_operation and d.purpose='gift'
 and d.buyer_id<>b.host_id and r.recipient_id=b.host_id
 and a.broadcast_id=p_broadcast and a.catalog_revision=p_revision and a.catalog_gift_id=p_gift
 and a.catalog_coins=p_expected_coins and r.coins=p_expected_coins and d.coins=p_expected_coins
 and pg_temp.official_live_gift_catalog_matches(p_revision,p_gift,p_expected_coins)
 and d.created_at=r.created_at and d.created_at=a.allocated_at
 and b.status in ('live','ended') and b.started_at is not null and d.created_at>=b.started_at
 and d.created_at<=coalesce(b.ended_at,clock_timestamp())
 and (s.not_after is null or s.not_after>clock_timestamp())
 and pg_temp.official_chat_eligible(d.buyer_id)
 and pg_temp.official_chat_eligible(b.host_id)
 and not exists(select 1 from pg_temp.babo_blocks bl where (bl.blocker_id=d.buyer_id and bl.blocked_id=b.host_id) or (bl.blocker_id=b.host_id and bl.blocked_id=d.buyer_id))
 and not exists(select 1 from pg_temp.coin_reversal_entries e where e.debit_id=d.id)
 and not exists(select 1 from pg_temp.babo_coin_reversal_reviews rv where rv.debit_id=d.id)
 and not exists(select 1 from pg_temp.official_chat_video_confirmations c where c.gift_receipt_debit_id=d.id or c.operation_id=d.operation_id)
 and pg_temp.official_live_gift_atomic_enabled()
 and coalesce((select enabled from pg_temp.official_live_gift_release where singleton),false)
$$;
create function pg_temp.official_live_gift_send(p_broadcast uuid,p_revision integer,p_gift integer,p_expected_coins integer,p_operation uuid)
returns uuid language plpgsql volatile security invoker set search_path='' as $$
declare
 v_buyer uuid:=pg_temp.qa_uid();
 v_session uuid;
 v_broadcast pg_temp.live_broadcasts%rowtype;
 v_catalog pg_temp.official_live_gift_catalog%rowtype;
 v_finance pg_temp.bab_finance_settings%rowtype;
 v_enabled boolean; v_existing uuid; v_debit uuid; v_event_at timestamptz;
begin
 if not pg_temp.official_live_gift_atomic_enabled()
 or not coalesce((select enabled from pg_temp.official_live_gift_release where singleton),false)
 or v_buyer is null or p_broadcast is null or p_revision is null or p_gift is null or p_expected_coins is null or p_operation is null
 or current_setting('transaction_isolation')<>'read committed'
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 -- Same wallet lock as the existing debit guard. Serialize requests that reuse
 -- an operation ID even across accounts; the wallet's unique key remains final.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_buyer::text,6901));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation::text,6902));
 select enabled into v_enabled from pg_temp.official_live_gift_release where singleton for share;
 if v_enabled is distinct from true then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_broadcast from pg_temp.live_broadcasts b where b.id=p_broadcast for share;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select s.id into v_session from pg_temp.qa_sessions s
 where s.user_id=v_buyer and s.id=case when coalesce(pg_temp.qa_jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then (pg_temp.qa_jwt()->>'session_id')::uuid else null end
 and (s.not_after is null or s.not_after>clock_timestamp());
 if v_session is null then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 -- Exact replay returns the original receipt, without changing any balance.
 select d.id into v_existing from pg_temp.babo_coin_debits d where d.operation_id=p_operation;
 if found then
  if pg_temp.official_live_gift_receipt_match(p_broadcast,p_revision,p_gift,p_expected_coins,p_operation)=v_existing
   then return v_existing;end if;
  raise exception using errcode='55000',message='LIVE gift unavailable';
 end if;
 select * into v_catalog from pg_temp.official_live_gift_catalog g
 where g.revision=p_revision and g.gift_id=p_gift and g.coins=p_expected_coins;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_finance from pg_temp.bab_finance_settings f where f.id for share;
 if not found or v_finance.creator_share<>30 or v_finance.platform_commission<>70
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 v_event_at:=clock_timestamp();
 -- The room stays locked against closure while the candidate transaction runs.
 -- Evaluate the wall clock after acquiring locks, not the original tx timestamp.
 if v_broadcast.status<>'live' or v_broadcast.ended_at is not null
 or v_broadcast.started_at is null or v_broadcast.started_at>v_event_at
 or v_broadcast.heartbeat_at is null or v_broadcast.heartbeat_at not between v_event_at-interval '90 seconds' and v_event_at
 or not coalesce(pg_temp.official_live_gift_transport_authorized(v_broadcast.id,v_buyer,v_session),false)
 or not coalesce(pg_temp.official_live_gift_preflight(p_broadcast,p_revision,p_gift,p_expected_coins,p_operation),false)
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 -- Existing wallet guard independently checks available coins and blocks tampering.
 insert into pg_temp.babo_coin_debits(buyer_id,operation_id,coins,purpose,created_at)
 values(v_buyer,p_operation,v_catalog.coins,'gift',v_event_at) returning id into v_debit;
 insert into pg_temp.babo_gift_receipts(debit_id,recipient_id,coins,created_at)
 values(v_debit,v_broadcast.host_id,v_catalog.coins,v_event_at);
 -- The unconditional attribution write hold will reject here if other gates are
 -- incorrectly changed. No receipt or debit survives a raised error.
 insert into pg_temp.official_live_gift_allocations(debit_id,broadcast_id,creator_share,allocated_at,catalog_revision,catalog_gift_id,catalog_coins)
 values(v_debit,v_broadcast.id,v_finance.creator_share,v_event_at,v_catalog.revision,v_catalog.gift_id,v_catalog.coins);
 if pg_temp.official_live_gift_receipt_match(p_broadcast,p_revision,p_gift,p_expected_coins,p_operation) is distinct from v_debit
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 return v_debit;
end $$;
create or replace function pg_temp.official_live_net_summary(p_broadcast uuid)
returns numeric language sql stable security invoker set search_path='' as $$
 select coalesce((
  select sum(pg_temp.official_live_net_coins(r.coins,a.creator_share))
  from pg_temp.official_live_gift_allocations a
  join pg_temp.babo_gift_receipts r on r.debit_id=a.debit_id
  join pg_temp.babo_coin_debits d on d.id=r.debit_id
  where a.broadcast_id=b.id and r.recipient_id=b.host_id and d.buyer_id<>b.host_id
   and d.purpose='gift' and d.coins=r.coins and r.coins=a.catalog_coins
   and d.created_at between b.started_at and b.ended_at
   and r.created_at between b.started_at and b.ended_at
   and a.allocated_at between b.started_at and b.ended_at
   and not exists(select 1 from pg_temp.coin_reversal_entries e where e.debit_id=d.id)
   and not exists(select 1 from pg_temp.babo_coin_reversal_reviews v where v.debit_id=d.id)
   and not exists(select 1 from pg_temp.official_chat_video_confirmations c where c.gift_receipt_debit_id=d.id)
 ),0)
 from pg_temp.live_broadcasts b
 where b.id=p_broadcast and b.host_id=pg_temp.qa_uid() and b.status='ended'
  and b.started_at is not null and b.ended_at is not null and b.ended_at>=b.started_at
  and coalesce((select enabled from pg_temp.official_live_gift_release where singleton),false)
  and pg_temp.official_chat_eligible(b.host_id)
  and exists(select 1 from pg_temp.babo_identity_cases i where i.user_id=b.host_id and i.environment='production' and i.access_status='verified')
  and exists(select 1 from pg_temp.qa_sessions s where s.user_id=pg_temp.qa_uid()
   and s.id=case when coalesce(pg_temp.qa_jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (pg_temp.qa_jwt()->>'session_id')::uuid else null end
   and (s.not_after is null or s.not_after>now()))
$$;
create trigger qa_wallet_guard before insert on pg_temp.babo_coin_debits for each row execute function pg_temp.guard_coin_debit();
create constraint trigger qa_required_receipt after insert on pg_temp.babo_coin_debits deferrable initially deferred for each row execute function pg_temp.require_gift_receipt();
create trigger qa_receipt_guard before insert on pg_temp.babo_gift_receipts for each row execute function pg_temp.validate_gift_receipt();
create trigger qa_allocation_guard before insert or update or delete on pg_temp.official_live_gift_allocations for each row execute function pg_temp.official_live_gift_allocation_guard();
create trigger qa_media_exclusion before insert or update of gift_receipt_debit_id on pg_temp.official_chat_video_confirmations for each row execute function pg_temp.official_media_gift_live_exclusion_guard();
create function pg_temp.qa_injected_failure() returns trigger language plpgsql as $$begin if (select fail_write from pg_temp.qa_context) then raise exception using errcode='55000',message='Synthetic failure';end if;return new;end$$;
create trigger zz_qa_injected_failure before insert on pg_temp.official_live_gift_allocations for each row execute function pg_temp.qa_injected_failure();
create function pg_temp.qa_reject(r uuid,g int,c int,o uuid) returns void language plpgsql as $$begin
 begin perform pg_temp.official_live_gift_send(r,1,g,c,o); exception when sqlstate '55000' then return;end;
 raise exception 'Unexpected candidate acceptance';
end$$;
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); ra uuid:=gen_random_uuid(); rb uuid:=gen_random_uuid(); oa uuid:=gen_random_uuid(); ob uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid(); d uuid; d2 uuid; refused boolean;
begin
 insert into pg_temp.qa_context values(a,sa,false,true,false);
 insert into pg_temp.qa_sessions values(sa,a,null),(sb,b,null);
 insert into pg_temp.qa_users values(a,true),(b,true);
 insert into pg_temp.qa_transport values(rb,a,sa),(ra,b,sb);
 insert into pg_temp.official_live_gift_release values(true,true);
 insert into pg_temp.official_live_gift_catalog values(1,7,30),(1,10,100),(1,18,500);
 insert into pg_temp.live_broadcasts values(ra,a,'live',now()-interval '1 minute',null,now()),(rb,b,'live',now()-interval '1 minute',null,now());
 insert into pg_temp.bab_finance_settings values(true,30,70);
 insert into pg_temp.babo_identity_cases values(a,'production','verified'),(b,'production','verified');
 insert into pg_temp.babo_recharge_orders values(oa,a,200,'approved'),(ob,b,600,'approved');
 insert into pg_temp.babo_recharge_credits values(oa),(ob);
 perform pg_temp.qa_reject(rb,10,100,op);
 update pg_temp.qa_context set atomic_on=true,transport_on=false;
 perform pg_temp.qa_reject(rb,10,100,op);
 update pg_temp.qa_context set transport_on=true;
 perform pg_temp.qa_reject(rb,10,99,op);
 perform pg_temp.qa_reject(rb,18,500,op);
 perform pg_temp.qa_reject(ra,10,100,op);
 d:=pg_temp.official_live_gift_send(rb,1,10,100,op);
 if d is null or pg_temp.official_live_gift_send(rb,1,10,100,op) is distinct from d then raise exception 'Idempotency failed';end if;
 perform pg_temp.qa_reject(rb,7,30,op);
 if (select count(*) from pg_temp.babo_coin_debits)<>1 then raise exception 'Duplicate debit';end if;
 update pg_temp.qa_context set fail_write=true;
 perform pg_temp.qa_reject(rb,7,30,op2);
 if (select count(*) from pg_temp.babo_coin_debits)<>1 or (select count(*) from pg_temp.babo_gift_receipts)<>1 or (select count(*) from pg_temp.official_live_gift_allocations)<>1 then raise exception 'Rollback failed';end if;
 update pg_temp.qa_context set fail_write=false;
 insert into pg_temp.babo_blocks values(a,b);
 perform pg_temp.qa_reject(rb,7,30,op2);
 delete from pg_temp.babo_blocks;
 update pg_temp.qa_users set eligible=false where id=a;
 perform pg_temp.qa_reject(rb,7,30,op2);
 update pg_temp.qa_users set eligible=true where id=a;
 update pg_temp.qa_sessions set not_after=now()-interval '1 second' where id=sa;
 perform pg_temp.qa_reject(rb,7,30,op2);
 update pg_temp.qa_sessions set not_after=null where id=sa;
 d2:=pg_temp.official_live_gift_send(rb,1,7,30,op2);
 if d2 is null or d2=d then raise exception 'Second gift failed';end if;
 refused:=false;
 begin insert into pg_temp.official_chat_video_confirmations values(gen_random_uuid(),d);exception when sqlstate '55000' then refused:=true;end;
 if not refused then raise exception 'Cross-media double attribution accepted';end if;
 update pg_temp.live_broadcasts set status='ended',ended_at=clock_timestamp() where id=rb;
 perform pg_temp.qa_reject(rb,7,30,gen_random_uuid());
 if pg_temp.official_live_net_summary(rb) is not null then raise exception 'Guest saw creator net';end if;
 update pg_temp.qa_context set actor=b,session_id=sb;
 if pg_temp.official_live_net_summary(rb) is distinct from 39::numeric then raise exception 'Wrong creator net';end if;
 if pg_temp.official_live_gift_send(ra,1,18,500,gen_random_uuid()) is null then raise exception 'Reverse room failed';end if;
 update pg_temp.live_broadcasts set status='ended',ended_at=clock_timestamp() where id=ra;
 update pg_temp.qa_context set actor=a,session_id=sa;
 if pg_temp.official_live_net_summary(ra) is distinct from 150::numeric then raise exception 'Room isolation failed';end if;
 if (select sum(coins) from pg_temp.babo_coin_debits where buyer_id=a)<>130
 or (select sum(coins) from pg_temp.babo_coin_debits where buyer_id=b)<>500
 or (select count(*) from pg_temp.babo_coin_debits)<>3
 or (select count(*) from pg_temp.babo_gift_receipts)<>3
 or (select count(*) from pg_temp.official_live_gift_allocations)<>3 then raise exception 'Reconciliation failed';end if;
end$$;
set constraints all immediate;
rollback;
select 'PASS: temporary candidate transaction, debit/receipt/allocation reconciliation, replay, rollback after debit, price and balance, identity/expiry/block, media exclusion, net 39/150, no persisted objects' as result;
