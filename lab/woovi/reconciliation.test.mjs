import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {handler} from '../../supabase/functions/beta-woovi-pix/core.mjs';
const keys=generateKeyPairSync('rsa',{modulusLength:2048});
const root='https://qbqwppcpihcunmdbcodv.supabase.co';
const vendor='https://api.woovi-sandbox.com';
const base=root+'/functions/v1/beta-woovi-pix';
const id=randomUUID(), tx='transaction-fixture-1', e2e='E12345678'+'x'.repeat(23);
const envs={SUPABASE_URL:root,WOOVI_BETA_ENABLED:'true',WOOVI_SANDBOX_APP_ID:'fixture-app',WOOVI_SANDBOX_PUBLIC_KEY:keys.publicKey.export({type:'spki',format:'pem'}),WOOVI_SANDBOX_RECIPIENT_PIX_KEY:'fixture-key',SUPABASE_SERVICE_ROLE_KEY:'fixture-service',WOOVI_BETA_OPERATOR_KEY:'fixture-operator-key-not-a-real-key',WOOVI_BETA_RECOVERY_KEY:'a'.repeat(64)};
const post=(route,body,headers={})=>new Request(base+route,{method:'POST',body:JSON.stringify(body),headers});
const signed=(event)=>{const body=JSON.stringify(event);return new Request(base+'/webhook/woovi',{method:'POST',body,headers:{'x-webhook-signature':sign('sha256',Buffer.from(body),keys.privateKey).toString('base64')}})};
const done={event:'OPENPIX:CHARGE_COMPLETED',account:{environment:'TESTING'},charge:{correlationID:id,status:'COMPLETED',value:599},pix:{endToEndId:e2e,value:599}};
const pulse={event:'OPENPIX:CHARGE_COMPLETED',data_criacao:'2026-12-30T16:53:15.399Z',evento:'teste_webhook'};
function lab({refunds=[],refundStatus=200,txMatch=true,paymentId=e2e,namedService=false}={}){
 let credits=0, refundsReads=0, created=0;
 const fn=handler({env:k=>k==='SUPABASE_SECRET_KEYS'&&namedService?JSON.stringify({beta_backend_20261230:'sb_secret_'+'a'.repeat(32),default:'sb_secret_'+'b'.repeat(32)}):envs[k],transport:async(url,opt)=>{
  if(namedService&&url.startsWith(root)){assert.equal(opt.headers.apikey,'sb_secret_'+'a'.repeat(32));assert.equal(opt.headers.Authorization,undefined);}
  if(url===root+'/rest/v1/rpc/beta_woovi_order')return Response.json({id,coins:100,amount:599,provider:'woovi-sandbox',transactionId:tx});
  if(url===root+'/rest/v1/rpc/beta_woovi_bind')return Response.json(true);
  if(url===root+'/rest/v1/rpc/beta_woovi_credit'){credits++;return Response.json('credited')}
  assert.equal(opt.redirect,'error');assert.equal(opt.headers.Authorization,envs.WOOVI_SANDBOX_APP_ID);
  if(url===vendor+'/api/v1/charge/'+id)return Response.json({charge:{correlationID:id,value:599,pixKey:'fixture-key',transactionID:tx,status:'COMPLETED'}});
  if(url===vendor+'/api/v1/transaction/'+paymentId)return Response.json({transaction:{type:'PAYMENT',endToEndId:paymentId,value:599,charge:{correlationID:txMatch?id:randomUUID()}}});
  if(url===vendor+'/api/v1/charge/'+id+'/refund'){refundsReads++;assert.equal(opt.method,'GET');return Response.json({refunds},{status:refundStatus});}
  if(opt.method==='POST')created++;
  assert.fail('unexpected '+url);
 }});
 return {fn,stats:()=>({credits,refundsReads,created})};
}
test('signed registration with observed marker is acknowledged under probe-only mode, without API or SQL',async()=>{
 const fn=handler({env:k=>({...envs,WOOVI_BETA_ENABLED:'false',WOOVI_BETA_REGISTRATION_PROBE:'true'})[k],transport:async()=>assert.fail('external call')});
 assert.equal((await fn(signed(pulse))).status,200);
 assert.equal((await fn(signed({...pulse,evento:'outro'}))).status,503);
 assert.equal((await fn(signed({...pulse,charge:{}}))).status,503);
 assert.equal((await fn(post('/webhook/woovi',pulse))).status,401);
 assert.equal((await fn(post('',{orderId:id}))).status,503);
});
test('root and /pix/woovi require the same operator secret',async()=>{
 const fn=handler({env:k=>envs[k],transport:async()=>assert.fail('external call')});
 for(const route of ['','/','/pix/woovi'])assert.equal((await fn(post(route,{orderId:id}))).status,401);
});
test('verified payment queries charge refund list before settlement',async()=>{
 const l=lab();assert.equal((await l.fn(signed(done))).status,200);assert.deepEqual(l.stats(),{credits:1,refundsReads:1,created:0});
});
for(const [label,options] of [['pending refund',{refunds:[{status:'IN_PROCESSING',value:1}]}],['confirmed refund',{refunds:[{status:'CONFIRMED',value:599}]}],['unavailable refund list',{refundStatus:403}],['malformed refund list',{refunds:null}],['mismatched transaction',{txMatch:false}]]){
 test(label+' never settles',async()=>{const l=lab(options);assert.equal((await l.fn(signed(done))).status,503);assert.equal(l.stats().credits,0)});
}

