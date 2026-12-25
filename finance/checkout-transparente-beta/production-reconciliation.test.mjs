import test from 'node:test';
import assert from 'node:assert/strict';
import {makeProductionReconciliation} from './production-reconciliation.mjs';
const cfg={environment:'production',enabled:true,bindingConfirmed:true,applicationId:'123456789',sellerId:'234567890'};
const oId='ORDABCDEFGHIJKLMNOPQRSTUVWXYZ',pId='PAYZYXWVUTSRQPONMLKJIHGFEDCBA';
const local={environment:'production',currency:'BRL',orderId:oId,paymentId:pId,reference:'286ee30f-aa37-4fb8-a490-e2a7cc26ae2e',buyerId:'dbe93640-43c8-4e72-93fb-80ea3c90f3f0',applicationId:cfg.applicationId,sellerId:cfg.sellerId,cents:599,coins:100};
const opened=()=>({id:oId,type:'online',processing_mode:'automatic',live_mode:true,country_code:'BRA',external_reference:local.reference,integration_data:{application_id:123456789},user_id:'234567890',total_amount:'5.99',status:'processed',status_detail:'accredited',total_paid_amount:'5.99',transactions:{payments:[{id:pId,payment_method:{id:'pix',type:'bank_transfer'},amount:'5.99',paid_amount:'5.99',status:'processed',status_detail:'accredited'}]}});
const token='fixture-only-no-provider-connection-01234567';
const wire=(body,status=200)=>makeProductionReconciliation({config:cfg,accessToken:token,transport:async()=>Response.json(body,{status})});
test('disabled by default and without verified binding: never contact provider',async()=>{
 for(const config of [{},{...cfg,enabled:false},{...cfg,bindingConfirmed:false},{...cfg,environment:'sandbox'}]){
  const fn=makeProductionReconciliation({config,accessToken:token,transport:()=>assert.fail('transport must be disabled')});
  assert.equal((await fn(local)).kind,'disabled');
 }
});
test('only authenticated fixed provider GET, no redirect, and returns no buyer information or token',async()=>{
 const data={...opened(),payer:{email:'fixture@example.invalid'}};
 const fn=makeProductionReconciliation({config:cfg,accessToken:token,transport:async(url,opt)=>{
  assert.equal(url,'https://api.mercadopago.com/v1/orders/'+oId);
  assert.equal(opt.method,'GET');assert.equal(opt.redirect,'error');assert.equal(opt.headers.Authorization,'Bearer '+token);
  return Response.json(data);
 }});
 assert.deepEqual(await fn(local),{kind:'eligible_for_atomic_ledger',orderId:oId,paymentId:pId,reference:local.reference,cents:599});
});
test('cross-environment, swapped purchase, and foreign provider reservation never contact provider',async()=>{
 const fn=makeProductionReconciliation({config:cfg,accessToken:token,transport:()=>assert.fail('bad reservation reached provider')});
 for(const patch of [{environment:'sandbox'},{orderId:'ORDTSTABCDEFGHIJKLMNOPQRSTUV'},{reference:'https://example.invalid'},{sellerId:'9999'},{applicationId:'9999'},{coins:-1}]){
  assert.deepEqual(await fn({...local,...patch}),{kind:'review',reason:'invalid_reservation'});
 }
});
test('only exact provider reference, seller, application, environment and amount are accepted',async()=>{
 for(const patch of [{user_id:'8'},{integration_data:{application_id:'4567'}},{external_reference:'not-it'},{live_mode:false},{country_code:'ARS'},{currency_id:'USD'},{total_amount:'5.98'},{total_paid_amount:'5.98'}]){
  assert.equal((await wire({...opened(),...patch})(local)).kind,'review');
 }
});
test('duplicates, card, mismatched payment, partial credit and dispute are rejected',async()=>{
 const d=opened(),p=d.transactions.payments[0];
 for(const payments of [[p,p],[{...p,id:'PAYOTHERABCDEFGHIJKLMNOPQRST'}],[{...p,payment_method:{id:'visa',type:'credit_card'}}],[{...p,paid_amount:'5.98'}],[{...p,refunds:[{amount:'0.01'}]}],[{...p,status_detail:'high_risk'}],[{...p,chargeback_amount:'0.01'}]]){
   assert.equal((await wire({...d,transactions:{payments}})(local)).kind,'review');
 }
 assert.equal((await wire({...d,disputes:[{}]})(local)).kind,'review');
});
test('awaiting Pix transfer is never a credit candidate',async()=>{
 const d=opened(),p={...d.transactions.payments[0],status:'action_required',status_detail:'waiting_transfer',paid_amount:'0.00'};
 assert.deepEqual(await wire({...d,status:'action_required',status_detail:'waiting_transfer',total_paid_amount:'0.00',transactions:{payments:[p]}})(local),{kind:'pending'});
});
test('provider outage retries; authorization failures go to review',async()=>{
 assert.equal((await wire({},503)(local)).kind,'retry');
 assert.equal((await wire({},429)(local)).kind,'retry');
 assert.equal((await wire({},401)(local)).kind,'review');
 assert.equal((await wire({spam:'x'.repeat(70000)})(local)).kind,'retry');
});
