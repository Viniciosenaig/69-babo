import {pixChecksum} from './pix-format.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {sandboxRequest,normalizeOrder,validateSandboxNotification,makeSandboxClient,PROVIDER} from './provider.mjs';
import {makeBetaService} from './beta-service.mjs';
import QRCode from 'qrcode';
const now=Date.parse('2026-12-24T23:00:00Z');
const oid='ORD01QACHECKOUTTEST99999999',pid='PAY01QAPIXTEST19999999999';
const oid2='ORD01QACHECKOUTTEST88888888';
const ref='fccc384b-7ea6-4a49-ad71-ec1c7a15d0bf', id='1eaaabcd-49ff-47e9-a01a-c5d9df5592e7', operationId='1fababca-7ec4-44d1-90b8-a3dcf1658764';
const cfg={environment:'sandbox',flow:'checkout_transparente_orders',enabled:true,dedicatedBetaProject:true,verifiedDedicatedTestApp:true,applicationId:'123456',sellerId:'345678',testToken:'APP_USR-fictional-fixture-without-credentials',webhookSecret:'fixture-only-verifier-secret-not-real'};
const r={id,environment:'sandbox',flow:cfg.flow,currency:'BRL',reference:ref,operationId,applicationId:cfg.applicationId,sellerId:cfg.sellerId,coins:100,cents:599,createdAt:now-1000};
const prefix='00020126580014br.gov.bcb.pix0136'+'00000000-0000-4000-8000-000000000000'+'52040000530398654045.995802BR5907FIXTURE6009SAO PAULO6304';
const brcode=prefix+pixChecksum(prefix);
const pending={id:oid,type:'online',processing_mode:'automatic',created_date:new Date(now-500).toISOString(),last_updated_date:new Date(now-100).toISOString(),external_reference:ref,
 integration_data:{application_id:cfg.applicationId},user_id:cfg.sellerId,total_amount:'5.99',
 status:'action_required',status_detail:'waiting_transfer',transactions:{payments:[{id:pid,amount:'5.99',status:'action_required',status_detail:'waiting_transfer',payment_method:{id:'pix',type:'bank_transfer',qr_code:brcode,qr_code_base64:''}}]}};
