import test from "node:test";
import assert from "node:assert/strict";
import {createAsaasSandboxAdapter,validatePixPayment} from "./asaas-pix-sandbox.mjs";
const order={environment:"sandbox",method:"PIX",customerId:"cus_test",reference:"test-order-1",amountCents:599};
const payment={id:"pay_test",customer:"cus_test",externalReference:"test-order-1",billingType:"PIX",value:5.99,deleted:false,status:"PENDING"};
function adapter(responses) {
 const calls=[];
 const api=createAsaasSandboxAdapter({apiKey:"$aact_mock_not_a_real_secret_123456789",request:async(url,options)=>{
   calls.push({url,options}); assert.ok(url.startsWith("https://api-sandbox.asaas.com/v3/"));
   assert.equal(options.redirect,"error");
   return new Response(JSON.stringify(responses.shift()),{status:200});
 }});
 return {api,calls};
}
test("rejects other methods and production before network",async()=>{
 const {api,calls}=adapter([]);
 for (const method of ["CREDIT_CARD","BOLETO","UNDEFINED"]) await assert.rejects(api.createOrRecover({...order,method}));
 await assert.rejects(api.createOrRecover({...order,environment:"production"})); assert.equal(calls.length,0);
});
test("creates PIX with reserved price and reference",async()=>{
 const {api,calls}=adapter([{data:[],hasMore:false},payment]);
 assert.equal((await api.createOrRecover(order)).id,payment.id);
 assert.equal(JSON.parse(calls[1].options.body).billingType,"PIX");
 assert.equal(JSON.parse(calls[1].options.body).value,5.99);
});
test("recovers existing without creating second charge",async()=>{
 const {api,calls}=adapter([{data:[payment],hasMore:false}]);
 await api.createOrRecover(order); assert.equal(calls.length,1);
});
test("rejects duplicate and mismatched charge",async()=>{
 const {api}=adapter([{data:[payment,payment],hasMore:false}]); await assert.rejects(api.createOrRecover(order));
 for (const delta of [{billingType:"BOLETO"},{value:6},{customer:"cus_other"},{externalReference:"wrong"},{deleted:true}]) assert.throws(()=>validatePixPayment({...payment,...delta},order));
});
test("returns QR and copy-paste only for a pending Pix",async()=>{
 const qr={encodedImage:"aW1hZ2U=",payload:"000201fake-test-only-code",expirationDate:"2026-12-25 00:00:00"};
 const {api,calls}=adapter([payment,qr]); assert.deepEqual(await api.qrCode(order,payment.id),qr); assert.ok(calls[1].url.endsWith("/pixQrCode"));
 const other=adapter([{...payment,status:"RECEIVED"}]); await assert.rejects(other.api.qrCode(order,payment.id));
});
test("credits never happen in adapter; only actual received status is evidence",async()=>{
 for (const status of ["PENDING","CONFIRMED","RECEIVED_IN_CASH","OVERDUE","REFUNDED","RECEIVED"]) {
  const {api}=adapter([{...payment,status}]); assert.deepEqual(await api.verifyReceived(order,payment.id),{received:status==="RECEIVED",paymentId:payment.id});
 }
 const {api}=adapter([{...payment,status:"RECEIVED",refunds:[{}]}]); assert.equal((await api.verifyReceived(order,payment.id)).received,false);
});
