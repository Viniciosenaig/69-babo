import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfficialChatClient} from '../official-chat.mjs';
import fs from 'node:fs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',C='00000000-0000-4000-8000-000000000003',T='00000000-0000-4000-8000-000000000010';
function fixture({ready=true,user={id:A,email_confirmed_at:'date'},defer=null}={}){
 const calls=[],rows={babo_chat_threads:[{id:T,requester_id:A,recipient_id:B,state:'accepted'},{id:C,requester_id:B,recipient_id:C,state:'accepted'}],babo_chat_texts:[{id:C,sender_id:A,body:'<not markup>'}],profiles:[{user_id:B,display_name:'Peer',username:'peer'}]};
 const client={auth:{getUser:async()=>({data:{user}})},rpc:async(name,args)=>{calls.push(['rpc',name,args]);return {data:name.endsWith('_ready')?(defer?await defer:ready):name.endsWith('_directory')?[{user_id:B,username:'peer',display_name:'Peer'},{user_id:A,username:'myself'}]:name.endsWith('_discoverable')?true:T};},from(name){calls.push(['from',name]);const q={select(){return q},order(){return q},eq(){return q},in(){return q},limit(){return q},maybeSingle(){return Promise.resolve({data:rows[name][0]});},then(ok){return Promise.resolve({data:rows[name]}).then(ok);}};return q;}};
 return {api:createOfficialChatClient(client),calls};
}
test('closed gate prevents every data query and write',async()=>{const {api,calls}=fixture({ready:false});assert.equal(await api.ready(),false);for(const f of [()=>api.directory('peer'),()=>api.discoverable(),()=>api.setDiscoverable(true),()=>api.requestPeer(B),()=>api.threads(),()=>api.messages(T),()=>api.request('peer'),()=>api.decide(T,true),()=>api.send(T,'hi'),()=>api.close(T)])await assert.rejects(f());assert.ok(calls.every(c=>c[0]==='rpc'&&c[1]==='babo_official_chat_ready'));});
test('unconfirmed or anonymous accounts do not query the API',async()=>{for(const user of [{id:A},{id:A,email_confirmed_at:'date',is_anonymous:true}]){const {api,calls}=fixture({user});assert.equal(await api.ready(),false);await assert.rejects(api.send(T,'hi'));assert.deepEqual(calls,[]);}});
test('real inbox never includes a third-party thread or demo contacts',async()=>{const {api}=fixture();const rows=await api.threads();assert.equal(rows.length,1);assert.equal(rows[0].name,'Peer');assert.equal(rows[0].incoming,false);});
test('request, decision, send and close use the exact official RPCs',async()=>{const {api,calls}=fixture();await api.request('@Peer');await api.decide(T,false);await api.send(T,' message ',C);await api.close(T);assert.deepEqual(calls.filter(c=>c[0]==='rpc'&&!c[1].endsWith('_ready')).map(c=>c.slice(1)),[['babo_official_chat_request',{p_peer:B}],['babo_official_chat_decide',{p_thread:T,p_accept:false}],['babo_official_chat_send',{p_thread:T,p_body:'message',p_reply:C}],['babo_official_chat_close',{p_thread:T}]]);});
test('invalid thread, reply or message fails before mutation',async()=>{const {api,calls}=fixture();for(const f of [()=>api.send('fake','hi'),()=>api.send(T,' '),()=>api.send(T,'hi','fake'),()=>api.decide(T,'yes'),()=>api.request('a')])await assert.rejects(f());assert.equal(calls.filter(c=>c[0]==='rpc'&&!c[1].endsWith('_ready')).length,0);});
test('session invalidation mid-readiness prevents subsequent API call',async()=>{let release;const defer=new Promise(r=>release=r),{api,calls}=fixture({defer});const work=api.send(T,'hi');await new Promise(setImmediate);api.invalidate();release(true);await assert.rejects(work);assert.ok(calls.every(c=>c[1]==='babo_official_chat_ready'));});
test('official page excludes demo module and disables real controls until ready',()=>{const page=fs.readFileSync(new URL('../chat.html',import.meta.url),'utf8'),demo=fs.readFileSync(new URL('../chat-demo.html',import.meta.url),'utf8');assert.match(page,/id="officialControls" hidden/);assert.match(page,/id="compose" class="compose" hidden/);assert.match(page,/official-chat\.mjs/);assert.doesNotMatch(page,/chat-inbox\.mjs/);assert.match(demo,/chat-inbox\.mjs/);assert.doesNotMatch(demo,/official-chat\.mjs/);});

