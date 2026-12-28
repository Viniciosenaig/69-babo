const test=require('node:test'),assert=require('node:assert/strict');
const {mount}=require('../beta-public/beta-aurora-events.js');
const ids={campaign:'11111111-1111-4111-8111-111111111111',event:'22222222-2222-4222-8222-222222222222',request:'33333333-3333-4333-8333-333333333333'};
class El{constructor(){this.children=[];this.hidden=false;this.value='';this.textContent='';this.events={};}replaceChildren(...a){this.children=a;}append(...a){this.children.push(...a);if(a[0]?.value&&!this.value)this.value=a[0].value;}addEventListener(k,f){this.events[k]=f;}}
function fixture(){
 const els=new Map(),calls=[],listeners={};
 const el=id=>{if(!els.has(id))els.set(id,new El());return els.get(id);};
 const state={allowed:false,denied:false,fail:false,events:[],managed:[]};
 const doc={getElementById:el,createElement:()=>new El(),hidden:false,addEventListener:(k,f)=>listeners[k]=f};
 const campaign={id:ids.campaign,subject:'Marca Teste',ends_at:'2099-06-01'};
 const api={rpc:async(name,a)=>{assert.equal(name,'beta_aurora_events');calls.push(a);if(state.denied)return{error:'denied'};if(a.p_action==='list')return {data:{can_manage:state.allowed,events:state.events,campaigns:state.allowed&&!state.campaignUnavailable?[campaign]:[],managed:state.managed}};if(a.p_action==='lookup')return{data:{simulated:true,found:!!state.found,id:state.found?ids.event:undefined,cancelled:!!state.cancelled}};if(state.fail){if(state.commitOnFail){state.found=true;state.campaignUnavailable=true;}return{error:'unconfirmed'};}return{data:{id:ids.event,simulated:true}};}};
 let timer;
 const scheduler={setTimeout(fn){timer=fn;return 1;},clearTimeout(){timer=null;},crypto:{randomUUID:()=>ids.request}};
 const m=mount(api,doc,scheduler);const $=id=>el('aurora-event-'+id);
 return {m,$,state,calls,doc,listeners};
}
const item={id:ids.event,title:'Ensaio Aurora',sponsor:'Marca Teste',starts_at:'2099-01-01T19:00:00-03:00',ends_at:'2099-01-01T19:30:00-03:00'};
const submit=f=>f.$('form').events.submit({preventDefault(){}});
test('closed release or missing RPC hides events, controls and catalog',async()=>{
 const f=fixture();f.state.denied=true;await f.m.refresh('a');assert.equal(f.$('section').hidden,true);assert.equal(f.$('admin').hidden,true);
 assert.equal(f.calls.length,1);
});
test('eligible viewer sees explicitly sponsored event but no management',async()=>{
 const f=fixture();f.state.events=[item];await f.m.refresh('a');
 assert.equal(f.$('section').hidden,false);assert.equal(f.$('admin').hidden,true);
 assert.equal(f.$('list').children[0].children[2].textContent,'Patrocinado · Marca Teste');
 f.state.events=[];await f.m.refresh('a');assert.equal(f.$('section').hidden,true);
});
test('admin schedules with selected confirmed campaign and Brasília offset, reusing request on uncertainty',async()=>{
 const f=fixture();f.state.allowed=true;await f.m.refresh('a');assert.equal(f.$('admin').hidden,false);
 f.$('campaign').value=ids.campaign;f.$('title').value='Ensaio Aurora';f.$('start').value='2099-01-01T19:00';f.state.fail=true;await submit(f);
 f.state.fail=false;await submit(f);
 const calls=f.calls.filter(x=>x.p_action==='schedule');assert.equal(calls.length,2);assert.equal(calls[0].p_request,calls[1].p_request);assert.equal(calls[1].p_start,'2099-01-01T19:00:00-03:00');
 assert.equal(calls[1].p_order,ids.campaign);
});
test('admin cancellation is confined to returned managed event; reset clears all data',async()=>{
 const f=fixture();f.state.allowed=true;f.state.managed=[item];await f.m.refresh('a');
 const button=f.$('managed').children[0].children[3];await button.events.click();
 assert.equal(f.calls.find(x=>x.p_action==='cancel').p_event,ids.event);
 f.m.reset();assert.equal(f.$('section').hidden,true);assert.equal(f.$('managed').children.length,0);
});
test('late response after logout and invalid event do not expose data',async()=>{
 const f=fixture();f.state.events=[{...item,id:'bad'}];await f.m.refresh('a');assert.equal(f.$('section').hidden,true);
 f.state.events=[item];const p=f.m.refresh('a');f.m.reset();await p;assert.equal(f.$('section').hidden,true);
});

test('lost confirmation recovers an already committed event even after its campaign leaves the available list',async()=>{
 const f=fixture();f.state.allowed=true;await f.m.refresh('a');
 f.$('campaign').value=ids.campaign;f.$('title').value='Ensaio Aurora';f.$('start').value='2099-01-01T19:00';
 f.state.fail=true;f.state.commitOnFail=true;await submit(f);
 assert.equal(f.calls.filter(x=>x.p_action==='schedule').length,1);
 assert.equal(f.calls.find(x=>x.p_action==='lookup').p_request,ids.request);
 assert.match(f.$('status').textContent,/localizado e confirmado/);
 assert.equal(f.$('title').value,'');
 assert.equal(f.$('schedule').disabled,true);
});
test('recovery reports a cancelled event without scheduling it again',async()=>{
 const f=fixture();f.state.allowed=true;await f.m.refresh('a');
 f.$('campaign').value=ids.campaign;f.$('title').value='Ensaio Aurora';f.$('start').value='2099-01-01T19:00';
 f.state.fail=true;f.state.commitOnFail=true;f.state.cancelled=true;await submit(f);
 assert.match(f.$('status').textContent,/foi cancelado/);
 assert.equal(f.calls.filter(x=>x.p_action==='schedule').length,1);
});
