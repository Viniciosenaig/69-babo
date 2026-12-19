-- Private authoritative LIVE catalogue. Copy of the approved reference preview
-- catalogue only, not a commercial price release or a wallet write.
-- The separate media-unlock catalogue is unchanged.
do $$begin
 if coalesce((select enabled from babo_internal.official_live_gift_release where singleton),true)
 or exists(select 1 from babo_internal.official_live_gift_allocations)
 then raise exception 'LIVE catalogue migration requires a closed, empty attribution ledger';end if;
end$$;

create table babo_internal.official_live_gift_catalog (
 revision integer not null check(revision>0),
 gift_id integer not null check(gift_id>0),
 label text not null check(char_length(label) between 1 and 80),
 coins integer not null check(coins>0),
 category text not null check(category in ('Popular','Especial','Luxo','Lendário','Exclusivo')),
 celebration boolean not null,
 primary key(revision,gift_id),
 unique(revision,gift_id,coins)
);
alter table babo_internal.official_live_gift_catalog enable row level security;
alter table babo_internal.official_live_gift_catalog force row level security;
revoke all on babo_internal.official_live_gift_catalog from public,anon,authenticated,service_role;
insert into babo_internal.official_live_gift_catalog(revision,gift_id,label,coins,category,celebration)
select 1,x.gift_id,x.label,x.coins,x.category,x.celebration
from jsonb_to_recordset($catalog$
[
  {
    "gift_id": 1,
    "label": "Curtida neon",
    "coins": 1,
    "category": "Popular",
    "celebration": false
  },
  {
    "gift_id": 2,
    "label": "Coração",
    "coins": 3,
    "category": "Popular",
    "celebration": false
  },
  {
    "gift_id": 3,
    "label": "Rosa",
    "coins": 5,
    "category": "Popular",
    "celebration": false
  },
  {
    "gift_id": 4,
    "label": "Chocolate",
    "coins": 10,
    "category": "Popular",
    "celebration": false
  },
  {
    "gift_id": 5,
    "label": "Beijo",
    "coins": 15,
    "category": "Popular",
    "celebration": false
  },
  {
    "gift_id": 6,
    "label": "Ursinho",
    "coins": 20,
    "category": "Popular",
    "celebration": false
  },
  {
    "gift_id": 7,
    "label": "Estrela",
    "coins": 30,
    "category": "Popular",
    "celebration": false
  },
  {
    "gift_id": 8,
    "label": "Borboleta",
    "coins": 50,
    "category": "Popular",
    "celebration": false
  },
  {
    "gift_id": 9,
    "label": "Buquê",
    "coins": 75,
    "category": "Popular",
    "celebration": false
  },
  {
    "gift_id": 10,
    "label": "Diamante",
    "coins": 100,
    "category": "Popular",
    "celebration": false
  },
  {
    "gift_id": 11,
    "label": "Chama neon",
    "coins": 125,
    "category": "Especial",
    "celebration": false
  },
  {
    "gift_id": 12,
    "label": "Festa neon",
    "coins": 150,
    "category": "Especial",
    "celebration": false
  },
  {
    "gift_id": 13,
    "label": "Pavão dourado",
    "coins": 200,
    "category": "Especial",
    "celebration": false
  },
  {
    "gift_id": 14,
    "label": "Coroa real",
    "coins": 250,
    "category": "Especial",
    "celebration": false
  },
  {
    "gift_id": 15,
    "label": "Unicórnio",
    "coins": 300,
    "category": "Especial",
    "celebration": false
  },
  {
    "gift_id": 16,
    "label": "Golfinho cristal",
    "coins": 350,
    "category": "Especial",
    "celebration": false
  },
  {
    "gift_id": 17,
    "label": "Show de fogos",
    "coins": 400,
    "category": "Especial",
    "celebration": true
  },
  {
    "gift_id": 18,
    "label": "Foguete",
    "coins": 500,
    "category": "Especial",
    "celebration": true
  },
  {
    "gift_id": 19,
    "label": "Águia dourada",
    "coins": 600,
    "category": "Especial",
    "celebration": true
  },
  {
    "gift_id": 20,
    "label": "Moto futurista",
    "coins": 750,
    "category": "Especial",
    "celebration": true
  },
  {
    "gift_id": 21,
    "label": "Tigre neon",
    "coins": 850,
    "category": "Luxo",
    "celebration": true
  },
  {
    "gift_id": 22,
    "label": "Dragão",
    "coins": 1000,
    "category": "Luxo",
    "celebration": true
  },
  {
    "gift_id": 23,
    "label": "Pantera negra",
    "coins": 1250,
    "category": "Luxo",
    "celebration": true
  },
  {
    "gift_id": 24,
    "label": "Leão imperial",
    "coins": 1500,
    "category": "Luxo",
    "celebration": true
  },
  {
    "gift_id": 25,
    "label": "Fênix de fogo",
    "coins": 2000,
    "category": "Luxo",
    "celebration": true
  },
  {
    "gift_id": 26,
    "label": "Supercarro",
    "coins": 2500,
    "category": "Luxo",
    "celebration": true
  },
  {
    "gift_id": 27,
    "label": "Helicóptero",
    "coins": 3000,
    "category": "Luxo",
    "celebration": true
  },
  {
    "gift_id": 28,
    "label": "Jato particular",
    "coins": 4000,
    "category": "Luxo",
    "celebration": true
  },
  {
    "gift_id": 29,
    "label": "Iate",
    "coins": 5000,
    "category": "Luxo",
    "celebration": true
  },
  {
    "gift_id": 30,
    "label": "Castelo imperial",
    "coins": 7500,
    "category": "Luxo",
    "celebration": true
  },
  {
    "gift_id": 31,
    "label": "Galáxia BABO",
    "coins": 10000,
    "category": "Lendário",
    "celebration": true
  },
  {
    "gift_id": 32,
    "label": "Dragão celestial",
    "coins": 12000,
    "category": "Lendário",
    "celebration": true
  },
  {
    "gift_id": 33,
    "label": "Universo infinito",
    "coins": 15000,
    "category": "Lendário",
    "celebration": true
  },
  {
    "gift_id": 34,
    "label": "Império de diamantes",
    "coins": 18000,
    "category": "Lendário",
    "celebration": true
  },
  {
    "gift_id": 35,
    "label": "BABO Neon",
    "coins": 69,
    "category": "Exclusivo",
    "celebration": false
  },
  {
    "gift_id": 36,
    "label": "BABO Gold",
    "coins": 690,
    "category": "Exclusivo",
    "celebration": true
  },
  {
    "gift_id": 37,
    "label": "BABO Diamond",
    "coins": 1690,
    "category": "Exclusivo",
    "celebration": true
  },
  {
    "gift_id": 38,
    "label": "BABO Hologram",
    "coins": 3690,
    "category": "Exclusivo",
    "celebration": true
  },
  {
    "gift_id": 39,
    "label": "BABO Royal",
    "coins": 6900,
    "category": "Exclusivo",
    "celebration": true
  },
  {
    "gift_id": 40,
    "label": "69 BABO SUPREME",
    "coins": 20000,
    "category": "Exclusivo",
    "celebration": true
  }
]
$catalog$::jsonb) as x(gift_id integer,label text,coins integer,category text,celebration boolean);

