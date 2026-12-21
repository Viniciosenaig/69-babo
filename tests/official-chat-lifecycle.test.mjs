import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfficialChatClient,mountOfficialChat} from '../official-chat.mjs';

const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002', C='00000000-0000-4000-8000-000000000003', T='00000000-0000-4000-8000-000000000010', M='00000000-0000-4000-8000-000000000011', N='00000000-0000-4000-8000-000000000012';
const tick=()=>new Promise(setImmediate);
const scheduled=async()=>{await new Promise(r=>setTimeout(r,5));await tick();};
function backend(){
 const state={uid:A,ready:true,threads:[{id:T,requester_id:A,recipient_id:B,state:'accepted',accepted_at:'2026-12-20T12:00:00Z'}],messages:[{id:M,thread_id:T,sender_id:B,body:'Olá',created_at:'2026-12-20T12:01:00Z'}],messageDelay:null,calls:[],authListener:null,messageError:false};
 const client={
  auth:{getUser:async()=>({data:{user:{id:state.uid,email_confirmed_at:'date'}}}),onAuthStateChange:fn=>state.authListener=fn},
  rpc:async(name,args)=>{state.calls.push([name,args]);return {data:name.endsWith('_ready')?state.ready:name.endsWith('_directory')?[]:name.endsWith('_discoverable')?false:T};},
  from(name){
   state.calls.push([name]);
   const q={select(){return q},order(){return q},eq(){return q},in(){return q},limit(){return q},then(ok,err){
    const task=async()=>{
     if(name==='babo_chat_threads')return {data:state.threads};
     if(name==='profiles')return {data:[{user_id:B,username:'peer',display_name:'Peer'}]};
     if(name==='babo_chat_texts'){
      if(state.messageDelay)await state.messageDelay;
      if(state.messageError)return {error:{message:'read refused'}};
      return {data:[...state.messages].reverse()};
     }
     throw Error(name);
    };return task().then(ok,err);
   }};return q;
  }
 };
 return {state,client};
}
function node(tag='div'){
 const attrs={},listeners={},classes=new Set();
 return {tag,attrs,listeners,children:[],value:'',textContent:'',hidden:false,checked:false,open:false,scrollTop:0,scrollHeight:200,clientHeight:200,
  addEventListener(e,fn){listeners[e]=fn;},setAttribute(k,v){attrs[k]=v;},replaceChildren(...items){this.children=items;},
  append(...items){this.children.push(...items);},focus(){},close(){this.open=false;},
  classList:{add(c){classes.add(c);},remove(c){classes.delete(c);},contains(c){return classes.has(c);}}
 };
}
function ui(){
 const nodes={},events={},windowEvents={};let interval;
 const doc={hidden:false,getElementById(id){return nodes[id]??=node();},createElement:node,createTextNode:v=>({textContent:v}),addEventListener:(e,fn)=>events[e]=fn};
 const host={confirm:()=>true,addEventListener:(e,fn)=>windowEvents[e]=fn,setInterval(fn,delay){interval={fn,delay};}};
 const {state,client}=backend();
 mountOfficialChat(doc,client,host);
 const click=id=>nodes[id].listeners.click?.();
 const open=()=>nodes.conversationList.children[0].listeners.click();
 const firePoll=()=>interval.fn();
 return {state,client,nodes,doc,events,windowEvents,interval,click,open,firePoll};
}
const textOf=n=>[n.textContent,...(n.children||[]).map(textOf)].join(' ');
test('single snapshot readiness check, fixed account binding until explicit invalidation',async()=>{
 const {state,client}=backend(),api=createOfficialChatClient(client);
 const first=await api.snapshot();assert.equal(first.uid,A);assert.equal(first.threads.length,1);
 assert.equal(state.calls.filter(c=>c[0]==='babo_official_chat_ready').length,1);
 state.uid=C;const before=state.calls.length;await assert.rejects(api.snapshot());
 assert.equal(state.calls.length,before,'different account must not query chat');
 api.invalidate();assert.equal((await api.snapshot()).uid,C);
});
test('poll refreshes accepted conversation and preserves unsent draft while visible',async()=>{
 const h=ui();await tick();assert.equal(h.interval.delay,20000);assert.equal(h.nodes.officialControls.hidden,false);
 await h.open();await tick();assert.equal(h.nodes.compose.hidden,false);assert.match(textOf(h.nodes.messages),/Olá/);
 h.nodes.message.value='Rascunho';h.state.messages.push({id:N,thread_id:T,sender_id:B,body:'Nova mensagem',created_at:'2026-12-20T12:02:00Z'});
 h.firePoll();await scheduled();
 assert.match(textOf(h.nodes.messages),/Nova mensagem/);assert.equal(h.nodes.message.value,'Rascunho');
 assert.ok(h.state.calls.every(([name])=>!name.endsWith('_send')));
});
test('a thread missing from fresh authoritative inbox clears private content and composer',async()=>{
 const h=ui();await tick();await h.open();await tick();
 h.nodes.message.value='rascunho';h.state.threads=[];h.firePoll();await scheduled();
 assert.equal(h.nodes.thread.hidden,true);assert.equal(h.nodes.compose.hidden,true);assert.equal(h.nodes.message.value,'');assert.equal(textOf(h.nodes.messages).trim(),'');
});
test('external withdrawal of consent closes composer without deleting authorized history',async()=>{
 const h=ui();await tick();await h.open();await tick();
 h.nodes.message.value='rascunho';h.state.threads=[{...h.state.threads[0],state:'closed'}];
 h.firePoll();await scheduled();
 assert.equal(h.nodes.thread.hidden,false);assert.equal(h.nodes.compose.hidden,true);assert.equal(h.nodes.message.value,'');assert.match(textOf(h.nodes.messages),/Olá/);
});
test('gate closure and read failure clear data and stop automatic polling',async()=>{
 for(const mode of ['gate','read']){
  const h=ui();await tick();await h.open();await tick();
  if(mode==='gate')h.state.ready=false;else h.state.messageError=true;
  h.firePoll();await scheduled();
  assert.equal(h.nodes.officialControls.hidden,true);assert.equal(h.nodes.thread.hidden,true);assert.equal(textOf(h.nodes.messages).trim(),'');
  const previous=h.state.calls.length;h.firePoll();await scheduled();assert.equal(h.state.calls.length,previous);
 }
});
test('backgrounding clears private content and does not poll until foreground revalidation',async()=>{
 const h=ui();await tick();await h.open();await tick();
 h.nodes.message.value='privado';h.doc.hidden=true;h.events.visibilitychange();
 assert.equal(h.nodes.thread.hidden,true);assert.equal(h.nodes.message.value,'');
 const previous=h.state.calls.length;h.firePoll();await scheduled();assert.equal(h.state.calls.length,previous);
 h.doc.hidden=false;h.events.visibilitychange();await scheduled();
 assert.equal(h.nodes.officialControls.hidden,false);assert.equal(h.nodes.thread.hidden,true);
});
test('logout while message fetch pending cannot repaint old account data',async()=>{
 const h=ui();await tick();let release;h.state.messageDelay=new Promise(r=>release=r);
 const opening=h.open();await tick();h.state.authListener('SIGNED_OUT',null);
 assert.equal(h.nodes.thread.hidden,true);
 release();await opening;await tick();
 assert.equal(h.nodes.officialControls.hidden,true);assert.equal(textOf(h.nodes.messages).trim(),'');
});
test('same-user sign-in event does not discard the active conversation or draft',async()=>{
 const h=ui();await tick();await h.open();await tick();h.nodes.message.value='mantido';
 h.state.authListener('SIGNED_IN',{user:{id:A}});await tick();
 assert.equal(h.nodes.thread.hidden,false);assert.equal(h.nodes.message.value,'mantido');
});

