import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createLiveEarnings} from '../live-net-summary.mjs';

const html=fs.readFileSync(new URL('../live.html',import.meta.url),'utf8');
// Execute the actual inline camera and final-summary handlers, with synthetic tracks.
const begin=html.indexOf('// Keep the private session and its test gifts independent');
const end=html.indexOf("$('pauseCamera').onclick=",begin);
assert.ok(begin>=0&&end>begin);
const finish=html.match(/function finishCreatorLive\(\)\{[^\n]+\}/)?.[0];
assert.ok(finish);
function fixture(){
 const classes=()=>{const set=new Set();return {add:x=>set.add(x),remove:x=>set.delete(x),contains:x=>set.has(x)};};
 const elements=new Map();
 const $=id=>{if(!elements.has(id))elements.set(id,{hidden:false,textContent:'',disabled:false,replaceChildren(){},querySelector(){return this;}});return elements.get(id);};
 const stage={classList:classes(),querySelector:()=>null};
 let error=false,awaiting=null,requests=0,resets=0,dialogOpened=0,lastTrack,studioOpened=0;
 const tracks=[];
 let denyAudio=false,audioRequests=0;
 const getUserMedia=async(constraints)=>{
   requests++;
   if(constraints.audio)audioRequests++;
   if(awaiting){const ready=awaiting;await ready;}
   if(error||denyAudio&&constraints.audio)throw Error('device unavailable');
   function makeTrack(kind){
     let stopped=false,onEnded;
     const track={kind,enabled:true,stop(){stopped=true;},get stopped(){return stopped;},get readyState(){return stopped?'ended':'live';},addEventListener(type,handler){if(type==='ended')onEnded=handler;},end(){onEnded?.();}};
     tracks.push(track);return track;
   }
   const media=[];
   if(constraints.video){const track=makeTrack('video');media.push(track);lastTrack=track;}
   if(constraints.audio)media.push(makeTrack('audio'));
   return {getTracks:()=>[...media],getVideoTracks:()=>media.filter(t=>t.kind==='video'),getAudioTracks:()=>media.filter(t=>t.kind==='audio'),addTrack(t){media.push(t);},removeTrack(t){const i=media.indexOf(t);if(i>=0)media.splice(i,1);}};
 };
 const context=vm.createContext({
   $,stage,createLiveEarnings,document:{body:{classList:classes()}},navigator:{mediaDevices:{getUserMedia}},
   clearTimeout(){},syncStudioMeta(){},toggleGifts(){},loadPrivateHost:async()=>{},hostPanel(){},liveMenu(){},
   resetLive(){resets++;},openStudio(){studioOpened++;},creatorNetDialog:{showModal(){dialogOpened++;}},netCoins:$('net'),
 });
 vm.runInContext(`let studioActive=false,studioEarnings=null,studioGiftSerial=0,studioMeta=null,studioInfoVisible=false,creatorShare=30,
 localStream=null,hostEpoch=0,facing='user',cameraBusy=false,timer,celebrationTimer;
 function clearPrivateHost(){hostEpoch++;}
 ${html.slice(begin,end)}
 ${finish}
 globalThis.api={prepareLocalCamera,startLocal,stopLocal,finishCreatorLive,
 gift(coins){return studioEarnings?.acceptTestGift('local-'+(++studioGiftSerial),coins)??false;},
 get active(){return studioActive;},get details(){return studioMeta;},get busy(){return cameraBusy;},get audio(){return localStream?.getAudioTracks().filter(t=>t.readyState==='live').length||0;}};
 `,context);
 return {api:context.api,$,stage,tracks,track:()=>lastTrack,stats:()=>({requests,audioRequests,resets,dialogOpened,studioOpened}),
   fail:state=>error=state,denyAudio:state=>denyAudio=state,defer(){let resolve;awaiting=new Promise(r=>resolve=r);return ()=>{awaiting=null;resolve();};}};
}
const meta={title:'Prévia de teste',category:'conversa',description:''};
test('fresh preview starts from zero and camera replacement preserves earned test gifts and metadata',async()=>{
 const f=fixture();assert.equal(await f.api.startLocal(meta),true);
 assert.equal(f.api.gift(100),true);const first=f.track();assert.equal(await f.api.startLocal(meta),true);
 assert.equal(first.stopped,true);assert.equal(f.api.active,true);assert.equal(f.api.details.title,meta.title);
 assert.equal(f.api.gift(30),true);f.api.finishCreatorLive();
 assert.equal(f.$('net').textContent,'39 moedas');assert.equal(f.stats().dialogOpened,1);
 assert.equal(f.track().stopped,true);assert.equal(f.api.active,false);assert.equal(f.api.gift(100),false);
 assert.equal(await f.api.startLocal(meta),true);f.api.finishCreatorLive();
 assert.equal(f.$('net').textContent,'0 moedas');assert.equal(f.stats().dialogOpened,2);
});
test('failed camera replacement and manual or unexpected camera stop keep the same private preview',async()=>{
 const f=fixture();await f.api.startLocal(meta);f.api.gift(100);
 f.fail(true);assert.equal(await f.api.startLocal(meta),false);assert.equal(f.api.active,true);
 assert.equal(f.stage.classList.contains('private-studio'),true);assert.equal(f.stage.classList.contains('camera-on'),false);
 f.api.gift(30);f.fail(false);assert.equal(await f.api.startLocal(meta),true);
 f.track().end();assert.equal(f.api.active,true);assert.equal(f.stage.classList.contains('private-studio'),true);
 assert.equal(await f.api.startLocal(meta),true);f.$('stopCamera').onclick();assert.equal(f.api.active,true);
 f.api.finishCreatorLive();assert.equal(f.$('net').textContent,'39 moedas');
 assert.equal(f.stage.classList.contains('private-studio'),false);
});
test('ending while camera permission is pending discards the late stream and does not reopen the preview',async()=>{
 const f=fixture();await f.api.startLocal(meta);f.api.gift(100);
 const complete=f.defer();const pending=f.api.startLocal(meta);assert.equal(f.api.busy,true);
 f.api.finishCreatorLive();assert.equal(f.$('net').textContent,'30 moedas');complete();
 assert.equal(await pending,false);assert.equal(f.track().stopped,true);assert.equal(f.api.active,false);
 assert.equal(f.stage.classList.contains('private-studio'),false);
 assert.equal(f.stats().dialogOpened,1);
});
test('cancelled initial camera permission cannot create earnings; camera shortcut opens preparation',async()=>{
 const f=fixture();f.$('cameraToggle').onclick();assert.equal(f.stats().studioOpened,1);
 const complete=f.defer();const pending=f.api.startLocal(meta);
 f.api.stopLocal();complete();assert.equal(await pending,false);assert.equal(f.track().stopped,true);
 assert.equal(f.api.active,false);assert.equal(f.api.gift(100),false);
 f.api.finishCreatorLive();assert.equal(f.stats().dialogOpened,0);
});


