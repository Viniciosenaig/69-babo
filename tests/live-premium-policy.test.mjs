import test from 'node:test';
import assert from 'node:assert/strict';
import {makePublicLiveResolver} from '../server/live-premium-policy.mjs';
import {transportGrants} from '../server/live-transport-grant.mjs';
const NOW=2_000_000, roomId='broadcast-111';
const user={userId:'viewer',sessionId:'session-1',adultVerified:true,eligible:true,sessionActive:true,expiresAt:NOW+300000};
const room={id:roomId,hostId:'creator',hostSessionId:'host-session',generation:1,active:true,transportAuthorized:true,creatorVerified:true,consentValid:true,viewerAllowed:true,blocked:false,mode:'premium',giftId:17,coins:400,expiresAt:NOW+240000};
const receipt={receiptId:'receipt-1',viewerId:'viewer',broadcastId:roomId,generation:1,giftId:17,coins:400,accepted:true,settled:true,reversed:false};
const input={request:new Request('https://example.invalid/authorize'),roomId,use:'public-live',role:'host',paid:true};
function setup({u=user,r=room,e=receipt,gate=true}={}) {
 const events=[];
 const resolve=makePublicLiveResolver({verifySession:async()=>u,loadBroadcast:async q=>{events.push(['room',q]);return r},loadReceipt:async q=>{events.push(['receipt',q]);return e},now:()=>NOW});
 const grant=transportGrants({enabled:gate,publicLive:gate,resolve,reserve:async scope=>{events.push(['reserve',scope]);return true},issue:async scope=>{events.push(['issue',scope]);return {token:'fictional',expiresAt:scope.expiresAt}},now:()=>NOW});
 return {events,resolve,grant}
}
test('premium viewer receives read-only short-lived grant for exact paid broadcast',async()=>{
 const f=setup();const x=await f.grant(input);
 assert.equal(x.broadcastId,roomId);assert.equal(x.expiresAt,NOW+120000);
 assert.equal(f.events.at(-1)[1].canPublish,false);
 assert.deepEqual(f.events[1][1],{broadcastId:roomId,generation:1,viewerId:'viewer'});
});
test('every session, age, room, consent and membership failure stops before provider',async()=>{
 for(const patch of [{adultVerified:false},{eligible:false},{sessionActive:false},{expiresAt:NOW}]){
  const f=setup({u:{...user,...patch}});await assert.rejects(f.grant(input));assert.equal(f.events.some(x=>x[0]==='issue'),false)
 }
 for(const patch of [{id:'other'},{active:false},{transportAuthorized:false},{creatorVerified:false},{consentValid:false},{viewerAllowed:false},{blocked:true},{expiresAt:NOW},{mode:'unknown'}]){
  const f=setup({r:{...room,...patch}});await assert.rejects(f.grant(input));assert.equal(f.events.some(x=>x[0]==='issue'),false)
 }
});
test('premium receipt must match viewer, broadcast, generation, gift and amount and be accepted, settled and unreversed',async()=>{
 for(const patch of [{viewerId:'someone-else'},{broadcastId:'other'},{generation:2},{giftId:1},{coins:399},{accepted:false},{settled:false},{reversed:true},{receiptId:''}]){
  const f=setup({e:{...receipt,...patch}});await assert.rejects(f.grant(input));assert.equal(f.events.some(x=>x[0]==='reserve'),false)
 }
 const f=setup({r:{...room,generation:2}});await assert.rejects(f.grant(input))
});
test('a verified host session can publish; another session cannot',async()=>{
 const u={...user,userId:'creator',sessionId:'host-session'};
 const f=setup({u});await f.grant(input);assert.equal(f.events.at(-1)[1].canPublish,true);
 assert.equal(f.events.some(x=>x[0]==='receipt'),false);
 await assert.rejects(setup({u:{...u,sessionId:'other'}}).grant(input))
});
test('free rooms need no receipt; disabled transport cannot be bypassed',async()=>{
 const f=setup({r:{...room,mode:'free'},e:null});await f.grant(input);assert.equal(f.events.some(x=>x[0]==='receipt'),false);
 const off=setup({gate:false});await assert.rejects(off.grant(input));assert.equal(off.events.length,0)
});
