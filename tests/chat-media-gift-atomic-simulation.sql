-- Disposable transaction rehearsal ONLY; all relations/functions are temporary and rolled back.
-- No production records, credentials, wallets, transfers, media or release flags are touched.
begin;
create temporary table qa_wallet (buyer text primary key, coins integer not null check(coins>=0)) on commit drop;
create temporary table qa_offer (id text primary key, buyer text not null, seller text not null, media text not null, gift integer not null, coins integer not null check(coins>0), eligible boolean not null) on commit drop;
create temporary table qa_debit (operation text primary key, buyer text not null, offer_id text not null, gift integer not null, coins integer not null) on commit drop;
create temporary table qa_receipt (operation text primary key references qa_debit(operation), seller text not null, coins integer not null) on commit drop;
create temporary table qa_unlock (buyer text not null, media text not null, operation text not null unique references qa_receipt(operation), primary key(buyer,media)) on commit drop;
insert into qa_wallet values ('qa-buyer',150),('qa-other',200);
insert into qa_offer values ('qa-video-one','qa-buyer','qa-creator','qa-video',10,100,true),
 ('qa-video-copy','qa-buyer','qa-creator','qa-video',10,100,true),
 ('qa-photo','qa-buyer','qa-creator','qa-photo',7,30,true),
 ('qa-expensive','qa-buyer','qa-creator','qa-other-video',10,100,true),
 ('qa-ineligible','qa-buyer','qa-creator','qa-blocked-video',10,100,false);
create function pg_temp.qa_send(p_buyer text,p_offer text,p_gift integer,p_coins integer,p_op text,p_fail boolean default false)
returns text language plpgsql security invoker set search_path=pg_temp,pg_catalog as $$
declare o qa_offer%rowtype; balance integer; d qa_debit%rowtype;
begin
 select * into o from qa_offer where id=p_offer;
 if not found or o.buyer is distinct from p_buyer or o.gift is distinct from p_gift or o.coins is distinct from p_coins or not o.eligible or p_op is null then raise exception using errcode='P0002',message='invalid quote'; end if;
 select coins into balance from qa_wallet where buyer=p_buyer for update;
 if not found then raise exception using errcode='P0002',message='wallet missing'; end if;
 select * into d from qa_debit where operation=p_op;
 if found then
  if d.buyer=p_buyer and d.offer_id=p_offer and d.gift=p_gift and d.coins=p_coins and exists(select 1 from qa_unlock u where u.operation=p_op and u.buyer=p_buyer and u.media=o.media) then return 'already-completed'; end if;
  raise exception using errcode='P0002',message='operation reused';
 end if;
 if exists(select 1 from qa_unlock u where u.buyer=p_buyer and u.media=o.media) then raise exception using errcode='P0002',message='already unlocked'; end if;
 if balance<o.coins then raise exception using errcode='P0002',message='insufficient coins'; end if;
 update qa_wallet set coins=coins-o.coins where buyer=p_buyer;
 insert into qa_debit values(p_op,p_buyer,o.id,o.gift,o.coins);
 if p_fail then raise exception using errcode='P0003',message='synthetic failure after debit'; end if;
 insert into qa_receipt values(p_op,o.seller,o.coins);
 insert into qa_unlock values(p_buyer,o.media,p_op);
 return 'completed';
end $$;
do $$
begin
 if pg_temp.qa_send('qa-buyer','qa-video-one',10,100,'qa-op1')<>'completed' then raise exception 'first transaction'; end if;
 if pg_temp.qa_send('qa-buyer','qa-video-one',10,100,'qa-op1')<>'already-completed' then raise exception 'idempotency'; end if;
 begin perform pg_temp.qa_send('qa-buyer','qa-video-copy',10,100,'qa-op2'); raise exception 'duplicate media allowed'; exception when sqlstate 'P0002' then null; end;
 begin perform pg_temp.qa_send('qa-buyer','qa-photo',7,30,'qa-op1'); raise exception 'operation reuse allowed'; exception when sqlstate 'P0002' then null; end;
 begin perform pg_temp.qa_send('qa-other','qa-photo',7,30,'qa-op3'); raise exception 'other buyer allowed'; exception when sqlstate 'P0002' then null; end;
 begin perform pg_temp.qa_send('qa-buyer','qa-photo',7,1,'qa-op3'); raise exception 'wrong price allowed'; exception when sqlstate 'P0002' then null; end;
 begin perform pg_temp.qa_send('qa-buyer','qa-photo',10,30,'qa-op3'); raise exception 'wrong gift allowed'; exception when sqlstate 'P0002' then null; end;
 begin perform pg_temp.qa_send('qa-buyer','qa-expensive',10,100,'qa-op3'); raise exception 'insufficient balance allowed'; exception when sqlstate 'P0002' then null; end;
 begin perform pg_temp.qa_send('qa-buyer','qa-ineligible',10,100,'qa-op3'); raise exception 'ineligible allowed'; exception when sqlstate 'P0002' then null; end;
 begin perform pg_temp.qa_send('qa-buyer','qa-photo',7,30,'qa-op3',true); raise exception 'failure not simulated'; exception when sqlstate 'P0003' then null; end;
 if (select coins from qa_wallet where buyer='qa-buyer')<>50 or (select count(*) from qa_debit)<>1 or (select count(*) from qa_receipt)<>1 or (select count(*) from qa_unlock)<>1 then raise exception 'partial debit persisted'; end if;
 if pg_temp.qa_send('qa-buyer','qa-photo',7,30,'qa-op3')<>'completed' then raise exception 'photo transaction failed'; end if;
 if (select coins from qa_wallet where buyer='qa-buyer')<>20 or (select coins from qa_wallet where buyer='qa-other')<>200
 or (select count(*) from qa_debit)<>2 or (select sum(coins) from qa_receipt where seller='qa-creator')<>130
 or (select count(*) from qa_unlock)<>2 then raise exception 'inconsistent final state'; end if;
end $$;
select 'PASS' as simulated_atomic_wallet, (select count(*) from qa_debit) as synthetic_debits, (select count(*) from qa_receipt) as synthetic_receipts,(select count(*) from qa_unlock) as synthetic_unlocks,(select coins from qa_wallet where buyer='qa-buyer') as synthetic_balance;
rollback;
