-- Videos use existing unlock gifts and wallet coins, not a separate checkout.
-- Ledger stays closed; no real gift, coin debit, payout or access is created here.
alter table babo_internal.official_chat_video_offers
 add column gift_id integer not null references public.babo_unlock_gifts(id) on delete restrict,
 add constraint official_video_offer_exact_gift unique(id,buyer_id,video_id,price_coins,gift_id);
create index official_video_offers_gift_idx on babo_internal.official_chat_video_offers(gift_id);
alter table babo_internal.official_chat_video_confirmations
 add column gift_id integer not null,
 add constraint official_video_confirmation_exact_gift foreign key(offer_id,buyer_id,video_id,price_coins,gift_id)
 references babo_internal.official_chat_video_offers(id,buyer_id,video_id,price_coins,gift_id) on delete cascade,
 add column gift_receipt_debit_id uuid unique references public.babo_gift_receipts(debit_id) on delete restrict,
 add constraint official_video_no_real_gift_receipt check(gift_receipt_debit_id is null);

-- Derive the value from the existing permitted gift catalog, not a client-supplied number.
create function babo_internal.official_chat_video_gift_offer_valid(p_thread uuid,p_video uuid,p_gift integer)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.babo_unlock_gifts g where g.id=p_gift
 and babo_internal.official_chat_video_offer_valid(p_thread,g.coins)
 and babo_internal.official_chat_video_asset_eligible(p_video,auth.uid()))
$$;
revoke all on function babo_internal.official_chat_video_gift_offer_valid(uuid,uuid,integer) from public,anon,authenticated,service_role;

-- Future private reconciliation check: exact buyer, receiver, purpose, coins and operation.
-- Not an authorization; gift_receipt_debit_id cannot be populated under current constraints.
create function babo_internal.official_chat_video_gift_receipt_matches(p_offer uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists (
  select 1 from babo_internal.official_chat_video_confirmations c
  join babo_internal.official_chat_video_offers o on o.id=c.offer_id
  join public.babo_gift_receipts r on r.debit_id=c.gift_receipt_debit_id
  join public.babo_coin_debits d on d.id=r.debit_id
  where c.offer_id=p_offer and c.revoked_at is null and c.confirmed_at>=o.created_at and c.confirmed_at<o.expires_at
  and d.buyer_id=o.buyer_id and d.operation_id=c.operation_id and d.purpose='gift'
  and r.recipient_id=o.seller_id and r.coins=c.price_coins and d.coins=c.price_coins
  and not exists(select 1 from babo_internal.coin_reversal_entries e where e.debit_id=d.id)
  and not exists(select 1 from public.babo_coin_reversal_reviews v where v.debit_id=d.id)
 )
$$;
revoke all on function babo_internal.official_chat_video_gift_receipt_matches(uuid) from public,anon,authenticated,service_role;
-- Existing guards and unconditional purchase authorization denial remain unchanged.
