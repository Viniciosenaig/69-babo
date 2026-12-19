-- Candidate transaction for LIVE gifts. Private, not released, no client RPC.
-- No rows are written by this migration. It must not remove the catalogue,
-- transport, media confirmation, allocation or financial release holds.
do $$begin
 if coalesce((select enabled from babo_internal.official_live_gift_release where singleton),true)
 or exists(select 1 from babo_internal.official_live_gift_allocations)
 or exists(select 1 from babo_internal.official_chat_video_confirmations where gift_receipt_debit_id is not null)
 then raise exception 'Gift transaction preparation requires empty held attribution ledgers';end if;
end$$;

-- An independent hard hold: this remains false until the end-to-end transaction,
-- concurrent revocation/settlement and provider authorization are homologated.
create function babo_internal.official_live_gift_atomic_enabled()
returns boolean language sql immutable security invoker set search_path='' as $$select false$$;
revoke all on function babo_internal.official_live_gift_atomic_enabled() from public,anon,authenticated,service_role;

-- Future attribution invariant. The existing unconditional allocation trigger still
-- runs first. Both this and the chat-side guard serialize on the same debit row.
create function babo_internal.official_live_gift_allocation_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
 v_debit public.babo_coin_debits%rowtype;
 v_receipt public.babo_gift_receipts%rowtype;
 v_broadcast babo_internal.live_broadcasts%rowtype;
 v_finance public.bab_finance_settings%rowtype;
 v_enabled boolean; v_session uuid;
