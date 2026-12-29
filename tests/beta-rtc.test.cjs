'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createRTC,receivedBoth,mediaBytes,freshBoth,CONFIG,NEGOTIATION_DEADLINE_MS,relayConfig,relayRoute,RECOVERY_GRACE_MS}=require('../beta-public/beta-rtc');
class El{constructor(){this.hidden=false;this.disabled=false;this.checked=false;this.textContent='';this.events={};this.srcObject=null;this.attributes={};}setAttribute(k,v){this.attributes[k]=v;}addEventListener(n,f){this.events[n]=f;}click(){return this.events.click?.();}play(){return Promise.resolve();}}
const call=(state,is_caller,overrides={})=>({id:'rtc-1',state,is_caller,my_ready:false,peer_ready:false,offer_sent:false,answer_sent:false,ack:false,my_connected:false,peer_connected:false,remote_sdp:null,...overrides});
const res=call=>({call});
function setup({ready=true,results=[res(null)],rpc,getMedia,stats,answerPromise=null,hasCandidates=true,syntheticOnly=false,meterEnabled=false,hardwareMixed=false,hardwarePair=false,cameraOnly=false,hardwareReady=true,relayAsk=null,relayCandidate=false,prefix='rtc-'}={}){
 const calls=[],els=new Map(),timers=new Map(),events={},tracks=[{id:'a',kind:'audio',enabled:true,stop(){this.stopped=true;}},{id:'v',kind:'video',enabled:true,stop(){this.stopped=true;}}];let next=0,mediaRequests=[],peers=[],peerConfigs=[];
 const stream={getTracks:()=>tracks,getAudioTracks:()=>[tracks[0]],getVideoTracks:()=>[tracks[1]]};
 const doc={hidden:false,getElementById(id){if(!els.has(id))els.set(id,new El());return els.get(id);},addEventListener(n,f){events[n]=f;}};
 const api={async rpc(n,args){calls.push([n,args]);if(rpc)return rpc(n,args);return {data:n==='beta_rtc_ready'?ready:['beta_rtc_hardware_available','beta_rtc_pair_available'].includes(n)?hardwareReady:(results.length>1?results.shift():results[0])};}};
 const SDP='v=0\nm=video 9 UDP/TLS/RTP/SAVPF 96\nm=audio 9 UDP/TLS/RTP/SAVPF 111'+(hasCandidates?'\na=candidate:1 1 UDP 2122260223 192.0.2.1 4000 typ '+(relayCandidate?'relay':'host'):'');
 const makePeer=config=>{peerConfigs.push(config);const p={connectionState:'new',iceGatheringState:'complete',addTrack(){},createOffer:async()=>({type:'offer',sdp:SDP}),createAnswer:async()=>answerPromise?await answerPromise:({type:'answer',sdp:SDP}),async setLocalDescription(x){this.localDescription=x;},async setRemoteDescription(x){this.remoteDescription=x;},getStats:async()=>typeof stats==='function'?stats():(stats||new Map()),close(){this.closed=true;}};peers.push(p);return p;};
 const lab=createRTC(api,doc,{syntheticOnly,meterEnabled,hardwareMixed,hardwarePair,cameraOnly,prefix,requestRelay:relayAsk,scheduler:{set(fn,ms){const id=++next;timers.set(id,{fn,ms});return id;},clear(id){timers.delete(id);}},getMedia:async mode=>{mediaRequests.push(mode);return getMedia?getMedia(mode):{stream,cleanup:()=>tracks.forEach(t=>t.stop())};},makePeer,makeRemote:()=>{const list=[];return {getTracks:()=>list,addTrack:t=>list.push(t)};},gather:async()=>{}});
 return {lab,$:id=>doc.getElementById(prefix+id),calls,timers,tracks,peers,peerConfigs,mediaRequests,doc,events};
}
test('gate closed, no media request',async()=>{
 const f=setup({ready:false});await f.lab.load('thread');assert.equal(f.$('panel').hidden,true);assert.equal(f.mediaRequests.length,0);assert.deepEqual(f.calls.map(c=>c[0]),['beta_rtc_ready']);
});
test('request and acceptance require explicit consent; no implicit capture',async()=>{
 const f=setup({results:[res(null),res(call('pending',true))]});await f.lab.load('thread');await f.$('request').click();assert.equal(f.calls.length,2);f.$('consent').checked=true;await f.$('request').click();assert.equal(f.calls.at(-1)[1].p_action,'request');assert.equal(f.$('cancel').hidden,false);assert.equal(f.mediaRequests.length,0);
 const r=setup({results:[res(call('pending',false)),res(call('accepted',false))]});await r.lab.load('thread');await r.$('accept').click();assert.equal(r.calls.length,2);r.$('consent').checked=true;await r.$('accept').click();assert.equal(r.$('camera').hidden,false);assert.equal(r.mediaRequests.length,0);
});
test('camera and microphone only open after explicit button and accepted call',async()=>{
 const f=setup({results:[res(call('accepted',true)),res(call('accepted',true,{my_ready:true}))]});await f.lab.load('thread');assert.equal(f.mediaRequests.length,0);await f.$('camera').click();assert.equal(f.mediaRequests.length,0);
 f.$('consent').checked=true;await f.$('camera').click();assert.deepEqual(f.mediaRequests,['camera']);assert.equal(f.calls.at(-1)[1].p_action,'ready');assert.equal(f.peers.length,1);
 await f.$('end').click();assert.equal(f.tracks.every(t=>t.stopped),true);assert.equal(f.peers[0].closed,true);assert.equal(f.calls.at(-1)[1].p_action,'end');
});
test('caller creates offer only when both ready and sends SDP after gathering',async()=>{
 const f=setup({results:[res(call('accepted',true)),res(call('accepted',true,{my_ready:true,peer_ready:true})),res(call('accepted',true,{my_ready:true,peer_ready:true,offer_sent:true}))]});await f.lab.load('thread');f.$('consent').checked=true;await f.$('sample').click();
 assert.deepEqual(f.mediaRequests,['sample']);assert.equal(f.calls.at(-1)[1].p_action,'offer');assert.match(f.calls.at(-1)[1].p_sdp,/m=video/);assert.equal(f.calls.at(-1)[1].p_call,'rtc-1');
});
test('without an ICE route, neither side signals candidate-free SDP; capture stops',async()=>{
 for(const isCaller of [true,false]){
  const initial=call('accepted',isCaller);
  const ready=call('accepted',isCaller,{my_ready:true,peer_ready:true,offer_sent:!isCaller,remote_sdp:isCaller?null:'v=0\nfake-offer'});
  const f=setup({hasCandidates:false,results:[res(initial),res(ready),res(call('ended',isCaller))]});
  await f.lab.load('thread');f.$('consent').checked=true;await f.$('sample').click();
  assert.equal(f.calls.some(([,x])=>['offer','answer'].includes(x?.p_action)),false);
  assert.equal(f.calls.at(-1)[1].p_action,'end');
  assert.ok(f.tracks.every(t=>t.stopped));assert.equal(f.peers[0].closed,true);
  assert.match(f.$('status').textContent,/rede não disponibilizou uma rota/);
 }
});
test('recipient answers only the caller SDP',async()=>{
 const f=setup({results:[res(call('accepted',false)),res(call('accepted',false,{my_ready:true,peer_ready:true,offer_sent:true,remote_sdp:'v=0\nfake-offer'})),res(call('accepted',false,{my_ready:true,peer_ready:true,offer_sent:true,answer_sent:true}))]});
 await f.lab.load('thread');f.$('consent').checked=true;await f.$('sample').click();assert.equal(f.peers[0].remoteDescription.type,'offer');assert.equal(f.calls.at(-1)[1].p_action,'answer');
});
test('caller applies answer once, acknowledges and reports only inbound audio and video',async()=>{
 const both=new Map([['a',{type:'inbound-rtp',kind:'audio',bytesReceived:300}],['v',{type:'inbound-rtp',kind:'video',bytesReceived:1000}]]);
 const f=setup({stats:both,results:[res(call('accepted',true)),res(call('accepted',true,{my_ready:true,peer_ready:true})),res(call('accepted',true,{my_ready:true,peer_ready:true,offer_sent:true})),res(call('accepted',true,{my_ready:true,peer_ready:true,offer_sent:true,answer_sent:true,remote_sdp:'v=0\nfake-answer'})),res(call('accepted',true,{my_ready:true,peer_ready:true,offer_sent:true,answer_sent:true,ack:true})),res(call('accepted',true,{my_ready:true,peer_ready:true,offer_sent:true,answer_sent:true,ack:true,my_connected:true}))]});
 await f.lab.load('thread');f.$('consent').checked=true;await f.$('sample').click();f.peers[0].connectionState='connected';await f.$('refresh').click();
 assert.equal(f.peers[0].remoteDescription.type,'answer');assert.deepEqual(f.calls.slice(-3).map(x=>x[1].p_action),['state','ack','connected']);
 assert.equal(receivedBoth(new Map([['a',{type:'inbound-rtp',kind:'audio',bytesReceived:1}]])),false);
});
test('background immediately stops all tracks and asks server to end',async()=>{
 const f=setup({results:[res(call('accepted',true)),res(call('accepted',true,{my_ready:true}))]});await f.lab.load('thread');f.$('consent').checked=true;await f.$('sample').click();f.doc.hidden=true;f.events.visibilitychange();
 assert.equal(f.tracks.every(t=>t.stopped),true);assert.equal(f.peers[0].closed,true);assert.equal(f.calls.at(-1)[1].p_action,'end');assert.equal(f.timers.size,0);
});
test('late permission after account reset stops tracks and never posts ready',async()=>{
 let complete;const f=setup({results:[res(call('accepted',true))],getMedia:()=>new Promise(r=>complete=r)});await f.lab.load('thread');f.$('consent').checked=true;const pending=f.$('camera').click();f.lab.reset();
 let stopped=false;complete({stream:{getTracks:()=>[{stop:()=>stopped=true}]},cleanup:()=>stopped=true});await pending;
 assert.equal(stopped,true);assert.equal(f.$('panel').hidden,true);assert.equal(f.calls.some(c=>c[1]?.p_action==='ready'),false);
});
test('sensors on beta origin only after explicit user permission, payment blocked, no TURN credentials',()=>{
 const fs=require('node:fs'),path=require('node:path'),headers=fs.readFileSync(path.join(__dirname,'../beta-public/_headers'),'utf8');
 assert.match(headers,/camera=\(self\), microphone=\(self\), geolocation=\(\), payment=\(\)/);
 assert.deepEqual(CONFIG.iceServers,[{urls:'stun:stun.cloudflare.com:3478'}]);
 const html=fs.readFileSync(path.join(__dirname,'../beta-public/index.html'),'utf8');assert.match(html,/id="rtc-camera" type="button" hidden/);assert.match(html,/id="rtc-local" autoplay muted playsinline/);
});

