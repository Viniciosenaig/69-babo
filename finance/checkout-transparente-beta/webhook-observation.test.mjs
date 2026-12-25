
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {makeObservationReceiver} from './webhook-observation.mjs';
const order='ORDTST00000000000000000000000001', ts=Date.parse('2026-12-25T00:40:00Z'), secret='fixture only not a real shared secret';
const config={project:'qbqwppcpihcunmdbcodv',environment:'sandbox',enabled:true,secret,applicationId:'123',receiverId:'456',expectedOrder:order};
const event={type:'order',data:{id:order},action:'order.processed',live_mode:false,application_id:'123',user_id:'456'};
function request(body=event,{stamp=ts,key=secret,urlOrder=order}={}){
 const r='req-1';const sign=createHmac('sha256',key).update('id:'+urlOrder+';request-id:'+r+';ts:'+stamp+';').digest('hex');
 return new Request('https://beta.invalid/webhook?type=order&data.id='+urlOrder,{method:'POST',headers:{'x-request-id':r,'x-signature':'ts='+stamp+',v1='+sign},body:JSON.stringify(body)});
}
test('observation closed unless explicitly enabled in the exact Beta project',async()=>{
 for(const bad of [{enabled:false},{project:'anything-else'},{environment:'production'},{secret:''}])assert.equal((await makeObservationReceiver({config:{...config,...bad}})(request())).status,503);
});
test('signed fictional delivery is observed; unsigned, stale and live-mode messages fail closed',async()=>{
 const seen=[];const svc=makeObservationReceiver({config,observe:x=>seen.push(x),clock:()=>ts});
 for(const req of [request(event,{key:'invalid'}),request(event,{stamp:ts-301_000}),request({...event,live_mode:true}),request({...event,data:{id:'other'}})])assert.equal((await svc(req)).status,401);
 assert.equal(seen.length,0);
 assert.equal((await svc(request({...event,application_id:'49531801581343'}))).status,401);
 assert.equal(seen[0].signatureVerified,true);assert.equal(seen[0].appMatches,false);
 assert.equal((await svc(request({...event,user_id:'333'}))).status,401);assert.equal(seen[1].receiverMatches,false);
 assert.equal((await svc(request())).status,200);assert.equal(seen[2].appMatches,true);
 assert.equal(Object.hasOwn(seen[2],'secret'),false);
});
