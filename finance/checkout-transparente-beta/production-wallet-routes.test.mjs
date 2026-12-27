import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import QRCode from 'qrcode';
import {createHmac} from 'node:crypto';
import {makeProductionWalletStack} from './production-wallet-stack.mjs';
import {pixChecksum} from './pix-format.mjs';
import {makeProductionPixRoutes} from './production-wallet-routes.mjs';
import {makePrivatePixReservations} from './production-reservations.mjs';
const buyerId='fbe93640-43c8-4e72-93fb-80ea3c90f3f0',other='cbe93640-43c8-4e72-93fb-80ea3c90f3f0';
const sessionId='1be93640-43c8-4e72-93fb-80ea3c90f3f0',operationId='2be93640-43c8-4e72-93fb-80ea3c90f3f0';
const operation2='3be93640-43c8-4e72-93fb-80ea3c90f3f0';
const mp='ORDABCDEFGHIJKLMNOPQRSTUVWXYZ',payment='PAYZYXWVUTSRQPONMLKJIHGFEDCBA';
const fixture='00020126580014br.gov.bcb.pix0136b76aa9c2-2ec4-4110-954e-ebfe34f05b6152040000530398654045.995802BR5912TESTPVBWOSBE6009Sao Paulo62240520mpqrinter715936942186304';
const copy=fixture+pixChecksum(fixture);
const cfg={environment:'production',enabled:true,releaseApproved:true,webhookAndCreditVerified:true,origin:'https://69babo.com.br',applicationId:'123',sellerId:'456'};
const baseOptions={config:cfg,accessToken:'fixture-only-no-provider-connection-012345678',verifyBuyer:async()=>({id:buyerId,sessionId,confirmed:true,eligible:true,email:'tester@example.invalid'}),renderQr:async q=>(await QRCode.toDataURL(q)).split(',')[1],reconcile:async()=>({kind:'credited'})};
const post=(body={},origin=cfg.origin)=>new Request('https://69babo.com.br/orders',{method:'POST',headers:{Origin:origin},body:JSON.stringify({coins:100,displayedCents:599,confirmed:true,operationId,...body})});
async function setup(t){
 const pg=new PGlite();t.after(()=>pg.close());
 await pg.exec(`create schema babo_internal;create role anon;create role authenticated;
 create table public.babo_recharge_orders(id uuid primary key default gen_random_uuid(),buyer_id uuid not null,coins integer not null,price_cents integer not null,
 status text not null,paid_at timestamptz,created_at timestamptz not null default now(),provider text,provider_payment_id text,unique(provider,provider_payment_id));
 create table public.babo_recharge_packages(coins integer primary key,price_cents integer not null,first_purchase_only boolean not null);
 insert into public.babo_recharge_packages values(100,599,true),(180,864,false);
 create table public.babo_recharge_credits(order_id uuid primary key references public.babo_recharge_orders(id));`);
 for(const f of ['production-credit-schema.candidate.sql','production-issuance-schema.candidate.sql'])await pg.exec(await readFile(new URL(f,import.meta.url),'utf8'));
 await pg.exec(await readFile(new URL('./production-release-gate.fixture.sql',import.meta.url),'utf8'));
 return {pg,db:makePrivatePixReservations(pg)};
}
function fakeBank({fault=''}={}){
 let reference=null;const calls=[];let method='pix',settled=false;
 const value=()=>({id:mp,type:'online',processing_mode:'automatic',external_reference:reference,created_date:new Date().toISOString(),user_id:'456',
 integration_data:{application_id:'123'},total_amount:'5.99',status:'action_required',status_detail:'waiting_transfer',
 transactions:{payments:[{id:payment,amount:'5.99',status:'action_required',status_detail:'waiting_transfer',
 date_of_expiration:new Date(Date.now()+30*60000).toISOString(),payment_method:{id:method,type:'bank_transfer',qr_code:copy}}]}});
 const transport=async(url,opt)=>{
  calls.push({url,method:opt.method});
  if(opt.method==='POST'){
   const b=JSON.parse(opt.body);reference=b.external_reference;
   assert.equal(opt.headers['X-Idempotency-Key'],reference);
   assert.deepEqual(b.transactions.payments,[{amount:'5.99',expiration_time:'PT30M',payment_method:{id:'pix',type:'bank_transfer'}}]);
   assert.equal(b.total_amount,'5.99');assert.equal(b.payer.email,'tester@example.invalid');
   if(fault==='timeout')throw Error('provider response lost');
   return Response.json(value(),{status:201});
  }
  assert.equal(url,'https://api.mercadopago.com/v1/orders/'+mp);
  if(fault==='card')method='visa';
  const o=value();
  if(fault==='seller')o.user_id='999';
  if(settled){o.status='processed';o.status_detail='accredited';o.total_paid_amount='5.99';Object.assign(o.transactions.payments[0],{status:'processed',status_detail:'accredited',paid_amount:'5.99'});}
  return Response.json(o);
 };
 return {transport,calls,settle(){settled=true;}};
}
test('release disabled means no route, no database and no bank request',async()=>{
 const handler=makeProductionPixRoutes({...baseOptions,config:{...cfg,webhookAndCreditVerified:false},verifyBuyer:()=>assert.fail('auth'),transport:()=>assert.fail('provider')});
 assert.equal((await handler(post())).status,503);
});
test('private ownership, confirmation, server price and exact provider QR before public response',async t=>{
 const {db,pg}=await setup(t), fake=fakeBank();
 const handler=makeProductionPixRoutes({...baseOptions,db,transport:fake.transport});
 assert.equal((await handler(post({},'https://unexpected.invalid'))).status,403);
 assert.equal((await handler(post({confirmed:false}))).status,400);
 assert.equal((await handler(post({displayedCents:1}))).status,409);
 const response=await handler(post()),data=await response.json();assert.equal(response.status,200);
 assert.equal(data.copyPaste,copy);assert.equal(data.priceCents,599);assert.ok(data.qrPngBase64.startsWith('iVBORw0KGgo'));
 assert.deepEqual(fake.calls.map(x=>x.method),['POST','GET','GET']);
 const otherHandler=makeProductionPixRoutes({...baseOptions,db,transport:()=>assert.fail('other buyer touched provider'),
  verifyBuyer:async()=>({...await baseOptions.verifyBuyer(),id:other})});
 assert.equal((await otherHandler(new Request('https://69babo.com.br/orders/'+data.orderId))).status,404);
 assert.equal((await pg.query("select count(*)::int n from public.babo_recharge_credits")).rows[0].n,0);
 assert.equal((await handler(post({operationId:operation2}))).status,409);
 assert.equal((await handler(post())).status,200);
 assert.equal(fake.calls.filter(x=>x.method==='POST').length,1);
});
test('provider disagreement does not disclose a QR or bind an unverified order',async t=>{
 for(const fault of ['seller','card']){
  const {db,pg}=await setup(t),fake=fakeBank({fault});
  const handler=makeProductionPixRoutes({...baseOptions,db,transport:fake.transport});
  const response=await handler(post());assert.equal(response.status,202);assert.ok(!Object.hasOwn(await response.json(),'copyPaste'));
  assert.equal((await pg.query("select count(*)::int n from babo_internal.pix_wallet_bindings")).rows[0].n,0);
 }
});
test('ambiguous emission is never retried as a new Pix',async t=>{
 const {db}=await setup(t),fake=fakeBank({fault:'timeout'});
 const handler=makeProductionPixRoutes({...baseOptions,db,transport:fake.transport});
 assert.equal((await handler(post())).status,503);
 assert.equal((await handler(post())).status,202);
 assert.equal((await handler(post({operationId:operation2}))).status,409);
 assert.equal(fake.calls.filter(x=>x.method==='POST').length,1);
});