test('dual lab uses scoped controls and can never start physical media',async()=>{
 const f=setup({syntheticOnly:true,prefix:'dual-1-',results:[res(call('accepted',true)),res(call('accepted',true,{my_ready:true}))]});await f.lab.load('thread');
 f.$('consent').checked=true;assert.equal(f.$('camera').hidden,true);assert.equal(f.$('camera').disabled,true);f.$('camera').hidden=false;await f.$('camera').click();assert.deepEqual(f.mediaRequests,[]);
 await f.$('sample').click();assert.deepEqual(f.mediaRequests,['sample']);assert.equal(f.calls.at(-1)[1].p_action,'ready');f.doc.hidden=true;f.events.visibilitychange();assert.ok(f.tracks.every(t=>t.stopped));
});

const paid=(c,extra={})=>({call:c,meter_enabled:true,meter_balance:240,meter:{paid:true,started:false,seconds:0,held:60,cost:0,net:null,...extra}});
test('paid invite is separate, gate and conscious consent required; recipient explicitly accepts paid mode',async()=>{
 const f=setup({syntheticOnly:true,meterEnabled:true,results:[{call:null,meter_enabled:true,meter_balance:300},paid(call('pending',true))]});await f.lab.load('thread');
 await f.$('request-paid').click();assert.equal(f.calls.length,2);f.$('consent').checked=true;await f.$('request-paid').click();assert.equal(f.calls.at(-1)[1].p_action,'request_paid');assert.match(f.$('meter').textContent,/Reserva: 60/);
 const b=setup({syntheticOnly:true,meterEnabled:true,results:[paid(call('pending',false)),paid(call('accepted',false))]});await b.lab.load('thread');b.$('consent').checked=true;await b.$('accept').click();assert.equal(b.calls.at(-1)[1].p_action,'accept_paid');
 const low=setup({syntheticOnly:true,meterEnabled:true,results:[{call:null,meter_enabled:true,meter_balance:59}]});await low.lab.load('thread');low.$('consent').checked=true;assert.equal(low.$('request-paid').disabled,true);await low.$('request-paid').click();assert.equal(low.calls.length,2);
});
test('paid test is limited to synthetic dual UI, not physical media in normal page',async()=>{
 const normal=setup({results:[paid(call('accepted',true))]});await normal.lab.load('thread');assert.equal(normal.$('camera').hidden,true);assert.equal(normal.$('sample').hidden,true);normal.$('camera').hidden=false;normal.$('consent').checked=true;await normal.$('camera').click();assert.deepEqual(normal.mediaRequests,[]);
});
test('meter reports only fresh inbound audio AND video, not stale cumulative counters',async()=>{
 let bytes={audio:100,video:200};const stats=()=>new Map(Object.entries(bytes).map(([kind,bytesReceived])=>[kind,{type:'inbound-rtp',kind,bytesReceived}]));
 const ongoing=call('accepted',true,{my_ready:true,peer_ready:true,offer_sent:true,answer_sent:true,ack:true,peer_connected:true});
 const verified=paid({...ongoing,my_connected:true},{started:true,seconds:2});
 const f=setup({syntheticOnly:true,meterEnabled:true,stats,results:[paid(call('accepted',true)),paid(ongoing),paid(ongoing),verified,verified,verified,verified,verified]});
 await f.lab.load('thread');f.$('consent').checked=true;await f.$('sample').click();f.peers[0].connectionState='connected';await f.$('refresh').click();assert.equal(f.calls.at(-1)[1].p_action,'connected');
 await f.$('refresh').click();assert.equal(f.calls.at(-1)[1].p_action,'state');bytes.audio+=50;await f.$('refresh').click();assert.equal(f.calls.at(-1)[1].p_action,'state');bytes.video+=50;await f.$('refresh').click();assert.equal(f.calls.at(-1)[1].p_action,'meter');
 assert.equal(freshBoth({audio:1,video:0},{audio:0,video:0}),false);assert.deepEqual(mediaBytes(stats()),{audio:150,video:250});
});

