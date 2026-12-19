do $$
declare r text; debits bigint; receipts bigint;
begin
 select count(*) into debits from public.babo_coin_debits;
 select count(*) into receipts from public.babo_gift_receipts;
 foreach r in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(r,'babo_internal.official_chat_video_send_gift(uuid,integer,integer,uuid)','EXECUTE') then raise exception 'unexpected function grant %',r; end if;
 end loop;
 begin perform babo_internal.official_chat_video_send_gift(gen_random_uuid(),10,100,gen_random_uuid()); raise exception 'closed transaction allowed'; exception when sqlstate '55000' then null; end;
 begin perform babo_internal.official_chat_video_send_gift(null,null,null,null); raise exception 'null transaction allowed'; exception when sqlstate '55000' then null; end;
 if (select count(*) from public.babo_coin_debits)<>debits or (select count(*) from public.babo_gift_receipts)<>receipts then raise exception 'wallet changed'; end if;
 if exists(select 1 from babo_internal.official_chat_video_confirmations) then raise exception 'unexpected confirmation'; end if;
 if (select count(*) from pg_trigger where tgrelid='babo_internal.official_chat_video_confirmations'::regclass and tgname='official_video_confirmations_write_hold' and tgenabled in ('O','A'))<>1 then raise exception 'write hold missing'; end if;
 if babo_internal.official_chat_video_purchase_authorized(gen_random_uuid(),gen_random_uuid()) is distinct from false then raise exception 'authorization open'; end if;
 if exists(select 1 from babo_internal.official_chat_release where enabled) or exists(select 1 from babo_internal.official_chat_media_release where enabled) then raise exception 'release open'; end if;
end $$;
select 'PASS' as closed_atomic_transaction_check;