-- Preserve historical prices/IDs for receipts. Future catalogue versions are new rows.
create function babo_internal.official_live_gift_catalog_immutable()
returns trigger language plpgsql security invoker set search_path='' as $$
begin raise exception using errcode='55000',message='LIVE gift catalogue revisions are immutable';end $$;
revoke all on function babo_internal.official_live_gift_catalog_immutable() from public,anon,authenticated,service_role;
create trigger official_live_gift_catalog_immutable before update or delete on babo_internal.official_live_gift_catalog
for each row execute function babo_internal.official_live_gift_catalog_immutable();

-- Attribution must record the exact catalogue ID/revision/price, not just the coin total.
-- This already-private ledger is empty and its unconditional write hold remains enabled.
alter table babo_internal.official_live_gift_allocations
 add column catalog_revision integer not null,
 add column catalog_gift_id integer not null,
 add column catalog_coins integer not null,
 add constraint official_live_gift_allocations_catalog_price_fkey
 foreign key(catalog_revision,catalog_gift_id,catalog_coins)
 references babo_internal.official_live_gift_catalog(revision,gift_id,coins) on delete restrict;

-- Only the existing exact reference price may match the requested quote.
-- This is metadata validation, not authorization to debit a wallet.
create function babo_internal.official_live_gift_catalog_matches(p_revision integer,p_gift integer,p_expected_coins integer)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(p_expected_coins>0,false) and exists(
  select 1 from babo_internal.official_live_gift_catalog g
  where g.revision=p_revision and g.gift_id=p_gift and g.coins=p_expected_coins)
