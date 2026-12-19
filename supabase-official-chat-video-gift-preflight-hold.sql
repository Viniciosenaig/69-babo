-- Private buyer-side preflight. No writes, no debit, no receipt or playback.
-- Prevent purchase of the same immutable video by the same buyer through another offer.
alter table babo_internal.official_chat_video_confirmations
 add constraint official_video_one_purchase_per_buyer_video unique(buyer_id,video_id);
-- A future atomic transaction must recheck these predicates under locks and use wallet guards.
create function babo_internal.official_chat_video_gift_preflight(p_offer uuid,p_gift integer,p_price integer,p_operation uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select enabled from babo_internal.official_chat_media_release where singleton),false)
 and babo_internal.official_chat_ready()
 and p_operation is not null
 and exists(
  select 1 from babo_internal.official_chat_video_offers o
  join public.babo_chat_threads t on t.id=o.thread_id
  join public.babo_unlock_gifts g on g.id=o.gift_id
  join public.babo_creator_levels cl on cl.user_id=o.seller_id
  join public.babo_content_price_levels l on l.id=cl.level_id
  where o.id=p_offer and o.buyer_id=auth.uid()
  and o.gift_id=p_gift and o.price_coins=p_price and g.coins=o.price_coins
  and o.price_coins between l.minimum_coins and l.video_max
  and now()>=o.created_at and now()<o.expires_at
  and t.state='accepted' and t.accepted_at is not null
  and ((t.requester_id=o.buyer_id and t.recipient_id=o.seller_id) or (t.recipient_id=o.buyer_id and t.requester_id=o.seller_id))
  and babo_internal.official_chat_eligible(o.seller_id)
  and babo_internal.can_send_message(o.seller_id)
  and babo_internal.official_chat_video_asset_eligible(o.video_id,o.seller_id)
  and not exists(select 1 from babo_internal.official_chat_video_confirmations c where c.offer_id=o.id or c.operation_id=p_operation or (c.buyer_id=o.buyer_id and c.video_id=o.video_id))
  and not exists(select 1 from public.babo_coin_debits d where d.operation_id=p_operation)
  and (select coalesce(sum(r.coins),0) from public.babo_recharge_orders r
       join public.babo_recharge_credits rc on rc.order_id=r.id where r.buyer_id=o.buyer_id and r.status='approved')
      - (select coalesce(sum(d.coins),0) from public.babo_coin_debits d where d.buyer_id=o.buyer_id
         and not exists(select 1 from babo_internal.coin_reversal_entries e where e.debit_id=d.id))
      >=o.price_coins
 )
$$;
revoke all on function babo_internal.official_chat_video_gift_preflight(uuid,integer,integer,uuid) from public,anon,authenticated,service_role;
-- No transaction authorization. The storage, payment and ledger holds remain intact.
