import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../live.html',import.meta.url),'utf8');
const read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8');
function fake(user){
 const a=html.indexOf('async function prepareStudioCamera(){'),b=html.indexOf('function openStudio(){',a);
 assert.ok(a>=0&&b>a);
 const elements=new Map();const $=id=>{if(!elements.has(id))elements.set(id,{hidden:false,disabled:false,textContent:'',focus(){}});return elements.get(id);};
 let awaits=null,calls=0,stops=0;
 const track={readyState:'live',stop(){stops++;},addEventListener(){}};
 const stream={getTracks:()=>[track],getVideoTracks:()=>[track]};
 const ctx=vm.createContext({$,document:{hidden:false},studioDialog:{open:true},studioGo:$('studioGo'),studioStatus:$('studioStatus'),
  ownerClient:{auth:{getUser:async()=>({data:{user}})}},navigator:{mediaDevices:{getUserMedia:async()=>{calls++;if(awaits)await awaits;return stream;}}},
  stage:{classList:{add(){}}},releaseLocalCamera(){},launchCountdown:{cancel(){}}});
 vm.runInContext('let cameraBusy=false,studioActive=false,studioPrepareVersion=0,localStream,facing="user";'+html.slice(a,b)+';globalThis.prepare=prepareStudioCamera;globalThis.invalidate=()=>{studioPrepareVersion++;studioDialog.open=false;};',ctx);
 return {ctx,$,counts:()=>({calls,stops}),delay(){let finish;awaits=new Promise(r=>finish=r);return finish;}};
}
const adultSession={id:'real-auth-fixture',email_confirmed_at:'now'};
test('private direct camera rejects absent, anonymous or unconfirmed session',async()=>{
 for(const user of [null,{id:'x'},{...adultSession,is_anonymous:true}]){const f=fake(user);await f.ctx.prepare();assert.equal(f.counts().calls,0);assert.equal(f.$('studioLogin').hidden,false);}
});
test('direct preview starts local video and discards a pending camera after closing',async()=>{
 const f=fake(adultSession);await f.ctx.prepare();assert.deepEqual(f.counts(),{calls:1,stops:0});assert.equal(f.$('studioGo').disabled,false);
 const g=fake(adultSession),release=g.delay(),q=g.ctx.prepare();await new Promise(setImmediate);assert.equal(g.counts().calls,1);g.ctx.invalidate();release();await q;assert.deepEqual(g.counts(),{calls:1,stops:1});
});
test('no separate catalogue; home cards are real-source only and gift display uses text',()=>{
 const home=read('index.html');
 assert.match(home,/id="homeLiveCards"[^>]*hidden/);
 assert.doesNotMatch(home,/href="\/ao-vivo\.html"/);
 assert.match(read('ao-vivo.html'),/url=\/live\.html\?studio=1/);
 assert.match(html,/sender\.textContent=.*' enviou'/);
 assert.match(html,/Apoiador de teste/);assert.match(html,/u\.id===OWNER_ID/);
 assert.match(html,/sem transmissão, espectadores reais ou cobranças/);
});

test('the compact gift notification keeps the sender and label together',()=>{
 const css=read('live-studio-entry.css');
 assert.match(html,/caption\.append\(sender,label\);fx\.append\(caption\)/);
 assert.match(css,/#liveStage #effect\{[^}]*padding:3px 8px/);
 assert.match(css,/#liveStage #effect \.gift-effect-caption\{/);
});
