import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {buildTestOrder,acceptTestOrderCreated,validTestCheckout,verifyTestOrderWebhook,normalizeTestOrder,lookupTestOrderRequest} from '../server/mercadopago-orders-sandbox.mjs';

const externalReference='a0000000-0000-4000-8000-000000000001';
const requestId='a0000000-0000-4000-8000-000000000002';
const providerOrderId='ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9';
const paymentId='PAY01M4V4XX5CXZ6KF1P3DEMX83VY';
const date='2026-12-21T15:00:00.000Z', now=Date.parse(date);
const reservation={environment:'sandbox',externalReference,providerOrderId,priceCents:599,sellerId:'12345',applicationId:'98765',createdAt:now-60000};
const input={environment:'sandbox',externalReference,requestId,priceCents:599,coins:100,payerEmail:'synthetic@example.com'};
const checkoutUrl='https://www.mercadopago.com.br/checkout/v1/redirect?order_id='+providerOrderId;
const created={id:providerOrderId,type:'online',processing_mode:'manual',status:'created',status_detail:'created',external_reference:externalReference,total_amount:'5.99',total_paid_amount:'0.00',checkout_url:checkoutUrl,country_code:'BRA',user_id:'12345',currency:'BRL',integration_data:{application_id:'98765'},last_updated_date:date};
const paid={...created,status:'processed',status_detail:'accredited',total_paid_amount:'5.99',
  transactions:{payments:[{id:paymentId,status:'processed',status_detail:'accredited',amount:'5.99',paid_amount:'5.99'}]}};
const secret=Buffer.alloc(32,7);
const body={type:'order',live_mode:false,data:{id:providerOrderId},application_id:'98765',user_id:'12345'};
const signed=(ts=String(now),dataId=providerOrderId)=>'ts='+ts+',v1='+createHmac('sha256',secret).update('id:'+dataId.toLowerCase()+';request-id:'+requestId+';ts:'+ts+';').digest('hex');
const notice={dataId:providerOrderId,requestId,signature:signed(),secret,now,body,sellerId:'12345',applicationId:'98765'};

test('orders payload contains fixed path, exact cents, immutable reference and UUID idempotency',()=>{
 const x=buildTestOrder(input);
 assert.equal(x.path,'/v1/orders'); assert.equal(x.method,'POST');
 assert.equal(x.headers['X-Idempotency-Key'],requestId);
 assert.equal(x.body.type,'online'); assert.equal(x.body.processing_mode,'manual');
 assert.equal(x.body.total_amount,'5.99'); assert.equal(x.body.items[0].unit_price,'5.99');
 assert.equal(x.body.items[0].quantity,1); assert.equal(x.body.external_reference,externalReference);
});
for(const [k,v] of Object.entries({environment:'production',externalReference:'wrong',requestId:'wrong',priceCents:599.1,coins:0,payerEmail:'real@domain.com'})){
 test('reject build '+k,()=>assert.throws(()=>buildTestOrder({...input,[k]:v})));
}
test('accepts exactly bound test redirect; never exposes client token',()=>{
 const x=acceptTestOrderCreated({...created,client_token:'private'},reservation);
 assert.equal(x.checkoutUrl,checkoutUrl);assert.equal(x.providerOrderId,providerOrderId);
 assert.equal(Object.hasOwn(x,'client_token'),false);
});
for(const [name,url] of Object.entries({phishing:'https://www.mercadopago.com.br.evil.test/checkout/v1/redirect?order_id='+providerOrderId,other:checkoutUrl+'X',redirect:checkoutUrl+'&redirect=https://evil.test',production:checkoutUrl.replace('ORDTST','ORD'),fragment:checkoutUrl+'#x',credentials:checkoutUrl.replace('https://','https://foo@')})){
 test('reject checkout URL '+name,()=>assert.equal(validTestCheckout(url,providerOrderId),false));
}
for(const [k,v] of Object.entries({user_id:'987',currency:'USD',country_code:'ARG',external_reference:'wrong',live_mode:true,total_amount:'5.98',status:'processed',total_paid_amount:'5.99',integration_data:{application_id:'000'}})){
 test('reject creation mismatch '+k,()=>assert.throws(()=>acceptTestOrderCreated({...created,[k]:v},reservation)));
}
test('test resource lookup cannot address live order',()=>{
 assert.equal(lookupTestOrderRequest(providerOrderId).path,'/v1/orders/'+providerOrderId);
 assert.throws(()=>lookupTestOrderRequest(providerOrderId.replace('ORDTST','ORD')));
});
test('signed Orders callback accepts documented millisecond timestamp',()=>assert.equal(verifyTestOrderWebhook(notice),true));
test('supports seconds timestamps with exact signed string',()=>assert.equal(verifyTestOrderWebhook({...notice,signature:signed(String(now/1000))}),true));
for(const [name,change] of Object.entries({forged:{signature:'ts='+now+',v1='+'0'.repeat(64)},duplicated:{signature:signed()+',ts='+now},stale:{now:now+300001},wrongResource:{dataId:providerOrderId.replace(/9$/,'8')},wrongBody:{body:{...body,data:{id:'other'}}},live:{body:{...body,live_mode:true}},legacy:{body:{...body,type:'payment'}},wrongSeller:{body:{...body,user_id:'999'}},wrongApp:{body:{...body,application_id:'999'}},wrongSecret:{secret:Buffer.alloc(32,3)}})){
 test('reject callback '+name,()=>assert.equal(verifyTestOrderWebhook({...notice,...change}),false));
}
test('fully accredited test order is a candidate, not an applied credit',()=>{
 const x=normalizeTestOrder(paid,reservation,now);
 assert.equal(x.result,'credit_candidate');assert.equal(x.paymentId,paymentId);assert.equal(x.priceCents,599);
});
for(const [name,change] of Object.entries({incorrectAmount:{total_amount:'5.98'},wrongCurrency:{currency:'USD'},wrongSeller:{user_id:'999'},wrongApp:{integration_data:{application_id:'5'}},live:{live_mode:true},wrongReference:{external_reference:'other'},wrongOrder:{id:providerOrderId.replace(/9$/,'8')},future:{last_updated_date:'2027-01-01T00:00:00Z'},old:{last_updated_date:'2026-01-01T00:00:00Z'}})){
 test('reject remote mismatch '+name,()=>assert.throws(()=>normalizeTestOrder({...paid,...change},reservation,now)));
}
const p=paid.transactions.payments[0];
for(const [name,change] of Object.entries({partial:{total_paid_amount:'5.98'},details:{status_detail:'partially_refunded'},refund:{status:'refunded'},chargeback:{status:'charged_back'},multiple:{transactions:{payments:[p,{...p,id:paymentId.replace(/Y$/,'X')}]}},paymentAmount:{transactions:{payments:[{...p,amount:'0.01'}]}},paymentPending:{transactions:{payments:[{...p,status:'processing'}]}},paymentRefund:{transactions:{payments:[{...p,refunds:[{amount:'1.00'}]}]}},paymentAbsent:{transactions:{payments:[]}}})){
 test('does not authorize credit for '+name,()=>assert.equal(normalizeTestOrder({...paid,...change},reservation,now).result,'review'));
}
test('created and pending do not grant credit',()=>assert.equal(normalizeTestOrder(created,reservation,now).result,'pending'));
test('failed unpaid requires terminal review, not credit',()=>assert.equal(normalizeTestOrder({...created,status:'failed'},reservation,now).result,'terminal_review'));
