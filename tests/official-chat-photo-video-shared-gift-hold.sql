do $$
declare r text;
begin
 if not babo_internal.official_chat_media_price_valid('photo',30,30,75,500)
 or babo_internal.official_chat_media_price_valid('photo',100,30,75,500)
 or not babo_internal.official_chat_media_price_valid('video',100,30,75,500)
 or babo_internal.official_chat_media_price_valid('audio',30,30,75,500)
 or babo_internal.official_chat_media_price_valid(null,null,null,null,null) then raise exception 'incorrect media price validation'; end if;
 if babo_internal.official_chat_media_delivery_ready(gen_random_uuid(),gen_random_uuid()) is distinct from false
 or babo_internal.official_chat_video_purchase_authorized(gen_random_uuid(),gen_random_uuid()) is distinct from false then raise exception 'delivery opened'; end if;
 foreach r in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(r,'babo_internal.official_chat_media_delivery_ready(uuid,uuid)','EXECUTE')
  or has_function_privilege(r,'babo_internal.official_chat_media_price_valid(text,integer,integer,integer,integer)','EXECUTE') then raise exception 'unexpected client privilege'; end if;
 end loop;
 if not exists(select 1 from pg_constraint where conrelid='babo_internal.official_chat_video_assets'::regclass and conname='official_chat_media_type_size' and convalidated) then raise exception 'missing media type restriction'; end if;
 if (select count(*) from storage.buckets where id in ('chat-images','chat-videos') and not public)<>2 then raise exception 'media not private'; end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='babo_chat_media_closed_read' and permissive='RESTRICTIVE') then raise exception 'missing read hold'; end if;
 if exists(select 1 from babo_internal.official_chat_video_assets) or exists(select 1 from babo_internal.official_chat_video_confirmations) then raise exception 'unexpected records'; end if;
 if exists(select 1 from babo_internal.official_chat_media_release where enabled) then raise exception 'media release open'; end if;
end $$;
select 'PASS' as shared_media_hold,(select count(*) from storage.objects where bucket_id in ('chat-images','chat-videos')) as media_objects;
