'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../beta-public/beta-monetization-placement.js'),'utf8');
class Element{
 constructor(){this.hidden=false;this.textContent='';this.children=[];this.events={};this.classes=new Set();this.classList={add:(...a)=>a.forEach(x=>this.classes.add(x)),remove:(...a)=>a.forEach(x=>this.classes.delete(x))};}
 replaceChildren(...a){this.children=a;} append(...a){this.children.push(...a);} setAttribute(){} addEventListener(k,fn){this.events[k]=fn;} click(){return this.events.click?.();}
}
function fixture(){
 const els=new Map(),events={},calls=[],state={benefits:[],ads:[{subject:'Marca-teste',ends_at:'2099-01-01'}],boosts:[{subject:'@criador_teste',ends_at:'2099-01-01'}],denied:false};
 const el=id=>{if(!els.has(id))els.set(id,new Element());return els.get(id);};
 const doc={hidden:false,getElementById:el,createElement:()=>new Element(),addEventListener:(k,fn)=>events[k]=fn};
 let timer;
 const scheduler={setTimeout(fn){timer=fn;return 1;},clearTimeout(){timer=null;}};
 const api={rpc:async name=>{calls.push(name);if(state.denied)return {error:'denied'};if(name==='beta_mon_placements')return {data:{ads:state.ads,boosts:state.boosts}};if(name==='beta_mon_benefits')return {data:state.benefits};throw Error(name);}};
 const ctx=vm.createContext({});vm.runInContext(src,ctx);
 const module=ctx.BaboBetaMonPlacement.mount(api,doc,scheduler);
 return {el,doc,events,calls,state,module,expire:()=>timer?.()};
}
const diamond=['vip_badge','no_ads','live_entrance'];
test('guest and Gold cannot preview Diamond entrance, Diamond may after server confirmation',async()=>{
 const f=fixture(); const btn=f.el('mon-vip-preview'),stage=f.el('mon-vip-stage');
 assert.equal(btn.hidden,true);assert.equal(stage.hidden,true);
 await f.module.refresh('a');assert.equal(btn.hidden,true);
 f.state.benefits=['vip_badge','no_ads'];await f.module.refresh('a');
 assert.equal(f.el('mon-badge').textContent,'VIP Gold');assert.equal(btn.hidden,true);
 f.state.benefits=diamond;await f.module.refresh('a');
 assert.equal(f.el('mon-badge').textContent,'VIP Diamond');assert.equal(btn.hidden,false);
 assert.equal(f.el('mon-ads').children.length,0);assert.equal(f.el('mon-boosts').children.length,1);
 const before=f.calls.length;await btn.click();assert.equal(f.calls.length,before+2);
 assert.equal(stage.hidden,false);assert.equal(stage.children.length,1);
 assert.equal(stage.children[0].className,'aurora-vip-entrance');
 assert.equal(stage.children[0].children[1].children[1].textContent,'Prévia local · sem transmissão');
 assert(f.calls.every(x=>['beta_mon_placements','beta_mon_benefits'].includes(x)));
});
test('revocation between display and click prevents preview',async()=>{
 const f=fixture();f.state.benefits=diamond;await f.module.refresh('a');
 f.state.benefits=[];await f.el('mon-vip-preview').click();
 assert.equal(f.el('mon-vip-stage').hidden,true);assert.equal(f.el('mon-vip-preview').hidden,true);
});
test('logout, denial and tab hiding clear the preview',async()=>{
 const f=fixture();f.state.benefits=diamond;await f.module.refresh('a');await f.el('mon-vip-preview').click();
 f.module.reset();assert.equal(f.el('mon-vip-stage').hidden,true);assert.equal(f.el('mon-vip-preview').hidden,true);
 await f.module.refresh('a');await f.el('mon-vip-preview').click();
 f.doc.hidden=true;f.events.visibilitychange();assert.equal(f.el('mon-vip-stage').children.length,0);
 f.doc.hidden=false;f.state.denied=true;await f.module.refresh('a');
 assert.equal(f.el('mon-vip-preview').hidden,true);assert.equal(f.el('mon-badge').hidden,true);
});
test('account switch and late entitlement cannot reveal previous account preview',async()=>{
 const f=fixture();f.state.benefits=diamond;await f.module.refresh('a');
 f.state.benefits=[];await f.module.refresh('b');
 assert.equal(f.el('mon-vip-preview').hidden,true);assert.equal(f.el('mon-vip-stage').children.length,0);
 const p=f.module.refresh('b');f.module.reset();await p;
 assert.equal(f.el('mon-vip-preview').hidden,true);assert.equal(f.el('mon-badge').hidden,true);
});
test('expiry rechecks eligibility and does not replay entrance',async()=>{
 const f=fixture();f.state.benefits=diamond;await f.module.refresh('a');await f.el('mon-vip-preview').click();
 f.state.benefits=[];f.expire();await new Promise(r=>setImmediate(r));assert.equal(f.el('mon-vip-stage').hidden,true);
 assert.equal(f.el('mon-vip-preview').hidden,true);
});
