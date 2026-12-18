-- Read-only assertions except attempted writes in caught subtransactions, never persist a test row.
do $$
declare r text; t text; p text;
begin
 if babo_internal.official_chat_video_purchase_authorized(gen_random_uuid(),gen_random_uuid()) is distinct from false
 or babo_internal.official_chat_video_purchase_authorized(null,null) is distinct from false then raise exception 'authorization unexpectedly allowed'; end if;
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach t in array array['babo_internal.official_chat_video_offers','babo_internal.official_chat_video_confirmations'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege(r,t,p) then raise exception 'unexpected privilege % % %',r,t,p; end if;
   end loop;
  end loop;
  if has_function_privilege(r,'babo_internal.official_chat_video_purchase_authorized(uuid,uuid)','EXECUTE')
  or has_function_privilege(r,'babo_internal.official_chat_video_ledger_write_hold()','EXECUTE') then raise exception 'unexpected function grant %',r; end if;
 end loop;
 if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='babo_internal' and c.relname in ('official_chat_video_offers','official_chat_video_confirmations') and c.relrowsecurity and c.relforcerowsecurity)<>2 then raise exception 'RLS not forced'; end if;
 begin
  insert into babo_internal.official_chat_video_offers default values;
  raise exception 'offer write allowed';
 exception when sqlstate '55000' then null; end;
 begin
  insert into babo_internal.official_chat_video_confirmations default values;
  raise exception 'confirmation write allowed';
 exception when sqlstate '55000' then null; end;
 if (select count(*) from pg_constraint where conrelid='babo_internal.official_chat_video_confirmations'::regclass and conname in ('official_video_confirmation_exact_quote','official_video_no_live_authorization','official_chat_video_confirmations_operation_id_key'))<>3 then raise exception 'quote/operation/authorization constraint missing'; end if;
 if exists(select 1 from babo_internal.official_chat_video_offers) or exists(select 1 from babo_internal.official_chat_video_confirmations) then raise exception 'unexpected purchase records'; end if;
 if exists(select 1 from babo_internal.official_chat_release where enabled) or exists(select 1 from babo_internal.official_chat_media_release where enabled) then raise exception 'release unexpectedly open'; end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='babo_chat_media_closed_read' and permissive='RESTRICTIVE') then raise exception 'download hold missing'; end if;
end $$;
select 'PASS' as closed_ledger_checks,
 (select count(*) from babo_internal.official_chat_video_offers) as offers,
 (select count(*) from babo_internal.official_chat_video_confirmations) as confirmations,
 (select count(*) from storage.objects where bucket_id in ('chat-images','chat-videos','chat-audio')) as chat_objects;
