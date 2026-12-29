begin;
do $$declare a uuid;b uuid;sa uuid:=gen_random_uuid();sb uuid:=gen_random_uuid();f record;begin
 if to_regclass('public.babo_recharge_orders') is not null or exists(select 1 from beta_internal.recharge_lab_orders)
 or exists(select 1 from beta_internal.recharge_lab_notifications) or exists(select 1 from beta_internal.recharge_lab_testers)
 or (select enabled from beta_internal.recharge_lab_release where singleton) is distinct from false
 or (select count(*) from beta_internal.invites where email in ('qa-author@example.test','qa-moderator@example.test') and not active)<>2 then raise exception 'Unexpected beta state';end if;
 for f in select p.oid,p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='public' and p.proname like 'babo_beta_recharge_%') or (n.nspname='beta_internal' and p.proname like 'recharge_transport_%') loop
 -- The client status RPC is intentionally authenticated-only; every other transport RPC remains service-role-only.
 if f.oid='public.babo_beta_recharge_status()'::regprocedure::oid then
  if has_function_privilege('anon',f.oid,'EXECUTE') or not has_function_privilege('authenticated',f.oid,'EXECUTE') or has_function_privilege('service_role',f.oid,'EXECUTE') then raise exception 'Wrong client status permission %',f.sig;end if;
 elsif has_function_privilege('anon',f.oid,'EXECUTE') or has_function_privilege('authenticated',f.oid,'EXECUTE') or not has_function_privilege('service_role',f.oid,'EXECUTE') then raise exception 'Wrong transport permission %',f.sig;end if;
 end loop;
 if has_table_privilege('service_role','beta_internal.recharge_lab_notifications','INSERT') or has_table_privilege('service_role','beta_internal.recharge_lab_credits','SELECT') then raise exception 'Unexpected direct table access';end if;
 select id into strict a from auth.users where email='qa-author@example.test';
 select id into strict b from auth.users where email='qa-moderator@example.test';
 insert into auth.sessions(id,user_id,created_at,updated_at) values(sa,a,now(),now()),(sb,b,now(),now());
 update beta_internal.invites set active=true where email in ('qa-author@example.test','qa-moderator@example.test');
 insert into beta_internal.recharge_lab_testers values(a),(b);
 perform set_config('babo.qa_a',a::text,true); perform set_config('babo.qa_b',b::text,true);
 perform set_config('babo.qa_sa',sa::text,true); perform set_config('babo.qa_sb',sb::text,true);
end$$;
set local role service_role;
do $$begin
 perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
 begin perform public.babo_beta_recharge_preflight(current_setting('babo.qa_a')::uuid,current_setting('babo.qa_sa')::uuid,'555555');raise exception 'Wrong role accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 if public.babo_beta_recharge_preflight(current_setting('babo.qa_a')::uuid,current_setting('babo.qa_sa')::uuid,'555555') then raise exception 'Closed gate bypassed';end if;
end$$;
reset role;
update beta_internal.recharge_lab_release set enabled=true,collector_id='555555' where singleton;
set local role service_role;
do $$
declare a uuid:=current_setting('babo.qa_a')::uuid;b uuid:=current_setting('babo.qa_b')::uuid;sa uuid:=current_setting('babo.qa_sa')::uuid;sb uuid:=current_setting('babo.qa_sb')::uuid;oa uuid;ob uuid;x jsonb;
begin
 if not public.babo_beta_recharge_preflight(a,sa,'555555') or public.babo_beta_recharge_preflight(a,sb,'555555') or public.babo_beta_recharge_preflight(a,sa,'555556') then raise exception 'Preflight failed';end if;
 x:=public.babo_beta_recharge_reserve(a,sa,gen_random_uuid(),100,599,'555555',true);oa:=(x->>'orderId')::uuid;
 perform public.babo_beta_recharge_finish(oa,(x->>'reservationId')::uuid,'555555','555555-transport-001');
 x:=public.babo_beta_recharge_reserve(b,sb,gen_random_uuid(),180,864,'555555',true);ob:=(x->>'orderId')::uuid;
 perform public.babo_beta_recharge_finish(ob,(x->>'reservationId')::uuid,'555555','555555-transport-002');
 perform set_config('babo.qa_oa',oa::text,true);perform set_config('babo.qa_ob',ob::text,true);
 if public.babo_beta_recharge_receive(oa,'111111','555556','BRL',599,0,'approved','accredited',false)<>'unmatched' then raise exception 'Wrong collector accepted';end if;
 begin perform public.babo_beta_recharge_receive(oa,'111111','555555','BRL',599,0,'approved','accredited',true);raise exception 'Real payment accepted';exception when sqlstate '55000' then null;end;
 if public.babo_beta_recharge_receive(oa,'111111','555555','BRL',599,0,'pending','pending_waiting_payment',false)<>'not_approved' then raise exception 'Pending credited';end if;
 if public.babo_beta_recharge_receive(oa,'111111','555555','BRL',599,0,'approved','accredited',false)<>'credited' or public.babo_beta_recharge_receive(oa,'111111','555555','BRL',599,0,'approved','accredited',false)<>'credited' then raise exception 'Approval/replay failed';end if;
 if public.babo_beta_recharge_receive(oa,'222222','555555','BRL',599,0,'approved','accredited',false)<>'review' then raise exception 'Second payment not held';end if;
 if public.babo_beta_recharge_receive(ob,'333333','555555','BRL',864,864,'refunded','refunded',false)<>'review' then raise exception 'Adverse before credit not held';end if;
 if public.babo_beta_recharge_receive(ob,'333333','555555','BRL',864,0,'approved','accredited',false)<>'review' then raise exception 'Late approval after refund credited';end if;
end$$;
reset role;
update beta_internal.recharge_lab_release set enabled=false where singleton;
set local role service_role;
do $$begin
 if public.babo_beta_recharge_receive(current_setting('babo.qa_oa')::uuid,'111111','555555','BRL',599,599,'refunded','refunded',false)<>'adverse' then raise exception 'Refund blocked by closure';end if;
end$$;
reset role;
do $$begin
 if (select count(*) from beta_internal.recharge_lab_credits)<>1
 or (select count(*) from beta_internal.recharge_lab_adverse)<>1
 or (select count(*) from beta_internal.recharge_lab_notifications)<>6
 or (select count(*) from beta_internal.recharge_lab_notifications where outcome='review')<>3
 then raise exception 'Unexpected ledger counts';end if;
 begin update beta_internal.recharge_lab_notifications set outcome='credited' where outcome='review';raise exception 'Audit mutable';exception when sqlstate '55000' then null;end;
end$$;
set constraints all immediate;
rollback;
select 'PASS: service-role-only transport, closed/revoked session gate, pending/approval duplicate, duplicate payment held, out-of-order refund held, adverse after closure, immutable notifications, rollback' as result;
