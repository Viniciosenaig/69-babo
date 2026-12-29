import test from 'node:test';
import assert from 'node:assert/strict';
import {makeXirsysTurnIssuer,makeXirsysPrivateTransport} from '../server/live-xirsys-turn-issuer.mjs';
const NOW=1000000,ident='fixture-ident',secret='fixture-secret',channel='babo-beta-fixture';
const urls=['turn:xx-turn1.xirsys.com:80?transport=udp','turns:xx-turn1.xirsys.com:443?transport=tcp'];
const fixture={s:'ok',v:{iceServers:[{urls:['stun:xx-turn1.xirsys.com',...urls],username:'temporary-id',credential:'temporary-password'}]}};
const input={request:new Request('https://example.invalid/authorize'),roomId:'call-123',use:'private-ice'};
const scope={roomId:input.roomId,use:input.use,role:'participant',canPublish:false,expiresAt:NOW+120000};
function setup({eligible=true,budget=true,status=200,body=fixture,clock=()=>NOW,late=false,...overrides}={}){
 const calls=[],events=[];
 const config={enabled:true,environment:'beta',ident,secret,channel,iceUrls:urls,now:clock,
  transport:async(url,options)=>{events.push('issue');calls.push({url,options});return Response.json(body,{status});},...overrides};
 const grant=makeXirsysPrivateTransport({...config,
  resolve:async()=>{events.push('resolve');return {userId:'test-user',sessionId:'test-session',roomId:input.roomId,use:'private-ice',role:'participant',safe:eligible,canJoin:true,expiresAt:NOW+(late?60000:120000)};},
  reserve:async()=>{events.push('reserve');return budget;}});
 return {grant,calls,events,issue:makeXirsysTurnIssuer(config)};
}
test('Beta only, explicit enable, allowlist, membership and budget required',async()=>{
 for(const args of [{enabled:false},{environment:'production'},{iceUrls:[]},{eligible:false},{budget:false}]){
  const f=setup(args);await assert.rejects(f.grant(input),/indisponível/);assert.equal(f.calls.length,0);
 }
 const f=setup();await assert.rejects(f.grant({...input,use:'public-live'}));assert.equal(f.calls.length,0);
});
test('authorized private session gets only temporary TURN credentials, not service secret or STUN',async()=>{
 const f=setup(),r=await f.grant(input);
 assert.deepEqual(f.events,['resolve','reserve','issue']);
 assert.equal(f.calls[0].url,'https://global.xirsys.net/_turn/'+channel+'?webrtc=1&expire=90');
 assert.equal(f.calls[0].options.method,'PUT');assert.equal(f.calls[0].options.redirect,'error');
 assert.equal(f.calls[0].options.headers.Authorization,'Basic '+btoa(ident+':'+secret));
 assert.equal(f.calls[0].options.body,undefined);
 assert.deepEqual(r,{iceServers:[{urls,username:'temporary-id',credential:'temporary-password'}],expiresAt:NOW+90000});
 assert.doesNotMatch(JSON.stringify(r),/fixture-secret|test-user|test-session|stun:/);
});
test('no vendor call with invalid channel, host allowlist, key or too-short authorization',async()=>{
 for(const o of [{channel:'../turn'},{ident:'foo:bar'},{secret:''},{iceUrls:['turn:evil.invalid:3478?transport=udp']},{iceUrls:['turn:xirsys.com.evil.invalid:3478?transport=udp']}]) {
  const f=setup(o);await assert.rejects(f.issue(scope));assert.equal(f.calls.length,0);
 }
 const f=setup({late:true});await assert.rejects(f.grant(input));assert.equal(f.calls.length,0);
});
test('invalid envelope, unknown TURN or STUN, missing credentials, account credential disclosure rejected',async()=>{
 const entry=fixture.v.iceServers[0];
 for(const body of [{s:'error',v:fixture.v},{s:'ok',v:{iceServers:entry}},...[
  {...entry,urls:[...urls,'turn:evil.invalid:80?transport=udp']},
  {...entry,urls:[...urls,'turn:xx-turn2.xirsys.com:80?transport=udp']},
  {...entry,urls:[...urls,'stun:unknown.xirsys.com']},
  {...entry,urls:['stun:xx-turn1.xirsys.com']},
  {...entry,credential:undefined},{...entry,credential:secret},{...entry,username:ident},
 ].map(e=>({s:'ok',v:{iceServers:[e]}}))]){
  await assert.rejects(setup({body}).grant(input),/indisponível/);
 }
});
test('provider errors, redirects, slow upstream and malformed response fail closed',async()=>{
 await assert.rejects(setup({status:401}).grant(input),/indisponível/);
 let t=NOW;
 for(const transport of [async()=>{throw Error('sensitive diagnostic')},async()=>({status:200,redirected:true}),async()=>new Response('invalid'),async()=>{t+=6000;return Response.json(fixture)}]){
  await assert.rejects(setup({clock:()=>t,transport}).grant(input),e=>e.message==='Transporte autorizado indisponível');
 }
});
test('issuer rejects public scope and unapproved direct use without hitting vendor',async()=>{
 const f=setup();
 for(const s of [{...scope,use:'public-live'},{...scope,role:'host'},{...scope,canPublish:true}])await assert.rejects(f.issue(s));
 assert.equal(f.calls.length,0);
});
