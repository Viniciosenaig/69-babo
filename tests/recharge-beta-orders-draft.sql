-- Run after server/recharge-beta-orders-draft.sql in the SAME rollback transaction.
-- Synthetic identities and amounts, no external auth/email calls or provider calls.
do $$
declare
 buyer1 uuid:=gen_random_uuid(); buyer2 uuid:=gen_random_uuid();
 session1 uuid:=gen_random_uuid(); session2 uuid:=gen_random_uuid(); op1 uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid();
 order1 uuid; order2 uuid; res1 uuid; res2 uuid; x jsonb; at1 timestamptz; at2 timestamptz;
 seller text:='12345'; app text:='98765';
 pr1 text:='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9'; pr2 text:='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP8';
 pay1 text:='PAY01M4V4XX5CXZ6KF1P3DEMX83VY';
 begin
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 -- No anonymous or ordinary-user execution; service role may use wrappers only.
 if has_function_privilege('anon','public.babo_beta_orders_reserve(uuid,uuid,uuid,integer,integer,text,text,boolean)','EXECUTE') or
 has_function_privilege('authenticated','public.babo_beta_orders_receive(uuid,text,text,text,text,integer,integer,timestamptz,text,text,text)','EXECUTE') or
 not has_function_privilege('service_role','public.babo_beta_orders_finish(uuid,uuid,text,text,text)','EXECUTE')
 then raise exception 'RPC ACL assertion';end if;
 if exists(select 1 from pg_class where oid='beta_internal.recharge_orders_observations'::regclass and not (relrowsecurity and relforcerowsecurity)) then raise exception 'RLS assertion';end if;
 perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
 begin
  perform beta_internal.recharge_orders_context(pr1,seller,app);
  raise exception 'nonservice role accepted';
 exception when sqlstate '42501' then null;end;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 insert into beta_internal.invites(email) values('synthetic-orders-a@example.invalid'),('synthetic-orders-b@example.invalid');
 insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data,is_anonymous) values
  (buyer1,'synthetic-orders-a@example.invalid',clock_timestamp(),'{"beta_age_confirmed":true,"beta_terms_version":"1"}',false),
  (buyer2,'synthetic-orders-b@example.invalid',clock_timestamp(),'{"beta_age_confirmed":true,"beta_terms_version":"1"}',false);
 insert into auth.sessions(id,user_id,not_after) values(session1,buyer1,now()+interval '1 hour'),(session2,buyer2,now()+interval '1 hour');
 insert into beta_internal.recharge_lab_testers(user_id) values(buyer1),(buyer2);
 begin
  perform public.babo_beta_orders_reserve(buyer1,session1,op1,100,599,seller,app,true);
  raise exception 'closed gate accepted';
 exception when sqlstate '55000' then null;end;
 -- Temporarily open synthetic gate only in rollback transaction.
 update beta_internal.recharge_lab_release set enabled=true,collector_id=seller,orders_application_id=app where singleton;
 if public.babo_beta_recharge_preflight(buyer1,session1,seller) then raise exception 'legacy preflight enabled';end if;
 begin
  perform public.babo_beta_orders_reserve(buyer1,session2,op1,100,599,seller,app,true);
  raise exception 'wrong session accepted';
 exception when sqlstate '55000' then null;end;
 begin
  perform public.babo_beta_orders_reserve(buyer1,session1,op1,100,1,seller,app,true);
  raise exception 'wrong price accepted';
 exception when sqlstate '55000' then null;end;
 x:=public.babo_beta_orders_reserve(buyer1,session1,op1,100,599,seller,app,true);
 if x->>'state' is distinct from 'reserved' then raise exception 'reservation failed';end if;
 order1:=(x->>'orderId')::uuid;res1:=(x->>'reservationId')::uuid;
 if (public.babo_beta_orders_reserve(buyer1,session1,op1,100,599,seller,app,true)->>'state') is distinct from 'in_progress'
 then raise exception 'repeat reserve';end if;
 begin
  perform public.babo_beta_orders_finish(order1,res1,seller,app,replace(pr1,'ORDTST','ORD'));
  raise exception 'production ID accepted';
 exception when sqlstate '55000' then null;end;
 begin
  perform public.babo_beta_orders_finish(order1,res1,seller,'76543',pr1);
  raise exception 'wrong app accepted';
 exception when sqlstate '55000' then null;end;
 if (public.babo_beta_orders_finish(order1,res1,seller,app,pr1)->>'state') is distinct from 'ready' then raise exception 'finish failed';end if;
 if (public.babo_beta_orders_context(pr1,seller,app)->>'externalReference')::uuid is distinct from order1 then raise exception 'context failed';end if;
 if public.babo_beta_orders_context(pr1,'44444',app) is not null then raise exception 'context mismatch';end if;
 if (public.babo_beta_orders_reserve(buyer1,session1,op1,100,599,seller,app,true)->>'providerOrderId') is distinct from pr1
 then raise exception 'ready retry lost binding';end if;
 at1:=clock_timestamp();
 if public.babo_beta_orders_receive(order1,pr2,seller,app,pay1,599,599,at1,'processed','accredited','credit_candidate') is distinct from 'unmatched' then raise exception 'wrong order binding';end if;
 begin
  perform public.babo_beta_orders_receive(order1,pr1,seller,app,pay1,598,598,at1,'processed','accredited','credit_candidate');
  raise exception 'wrong price credited';
 exception when sqlstate '55000' then null;end;
 if public.babo_beta_orders_receive(order1,pr1,seller,app,null,599,0,at1,'created','created','pending') is distinct from 'pending' then raise exception 'pending check';end if;
 if exists(select 1 from beta_internal.recharge_lab_credits where order_id=order1) then raise exception 'pending credited';end if;
 at2:=at1+interval '1 millisecond';
 if public.babo_beta_orders_receive(order1,pr1,seller,app,pay1,599,599,at2,'processed','accredited','credit_candidate') is distinct from 'credited' then raise exception 'credit failed';end if;
 if public.babo_beta_orders_receive(order1,pr1,seller,app,pay1,599,599,at2,'processed','accredited','credit_candidate') is distinct from 'duplicate' then raise exception 'duplicate not detected';end if;
 if (select count(*) from beta_internal.recharge_lab_credits where order_id=order1) is distinct from 1 then raise exception 'duplicate credit';end if;
 -- Old payment event cannot unwind or create credit on a new Orders checkout.
 begin
  perform beta_internal.recharge_lab_checkout_settle(order1,'123456',seller,order1,'BRL',599,0,'approved','accredited',false);
  raise exception 'legacy event credited Orders';
 exception when sqlstate '55000' then null;end;
 if public.babo_beta_orders_receive(order1,pr1,seller,app,null,599,0,at1-interval '1 microsecond','processing','in_process','pending') is distinct from 'stale' then raise exception 'stale event not detected';end if;
 if public.babo_beta_orders_receive(order1,pr1,seller,app,null,599,0,at2+interval '1 millisecond','refunded','refunded','review') is distinct from 'review'
 then raise exception 'refund not held';end if;
 if (select held_coins from beta_internal.recharge_lab_reconciliation(buyer1)) is distinct from 100 or (select unheld_coins from beta_internal.recharge_lab_reconciliation(buyer1)) is distinct from 0 then raise exception 'held balance wrong';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',buyer1,'session_id',session1)::text,true);
 x:=public.babo_beta_recharge_status();
 if x->'history'->0->>'state' is distinct from 'held' or x->'history'->0->>'needsReview' is distinct from 'true' or x::text like '%'||pr1||'%'
 then raise exception 'client status does not report safe hold';end if;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 x:=public.babo_beta_orders_reserve(buyer2,session2,op2,100,599,seller,app,true);order2:=(x->>'orderId')::uuid;res2:=(x->>'reservationId')::uuid;
 perform public.babo_beta_orders_finish(order2,res2,seller,app,pr2);
 if public.babo_beta_orders_receive(order2,pr2,seller,app,pay1,599,599,clock_timestamp(),'processed','accredited','credit_candidate') is distinct from 'review' then raise exception 'payment reused';end if;
 if exists(select 1 from beta_internal.recharge_lab_credits where order_id=order2) then raise exception 'credit reused';end if;
 update beta_internal.recharge_lab_release set enabled=false where singleton;
 if (select enabled from beta_internal.recharge_lab_release where singleton) then raise exception 'gate not closed';end if;
 set constraints all immediate;
 raise notice 'Orders Beta draft: all transactional assertions passed';
end $$;
