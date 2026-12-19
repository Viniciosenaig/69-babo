-- Beta only; synthetic QA identities; transaction rollback.
begin;
do $$declare a uuid;b uuid;d uuid:=gen_random_uuid();credit uuid;small_credit uuid;op uuid:=gen_random_uuid();req uuid;req2 uuid;req3 uuid;r1 uuid:=gen_random_uuid();r2 uuid:=gen_random_uuid();r3 uuid:=gen_random_uuid();t record;
begin
 if to_regclass('public.bab_payouts') is not null or (select enabled from beta_internal.payout_lab_release where singleton) is distinct from false
 or (select enabled from beta_internal.recharge_lab_release where singleton) is distinct from false
 or exists(select 1 from beta_internal.recharge_lab_orders) or exists(select 1 from beta_internal.recharge_lab_credits) or exists(select 1 from beta_internal.recharge_lab_adverse)
 or exists(select 1 from beta_internal.recharge_lab_testers) or exists(select 1 from beta_internal.payout_lab_creators)
 or exists(select 1 from beta_internal.payout_lab_reviewers) or exists(select 1 from beta_internal.payout_lab_earnings)
 or exists(select 1 from beta_internal.payout_lab_requests) or exists(select 1 from beta_internal.payout_lab_audit)
 or (select count(*) from beta_internal.invites where email in ('qa-author@example.test','qa-moderator@example.test') and not active)<>2 then raise exception 'Unexpected beta fixture state';end if;
 if has_table_privilege('authenticated','beta_internal.payout_lab_requests','SELECT') or has_table_privilege('service_role','beta_internal.payout_lab_earnings','INSERT')
 or has_function_privilege('authenticated','beta_internal.payout_lab_request(uuid,bigint,uuid)','EXECUTE')
 or has_function_privilege('service_role','beta_internal.payout_lab_record_paid(uuid,uuid,bigint,text,boolean)','EXECUTE') then raise exception 'Unexpected privileges';end if;
 select id into strict a from auth.users where email='qa-moderator@example.test';
 select id into strict b from auth.users where email='qa-author@example.test';
 update beta_internal.invites set active=true where email in ('qa-author@example.test','qa-moderator@example.test');
 insert into beta_internal.recharge_lab_testers values(a),(b);
 insert into beta_internal.payout_lab_creators values(b,d,true);
 insert into beta_internal.payout_lab_reviewers values(a);
 update beta_internal.recharge_lab_release set enabled=true,collector_id='555555' where singleton;
 small_credit:=beta_internal.recharge_lab_create(a,gen_random_uuid(),100);
 perform beta_internal.recharge_lab_settle(small_credit,'111111','555555',small_credit,'BRL',599,0,'approved','accredited',false);
 credit:=beta_internal.recharge_lab_create(a,gen_random_uuid(),19800);
 perform beta_internal.recharge_lab_settle(credit,'222222','555555',credit,'BRL',89892,0,'approved','accredited',false);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal1')::text,true);
 begin perform beta_internal.payout_lab_record_gift(op,credit,b,18);raise exception 'Closed gate accepted gift';exception when sqlstate '55000' then null;end;
 update beta_internal.payout_lab_release set enabled=true;
 begin perform beta_internal.payout_lab_record_gift(op,small_credit,b,18);raise exception 'Insufficient source accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.payout_lab_record_gift(op,credit,a,18);raise exception 'Self gift accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.payout_lab_record_gift(op,credit,b,999);raise exception 'Invalid gift accepted';exception when sqlstate '55000' then null;end;
 if beta_internal.payout_lab_record_gift(op,credit,b,18) is distinct from op or beta_internal.payout_lab_record_gift(op,credit,b,18) is distinct from op then raise exception 'Gift replay failed';end if;
 begin perform beta_internal.payout_lab_record_gift(op,credit,b,10);raise exception 'Changed gift replay accepted';exception when sqlstate '55000' then null;end;
 for i in 1..23 loop perform beta_internal.payout_lab_record_gift(gen_random_uuid(),credit,b,18);end loop;
 select * into t from beta_internal.payout_lab_balance(b);
 if (t.gross_micros,t.eligible_creator_micros,t.platform_micros,t.available_cents) is distinct from (540000000::numeric,162000000::numeric,378000000::numeric,16200::numeric) then raise exception 'Gift reconciliation failed';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','aal','aal2')::text,true);
 begin perform beta_internal.payout_lab_record_gift(gen_random_uuid(),credit,a,18);raise exception 'Third-party credit accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.payout_lab_request(r1,4999,d);raise exception 'Below first minimum accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.payout_lab_request(r1,5000,gen_random_uuid());raise exception 'Wrong destination accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.payout_lab_request(r1,16201,d);raise exception 'Overspend accepted';exception when sqlstate '55000' then null;end;
 req:=beta_internal.payout_lab_request(r1,5000,d);
 if beta_internal.payout_lab_request(r1,5000,d) is distinct from req then raise exception 'Request replay failed';end if;
 begin perform beta_internal.payout_lab_request(r1,6000,d);raise exception 'Changed amount replay accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.payout_lab_request(gen_random_uuid(),5000,d);raise exception 'Duplicate open reserve accepted';exception when sqlstate '55000' then null;end;
 select * into t from beta_internal.payout_lab_balance(b);
 if (t.reserved_cents,t.paid_cents,t.available_cents) is distinct from (5000::numeric,0::numeric,11200::numeric) then raise exception 'Reserve mismatch';end if;
 begin perform beta_internal.payout_lab_decide(req,'approved');raise exception 'Creator self-approved';exception when sqlstate '55000' then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal1')::text,true);
 begin perform beta_internal.payout_lab_decide(req,'approved');raise exception 'AAL1 approved';exception when sqlstate '55000' then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal2')::text,true);
 begin perform beta_internal.payout_lab_record_paid(req,d,5000,'QA-PAYOUT001',false);raise exception 'Unapproved payout recorded';exception when sqlstate '55000' then null;end;
 if beta_internal.payout_lab_decide(req,'approved') is distinct from req or beta_internal.payout_lab_decide(req,'approved') is distinct from req then raise exception 'Approval replay failed';end if;
 select * into t from beta_internal.payout_lab_balance(b);
 if t.reserved_cents<>5000 or t.paid_cents<>0 then raise exception 'Approval counted as payment';end if;
 begin perform beta_internal.payout_lab_record_paid(req,d,5000,'QA-PAYOUT001',true);raise exception 'Live payout accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.payout_lab_record_paid(req,d,4999,'QA-PAYOUT001',false);raise exception 'Wrong amount accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.payout_lab_record_paid(req,d,5000,'INVALID',false);raise exception 'Missing test evidence accepted';exception when sqlstate '55000' then null;end;
 if beta_internal.payout_lab_record_paid(req,d,5000,'QA-PAYOUT001',false) is distinct from req
 or beta_internal.payout_lab_record_paid(req,d,5000,'QA-PAYOUT001',false) is distinct from req then raise exception 'Settlement replay failed';end if;
 begin perform beta_internal.payout_lab_record_paid(req,d,5000,'QA-PAYOUT002',false);raise exception 'Second settlement reference accepted';exception when sqlstate '55000' then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','aal','aal2')::text,true);
 begin perform beta_internal.payout_lab_request(r2,9999,d);raise exception 'Below later minimum accepted';exception when sqlstate '55000' then null;end;
 req2:=beta_internal.payout_lab_request(r2,10000,d);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal2')::text,true);
 perform beta_internal.payout_lab_decide(req2,'rejected');
 select * into t from beta_internal.payout_lab_balance(b);
 if t.paid_cents<>5000 or t.reserved_cents<>0 or t.available_cents<>11200 then raise exception 'Rejected reservation not released';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated','aal','aal2')::text,true);
 req3:=beta_internal.payout_lab_request(r3,10000,d);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','aal','aal2')::text,true);
 perform beta_internal.payout_lab_decide(req3,'approved');
 begin perform beta_internal.payout_lab_record_paid(req3,d,10000,'QA-PAYOUT001',false);raise exception 'Previously used evidence accepted';exception when sqlstate '55000' then null;end;
 perform beta_internal.recharge_lab_record_adverse(credit,'222222','555555',credit,'BRL',89892,89892,'refunded','refunded',false);
 begin perform beta_internal.payout_lab_record_paid(req3,d,10000,'QA-PAYOUT003',false);raise exception 'Adverse source still allowed payout';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.payout_lab_record_gift(gen_random_uuid(),credit,b,18);raise exception 'Adverse source still allowed gifts';exception when sqlstate '55000' then null;end;
 perform beta_internal.payout_lab_decide(req3,'rejected');
 select * into t from beta_internal.payout_lab_balance(b);
 if (t.eligible_creator_micros,t.held_creator_micros,t.reserved_cents,t.paid_cents,t.available_cents) is distinct from (0::numeric,162000000::numeric,0::numeric,5000::numeric,-5000::numeric) then raise exception 'Adverse history/deficit not reconciled';end if;
 begin update beta_internal.payout_lab_earnings set coins=1 where operation_id=op;raise exception 'Earning record changed';exception when sqlstate '55000' then null;end;
 begin delete from beta_internal.payout_lab_audit where request_id=req;raise exception 'Audit history deleted';exception when sqlstate '55000' then null;end;
 begin
  insert into beta_internal.payout_lab_requests(operation_id,creator_id,destination,amount_cents) values(gen_random_uuid(),b,d,5000);
  set constraints all immediate;
  raise exception 'Reservation without audit accepted';
 exception when sqlstate '55000' then null;end;
 if (select count(*) from beta_internal.payout_lab_earnings)<>24 or (select count(*) from beta_internal.payout_lab_requests)<>3 or (select count(*) from beta_internal.payout_lab_audit)<>8 then raise exception 'Audit or idempotency mismatch';end if;
end$$;
set constraints all immediate;
rollback;
select 'PASS: beta gift spend, 70/30 micro-BRL, first and later minimum, exact reserve, AAL2 reviewer, fake settlement evidence, reject releases, adverse source blocks, historical deficit and immutable audit' as result;
