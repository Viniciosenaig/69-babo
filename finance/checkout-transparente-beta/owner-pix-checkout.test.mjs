
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pixChecksum} from './pix-format.mjs';
import {makeOwnerPixCheckout} from './owner-pix-checkout.mjs';
const owner='11111111-1111-4111-8111-111111111111', other='11111111-1111-4111-8111-111111111112';
const ref='22222222-2222-4222-8222-222222222222', operation='33333333-3333-4333-8333-333333333333';
const order='ORD01QAOWNERONLY0000000000000', pay='PAY01QAOWNERONLY0000000000000';
const prefix='00020126580014br.gov.bcb.pix0136'+'00000000-0000-4000-8000-000000000000'+'52040000530398654045.995802BR5907FIXTURE6009SAO PAULO6304';
const qr=prefix+pixChecksum(prefix);
const config={project:'kbaesuwpsrbnijtfepfz',mode:'production_owner_pilot',armed:true,credentialsVerifiedOutOfBand:true,providerBindingVerifiedOutOfBand:true,
 ownerId:owner,applicationId:'123',sellerId:'456',stopAt:10_000,token:'APP_USR-fictional-not-a-real-provider-credential'};
const base={reference:ref,ownerId:owner,cents:599,coins:100,appId:'123',sellerId:'456',currency:'BRL',providerOrderId:null,providerPaymentId:null};
const pending={id:order,user_id:'456',live_mode:true,type:'online',processing_mode:'automatic',external_reference:ref,integration_data:{application_id:'123'},total_amount:'5.99',total_paid_amount:'0',status:'action_required',status_detail:'waiting_transfer',transactions:{payments:[
  {id:pay,amount:'5.99',status:'action_required',status_detail:'waiting_transfer',payment_method:{id:'pix',type:'bank_transfer',qr_code:qr}}
]}};
const settled=structuredClone(pending);Object.assign(settled,{status:'processed',status_detail:'accredited',total_paid_amount:'5.99'});
Object.assign(settled.transactions.payments[0],{status:'processed',status_detail:'accredited',paid_amount:'5.99'});
function setup(overrides={}){
 let post=0,get=0,credits=0,frozen=0,record,op,remote=pending,declineNext=false,now=0;
 const store={
  async findForOwner(x){return x===owner?record:null;},
  async reserveOnlyOnce(x){assert.equal(x.ownerId,owner);assert.equal(x.cents,599);assert.equal(x.coins,100);if(op&&op!==x.operationId)return null;op=x.operationId;return record??=structuredClone(base);},
  async bindProviderOrder(r,d){record={...r,providerOrderId:d.providerOrderId,providerPaymentId:d.providerPaymentId};return record;},
  async flagReview(r){frozen++;record={...r,reviewRequired:true};},
  async applyCanonicalCredit(r,d){assert.equal(r.ownerId,owner);assert.equal(d.cents,599);assert.equal(d.state,'confirmed');if(!credits)credits++;return true;},
 };
 const verifyBuyer=async req=>({id:req.headers.get('x-fixture-buyer')??owner,role:req.headers.get('x-fixture-role')??'owner',aal:req.headers.get('x-fixture-aal')??'aal2',sessionId:ref,email:'fixture@example.test'});
 const fetchImpl=async(url,req)=>{
  if(req.method==='POST'){
   post++;
   assert.equal(url,'https://api.mercadopago.com/v1/orders');assert.equal(req.headers['X-Idempotency-Key'],ref);
   const b=JSON.parse(req.body);assert.equal(b.total_amount,'5.99');assert.equal(b.external_reference,ref);
   assert.equal(b.transactions.payments.length,1);assert.deepEqual(b.transactions.payments[0].payment_method,{id:'pix',type:'bank_transfer'});
   if(declineNext){declineNext=false;throw Error('lost fixture response');}
  }else{get++;assert.equal(url,'https://api.mercadopago.com/v1/orders/'+order);}
  return Response.json(remote);
 };
 const svc=makeOwnerPixCheckout({cfg:{...config,...overrides},verifyBuyer,store,clock:()=>now,fetchImpl});
 return {svc,setRemote:o=>{remote=o;},stats:()=>({post,get,credits,frozen}),timeout:()=>{declineNext=true;},expire:()=>{now=20_000;}};
}
const post=(headers={},extra={})=>new Request('https://owner.invalid/pix',{method:'POST',body:JSON.stringify({confirmed:true,operationId:operation,...extra}),headers});
const read=()=>new Request('https://owner.invalid/pix');
test('a test credential/config and unauthorized visitors cannot reach the provider',async()=>{
 for(const bad of [{providerBindingVerifiedOutOfBand:false},{credentialsVerifiedOutOfBand:false},{armed:false},{project:'beta'}]){
  const x=setup(bad);assert.equal((await x.svc(post())).status,503);assert.equal(x.stats().post,0);
 }
 const x=setup();
 for(const h of [{'x-fixture-buyer':other},{'x-fixture-role':'member'},{'x-fixture-aal':'aal1'}])assert.equal((await x.svc(post(h))).status,403);
 assert.equal((await x.svc(post({},{amount:1}))).status,400);assert.equal(x.stats().post,0);
});
test('one Pix only: independently validate the new order, then credit once after authenticated confirmation',async()=>{
 const x=setup();const pendingReply=await x.svc(post());assert.equal(pendingReply.status,200);
 assert.deepEqual(await pendingReply.json(),{reference:ref,status:'pending',pixCopyPaste:qr});assert.deepEqual(x.stats(),{post:1,get:1,credits:0,frozen:0});
 assert.equal((await x.svc(post({},{operationId:'33333333-3333-4333-8333-333333333334'}))).status,409);
 x.setRemote(settled);
 for(let i=0;i<3;i++)assert.equal((await (await x.svc(read())).json()).status,'credited');
 assert.deepEqual(x.stats(),{post:1,get:4,credits:1,frozen:0});
});
test('wrong application, receiver, amount or known Sandbox mode never yield a QR or credit',async()=>{
 for(const d of [{...pending,integration_data:{application_id:'999'}},{...pending,user_id:'999'},{...pending,total_amount:'5.98'},{...pending,live_mode:false},{...pending,id:'ORDTST00000000000000000000000001'}]){
  const x=setup();x.setRemote(d);const reply=await x.svc(post());assert.equal(reply.status,409);assert.equal(Object.hasOwn(await reply.json(),'pixCopyPaste'),false);
  assert.deepEqual(x.stats(),{post:1,get:0,credits:0,frozen:1});
 }
});
test('transport failure leaves the same reference; closed checkout can settle an already-bound order but cannot issue a new one',async()=>{
 const x=setup();x.timeout();assert.equal((await x.svc(post())).status,503);
 assert.equal((await x.svc(post({},{operationId:'33333333-3333-4333-8333-333333333334'}))).status,409);
 assert.equal((await x.svc(post())).status,200);assert.equal(x.stats().post,2);
 x.expire();assert.equal((await x.svc(post())).status,503);
 assert.equal(Object.hasOwn(await (await x.svc(read())).json(),'pixCopyPaste'),false);
 x.setRemote(settled);assert.equal((await (await x.svc(read())).json()).status,'credited');assert.equal(x.stats().credits,1);
});

