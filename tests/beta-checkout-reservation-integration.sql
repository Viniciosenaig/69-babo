-- Rollback-only QA on isolated beta. No network calls or checkout URLs used.
begin;
do $$begin
 if to_regclass('public.babo_recharge_orders') is not null
 or (select enabled from beta_internal.recharge_lab_release where singleton) is distinct from false
 or exists(select 1 from beta_internal.recharge_lab_orders) or exists(select 1 from beta_internal.recharge_lab_testers)
 or exists(select 1 from beta_internal.recharge_lab_checkouts)
 or (select count(*) from beta_internal.invites where email in ('qa-author@example.test','qa-moderator@example.test') and not active)<>2
 then raise exception 'Unexpected beta fixture state';end if;
 if has_function_privilege('authenticated','beta_internal.recharge_lab_checkout_reserve(uuid,uuid,uuid,int,int,text,boolean)','EXECUTE')
 or has_function_privilege('service_role','beta_internal.recharge_lab_checkout_settle(uuid,text,text,uuid,text,int,int,text,text,boolean)','EXECUTE')
 or has_table_privilege('service_role','beta_internal.recharge_lab_checkouts','INSERT')
 or has_table_privilege('anon','beta_internal.recharge_lab_checkouts','SELECT') then raise exception 'Unexpected access';end if;
end$$;
do $$
declare a uuid;b uuid;sa uuid:=gen_random_uuid();sb uuid:=gen_random_uuid();op uuid:=gen_random_uuid();opb uuid:=gen_random_uuid();oa uuid;ob uuid;ra uuid;rb uuid;x jsonb;
begin
 select id into strict a from auth.users where email='qa-author@example.test';
 select id into strict b from auth.users where email='qa-moderator@example.test';
 insert into auth.sessions(id,user_id,created_at,updated_at) values(sa,a,now(),now()),(sb,b,now(),now());
 update beta_internal.invites set active=true where email in ('qa-author@example.test','qa-moderator@example.test');
 insert into beta_internal.recharge_lab_testers values(a),(b);
 begin perform beta_internal.recharge_lab_checkout_reserve(a,sa,op,100,599,'555555',true);raise exception 'Closed gate accepted';exception when sqlstate '55000' then null;end;
 update beta_internal.recharge_lab_release set enabled=true,collector_id='555555' where singleton;
 begin perform beta_internal.recharge_lab_checkout_reserve(a,sb,op,100,599,'555555',true);raise exception 'Wrong session accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_checkout_reserve(a,sa,op,100,599,'555555',false);raise exception 'No consent accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_checkout_reserve(a,sa,op,100,598,'555555',true);raise exception 'Wrong price accepted';exception when sqlstate '55000' then null;end;
 if exists(select 1 from beta_internal.recharge_lab_orders) then raise exception 'Failed consent/price left order';end if;
 x:=beta_internal.recharge_lab_checkout_reserve(a,sa,op,100,599,'555555',true);
 oa:=(x->>'orderId')::uuid;ra:=(x->>'reservationId')::uuid;
 if x->>'state'<>'reserved' then raise exception 'Reservation failed';end if;
 x:=beta_internal.recharge_lab_checkout_reserve(a,sa,op,100,599,'555555',true);
 if x->>'state'<>'in_progress' or x ? 'reservationId' then raise exception 'Duplicate reservation';end if;
 begin perform beta_internal.recharge_lab_checkout_reserve(b,sb,op,100,599,'555555',true);raise exception 'Cross-user replay accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_checkout_settle(oa,'111111','555555',oa,'BRL',599,0,'approved','accredited',false);raise exception 'Unconfirmed checkout credited';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_checkout_finish(oa,gen_random_uuid(),'555555','555555-fixture-0001');raise exception 'Wrong reservation accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_checkout_finish(oa,ra,'555555','555556-fixture-0001');raise exception 'Wrong seller accepted';exception when sqlstate '55000' then null;end;
 x:=beta_internal.recharge_lab_checkout_finish(oa,ra,'555555','555555-fixture-0001');
 if x->>'state'<>'ready' then raise exception 'Finish failed';end if;
 x:=beta_internal.recharge_lab_checkout_reserve(a,sa,op,100,599,'555555',true);
 if x->>'state'<>'ready' or x->>'preferenceId'<>'555555-fixture-0001' or x ? 'reservationId' then raise exception 'Ready replay failed';end if;
 x:=beta_internal.recharge_lab_checkout_reserve(b,sb,opb,180,864,'555555',true);
 ob:=(x->>'orderId')::uuid;rb:=(x->>'reservationId')::uuid;
 begin perform beta_internal.recharge_lab_checkout_finish(ob,rb,'555555','555555-fixture-0001');raise exception 'Duplicate preference accepted';exception when unique_violation then null;end;
 x:=beta_internal.recharge_lab_checkout_finish(ob,rb,'555555',null);
 if x->>'state'<>'uncertain' or (beta_internal.recharge_lab_checkout_reserve(b,sb,opb,180,864,'555555',true)->>'state')<>'uncertain' then raise exception 'Uncertain checkout retry';end if;
 begin perform beta_internal.recharge_lab_checkout_finish(ob,rb,'555555','555555-fixture-0002');raise exception 'Uncertain result replaced';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_checkout_settle(ob,'222222','555555',ob,'BRL',864,0,'approved','accredited',false);raise exception 'Uncertain checkout credited';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_checkout_settle(oa,'111111','555555',oa,'BRL',599,0,'approved','accredited',true);raise exception 'Live mode accepted';exception when sqlstate '55000' then null;end;
 if beta_internal.recharge_lab_checkout_settle(oa,'111111','555555',oa,'BRL',599,0,'approved','accredited',false) is distinct from oa then raise exception 'Settlement failed';end if;
 if beta_internal.recharge_lab_checkout_settle(oa,'111111','555555',oa,'BRL',599,0,'approved','accredited',false) is distinct from oa then raise exception 'Settlement replay failed';end if;
 update beta_internal.recharge_lab_release set enabled=false where singleton;
 perform beta_internal.recharge_lab_checkout_settle(oa,'111111','555555',oa,'BRL',599,599,'refunded','refunded',false);
 if (select count(*) from beta_internal.recharge_lab_credits)<>1 or (select count(*) from beta_internal.recharge_lab_adverse)<>1 then raise exception 'Reconciliation mismatch';end if;
end$$;
set constraints all immediate;
rollback;
select 'PASS: session/consent/price, one checkout per operation, no blind retry, seller-bound unique preference, test-only atomic credit and refund; all fixtures rolled back' as result;
