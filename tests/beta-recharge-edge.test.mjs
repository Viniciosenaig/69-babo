import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createCheckoutHandler,createWebhookHandler} from '../finance/beta-recharge-edge.mjs';
const BETA='https://qbqwppcpihcunmdbcodv.supabase.co',now=1800000000,uid='11111111-1111-4111-8111-111111111111',sid='22222222-2222-4222-8222-222222222222',op='33333333-3333-4333-8333-333333333333',order='44444444-4444-4444-8444-444444444444',reservation='55555555-5555-4555-8555-555555555555';
const jwt=obj=>'e30.'+Buffer.from(JSON.stringify(obj)).toString('base64url')+'.fixture';
const auth=jwt({iss:BETA+'/auth/v1',aud:'authenticated',sub:uid,role:'authenticated',session_id:sid,exp:now+600,is_anonymous:false});
function setup(){
 const env={SUPABASE_URL:BETA,BETA_RECHARGE_PAYMENTS_ENABLED:'true',BETA_RECHARGE_WEBHOOK_ENABLED:'true',BETA_RECHARGE_MODE:'sandbox',MP_TEST_COLLECTOR_ID:'555555',MP_TEST_ACCESS_TOKEN:'fixture-test-token',MP_TEST_WEBHOOK_SECRET:'fixture-signature-secret',SUPABASE_ANON_KEY:jwt({role:'anon'}),SUPABASE_SERVICE_ROLE_KEY:jwt({role:'service_role'}),BETA_RECHARGE_ALLOWED_ORIGIN:'https://beta-preview.example.test'};
 const calls=[];let reserveCount=0;
 const p={id:987654,live_mode:false,collector_id:555555,external_reference:order,currency_id:'BRL',transaction_amount:5.99,transaction_amount_refunded:0,status:'approved',status_detail:'accredited'};
 const pref='555555-fixture-0001';
 const replies={
  '/auth/v1/user':()=>({id:uid,is_anonymous:false}),
  '/rest/v1/rpc/babo_beta_recharge_preflight':()=>true,
  '/users/me':()=>({id:555555,site_id:'MLB',tags:['test_user']}),
  '/rest/v1/rpc/babo_beta_recharge_reserve':()=>++reserveCount===1?{orderId:order,state:'reserved',reservationId:reservation,coins:100,priceCents:599}:{orderId:order,state:'ready',preferenceId:pref},
  '/checkout/preferences':()=>({collector_id:555555,external_reference:order,id:pref,sandbox_init_point:'https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id='+pref,items:[{id:'babo-beta-100',quantity:1,currency_id:'BRL',unit_price:5.99}]}),
  '/rest/v1/rpc/babo_beta_recharge_finish':()=>({orderId:order,state:'ready',preferenceId:pref}),
  '/v1/payments/987654':()=>p,
  '/rest/v1/rpc/babo_beta_recharge_receive':()=> 'credited'
 };
 const fetchImpl=async(url,options)=>{const path=new URL(url).pathname;calls.push({url,path,options});if(!replies[path])throw Error('unexpected path');const result=replies[path]();return result instanceof Response?result:Response.json(result);};
 const deps={env:k=>env[k],fetchImpl,now:()=>now};
 return {env,calls,p,replies,checkout:createCheckoutHandler(deps),webhook:createWebhookHandler(deps)};
}
const buy=(input={operationId:op,coins:100,priceCents:599,confirmed:true},headers={})=>new Request(BETA+'/functions/v1/beta-recharge',{method:'POST',headers:{authorization:'Bearer '+auth,'content-type':'application/json',...headers},body:JSON.stringify(input)});
function notify(f,{body={type:'payment',live_mode:false,data:{id:'987654'}},signature,query='?type=payment&data.id=987654',ts=now}={}){
 const sig=createHmac('sha256',f.env.MP_TEST_WEBHOOK_SECRET??'fixture-signature-secret').update('id:987654;request-id:req-fixture;ts:'+ts+';').digest('hex');
 return new Request(BETA+'/functions/v1/beta-recharge-webhook'+query,{method:'POST',headers:{'content-type':'application/json','x-request-id':'req-fixture','x-signature':signature??('ts='+ts+',v1='+sig)},body:JSON.stringify(body)});
}
test('default gate disabled, real project, absent secrets fail without external calls',async()=>{
 for(const patch of [{BETA_RECHARGE_PAYMENTS_ENABLED:'false',BETA_RECHARGE_WEBHOOK_ENABLED:'false'},{SUPABASE_URL:'https://production.example.test'},{MP_TEST_ACCESS_TOKEN:undefined},{MP_TEST_WEBHOOK_SECRET:undefined},{BETA_RECHARGE_MODE:'live'}]){
 const f=setup();Object.assign(f.env,patch);assert.equal((await f.checkout(buy())).status,503);assert.equal((await f.webhook(notify(f,{signature:'invalid'}))).status,503);assert.equal(f.calls.length,0);}
});
test('malformed authorization no network; unverified user cannot reach RPC',async()=>{
 let f=setup();assert.equal((await f.checkout(buy(undefined,{authorization:'Bearer invalid'}))).status,401);assert.equal(f.calls.length,0);
 f=setup();f.replies['/auth/v1/user']=()=>new Response('',{status:401});assert.equal((await f.checkout(buy())).status,401);assert.equal(f.calls.length,1);
});
test('verified token must have same subject, project, session, non-anonymous, non-expired claims',async()=>{
 for(const patch of [{sub:op},{iss:'https://other.example'},{session_id:''},{is_anonymous:true},{exp:now-1},{role:'service_role'}]){
 const f=setup();const c=JSON.parse(Buffer.from(auth.split('.')[1],'base64url').toString());assert.equal((await f.checkout(buy(undefined,{authorization:'Bearer '+jwt({...c,...patch})}))).status,401);assert.equal(f.calls.length,1);}
});
test('client cannot supply buyer, session, amount substitution fields or skip consent',async()=>{
 for(const input of [{operationId:op,coins:100,priceCents:599,confirmed:true,buyer_id:uid},{operationId:op,coins:100,priceCents:599,confirmed:false},{operationId:op,coins:100,priceCents:5.99,confirmed:true}]){
 const f=setup();assert.equal((await f.checkout(buy(input))).status,400);assert.equal(f.calls.length,1);}
});
test('CORS rejects unrelated origin and permits exact approved beta origin',async()=>{
 const f=setup();assert.equal((await f.checkout(buy(undefined,{origin:'https://evil.example'}))).status,403);assert.equal(f.calls.length,0);
 const r=await f.checkout(new Request(BETA+'/functions/v1/beta-recharge',{method:'OPTIONS',headers:{origin:f.env.BETA_RECHARGE_ALLOWED_ORIGIN}}));assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),f.env.BETA_RECHARGE_ALLOWED_ORIGIN);
});
test('preflight rejects unauthorized current session or closed SQL gate before provider',async()=>{
 const f=setup();f.replies['/rest/v1/rpc/babo_beta_recharge_preflight']=()=>false;assert.equal((await f.checkout(buy())).status,403);assert.equal(f.calls.length,2);assert.equal(f.calls.some(x=>x.url.includes('mercadopago')),false);
});
test('authorized checkout builds server-only rpc, verified identity, exact sandbox URL',async()=>{
 const f=setup(),r=await f.checkout(buy());assert.equal(r.status,200);const out=await r.json();assert.equal(out.state,'ready');assert.match(out.checkoutUrl,/^https:\/\/sandbox\.mercadopago\.com\.br\//);assert.equal(JSON.stringify(out).includes('fixture-test-token'),false);
 const reserve=f.calls.find(x=>x.path.endsWith('_reserve'));assert.equal(reserve.options.headers.apikey,f.env.SUPABASE_SERVICE_ROLE_KEY);assert.deepEqual(JSON.parse(reserve.options.body),{p_buyer:uid,p_session:sid,p_operation:op,p_coins:100,p_price_cents:599,p_collector:'555555',p_confirmed:true});
 const authCall=f.calls[0];assert.equal(authCall.options.headers.apikey,f.env.SUPABASE_ANON_KEY);assert.equal(authCall.options.headers.Authorization,'Bearer '+auth);
});
test('oversized request rejected before provider',async()=>{
 const f=setup();const input={operationId:op,coins:100,priceCents:599,confirmed:true,padding:'a'.repeat(9000)};assert.equal((await f.checkout(buy(input))).status,400);assert.equal(f.calls.length,1);
});
test('invalid signature, stale signature, query mismatch and live notification no provider calls',async()=>{
 for(const options of [{signature:'ts=1800000000,v1='+'0'.repeat(64)},{ts:now-301},{query:'?type=payment&data.id=987655'},{body:{type:'payment',live_mode:true,data:{id:'987654'}}}]){
 const f=setup();assert.equal((await f.webhook(notify(f,options))).status,401);assert.equal(f.calls.length,0);}
});
test('webhook verifies provider then writes only authoritative snapshot; no payer data',async()=>{
 const f=setup();f.p.payer={email:'fixture-private@example.test'};const r=await f.webhook(notify(f));assert.equal(r.status,200);assert.deepEqual(await r.json(),{received:true});assert.equal(f.calls.length,2);
 assert.deepEqual(JSON.parse(f.calls[1].options.body),{p_order:order,p_payment:'987654',p_collector:'555555',p_currency:'BRL',p_amount_cents:599,p_refunded_cents:0,p_status:'approved',p_status_detail:'accredited',p_live_mode:false});
});
test('provider real-mode, wrong collector, malformed amount or upstream error cannot write RPC',async()=>{
 for(const patch of [{live_mode:true},{collector_id:555556},{transaction_amount:5.999},{transaction_amount_refunded:undefined},{id:987655}]){
 const f=setup();Object.assign(f.p,patch);assert.ok([403,503].includes((await f.webhook(notify(f))).status));assert.equal(f.calls.length,1);}
});
test('pending and adverse snapshots reach ledger; webhook independent of checkout gate',async()=>{
 for(const patch of [{status:'pending',status_detail:'pending_waiting_payment'},{status:'refunded',status_detail:'refunded',transaction_amount_refunded:5.99}]){
 const f=setup();f.env.BETA_RECHARGE_PAYMENTS_ENABLED='false';Object.assign(f.p,patch);assert.equal((await f.webhook(notify(f))).status,200);assert.equal(JSON.parse(f.calls[1].options.body).p_status,patch.status);}
});
test('storage failure returns retryable not success',async()=>{
 const f=setup();f.replies['/rest/v1/rpc/babo_beta_recharge_receive']=()=>new Response('',{status:500});assert.equal((await f.webhook(notify(f))).status,503);
});
