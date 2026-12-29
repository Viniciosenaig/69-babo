const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {createLiveLab,GIFTS}=require('../beta-public/beta-live-gifts.js');
const {randomUUID}=require('node:crypto');
class El{
 constructor(){this.children=[];this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.events={};}
 replaceChildren(){this.children=[];} append(...a){this.children.push(...a);}
 addEventListener(k,f){this.events[k]=f;} setAttribute(){}
 click(){if(!this.disabled)return this.events.click?.();}
}
function sessionStorage(){
 const items=new Map();
 return {getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,String(v)),removeItem:k=>items.delete(k),items};
}
function fixture(api,storage=sessionStorage()){
 const els=new Map(),el=id=>{if(!els.has(id))els.set(id,new El());return els.get(id);};
 let timer=null,starts=0;
 const scheduler={setInterval(fn){timer=fn;starts++;return 1;},clearInterval(){timer=null;},crypto:{randomUUID},sessionStorage:storage};
 const doc={getElementById:el,createElement:()=>new El(),hidden:false};
 const lab=createLiveLab(api,doc,scheduler);
 return {lab,el:id=>el('lab-'+id),poll:()=>timer?.(),stats:()=>({starts,timer:!!timer}),doc,storage};
}
function fakeServer(){
 const users={host:'criador_teste',guest:'publico_teste'};
 const room={id:'room-a',host:'host',guest:'guest',state:null,events:[]};let failOnce=false,open=true;
 const calls=[];
 function api(user){return {rpc:async(name,arg)=>{
  assert.equal(name,'beta_live_gift_lab');calls.push({user,...arg});
  const action=arg.p_action,role=user===room.host?'host':'guest';
  if(action==='ready')return {data:{ready:open}};
  if(!open)return {error:{code:'42501'}};
  if(action==='list')return {data:{rooms:room.state?[{id:room.id,role,state:room.state,peer:users[role==='host'?'guest':'host']}]:[]}};
  if(action==='create'){assert.equal(arg.p_peer,'publico_teste');room.state='pending';return {data:{room_id:room.id}};}
  assert.equal(arg.p_room,room.id);
  if(action==='details'){const d={room_id:room.id,role,state:room.state};if(room.state==='open')d.events=[...room.events];if(room.state==='ended'&&role==='host')d.net_coins=room.events.reduce((a,x)=>a+x.coins,0)*.3;return {data:d};}
  if(action==='accept'){assert.equal(role,'guest');room.state='open';return {data:{ok:true}};}
  if(action==='send'){
   assert.equal(role,'guest');assert.equal(room.state,'open');const existing=room.events.find(e=>e.operation===arg.p_operation);
   if(!existing){const g=GIFTS.find(g=>g.id===arg.p_gift);room.events.push({id:room.events.length+1,operation:arg.p_operation,gift_id:g.id,coins:g.coins});}
   if(failOnce){failOnce=false;return {error:{message:'connection interrupted'}};}
   return {data:{accepted:true,duplicate:!!existing}};
  }
  if(action==='end'){assert.equal(role,'host');room.state='ended';return {data:{ok:true}};}
  throw Error('unexpected operation '+action);
 }};}
 return {api,calls,room,interrupt:()=>failOnce=true,revoke:()=>open=false};
}
const flush=()=>new Promise(r=>setImmediate(r));
async function prepare(){
 const server=fakeServer(),host=fixture(server.api('host')),guest=fixture(server.api('guest'));
 await host.lab.refresh('host');await guest.lab.refresh('guest');
 host.el('peer').value='publico_teste';await host.el('create').events.submit({preventDefault(){}});
 await guest.el('refresh').click();await guest.el('rooms').children[0].click();
 return {server,host,guest};
}
test('catalog matches the reference catalog without any client-defined prices',()=>{
 const catalog=JSON.parse(fs.readFileSync(require('node:path').join(__dirname,'../babo-catalog.json'),'utf8'));
 for(const gift of GIFTS){const official=catalog.gifts.find(g=>g.id===gift.id);assert.equal(gift.coins,official.coins);assert.equal(gift.name,official.name);}
});
test('closed gate never lists rooms or starts polling',async()=>{
 const calls=[];const f=fixture({rpc:async(name,args)=>{calls.push(args.p_action);return {data:{ready:false}};}});
 await f.lab.refresh('host');assert.deepEqual(calls,['ready']);assert.equal(f.el('workspace').hidden,true);assert.equal(f.stats().timer,false);
});
test('invited guest accepts, sends while host sees confirmed gifts, and host alone gets final net',async()=>{
 const {server,host,guest}=await prepare();
 assert.equal(guest.el('gifts').children.length,0);assert.equal(guest.el('actions').children[0].textContent,'Aceitar convite');
 await guest.el('actions').children[0].click();
 await host.el('refresh').click();
 assert.equal(host.el('gifts').children.length,0);assert.equal(guest.el('gifts').children.length,4);
 await guest.el('gifts').children[1].click();await guest.el('gifts').children[0].click();
 await host.el('refresh').click();assert.equal(host.el('events').children.length,2);
 assert.equal(host.el('summary').hidden,true);
 await guest.el('gifts').children[3].click();await host.el('refresh').click();
 assert.match(host.el('effect').children[0].textContent,/Foguete/);
 await host.el('actions').children[0].click();await guest.el('refresh').click();
 assert.equal(host.el('summary').textContent,'189 moedas fictícias líquidas');
 assert.equal(guest.el('summary').hidden,true);assert.equal(host.el('events').children.length,0);assert.equal(guest.el('gifts').children.length,0);
 assert.equal(server.room.events.length,3);
 for(const c of server.calls.filter(c=>c.p_action==='send'))assert.deepEqual(Object.keys(c).sort(),['p_action','p_gift','p_operation','p_room','user']);
});
test('lost response retries same idempotency key and does not send twice',async()=>{
 const {server,guest}=await prepare();await guest.el('actions').children[0].click();server.interrupt();
 await guest.el('gifts').children[1].click();assert.match(guest.el('gifts').children[1].textContent,/Repetir/);assert.equal(guest.el('gifts').children[0].disabled,true);
 await guest.el('gifts').children[1].click();assert.equal(server.room.events.length,1);
 const sends=server.calls.filter(x=>x.p_action==='send');assert.equal(sends.length,2);assert.equal(sends[0].p_operation,sends[1].p_operation);
});
test('reload after an uncertain send restores the same operation and blocks other gifts',async()=>{
 const {server,guest}=await prepare();await guest.el('actions').children[0].click();server.interrupt();
 await guest.el('gifts').children[1].click();
 const before=server.calls.filter(c=>c.p_action==='send')[0];
 guest.lab.reset();
 const reloaded=fixture(server.api('guest'),guest.storage);
 await reloaded.lab.refresh('guest');await reloaded.el('rooms').children[0].click();
 assert.equal(reloaded.el('gifts').children[0].disabled,true);
 assert.match(reloaded.el('gifts').children[1].textContent,/Repetir/);
 assert.equal(server.calls.filter(c=>c.p_action==='send').length,1,'reload must not resend automatically');
 await reloaded.el('gifts').children[1].click();
 const sends=server.calls.filter(c=>c.p_action==='send');
 assert.equal(sends.length,2);assert.equal(sends[1].p_operation,before.p_operation);
 assert.equal(server.room.events.length,1);
 assert.equal(reloaded.storage.items.size,0,'confirmed operation must be cleared');
 await reloaded.el('gifts').children[0].click();
 assert.equal(server.room.events.length,2);
 assert.notEqual(server.calls.filter(c=>c.p_action==='send')[2].p_operation,before.p_operation);
});
test('a blocked storage write stops the gift before the server can receive it',async()=>{
 const {server,guest}=await prepare();await guest.el('actions').children[0].click();
 guest.storage.setItem=()=>{throw Error('storage unavailable');};
 await guest.el('gifts').children[1].click();
 assert.equal(server.calls.filter(c=>c.p_action==='send').length,0);
 assert.equal(server.room.events.length,0);
 assert.match(guest.el('status').textContent,/guardar|armazenamento/i);
});
test('a confirmed receipt with failed storage cleanup only permits the same retry',async()=>{
 const {server,guest}=await prepare();await guest.el('actions').children[0].click();
 const remove=guest.storage.removeItem;guest.storage.removeItem=()=>{throw Error('storage unavailable');};
 await guest.el('gifts').children[1].click();
 assert.equal(server.room.events.length,1);
 assert.equal(guest.el('gifts').children[0].disabled,true);
 assert.match(guest.el('gifts').children[1].textContent,/Repetir/);
 guest.storage.removeItem=remove;
 await guest.el('gifts').children[1].click();
 assert.equal(server.room.events.length,1);
 assert.equal(guest.storage.items.size,0);
 assert.equal(guest.el('gifts').children[0].disabled,false);
});
test('pending storage is isolated per signed-in identity; a host cannot replay a guest operation',async()=>{
 const {server,guest}=await prepare();await guest.el('actions').children[0].click();server.interrupt();
 await guest.el('gifts').children[1].click();
 const host=fixture(server.api('host'),guest.storage);
 await host.lab.refresh('host');await host.el('rooms').children[0].click();
 assert.equal(host.el('gifts').children.length,0);
 assert.equal(server.calls.filter(c=>c.p_action==='send').length,1);
 const returned=fixture(server.api('guest'),guest.storage);
 await returned.lab.refresh('guest');await returned.el('rooms').children[0].click();
 assert.match(returned.el('gifts').children[1].textContent,/Repetir/);
});
test('corrupt pending data disables sends instead of minting a different operation',async()=>{
 const {server,guest}=await prepare();await guest.el('actions').children[0].click();server.interrupt();
 await guest.el('gifts').children[1].click();
 const key=[...guest.storage.items.keys()][0];
 guest.storage.setItem(key,'{"gift":10,"operation":"invalid"}');
 guest.lab.reset();
 const reloaded=fixture(server.api('guest'),guest.storage);
 await reloaded.lab.refresh('guest');await reloaded.el('rooms').children[0].click();
 assert.ok(reloaded.el('gifts').children.slice(0,4).every(item=>item.disabled));
 await reloaded.el('gifts').children[1].click();
 assert.equal(server.calls.filter(c=>c.p_action==='send').length,1);
 assert.equal(server.room.events.length,1);
});
test('a temporarily closed gate does not forget an uncertain operation',async()=>{
 const {server,guest}=await prepare();await guest.el('actions').children[0].click();server.interrupt();
 await guest.el('gifts').children[1].click();const key=[...guest.storage.items.keys()][0];
 server.revoke();await guest.el('refresh').click();
 assert.equal(guest.el('workspace').hidden,true);
 assert.ok(guest.storage.getItem(key),'do not erase an operation that might have been accepted');
 assert.equal(server.room.events.length,1);
});
test('revocation hides room and clears events on next refresh',async()=>{
 const {server,host,guest}=await prepare();await guest.el('actions').children[0].click();await guest.el('gifts').children[0].click();await host.el('refresh').click();
 server.revoke();await host.el('refresh').click();assert.equal(host.el('workspace').hidden,true);assert.equal(host.el('events').children.length,0);assert.equal(host.stats().timer,false);
});
test('sign out ignores a late readiness response',async()=>{
 let resolve;const calls=[];const f=fixture({rpc:(name,args)=>{calls.push(args.p_action);return new Promise(r=>resolve=r);}});
 const response=f.lab.refresh('host');f.lab.reset();resolve({data:{ready:true}});await response;assert.deepEqual(calls,['ready']);assert.equal(f.el('workspace').hidden,true);assert.equal(f.stats().timer,false);
});
test('one poll timer is used and stops on logout; hidden document does not poll',async()=>{
 const server=fakeServer();const f=fixture(server.api('host'));await f.lab.refresh('host');await f.lab.refresh('host');assert.equal(f.stats().starts,1);
 const before=server.calls.length;f.doc.hidden=true;f.poll();await flush();assert.equal(server.calls.length,before);
 f.lab.reset();assert.equal(f.stats().timer,false);
});

