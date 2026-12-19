-- Private orchestration for the existing gift wallet. Not enabled or exposed.
-- The independent ledger write hold, no-real-receipt constraint and unconditional
-- purchase authorization denial remain in place. Any failure aborts the entire gift.
create function babo_internal.official_chat_video_send_gift(p_offer uuid,p_gift integer,p_price integer,p_operation uuid)
returns uuid language plpgsql volatile security invoker set search_path='' as $$
declare
 v_buyer uuid := auth.uid();
 v_offer babo_internal.official_chat_video_offers%rowtype;
 v_confirmation babo_internal.official_chat_video_confirmations%rowtype;
 v_debit uuid;
 v_confirmed_at timestamptz;
begin
 if not coalesce((select enabled from babo_internal.official_chat_media_release where singleton),false)
 or not babo_internal.official_chat_ready()
 or v_buyer is null or p_offer is null or p_gift is null or p_price is null or p_operation is null
 or current_setting('transaction_isolation') <> 'read committed'
 then raise exception using errcode='55000',message='Gift purchase unavailable'; end if;
 -- Same lock namespace and order as the existing wallet debit guard.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_buyer::text,6901));
 select * into v_offer from babo_internal.official_chat_video_offers o
 where o.id=p_offer and o.buyer_id=v_buyer for update;
 if not found or v_offer.gift_id<>p_gift or v_offer.price_coins<>p_price
 then raise exception using errcode='55000',message='Gift purchase unavailable'; end if;
 -- A network retry returns the existing receipt only when it still authorizes this exact buyer/video.
 select * into v_confirmation from babo_internal.official_chat_video_confirmations c where c.offer_id=p_offer;
 if found then
  if v_confirmation.operation_id=p_operation and v_confirmation.buyer_id=v_buyer
   and v_confirmation.gift_id=p_gift and v_confirmation.price_coins=p_price
   and v_confirmation.authorized and v_confirmation.revoked_at is null
   and v_confirmation.gift_receipt_debit_id is not null
   and babo_internal.official_chat_video_gift_receipt_matches(p_offer)
   and babo_internal.official_chat_video_purchase_authorized(p_offer,v_offer.video_id)
  then return v_confirmation.gift_receipt_debit_id; end if;
  raise exception using errcode='55000',message='Gift purchase unavailable';
 end if;
 v_confirmed_at:=clock_timestamp();
 if v_confirmed_at>=v_offer.expires_at
 or not coalesce(babo_internal.official_chat_video_gift_preflight(p_offer,p_gift,p_price,p_operation),false)
 then raise exception using errcode='55000',message='Gift purchase unavailable'; end if;
 -- The quote and one-per-buyer/video uniqueness are enforced before touching wallet.
 -- This INSERT is currently blocked by the independent ledger trigger.
 insert into babo_internal.official_chat_video_confirmations
 (offer_id,buyer_id,video_id,price_coins,operation_id,confirmed_at,gift_id)
 values(v_offer.id,v_buyer,v_offer.video_id,v_offer.price_coins,p_operation,v_confirmed_at,v_offer.gift_id);
 -- The existing coin debit trigger independently checks sufficient reconciled balance.
 insert into public.babo_coin_debits(buyer_id,operation_id,coins,purpose)
 values(v_buyer,p_operation,v_offer.price_coins,'gift') returning id into v_debit;
 insert into public.babo_gift_receipts(debit_id,recipient_id,coins)
 values(v_debit,v_offer.seller_id,v_offer.price_coins);
 -- Currently forbidden by constraints. Never remove them without trusted media delivery integration.
 update babo_internal.official_chat_video_confirmations
 set gift_receipt_debit_id=v_debit,authorized=true where offer_id=v_offer.id;
 if not coalesce(babo_internal.official_chat_video_gift_receipt_matches(p_offer),false)
 or not coalesce(babo_internal.official_chat_video_purchase_authorized(p_offer,v_offer.video_id),false)
 then raise exception using errcode='55000',message='Gift purchase unavailable'; end if;
 return v_debit;
end;
$$;
revoke all on function babo_internal.official_chat_video_send_gift(uuid,integer,integer,uuid) from public,anon,authenticated,service_role;
-- No public API, role grants, storage change or activation. This function requires further
-- independent tests of production predicates, consent/eligibility races and media delivery.
