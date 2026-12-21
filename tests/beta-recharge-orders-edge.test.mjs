import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createCheckoutHandler,createWebhookHandler} from '../server/beta-recharge-orders-edge.mjs';
const beta='https://qbqwppcpihcunmdbcodv.supabase.co';
const user='a0000000-0000-4000-8000-000000000001',session='a0000000-0000-4000-8000-000000000002';
const operation='a0000000-0000-4000-8000-000000000003',order='a0000000-0000-4000-8000-000000000004',reservation='a0000000-0000-4000-8000-000000000005';
const providerOrder='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9',payment='PAY01M4V4XX5CXZ6KF1P3DEMX83VY';
const seller='12345',app='98765',secret='s'.repeat(40),timestamp=Date.parse('2026-12-21T15:00:00Z');
const token='abc.'+Buffer.from(JSON.stringify({sub:user,is_anonymous:false,iss:beta+'/auth/v1',role:'authenticated',aud:'authenticated',session_id:session,exp:timestamp/1000+3600})).toString('base64url')+'.xyz';
const vars={SUPABASE_URL:beta,BETA_RECHARGE_MODE:'sandbox',BETA_RECHARGE_PAYMENTS_ENABLED:'true',BETA_RECHARGE_NEW_ORDERS_ENABLED:'true',BETA_RECHARGE_WEBHOOK_ENABLED:'true',MP_TEST_COLLECTOR_ID:seller,MP_TEST_APPLICATION_ID:app,MP_TEST_ACCESS_TOKEN:'synthetic-not-a-real-token',MP_TEST_WEBHOOK_SECRET:secret,SUPABASE_ANON_KEY:'abc.def.ghi',SUPABASE_SERVICE_ROLE_KEY:'abc.def.ghi',BETA_RECHARGE_ALLOWED_ORIGIN:'https://beta.example.com'};
const env=changes=>name=>({...vars,...changes})[name];
const input={coins:100,priceCents:599,operationId:operation,confirmed:true};
const req=(body=input,origin='https://beta.example.com')=>new Request(beta+'/functions/v1/beta-recharge',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token,origin},body:JSON.stringify(body)});
const checkoutUrl='https://www.mercadopago.com.br/checkout/v1/redirect?order_id='+providerOrder;
const created={id:providerOrder,type:'online',processing_mode:'manual',status:'created',status_detail:'created',external_reference:order,total_amount:'5.99',total_paid_amount:'0.00',checkout_url:checkoutUrl,country_code:'BRA',user_id:seller,currency:'BRL',integration_data:{application_id:app},last_updated_date:new Date(timestamp).toISOString()};
const paid={...created,status:'processed',status_detail:'accredited',total_paid_amount:'5.99',transactions:{payments:[{id:payment,status:'processed',status_detail:'accredited',amount:'5.99',paid_amount:'5.99'}]}};
const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
function transport({preflight={mode:'sandbox',eligible:true,enabled:true},sellerResponse={id:seller,site_id:'MLB',tags:['test_user']},createdResponse=created,lookupResponse=paid,initialState='reserved',context=true,uncertain=false,outcome='credited'}={}){
 const calls=[];let reserved=false;
 const fetchImpl=async(url,options)=>{
  const path=new URL(url).pathname;const body=options.body?JSON.parse(options.body):null; calls.push({path,origin:new URL(url).origin,method:options.method,body,headers:options.headers});
  if(path==='/auth/v1/user')return json({id:user,is_anonymous:false});
  if(path.endsWith('/babo_beta_recharge_status'))return json(preflight);
  if(path==='/users/me')return json(sellerResponse);
  if(path.endsWith('/babo_beta_orders_reserve')) {
   if(reserved)return json({state:'ready',orderId:order,providerOrderId:providerOrder});
   reserved=true;return json({state:initialState,orderId:order,reservationId:reservation,coins:100,priceCents:599,providerOrderId:providerOrder});
  }
  if(path==='/v1/orders'){if(uncertain)throw Error('network uncertainty');return json(createdResponse);}
  if(path.endsWith('/babo_beta_orders_finish'))return json({state:body.p_provider_order?'ready':'uncertain',orderId:order,providerOrderId:body.p_provider_order});
  if(path.endsWith('/babo_beta_orders_context'))return json(context?{externalReference:order,providerOrderId:providerOrder,priceCents:599,createdAtEpochMs:timestamp-1000}:null);
  if(path==='/v1/orders/'+providerOrder)return json(lookupResponse);
  if(path.endsWith('/babo_beta_orders_receive'))return json(outcome);
  throw Error('Unexpected path');
 };return {calls,fetchImpl};
}
const webhookBody={type:'order',live_mode:false,data:{id:providerOrder},user_id:seller,application_id:app};
const sig='ts='+timestamp+',v1='+createHmac('sha256',secret).update('id:'+providerOrder.toLowerCase()+';request-id:'+operation+';ts:'+timestamp+';').digest('hex');
const wh=(body=webhookBody,signature=sig,extra='')=>new Request(beta+'/functions/v1/beta-recharge-webhook?data.id='+providerOrder+'&type=order'+extra,{method:'POST',headers:{'content-type':'application/json','x-request-id':operation,'x-signature':signature},body:JSON.stringify(body)});
test('both routes remain closed without explicit flags or expected test application',async()=>{
 for(const factory of [createCheckoutHandler,createWebhookHandler]) {
  for(const change of [{MP_TEST_APPLICATION_ID:undefined},{BETA_RECHARGE_PAYMENTS_ENABLED:'false',BETA_RECHARGE_WEBHOOK_ENABLED:'false'},{SUPABASE_URL:'https://production.supabase.co'}]){
   const t=transport();const h=factory({env:env(change),fetchImpl:t.fetchImpl,now:()=>timestamp});
   assert.equal((await h(factory===createCheckoutHandler?req():wh())).status,503);assert.equal(t.calls.length,0);
  }
 }
});
test('checkout uses validated test identity, server reservation, Orders path and persisted idempotency',async()=>{
 const t=transport(),h=createCheckoutHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 const r=await h(req());assert.equal(r.status,200);assert.equal((await r.json()).checkoutUrl,checkoutUrl);
 assert.equal(t.calls.find(c=>c.path==='/users/me').origin,'https://api.mercadolibre.com');
 const creation=t.calls.find(c=>c.path==='/v1/orders');
 assert.equal(creation.origin,'https://api.mercadopago.com');
 assert.equal(creation.body.total_amount,'5.99');assert.equal(creation.headers['X-Idempotency-Key'],reservation);
 assert.ok(!t.calls.some(c=>c.path.includes('preferences')));
 assert.equal(t.calls.find(c=>c.path.endsWith('/babo_beta_orders_finish')).body.p_provider_order,providerOrder);
});
test('user-facing checkout rejects foreign origin and extra client fields',async()=>{
 const t=transport(),h=createCheckoutHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 assert.equal((await h(req(input,'https://other.example.com'))).status,403);
 assert.equal((await h(req({...input,sellerId:'fake'}))).status,400);
 assert.equal(t.calls.filter(c=>c.path==='/v1/orders').length,0);
});
test('lack of verified test seller blocks provider write and reservation',async()=>{
 const t=transport({sellerResponse:{id:seller,site_id:'MLB',tags:[]}}),h=createCheckoutHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 assert.equal((await h(req())).status,503);assert.equal(t.calls.length,3);
});
test('uncertain POST is not automatically retried and has no checkout URL',async()=>{
 const t=transport({uncertain:true}),h=createCheckoutHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 const r=await h(req());assert.equal(r.status,202);assert.equal((await r.json()).state,'uncertain');
 assert.equal(t.calls.filter(c=>c.path==='/v1/orders').length,1);assert.equal(t.calls.find(c=>c.path.endsWith('/babo_beta_orders_finish')).body.p_provider_order,null);
});
test('already ready order returns saved test ID without creating again',async()=>{
 const t=transport({initialState:'ready'}),h=createCheckoutHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 assert.equal((await (await h(req())).json()).checkoutUrl,checkoutUrl);assert.equal(t.calls.filter(c=>c.path==='/v1/orders').length,0);
});
test('production ID provider response is quarantined',async()=>{
 const t=transport({createdResponse:{...created,id:providerOrder.replace('ORDTST','ORD')}}),h=createCheckoutHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 const r=await h(req());assert.equal(r.status,202);assert.equal((await r.json()).state,'uncertain');assert.equal(t.calls.find(c=>c.path.endsWith('/babo_beta_orders_finish')).body.p_provider_order,null);
});
test('signed webhook looks up persisted order, GET verified provider object, then sends normalized snapshot',async()=>{
 const t=transport(),h=createWebhookHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 const r=await h(wh({...webhookBody,data:{id:providerOrder,total_paid_amount:'9999'}}));assert.equal(r.status,200);
 const last=t.calls.at(-1);assert.ok(last.path.endsWith('/babo_beta_orders_receive'));
 assert.equal(last.body.p_amount,599);assert.equal(last.body.p_paid,599);assert.equal(last.body.p_payment,payment);assert.equal(last.body.p_evaluation,'credit_candidate');
 assert.equal(t.calls[1].method,'GET');
});
test('forged, duplicate query and live notifications have no provider/DB effects',async()=>{
 const t=transport(),h=createWebhookHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 for(const r of [wh(webhookBody,'forged'),wh(webhookBody,sig,'&data.id='+providerOrder),wh({...webhookBody,live_mode:true})])assert.equal((await h(r)).status,401);
 assert.equal(t.calls.length,0);
});
test('unbound order requests retry without provider lookup or credit',async()=>{
 const t=transport({context:false}),h=createWebhookHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 assert.equal((await h(wh())).status,503);assert.equal(t.calls.length,1);
});
test('provider mismatched amount fails closed and never reaches credit RPC',async()=>{
 const t=transport({lookupResponse:{...paid,total_amount:'10.00'}}),h=createWebhookHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 assert.equal((await h(wh())).status,503);assert.equal(t.calls.length,2);
});
test('refund uses review snapshot and never sends a credit candidate',async()=>{
 const t=transport({lookupResponse:{...paid,status:'refunded',status_detail:'refunded',total_paid_amount:'0.00'},outcome:'review'}),h=createWebhookHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 assert.equal((await h(wh())).status,200);assert.equal(t.calls.at(-1).body.p_evaluation,'review');
});

