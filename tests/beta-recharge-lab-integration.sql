-- Run exclusively on isolated beta. Only the two dormant QA identities; rollback all changes.
begin;
do $$begin
 if to_regclass('beta_internal.recharge_lab_release') is null or to_regclass('public.babo_recharge_orders') is not null
 or (select count(*) from beta_internal.invites where email in ('qa-author@example.test','qa-moderator@example.test') and not active)<>2
 or (select count(*) from auth.users where email in ('qa-author@example.test','qa-moderator@example.test') and email_confirmed_at is not null and not is_anonymous)<>2
 or (select enabled from beta_internal.recharge_lab_release where singleton) is distinct from false
 or exists(select 1 from beta_internal.recharge_lab_orders)
 or exists(select 1 from beta_internal.recharge_lab_credits)
 or exists(select 1 from beta_internal.recharge_lab_testers)
 then raise exception 'Unexpected beta fixture state';end if;
 if has_function_privilege('authenticated','beta_internal.recharge_lab_create(uuid,uuid,int)','EXECUTE') or has_function_privilege('service_role','beta_internal.recharge_lab_settle(uuid,text,text,uuid,text,int,int,text,text,boolean)','EXECUTE')
 or has_table_privilege('authenticated','beta_internal.recharge_lab_orders','SELECT') or has_table_privilege('service_role','beta_internal.recharge_lab_credits','INSERT')
 then raise exception 'Unexpected access';end if;
end$$;
-- Inject a failure only for a synthetic ID, in a transaction that will roll back.
create function beta_internal.qa_recharge_lab_failure() returns trigger language plpgsql set search_path='' as $$begin
 if new.payment_id='99999999' then raise exception using errcode='55000',message='Synthetic storage failure';end if;
 return new;end$$;
create trigger zz_qa_recharge_lab_failure before insert on beta_internal.recharge_lab_credits for each row execute function beta_internal.qa_recharge_lab_failure();
do $$
declare a uuid; b uuid; oa uuid; ob uuid; oc uuid; opa uuid:=gen_random_uuid(); opb uuid:=gen_random_uuid(); opc uuid:=gen_random_uuid();
begin
 select id into strict a from auth.users where email='qa-author@example.test';
 select id into strict b from auth.users where email='qa-moderator@example.test';
 update beta_internal.invites set active=true where email in ('qa-author@example.test','qa-moderator@example.test');
 insert into beta_internal.recharge_lab_testers values(a),(b);
 begin perform beta_internal.recharge_lab_create(a,opa,100);raise exception 'Closed gate accepted';exception when sqlstate '55000' then null;end;
 update beta_internal.recharge_lab_release set enabled=true,collector_id='555555' where singleton;
 begin perform beta_internal.recharge_lab_create(gen_random_uuid(),gen_random_uuid(),100);raise exception 'Unauthorized tester accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_create(a,opa,999);raise exception 'Invalid package accepted';exception when sqlstate '55000' then null;end;
 oa:=beta_internal.recharge_lab_create(a,opa,100);
 if beta_internal.recharge_lab_create(a,opa,100) is distinct from oa then raise exception 'Order replay failed';end if;
 begin perform beta_internal.recharge_lab_create(b,opa,100);raise exception 'Cross-user replay accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_create(a,opa,180);raise exception 'Changed package accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_create(a,gen_random_uuid(),100);raise exception 'Concurrent pending first order accepted';exception when sqlstate '55000' then null;end;
 ob:=beta_internal.recharge_lab_create(b,opb,180);
 begin perform beta_internal.recharge_lab_settle(oa,'111111','555555',oa,'BRL',599,0,'approved','accredited',true);raise exception 'Real mode accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_settle(oa,'111111','555556',oa,'BRL',599,0,'approved','accredited',false);raise exception 'Wrong collector accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_settle(oa,'111111','555555',ob,'BRL',599,0,'approved','accredited',false);raise exception 'Wrong reference accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_settle(oa,'111111','555555',oa,'USD',599,0,'approved','accredited',false);raise exception 'Wrong currency accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_settle(oa,'111111','555555',oa,'BRL',598,0,'approved','accredited',false);raise exception 'Wrong price accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_settle(oa,'111111','555555',oa,'BRL',599,0,'pending','pending',false);raise exception 'Pending accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_settle(oa,'111111','555555',oa,'BRL',599,1,'approved','accredited',false);raise exception 'Refunded accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_settle(oa,'99999999','555555',oa,'BRL',599,0,'approved','accredited',false);raise exception 'Injected failure did not reject';exception when sqlstate '55000' then null;end;
 if (select status from beta_internal.recharge_lab_orders where id=oa)<>'pending' or exists(select 1 from beta_internal.recharge_lab_credits) then raise exception 'Partial credit survived failure';end if;
 if beta_internal.recharge_lab_settle(oa,'111111','555555',oa,'BRL',599,0,'approved','accredited',false) is distinct from oa
 or beta_internal.recharge_lab_settle(oa,'111111','555555',oa,'BRL',599,0,'approved','accredited',false) is distinct from oa
 then raise exception 'Settlement replay failed';end if;
 begin perform beta_internal.recharge_lab_settle(ob,'111111','555555',ob,'BRL',864,0,'approved','accredited',false);raise exception 'Same payment credited to second user';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_create(a,gen_random_uuid(),100);raise exception 'First purchase package duplicated';exception when sqlstate '55000' then null;end;
 if beta_internal.recharge_lab_settle(ob,'222222','555555',ob,'BRL',864,0,'approved','accredited',false) is distinct from ob then raise exception 'Second settlement failed';end if;
 oc:=beta_internal.recharge_lab_create(a,opc,605);
 update beta_internal.invites set active=false where email='qa-author@example.test';
 begin perform beta_internal.recharge_lab_settle(oc,'333333','555555',oc,'BRL',2835,0,'approved','accredited',false);raise exception 'Revoked tester settled';exception when sqlstate '55000' then null;end;
 update beta_internal.invites set active=true where email='qa-author@example.test';
 begin
  update beta_internal.recharge_lab_orders set status='approved',approved_at=clock_timestamp() where id=oc;
  set constraints all immediate;
  raise exception 'Approval without credit accepted';
 exception when sqlstate '55000' then null;end;
 if (select count(*) from beta_internal.recharge_lab_credits)<>2
 or (select sum(coins) from beta_internal.recharge_lab_credits where buyer_id=a)<>100
 or (select sum(coins) from beta_internal.recharge_lab_credits where buyer_id=b)<>180
 or (select sum(price_cents) from beta_internal.recharge_lab_credits)<>1463
 or (select count(*) from beta_internal.recharge_lab_orders where status='approved')<>2
 or (select status from beta_internal.recharge_lab_orders where id=oc)<>'pending' then raise exception 'Reconciliation mismatch';end if;
end$$;
set constraints all immediate;
rollback;
select 'PASS: two isolated QA accounts; price, invite allowlist, first package, exact replay, global provider ID, sandbox-only, partial write rollback, credit atomicity and 280 fictional coins reconciled' as result;
