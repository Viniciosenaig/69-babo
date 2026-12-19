-- Read-only test of negative calls and the unchanged empty held ledgers.
begin read only;
do $$begin
 if babo_internal.official_live_gift_atomic_enabled() then raise exception 'unexpected atomic release';end if;
 begin
  perform babo_internal.official_live_gift_send(gen_random_uuid(),1,10,100,gen_random_uuid());
  raise exception 'LIVE gift unexpectedly authorized';
 exception when sqlstate '55000' then null;end;
 begin
  perform babo_internal.official_live_gift_send(null,null,null,null,null);
  raise exception 'null request authorized';
 exception when sqlstate '55000' then null;end;
end$$;
select
 not babo_internal.official_live_gift_atomic_enabled() as atomic_closed,
 (select not enabled from babo_internal.official_live_gift_release where singleton) release_closed,
 not babo_internal.official_live_gift_transport_authorized(gen_random_uuid(),gen_random_uuid(),gen_random_uuid()) transport_closed,
 babo_internal.official_live_gift_receipt_match(gen_random_uuid(),1,10,100,gen_random_uuid()) is null no_receipt,
 (select count(*)=0 from babo_internal.official_live_gift_allocations) no_live_attributions,
 (select count(*)=0 from public.babo_coin_debits) no_debits,
 (select count(*)=0 from public.babo_gift_receipts) no_gift_receipts,
 (select count(*)=0 from babo_internal.official_chat_video_confirmations where gift_receipt_debit_id is not null) no_media_receipts,
 (select creator_share=30 and platform_commission=70 from public.bab_finance_settings where id) split_unchanged,
 exists(select 1 from pg_trigger where tgrelid='babo_internal.official_live_gift_allocations'::regclass and tgname='official_live_gift_allocations_write_hold' and tgenabled<>'D') live_write_hold,
 exists(select 1 from pg_trigger where tgrelid='babo_internal.official_chat_video_confirmations'::regclass and tgname='official_video_confirmations_write_hold' and tgenabled<>'D') media_write_hold,
 exists(select 1 from pg_trigger where tgrelid='babo_internal.official_live_gift_allocations'::regclass and tgname='zz_official_live_gift_allocation_guard' and tgenabled<>'D') live_exclusion_guard,
 exists(select 1 from pg_trigger where tgrelid='babo_internal.official_chat_video_confirmations'::regclass and tgname='zz_official_media_gift_live_exclusion_guard' and tgenabled<>'D') media_exclusion_guard,
 exists(select 1 from pg_trigger where tgrelid='public.babo_coin_debits'::regclass and tgname='guard_coin_debit' and tgenabled<>'D') debit_guard,
 exists(select 1 from pg_trigger where tgrelid='public.babo_coin_debits'::regclass and tgname='babo_require_gift_receipt' and tgenabled<>'D') receipt_required,
 not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join (values ('anon'),('authenticated'),('service_role')) r(role_name)
 where n.nspname='babo_internal' and p.proname in ('official_live_gift_atomic_enabled','official_live_gift_allocation_guard','official_media_gift_live_exclusion_guard','official_live_gift_receipt_match','official_live_gift_send')
 and has_function_privilege(r.role_name,p.oid,'execute')) no_api_execute,
 not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('official_live_gift_send','official_live_gift_receipt_match')) no_public_rpc;
rollback;
