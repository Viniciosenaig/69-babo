begin;
do $$declare a uuid;b uuid;sa uuid:=gen_random_uuid();sb uuid:=gen_random_uuid();x jsonb;oa uuid;ob uuid;
begin
 if to_regclass('public.babo_recharge_orders') is not null or exists(select 1 from beta_internal.recharge_lab_orders)
 or exists(select 1 from beta_internal.recharge_lab_notifications) or exists(select 1 from beta_internal.recharge_lab_testers)
 or (select enabled from beta_internal.recharge_lab_release where singleton) is distinct from false
 or (select count(*) from beta_internal.invites where email in ('qa-author@example.test','qa-moderator@example.test') and not active)<>2
 then raise exception 'Unexpected beta state';end if;
 if has_function_privilege('anon','public.babo_beta_recharge_status()','EXECUTE')
 or has_function_privilege('service_role','public.babo_beta_recharge_status()','EXECUTE')
 or not has_function_privilege('authenticated','public.babo_beta_recharge_status()','EXECUTE')
 or has_table_privilege('authenticated','beta_internal.recharge_lab_orders','SELECT')
 or has_table_privilege('authenticated','beta_internal.recharge_lab_notifications','SELECT')
 or has_function_privilege('authenticated','public.babo_beta_recharge_receive(uuid,text,text,text,int,int,text,text,boolean)','EXECUTE')
 then raise exception 'Unexpected access';end if;
 select id into strict a from auth.users where email='qa-author@example.test';
 select id into strict b from auth.users where email='qa-moderator@example.test';
 insert into auth.sessions(id,user_id,created_at,updated_at) values(sa,a,now(),now()),(sb,b,now(),now());
 update beta_internal.invites set active=true where email in ('qa-author@example.test','qa-moderator@example.test');
 insert into beta_internal.recharge_lab_testers values(a),(b);
 update beta_internal.recharge_lab_release set enabled=true,collector_id='555555' where singleton;
 x:=beta_internal.recharge_lab_checkout_reserve(a,sa,gen_random_uuid(),100,599,'555555',true);
 oa:=(x->>'orderId')::uuid;perform beta_internal.recharge_lab_checkout_finish(oa,(x->>'reservationId')::uuid,'555555','555555-status-001');
 perform beta_internal.recharge_lab_checkout_settle(oa,'111111','555555',oa,'BRL',599,0,'approved','accredited',false);
 x:=beta_internal.recharge_lab_checkout_reserve(b,sb,gen_random_uuid(),180,864,'555555',true);
 ob:=(x->>'orderId')::uuid;perform beta_internal.recharge_lab_checkout_finish(ob,(x->>'reservationId')::uuid,'555555','555555-status-002');
 perform set_config('babo.qa_a',a::text,true);perform set_config('babo.qa_b',b::text,true);perform set_config('babo.qa_sa',sa::text,true);perform set_config('babo.qa_sb',sb::text,true);
 perform set_config('babo.qa_oa',oa::text,true);perform set_config('babo.qa_ob',ob::text,true);
end$$;
set local role authenticated;
do $$declare result jsonb; a text:=current_setting('babo.qa_a');b text:=current_setting('babo.qa_b');sa text:=current_setting('babo.qa_sa');sb text:=current_setting('babo.qa_sb');
begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',sb)::text,true);
 begin perform public.babo_beta_recharge_status();raise exception 'Wrong session accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',sa)::text,true);
 result:=public.babo_beta_recharge_status();
 if result->>'mode'<>'sandbox' or result->>'enabled'<>'true' or result->'pending'<>'null'::jsonb
 or result->'totals'->>'credited'<>'100' or jsonb_array_length(result->'history')<>1
 or result->'history'->0->>'orderId'<>current_setting('babo.qa_oa')
 or result->'packages'->0->>'available'<>'false'
 or result::text like '%'||current_setting('babo.qa_ob')||'%' or result::text like '%555555-status%' or result::text like '%111111%'
 then raise exception 'Bad account A status';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',b,'session_id',sb)::text,true);
 result:=public.babo_beta_recharge_status();
 if result->'pending'->>'state'<>'ready' or result->'pending'->>'orderId'<>current_setting('babo.qa_ob') or result->'totals'->>'credited'<>'0'
 or result->'packages'->0->>'available'<>'true' or result::text like '%'||current_setting('babo.qa_oa')||'%'
 then raise exception 'Bad account B status';end if;
end$$;
reset role;
-- A verified provider snapshot, inserted only in this rollback fixture.
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select beta_internal.recharge_transport_receive(current_setting('babo.qa_ob')::uuid,'222222','555555','BRL',864,0,'pending','pending_waiting_payment',false);
select beta_internal.recharge_transport_receive(current_setting('babo.qa_oa')::uuid,'111111','555555','BRL',599,599,'refunded','refunded',false);
update beta_internal.recharge_lab_release set enabled=false where singleton;
delete from beta_internal.recharge_lab_testers where user_id=current_setting('babo.qa_b')::uuid;
set local role authenticated;
do $$declare result jsonb;begin
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('babo.qa_b'),'session_id',current_setting('babo.qa_sb'))::text,true);
 result:=public.babo_beta_recharge_status();
 if result->>'eligible'<>'false' or result->>'enabled'<>'false' or result->'pending'->>'state'<>'payment_pending' then raise exception 'Closed/revoked status wrong';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('babo.qa_a'),'session_id',current_setting('babo.qa_sa'))::text,true);
 result:=public.babo_beta_recharge_status();
 if result->'history'->0->>'state'<>'reversed' or result->'totals'->>'reversed'<>'100' or result->>'enabled'<>'false' then raise exception 'Refund status wrong';end if;
end$$;
reset role;
update beta_internal.invites set active=false where email='qa-author@example.test';
set local role authenticated;
do $$begin
 begin perform public.babo_beta_recharge_status();raise exception 'Revoked invite accepted';exception when insufficient_privilege then null;end;
end$$;
reset role;
set constraints all immediate;
rollback;
select 'PASS: own-session read only, cross-account isolation, first purchase, checkout pending, refund and closure, revoked access, all QA rolled back' as result;
