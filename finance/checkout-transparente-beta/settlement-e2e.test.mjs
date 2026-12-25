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

import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
test('isolated end-to-end: genuine verifier, simulated provider GET, PostgreSQL settlement and admin read', async t=>{
 const sql=new PGlite(); t.after(()=>sql.close());
 await sql.exec("create role anon; create role authenticated; set babo.transparent_test='offline-only';");
 await sql.exec(await readFile(new URL('./schema-lab.sql',import.meta.url),'utf8'));
 await sql.query('insert into transparent_beta_ledger.orders values($1,$2,$1,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
  [id,operationId,ref,cfg.applicationId,cfg.sellerId,100,599,oid,pid,new Date(r.createdAt),new Date(now+1800000)]);
 let remote=pending, reads=0;
 const lookup=async()=> (await sql.query('select count(*)::int n,coalesce(sum(coins),0)::int coins from transparent_beta_ledger.credits')).rows[0];
 const bank=makeSandboxClient(cfg,async(url,req)=>{
  assert.equal(req.method,'GET'); assert.equal(url,PROVIDER+'/'+oid); reads++;
  return Response.json(remote);
 });
 const db={findProviderOrder:async value=>value===oid?bound:null,credited:async()=>Boolean((await lookup()).n),
  settle:async (reservation,verified)=>(await sql.query('select transparent_beta_ledger.settle($1,$2,$3,$4,$5,$6,$7,$8,$9) as result',
   [reservation.id,verified.providerOrderId,verified.reference,reservation.applicationId,reservation.sellerId,verified.providerPaymentId,verified.cents,verified.status,new Date(verified.providerAt)])).rows[0].result,
  listAdmin:async()=>(await sql.query(`select o.id as "orderId",case when c.order_id is null then 'pending' else 'credited' end as status,o.coins,o.cents,
     o.opened_at as "openedAt",c.settled_at as "settledAt" from transparent_beta_ledger.orders o left join transparent_beta_ledger.credits c on c.order_id=o.id`)).rows};
 const svc=makeBetaService({cfg,bank,db,clock:()=>now,encodePng:async x=>(await QRCode.toDataURL(x)).split(',')[1],
  verifyOwner:async req=>({id:'owner-fixture',role:req.headers.get('x-test-role'),aal:req.headers.get('x-test-aal')})});
 function admin(role,aal){return svc(new Request('https://beta.example.test/admin/transactions',{headers:{'x-test-role':role,'x-test-aal':aal}}));}
 assert.equal((await svc(makeSignal(body,{secret:'incorrect-local-test-secret'}))).status,401);
 assert.equal((await svc(makeSignal({...body,application_id:'49531801581343'}))).status,401);
 assert.equal(reads,0);
 assert.equal((await svc(makeSignal())).status,200);
 assert.deepEqual(await lookup(),{n:0,coins:0});
 remote={...settled,integration_data:{application_id:'49531801581343'}};
 assert.equal((await svc(makeSignal())).status,503);
 assert.deepEqual(await lookup(),{n:0,coins:0});
 remote={...settled,total_paid_amount:'5.98'};
 assert.equal((await svc(makeSignal())).status,200);
 assert.deepEqual(await lookup(),{n:0,coins:0});
 remote=settled;
 const responses=await Promise.all(Array.from({length:8},()=>svc(makeSignal())));
 assert.ok(responses.every(x=>x.status===200));
 assert.deepEqual(await lookup(),{n:1,coins:100});
 assert.equal((await admin('owner','aal1')).status,403);
 assert.equal((await admin('member','aal2')).status,403);
 const payload=await (await admin('owner','aal2')).json();
 assert.equal(payload.data.length,1);
 assert.deepEqual(Object.keys(payload.data[0]).sort(),['cents','coins','openedAt','orderId','settledAt','status']);
 assert.equal(payload.data[0].status,'credited'); assert.equal(payload.data[0].cents,599); assert.equal(payload.data[0].coins,100);
 assert.equal((await sql.query("select count(*)::int n from transparent_beta_ledger.observations where result='credited'")).rows[0].n,1);
});
