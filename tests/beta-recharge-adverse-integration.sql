-- Isolated beta; all synthetic changes rolled back.
begin;
do $$declare a uuid; b uuid; oa uuid; ob uuid; event_id uuid; final_event uuid; totals record;
begin
 if to_regclass('public.babo_recharge_orders') is not null or (select enabled from beta_internal.recharge_lab_release where singleton) is distinct from false
 or exists(select 1 from beta_internal.recharge_lab_orders) or exists(select 1 from beta_internal.recharge_lab_credits)
 or exists(select 1 from beta_internal.recharge_lab_testers) or exists(select 1 from beta_internal.recharge_lab_adverse)
 or (select count(*) from beta_internal.invites where email in ('qa-author@example.test','qa-moderator@example.test') and not active)<>2 then raise exception 'Unexpected beta state';end if;
 if has_function_privilege('authenticated','beta_internal.recharge_lab_reconciliation(uuid)','EXECUTE') or has_function_privilege('service_role','beta_internal.recharge_lab_record_adverse(uuid,text,text,uuid,text,int,int,text,text,boolean)','EXECUTE') or has_table_privilege('service_role','beta_internal.recharge_lab_adverse','INSERT') then raise exception 'Unexpected privileges';end if;
 select id into strict a from auth.users where email='qa-author@example.test';
 select id into strict b from auth.users where email='qa-moderator@example.test';
 update beta_internal.invites set active=true where email in ('qa-author@example.test','qa-moderator@example.test');
 insert into beta_internal.recharge_lab_testers values(a),(b);
 update beta_internal.recharge_lab_release set enabled=true,collector_id='555555' where singleton;
 oa:=beta_internal.recharge_lab_create(a,gen_random_uuid(),100);
 ob:=beta_internal.recharge_lab_create(b,gen_random_uuid(),180);
 perform beta_internal.recharge_lab_settle(oa,'111111','555555',oa,'BRL',599,0,'approved','accredited',false);
 perform beta_internal.recharge_lab_settle(ob,'222222','555555',ob,'BRL',864,0,'approved','accredited',false);
 update beta_internal.recharge_lab_release set enabled=false where singleton;
 update beta_internal.invites set active=false where email='qa-author@example.test';
 -- Disputes/estornos still registered when settlement gate closes or tester revoked.
 begin perform beta_internal.recharge_lab_record_adverse(oa,'222222','555555',oa,'BRL',599,1,'approved','partially_refunded',false);raise exception 'Wrong payment accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_record_adverse(oa,'111111','555555',oa,'BRL',599,599,'refunded','refunded',true);raise exception 'Live refund accepted';exception when sqlstate '55000' then null;end;
 begin perform beta_internal.recharge_lab_record_adverse(oa,'111111','555555',oa,'BRL',599,598,'refunded','refunded',false);raise exception 'Inexact full refund accepted';exception when sqlstate '55000' then null;end;
 event_id:=beta_internal.recharge_lab_record_adverse(oa,'111111','555555',oa,'BRL',599,100,'approved','partially_refunded',false);
 if beta_internal.recharge_lab_record_adverse(oa,'111111','555555',oa,'BRL',599,100,'approved','partially_refunded',false) is distinct from event_id then raise exception 'Adverse replay failed';end if;
 select * into totals from beta_internal.recharge_lab_reconciliation(a);
 if (totals.credited_coins,totals.reversed_coins,totals.held_coins,totals.unheld_coins) is distinct from (100::bigint,0::bigint,100::bigint,0::bigint) then raise exception 'Partial hold mismatch';end if;
 select * into totals from beta_internal.recharge_lab_reconciliation(b);
 if totals.unheld_coins<>180 then raise exception 'Cross-buyer freeze';end if;
 final_event:=beta_internal.recharge_lab_record_adverse(oa,'111111','555555',oa,'BRL',599,599,'refunded','refunded',false);
 if beta_internal.recharge_lab_record_adverse(oa,'111111','555555',oa,'BRL',599,599,'refunded','refunded',false) is distinct from final_event then raise exception 'Full refund replay failed';end if;
 perform beta_internal.recharge_lab_record_adverse(oa,'111111','555555',oa,'BRL',599,100,'approved','partially_refunded',false);
 select * into totals from beta_internal.recharge_lab_reconciliation(a);
 if (totals.credited_coins,totals.reversed_coins,totals.held_coins,totals.unheld_coins) is distinct from (100::bigint,100::bigint,0::bigint,0::bigint) then raise exception 'Reversal mismatch';end if;
 perform beta_internal.recharge_lab_record_adverse(ob,'222222','555555',ob,'BRL',864,0,'in_mediation','pending',false);
 perform beta_internal.recharge_lab_record_adverse(ob,'222222','555555',ob,'BRL',864,0,'charged_back','charged_back',false);
 select * into totals from beta_internal.recharge_lab_reconciliation(b);
 if (totals.credited_coins,totals.reversed_coins,totals.held_coins,totals.unheld_coins) is distinct from (180::bigint,0::bigint,180::bigint,0::bigint) then raise exception 'Dispute hold mismatch';end if;
 begin update beta_internal.recharge_lab_adverse set refunded_cents=0 where id=final_event;raise exception 'Adverse record changed';exception when sqlstate '55000' then null;end;
 if (select count(*) from beta_internal.recharge_lab_adverse)<>4 or (select count(*) from beta_internal.recharge_lab_credits)<>2 then raise exception 'Event duplication or credit deletion';end if;
end$$;
set constraints all immediate;
rollback;
select 'PASS: partial hold, full reversal, duplicate and late events, dispute/chargeback, account separation, closed/new-payment gate and immutable credit history' as result;