test('authenticated wallet to single emitted Pix, signed webhook, private queue and canonical balance credit',async t=>{
 const {pg}=await setup(t),fake=fakeBank(),authOrigin='https://aaaaaaaaaaaaaaaaaaaa.supabase.co',secret='fixture-valid-signature-for-local-wallet-1234';
 for(const f of ['production-inbox-schema.candidate.sql','production-delivery-lease.candidate.sql'])
  await pg.exec(await readFile(new URL(f,import.meta.url),'utf8'));
 const c={iss:authOrigin+'/auth/v1',sub:buyerId,session_id:sessionId,role:'authenticated',exp:Date.now()/1000+600};
 const bearer='fixture-header-abcdef.'+Buffer.from(JSON.stringify(c)).toString('base64url')+'.fixture-signature-abcdef';
 const s=makeProductionWalletStack({
  config:{...cfg,bindingConfirmed:true,privateSettlementEnabled:true,publicOrdersEnabled:true},db:pg,authOrigin,
  publicAuthKey:'fixture-public-key-for-auth-test-1234',marketplaceToken:baseOptions.accessToken,webhookSecret:secret,
  checkBuyerEligibility:async x=>x.buyerId===buyerId&&x.sessionId===sessionId,renderQr:baseOptions.renderQr,
  transport:async (url,opt)=>url===authOrigin+'/auth/v1/user'
   ? Response.json({id:buyerId,email:'tester@example.invalid',email_confirmed_at:'2026-12-01T00:00:00Z',is_anonymous:false})
   : fake.transport(url,opt)
 });
 const r=await s.wallet(new Request('https://69babo.com.br/orders',{method:'POST',headers:{Origin:cfg.origin,Authorization:'Bearer '+bearer},
 body:JSON.stringify({confirmed:true,operationId,displayedCents:599,coins:100})}));
 assert.equal(r.status,200);const o=await r.json();assert.equal(o.copyPaste,copy);assert.equal(o.status,'pending');
 assert.equal((await pg.query("select count(*)::int n from public.babo_recharge_credits")).rows[0].n,0);
 fake.settle();
 const now=String(Date.now()),requestId='fixture-order-signed-confirmation';
 const digest=createHmac('sha256',secret).update('id:'+mp+';request-id:'+requestId+';ts:'+now+';').digest('hex');
 for(let i=0;i<2;i++){
  const valid=new Request('https://webhook.example.invalid/?type=order&data.id='+mp,{method:'POST',headers:{'x-request-id':requestId,'x-signature':'ts='+now+',v1='+digest},
  body:JSON.stringify({application_id:123,user_id:456,type:'order',action:'order.processed',live_mode:true,data:{id:mp,paid_amount:'50000.00'}})});
  assert.equal((await s.webhook(valid)).status,200);
 }
 assert.equal((await s.drain()).credited,1);assert.equal((await s.drain()).credited,0);
 const receipt=await s.wallet(new Request('https://69babo.com.br/orders/'+o.orderId,{headers:{Authorization:'Bearer '+bearer}}));
 assert.deepEqual(await receipt.json(),{status:'credited',orderId:o.orderId});
 assert.equal((await pg.query("select count(*)::int n from public.babo_recharge_credits")).rows[0].n,1);
});
