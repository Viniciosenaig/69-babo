import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {makeProductionOrderReceiver} from './production-webhook.mjs';
const cfg={environment:'production',enabled:true,bindingConfirmed:true,applicationId:'123',sellerId:'456'};
const secret='fixture-only-not-a-production-key-1234';
const orderId='ORDABCDEFGHIJKLMNOPQRSTUVWXYZ',requestId='req-fixture-123';
const now=1798164000000;
function sign(ts,id=orderId){return createHmac('sha256',secret).update('id:'+id+';request-id:'+requestId+';ts:'+ts+';').digest('hex');}
const make=(notify,patch={})=>makeProductionOrderReceiver({configuration:{...cfg,...patch},webhookSecret:secret,inbox:{enqueueVerifiedDelivery:notify},clock:()=>now});
function request({fake=false,overrides={},query='',ts=now,verb='POST'}={}){
 const body={type:'order',live_mode:true,application_id:123,user_id:'456',action:'order.processed',data:{id:orderId,status:'processed',paid_amount:'55.00'},...overrides};
 return new Request('https://wallet.test/hook?type=order&data.id='+orderId+query,{method:verb,headers:{'x-signature':fake?'invalid':'ts='+ts+',v1='+sign(ts),'x-request-id':requestId},...(verb==='POST'?{body:JSON.stringify(body)}:{})});
}
test('unsigned, stale or mixed-environment delivery never touches private inbox',async()=>{
 const receive=make(()=>assert.fail('untrusted delivery reached inbox'));
 for(const r of [request({fake:true}),request({ts:now-700000}),request({query:'&type=order'}),request({overrides:{live_mode:false}}),request({overrides:{application_id:'999'}}),request({overrides:{user_id:'999'}})])assert.equal((await receive(r)).status,401);
 assert.equal((await receive(request({verb:'GET'}))).status,405);
});
test('only minimal signed event data is persisted; no amount or approval accepted from payload',async()=>{
 const rows=[];const receive=make(x=>rows.push(x));
 const res=await receive(request());assert.equal(res.status,200);
 assert.deepEqual(rows,[{orderId,requestId,action:'order.processed',signedAt:new Date(now)}]);
 assert.equal(res.headers.get('cache-control'),'no-store');
});
test('durable store outage returns retry, and disabled configuration records nothing',async()=>{
 assert.equal((await make(()=>{throw Error('failure');})(request())).status,503);
 assert.equal((await make(()=>assert.fail('should stay closed'),{enabled:false})(request())).status,503);
});
