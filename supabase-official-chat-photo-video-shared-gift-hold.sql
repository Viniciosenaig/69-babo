-- Unified private photo/video registry; historical video table/function names preserved.
-- The existing wallet, gift receipts, offer and purchase tables are shared.
alter table babo_internal.official_chat_video_assets
 add column media_kind text not null check(media_kind in ('photo','video')),
 add column verified_mime_type text not null,
 add column verified_byte_size bigint not null check(verified_byte_size>0),
 add constraint official_chat_media_type_size check(
 (media_kind='photo' and verified_mime_type in ('image/jpeg','image/png','image/webp') and verified_byte_size<=15728640)
 or (media_kind='video' and verified_mime_type in ('video/mp4','video/webm') and verified_byte_size<=52428800)
 );
-- Verification metadata must eventually be computed from bytes by trusted ingestion, not the client.
create function babo_internal.official_chat_media_price_valid(p_kind text,p_coins integer,p_min integer,p_photo_max integer,p_video_max integer)
returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(p_coins>0 and p_min>0 and p_coins between p_min and case p_kind when 'photo' then p_photo_max when 'video' then p_video_max else null end,false)
$$;
revoke all on function babo_internal.official_chat_media_price_valid(text,integer,integer,integer,integer) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION babo_internal.official_chat_video_asset_eligible(p_video uuid, p_creator uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY INVOKER
 SET search_path TO ''
AS $function$
 select exists (
  select 1 from babo_internal.official_chat_video_assets a
  join storage.objects o on o.id=a.storage_object_id and o.version=a.storage_version
  join storage.buckets b on b.id=o.bucket_id
  join public.babo_identity_cases creator on creator.user_id=a.creator_id
  where a.id=p_video and a.creator_id=p_creator
   and o.bucket_id=case a.media_kind when 'photo' then 'chat-images' when 'video' then 'chat-videos' end and b.public=false and o.owner_id=a.creator_id::text
   and a.verified_mime_type=any(b.allowed_mime_types)
   and a.verified_byte_size<=b.file_size_limit
   and o.metadata->>'mimetype'=a.verified_mime_type
   and case when coalesce(o.metadata->>'size','') ~ '^[0-9]{1,12}$' then (o.metadata->>'size')::bigint=a.verified_byte_size else false end
   and o.archived_at is null and not coalesce(o.is_delete_marker,false)
   and a.manifest_reviewed_at is not null and a.manifest_reviewed_at<=now()
   and a.moderation_approved_at is not null and a.moderation_approved_at<=now()
   and a.revoked_at is null
   and creator.environment='production' and creator.access_status='verified'
   and babo_internal.official_chat_eligible(a.creator_id)
   and exists(select 1 from babo_internal.official_chat_video_consents c where c.video_id=a.id and c.participant_id=a.creator_id)
   and (select count(*) from babo_internal.official_chat_video_consents c where c.video_id=a.id)=a.manifest_participant_count
   and not exists (
    select 1 from babo_internal.official_chat_video_consents c
    left join public.babo_identity_cases i on i.id=c.identity_case_id and i.user_id=c.participant_id
    where c.video_id=a.id and (
     c.sha256<>a.sha256 or c.revoked_at is not null or c.consented_at<a.created_at or c.consented_at>now()
     or i.id is null or i.environment is distinct from 'production' or i.access_status is distinct from 'verified'
     or not babo_internal.official_chat_eligible(c.participant_id)
    )
   )
 )
$function$;
revoke all on function babo_internal.official_chat_video_asset_eligible(uuid,uuid) from public,anon,authenticated,service_role;

-- Create an offer using the correct catalog limit for the registered media kind.
create or replace function babo_internal.official_chat_video_gift_offer_valid(p_thread uuid,p_video uuid,p_gift integer)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select enabled from babo_internal.official_chat_media_release where singleton),false)
 and babo_internal.official_chat_ready()
 and exists(
  select 1 from babo_internal.official_chat_video_assets a
  join public.babo_unlock_gifts g on g.id=p_gift
  join public.babo_creator_levels cl on cl.user_id=a.creator_id
  join public.babo_content_price_levels l on l.id=cl.level_id
  join public.babo_chat_threads t on t.id=p_thread
  where a.id=p_video and a.creator_id=auth.uid() and auth.uid() in (t.requester_id,t.recipient_id)
  and t.state='accepted' and t.accepted_at is not null
  and babo_internal.official_chat_media_price_valid(a.media_kind,g.coins,l.minimum_coins,l.photo_max,l.video_max)
  and babo_internal.official_chat_video_asset_eligible(a.id,a.creator_id)
  and babo_internal.official_chat_eligible(case when t.requester_id=auth.uid() then t.recipient_id else t.requester_id end)
  and babo_internal.can_send_message(case when t.requester_id=auth.uid() then t.recipient_id else t.requester_id end)
 )