test('mixed hardware gate must be open before showing any capture control',async()=>{
 const f=setup({hardwareMixed:true,cameraOnly:true,hardwareReady:false});await f.lab.load('thread');assert.equal(f.$('panel').hidden,true);assert.deepEqual(f.mediaRequests,[]);
});
test('mixed sender may only access physical media after explicit consent and sends source declaration',async()=>{
 const f=setup({hardwareMixed:true,cameraOnly:true,results:[res(call('accepted',true)),res(call('accepted',true,{my_ready:true}))]});await f.lab.load('thread');
 assert.equal(f.$('camera').hidden,false);assert.equal(f.$('sample').hidden,true);assert.equal(f.$('sample').disabled,true);await f.$('camera').click();assert.deepEqual(f.mediaRequests,[]);
 f.$('consent').checked=true;f.$('sample').hidden=false;await f.$('sample').click();assert.deepEqual(f.mediaRequests,[]);await f.$('camera').click();assert.deepEqual(f.mediaRequests,['camera']);
 assert.equal(f.calls.at(-1)[0],'beta_rtc_hardware_mark_ready');assert.equal(f.calls.at(-1)[1].p_mode,'camera');f.doc.hidden=true;f.events.visibilitychange();assert.ok(f.tracks.every(t=>t.stopped));assert.equal(f.$('remote').muted,true);
});
test('mixed receiver is synthetic only and sends the distinct source declaration',async()=>{
 const f=setup({hardwareMixed:true,syntheticOnly:true,results:[res(call('accepted',false)),res(call('accepted',false,{my_ready:true}))]});await f.lab.load('thread');f.$('consent').checked=true;
 assert.equal(f.$('camera').hidden,true);f.$('camera').hidden=false;await f.$('camera').click();assert.deepEqual(f.mediaRequests,[]);await f.$('sample').click();assert.deepEqual(f.mediaRequests,['sample']);assert.equal(f.calls.at(-1)[0],'beta_rtc_hardware_mark_ready');assert.equal(f.calls.at(-1)[1].p_mode,'sample');
});

