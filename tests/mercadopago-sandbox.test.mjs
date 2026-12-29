import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {authenticatedPaymentEvent,readSandboxPayment,evaluateSandboxSettlement,exactCents} from '../finance/mercadopago-sandbox.mjs';

const id='30123', collector='555555', now=1797660000, secret='fixture-only-secret-never-a-real-key';
const order={id:'a0a00000-a000-4000-8000-000000000000',coins:100,price_cents:599,status:'pending',environment:'sandbox'};
const payment={id:Number(id),collector_id:Number(collector),external_reference:order.id,live_mode:false,currency_id:'BRL',transaction_amount:5.99,transaction_amount_refunded:0,status:'approved',status_detail:'accredited'};
const valid=()=>({order:{...order},payment:{...payment},verifiedPaymentId:id,collectorId:collector});
function event(ts=now){
  const requestId='synthetic_request_1';
  const signature=createHmac('sha256',secret).update('id:'+id+';request-id:'+requestId+';ts:'+ts+';').digest('hex');
  return {url:'https://example.invalid/webhook?data.id='+id+'&type=payment',headers:new Headers({'x-request-id':requestId,'x-signature':'ts='+ts+',v1='+signature}),body:{type:'payment',data:{id},live_mode:false},secret,nowSeconds:now};
}
test('signature authenticates exact sandbox event',()=>assert.equal(authenticatedPaymentEvent(event()),id));
test('tampered signature denied',()=>{let e=event();e.headers.set('x-signature','ts='+now+',v1='+'0'.repeat(64));assert.equal(authenticatedPaymentEvent(e),null)});
test('changed body id denied',()=>{let e=event();e.body.data.id='999';assert.equal(authenticatedPaymentEvent(e),null)});
test('old notification denied',()=>assert.equal(authenticatedPaymentEvent(event(now-301)),null));
test('duplicate query denied',()=>{let e=event();e.url+='&data.id='+id;assert.equal(authenticatedPaymentEvent(e),null)});
test('live event denied',()=>{let e=event();e.body.live_mode=true;assert.equal(authenticatedPaymentEvent(e),null)});
test('read uses only fixed official GET and tests mode',async()=>{
 let p=await readSandboxPayment({paymentId:id,accessToken:'fixture',fetchImpl:async(url,opts)=>{assert.equal(url,'https://api.mercadopago.com/v1/payments/'+id);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');return new Response(JSON.stringify(payment))}});
 assert.deepEqual(p,payment);
});
test('read refuses real payment',async()=>assert.rejects(()=>readSandboxPayment({paymentId:id,accessToken:'fixture',fetchImpl:async()=>new Response(JSON.stringify({...payment,live_mode:true}))}),/Test payment required/));
test('read rejects mismatched payment id',async()=>assert.rejects(()=>readSandboxPayment({paymentId:id,accessToken:'fixture',fetchImpl:async()=>new Response(JSON.stringify({...payment,id:666}))}),/Test payment required/));
test('read rejects provider error',async()=>assert.rejects(()=>readSandboxPayment({paymentId:id,accessToken:'fixture',fetchImpl:async()=>new Response('',{status:503})}),/unavailable/));
test('approved exact candidate derives coins from order',()=>assert.deepEqual(evaluateSandboxSettlement(valid()),{decision:'credit_candidate',orderId:order.id,paymentId:id,coins:100,priceCents:599}));
for(const [name,patch] of Object.entries({
 'live response':{live_mode:true},'missing environment':{live_mode:undefined},
 'wrong merchant':{collector_id:123},'wrong external reference':{external_reference:'not-order'},
 'wrong currency':{currency_id:'USD'},'wrong price':{transaction_amount:5.98},
 'pending':{status:'pending'},'refunded':{transaction_amount_refunded:1},
 'non-accredited':{status_detail:'pending_contingency'},'wrong provider id':{id:123},
 'missing refund amount':{transaction_amount_refunded:undefined}
})){test(name+' cannot credit',()=>{let v=valid();Object.assign(v.payment,patch);assert.equal(evaluateSandboxSettlement(v).decision,'hold')})}
test('replay with same settled payment is duplicate',()=>assert.equal(evaluateSandboxSettlement({...valid(),order:{...order,status:'approved'},priorPaymentId:id,creditExists:true}).decision,'duplicate'));
test('different payment for same order held',()=>assert.equal(evaluateSandboxSettlement({...valid(),priorPaymentId:'123'}).decision,'hold'));
test('inconsistent credit without prior payment held',()=>assert.equal(evaluateSandboxSettlement({...valid(),creditExists:true}).decision,'hold'));
test('production order held',()=>assert.equal(evaluateSandboxSettlement({...valid(),order:{...order,environment:'production'}}).decision,'hold'));
test('exact cents rejects fractional cents and malformed amounts',()=>{for(const n of [null,false,NaN,Infinity,'5.999','1e2','0x1',' 5.99',-1])assert.equal(exactCents(n),null);assert.equal(exactCents('5.99'),599)});