test('mounted locked inbox keeps inputs hidden and performs no data reads',async()=>{
 const {mountOfficialChat}=await import('../official-chat.mjs');const nodes={},calls=[];
 const doc={getElementById(id){return nodes[id]??={hidden:false,value:'',textContent:'',classList:{remove(){}},replaceChildren(){},addEventListener(){}};}};
 const client={auth:{getUser:async()=>({data:{user:{id:A,email_confirmed_at:'date'}}}),onAuthStateChange(){}},rpc:async name=>{calls.push(name);return {data:false};},from(){throw Error('data query not permitted');}};
 globalThis.window={addEventListener(){}};
 try{mountOfficialChat(doc,client);await new Promise(setImmediate);assert.equal(nodes.officialControls.hidden,true);assert.equal(nodes.thread.hidden,true);assert.match(nodes.officialStatus.textContent,/indisponível/);assert.deepEqual(calls,['babo_official_chat_ready']);}finally{delete globalThis.window;}
});
test('profile directory is server-gated and excludes own profile',async()=>{const {api,calls}=fixture();const rows=await api.directory('peer');assert.equal(rows.length,1);assert.equal(rows[0].user_id,B);await api.setDiscoverable(true);await api.requestPeer(B);assert.ok(calls.some(c=>c[1]==='babo_official_chat_directory'&&c[2].p_search==='peer'));assert.ok(calls.some(c=>c[1]==='babo_official_chat_set_discoverable'&&c[2].p_enabled===true));});
test('both screens include composer shortcuts without exposing internal video payment rules',()=>{for(const path of ['../chat.html','../chat-demo.html']){const s=fs.readFileSync(new URL(path,import.meta.url),'utf8');for(const id of ['attachmentMenu','giftShortcut','audioShortcut'])assert.match(s,new RegExp('id="'+id+'"'));assert.match(s,/Do meu perfil/);assert.match(s,/Galeria ou arquivos do celular/);assert.doesNotMatch(s,/Vídeos serão pagos|70%|30%/);assert.doesNotMatch(s,/type="file"/);}});
test('demo lists new profiles before any conversation',async()=>{const {createInbox}=await import('../chat-inbox.mjs');const inbox=createInbox();assert.ok(inbox.list('','profiles').some(p=>p.messages.length===0));assert.equal(inbox.selected,null);assert.ok(inbox.open('bia'));assert.equal(inbox.selected.id,'bia');});
test('shortcuts open source options without triggering payments, media or microphone access',async()=>{const {mountChatTools}=await import('../chat-tools.mjs'),nodes={};const doc={documentElement:{style:{setProperty(){}}},getElementById(id){return nodes[id]??={hidden:false,textContent:'',open:false,addEventListener(e,f){this.click=f;},showModal(){this.open=true;},close(){this.open=false;}};}};mountChatTools(doc,{addEventListener(){},visualViewport:{height:600,addEventListener(){}}});nodes.attachmentMenu.click();assert.equal(nodes.mediaSources.hidden,false);assert.match(nodes.toolMessage.textContent,/Nenhum arquivo foi acessado/);nodes.giftShortcut.click();assert.equal(nodes.mediaSources.hidden,true);assert.match(nodes.toolMessage.textContent,/Nenhuma moeda/);nodes.audioShortcut.click();assert.match(nodes.toolMessage.textContent,/microfone não será acessado/);});

