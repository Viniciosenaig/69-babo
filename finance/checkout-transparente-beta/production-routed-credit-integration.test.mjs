import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHmac} from 'node:crypto';
import {makeProductionDeliveryDrain} from './production-delivery-worker.mjs';
import {PGlite} from '@electric-sql/pglite';
import {makePrivateCreditWorker} from './production-credit.mjs';
import {makePrivateOrderInbox} from './production-inbox.mjs';
import {makeProductionOrderReceiver} from './production-webhook.mjs';
import {makeProductionReconciliation} from './production-reconciliation.mjs';
const order='ORDABCDEFGHIJKLMNOPQRSTUVWXYZ',payment='PAYZYXWVUTSRQPONMLKJIHGFEDCBA',provider='mercadopago_orders_pix';
const ref='286ee30f-aa37-4fb8-a490-e2a7cc26ae2e',buyer='dbe93640-43c8-4e72-93fb-80ea3c90f3f0';
const eligible=r=>({kind:'eligible_for_atomic_ledger',reference:r.reference,orderId:r.orderId,paymentId:r.paymentId,cents:r.cents});
async function fixture(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create schema babo_internal;create role anon;create role authenticated;
 create table public.babo_recharge_orders(id uuid primary key,buyer_id uuid not null,coins integer not null,price_cents integer not null,
 status text not null,paid_at timestamptz,provider text not null,provider_payment_id text not null,unique(provider,provider_payment_id));
 create table public.babo_recharge_credits(order_id uuid primary key references public.babo_recharge_orders(id));
 create function babo_internal.require_approved() returns trigger language plpgsql as $$
 begin if not exists(select 1 from public.babo_recharge_orders where id=new.order_id and status='approved') then raise exception 'not approved'; end if;return new;end $$;
 create trigger require_approved before insert on public.babo_recharge_credits for each row execute function babo_internal.require_approved();`);
 await db.exec(await readFile(new URL('./production-credit-schema.candidate.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('./production-release-gate.fixture.sql',import.meta.url),'utf8'));
 await db.query("insert into public.babo_recharge_orders values($1,$2,100,599,'pending',null,$3,$4)",[ref,buyer,provider,payment]);
 await db.query("insert into babo_internal.pix_wallet_bindings values($1,'production',$2,$3,'123','456')",[ref,order,payment]);
 return db;
}

test('signed notification to private inbox, independent provider read and one credit',async t=>{
 const db=await fixture(t);
 await db.exec(await readFile(new URL('./production-inbox-schema.candidate.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('./production-delivery-lease.candidate.sql',import.meta.url),'utf8'));
 const config={enabled:true,environment:'production',bindingConfirmed:true,applicationId:'123',sellerId:'456'};
 const secret='fixture-only-webhook-test-secret-123456';
 const receive=makeProductionOrderReceiver({configuration:config,webhookSecret:secret,inbox:makePrivateOrderInbox(db),clock:()=>1798164000000});
 const body={type:'order',application_id:'123',user_id:'456',live_mode:true,action:'order.processed',data:{id:order,paid_amount:'9999.00',status:'processed'}};
 const ts='1798164000000',reqid='fixture-req-200';
 const sig=createHmac('sha256',secret).update('id:'+order+';request-id:'+reqid+';ts:'+ts+';').digest('hex');
 for(let i=0;i<2;i++){
  const request=new Request('https://wallet.test/webhook?type=order&data.id='+order,{method:'POST',headers:{'x-signature':'ts='+ts+',v1='+sig,'x-request-id':reqid},body:JSON.stringify(body)});
  assert.equal((await receive(request)).status,200);
 }
 const {rows}=await db.query("select external_order_id as id from babo_internal.pix_wallet_delivery_inbox");
 assert.deepEqual(rows,[{id:order}]);
 assert.equal((await db.query("select count(*)::int as n from public.babo_recharge_credits")).rows[0].n,0);
 let state='pending';
 const providerLookup=makeProductionReconciliation({config,accessToken:'fixture-only-no-provider-connection-012345678',transport:async(url,opt)=>{
  assert.equal(url,'https://api.mercadopago.com/v1/orders/'+order);assert.equal(opt.method,'GET');
  const settled=state==='accredited';
  const status=settled?'processed':'action_required',detail=settled?'accredited':'waiting_transfer';
  return Response.json({type:'online',processing_mode:'automatic',live_mode:true,country_code:'BRA',id:order,user_id:'456',integration_data:{application_id:'123'},external_reference:ref,total_amount:'5.99',total_paid_amount:settled?'5.99':'0.00',status,status_detail:detail,transactions:{payments:[{id:payment,amount:'5.99',paid_amount:settled?'5.99':'0.00',status,status_detail:detail,payment_method:{id:'pix',type:'bank_transfer'}}]}});
 }});
 const worker=makePrivateCreditWorker({enabled:true,db,reconcile:providerLookup});
 const drain=makeProductionDeliveryDrain({db,creditWorker:worker,enabled:true});
 assert.equal((await drain(1)).deferred,1);
 state='accredited';
 await db.exec("update babo_internal.pix_wallet_delivery_inbox set due_at=clock_timestamp() where state='ready'");
 assert.equal((await drain(1)).credited,1);
 assert.equal((await drain(1)).claimed,0);
 assert.equal((await worker(rows[0].id)).kind,'already_credited');
 assert.equal((await db.query("select count(*)::int as n from public.babo_recharge_credits")).rows[0].n,1);
});
