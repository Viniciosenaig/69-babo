do $$
declare role_name text;
begin
 if not exists(select 1 from public.babo_unlock_gifts where id=10 and coins=100 and label='Diamante') then raise exception 'demo gift not in wallet catalog'; end if;
 if babo_internal.official_chat_video_gift_offer_valid(gen_random_uuid(),gen_random_uuid(),10) is distinct from false
 or babo_internal.official_chat_video_gift_offer_valid(null,null,-1) is distinct from false
 or babo_internal.official_chat_video_gift_receipt_matches(gen_random_uuid()) is distinct from false
 or babo_internal.official_chat_video_purchase_authorized(gen_random_uuid(),gen_random_uuid()) is distinct from false then raise exception 'gift purchase allowed'; end if;
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(role_name,'babo_internal.official_chat_video_gift_offer_valid(uuid,uuid,integer)','EXECUTE')
  or has_function_privilege(role_name,'babo_internal.official_chat_video_gift_receipt_matches(uuid)','EXECUTE') then raise exception 'unexpected RPC privilege %',role_name; end if;
 end loop;
 if (select count(*) from pg_constraint where conrelid='babo_internal.official_chat_video_confirmations'::regclass and conname in ('official_video_confirmation_exact_gift','official_video_no_real_gift_receipt','official_chat_video_confirmations_gift_receipt_debit_id_key','official_chat_video_confirmations_gift_receipt_debit_id_fkey') and convalidated)<>4 then raise exception 'gift linkage/hold missing'; end if;
 if exists(select 1 from babo_internal.official_chat_video_offers) or exists(select 1 from babo_internal.official_chat_video_confirmations) then raise exception 'unexpected offers or confirmations'; end if;
 if exists(select 1 from babo_internal.official_chat_release where enabled) or exists(select 1 from babo_internal.official_chat_media_release where enabled) then raise exception 'release unexpectedly open'; end if;
end $$;
select 'PASS' as gift_wallet_hold,(select count(*) from babo_internal.official_chat_video_confirmations) as confirmations,
(select count(*) from storage.objects where bucket_id='chat-videos') as video_objects;
