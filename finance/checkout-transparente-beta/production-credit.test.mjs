import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {makePrivateCreditWorker} from './production-credit.mjs';
const order='ORDABCDEFGHIJKLMNOPQRSTUVWXYZ',payment='PAYZYXWVUTSRQPONMLKJIHGFEDCBA',provider='mercadopago_orders_pix';
const ref='286ee30f-aa37-4fb8-a490-e2a7cc26ae2e',buyer='dbe93640-43c8-4e72-93fb-80ea3c90f3f0';
const eligible=r=>({kind:'eligible_for_atomic_ledger',reference:r.reference,orderId:r.orderId,paymentId:r.paymentId,cents:r.cents});
async function fixture(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create schema babo_internal;create role anon;create role authenticated;
 create table public.babo_recharge_orders(id uuid primary key,buyer_id uuid not null,coins integer not null,price_cents integer not null,
 status text not null,paid_at timestamptz,provider text not null,provider_payment_id text not null,unique(provider,provider_payment_id));
 create table public.babo_recharge_credits(order_id uuid primary key references public.babo_recharge_orders(id));
 create function babo_internal.require_approved() returns trigger language plpgsql as $$
 begin if not exists(select 1 from public.babo_recharge_orders where id=new.order_id and status='approved') then raise exception 'not approved'; end if;return new;end $$;
 create trigger require_approved before insert on public.babo_recharge_credits for each row execute function babo_internal.require_approved();`);
 await db.exec(await readFile(new URL('./production-credit-schema.candidate.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('./production-release-gate.fixture.sql',import.meta.url),'utf8'));
 await db.query("insert into public.babo_recharge_orders values($1,$2,100,599,'pending',null,$3,$4)",[ref,buyer,provider,payment]);
 await db.query("insert into babo_internal.pix_wallet_bindings values($1,'production',$2,$3,'123','456')",[ref,order,payment]);
 return db;
}
test('never reaches database while the release flag is off',async()=>{
 const worker=makePrivateCreditWorker({db:{query:()=>assert.fail('database called')}});
 assert.deepEqual(await worker(order),{kind:'disabled'});
});
test('signed-event consumer fixture issues one canonical credit despite duplicate workers',async t=>{
 const db=await fixture(t),worker=makePrivateCreditWorker({db,reconcile:async r=>eligible(r),enabled:true});
 const results=await Promise.all([worker(order),worker(order),worker(order)]);
 assert.deepEqual(results.map(x=>x.kind).sort(),['already_credited','already_credited','credited']);
 const {rows}=await db.query("select o.status,o.coins,o.price_cents,(select count(*)::int from public.babo_recharge_credits) as n from public.babo_recharge_orders o");
 assert.deepEqual(rows,[{status:'approved',coins:100,price_cents:599,n:1}]);
});
test('pending or mismatched confirmations cannot approve or credit',async t=>{
 const db=await fixture(t);
 for(const response of [async()=>({kind:'pending'}),async r=>({...eligible(r),cents:100}),async r=>({...eligible(r),paymentId:'PAYWRONGABCDEFGHIJKLMNOPQRST'})]){
  const worker=makePrivateCreditWorker({db,reconcile:response,enabled:true});
  assert.ok(['review','pending'].includes((await worker(order)).kind));
 }
 const {rows}=await db.query("select o.status,(select count(*)::int from public.babo_recharge_credits) as n from public.babo_recharge_orders o");
 assert.deepEqual(rows,[{status:'pending',n:0}]);
});
test('late verified response cannot credit after cancellation',async t=>{
 const db=await fixture(t);
 const worker=makePrivateCreditWorker({db,enabled:true,reconcile:async r=>{
  await db.query("update public.babo_recharge_orders set status='cancelled' where id=$1",[r.reference]);
  return eligible(r);
 }});
 assert.equal((await worker(order)).kind,'review');
 assert.equal((await db.query("select count(*)::int as n from public.babo_recharge_credits")).rows[0].n,0);
});
test('credit write error rolls back approval in the same transaction',async t=>{
 const db=await fixture(t);
 await db.exec('alter table public.babo_recharge_credits add constraint fixture_write_failure check (false)');
 const worker=makePrivateCreditWorker({db,reconcile:async r=>eligible(r),enabled:true});
 assert.equal((await worker(order)).kind,'retry');
 assert.equal((await db.query("select status from public.babo_recharge_orders")).rows[0].status,'pending');
});
test('persistent gate is re-evaluated after provider responds; closed gate leaves order pending',async t=>{
 const db=await fixture(t);
 const worker=makePrivateCreditWorker({db,enabled:true,reconcile:async r=>{
  await db.exec('update babo_internal.pix_wallet_release_gate set settlement_enabled=false where singleton');
  return eligible(r);
 }});
 assert.deepEqual(await worker(order),{kind:'disabled'});
 assert.deepEqual((await db.query("select status,(select count(*)::int from public.babo_recharge_credits) n from public.babo_recharge_orders")).rows,[{status:'pending',n:0}]);
});
