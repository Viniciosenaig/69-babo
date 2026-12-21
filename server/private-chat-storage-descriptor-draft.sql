-- DRAFT ONLY; not a migration applied to production.
-- Trusted descriptor remains internal and independently hard-closed.
-- No new client RPC, grant, signed URL, or RLS/storage policy changes.
create function babo_internal.official_chat_media_proxy_enabled()
returns boolean language sql stable security invoker set search_path='' as $$ select false $$;
revoke all on function babo_internal.official_chat_media_proxy_enabled() from public,anon,authenticated,service_role;

create function babo_internal.official_chat_media_proxy_descriptor(p_offer uuid,p_media uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'allowed',true,'offerId',o.id,'assetId',a.id,'buyerId',o.buyer_id,'sessionId',s.id,
  'receiptId',c.gift_receipt_debit_id,'scope','private_paid_chat',
  'expiresAt',floor(extract(epoch from least(now()+interval '15 seconds',coalesce(s.not_after,now()+interval '15 seconds')))*1000),
  'descriptor',jsonb_build_object('bucket',obj.bucket_id,'kind',a.media_kind,'mime',a.verified_mime_type,
    'size',a.verified_byte_size,'sha256',a.sha256,'objectId',obj.id,'version',obj.version,
    'ownerId',a.creator_id,'storageName',obj.name))
 from babo_internal.official_chat_video_offers o
 join babo_internal.official_chat_video_assets a on a.id=o.video_id and a.creator_id=o.seller_id
 join babo_internal.official_chat_video_confirmations c on c.offer_id=o.id and c.video_id=a.id and c.buyer_id=o.buyer_id
 join storage.objects obj on obj.id=a.storage_object_id and obj.version=a.storage_version
 join storage.buckets b on b.id=obj.bucket_id and not b.public
 join auth.sessions s on s.user_id=o.buyer_id and s.id=case
  when coalesce(auth.jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then (auth.jwt()->>'session_id')::uuid else null end
 where babo_internal.official_chat_media_proxy_enabled()
  and o.id=p_offer and a.id=p_media and o.buyer_id=auth.uid()
  and c.gift_receipt_debit_id is not null and c.authorized and c.revoked_at is null
  and (s.not_after is null or s.not_after>now())
  and obj.owner_id=a.creator_id::text and split_part(obj.name,'/',1)=a.creator_id::text
  and obj.bucket_id=case a.media_kind when 'photo' then 'chat-images' when 'video' then 'chat-videos' end
  and babo_internal.official_chat_media_delivery_ready(p_offer,p_media)
$$;
revoke all on function babo_internal.official_chat_media_proxy_descriptor(uuid,uuid) from public,anon,authenticated,service_role;