test('closed database gate, uninvited user and wrong mode stop before any provider request',async()=>{
 for(const preflight of [{mode:'sandbox',eligible:true,enabled:false},{mode:'sandbox',eligible:false,enabled:true},{mode:'production',eligible:true,enabled:true},null]){
  const t=transport({preflight}),h=createCheckoutHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
  assert.equal((await h(req())).status,503);
  assert.deepEqual(t.calls.map(c=>c.path),['/auth/v1/user','/rest/v1/rpc/babo_beta_recharge_status']);
  assert.equal(t.calls[1].headers.Authorization,'Bearer '+token);
  assert.equal(t.calls[1].headers.apikey,vars.SUPABASE_ANON_KEY);
 }
});

test('only fixed diagnostic labels are emitted, without secret values or account ids',async()=>{
 const t=transport({sellerResponse:{id:seller,site_id:'MLB',tags:[]}}),codes=[];
 const handler=createCheckoutHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp,report:code=>codes.push(code)});
 assert.equal((await handler(req())).status,503);assert.deepEqual(codes,['seller_identity_mismatch']);
 const closed=createCheckoutHandler({env:env({MP_TEST_WEBHOOK_SECRET:'short'}),fetchImpl:t.fetchImpl,now:()=>timestamp,report:code=>codes.push(code)});
 assert.equal((await closed(req())).status,503);assert.equal(codes.at(-1),'config_webhook_secret_format');
});
test('managed keys use apikey on backend RPC and preserve only user JWT in user requests',async()=>{
 const managedPub='sb_publishable_'+ 'p'.repeat(30),managedService='sb_secret_'+ 's'.repeat(30);
 const modern=env({SUPABASE_ANON_KEY:undefined,SUPABASE_SERVICE_ROLE_KEY:undefined,SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:managedPub}),SUPABASE_SECRET_KEYS:JSON.stringify({default:managedService})});
 const t=transport(),h=createCheckoutHandler({env:modern,fetchImpl:t.fetchImpl,now:()=>timestamp,report:()=>{}});
 assert.equal((await h(req())).status,200);
 for(const c of t.calls.filter(x=>x.path==='/auth/v1/user'||x.path.endsWith('/babo_beta_recharge_status'))){
  assert.equal(c.headers.apikey,managedPub);assert.equal(c.headers.Authorization,'Bearer '+token);
 }
 for(const c of t.calls.filter(x=>x.path.includes('/babo_beta_orders_'))){
  assert.equal(c.headers.apikey,managedService);assert.equal(c.headers.Authorization,undefined);
 }
 for(const c of t.calls.filter(x=>x.path==='/users/me'||x.path==='/v1/orders')){
  assert.equal(c.headers.apikey,undefined);assert.equal(c.headers.Authorization,'Bearer '+vars.MP_TEST_ACCESS_TOKEN);
 }
 const w=transport(),hook=createWebhookHandler({env:modern,fetchImpl:w.fetchImpl,now:()=>timestamp});
 assert.equal((await hook(wh())).status,200);
 for(const c of w.calls.filter(x=>x.path.includes('/babo_beta_orders_'))){assert.equal(c.headers.apikey,managedService);assert.equal(c.headers.Authorization,undefined);}
});
test('invalid managed secret or missing default fails closed, never uses publishable key as service role',async()=>{
 const t=transport(),codes=[];
 const h=createCheckoutHandler({env:env({SUPABASE_SERVICE_ROLE_KEY:undefined,SUPABASE_SECRET_KEYS:JSON.stringify({default:'sb_publishable_'+ 'p'.repeat(30)})}),fetchImpl:t.fetchImpl,now:()=>timestamp,report:code=>codes.push(code)});
 assert.equal((await h(req())).status,503);assert.deepEqual(codes,['config_server_key_format']);assert.equal(t.calls.length,0);
});
test('review inspection only uses scoped preflight and GETs, never reserves or credits',async()=>{
 const calls=[],reports=[];
 const pending={orderId:order,state:'review',priceCents:599};
 const fx=transport({preflight:{mode:'sandbox',eligible:true,enabled:true,pending,history:[{orderId:order,createdAt:new Date(timestamp-1000).toISOString()}]}});
 const fetchImpl=async(url,options)=>{
  const u=new URL(url);calls.push({path:u.pathname,method:options.method});
  if(u.pathname==='/v1/orders'){
   assert.equal(options.method,'GET');assert.equal(u.searchParams.get('external_reference'),order);
   return json({data:[{id:providerOrder,external_reference:order}],paging:{total:1}});
  }
  if(u.pathname==='/v1/orders/'+providerOrder)return json(created);
  return fx.fetchImpl(url,options);
 };
 const h=createCheckoutHandler({env:env(),fetchImpl,now:()=>timestamp,report:x=>reports.push(x)});
 const r=await h(req({action:'inspect_existing'}));
 assert.equal(r.status,202);assert.deepEqual(await r.json(),{state:'uncertain',orderId:order});
 assert.deepEqual(reports,['inspection_contract_matches','inspection_fields_app_match_search_app_absent_paid_zero_search_paid_absent_detail_created_url_canonical']);
 assert.ok(!calls.some(c=>/reserve|finish|receive/.test(c.path)));
});
test('inspection cannot search without existing scoped pending review',async()=>{
 const t=transport(),h=createCheckoutHandler({env:env(),fetchImpl:t.fetchImpl,now:()=>timestamp});
 assert.equal((await h(req({action:'inspect_existing'}))).status,409);
 assert.ok(!t.calls.some(c=>c.path==='/v1/orders'));
});
test('inspection reports only agreeing non-secret numeric application ID on verified sandbox order',async()=>{
 const reports=[],returnedApp='56789',record={...created,integration_data:{application_id:returnedApp}};
 const pending={orderId:order,state:'review',priceCents:599};
 const fx=transport({preflight:{mode:'sandbox',eligible:true,enabled:true,pending,history:[{orderId:order,createdAt:new Date(timestamp-1000).toISOString()}]}});
 const fetchImpl=async(url,options)=>{
  const u=new URL(url);
  if(u.pathname==='/v1/orders')return json({data:[{id:providerOrder,external_reference:order,integration_data:{application_id:returnedApp}}],paging:{total:1}});
  if(u.pathname==='/v1/orders/'+providerOrder)return json(record);
  return fx.fetchImpl(url,options);
 };
 const h=createCheckoutHandler({env:env(),fetchImpl,now:()=>timestamp,report:x=>reports.push(x)});
 assert.equal((await h(req({action:'inspect_existing'}))).status,202);
 assert.ok(reports.includes('inspection_verified_application_'+returnedApp));
 assert.ok(!reports.join(' ').includes(providerOrder));
});
test('new test orders fail closed until independent explicit gate enabled',async()=>{
 for(const gate of [undefined,'false','TRUE']){
  const t=transport(),reports=[];
  const h=createCheckoutHandler({env:env({BETA_RECHARGE_NEW_ORDERS_ENABLED:gate}),fetchImpl:t.fetchImpl,now:()=>timestamp,report:x=>reports.push(x)});
  assert.equal((await h(req())).status,503);
  assert.ok(reports.includes('new_orders_paused'));
  assert.ok(!t.calls.some(c=>/reserve|finish|receive|\/v1\/orders/.test(c.path)));
 }
});