test('two-device camera test gate, consent, free-only mode and declared source',async()=>{
 const denied=setup({hardwarePair:true,hardwareReady:false});await denied.lab.load('thread');assert.equal(denied.$('panel').hidden,true);
 const f=setup({hardwarePair:true,results:[res(call('accepted',true)),res(call('accepted',true,{my_ready:true}))]});await f.lab.load('thread');
 assert.equal(f.$('sample').hidden,true);assert.equal(f.$('sample').disabled,true);
 await f.$('camera').click();assert.deepEqual(f.mediaRequests,[]);
 f.$('consent').checked=true;f.$('sample').hidden=false;await f.$('sample').click();assert.deepEqual(f.mediaRequests,[]);
 await f.$('camera').click();assert.deepEqual(f.mediaRequests,['camera']);assert.equal(f.calls.at(-1)[0],'beta_rtc_hardware_mark_ready');assert.equal(f.calls.at(-1)[1].p_mode,'camera_pair');
 f.doc.hidden=true;f.events.visibilitychange();assert.ok(f.tracks.every(t=>t.stopped));assert.equal(f.$('remote').muted,true);
 const charge=setup({hardwarePair:true,results:[paid(call('accepted',true))]});await charge.lab.load('thread');charge.$('consent').checked=true;charge.$('camera').hidden=false;await charge.$('camera').click();assert.deepEqual(charge.mediaRequests,[]);
});