test('camera preparation is local and has no session or gifts before Start',async()=>{
 const f=fixture();assert.equal(await f.api.prepareLocalCamera(),true);
 assert.equal(f.api.active,false);assert.equal(f.api.gift(100),false);assert.equal(f.stats().audioRequests,0);assert.equal(f.api.audio,0);
 assert.equal(f.stage.classList.contains('camera-on'),true);assert.equal(f.stage.classList.contains('private-studio'),false);
 assert.equal(await f.api.startLocal({title:'',description:''},true),true);
 assert.equal(f.stats().requests,2);assert.equal(f.stats().audioRequests,1);assert.equal(f.api.audio,1);assert.equal(f.api.active,true);assert.equal(f.api.gift(100),true);
 f.api.finishCreatorLive();assert.equal(f.track().stopped,true);
});
test('cancelling preparation stops the camera and late permission cannot start a session',async()=>{
 const f=fixture();const complete=f.defer();const pending=f.api.prepareLocalCamera();
 f.api.stopLocal();complete();assert.equal(await pending,false);
 assert.equal(f.track().stopped,true);assert.equal(f.api.active,false);assert.equal(f.api.gift(100),false);
});

test('microphone denial does not start the preview and permits retry',async()=>{
 const f=fixture();await f.api.prepareLocalCamera();f.denyAudio(true);
 assert.equal(await f.api.startLocal(meta,true),false);
 assert.equal(f.api.active,false);assert.equal(f.api.audio,0);assert.equal(f.track().stopped,false);
 f.denyAudio(false);assert.equal(await f.api.startLocal(meta,true),true);assert.equal(f.api.audio,1);
 f.api.finishCreatorLive();assert.ok(f.tracks.every(t=>t.stopped));
});
test('cancelling while microphone permission is pending stops late audio',async()=>{
 const f=fixture();await f.api.prepareLocalCamera();const complete=f.defer();
 const pending=f.api.startLocal(meta,true);f.api.stopLocal();complete();
 assert.equal(await pending,false);assert.equal(f.api.active,false);assert.ok(f.tracks.every(t=>t.stopped));
});
