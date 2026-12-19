-- Read-only verification of the deployed closed test feature.
select
 (public.beta_live_gift_lab('ready')->>'ready'='false') as release_denied,
 not exists(select 1 from beta_internal.live_gift_lab_testers) as no_testers,
 not exists(select 1 from beta_internal.live_gift_lab_rooms) as no_rooms,
 not exists(select 1 from beta_internal.live_gift_lab_events) as no_events,
 (select count(*)=4 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='beta_internal' and c.relname in ('live_gift_lab_release','live_gift_lab_testers','live_gift_lab_rooms','live_gift_lab_events')
  and c.relrowsecurity and c.relforcerowsecurity) as forced_rls,
 not has_function_privilege('anon','public.beta_live_gift_lab(text,uuid,text,integer,uuid)','EXECUTE') as anon_denied,
 not has_table_privilege('authenticated','beta_internal.live_gift_lab_events','SELECT') as table_denied;
