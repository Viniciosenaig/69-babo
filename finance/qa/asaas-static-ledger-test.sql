-- Run after candidate in the same transaction. All test identifiers are fabricated.
insert into beta_internal.asaas_static_orders_v2(reference,user_ref,qr_id,price_cents,test_coins,issued_at,expires_at)
values ('qa_static_one','qa_user_one','qa_qr_001',100,10,now(),now()+interval '15 min'),
       ('qa_static_two','qa_user_two','qa_qr_002',100,10,now(),now()+interval '15 min'),
       ('qa_static_exp','qa_user_one','qa_qr_003',100,10,now()-interval '16 min',now()-interval '1 min'),
       ('qa_static_four','qa_user_two','qa_qr_004',100,10,now(),now()+interval '15 min');
do $$
declare n integer;
begin
 if beta_internal.asaas_static_settle_v2('qa_static_one','qa_qr_001','pay_qa_001','statement_001',100,'PENDING','PIX','PAYMENT_RECEIVED',now()) <> 'not_verified' then raise exception 'pending bypass'; end if;
 if beta_internal.asaas_static_settle_v2('qa_static_one','qa_qr_001','pay_qa_001','statement_001',200,'RECEIVED','PIX','PAYMENT_RECEIVED',now()) <> 'not_verified' then raise exception 'amount bypass'; end if;
 if beta_internal.asaas_static_settle_v2('qa_static_one','qa_qr_002','pay_qa_001','statement_001',100,'RECEIVED','PIX','PAYMENT_RECEIVED',now()) <> 'not_verified' then raise exception 'QR bypass'; end if;
 if beta_internal.asaas_static_settle_v2('qa_static_one','qa_qr_001','pay_qa_001','statement_001',100,'RECEIVED','PIX','PAYMENT_REFUNDED',now()) <> 'not_verified' then raise exception 'statement bypass'; end if;
 if beta_internal.asaas_static_settle_v2('qa_static_exp','qa_qr_003','pay_qa_003','statement_003',100,'RECEIVED','PIX','PAYMENT_RECEIVED',now()) <> 'not_verified' then raise exception 'late bypass'; end if;
 if beta_internal.asaas_static_settle_v2('qa_static_one','qa_qr_001','pay_qa_001','statement_001',100,'RECEIVED','PIX','PAYMENT_RECEIVED',now()-interval '1 sec') <> 'not_verified' then raise exception 'before issuance bypass'; end if;
 if beta_internal.asaas_static_settle_v2('qa_static_one','qa_qr_001','pay_qa_001','statement_001',100,'RECEIVED','PIX','PAYMENT_RECEIVED',now()) <> 'credited' then raise exception 'first credit failed'; end if;
 for i in 1..8 loop
 if beta_internal.asaas_static_settle_v2('qa_static_one','qa_qr_001','pay_qa_001','statement_001',100,'RECEIVED','PIX','PAYMENT_RECEIVED',now()) <> 'already_credited' then raise exception 'replay failed'; end if;
 end loop;
 if beta_internal.asaas_static_settle_v2('qa_static_two','qa_qr_002','pay_qa_001','statement_002',100,'RECEIVED','PIX','PAYMENT_RECEIVED',now()) <> 'review' then raise exception 'payment reuse bypass'; end if;
 if beta_internal.asaas_static_settle_v2('qa_static_four','qa_qr_004','pay_qa_004','statement_001',100,'RECEIVED','PIX','PAYMENT_RECEIVED',now()) <> 'review' then raise exception 'statement reuse bypass'; end if;
 select count(*) into n from beta_internal.asaas_static_credits_v2;
 if n<>1 then raise exception 'duplicate credit'; end if;
 if (select sum(test_coins) from beta_internal.asaas_static_credits_v2)<>10 then raise exception 'wrong balance'; end if;
 if has_function_privilege('anon','beta_internal.asaas_static_settle_v2(text,text,text,text,integer,text,text,text,timestamptz)','execute') or has_function_privilege('authenticated','beta_internal.asaas_static_settle_v2(text,text,text,text,integer,text,text,text,timestamptz)','execute') then raise exception 'public execution'; end if;
end $$;
select 'PASS: isolated SQL credit, 8 replays, wrong amount, status, QR, statement, expiry, before issuance, payment/statement reuse, private permissions' as result;
