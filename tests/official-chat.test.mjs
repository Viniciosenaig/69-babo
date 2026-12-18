import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfficialChatClient} from '../official-chat.mjs';
import fs from 'node:fs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',C='00000000-0000-4000-8000-000000000003',T='00000000-0000-4000-8000-000000000010';
function fixture({ready=true,user={id:A,email_confirmed_at:'date'},defer=null}={}){
 const calls=[],rows={babo_chat_threads:[{id:T,requester_id:A,recipient_id:B,state:'accepted'},{id:C,requester_id:B,recipient_id:C,state:'accepted'}],babo_chat_texts:[{id:C,sender_id:A,body:'<not markup>'}],profiles:[{user_id:B,display_name:'Peer',username:'peer'}]};
 const client={auth:{getUser:async()=>({data:{user}})},rpc:async(name,args)=>{calls.push(['rpc',name,args]);return {data:name.endsWith('_ready')?(defer?await defer:ready):T};},from(name){calls.push(['from',name]);const q={select(){return q},order(){return q},eq(){return q},in(){return q},limit(){return q},maybeSingle(){return Promise.resolve({data:rows[name][0]});},then(ok){return Promise.resolve({data:rows[name]}).then(ok);}};return q;}};
 return {api:createOfficialChatClient(client),calls};
}
test('closed gate prevents every data query and write',async()=>{const {api,calls}=fixture({ready:false});assert.equal(await api.ready(),false);for(const f of [()=>api.threads(),()=>api.messages(T),()=>api.request('peer'),()=>api.decide(T,true),()=>api.send(T,'hi'),()=>api.close(T)])await assert.rejects(f());assert.ok(calls.every(c=>c[0]==='rpc'&&c[1]==='babo_official_chat_ready'));});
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
