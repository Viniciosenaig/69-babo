-- Closed state assertions. No storage writes, real participants or financial activity.
do $$
declare r text; t text; p text;
begin
 if babo_internal.official_chat_video_asset_eligible(gen_random_uuid(),gen_random_uuid()) is distinct from false
 or babo_internal.official_chat_video_asset_eligible(null,null) is distinct from false
 or babo_internal.official_chat_video_purchase_authorized(gen_random_uuid(),gen_random_uuid()) is distinct from false then raise exception 'unexpected asset/purchase authorization'; end if;
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach t in array array['babo_internal.official_chat_video_assets','babo_internal.official_chat_video_consents'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege(r,t,p) then raise exception 'unexpected grant % % %',r,t,p; end if;
   end loop;
  end loop;
  if has_function_privilege(r,'babo_internal.official_chat_video_asset_eligible(uuid,uuid)','EXECUTE') then raise exception 'unexpected function grant %',r; end if;
 end loop;
 if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='babo_internal'
 and c.relname in ('official_chat_video_assets','official_chat_video_consents') and c.relrowsecurity and c.relforcerowsecurity)<>2 then raise exception 'RLS not forced'; end if;
 begin insert into babo_internal.official_chat_video_assets default values; raise exception 'asset write allowed'; exception when sqlstate '55000' then null; end;
 begin insert into babo_internal.official_chat_video_consents default values; raise exception 'consent write allowed'; exception when sqlstate '55000' then null; end;
 if not exists(select 1 from pg_constraint where conrelid='babo_internal.official_chat_video_offers'::regclass and conname='official_video_offer_registered_creator' and contype='f' and convalidated) then raise exception 'offer not linked to creator/asset'; end if;
 if not exists(select 1 from pg_constraint where conrelid='babo_internal.official_chat_video_consents'::regclass and contype='f' and confrelid='babo_internal.official_chat_video_assets'::regclass and convalidated and array_length(conkey,1)=2) then raise exception 'consent not linked to asset hash'; end if;
 if exists(select 1 from babo_internal.official_chat_video_assets) or exists(select 1 from babo_internal.official_chat_video_consents) then raise exception 'unexpected registry rows'; end if;
 if exists(select 1 from babo_internal.official_chat_release where enabled) or exists(select 1 from babo_internal.official_chat_media_release where enabled) then raise exception 'release open'; end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='babo_chat_media_closed_read' and permissive='RESTRICTIVE') then raise exception 'missing storage hold'; end if;
end $$;
select 'PASS' as asset_consent_hold_checks,(select count(*) from babo_internal.official_chat_video_assets) assets,
(select count(*) from babo_internal.official_chat_video_consents) consents,
(select count(*) from storage.objects where bucket_id='chat-videos') videos;