test('stalled recipient negotiation times out while foreground, closes media and ignores late answer',async()=>{
 let release;const answerPromise=new Promise(r=>{release=r});
 const initial=call('accepted',false),ready=call('accepted',false,{my_ready:true,peer_ready:true,offer_sent:true,remote_sdp:'v=0\nfake-offer'});
 const expired=call('expired',false,{offer_sent:true});
 const f=setup({answerPromise,results:[res(initial),res(ready),res(expired)]});
 await f.lab.load('thread');f.$('consent').checked=true;
 const pending=f.$('sample').click();
 await new Promise(r=>setImmediate(r));
 const watchdog=[...f.timers.values()].find(t=>t.ms===NEGOTIATION_DEADLINE_MS);
 assert.ok(watchdog);assert.ok(NEGOTIATION_DEADLINE_MS<20000);
 watchdog.fn();await pending;
 assert.ok(f.tracks.every(t=>t.stopped));assert.equal(f.peers[0].closed,true);
 assert.equal(f.calls.at(-1)[1].p_action,'end');assert.match(f.$('status').textContent,/demorou demais/);
 release({type:'answer',sdp:'v=0\nfake-answer'});
 await new Promise(r=>setImmediate(r));
 assert.equal(f.calls.some(([,x])=>x?.p_action==='answer'),false);
 await f.$('refresh').click();assert.match(f.$('status').textContent,/demorou demais/);
});
test('remote session absence before answer reports actionable two-device instruction',async()=>{
 const f=setup({results:[res(call('expired',true,{offer_sent:true}))]});
 await f.lab.load('thread');assert.match(f.$('status').textContent,/outra sessão não chegou/);
 assert.match(f.$('status').textContent,/dois aparelhos/);assert.equal(f.$('request').hidden,false);
});