import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {makeCanonicalOwnerStore} from './owner-pix-canonical-store.mjs';
test('canonical-shaped database: Pix approval makes the wallet credit appear exactly once',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role anon; create role authenticated; set babo.transparent_test='offline-only';
  create table public.babo_recharge_packages(coins int primary key,price_cents int,first_purchase_only bool);
  insert into public.babo_recharge_packages values(100,599,true);
  create table public.babo_recharge_orders(id uuid primary key,buyer_id uuid,coins int,price_cents int,status text,provider text,provider_payment_id text,paid_at timestamptz,unique(provider,provider_payment_id),check((provider is null)=(provider_payment_id is null)));
  create table public.babo_recharge_credits(order_id uuid primary key references public.babo_recharge_orders,credited_at timestamptz not null default now());
  create function enforce_approved() returns trigger language plpgsql as $$begin
   if not exists(select 1 from public.babo_recharge_orders where id=new.order_id and status='approved') then raise exception 'Unapproved recharge';end if;return new;
  end$$;
  create trigger approval before insert on public.babo_recharge_credits for each row execute function enforce_approved();
 `);
 const ddl=await readFile(new URL('./owner-pix-store-lab.sql',import.meta.url),'utf8');await db.exec(ddl);
 await db.query("insert into babo_owner_pix_pilot.slot(owner_id,reference,price_cents,coins,app_id,receiver_id,activated,claimed_until) values($1,$2,599,100,'123','456',true,clock_timestamp()+interval '15 minutes')",[owner,ref]);
 let provider=pending,postCount=0;
 const app=makeOwnerPixCheckout({cfg:config,clock:()=>0,store:makeCanonicalOwnerStore({db}),
 verifyBuyer:async()=>({id:owner,role:'owner',aal:'aal2',sessionId:ref,email:'fixture@example.test'}),
 fetchImpl:async (u,req)=>{if(req.method==='POST')postCount++;return Response.json(provider);}});
 assert.equal((await app(post())).status,200);
 const credits=async()=>(await db.query("select coalesce(sum(o.coins),0)::int coins, count(*)::int as entries from public.babo_recharge_credits c join public.babo_recharge_orders o on o.id=c.order_id where o.buyer_id=$1",[owner])).rows[0];
 assert.deepEqual(await credits(),{coins:0,entries:0});
 provider=settled;assert.ok((await Promise.all([app(read()),app(read()),app(read())])).every(x=>x.status===200));
 assert.deepEqual(await credits(),{coins:100,entries:1});assert.equal(postCount,1);
 assert.equal((await db.query('select status from public.babo_recharge_orders')).rows[0].status,'approved');
 const audit=(await db.query('select phase,returned_application_id,paid_cents::int paid_cents from babo_owner_pix_pilot.observations order by id')).rows;
 assert.deepEqual(audit,[{phase:'creation',returned_application_id:'123',paid_cents:0},{phase:'confirmation',returned_application_id:'123',paid_cents:0},{phase:'confirmation',returned_application_id:'123',paid_cents:599}]);
});
