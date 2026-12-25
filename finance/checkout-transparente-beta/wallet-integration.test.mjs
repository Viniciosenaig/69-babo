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


import {mountPixBeta} from './pix-wallet-beta.mjs';
test('wallet -> sandbox service -> QR clipboard -> confirmation -> one simulated credit', async t=>{
 let row,remote,posts=0,balance=0,timer,clipboard='',accepted=false;
 const clock=Date.now();
 const timestamp=x=>({...x,created_date:new Date(clock-500).toISOString(),last_updated_date:new Date(clock-100).toISOString()});
 remote=timestamp(pending);
 const bank=makeSandboxClient(cfg,async(url,req)=>{
  if(req.method==='POST'){posts++;assert.equal(url,PROVIDER);assert.equal(req.headers['X-Idempotency-Key'],operationId);const x=JSON.parse(req.body);
   assert.equal(x.total_amount,'5.99');assert.deepEqual(x.transactions.payments.map(p=>p.payment_method),[{id:'pix',type:'bank_transfer'}]);}
  else{assert.equal(req.method,'GET');assert.equal(url,PROVIDER+'/'+oid);}
  return Response.json(remote);
 });
 const db={reserve:async({buyer,coins})=>{assert.equal(buyer.id,id);assert.equal(coins,100);return row??{...r,createdAt:clock-1000};},
  bind:async(o,s)=>row={...o,providerOrderId:s.providerOrderId,providerPaymentId:s.providerPaymentId},
  findProviderOrder:async v=>v===oid?row:null,findBuyerOrder:async(b,i)=>b===id&&i===id?row:null,
  credited:async()=>balance>0,settle:async(o,s)=>{assert.equal(o.id,id);assert.equal(s.cents,599);assert.equal(s.providerPaymentId,pid);assert.equal(s.status,'credit_candidate');balance||=o.coins;return 'credited';}};
 const svc=makeBetaService({cfg,bank,db,clock:()=>clock,verifyBuyer:async x=>x.headers.get('authorization')==='Bearer fixture'?{id,tester:true,sessionId:'fixture-session'}:null,encodePng:async x=>(await QRCode.toDataURL(x)).split(',')[1]});
 class E{constructor(){this.listeners={};this.children=[];this.style={};this.ownerDocument=doc;}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,f){this.listeners[k]=f;}removeEventListener(k){delete this.listeners[k];}remove(){}}
 const doc={createElement:()=>new E()},root=new E(),button=new E(),evt={preventDefault(){}};
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator'),priorTimeout=globalThis.setTimeout,priorClear=globalThis.clearTimeout;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async v=>{clipboard=v;}}}});
 globalThis.setTimeout=f=>{timer=f;return 1;};globalThis.clearTimeout=()=>{timer=undefined;};
 t.after(()=>{globalThis.setTimeout=priorTimeout;globalThis.clearTimeout=priorClear;if(original)Object.defineProperty(globalThis,'navigator',original);else delete globalThis.navigator;});
 const request=async(path,expected,body)=>{const q=await svc(new Request('https://beta.example.test'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer fixture'},body:body?JSON.stringify(body):undefined}));assert.equal(q.status,expected);return q.json();};
 const cleanup=mountPixBeta({root,button,coins:100,environment:'sandbox',confirm:()=>accepted,getOperationId:()=>operationId,createOrder:b=>request('/orders',201,b),readOrder:x=>request('/orders/'+x.orderId,200)});
 assert.equal((await svc(new Request('https://beta.example.test/orders/'+id))).status,403);
 await button.listeners.click(evt);assert.equal(posts,0);accepted=true;await button.listeners.click(evt);assert.equal(posts,1);
 const [note,media]=root.children[0].children;
 assert.match(media.children[0].src,/^data:image\/png;base64,iVBOR/);assert.equal(media.children[1].textContent,brcode);
 await media.children[2].listeners.click(evt);assert.equal(clipboard,brcode);
 await timer();assert.equal(balance,0);
 remote=timestamp(settled);assert.equal((await svc(makeSignal(body,{t:clock}))).status,200);
 await timer();assert.equal(note.textContent,'Moedas de teste creditadas.');assert.equal(timer,undefined);assert.equal(media.children.length,0);
 assert.equal((await svc(makeSignal(body,{t:clock}))).status,200);assert.equal(balance,100);cleanup();
});
