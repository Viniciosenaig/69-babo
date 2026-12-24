import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {buildTestOrder, normalizeTestOrder, pixOnlyConfig, verifyTestOrderWebhook} from '../finance/orders-pix-candidate/mercadopago-orders-sandbox.mjs';
const pix={id:'pix',payment_type_id:'bank_transfer',status:'active'};
const methods=[pix,{id:'visa',payment_type_id:'credit_card',status:'active'},
 {id:'other_bank',payment_type_id:'bank_transfer',status:'active'}];
const ext='11111111-1111-4111-8111-111111111111', key='22222222-2222-4222-8222-222222222222';
const provider='ORDTST'+'A'.repeat(26), pay='PAY'+'B'.repeat(26);
const expected={environment:'sandbox',sellerId:'101',applicationId:'102',externalReference:ext,priceCents:599,providerOrderId:provider,createdAt:100};
const snapshot={id:provider,type:'online',processing_mode:'manual',live_mode:false,external_reference:ext,user_id:'101',integration_data:{application_id:'102'},country_code:'BRA',currency:'BRL',total_amount:'5.99',total_paid_amount:'5.99',last_updated_date:'2026-12-23T00:00:00Z',status:'processed',status_detail:'accredited'};
const candidate=(payment_method,override={})=>normalizeTestOrder({...snapshot,transactions:{payments:[{id:pay,status:'processed',status_detail:'accredited',amount:'5.99',paid_amount:'5.99',payment_method}]},...override},expected,Date.parse('2026-12-24T00:00:00Z'));
test('100 coins, R$5.99, Pix only; no card or alternate bank method',()=>{
 const r=buildTestOrder({environment:'sandbox',externalReference:ext,requestId:key,priceCents:599,coins:100,payerEmail:'babo-beta@example.com',paymentMethods:methods});
 assert.equal(r.body.total_amount,'5.99');
 assert.match(r.body.items[0].title,/100 moedas/);
 assert.equal(r.headers['X-Idempotency-Key'],key);
 assert.deepEqual(r.body.config.payment_method.not_allowed_ids,['other_bank','visa']);
 for(const t of ['credit_card','debit_card','prepaid_card','wallet','account_money','ticket'])
  assert.ok(r.body.config.payment_method.not_allowed_types.includes(t));
 assert.ok(!r.body.config.payment_method.not_allowed_types.includes('bank_transfer'));
});
test('no active unambiguous Pix: fail closed',()=>{
 for(const x of [null,[],[methods[1]],[pix,pix],[{...pix,status:'inactive'}],[{...pix,payment_type_id:'unknown'}]])
  assert.throws(()=>pixOnlyConfig(x));
});
test('only authentic settled Pix evidence becomes a credit candidate',()=>{
 assert.equal(candidate({id:'pix',type:'bank_transfer'}).result,'credit_candidate');
 for(const m of [undefined,{id:'visa',type:'credit_card'},{id:'other_bank',type:'bank_transfer'},{id:'pix',type:'credit_card'}])
  assert.equal(candidate(m).result,'review');
 assert.equal(candidate({id:'pix',type:'bank_transfer'},{status:'action_required',total_paid_amount:'0.00'}).result,'pending');
 assert.throws(()=>candidate({id:'pix',type:'bank_transfer'},{live_mode:true}));
});

test('webhook uses unchanged Orders resource ID and rejects a different application',()=>{
 const now=Date.parse('2026-12-24T00:00:00Z'),ts=String(now),requestId='test-notification';
 const secret=Buffer.from('fictional-secret-for-checkout-orders-tests');
 const sign=id=>'ts='+ts+',v1='+createHmac('sha256',secret).update('id:'+id+';request-id:'+requestId+';ts:'+ts+';').digest('hex');
 const body={live_mode:false,type:'order',user_id:'101',application_id:'102',data:{id:provider}};
 const input={dataId:provider,requestId,signature:sign(provider),secret,now,sellerId:'101',applicationId:'102',body};
 assert.equal(verifyTestOrderWebhook(input),true);
 assert.equal(verifyTestOrderWebhook({...input,signature:sign(provider.toLowerCase())}),false);
 assert.equal(verifyTestOrderWebhook({...input,body:{...body,application_id:'103'}}),false);
});