const freshRelay=()=>({expiresAt:Date.now()+90000,iceServers:[{urls:['turns:sp-turn1.xirsys.com:443?transport=tcp'],username:'test',credential:'test-key'}]});
test('relay configuration only accepts short-lived, authorized TURN links',()=>{
 assert.equal(relayConfig(freshRelay()).iceTransportPolicy,'relay');
 for(const x of [{...freshRelay(),expiresAt:Date.now()+200000},{...freshRelay(),expiresAt:Date.now()-1},{...freshRelay(),iceServers:[{...freshRelay().iceServers[0],urls:['turn:other.invalid:80?transport=udp']}]},{...freshRelay(),iceServers:[{...freshRelay().iceServers[0],credential:undefined}]}])assert.throws(()=>relayConfig(x));
});
test('relay is requested only for consenting camera pair with both participants ready; forces relay',async()=>{
 const asks=[],f=setup({hardwarePair:true,relayCandidate:true,relayAsk:async(...args)=>{asks.push(args);return freshRelay();},
 results:[res(call('accepted',true)),res(call('accepted',true,{my_ready:true})),res(call('accepted',true,{my_ready:true,peer_ready:true})),res(call('accepted',true,{my_ready:true,peer_ready:true,offer_sent:true}))]});
 await f.lab.load('thread');f.$('consent').checked=true;await f.$('camera').click();
 assert.equal(asks.length,0);assert.equal(f.peers.length,0);
 await f.$('refresh').click();assert.deepEqual(asks,[['thread','rtc-1']]);assert.equal(f.peerConfigs[0].iceTransportPolicy,'relay');
 assert.equal(f.calls.at(-1)[1].p_action,'offer');
});
test('failed relay credentials or host-only ICE ends call, never falls back to direct',async()=>{
 for(const reject of [true,false]){
  const f=setup({hardwarePair:true,relayAsk:async()=>{if(reject)throw Error('denied');return freshRelay();},
   results:[res(call('accepted',true)),res(call('accepted',true,{my_ready:true,peer_ready:true})),res(call('ended',true))]});
  await f.lab.load('thread');f.$('consent').checked=true;await f.$('camera').click();
  assert.equal(f.calls.some(c=>c[1]?.p_action==='offer'),false);assert.equal(f.calls.at(-1)[1].p_action,'end');assert.ok(f.tracks.every(t=>t.stopped));
 }
});

test('Aurora collaborative view is gated on explicit consent, confirmed connection and actual both remote tracks',async()=>{
 const connected=call('accepted',true,{my_ready:true,peer_ready:true,offer_sent:true,answer_sent:true,ack:true,my_connected:true,peer_connected:true});
 const f=setup({results:[res(call('accepted',true)),res(connected)]});
 await f.lab.load('thread');assert.equal(f.$('collab').hidden,true);
 f.$('consent').checked=true;await f.$('sample').click();assert.equal(f.$('collab').hidden,true);
 const p=f.peers[0];p.ontrack({track:{id:'ra',kind:'audio',stop(){}}});assert.equal(f.$('collab').hidden,true);
 p.ontrack({track:{id:'rv',kind:'video',stop(){}}});assert.equal(f.$('collab').hidden,false);
 const n=f.calls.length;await f.$('collab').click();
 assert.equal(f.$('stage').attributes['data-collaborative'],'true');assert.equal(f.$('collab').attributes['aria-pressed'],'true');assert.equal(f.$('collab-note').hidden,false);
 assert.equal(f.calls.length,n);assert.equal(f.mediaRequests.length,1);
 await f.$('collab').click();assert.equal(f.$('stage').attributes['data-collaborative'],'false');assert.equal(f.$('collab-note').hidden,true);
 await f.$('collab').click();f.doc.hidden=true;f.events.visibilitychange();
 assert.equal(f.$('stage').attributes['data-collaborative'],'false');assert.equal(f.$('collab').hidden,true);assert.equal(f.$('collab-note').hidden,true);
 assert.equal(f.tracks.every(t=>t.stopped),true);
});
test('Aurora view is unavailable if the other participant has not confirmed connection',async()=>{
 const f=setup({results:[res(call('accepted',true)),res(call('accepted',true,{my_ready:true,peer_ready:true,offer_sent:true,answer_sent:true,ack:true,my_connected:true,peer_connected:false}))]});
 await f.lab.load('thread');f.$('consent').checked=true;await f.$('sample').click();
 const p=f.peers[0];p.ontrack({track:{id:'ra',kind:'audio',stop(){}}});p.ontrack({track:{id:'rv',kind:'video',stop(){}}});
 assert.equal(f.$('collab').hidden,true);await f.$('collab').click();assert.equal(f.$('stage').attributes['data-collaborative'],'false');
});

