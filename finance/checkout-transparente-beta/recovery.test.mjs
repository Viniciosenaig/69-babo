
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runRecovery} from './recovery.mjs';
const cfg={enabled:true,dedicatedBetaProject:true,verifiedDedicatedTestApp:true,environment:'sandbox',flow:'checkout_transparente_orders',applicationId:'123',sellerId:'456'};
function lab({steps,reservation={}}){
 let now=1_000_000,leaseUntil=0,next=0,attempt=0,token=0,balance=0,settlements=0,reads=0,claimed=0,done=false;
 const r={environment:'sandbox',flow:cfg.flow,currency:'BRL',applicationId:'123',sellerId:'456',createdAt:now,providerOrderId:'ORD01QACHECKOUTTEST99999999',providerPaymentId:'PAY01QAPIXTEST19999999999',reference:'fixture',cents:599,coins:100,...reservation};
 const queue={claim:async x=>{if(done||x.now<leaseUntil||x.now<next)return null;leaseUntil=x.leaseUntil;claimed++;return {id:1,reservation:r,leaseToken:++token,attempt:++attempt};},
  finish:async x=>{if(x.leaseToken!==token||x.now>=leaseUntil)return false;done=x.kind!=='retry';next=x.nextAt??0;leaseUntil=0;return true;}};
 const ledger={settle:async()=>{if(!balance){balance=100;settlements++;}if(steps[reads-1]==='lost_commit')throw Error('network');return 'credited';}};
 const bank={inspect:async()=>{const step=steps[reads++];if(step==='wrong_app')throw Error('order_identity_or_amount');if(step==='transient')throw Error('provider_http_503');return {providerOrderId:r.providerOrderId,providerPaymentId:r.providerPaymentId,reference:r.reference,cents:r.cents,providerAt:now,status:step==='pending'?'pending':'credit_candidate'};}};
 return {args:{cfg,bank,queue,ledger,clock:()=>now},advance:ms=>now+=ms,snapshot:()=>({balance,settlements,reads,claimed}),queue};
}
test('no scheduled query or write while binding remains blocked',async()=>{
 const a=lab({steps:[]});assert.equal((await runRecovery({...a.args,cfg:{...cfg,verifiedDedicatedTestApp:false}})).claimed,0);
 assert.deepEqual(a.snapshot(),{balance:0,settlements:0,reads:0,claimed:0});
});
test('without webhook or buyer, retry pending/provider outage/lost DB reply and settle exactly once',async()=>{
 const a=lab({steps:['pending','transient','lost_commit','approved']});
 assert.equal((await runRecovery(a.args)).retry,1);assert.equal(a.snapshot().balance,0);
 a.advance(60_000);assert.equal((await runRecovery(a.args)).retry,1);assert.equal(a.snapshot().balance,0);
 a.advance(120_000);assert.equal((await runRecovery(a.args)).retry,1);assert.equal(a.snapshot().balance,100);
 a.advance(240_000);const completed=await Promise.all(Array.from({length:8},()=>runRecovery(a.args)));
 assert.equal(completed.reduce((n,x)=>n+x.credited,0),1);
 assert.deepEqual(a.snapshot(),{balance:100,settlements:1,reads:4,claimed:4});
});
test('crashed worker releases lease by expiration; invalid binding never reaches ledger',async()=>{
 const a=lab({steps:['wrong_app']}); const abandoned=await a.queue.claim({now:1_000_000,leaseUntil:1_120_000});
 assert.equal((await runRecovery(a.args)).claimed,0);a.advance(121_000);
 assert.equal((await runRecovery(a.args)).review,1);
 assert.equal(await a.queue.finish({leaseToken:abandoned.leaseToken,now:1_121_000,kind:'credited'}),false);
 assert.equal(a.snapshot().balance,0);
});
