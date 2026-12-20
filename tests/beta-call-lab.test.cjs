'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createCallLab,duration}=require('../beta-public/beta-call-lab');
class El{constructor(){this.hidden=false;this.disabled=false;this.textContent='';this.events={};}addEventListener(n,fn){this.events[n]=fn;}click(){return this.events.click?.();}}
const res=call=>({test_coins:300,earned_test_coins:0,call});
const call=(state,is_caller,overrides={})=>({id:'call-1',state,is_caller,seconds:0,estimated_coins:0,charged_coins:0,creator_coins:0,platform_coins:0,...overrides});
function setup({ready=true,results=[res(null)],rpc}={}){
 const calls=[],els=new Map(),timers=new Map();let next=0;
 const doc={hidden:false,getElementById(id){if(!els.has(id))els.set(id,new El());return els.get(id);},addEventListener(){}};
 const api={async rpc(n,args){calls.push([n,args]);if(rpc)return rpc(n,args);return {data:n==='beta_call_ready'?ready:(results.length>1?results.shift():results[0])}}};
 const lab=createCallLab(api,doc,{set(fn){const id=++next;timers.set(id,fn);return id;},clear(id){timers.delete(id);}});
 return {lab,$:id=>doc.getElementById('call-lab-'+id),calls,timers};
}
test('closed gate never loads call or displays invite controls',async()=>{
 const f=setup({ready:false});await f.lab.load('thread');assert.equal(f.$('panel').hidden,true);assert.deepEqual(f.calls.map(c=>c[0]),['beta_call_ready']);assert.equal(f.timers.size,0);
});
test('request is explicit, with null call ID, no browser-provided rate or duration',async()=>{
 const f=setup({results:[res(null),res(call('pending',true))]});await f.lab.load('thread');assert.equal(f.$('request').hidden,false);
 await f.$('request').click();assert.deepEqual(f.calls.at(-1),['beta_call_action',{p_thread:'thread',p_action:'request',p_call:null}]);assert.equal(f.$('cancel').hidden,false);assert.equal(f.$('accept').hidden,true);
});
test('only recipient gets accept/decline and starts after server reports active',async()=>{
 const f=setup({results:[res(call('pending',false)),res(call('active',false,{seconds:10,estimated_coins:5}))]});
 await f.lab.load('thread');assert.equal(f.$('accept').hidden,false);assert.equal(f.$('decline').hidden,false);assert.equal(f.$('stage').hidden,true);
 await f.$('accept').click();assert.deepEqual(f.calls.at(-1),['beta_call_action',{p_thread:'thread',p_action:'accept',p_call:'call-1'}]);
 assert.equal(f.$('stage').hidden,false);assert.equal(f.$('time').textContent,'00:10');assert.match(f.$('cost').textContent,/1,5 moedas fictícias/);
});
test('server-settled call renders paid coins and clears simulated stage',async()=>{
 const f=setup({results:[res(call('active',true,{seconds:40,estimated_coins:20})),{...res(call('ended',true,{seconds:41,estimated_coins:20,charged_coins:20,creator_coins:6,platform_coins:14})),test_coins:280}]});
 await f.lab.load('thread');await f.$('end').click();assert.deepEqual(f.calls.at(-1),['beta_call_action',{p_thread:'thread',p_action:'end',p_call:'call-1'}]);assert.match(f.$('cost').textContent,/Pago: 20/);assert.equal(f.$('stage').hidden,true);assert.match(f.$('balance').textContent,/280 moedas/);
});
test('caller cannot accept via hidden button; reset cancels poll',async()=>{
 const f=setup({results:[res(call('pending',true))]});await f.lab.load('thread');const before=f.calls.length;await f.$('accept').click();assert.equal(f.calls.length,before);assert.equal(f.timers.size,1);f.lab.reset();assert.equal(f.timers.size,0);assert.equal(f.$('panel').hidden,true);
});
test('stale result after reset never exposes conversation or wallet',async()=>{
 let done;const f=setup({rpc:n=>n==='beta_call_ready'?Promise.resolve({data:true}):new Promise(r=>{done=r;})});
 const pending=f.lab.load('thread');while(!done)await new Promise(r=>setImmediate(r));f.lab.reset();done({data:res(call('active',true))});await pending;
 assert.equal(f.$('panel').hidden,true);assert.equal(f.$('balance').textContent,'');assert.equal(f.timers.size,0);
});
test('unknown response hides panel rather than claiming a call started',async()=>{
 const f=setup({results:[res(call('unknown',true))]});await f.lab.load('thread');assert.equal(f.$('panel').hidden,true);assert.equal(f.$('stage').hidden,true);
});
test('duplicate click does not create a duplicate call request while pending',async()=>{
 let done;let actionCount=0;const f=setup({rpc:(n,args)=>{if(n==='beta_call_ready')return Promise.resolve({data:true});if(args.p_action==='state')return Promise.resolve({data:res(null)});actionCount++;return new Promise(r=>done=r);}});
 await f.lab.load('thread');const p=f.$('request').click();await f.$('request').click();assert.equal(actionCount,1);done({data:res(call('pending',true))});await p;
});
test('beta keeps camera, microphone and real payments disabled',()=>{
 const fs=require('node:fs'),path=require('node:path');const headers=fs.readFileSync(path.join(__dirname,'../beta-public/_headers'),'utf8');assert.match(headers,/camera=\(\), microphone=\(\).*payment=\(\)/);
 const js=fs.readFileSync(path.join(__dirname,'../beta-public/beta-call-lab.js'),'utf8');assert.doesNotMatch(js,/getUserMedia|RTCPeerConnection/);
 assert.equal(duration(120),'02:00');
});