// Mounted, synthetic DOM and provider only. Every operation uses the original
// official gates/RPCs; no storage, network, payment or real account.
const U='00000000-0000-4000-8000-000000000011',V='00000000-0000-4000-8000-000000000012';
const M='00000000-0000-4000-8000-000000000020';
const settle=async()=>{await new Promise(setImmediate);await new Promise(setImmediate);};
function uxFixture(t){
 class El{
  constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.textContent='';this.hidden=false;this.checked=false;this.scrollTop=0;this.clientHeight=120;this.events={};this.attrs={};this.classList={add(){},remove(){}};}
  get scrollHeight(){return this.children.length*90;}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){this.children=items;this.scrollTop=0;}
  setAttribute(k,v){this.attrs[k]=v;}
  addEventListener(k,f){this.events[k]=f;}
  fire(k){this.events[k]?.({preventDefault(){}});}
  focus(){}
 }
 const nodes={},get=id=>nodes[id]??=new El(),doc={getElementById:get,createElement:tag=>new El(tag),createTextNode:txt=>({textContent:txt})};
 const calls=[],events={},state={ready:true,user:{id:A,email_confirmed_at:'date'},threads:[
  {id:T,requester_id:A,recipient_id:B,state:'accepted',accepted_at:'2026-12-31T12:00:00Z'},
  {id:U,requester_id:C,recipient_id:A,state:'accepted',accepted_at:'2026-12-31T12:00:00Z'},
  {id:V,requester_id:B,recipient_id:C,state:'accepted',accepted_at:'2026-12-31T12:00:00Z'}
 ],texts:{
  [T]:Array.from({length:5},(_,i)=>({id:i===0?M:'message-'+i,sender_id:i%2?A:B,body:i===0?'Mensagem privada de teste':'Texto '+i,created_at:'2026-12-31T12:00:00Z'})),
  [U]:[{id:'other',sender_id:C,body:'Outra conversa',created_at:'2026-12-31T12:01:00Z'}]
 },profiles:[{user_id:B,username:'joao_az',display_name:'João Ávila'},{user_id:C,username:'lia',display_name:'Lia'}],directory:[{user_id:'00000000-0000-4000-8000-000000000003',username:'lia',display_name:'Lia'},{user_id:'00000000-0000-4000-8000-000000000005',username:'elodie',display_name:'Élodie'}],defer:null,started:null};
 let authChange;
 const client={auth:{getUser:async()=>({data:{user:state.user}}),onAuthStateChange(f){authChange=f;}},rpc:async(name,args)=>{calls.push(['rpc',name,args]);return {data:name.endsWith('_ready')?state.ready:name.endsWith('_directory')?state.directory:name.endsWith('_discoverable')?true:T};},from(name){
  calls.push(['from',name]);let id;const q={select(){return q},order(){return q},eq(_k,v){id=v;return q},in(){return q},limit(){return q},then(ok,bad){
   const rows=name==='babo_chat_threads'?state.threads:name==='profiles'?state.profiles:state.texts[id]||[];
   if(name==='babo_chat_texts'&&state.defer){state.started?.();return state.defer.then(()=>({data:[...rows]})).then(ok,bad);}
   return Promise.resolve({data:[...rows]}).then(ok,bad);
  }};return q;
 }};
 globalThis.window={addEventListener(k,f){events[k]=f;},confirm(){return true;}};
 t.after(()=>{delete globalThis.window;});
 const open=async(i=0)=>{get('conversationList').children[i].fire('click');await settle();};
 const refresh=async()=>{get('refreshChat').fire('click');await settle();};
 const replyButton=()=>get('messages').children.at(-1).children[1].children.find(e=>e.className==='reply-action');
 return {get,doc,client,calls,state,open,refresh,replyButton,auth:event=>authChange(event),events};
}
test('official mounted search matches accents and handles locally, with no extra calls',async t=>{
 const {mountOfficialChat}=await import('../official-chat.mjs'),f=uxFixture(t);mountOfficialChat(f.doc,f.client);await settle();
 assert.equal(f.get('conversationList').children.length,2);
 const baseline=f.calls.length;
 for(const q of ['JOAO','AVILA','@JOAO_AZ']){f.get('search').value=q;f.get('search').fire('input');assert.equal(f.get('conversationList').children.length,1);assert.match(f.get('conversationList').children[0].children[1].children[0].textContent,/João/);}
 f.get('search').value='ELODIE';f.get('search').fire('input');assert.equal(f.get('directoryList').children.length,1);
 assert.equal(f.calls.length,baseline);
});
test('refresh of the same authorized thread preserves draft, quote and reading position; stamps Brasilia',async t=>{
 const {mountOfficialChat}=await import('../official-chat.mjs'),f=uxFixture(t);mountOfficialChat(f.doc,f.client);await settle();await f.open();
 const msg=f.get('messages').children.at(-1),time=msg.children[1].children[0];assert.equal(time.tag,'time');assert.match(time.textContent,/09:00.*Brasília/);assert.equal(time.attrs.datetime,'2026-12-31T12:00:00.000Z');assert.equal(msg.attrs['aria-label'],'Mensagem de João Ávila');
 f.replyButton().fire('click');f.get('message').value='rascunho';f.get('messages').scrollTop=35;
 await f.refresh();assert.equal(f.get('message').value,'rascunho');assert.equal(f.get('replyBar').hidden,false);assert.equal(f.get('messages').scrollTop,35);
 f.get('messages').scrollTop=f.get('messages').scrollHeight;await f.refresh();assert.equal(f.get('messages').scrollTop,f.get('messages').scrollHeight);
});
test('sending clears reply and draft, follows latest, and uses the same official RPC',async t=>{
 const {mountOfficialChat}=await import('../official-chat.mjs'),f=uxFixture(t);mountOfficialChat(f.doc,f.client);await settle();await f.open();
 f.replyButton().fire('click');f.get('message').value='resposta';f.get('messages').scrollTop=15;
 f.get('compose').fire('submit');await settle();
 assert.equal(f.get('message').value,'');assert.equal(f.get('replyBar').hidden,true);assert.equal(f.get('messages').scrollTop,f.get('messages').scrollHeight);
 assert.deepEqual(f.calls.filter(c=>c[1]==='babo_official_chat_send'),[['rpc','babo_official_chat_send',{p_thread:T,p_body:'resposta',p_reply:M}]]);
});
test('opening another thread, returning to inbox and pagehide erase private draft and quote',async t=>{
 const {mountOfficialChat}=await import('../official-chat.mjs'),f=uxFixture(t);mountOfficialChat(f.doc,f.client);await settle();await f.open();
 f.replyButton().fire('click');f.get('message').value='rascunho privado';await f.open(1);
 assert.equal(f.get('peerName').textContent,'Lia');assert.equal(f.get('message').value,'');assert.equal(f.get('replyText').textContent,'');assert.equal(f.get('replyBar').hidden,true);
 f.get('message').value='segundo';f.get('back').fire('click');assert.equal(f.get('message').value,'');assert.equal(f.get('messages').children.length,0);assert.equal(f.get('compose').hidden,true);
 await f.open();f.get('message').value='terceiro';f.events.pagehide();assert.equal(f.get('message').value,'');assert.equal(f.get('messages').children.length,0);assert.equal(f.get('officialControls').hidden,true);
});
test('thread removed from authorized inbox is cleared before later directory queries',async t=>{
 const {mountOfficialChat}=await import('../official-chat.mjs'),f=uxFixture(t);mountOfficialChat(f.doc,f.client);await settle();await f.open();
 f.replyButton().fire('click');f.get('message').value='não manter';f.state.threads=f.state.threads.filter(row=>row.id!==T);
 await f.refresh();assert.equal(f.get('thread').hidden,true);assert.equal(f.get('compose').hidden,true);assert.equal(f.get('peerName').textContent,'');assert.equal(f.get('messages').children.length,0);assert.equal(f.get('message').value,'');assert.equal(f.get('replyText').textContent,'');
});
test('closed thread or missing quoted message cannot carry a stale draft/reply into another state',async t=>{
 const {mountOfficialChat}=await import('../official-chat.mjs'),f=uxFixture(t);mountOfficialChat(f.doc,f.client);await settle();await f.open();
 f.replyButton().fire('click');f.get('message').value='rascunho';f.state.texts[T]=f.state.texts[T].filter(m=>m.id!==M);
 await f.refresh();assert.equal(f.get('replyText').textContent,'');assert.equal(f.get('replyBar').hidden,true);assert.equal(f.get('message').value,'rascunho');
 f.state.threads[0].state='closed';await f.refresh();assert.equal(f.get('compose').hidden,true);assert.equal(f.get('message').value,'');assert.equal(f.get('replyBar').hidden,true);
});
test('logout while a message response is pending prevents stale content or draft from returning',async t=>{
 const {mountOfficialChat}=await import('../official-chat.mjs'),f=uxFixture(t);mountOfficialChat(f.doc,f.client);await settle();await f.open();
 f.get('message').value='privado';let release,started;f.state.defer=new Promise(r=>release=r);const waiting=new Promise(r=>started=r);f.state.started=started;
 f.get('refreshChat').fire('click');await waiting;f.state.user=null;f.auth('SIGNED_OUT');assert.equal(f.get('message').value,'');assert.equal(f.get('officialControls').hidden,true);release();await settle();await new Promise(r=>setTimeout(r,10));await settle();
 assert.equal(f.get('messages').children.length,0);assert.equal(f.get('thread').hidden,true);assert.equal(f.get('replyBar').hidden,true);assert.equal(f.get('message').value,'');
});
