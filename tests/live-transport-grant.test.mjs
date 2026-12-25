import test from 'node:test';
import assert from 'node:assert/strict';
import {transportGrants} from '../server/live-transport-grant.mjs';
import {LiveTransport} from '../live-transport.mjs';
const roomId='room-12', TURN='turns:relay.example:443?transport=tcp';
const request = new Request('https://beta.example/authorize');
function setup(overrides={}) {
 const seen=[];
 const grant=transportGrants({enabled:true,publicLive:true,iceUrls:[TURN],
  resolve:async ({roomId,use})=>({roomId,use,safe:true,canJoin:true,userId:'adult',sessionId:'session',role:use==='private-ice'?'participant':'viewer',expiresAt:Date.now()+300_000}),
  reserve:async scope=>{seen.push(['reserve',scope]);return true;},
  issue:async scope=>{seen.push(['issue',scope]);return {expiresAt:scope.expiresAt,token:'fixture-token',iceServers:[{urls:TURN,username:'u',credential:'p'}]};},
  ...overrides});
 return {seen,grant};
}
test('disabled by default and public allowed only by explicit second gate',async()=>{
 await assert.rejects(transportGrants()({request,roomId,use:'private-ice'}));
 const {grant,seen}=setup({publicLive:false});
 await assert.rejects(grant({request,roomId,use:'public-live'}));
 assert.equal(seen.length,0);
});
test('safety, membership and usage budget must pass before provider issue',async()=>{
 for(const overrides of [{resolve:async()=>({canJoin:true,safe:false})},{reserve:async()=>false}]){
  const {grant,seen}=setup(overrides);
  await assert.rejects(grant({request,roomId,use:'public-live'}));
  assert.equal(seen.length,0);
 }
});
test('private grants expose only exact operator-approved TURN URLs for <= 2min',async()=>{
 const {grant,seen}=setup();
 const result=await grant({request,roomId,use:'private-ice'});
 assert.deepEqual(result.iceServers,[{urls:[TURN],username:'u',credential:'p'}]);
 assert.equal('token' in result,false);
 assert.ok(result.expiresAt-Date.now()<=120_000);
 assert.equal(seen[1][1].canPublish,false);
 for(const url of ['turns:unknown.example:443','stun:relay.example:443']){
  await assert.rejects(setup({issue:async x=>({expiresAt:x.expiresAt,iceServers:[{urls:url,username:'u',credential:'p'}]})}).grant({request,roomId,use:'private-ice'}));
 }
});
test('LIVE viewer cannot publish, grant is compatible with LiveTransport',async()=>{
 const {grant,seen}=setup(), lt=new LiveTransport();
 const auth=await grant({request,roomId,use:'public-live',role:'host'});
 assert.equal(seen[1][1].canPublish,false);
 assert.deepEqual(Object.keys(auth),['broadcastId','token','expiresAt']);
 const gained=await lt.connect({connect:async a=>{assert.equal(a.broadcastId,roomId);return {close(){}};}},auth);
 assert.equal(gained,true);
 lt.disconnect();
});
test('mismatched membership and excessive provider TTL are rejected',async()=>{
 const {grant,seen}=setup({resolve:async ({use})=>({roomId:'other',use,safe:true,canJoin:true,userId:'adult',sessionId:'session',role:'viewer',expiresAt:Date.now()+300_000})});
 await assert.rejects(grant({request,roomId,use:'public-live'}));
 assert.equal(seen.length,0);
 await assert.rejects(setup({issue:async x=>({token:'bad',expiresAt:x.expiresAt+1})}).grant({request,roomId,use:'public-live'}));
});