begin
 if tg_op<>'INSERT' then raise exception using errcode='55000',message='LIVE attribution is immutable';end if;
 if current_setting('transaction_isolation')<>'read committed'
 or not babo_internal.official_live_gift_atomic_enabled()
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select enabled into v_enabled from babo_internal.official_live_gift_release where singleton for share;
 if v_enabled is distinct from true then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_debit from public.babo_coin_debits d where d.id=new.debit_id for update;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_receipt from public.babo_gift_receipts r where r.debit_id=new.debit_id;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_broadcast from babo_internal.live_broadcasts b where b.id=new.broadcast_id for share;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_finance from public.bab_finance_settings f where f.id for share;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select sess.id into v_session from auth.sessions sess
 where sess.user_id=auth.uid() and sess.id=case when coalesce(auth.jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then (auth.jwt()->>'session_id')::uuid else null end
 and (sess.not_after is null or sess.not_after>clock_timestamp());
 if v_session is null or v_debit.buyer_id is distinct from auth.uid()
 or not coalesce(babo_internal.official_live_gift_transport_authorized(v_broadcast.id,v_debit.buyer_id,v_session),false)
 or not babo_internal.official_chat_eligible(v_debit.buyer_id)
 or not babo_internal.official_chat_eligible(v_broadcast.host_id)
 or not exists(select 1 from public.babo_identity_cases i where i.user_id=v_broadcast.host_id and i.environment='production' and i.access_status='verified')
 or exists(select 1 from public.babo_blocks bl where (bl.blocker_id=v_debit.buyer_id and bl.blocked_id=v_broadcast.host_id) or (bl.blocker_id=v_broadcast.host_id and bl.blocked_id=v_debit.buyer_id))
 or v_debit.purpose<>'gift' or v_debit.buyer_id=v_broadcast.host_id
 or v_receipt.recipient_id<>v_broadcast.host_id
 or v_debit.coins<>v_receipt.coins or v_receipt.coins<>new.catalog_coins
 or not babo_internal.official_live_gift_catalog_matches(new.catalog_revision,new.catalog_gift_id,new.catalog_coins)
 or v_debit.created_at is distinct from v_receipt.created_at
 or v_debit.created_at is distinct from new.allocated_at
 or new.creator_share is distinct from v_finance.creator_share
 or v_finance.creator_share<>30 or v_finance.platform_commission<>70
 or v_broadcast.status<>'live' or v_broadcast.ended_at is not null
 or v_broadcast.started_at is null or new.allocated_at<v_broadcast.started_at
 or new.allocated_at>clock_timestamp()
 or v_broadcast.heartbeat_at is null or v_broadcast.heartbeat_at<clock_timestamp()-interval '90 seconds'
 or v_broadcast.heartbeat_at>clock_timestamp()
 or exists(select 1 from babo_internal.coin_reversal_entries e where e.debit_id=v_debit.id)
 or exists(select 1 from public.babo_coin_reversal_reviews r where r.debit_id=v_debit.id)
 or exists(select 1 from babo_internal.official_chat_video_confirmations c where c.gift_receipt_debit_id=v_debit.id or c.operation_id=v_debit.operation_id)
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 return new;
end $$;
revoke all on function babo_internal.official_live_gift_allocation_guard() from public,anon,authenticated,service_role;
create trigger zz_official_live_gift_allocation_guard
before insert or update or delete on babo_internal.official_live_gift_allocations
for each row execute function babo_internal.official_live_gift_allocation_guard();

-- The existing media ledger write hold remains active. If ever released, a media
-- receipt must not be linked to a debit already attributed to a LIVE.
create function babo_internal.official_media_gift_live_exclusion_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if old.gift_receipt_debit_id is not null and new.gift_receipt_debit_id is distinct from old.gift_receipt_debit_id
   then raise exception using errcode='55000',message='Gift attribution is immutable';end if;
 end if;
 if new.gift_receipt_debit_id is null then return new;end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception using errcode='55000',message='Gift unavailable';end if;
 perform 1 from public.babo_coin_debits d where d.id=new.gift_receipt_debit_id for update;
 if not found or exists(select 1 from babo_internal.official_live_gift_allocations a where a.debit_id=new.gift_receipt_debit_id)
 then raise exception using errcode='55000',message='Gift unavailable';end if;
 return new;
end $$;
revoke all on function babo_internal.official_media_gift_live_exclusion_guard() from public,anon,authenticated,service_role;
create trigger zz_official_media_gift_live_exclusion_guard
before insert or update of gift_receipt_debit_id on babo_internal.official_chat_video_confirmations
for each row execute function babo_internal.official_media_gift_live_exclusion_guard();

-- Idempotent receipt read, never a new debit. The actor can only retrieve their
-- own exact, unreversed, undisputed operation tied to the original LIVE.
create function babo_internal.official_live_gift_receipt_match(p_broadcast uuid,p_revision integer,p_gift integer,p_expected_coins integer,p_operation uuid)
returns uuid language sql volatile security invoker set search_path='' as $$
 select d.id
 from public.babo_coin_debits d
 join public.babo_gift_receipts r on r.debit_id=d.id
 join babo_internal.official_live_gift_allocations a on a.debit_id=d.id
 join babo_internal.live_broadcasts b on b.id=a.broadcast_id
 join auth.sessions s on s.user_id=d.buyer_id
  and s.id=case when coalesce(auth.jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   then (auth.jwt()->>'session_id')::uuid else null end
 where d.buyer_id=auth.uid() and d.operation_id=p_operation and d.purpose='gift'
 and d.buyer_id<>b.host_id and r.recipient_id=b.host_id
 and a.broadcast_id=p_broadcast and a.catalog_revision=p_revision and a.catalog_gift_id=p_gift
 and a.catalog_coins=p_expected_coins and r.coins=p_expected_coins and d.coins=p_expected_coins
 and babo_internal.official_live_gift_catalog_matches(p_revision,p_gift,p_expected_coins)
 and d.created_at=r.created_at and d.created_at=a.allocated_at
 and b.status in ('live','ended') and b.started_at is not null and d.created_at>=b.started_at
 and d.created_at<=coalesce(b.ended_at,clock_timestamp())
 and (s.not_after is null or s.not_after>clock_timestamp())
 and babo_internal.official_chat_eligible(d.buyer_id)
 and babo_internal.official_chat_eligible(b.host_id)
 and not exists(select 1 from public.babo_blocks bl where (bl.blocker_id=d.buyer_id and bl.blocked_id=b.host_id) or (bl.blocker_id=b.host_id and bl.blocked_id=d.buyer_id))
 and not exists(select 1 from babo_internal.coin_reversal_entries e where e.debit_id=d.id)
 and not exists(select 1 from public.babo_coin_reversal_reviews rv where rv.debit_id=d.id)
 and not exists(select 1 from babo_internal.official_chat_video_confirmations c where c.gift_receipt_debit_id=d.id or c.operation_id=d.operation_id)
 and babo_internal.official_live_gift_atomic_enabled()
 and coalesce((select enabled from babo_internal.official_live_gift_release where singleton),false)
$$;
revoke all on function babo_internal.official_live_gift_receipt_match(uuid,integer,integer,integer,uuid) from public,anon,authenticated,service_role;

-- Future atomic operation: wallet debit, receipt and attribution occur together.
-- Today the hard atomic hold plus the release, transport and allocation guards
-- make every invocation unavailable. No execution privilege is given to any API role.
create function babo_internal.official_live_gift_send(p_broadcast uuid,p_revision integer,p_gift integer,p_expected_coins integer,p_operation uuid)
returns uuid language plpgsql volatile security invoker set search_path='' as $$
declare
 v_buyer uuid:=auth.uid();
 v_session uuid;
 v_broadcast babo_internal.live_broadcasts%rowtype;
 v_catalog babo_internal.official_live_gift_catalog%rowtype;
 v_finance public.bab_finance_settings%rowtype;
 v_enabled boolean; v_existing uuid; v_debit uuid; v_event_at timestamptz;
begin
 if not babo_internal.official_live_gift_atomic_enabled()
 or not coalesce((select enabled from babo_internal.official_live_gift_release where singleton),false)
 or v_buyer is null or p_broadcast is null or p_revision is null or p_gift is null or p_expected_coins is null or p_operation is null
 or current_setting('transaction_isolation')<>'read committed'
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 -- Same wallet lock as the existing debit guard. Serialize requests that reuse
 -- an operation ID even across accounts; the wallet's unique key remains final.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_buyer::text,6901));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation::text,6902));
 select enabled into v_enabled from babo_internal.official_live_gift_release where singleton for share;
 if v_enabled is distinct from true then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_broadcast from babo_internal.live_broadcasts b where b.id=p_broadcast for share;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select s.id into v_session from auth.sessions s
 where s.user_id=v_buyer and s.id=case when coalesce(auth.jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then (auth.jwt()->>'session_id')::uuid else null end
 and (s.not_after is null or s.not_after>clock_timestamp());
 if v_session is null then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 -- Exact replay returns the original receipt, without changing any balance.
 select d.id into v_existing from public.babo_coin_debits d where d.operation_id=p_operation;
 if found then
  if babo_internal.official_live_gift_receipt_match(p_broadcast,p_revision,p_gift,p_expected_coins,p_operation)=v_existing
   then return v_existing;end if;
  raise exception using errcode='55000',message='LIVE gift unavailable';
 end if;
 select * into v_catalog from babo_internal.official_live_gift_catalog g
 where g.revision=p_revision and g.gift_id=p_gift and g.coins=p_expected_coins;
 if not found then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 select * into v_finance from public.bab_finance_settings f where f.id for share;
 if not found or v_finance.creator_share<>30 or v_finance.platform_commission<>70
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 v_event_at:=clock_timestamp();
 -- The room stays locked against closure while the candidate transaction runs.
 -- Evaluate the wall clock after acquiring locks, not the original tx timestamp.
 if v_broadcast.status<>'live' or v_broadcast.ended_at is not null
 or v_broadcast.started_at is null or v_broadcast.started_at>v_event_at
 or v_broadcast.heartbeat_at is null or v_broadcast.heartbeat_at not between v_event_at-interval '90 seconds' and v_event_at
 or not coalesce(babo_internal.official_live_gift_transport_authorized(v_broadcast.id,v_buyer,v_session),false)
 or not coalesce(babo_internal.official_live_gift_preflight(p_broadcast,p_revision,p_gift,p_expected_coins,p_operation),false)
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 -- Existing wallet guard independently checks available coins and blocks tampering.
 insert into public.babo_coin_debits(buyer_id,operation_id,coins,purpose,created_at)
 values(v_buyer,p_operation,v_catalog.coins,'gift',v_event_at) returning id into v_debit;
 insert into public.babo_gift_receipts(debit_id,recipient_id,coins,created_at)
 values(v_debit,v_broadcast.host_id,v_catalog.coins,v_event_at);
 -- The unconditional attribution write hold will reject here if other gates are
 -- incorrectly changed. No receipt or debit survives a raised error.
 insert into babo_internal.official_live_gift_allocations(debit_id,broadcast_id,creator_share,allocated_at,catalog_revision,catalog_gift_id,catalog_coins)
 values(v_debit,v_broadcast.id,v_finance.creator_share,v_event_at,v_catalog.revision,v_catalog.gift_id,v_catalog.coins);
 if babo_internal.official_live_gift_receipt_match(p_broadcast,p_revision,p_gift,p_expected_coins,p_operation) is distinct from v_debit
 then raise exception using errcode='55000',message='LIVE gift unavailable';end if;
 return v_debit;
end $$;
revoke all on function babo_internal.official_live_gift_send(uuid,integer,integer,integer,uuid) from public,anon,authenticated,service_role;
-- No public wrapper, wallet grant, financial release, live provider or real payment.
