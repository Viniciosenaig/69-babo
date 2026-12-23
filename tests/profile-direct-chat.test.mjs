import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseChatTarget,selectPeerThread,mountOfficialChat} from '../official-chat.mjs';

const uid='00000000-0000-4000-8000-000000000001',peer='00000000-0000-4000-8000-000000000002',tid='00000000-0000-4000-8000-000000000003';
test('only valid public usernames are accepted by direct chat route',()=>{
 assert.equal(parseChatTarget('?u=King1'),'king1');
 for(const value of ['','?u=','?u=a','?u=https%3A%2F%2Fexample.com','?u=abc%26x'])assert.equal(parseChatTarget(value),null);
});
test('existing active conversation takes precedence over historical closed thread',()=>{
 const closed={id:'old',peer,state:'closed'},active={id:'new',peer,state:'accepted'};
 assert.equal(selectPeerThread([closed,active],peer),active);
 assert.equal(selectPeerThread([closed],peer),closed);
 assert.equal(selectPeerThread([active],uid),null);
});
function mockPage(existing,ready=true){
 let rows=existing?[{id:tid,requester_id:uid,recipient_id:peer,state:'accepted',accepted_at:'2026-12-21'}]:[],requests=0;
 const profile={user_id:peer,username:'creator1',display_name:'Creator'};
 const ok=data=>({data,error:null});
 function element(){return {hidden:true,value:'',textContent:'',checked:false,children:[],setAttribute(){},classList:{add(){},remove(){}},replaceChildren(...xs){this.children=xs;},append(...xs){this.children.push(...xs);},addEventListener(name,fn){this[name]=fn;}};}
 const elements=new Map(),doc={getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id);},createElement:element,createTextNode:x=>x};
 const client={
  auth:{getUser:async()=>ok({user:{id:uid,email_confirmed_at:'yes'}}),onAuthStateChange(){}},
  rpc:async(name,args)=>{
   if(name==='babo_official_chat_ready')return ok(ready);
   if(name==='babo_official_chat_directory')return ok([]);
   if(name==='babo_official_chat_discoverable')return ok(false);
   if(name==='babo_official_chat_request'){assert.equal(args.p_peer,peer);requests++;rows=[{id:tid,requester_id:uid,recipient_id:peer,state:'pending'}];return ok(tid);}
   throw Error(name);
  },
  from(table){const q={select:()=>q,eq:()=>q,or:()=>q,order:()=>q,limit:()=>q,in:()=>Promise.resolve(ok([profile])),maybeSingle:()=>Promise.resolve(ok(profile)),then(resolve){resolve(ok(table==='babo_chat_threads'?rows:[]));}};return q;}
 };
 globalThis.window={location:{search:'?u=creator1'},addEventListener(){}};
 mountOfficialChat(doc,client);
 return {get:doc.getElementById,requests:()=>requests};
}
const settle=()=>new Promise(resolve=>setTimeout(resolve,10));
test('profile link opens an accepted conversation without requesting again',async()=>{
 const p=mockPage(true);await settle();
 assert.equal(p.get('thread').hidden,false);assert.equal(p.get('peerHandle').textContent,'@creator1');assert.equal(p.get('compose').hidden,false);assert.equal(p.get('directRequest').hidden,true);assert.equal(p.requests(),0);
});
test('first contact opens target chat and submits only after explicit request',async()=>{
 const p=mockPage(false);await settle();
 assert.equal(p.get('thread').hidden,false);assert.equal(p.get('peerHandle').textContent,'@creator1');assert.equal(p.get('directRequest').hidden,false);assert.equal(p.get('compose').hidden,true);assert.equal(p.requests(),0);
 await p.get('requestDirect').click();await settle();
 assert.equal(p.requests(),1);assert.equal(p.get('directRequest').hidden,true);assert.equal(p.get('compose').hidden,true);assert.equal(p.get('threadNotice').textContent,'Solicitação pendente');
});
test('unreleased chat stays locked and never requests the target',async()=>{
 const p=mockPage(false,false);await settle();
 assert.equal(p.get('thread').hidden,true);assert.equal(p.get('directRequest').hidden,true);assert.equal(p.requests(),0);
});
test('profile message button is next to follow and hidden until a real peer is loaded',()=>{
 const html=readFileSync(new URL('../perfil.html',import.meta.url),'utf8');
 assert.match(html, /id="followButton"[^>]*>[^<]*<\/button><a[^>]*id="messageButton" hidden>Mensagem<\/a>/);
});
