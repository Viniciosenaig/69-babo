import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { wooviLab } from './charge.mjs';
const {PGlite} = await import(process.env.WOOVI_PGLITE || '@electric-sql/pglite');
const keys = generateKeyPairSync('rsa',{modulusLength:2048});
const pub = keys.publicKey.export({format:'pem',type:'spki'});
const order = {id:randomUUID(),buyer:randomUUID(),amount:599,coins:100,provider:'woovi-sandbox',transactionId:'synthetic-txn-001'};
const e2e = 'E12345678' + 'a'.repeat(23);
const done = {event:'OPENPIX:CHARGE_COMPLETED',charge:{correlationID:order.id,transactionID:order.transactionId,value:599,status:'COMPLETED'},pix:{endToEndId:e2e,value:599}};
const charge = {...done.charge,pixKey:'sandbox-dummy-key'};
const payment = {endToEndId:e2e,transactionId:order.transactionId,value:599,currency:'BRL',refunds:[]};
function wire(evt=done) {
  const raw=Buffer.from(JSON.stringify(evt));
  return [raw,sign('sha256',raw,keys.privateKey).toString('base64')];
}
function stub(changes={}) {
  return wooviLab({appId:'mock',publicKey:pub,recipientPixKey:charge.pixKey,lookup:async()=>order,
    transport:async()=>Response.json({charge}),readPayment:async()=>payment,settle:async()=>assert.fail('unexpected credit'),...changes});
}
test('QR / copy-paste creation has no payer email or other personal fields',async()=>{
  const client=stub({transport:async(url,opts)=>{
    assert.equal(url,'https://api.woovi-sandbox.com/api/v1/charge');
    assert.equal(opts.redirect,'error');
    assert.deepEqual(JSON.parse(opts.body),{correlationID:order.id,value:599});
    return Response.json({charge:{...charge,status:'ACTIVE',brCode:'000201'+ 'Q'.repeat(24),qrCodeImage:url.replace('/api/v1/charge','/openpix/charge/brcode/image/synthetic.png')}});
  }});
  const out=await client.create(order);
  assert.match(out.brCode,/^000201/);
  assert.match(out.qrCodeImage,/woovi-sandbox/);
  assert.equal(Object.keys(out).length,3);
});
test('missing signature or altered raw bytes cannot reach provider or ledger',async()=>{
  const [raw,sig]=wire();
  const client=stub({transport:async()=>assert.fail('unexpected lookup')});
  await assert.rejects(client.webhook(raw,''),{code:'invalid_signature'});
  await assert.rejects(client.webhook(Buffer.concat([raw,Buffer.from(' ')]),sig),{code:'invalid_signature'});
});
test('a non-completion event cannot settle',async()=>{
  assert.equal(await stub().webhook(...wire({...done,event:'OPENPIX:CHARGE_EXPIRED'})),'ignored');
});
test('mismatched amount, reference, receiver, transaction and status fail closed',async()=>{
  for (const bad of [{value:100},{correlationID:randomUUID()},{pixKey:'wrong'},{transactionID:'different-txn'},{status:'ACTIVE'}]){
    await assert.rejects(stub({transport:async()=>Response.json({charge:{...charge,...bad}})}).webhook(...wire()));
  }
});
test('refund, wrong currency or missing canonical payment evidence fail closed',async()=>{
  for(const p of [null,{...payment,refunds:[{}]},{...payment,currency:'USD'},{...payment,endToEndId:'other'}]){
    await assert.rejects(stub({readPayment:async()=>p}).webhook(...wire()),{code:'not_confirmed'});
  }
});
test('other providers and creation with mismatched account are refused',async()=>{
  await assert.rejects(stub().create({...order,provider:'mercado-pago'}),{code:'order'});
  await assert.rejects(stub({transport:async()=>Response.json({charge:{...charge,pixKey:'other'}})}).create(order),{code:'mismatch'});
});
test('eight replayed confirmations result in a single immutable 100-coin credit',async()=>{
  const db = new PGlite();
  try{
    await db.exec(await readFile(new URL('./credit-rehearsal.sql',import.meta.url),'utf8'));
    await db.query('insert into woovi_orders values($1,$2,$3,$4,$5)',[order.id,order.buyer,599,100,order.transactionId]);
    const settle=async p=>(await db.query('select woovi_credit($1,$2,$3,$4) s',[p.orderId,p.amount,p.transactionId,p.endToEndId])).rows[0].s;
    const client=stub({settle,transport:async(u,o)=>{
      assert.equal(u,'https://api.woovi-sandbox.com/api/v1/charge/'+order.id);assert.equal(o.method,'GET');return Response.json({charge});
    }});
    const results=await Promise.all(Array.from({length:8},()=>client.webhook(...wire())));
    assert.equal(results.filter(x=>x==='credited').length,1);
    assert.equal(results.filter(x=>x==='already_credited').length,7);
    const tally=(await db.query('select count(*)::int as entries,sum(coins)::int as coins from woovi_credits')).rows[0];
    assert.deepEqual(tally,{entries:1,coins:100});
    const next=randomUUID();
    await db.query('insert into woovi_orders values($1,$2,$3,$4,$5)',[next,randomUUID(),599,100,'synthetic-txn-002']);
    await assert.rejects(settle({orderId:next,amount:599,transactionId:'synthetic-txn-002',endToEndId:e2e}),/credit conflict/);
  }finally{await db.close();}
});