const settled=structuredClone(pending);Object.assign(settled,{status:'processed',status_detail:'accredited',total_paid_amount:'5.99'});
Object.assign(settled.transactions.payments[0],{status:'processed',status_detail:'accredited',paid_amount:'5.99'});
const bound={...r,providerOrderId:oid,providerPaymentId:pid};
const body={type:'order',live_mode:false,data:{id:oid},application_id:cfg.applicationId,user_id:cfg.sellerId};
function makeSignal(b=body,{t=now,kind='raw',secret=cfg.webhookSecret}={}){
 const ts=String(t),requestId='fixture-request-01', data=kind==='lower'?oid.toLowerCase():oid;
 const s=createHmac('sha256',secret).update('id:'+data+';request-id:'+requestId+';ts:'+ts+';').digest('hex');
 return new Request('https://beta.example.test/webhook?data.id='+oid+'&type=order',{method:'POST',headers:{'x-request-id':requestId,'x-signature':'ts='+ts+',v1='+s,'Content-Type':'application/json'},body:JSON.stringify(b)});
}
test('request is automatic, exactly one Pix of R$5.99, and APRO is the test payer',()=>{
 const q=sandboxRequest(r);assert.equal(q.idempotencyKey,ref);assert.notEqual(sandboxRequest({...r,reference:'33333333-3333-4333-8333-333333333333'}).idempotencyKey,q.idempotencyKey);
 assert.deepEqual(q.body.transactions.payments,[{amount:'5.99',expiration_time:'PT30M',payment_method:{id:'pix',type:'bank_transfer'}}]);
 assert.equal(q.body.payer.first_name,'APRO');assert.equal(q.body.processing_mode,'automatic');assert.equal(q.body.total_amount,'5.99');
 assert.equal(Object.hasOwn(q.body,'expiration_time'),false);assert.throws(()=>sandboxRequest({...r,environment:'production'}));
});
test('preserve case, verified signature required, independently enforce sandbox and identity',()=>{
 assert.equal(validateSandboxNotification(makeSignal(),body,cfg,now),oid);
 for(const v of [{...body,live_mode:true},{...body,application_id:'987'},{...body,user_id:'987'},{...body,data:{id:oid2}}])
  assert.throws(()=>validateSandboxNotification(makeSignal(v),v,cfg,now));
 for(const o of [{kind:'lower'},{t:now-301_000},{secret:'a-wrong-fixture-signature-secret'}])
  assert.throws(()=>validateSandboxNotification(makeSignal(body,o),body,cfg,now));
});
test('pending QR only from exact account, app, payment and immutable reservation',()=>{
 const o=normalizeOrder(pending,bound,{now});assert.equal(o.status,'pending');assert.equal(o.copyPaste,brcode);assert.ok(o.expiresAt);
 for(const mod of [{id:oid2},{user_id:'987'},{integration_data:{application_id:'987'}},{total_amount:'5.98'},{processing_mode:'manual'},{currency:'USD'},{live_mode:true},{external_reference:id}])
  assert.throws(()=>normalizeOrder({...pending,...mod},bound,{now}));
 const d=structuredClone(pending);d.transactions.payments[0].payment_method={id:'visa',type:'credit_card'};
 assert.throws(()=>normalizeOrder(d,bound,{now}));
 d.transactions.payments.push(pending.transactions.payments[0]);assert.throws(()=>normalizeOrder(d,bound,{now}));
});
test('only fully settled Pix can be a credit candidate, refunds/short-payment go to review',()=>{
 assert.equal(normalizeOrder(settled,bound,{now}).status,'credit_candidate');
 for(const change of [{total_paid_amount:'5.98'},{total_refunded_amount:'1.00'},{status:'cancelled'},{transactions:{payments:[{...settled.transactions.payments[0],paid_amount:'5.98'}]}}])
  assert.equal(normalizeOrder({...settled,...change},bound,{now}).status,'review');
});
test('never makes a provider call unless a dedicated test binding is verified',async()=>{
 let calls=0;const fake=async(u,opt)=>{calls++;assert.equal(u,PROVIDER);assert.equal(opt.redirect,'error');return Response.json(pending)};
 assert.throws(()=>makeSandboxClient({...cfg,verifiedDedicatedTestApp:false},fake));assert.throws(()=>makeSandboxClient({...cfg,environment:'production'},fake));
 const sc=makeSandboxClient(cfg,fake);await assert.rejects(sc.create({...r,applicationId:'987'},now));assert.equal(calls,0);
 assert.equal((await sc.create(r,now)).status,'pending');assert.equal(calls,1);
});
test('workflow: confirm first, show test QR in wallet, verified GET before credits, admins MFA',async()=>{
 let n=0,s=0,status=pending,row;const buyerId='test-person';
 const bank=makeSandboxClient(cfg,async(url,req)=>{assert.ok(url.startsWith(PROVIDER));if(req.method==='POST')n++;return Response.json(status)});
 const args={cfg,bank,clock:()=>now,encodePng:async text=>(await QRCode.toDataURL(text,{type:'image/png',errorCorrectionLevel:'M',margin:2,width:224})).split(',')[1],
  verifyBuyer:async req=>req.headers.get('x-test-buyer')?{id:buyerId,tester:true,sessionId:'fixture-session'}:null,
  verifyOwner:async req=>({id:'test-owner',role:'owner',aal:req.headers.get('x-test-aal')}),
  db:{reserve:async()=>row??r,bind:async(rr,x)=>row={...rr,providerOrderId:x.providerOrderId,providerPaymentId:x.providerPaymentId},
   findBuyerOrder:async(b,x)=>b===buyerId&&x===id?row:null,findProviderOrder:async x=>x===oid?row:null,
   credited:async()=>s>0,settle:async()=>{if(!s)s++;return 'credited'},listAdmin:async()=>[{orderId:id,status:'credited',coins:100,cents:599,qr:'must-not-leak'}]}};
 const svc=makeBetaService(args);
 const post=(p,authed=true)=>new Request('https://beta.example.test/orders',{method:'POST',headers:authed?{'x-test-buyer':'1'}:{},body:JSON.stringify(p)});
 assert.equal((await svc(post({operationId,coins:100,confirmed:true},false))).status,403);
 assert.equal((await svc(post({operationId,coins:100,confirmed:false}))).status,400);
 assert.equal((await svc(post({operationId,coins:100,confirmed:true,amount:1}))).status,400);
 const a=await svc(post({operationId,coins:100,confirmed:true}));assert.equal(a.status,201);
 const checkout=await a.json();assert.match(checkout.qrPngBase64,/^iVBOR/);assert.equal(checkout.copyPaste,brcode);assert.equal(checkout.status,'pending');
 assert.equal((await svc(makeSignal())).status,200);assert.equal(s,0);
 status=settled;assert.equal((await svc(makeSignal({...body,application_id:'999'}))).status,401);assert.equal(s,0);
 assert.equal((await svc(makeSignal())).status,200);assert.equal((await svc(makeSignal())).status,200);assert.equal(s,1);assert.equal(n,1);
 const st=await svc(new Request('https://beta.example.test/orders/'+id,{headers:{'x-test-buyer':'1'}}));assert.equal((await st.json()).status,'credited');
 assert.equal((await svc(new Request('https://beta.example.test/admin/transactions'))).status,403);
 const ad=await svc(new Request('https://beta.example.test/admin/transactions',{headers:{'x-test-aal':'aal2'}}));
 const tx=(await ad.json()).data[0];assert.equal(tx.cents,599);assert.equal(tx.qr,undefined);
 assert.equal((await makeBetaService({...args,cfg:{...cfg,environment:'production'}})(post({operationId,coins:100,confirmed:true}))).status,503);
});