$$;
revoke all on function babo_internal.official_chat_video_gift_offer_valid(uuid,uuid,integer) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION babo_internal.official_chat_video_gift_preflight(p_offer uuid, p_gift integer, p_price integer, p_operation uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY INVOKER
 SET search_path TO ''
AS $function$
 select coalesce((select enabled from babo_internal.official_chat_media_release where singleton),false)
 and babo_internal.official_chat_ready()
 and p_operation is not null
 and exists(
  select 1 from babo_internal.official_chat_video_offers o
  join babo_internal.official_chat_video_assets a on a.id=o.video_id and a.creator_id=o.seller_id
  join public.babo_chat_threads t on t.id=o.thread_id
  join public.babo_unlock_gifts g on g.id=o.gift_id
  join public.babo_creator_levels cl on cl.user_id=o.seller_id
  join public.babo_content_price_levels l on l.id=cl.level_id
  where o.id=p_offer and o.buyer_id=auth.uid()
  and o.gift_id=p_gift and o.price_coins=p_price and g.coins=o.price_coins
  and babo_internal.official_chat_media_price_valid(a.media_kind,o.price_coins,l.minimum_coins,l.photo_max,l.video_max)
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
$function$;
revoke all on function babo_internal.official_chat_video_gift_preflight(uuid,integer,integer,uuid) from public,anon,authenticated,service_role;

-- Future delivery boundary, shared between photos and videos. No URL, no object contents.
-- Existing hard-false purchase authorization and storage read hold remain unchanged.
create function babo_internal.official_chat_media_delivery_ready(p_offer uuid,p_media uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select enabled from babo_internal.official_chat_media_release where singleton),false)
 and babo_internal.official_chat_ready()
 and exists(
  select 1 from babo_internal.official_chat_video_offers o
  join babo_internal.official_chat_video_confirmations c on c.offer_id=o.id
  join public.babo_chat_threads t on t.id=o.thread_id
  where o.id=p_offer and o.video_id=p_media and o.buyer_id=auth.uid()
  and c.buyer_id=o.buyer_id and c.video_id=o.video_id and c.authorized and c.revoked_at is null
  and t.state='accepted' and t.accepted_at is not null
  and ((t.requester_id=o.buyer_id and t.recipient_id=o.seller_id) or (t.recipient_id=o.buyer_id and t.requester_id=o.seller_id))
  and babo_internal.official_chat_eligible(o.seller_id) and babo_internal.can_send_message(o.seller_id)
  and babo_internal.official_chat_video_asset_eligible(o.video_id,o.seller_id)
  and babo_internal.official_chat_video_gift_receipt_matches(o.id)
  and babo_internal.official_chat_video_purchase_authorized(o.id,o.video_id)
 )
$$;
revoke all on function babo_internal.official_chat_media_delivery_ready(uuid,uuid) from public,anon,authenticated,service_role;
-- No public changes, no storage access, no ledger write or payment activation.
