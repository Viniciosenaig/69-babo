import test from 'node:test';
import assert from 'node:assert/strict';
import {startSandboxCheckout} from '../finance/mercadopago-checkout-beta.mjs';
const projectUrl='https://qbqwppcpihcunmdbcodv.supabase.co';
const orderId='11111111-1111-4111-8111-111111111111',reservationId='22222222-2222-4222-8222-222222222222';
const preferenceId='555555-fixture-0001',checkoutUrl='https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id='+preferenceId;
function fixture() {
 let state='initial',pref=null, calls=[], writes=[];
 const seller={id:555555,site_id:'MLB',tags:['test_user']};
 const preference={id:preferenceId,collector_id:555555,external_reference:orderId,sandbox_init_point:checkoutUrl,init_point:'https://www.mercadopago.com.br/checkout/real',items:[{id:'babo-beta-100',quantity:1,currency_id:'BRL',unit_price:5.99}]};
 const config={enabled:true,projectUrl,mode:'sandbox',collectorId:'555555',accessToken:'fixture-never-a-real-secret'};
 const auth={verified:true,projectUrl,role:'authenticated',isAnonymous:false,userId:'33333333-3333-4333-8333-333333333333',sessionId:'44444444-4444-4444-8444-444444444444'};
 const input={confirmed:true,operationId:'66666666-6666-4666-8666-666666666666',coins:100,priceCents:599};
 const db={async reserve(arg){writes.push(['reserve',arg]);if(state==='initial'){state='creating';return {state:'reserved',orderId,reservationId,coins:100,priceCents:599};}return {state:state==='creating'?'in_progress':state,orderId,preferenceId:pref};},
 async finish(arg){writes.push(['finish',arg]);assert.equal(arg.reservation,reservationId);if(state!=='creating')throw Error('immutable');state=arg.preference?'ready':'uncertain';pref=arg.preference;return {state,orderId,preferenceId:pref};}};
 const fetchImpl=async(url,opts)=>{calls.push({url,...opts});return {ok:true,json:async()=>url.endsWith('/users/me')?seller:preference};};
 return {config,auth,input,db,fetchImpl,calls,writes,seller,preference};
}
test('closed gate, wrong project, live mode, missing seller/token never call network',async()=>{
 for(const patch of [{enabled:false},{projectUrl:'https://production.example'},{mode:'live'},{collectorId:null},{accessToken:''}]){
 const f=fixture();Object.assign(f.config,patch);await assert.rejects(startSandboxCheckout(f));assert.equal(f.calls.length,0);assert.equal(f.writes.length,0);}
});
test('invalid verified session, anonymous, consent or amount fails before network',async()=>{
 for(const [key,patch] of [['auth',{verified:false}],['auth',{projectUrl:'https://production.example'}],['auth',{isAnonymous:true}],['auth',{sessionId:'bad'}],['input',{confirmed:false}],['input',{priceCents:5.99}],['input',{coins:0}]]){
 const f=fixture();Object.assign(f[key],patch);await assert.rejects(startSandboxCheckout(f));assert.equal(f.calls.length,0);}
});
test('merchant is test-marked, exact collector and Brazil before reserving',async()=>{
 for(const patch of [{id:555556},{site_id:'MLA'},{tags:[]}]){
 const f=fixture();Object.assign(f.seller,patch);await assert.rejects(startSandboxCheckout(f));assert.equal(f.calls.length,1);assert.equal(f.writes.length,0);}
});
test('one preference, exact catalog and sandbox URL; replay never makes new checkout',async()=>{
 const f=fixture();assert.deepEqual(await startSandboxCheckout(f),{state:'ready',orderId,checkoutUrl});
 let post=f.calls.find(x=>x.method==='POST');assert.equal(post.url,'https://api.mercadopago.com/checkout/preferences');
 const body=JSON.parse(post.body);assert.equal(body.external_reference,orderId);assert.deepEqual(body.items,[{id:'babo-beta-100',title:'69 BABO • Recarga de teste',quantity:1,currency_id:'BRL',unit_price:5.99}]);assert.match(body.notification_url,/^https:\/\/qbqwppcpihcunmdbcodv\.supabase\.co\/functions\/v1\/beta-recharge-webhook/);assert.equal(post.redirect,'error');
 assert.deepEqual(await startSandboxCheckout(f),{state:'ready',orderId,checkoutUrl});assert.equal(f.calls.filter(x=>x.method==='POST').length,1);
});
test('parallel taps in fixture yield one POST',async()=>{
 const f=fixture();const results=await Promise.all([startSandboxCheckout(f),startSandboxCheckout(f)]);
 assert.equal(f.calls.filter(x=>x.method==='POST').length,1);assert.deepEqual(results.map(x=>x.state).sort(),['in_progress','ready']);
});
test('wrong merchant/reference, price, currency, quantity, sandbox URL, preference ID fail closed',async()=>{
 const patches=[{collector_id:555556},{external_reference:reservationId},{sandbox_init_point:undefined},{sandbox_init_point:'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id='+preferenceId},{sandbox_init_point:'https://sandbox.mercadopago.com.br.evil.test/checkout/v1/redirect?pref_id='+preferenceId},{id:'555556-fixture-001'},{items:[{id:'babo-beta-100',quantity:1,currency_id:'BRL',unit_price:6.99}]},{items:[{id:'babo-beta-100',quantity:1,currency_id:'USD',unit_price:5.99}]},{items:[{id:'babo-beta-100',quantity:2,currency_id:'BRL',unit_price:5.99}]}];
 for(const patch of patches){
 const f=fixture();Object.assign(f.preference,patch);assert.deepEqual(await startSandboxCheckout(f),{state:'uncertain',orderId});
 assert.deepEqual(await startSandboxCheckout(f),{state:'uncertain',orderId});assert.equal(f.calls.filter(x=>x.method==='POST').length,1);}
});
test('network timeout after POST reserves uncertain, no blind retry',async()=>{
 const f=fixture(),base=f.fetchImpl;f.fetchImpl=async(url,opt)=>{if(opt.method==='POST'){f.calls.push({url,...opt});throw new Error('timeout');}return base(url,opt);};
 assert.equal((await startSandboxCheckout(f)).state,'uncertain');assert.equal((await startSandboxCheckout(f)).state,'uncertain');assert.equal(f.calls.filter(x=>x.method==='POST').length,1);
});
test('storage error after successful provider save does not generate a second checkout',async()=>{
 const f=fixture(),finish=f.db.finish;f.db.finish=async(arg)=>{const result=await finish(arg);if(arg.preference)throw Error('response lost');return result;};
 assert.equal((await startSandboxCheckout(f)).state,'uncertain');assert.equal((await startSandboxCheckout(f)).state,'ready');assert.equal(f.calls.filter(x=>x.method==='POST').length,1);
});
test('price disagreement in store cannot make POST',async()=>{
 const f=fixture();f.db.reserve=async()=>({state:'reserved',orderId,reservationId,coins:100,priceCents:600});await assert.rejects(startSandboxCheckout(f));assert.equal(f.calls.length,1);
});
test('revoked session or gate after provider round-trip prevents redirect',async()=>{
 const f=fixture(),reserve=f.db.reserve;let count=0;
 f.db.reserve=async(arg)=>{if(++count>1)throw Error('gate closed');return reserve(arg);};
 assert.deepEqual(await startSandboxCheckout(f),{state:'uncertain',orderId});assert.equal(f.calls.filter(x=>x.method==='POST').length,1);
});
