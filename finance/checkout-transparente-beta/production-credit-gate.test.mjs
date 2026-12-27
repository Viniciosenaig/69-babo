import test from 'node:test';
import assert from 'node:assert/strict';
import {makePrivateCreditWorker} from './production-credit.mjs';
const row={reference:'286ee30f-aa37-4fb8-a490-e2a7cc26ae2e',buyerId:'dbe93640-43c8-4e72-93fb-80ea3c90f3f0',coins:100,cents:599,status:'pending',paid_at:null,provider:'mercadopago_orders_pix',canonicalPaymentId:'PAYZYXWVUTSRQPONMLKJIHGFEDCBA',orderId:'ORDABCDEFGHIJKLMNOPQRSTUVWXYZ',paymentId:'PAYZYXWVUTSRQPONMLKJIHGFEDCBA',applicationId:'123',sellerId:'456',environment:'production',currency:'BRL'};
const eligible=r=>({kind:'eligible_for_atomic_ledger',reference:r.reference,orderId:r.orderId,paymentId:r.paymentId,cents:r.cents});
function fake({gate=[{settlement_enabled:true,applicationId:'123',sellerId:'456'}],closeWhileChecking=false,gateError=false}={}){
 let live={...row},credits=0,provider=0,gateReads=0,locks=0,seq=Promise.resolve();
 const query=async(sql,params,locked=false)=>{
  if(sql.includes('pix_wallet_release_gate')){
   gateReads++;
   if(gateError)throw Error('missing gate');
   if(locked){assert.match(sql,/for share$/);locks++}
   else assert.doesNotMatch(sql,/for share$/);
   return {rows:gate.map(x=>({...x}))}
  }
  if(sql.startsWith('select o.id')){if(sql.includes('for update'))assert.equal(locked,true);return {rows:[{...live}]};}
  assert.equal(locked,true);
  if(sql.startsWith('update public')){live.status='approved';live.paid_at='fixture';return {rows:[{id:live.reference}]};}
  if(sql.startsWith('insert into public.babo_recharge_credits')){if(credits)return {rows:[]};credits++;return {rows:[{order_id:live.reference}]};}
  assert.fail(sql);
 };
 const db={query:(sql,p)=>query(sql,p,false),transaction:fn=>{const next=seq.then(()=>fn({query:(sql,p)=>query(sql,p,true)}));seq=next.catch(()=>{});return next}};
 const worker=makePrivateCreditWorker({db,enabled:true,reconcile:async r=>{provider++;if(closeWhileChecking)gate[0].settlement_enabled=false;return eligible(r)}});
 return {worker,state:()=>({credits,provider,gateReads,locks,status:live.status})};
}
test('missing, disabled or mismatched persistent gate prevents provider and database writes',async()=>{
 for(const gate of [[],[{settlement_enabled:false,applicationId:'123',sellerId:'456'}],[{settlement_enabled:true,applicationId:'999',sellerId:'456'}],[{settlement_enabled:true,applicationId:'123',sellerId:'999'}]]){
  const f=fake({gate});assert.deepEqual(await f.worker(row.orderId),{kind:'disabled'});
  assert.equal(f.state().provider,0);assert.equal(f.state().credits,0);
 }
 const f=fake({gateError:true});assert.deepEqual(await f.worker(row.orderId),{kind:'retry'});assert.equal(f.state().provider,0);
});
test('gate closed during provider lookup cannot approve or credit',async()=>{
 const f=fake({closeWhileChecking:true});
 assert.deepEqual(await f.worker(row.orderId),{kind:'disabled'});
 assert.deepEqual(f.state(),{credits:0,provider:1,gateReads:2,locks:1,status:'pending'});
});
test('eight simultaneous fictional confirmations acquire gate lock, credit precisely once',async()=>{
 const f=fake();const result=await Promise.all(Array.from({length:8},()=>f.worker(row.orderId)));
 assert.equal(result.filter(x=>x.kind==='credited').length,1);
 assert.equal(result.filter(x=>x.kind==='already_credited').length,7);
 assert.deepEqual(f.state(),{credits:1,provider:8,gateReads:16,locks:8,status:'approved'});
});
