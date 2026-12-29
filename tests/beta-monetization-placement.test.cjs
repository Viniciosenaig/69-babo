const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');
class El{children=[];hidden=false;textContent='';classList={add(){},remove(){}};replaceChildren(){this.children=[];}append(...v){this.children.push(...v);}}
const code=fs.readFileSync(require.resolve('../beta-public/beta-monetization-placement.js'),'utf8');
const expiry=new Date(Date.now()+60000).toISOString();
function harness(replies){
 const nodes=Object.fromEntries(['mon-placement','mon-ads','mon-boosts','mon-badge'].map(k=>[k,new El()]));
 const doc={getElementById:k=>nodes[k],createElement:()=>new El(),addEventListener(){},hidden:false};
 const globals=vm.createContext({}); vm.runInContext(code,globals);
 const store=globals.BaboBetaMonPlacement.mount({rpc:k=>replies[k]},doc,{setTimeout:()=>1,clearTimeout(){}});
 return {nodes,store};
}
const placements={data:{ads:[{subject:'<b>Teste</b>',ends_at:expiry},{subject:'Expirado',ends_at:'2024-01-01'}],boosts:[{subject:'@demo',ends_at:expiry},{subject:'@<script>',ends_at:expiry}]}};
test('Ads and Boost are labeled, expired placements omitted, sponsor content is text only',async()=>{
 const {nodes,store}=harness({beta_mon_placements:placements,beta_mon_benefits:{data:[]}});
 await store.refresh('a');assert.equal(nodes['mon-placement'].hidden,false);
 assert.equal(nodes['mon-ads'].children.length,1);assert.equal(nodes['mon-ads'].children[0].children[0].textContent,'<b>Teste</b>');
 assert.equal(nodes['mon-ads'].children[0].children[1].textContent,'Patrocinado');
 assert.equal(nodes['mon-boosts'].children.length,1);
 assert.equal(nodes['mon-boosts'].children[0].children[1].textContent,'Perfil impulsionado');
});
test('Gold and Diamond suppress Ads without suppressing labeled creator boosts',async()=>{
 for(const premium of [false,true]){
  const own=['vip_badge','no_ads',...(premium?['live_entrance']:[])];
  const {nodes,store}=harness({beta_mon_placements:placements,beta_mon_benefits:{data:own}});
  await store.refresh('a');assert.equal(nodes['mon-ads'].children.length,0);
  assert.equal(nodes['mon-boosts'].children.length,1);assert.equal(nodes['mon-badge'].textContent,premium?'VIP Diamond':'VIP Gold');
  store.reset();assert.equal(nodes['mon-badge'].hidden,true);assert.equal(nodes['mon-placement'].hidden,true);
 }
});
test('failed and late authorizations never render stale status',async()=>{
 let finish;const {nodes,store}=harness({beta_mon_placements:new Promise(r=>{finish=r;}),beta_mon_benefits:{data:['vip_badge']}});
 const run=store.refresh('a');store.reset();finish(placements);await run;
 assert.equal(nodes['mon-badge'].hidden,true);assert.equal(nodes['mon-placement'].hidden,true);
 const b=harness({beta_mon_placements:placements,beta_mon_benefits:{error:true}});
 await b.store.refresh('a');assert.equal(b.nodes['mon-placement'].hidden,true);
});

test('placements disclose sponsorship and real server validity and schedule the earliest expiry',async()=>{
 const stamp=Date.parse('2026-12-29T12:00:00Z');
 let now=stamp,timer,delay,cleared=0,blocked=false;
 class Clock extends Date{static now(){return now;}}
 const nodes=Object.fromEntries(['mon-placement','mon-ads','mon-boosts','mon-badge'].map(k=>[k,new El()]));
 const events={};const doc={getElementById:k=>nodes[k],createElement:()=>new El(),addEventListener:(k,fn)=>events[k]=fn,hidden:false};
 const ctx=vm.createContext({Date:Clock});vm.runInContext(code,ctx);
 const api={rpc:async name=>{
  if(blocked)throw Error('offline');
  return name==='beta_mon_benefits'?{data:[]}:{data:{ads:[{subject:'Marca',ends_at:new Date(stamp+1000).toISOString()}],boosts:[{subject:'@criador',ends_at:new Date(stamp+40000).toISOString()}]}};
 }};
 const instance=ctx.BaboBetaMonPlacement.mount(api,doc,{setTimeout(fn,ms){timer=fn;delay=ms;return 1;},clearTimeout(){timer=null;cleared++;}});
 await instance.refresh('a');
 assert.equal(delay,1000);
 assert.match(nodes['mon-ads'].children[0].children[2].textContent,/09:00.*Brasília/);
 assert.equal(nodes['mon-boosts'].children[0].children[2].textContent,'Destaque patrocinado');
 now+=1000;timer();await new Promise(r=>setImmediate(r));
 assert.equal(nodes['mon-ads'].children.length,0);assert.equal(nodes['mon-boosts'].children.length,1);
 doc.hidden=true;events.visibilitychange();assert.equal(nodes['mon-placement'].hidden,true);assert(cleared>0);
 blocked=true;doc.hidden=false;events.visibilitychange();await new Promise(r=>setImmediate(r));
 assert.equal(nodes['mon-placement'].hidden,true);
});
