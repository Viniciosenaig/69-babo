-- Private attribution of existing gift receipts to a specific LIVE, with no payment activation.
create table babo_internal.official_live_gift_release (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into babo_internal.official_live_gift_release(singleton,enabled) values(true,false);
create table babo_internal.official_live_gift_allocations (
 debit_id uuid primary key references public.babo_gift_receipts(debit_id) on delete restrict,
 broadcast_id uuid not null references babo_internal.live_broadcasts(id) on delete restrict,
 creator_share numeric(5,2) not null check(creator_share between 0 and 100),
 allocated_at timestamptz not null default now()
);
create index official_live_gift_allocations_broadcast_idx on babo_internal.official_live_gift_allocations(broadcast_id);
alter table babo_internal.official_live_gift_release enable row level security;
alter table babo_internal.official_live_gift_release force row level security;
alter table babo_internal.official_live_gift_allocations enable row level security;
alter table babo_internal.official_live_gift_allocations force row level security;
revoke all on babo_internal.official_live_gift_release,babo_internal.official_live_gift_allocations from public,anon,authenticated,service_role;
create function babo_internal.official_live_gift_write_hold()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 raise exception using errcode='55000',message='LIVE gift attribution is not released';
end $$;
revoke all on function babo_internal.official_live_gift_write_hold() from public,anon,authenticated,service_role;
create trigger official_live_gift_allocations_write_hold before insert or update
 on babo_internal.official_live_gift_allocations for each row execute function babo_internal.official_live_gift_write_hold();

-- Exact net coins. A fractional coin is retained, not rounded down per gift.
create function babo_internal.official_live_net_coins(p_gross numeric,p_creator_share numeric)
returns numeric language sql immutable security invoker set search_path='' as $$
 select case when p_gross between 0 and 9223372036854775807 and p_gross=trunc(p_gross)
  and p_creator_share between 0 and 100 and p_creator_share=round(p_creator_share,2)
 then p_gross*p_creator_share/100 else null end
$$;
revoke all on function babo_internal.official_live_net_coins(numeric,numeric) from public,anon,authenticated,service_role;
-- Future closed-room summary, owner/session only. Returns only the host's net coins.
-- Snapshot creator_share on each attributed gift in the future trusted receipt transaction.
-- No live gift API, wallet write or actual streaming is provided here.
create function babo_internal.official_live_net_summary(p_broadcast uuid)
returns numeric language sql stable security invoker set search_path='' as $$
 select coalesce((
  select sum(babo_internal.official_live_net_coins(r.coins,a.creator_share))
  from babo_internal.official_live_gift_allocations a
  join public.babo_gift_receipts r on r.debit_id=a.debit_id
  join public.babo_coin_debits d on d.id=r.debit_id
  where a.broadcast_id=b.id and r.recipient_id=b.host_id and d.buyer_id<>b.host_id
   and d.purpose='gift' and d.coins=r.coins
   and d.created_at between b.started_at and b.ended_at
   and r.created_at between b.started_at and b.ended_at
   and a.allocated_at between b.started_at and b.ended_at
   and not exists(select 1 from babo_internal.coin_reversal_entries e where e.debit_id=d.id)
   and not exists(select 1 from public.babo_coin_reversal_reviews v where v.debit_id=d.id)
   and not exists(select 1 from babo_internal.official_chat_video_confirmations c where c.gift_receipt_debit_id=d.id)
 ),0)
 from babo_internal.live_broadcasts b
 where b.id=p_broadcast and b.host_id=auth.uid() and b.status='ended'
  and b.started_at is not null and b.ended_at is not null and b.ended_at>=b.started_at
  and coalesce((select enabled from babo_internal.official_live_gift_release where singleton),false)
  and babo_internal.official_chat_eligible(b.host_id)
  and exists(select 1 from public.babo_identity_cases i where i.user_id=b.host_id and i.environment='production' and i.access_status='verified')
  and exists(select 1 from auth.sessions s where s.user_id=auth.uid()
   and s.id=case when coalesce(auth.jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (auth.jwt()->>'session_id')::uuid else null end
   and (s.not_after is null or s.not_after>now()))
$$;
revoke all on function babo_internal.official_live_net_summary(uuid) from public,anon,authenticated,service_role;
-- Live gift ledger still fully held. No changes to existing distribution, public receipts or financial totals.