test('Aurora identifies the permitted guest sender, never replays old gifts, and aggregates arrivals',async()=>{
 const {server,host,guest}=await prepare();
 await guest.el('actions').children[0].click();await host.el('refresh').click();
 await guest.el('gifts').children[0].click();await guest.el('gifts').children[1].click();
 await host.el('refresh').click();
 assert.equal(host.el('events').children.length,2);
 assert.match(host.el('events').children[0].textContent,/@publico_teste enviou/);
 assert.match(guest.el('events').children[0].textContent,/Você enviou/);
 assert.equal(host.el('effect').children.length,1);
 assert.match(host.el('effect').children[0].textContent,/Diamante.*\+1 presente/);
 assert.match(host.el('effect').children[0].className,/lab-tier-imperial/);
 await host.el('refresh').click();
 assert.equal(host.el('effect').children.length,0);
 await guest.el('gifts').children[3].click();await host.el('refresh').click();
 assert.match(host.el('effect').children[0].className,/lab-tier-supreme/);
 host.lab.reset();assert.equal(host.el('effect').children.length,0);
 assert.equal(server.room.events.length,3);
});
test('historic events are not replayed when reopening a room',async()=>{
 const {host,guest}=await prepare();
 await guest.el('actions').children[0].click();await host.el('refresh').click();
 await guest.el('gifts').children[3].click();await host.el('refresh').click();
 assert.equal(host.el('effect').children.length,1);
 await host.el('back').click();await host.el('rooms').children[0].click();
 assert.equal(host.el('events').children.length,1);assert.equal(host.el('effect').children.length,0);
});
