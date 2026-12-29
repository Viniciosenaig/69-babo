import test from 'node:test';
import assert from 'node:assert/strict';
import {CLOUDFLARE_TURN_URLS,makeCloudflareTurnIssuer,makeCloudflarePrivateTransport} from '../server/live-cloudflare-turn-issuer.mjs';
const NOW=1000000,keyId='a'.repeat(32),keySecret='k1-test-only-and-never-real';
const request=new Request('https://example.invalid/authorize'),roomId='call-123',input={request,roomId,use:'private-ice'};
const scope={roomId,use:'private-ice',role:'participant',canPublish:false,expiresAt:NOW+120000};
const fixture={iceServers:[{urls:['stun:stun.cloudflare.com:3478','stun:stun.cloudflare.com:443']},{urls:[...CLOUDFLARE_TURN_URLS],username:'fixture-user',credential:'opaque-test-only'}]};
function setup({enabled=true,eligible=true,budget=true,body=fixture,status=201,clock=()=>NOW,late=false}={}){
 const calls=[];
 const transport=async(url,options)=>{calls.push({url,options});return Response.json(body,{status})};
 const grant=makeCloudflarePrivateTransport({enabled,keyId,keySecret,now:clock,transport,
  resolve:async()=>({userId:'test-user',sessionId:'test-session',roomId,use:'private-ice',role:'participant',safe:eligible,canJoin:true,expiresAt:NOW+(late?60000:120000)}),
  reserve:async()=>budget});
 return {grant,calls,transport};
}
test('closed gate, ineligible participant, exhausted budget and public use never request vendor',async()=>{
 for(const x of [{enabled:false},{eligible:false},{budget:false}]){
  const f=setup(x);await assert.rejects(f.grant(input),/indisponível/);assert.equal(f.calls.length,0);
 }
 const f=setup();await assert.rejects(f.grant({...input,use:'public-live'}));assert.equal(f.calls.length,0);
});
test('approved private participant obtains only relay credentials, fixed origin, short TTL, no personal identifiers',async()=>{
 const f=setup(),r=await f.grant(input);assert.equal(f.calls.length,1);
 assert.equal(f.calls[0].url,'https://rtc.live.cloudflare.com/v1/turn/keys/'+keyId+'/credentials/generate-ice-servers');
 assert.equal(f.calls[0].options.method,'POST');assert.equal(f.calls[0].options.redirect,'error');
 assert.equal(f.calls[0].options.headers.Authorization,'Bearer '+keySecret);
 assert.deepEqual(JSON.parse(f.calls[0].options.body),{ttl:110});
 assert.deepEqual(r,{iceServers:[fixture.iceServers[1]],expiresAt:NOW+110000});
 assert.doesNotMatch(JSON.stringify(r),/Bearer|k1-test|test-session|test-user/);
});
test('malformed, unapproved and credential-free relay responses fail closed',async()=>{
 for(const body of [{iceServers:[fixture.iceServers[0]]},{iceServers:[{urls:['turn:evil.invalid:3478'],username:'u',credential:'p'}]},{iceServers:[{urls:[CLOUDFLARE_TURN_URLS[0]],credential:'p'}]},{iceServers:[{urls:[CLOUDFLARE_TURN_URLS[0],'stun:stun.cloudflare.com:3478'],username:'u',credential:'p'}]}]){
  const f=setup({body});await assert.rejects(f.grant(input),/indisponível/);
 }
 const f=setup({status:200});await assert.rejects(f.grant(input));
});
test('too short authorization or malformed key cannot issue a vendor request',async()=>{
 const f=setup({late:true});await assert.rejects(f.grant(input));assert.equal(f.calls.length,0);
 const issue=makeCloudflareTurnIssuer({enabled:true,keyId:'../other',keySecret,now:()=>NOW,transport:()=>assert.fail()});
 await assert.rejects(issue(scope));
});
test('late responses and vendor outages fail without exposing vendor message',async()=>{
 let t=NOW;const late=makeCloudflareTurnIssuer({enabled:true,keyId,keySecret,now:()=>t,transport:async()=>{t+=6000;return Response.json(fixture,{status:201})}});
 await assert.rejects(late(scope),/indisponível/);
 const failure=makeCloudflareTurnIssuer({enabled:true,keyId,keySecret,now:()=>NOW,transport:async()=>{throw Error('secret provider diagnostic')}});
 await assert.rejects(failure(scope),e=>e.message==='Transporte autorizado indisponível');
});
