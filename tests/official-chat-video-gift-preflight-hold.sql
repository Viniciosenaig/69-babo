do $$
declare r text;
begin
 if babo_internal.official_chat_video_gift_preflight(gen_random_uuid(),10,100,gen_random_uuid()) is distinct from false
 or babo_internal.official_chat_video_gift_preflight(null,null,null,null) is distinct from false then raise exception 'preflight unexpectedly allowed'; end if;
 foreach r in array array['anon','authenticated','service_role'] loop
 if has_function_privilege(r,'babo_internal.official_chat_video_gift_preflight(uuid,integer,integer,uuid)','EXECUTE') then raise exception 'unexpected grant %',r; end if;
 end loop;
 if not exists(select 1 from pg_constraint where conrelid='babo_internal.official_chat_video_confirmations'::regclass and conname='official_video_one_purchase_per_buyer_video' and contype='u' and convalidated) then raise exception 'missing cross-offer uniqueness'; end if;
 if exists(select 1 from babo_internal.official_chat_video_offers) or exists(select 1 from babo_internal.official_chat_video_confirmations) then raise exception 'unexpected purchase'; end if;
 if exists(select 1 from babo_internal.official_chat_release where enabled) or exists(select 1 from babo_internal.official_chat_media_release where enabled) then raise exception 'release open'; end if;
end $$;
select 'PASS' as preflight_hold,(select count(*) from babo_internal.official_chat_video_confirmations) as confirmations;