function routeStats(type='relay',selected=true){
 return new Map([
  ['audio',{type:'inbound-rtp',kind:'audio',bytesReceived:100,transportId:'transport'}],
  ['video',{type:'inbound-rtp',kind:'video',bytesReceived:200,transportId:'transport'}],
  ['transport',{type:'transport',selectedCandidatePairId:selected?'pair':undefined}],
  ['pair',{type:'candidate-pair',state:'succeeded',localCandidateId:'local'}],
  ['local',{type:'local-candidate',candidateType:type}],
  ['unused',{type:'local-candidate',candidateType:'relay'}],
 ]);
}
test('relay evidence must reference the selected successful transport of received audio and video',()=>{
 assert.equal(relayRoute(routeStats()),'relay');
 for(const type of ['host','srflx','prflx'])assert.equal(relayRoute(routeStats(type)),'direct');
 assert.equal(relayRoute(routeStats('relay',false)),'unknown');
 const missing=routeStats();missing.delete('video');assert.equal(relayRoute(missing),'unknown');
 const split=routeStats();split.get('video').transportId='other';assert.equal(relayRoute(split),'unknown');
 split.set('other',{type:'transport',selectedCandidatePairId:'otherPair'});
 split.set('otherPair',{type:'candidate-pair',state:'succeeded',localCandidateId:'direct'});
 split.set('direct',{type:'local-candidate',candidateType:'host'});assert.equal(relayRoute(split),'direct');
});
test('camera pair reports connected only after selected relay evidence; direct route ends capture',async()=>{
 for(const [type,expected] of [['relay','connected'],['host','end'],['unknown','state']]){
  const ongoing=call('accepted',true,{my_ready:true,peer_ready:true,offer_sent:true,answer_sent:true,ack:true});
  const f=setup({hardwarePair:true,relayCandidate:true,relayAsk:async()=>freshRelay(),stats:()=>routeStats(type==='unknown'?'relay':type,type!=='unknown'),
   results:[res(call('accepted',true)),res(ongoing),res(ongoing),res({...ongoing,my_connected:true})]});
  await f.lab.load('thread');f.$('consent').checked=true;await f.$('camera').click();
  f.peers[0].connectionState='connected';await f.$('refresh').click();
  assert.equal(f.calls.at(-1)[1].p_action,expected);
  if(type!=='relay')assert(!f.calls.some(x=>x[1]?.p_action==='connected'));
  if(type==='host')assert(f.peers[0].closed);
  if(type==='unknown')assert.match(f.$('status').textContent,/confirmação da rota/);
 }
});

test('initial camera constraints reduce only on reported slow data; hardware tests stay fixed',()=>{
 const {cameraConstraints}=require('../beta-public/beta-rtc');
 const ordinary=cameraConstraints(undefined);
 assert.deepEqual(ordinary.video,{width:{ideal:480},height:{ideal:360},frameRate:{ideal:15,max:24},facingMode:'user'});
 for(const network of [{saveData:true},{effectiveType:'2g'},{effectiveType:'3g'},{effectiveType:'slow-2g'}]){
  const low=cameraConstraints(network);
  assert.deepEqual(low.video,{width:{ideal:320},height:{ideal:240},frameRate:{ideal:10,max:15},facingMode:'user'});
  assert.deepEqual(low.audio,ordinary.audio);
  assert.deepEqual(cameraConstraints(network,true).video,{...ordinary.video,facingMode:{ideal:'environment'}});
 }
 assert.deepEqual(cameraConstraints({effectiveType:'4g',saveData:false}),ordinary);
});


