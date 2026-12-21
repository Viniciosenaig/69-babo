import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac,randomUUID} from 'node:crypto';
import {createRechargeSandbox,createRechargeSandboxLedger,createRechargeWebhook,exactCents} from '../server/recharge-sandbox.mjs';
const catalog=JSON.parse(readFileSync(new URL('../babo-catalog.json',import.meta.url)));
const T=1797840000000,secret=Buffer.alloc(32,7),collectorId='12345';
function fixture(){
 let clock=T,session={environment:'sandbox',testOnly:true,revoked:false,userId:randomUUID(),sessionId:randomUUID(),authenticatedAt:T-1,expiresAt:T+600000},calls=0,lookups=0,mutatePreference=x=>x,modifyEligibility=x=>x,remote;
 const repo=createRechargeSandboxLedger({catalog,expectedCollectorId:collectorId});
 const now=()=>clock;
 const checkout=createRechargeSandbox({enabled:true,catalog,repo,now,verifySession:async()=>session,loadEligibility:async s=>modifyEligibility({...s,environment:'sandbox',testOnly:true,ageEvidence:'synthetic_verified',termsAccepted:true,blocked:false,suspended:false,checkedAt:T-1,expiresAt:T+600000}),createPreference:async input=>{
  calls++;const id='test-'+calls;
  return mutatePreference({environment:'sandbox',externalReference:input.externalReference,id,sandboxInitPoint:'https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id='+id},input);
 }});
 const webhook=createRechargeWebhook({enabled:true,secret,collectorId,repo,now,lookupPayment:async()=>{lookups++;return remote;}});
 const input=(coins=100)=>({credential:'synthetic-session',requestId:randomUUID(),confirmed:true,environment:'sandbox',coins});
 function notification(dataId='9001',overrides={}){
  const requestId='notification-1',ts=Math.floor(clock/1000),v1=createHmac('sha256',secret).update('id:'+dataId+';request-id:'+requestId+';ts:'+ts+';').digest('hex');
  return {dataId,requestId,signature:'ts='+ts+',v1='+v1,body:{type:'payment',live_mode:false,data:{id:dataId}},...overrides};
 }
 function payment(order,changes={}){
  clock+=1000;
  remote={id:'9001',live_mode:false,collector_id:collectorId,external_reference:order.orderId,currency_id:'BRL',transaction_amount:order.priceCents/100,transaction_amount_refunded:0,status:'approved',status_detail:'accredited',preference_id:repo.order(order.orderId).preferenceId,observed_at:clock,...changes};
  return notification(String(remote.id));
 }
 return {repo,checkout,webhook,input,notification,payment,get calls(){return calls;},get lookups(){return lookups;},get session(){return session;},set session(v){session=v;},set preference(v){mutatePreference=v;},set eligibility(v){modifyEligibility=v;},advance:n=>clock+=n,wallet:()=>repo.wallet(session.userId)};
}
test('default checkout and webhook stay disabled',async()=>{
 assert.equal((await createRechargeSandbox()({})).status,503);
 assert.equal((await createRechargeWebhook()({})).status,503);
});
test('catalog has ten price packages and exact decimal conversion without rounding',()=>{
 assert.equal(catalog.packages.length,10);assert.equal(exactCents('5.99'),599);
 for(const x of ['5.999','-1','1e3','01','1.',' 1',null,Infinity])assert.equal(exactCents(x),null);
});
test('unconfirmed, unknown package and production mode rejected',async()=>{
 const f=fixture();for(const x of [{confirmed:false},{environment:'production'},{coins:101},{requestId:'bad'}])assert.equal((await f.checkout({...f.input(),...x})).status,400);assert.equal(f.calls,0);
});
test('revoked, expired or non-test session and failed eligibility cannot charge',async()=>{
 const f=fixture(),s=f.session;for(const x of [{revoked:true},{expiresAt:T},{testOnly:false},{environment:'production'}]){f.session={...s,...x};assert.equal((await f.checkout(f.input())).status,401);}
 f.session=s;for(const x of [{ageEvidence:'self_asserted'},{termsAccepted:false},{blocked:true},{suspended:true},{sessionId:randomUUID()}]){f.eligibility=e=>({...e,...x});assert.equal((await f.checkout(f.input())).status,403);}assert.equal(f.calls,0);
});
test('server package not client amount; new checkout credits nothing and has no withdrawable balance',async()=>{
 const f=fixture();f.preference=(pref,args)=>{assert.equal(args.priceCents,599);assert.equal(args.coins,100);assert.equal(args.currency,'BRL');return pref;};
 const o=await f.checkout({...f.input(),priceCents:1});assert.equal(o.status,201);assert.equal(o.priceCents,599);assert.equal(o.testOnly,true);assert.deepEqual(f.wallet(),{testOnly:true,purchasedCoins:0,withdrawableCents:0,frozen:false});
});
test('forged direct ledger price cannot reserve',async()=>{
 const f=fixture();assert.equal(await f.repo.reserve({environment:'sandbox',coins:100,priceCents:1,firstOnly:true,buyerId:f.session.userId,sessionId:f.session.sessionId,requestId:randomUUID(),createdAt:T}),null);
});
test('idempotent checkout retries return same order; changed pack, account or session fail',async()=>{
 const f=fixture(),i=f.input(),o=await f.checkout(i);assert.equal((await f.checkout(i)).orderId,o.orderId);assert.equal(f.calls,1);assert.equal((await f.checkout({...i,coins:180})).status,409);
 const s=f.session;f.session={...s,sessionId:randomUUID()};assert.equal((await f.checkout(i)).status,409);f.session={...s,userId:randomUUID()};assert.equal((await f.checkout(i)).status,409);assert.equal(f.calls,1);
});
test('concurrent requests reserve only one preference',async()=>{
 const f=fixture();const result=await Promise.all(Array.from({length:15},()=>f.checkout(f.input())));assert.equal(result.filter(x=>x.status===201).length,1);assert.equal(f.calls,1);
});
for(const [label,change] of Object.entries({production_url:p=>({...p,sandboxInitPoint:'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id='+p.id}),wrong_reference:p=>({...p,externalReference:randomUUID()}),untrusted_query:p=>({...p,sandboxInitPoint:p.sandboxInitPoint+'&redirect=https://example.com'}),wrong_mode:p=>({...p,environment:'production'}),ambiguous:()=>{throw Error('network lost');}})){
 test('unsafe preference '+label+' is held with no automatic retry',async()=>{
  const f=fixture();f.preference=change;const i=f.input();assert.equal((await f.checkout(i)).status,503);assert.equal((await f.checkout(i)).status,409);assert.equal((await f.checkout(f.input())).status,409);assert.equal(f.calls,1);assert.equal(f.wallet().purchasedCoins,0);
 });
}
test('recheck prevents returning checkout after revoked session',async()=>{
 const f=fixture();f.preference=p=>{f.session={...f.session,revoked:true};return p;};assert.equal((await f.checkout(f.input())).status,403);assert.equal(f.wallet().purchasedCoins,0);
});
test('signature, duplicate signature key, signed ID and freshness enforced before lookup',async()=>{
 const f=fixture(),o=await f.checkout(f.input()),n=f.payment(o);for(const x of [{signature:'ts=0,v1=bad'},{signature:n.signature+',ts=1'},{dataId:'9002'},{requestId:'wrong'}])assert.equal((await f.webhook({...n,...x})).status,401);
 f.advance(301000);assert.equal((await f.webhook(n)).status,401);assert.equal(f.lookups,0);
});
test('even valid signature rejects mismatched body and live mode',async()=>{
 const f=fixture(),o=await f.checkout(f.input()),n=f.payment(o);
 for(const body of [{...n.body,live_mode:true},{...n.body,data:{id:'9002'}},{...n.body,type:'merchant_order'}])assert.equal((await f.webhook({...n,body})).status,400);assert.equal(f.lookups,0);
});
for(const [label,change] of Object.entries({collector:{collector_id:'999'},currency:{currency_id:'USD'},amount:{transaction_amount:5.98},amount_precision:{transaction_amount:'5.999'},preference:{preference_id:'wrong'},reference:{external_reference:randomUUID()},production:{live_mode:true},not_accredited:{status_detail:'pending'},observed_before_order:{observed_at:T-1},observed_future:{observed_at:T+100000},refund_greater_than_amount:{transaction_amount_refunded:6}})){
 test('authoritative mismatch rejected: '+label,async()=>{
  const f=fixture(),o=await f.checkout(f.input());assert.equal((await f.webhook(f.payment(o,change))).status,409);assert.equal(f.wallet().purchasedCoins,0);
 });
}
test('pending does not credit; concurrent approved notifications credit exactly once',async()=>{
 const f=fixture(),o=await f.checkout(f.input());assert.equal((await f.webhook(f.payment(o,{status:'pending',status_detail:'pending'}))).result,'pending');assert.equal(f.wallet().purchasedCoins,0);
 const n=f.payment(o),r=await Promise.all(Array.from({length:20},()=>f.webhook(n)));assert.equal(r.filter(x=>x.result==='credited').length,1);assert.equal(r.filter(x=>x.result==='duplicate').length,19);assert.equal(f.wallet().purchasedCoins,100);assert.equal(f.wallet().withdrawableCents,0);
 assert.equal((await f.checkout(f.input())).status,409);assert.equal((await f.checkout(f.input(180))).status,201);
});
test('payment ID cannot credit another order',async()=>{
 const f=fixture(),o=await f.checkout(f.input());await f.webhook(f.payment(o));const b=await f.checkout(f.input(180));assert.equal((await f.webhook(f.payment(b))).status,409);assert.equal(f.wallet().purchasedCoins,100);
});
test('stale and conflicting revisions never award duplicate funds',async()=>{
 const f=fixture(),o=await f.checkout(f.input());await f.webhook(f.payment(o));
 assert.equal((await f.webhook(f.payment(o,{observed_at:T,status:'pending'}))).result,'stale');
 assert.equal((await f.webhook(f.payment(o,{observed_at:T+1000,status:'pending'}))).result,'review');assert.equal(f.wallet().purchasedCoins,100);assert.equal(f.wallet().frozen,true);
});
test('second payment against same checkout freezes for manual reconciliation',async()=>{
 const f=fixture(),o=await f.checkout(f.input());await f.webhook(f.payment(o));assert.equal((await f.webhook(f.payment(o,{id:'9002'}))).result,'review');assert.equal(f.wallet().purchasedCoins,100);assert.equal(f.wallet().frozen,true);
});
test('full unused refund reverses once and welcome promotion cannot repeat',async()=>{
 const f=fixture(),o=await f.checkout(f.input());await f.webhook(f.payment(o));const n=f.payment(o,{status:'refunded',transaction_amount_refunded:5.99});
 assert.equal((await f.webhook(n)).result,'reversed');assert.equal((await f.webhook(n)).result,'duplicate');assert.equal(f.wallet().purchasedCoins,0);assert.equal((await f.checkout(f.input())).status,409);
});
for(const label of ['partial','spent','chargeback','cancelled']){
 test('uncertain financial outcome '+label+' freezes account',async()=>{
  const f=fixture(),o=await f.checkout(f.input());if(label!=='cancelled')await f.webhook(f.payment(o));if(label==='spent')assert.equal(f.repo.spendSynthetic(f.session.userId,1),true);
  const x=label==='partial'?{status:'refunded',transaction_amount_refunded:1}:label==='spent'?{status:'refunded',transaction_amount_refunded:5.99}:label==='chargeback'?{status:'charged_back'}:{status:'cancelled'};
  assert.equal((await f.webhook(f.payment(o,x))).result,'review');assert.equal(f.wallet().frozen,true);assert.equal(f.repo.spendSynthetic(f.session.userId,1),false);assert.equal((await f.checkout(f.input(180))).status,409);assert.equal(f.wallet().withdrawableCents,0);
 });
}