test('unexpected message from another thread or nonparticipant fails closed',async()=>{
 for(const row of [{id:N,thread_id:C,sender_id:B,body:'wrong thread'},{id:N,thread_id:T,sender_id:C,body:'wrong sender'}]){
  const h=ui();await tick();h.state.messages.push(row);await h.open();await tick();
  assert.equal(h.nodes.officialControls.hidden,true);assert.equal(h.nodes.thread.hidden,true);
  assert.equal(textOf(h.nodes.messages).trim(),'');
 }
});

test('queued polling and manual refresh cannot re-open a signed-out view; new sign-in is fresh',async()=>{
 const h=ui();await tick();await h.open();await tick();h.firePoll();h.state.authListener('SIGNED_OUT',null);
 const previous=h.state.calls.length;h.click('refreshChat');await scheduled();
 assert.equal(h.state.calls.length,previous);assert.equal(h.nodes.officialControls.hidden,true);
 h.state.uid=C;h.state.threads=[{id:T,requester_id:C,recipient_id:B,state:'pending',accepted_at:null}];h.state.authListener('SIGNED_IN',{user:{id:C}});
 await scheduled();assert.equal(h.nodes.officialControls.hidden,false);assert.equal(h.nodes.thread.hidden,true);
 assert.equal(textOf(h.nodes.messages).trim(),'');
});
test('accepted thread sends only once for repeated clicks; pending thread does not send',async()=>{
 const h=ui();await tick();await h.open();await tick();
 h.nodes.message.value='Teste';const event={preventDefault(){}};
 h.nodes.compose.listeners.submit(event);h.nodes.compose.listeners.submit(event);await tick();
 const sends=h.state.calls.filter(([name])=>name==='babo_official_chat_send');
 assert.equal(sends.length,1);assert.deepEqual(sends[0][1],{p_thread:T,p_body:'Teste',p_reply:null});
 h.state.threads=[{...h.state.threads[0],state:'pending',accepted_at:null}];h.firePoll();await scheduled();
 h.nodes.message.value='não deve enviar';h.nodes.compose.listeners.submit(event);await tick();
 assert.equal(h.state.calls.filter(([name])=>name==='babo_official_chat_send').length,1);
});
