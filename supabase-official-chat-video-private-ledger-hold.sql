-- Private groundwork for persistent purchase authorization. No actual purchases or delivery.
-- This migration intentionally prohibits all writes until a later reviewed release migration.
create table babo_internal.official_chat_video_offers (
 id uuid primary key default gen_random_uuid(),
 thread_id uuid not null references public.babo_chat_threads(id) on delete cascade,
 seller_id uuid not null references auth.users(id) on delete cascade,
 buyer_id uuid not null references auth.users(id) on delete cascade,
 video_id uuid not null, -- opaque future asset ID: no storage path or URL, no asset registry yet
 price_coins integer not null check (price_coins > 0),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 constraint official_video_offer_distinct_parties check (seller_id <> buyer_id),
 constraint official_video_offer_future_expiry check (expires_at > created_at),
 constraint official_video_offer_exact_quote unique (id, buyer_id, video_id, price_coins)
);
create index official_chat_video_offers_thread_idx on babo_internal.official_chat_video_offers(thread_id);
create index official_chat_video_offers_seller_idx on babo_internal.official_chat_video_offers(seller_id);
create index official_chat_video_offers_buyer_idx on babo_internal.official_chat_video_offers(buyer_id);

create table babo_internal.official_chat_video_confirmations (
 offer_id uuid primary key,
 buyer_id uuid not null,
 video_id uuid not null,
 price_coins integer not null,
 operation_id uuid not null unique,
 confirmed_at timestamptz not null default now(),
 revoked_at timestamptz,
 -- No trusted financial receipt or rights check exists. No authorization can become true.
 authorized boolean not null default false constraint official_video_no_live_authorization check (authorized = false),
 constraint official_video_confirmation_exact_quote foreign key (offer_id, buyer_id, video_id, price_coins)
 references babo_internal.official_chat_video_offers(id,buyer_id,video_id,price_coins) on delete cascade,
 constraint official_video_confirmation_revocation_order check (revoked_at is null or revoked_at >= confirmed_at)
);

alter table babo_internal.official_chat_video_offers enable row level security;
alter table babo_internal.official_chat_video_confirmations enable row level security;
alter table babo_internal.official_chat_video_offers force row level security;
alter table babo_internal.official_chat_video_confirmations force row level security;
revoke all on babo_internal.official_chat_video_offers,babo_internal.official_chat_video_confirmations from public,anon,authenticated,service_role;

-- Independent hard hold even if somebody toggles the other release flags.
-- No public RPC, security definer, storage policy change, or wallet mutation.
create function babo_internal.official_chat_video_ledger_write_hold()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 raise exception using errcode='55000',message='Video purchase ledger is not released';
end;
$$;
revoke all on function babo_internal.official_chat_video_ledger_write_hold() from public,anon,authenticated,service_role;
create trigger official_video_offers_write_hold before insert or update
 on babo_internal.official_chat_video_offers for each row execute function babo_internal.official_chat_video_ledger_write_hold();
create trigger official_video_confirmations_write_hold before insert or update
 on babo_internal.official_chat_video_confirmations for each row execute function babo_internal.official_chat_video_ledger_write_hold();

-- A private deny-by-default authorization boundary for future orchestration.
-- Never use a client confirmation, a quote, or a simulated receipt as a real purchase.
create function babo_internal.official_chat_video_purchase_authorized(p_offer uuid,p_video uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select false
$$;
revoke all on function babo_internal.official_chat_video_purchase_authorized(uuid,uuid) from public,anon,authenticated,service_role;