const connectedFree=()=>call('accepted',true,{my_ready:true,peer_ready:true,offer_sent:true,answer_sent:true,ack:true,my_connected:true,peer_connected:true});
async function startFree(f){await f.lab.load('thread');f.$('consent').checked=true;await f.$('sample').click();const p=f.peers[0];p.connectionState='connected';p.onconnectionstatechange();return p;}
function interrupt(p){p.connectionState='disconnected';return p.onconnectionstatechange();}
function reconnect(p){p.connectionState='connected';return p.onconnectionstatechange();}
test('short interruption pauses outgoing tracks, verifies the same call and preserves the user mute',async()=>{
 const f=setup({results:[res(call('accepted',true)),res(connectedFree())]});const p=await startFree(f);
 await f.$('mute').click();assert.equal(f.tracks[0].enabled,false);
 interrupt(p);assert.ok(f.tracks.every(t=>!t.enabled&&!t.stopped));assert.equal(f.$('mute').hidden,true);
 assert.ok([...f.timers.values()].some(t=>t.ms===RECOVERY_GRACE_MS));
 await reconnect(p);assert.equal(f.calls.at(-1)[1].p_action,'state');assert.equal(f.tracks[0].enabled,false);assert.equal(f.tracks[1].enabled,true);
 assert.equal(f.mediaRequests.length,1);assert.equal(f.peers.length,1);assert.ok(![...f.timers.values()].some(t=>t.ms===RECOVERY_GRACE_MS));
});
test('unconfirmed call and paid or hardware modes still stop immediately',async()=>{
 const f=setup({results:[res(call('accepted',true)),res({...connectedFree(),peer_connected:false})]});const p=await startFree(f);interrupt(p);
 assert.ok(f.tracks.every(t=>t.stopped));assert.equal(f.calls.at(-1)[1].p_action,'end');
 const paidF=setup({syntheticOnly:true,meterEnabled:true,results:[paid(call('accepted',true)),paid(connectedFree())]});
 const paidP=await startFree(paidF);interrupt(paidP);assert.ok(paidF.tracks.every(t=>t.stopped));
 const hw=setup({hardwarePair:true,results:[res(call('accepted',true)),res(connectedFree())]});await hw.lab.load('thread');hw.$('consent').checked=true;await hw.$('camera').click();interrupt(hw.peers[0]);assert.ok(hw.tracks.every(t=>t.stopped));
});
test('recovery timeout stops tracks and late transport events cannot reopen them',async()=>{
 const f=setup({results:[res(call('accepted',true)),res(connectedFree())]});const p=await startFree(f);interrupt(p);
 const watchdog=[...f.timers.values()].find(t=>t.ms===RECOVERY_GRACE_MS);watchdog.fn();assert.ok(f.tracks.every(t=>t.stopped));assert.equal(p.closed,true);assert.equal(p.onconnectionstatechange,null);assert.equal(f.calls.at(-1)[1].p_action,'end');
 assert.equal(f.mediaRequests.length,1);
});
test('server end, hidden page and withdrawn consent never restore outgoing tracks',async()=>{
 const ended=setup({results:[res(call('accepted',true)),res(connectedFree()),res(call('ended',true))]});const p=await startFree(ended);interrupt(p);await reconnect(p);assert.ok(ended.tracks.every(t=>t.stopped));
 for(const reason of ['hidden','consent']){
  const f=setup({results:[res(call('accepted',true)),res(connectedFree())]});const p=await startFree(f);interrupt(p);
  if(reason==='hidden'){f.doc.hidden=true;f.events.visibilitychange();}else{f.$('consent').checked=false;f.$('consent').events.change();}
  assert.ok(f.tracks.every(t=>t.stopped));assert.equal(p.closed,true);assert.equal(f.calls.at(-1)[1].p_action,'end');
 }
});
test('state responses started before the latest interruption cannot resume tracks',async()=>{
 let resolve,next=0;
 const f=setup({rpc:(name,args)=>{if(name==='beta_rtc_ready')return {data:true};if(args.p_action==='ready')return {data:res(connectedFree())};if(args.p_action==='end')return {data:res(call('ended',true))};if(args.p_action==='state'&&next++===0)return {data:res(call('accepted',true))};return new Promise(r=>{resolve=r;});}});
 const p=await startFree(f);interrupt(p);const pending=reconnect(p);assert.ok(resolve);
 interrupt(p);reconnect(p);resolve({data:res(connectedFree())});await pending;assert.ok(f.tracks.every(t=>!t.enabled));
 const verify=f.$('refresh').click();resolve({data:res(connectedFree())});await verify;assert.ok(f.tracks.every(t=>t.enabled));assert.equal(f.mediaRequests.length,1);
});
test('cancelled async recovery cannot restore ended tracks after leaving the page',async()=>{
 let resolve,next=0;
 const f=setup({rpc:(name,args)=>{if(name==='beta_rtc_ready')return {data:true};if(args.p_action==='ready')return {data:res(connectedFree())};if(args.p_action==='end')return {data:res(call('ended',true))};if(args.p_action==='state'&&next++===0)return {data:res(call('accepted',true))};return new Promise(r=>{resolve=r;});}});
 const p=await startFree(f);interrupt(p);const pending=reconnect(p);f.doc.hidden=true;f.events.visibilitychange();resolve({data:res(connectedFree())});await pending;assert.ok(f.tracks.every(t=>t.stopped&&!t.enabled));assert.equal(p.closed,true);
});