$$;
revoke all on function babo_internal.official_live_gift_catalog_matches(integer,integer,integer) from public,anon,authenticated,service_role;

-- Independent hard hold: the active transport has not yet been integrated with server
-- viewer authorization. Preview presence or a client-supplied room ID is never proof.
create function babo_internal.official_live_gift_transport_authorized(p_broadcast uuid,p_viewer uuid,p_session uuid)
returns boolean language sql immutable security invoker set search_path='' as $$select false$$;
revoke all on function babo_internal.official_live_gift_transport_authorized(uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- Read-only future preflight. Even valid pricing/balance/identity cannot authorize
-- a gift today because the independent release and transport controls are closed.
create function babo_internal.official_live_gift_preflight(p_broadcast uuid,p_revision integer,p_gift integer,p_expected_coins integer,p_operation uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select enabled from babo_internal.official_live_gift_release where singleton),false)
 and auth.uid() is not null and p_operation is not null
 and p_revision=1 -- explicit candidate revision; a future revision requires review
 and babo_internal.official_live_gift_catalog_matches(p_revision,p_gift,p_expected_coins)
 and babo_internal.official_chat_eligible(auth.uid())
 and exists(
  select 1 from babo_internal.live_broadcasts b
  join auth.sessions s on s.user_id=auth.uid()
  and s.id=case when coalesce(auth.jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then (auth.jwt()->>'session_id')::uuid else null end
  where b.id=p_broadcast and b.host_id<>auth.uid()
  and b.status='live' and b.ended_at is null and b.started_at<=now()
  and b.heartbeat_at between now()-interval '90 seconds' and now()
  and (s.not_after is null or s.not_after>now())
  and babo_internal.official_live_gift_transport_authorized(b.id,auth.uid(),s.id)
  and babo_internal.official_chat_eligible(b.host_id)
  and exists(select 1 from public.babo_identity_cases i where i.user_id=b.host_id and i.environment='production' and i.access_status='verified')
  and not exists(select 1 from public.babo_blocks bl where (bl.blocker_id=auth.uid() and bl.blocked_id=b.host_id) or (bl.blocker_id=b.host_id and bl.blocked_id=auth.uid()))
  and not exists(select 1 from public.babo_coin_debits d where d.operation_id=p_operation)
  and not exists(select 1 from babo_internal.official_chat_video_confirmations c where c.operation_id=p_operation)
  and (select coalesce(sum(r.coins),0) from public.babo_recharge_orders r
      join public.babo_recharge_credits rc on rc.order_id=r.id where r.buyer_id=auth.uid() and r.status='approved')
      -(select coalesce(sum(d.coins),0) from public.babo_coin_debits d where d.buyer_id=auth.uid()
        and not exists(select 1 from babo_internal.coin_reversal_entries e where e.debit_id=d.id))>=p_expected_coins
 )
 and exists(select 1 from public.bab_finance_settings f where f.id and f.creator_share=30 and f.platform_commission=70)
$$;
revoke all on function babo_internal.official_live_gift_preflight(uuid,integer,integer,integer,uuid) from public,anon,authenticated,service_role;
-- No receipt, reservation, unlock, streaming or client RPC here. All financial writes remain held.

-- Exclude any future receipt whose coin total differs from its immutable catalogue snapshot.
create or replace function babo_internal.official_live_net_summary(p_broadcast uuid)
returns numeric language sql stable security invoker set search_path='' as $$
 select coalesce((
  select sum(babo_internal.official_live_net_coins(r.coins,a.creator_share))
  from babo_internal.official_live_gift_allocations a
  join public.babo_gift_receipts r on r.debit_id=a.debit_id
  join public.babo_coin_debits d on d.id=r.debit_id
  where a.broadcast_id=b.id and r.recipient_id=b.host_id and d.buyer_id<>b.host_id
   and d.purpose='gift' and d.coins=r.coins and r.coins=a.catalog_coins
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