const shortId='E555202612301721AbCdEf12345';
const shortEvent={...done,pix:{...done.pix,endToEndId:shortId}};
test('signed short Sandbox payment ID is independently verified',async()=>{
 const l=lab({paymentId:shortId});assert.equal((await l.fn(signed(shortEvent))).status,200);
 assert.deepEqual(l.stats(),{credits:1,refundsReads:1,created:0});
});
test('invalid short ID never reaches settlement',async()=>{
 const l=lab();assert.equal((await l.fn(signed({...shortEvent,pix:{...shortEvent.pix,endToEndId:'E556202612301721AbCdEf12345'}}))).status,503);assert.equal(l.stats().credits,0);
});
test('privileged recovery shares the same refund and provider checks',async()=>{
 const l=lab({paymentId:shortId});const body={action:'reconcile',orderId:id,endToEndId:shortId};
 assert.equal((await l.fn(post('',body))).status,401);
 const auth={authorization:'Bearer '+envs.SUPABASE_SERVICE_ROLE_KEY};
 assert.equal((await l.fn(post('',body,auth))).status,200);
 assert.equal(l.stats().credits,1);assert.equal(l.stats().refundsReads,1);
 const blocked=lab({paymentId:shortId,refunds:[{status:'CONFIRMED',value:599}]});
 assert.equal((await blocked.fn(post('',body,auth))).status,503);assert.equal(blocked.stats().credits,0);
});

test('dedicated recovery key cannot create charges or bypass provider checks',async()=>{
 const l=lab({paymentId:shortId}), body={action:'reconcile',orderId:id,endToEndId:shortId};
 const auth={'x-woovi-recovery':envs.WOOVI_BETA_RECOVERY_KEY};
 assert.equal((await l.fn(post('',body,{'x-woovi-recovery':'b'.repeat(64)}))).status,401);
 assert.equal((await l.fn(post('/pix/woovi',{orderId:id},auth))).status,401);
 assert.equal((await l.fn(post('',{orderId:id},auth))).status,400);
 assert.equal((await l.fn(post('/webhook/woovi',done,auth))).status,401);
 assert.equal(l.stats().credits,0);
 assert.equal((await l.fn(post('',body,auth))).status,200);
 assert.deepEqual(l.stats(),{credits:1,refundsReads:1,created:0});
 const blocked=lab({paymentId:shortId,refunds:[{status:'CONFIRMED',value:599}]});
 assert.equal((await blocked.fn(post('',body,auth))).status,503);assert.equal(blocked.stats().credits,0);
});

test('named backend credential is preferred and legacy/default is not transmitted',async()=>{
 const l=lab({paymentId:shortId,namedService:true});
 const r=await l.fn(post('',{action:'reconcile',orderId:id,endToEndId:shortId},{'x-woovi-recovery':envs.WOOVI_BETA_RECOVERY_KEY}));
 assert.equal(r.status,200);assert.equal((await r.json()).backendKey,'named');assert.equal(l.stats().credits,1);
});

test('signed payment events without the exact testing environment never reach the database or provider',async()=>{
 let calls=0; const diagnostics=[];
 const fn=handler({env:k=>envs[k],transport:async()=>{calls++;throw Error('unexpected external call');},diagnostic:code=>diagnostics.push(code)});
 for(const account of [undefined,{}, {environment:'PRODUCTION'}, {environment:'testing'}]){
  const r=await fn(signed({...done,account}));
  assert.equal(r.status,503);
 }
 assert.equal(calls,0);
});


test('only an unbound order and an exact Sandbox absence allow a new charge',async()=>{
 const missing={error:'Cobrança não encontrada'};
 for(const [status,body,bound,expected] of [
   [400,missing,false,1],[400,missing,true,0],[404,null,true,0],
   [400,{...missing,code:'INVALID'},false,0],[400,{error:'invalid'},false,0],
   [403,missing,false,0],[500,missing,false,0],[400,null,false,0]
 ]){
  let creates=0;
  const fn=handler({env:k=>envs[k],diagnostic:()=>{},transport:async(url,opt)=>{
   if(url===root+'/rest/v1/rpc/beta_woovi_order')return Response.json({id,coins:100,amount:599,provider:'woovi-sandbox',transactionId:bound?tx:null});
   if(url===vendor+'/api/v1/charge/'+id)return body?Response.json(body,{status}):new Response('invalid',{status});
   if(url===vendor+'/api/v1/charge'&&opt.method==='POST'){
    creates++;return Response.json({charge:{correlationID:id,transactionID:tx,value:599,pixKey:'fixture-key',status:'ACTIVE',brCode:'000201'+'x'.repeat(30),qrCodeImage:vendor+'/openpix/charge/brcode/image/fixture.png'}});
   }
   if(url===root+'/rest/v1/rpc/beta_woovi_bind')return Response.json(true);
   assert.fail('unexpected request');
  }});
  const r=await fn(post('/pix/woovi',{orderId:id},{Authorization:'Bearer '+envs.WOOVI_BETA_OPERATOR_KEY}));
  assert.equal(r.status,expected?200:503);assert.equal(creates,expected);
 }
});
