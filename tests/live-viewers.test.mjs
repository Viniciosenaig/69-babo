import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../live-viewers.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../live.html',import.meta.url),'utf8');

class Element {
 constructor(id=''){this.id=id;this.hidden=false;this.disabled=false;this.textContent='';this.children=[];this.attributes={};this.listeners={};this.classList={contains:()=>false};this.href='http://localhost/perfil.html?u=teste_criador';}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=[...nodes];}
 setAttribute(k,v){this.attributes[k]=v;}
 addEventListener(k,fn){this.listeners[k]=fn;}
 focus(){}
 click(){return this.onclick?.();}
}
async function setup({studio=false,restricted=false}={}){
 const els=new Map(),ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 for(const id of ids)els.set(id,new Element(id));
 for(const id of ['viewerSheet','viewerPreview','viewerFollow','viewerProfileStats','supportProfile','safetyPanel','giftPanel'])els.get(id).hidden=true;
 const node=id=>{assert.ok(els.has(id),'missing element '+id);return els.get(id);};
 let following=false,heartbeat=0,leaves=0,camera=false,privateStudio=false,observeCallback=null,authCallback=null;
 node('liveStage').classList.contains=name=>(name==='camera-on'&&camera)||(name==='private-studio'&&privateStudio);
 const target={user_id:'fixture-creator',username:'teste_criador',display_name:'Criador Teste',bio:'Descrição fictícia'};
 const user={id:'fixture-viewer'};
 const client={auth:{getUser:async()=>({data:{user},error:null}),onAuthStateChange(fn){authCallback=fn;}},
 rpc:async(name,args)=>{
  if(name==='babo_preview_room_viewers'){
   if(args.p_action==='leave'){leaves++;return {data:[],error:null};}
   heartbeat++;return {data:[{username:target.username,display_name:target.display_name,total_count:1}],error:null};
  }
  if(name==='babo_profile_social_stats')return {data:restricted?[]:[{followers:3+Number(following),following:2,posts:0}],error:null};
  throw Error('unexpected RPC '+name);
 },
 from(table){
  const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:table==='profiles'?target:following?{followed_id:target.user_id}:null,error:null}),insert(){following=true;return Promise.resolve({error:null});},delete(){following=false;return this;},then(resolve){resolve({error:null});}};
  return q;
 }};
 const listeners={};
 const doc={hidden:false,getElementById:node,createElement:()=>new Element(),addEventListener(k,fn){listeners[k]=fn;}};
 const win={supabase:{createClient:()=>client},addEventListener(){}};
 const location={search:studio?'?studio=1':'?room=Est%C3%BAdio%20BABO',href:'http://localhost/live.html'};
 vm.runInNewContext(source,{window:win,document:doc,location,URL,URLSearchParams,MutationObserver:class{constructor(fn){observeCallback=fn;}observe(){}},setInterval:()=>1,clearInterval:()=>{}});
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 await flush();
 return {node,flush,counts:()=>({heartbeat,leaves}),following:()=>following,activateCamera:()=>{camera=true;observeCallback();},setPrivateStudio:(value)=>{privateStudio=value;observeCallback();},deactivateCamera:()=>{camera=false;observeCallback();},signOut:()=>authCallback('SIGNED_OUT')};
}

test('all viewer controls are wired to real HTML ids',()=>{
 for(const id of ['viewerToggle','viewerSheet','viewerList','viewerPreview','viewerFollow','viewerFullProfile','viewerCount','viewerFollowers','viewerFollowing','viewerPosts'])assert.match(html,new RegExp('id="'+id+'"'));
 assert.match(html,/live-viewers\.js/);
});

test('shared room lists a connected viewer and follows/unfollows without navigation',async()=>{
 const app=await setup();
 assert.equal(app.node('viewerCount').textContent,'1');
 assert.equal(app.node('refViewerAvatars').children.length,1);
 assert.equal(app.node('refViewerAvatars').children[0].textContent,'C');
 app.node('refViewers').click();await app.flush();
 assert.equal(app.node('viewerSheet').hidden,false);
 assert.equal(app.node('viewerList').children.length,1);
 await app.node('viewerList').children[0].click();
 assert.equal(app.node('viewerProfileName').textContent,'Criador Teste');
 assert.equal(app.node('viewerFollowers').textContent,'3');
 assert.equal(app.node('viewerFollow').hidden,false);
 await app.node('viewerFollow').click();
 assert.equal(app.following(),true);
 assert.equal(app.node('viewerFollowers').textContent,'4');
 assert.equal(app.node('viewerFollow').attributes['aria-pressed'],'true');
 await app.node('viewerFollow').click();
 assert.equal(app.following(),false);
 assert.equal(app.node('viewerFollowers').textContent,'3');
 app.node('viewerSheetClose').click();
 assert.equal(app.node('viewerSheet').hidden,true);
});

test('private studio never sends shared room presence',async()=>{
 const app=await setup({studio:true});
 app.node('viewerToggle').click();await app.flush();
 assert.equal(app.counts().heartbeat,0);
 assert.equal(app.node('viewerCount').textContent,'0');
 assert.equal(app.node('refViewerAvatars').children.length,0);
 assert.match(app.node('viewerListNote').textContent,/prévia é privada/);
});

test('restricted profile never exposes a follow action',async()=>{
 const app=await setup({restricted:true});
 app.node('viewerToggle').click();await app.flush();
 await app.node('viewerList').children[0].click();
 assert.equal(app.node('viewerFollow').hidden,true);
 assert.match(app.node('viewerProfileStatus').textContent,/restrita/);
 assert.equal(app.following(),false);
});

test('opening camera leaves the shared test presence',async()=>{
 const app=await setup();
 assert.equal(app.counts().heartbeat,1);
 app.activateCamera();await app.flush();
 assert.equal(app.counts().leaves,1);
 assert.equal(app.node('viewerCount').textContent,'0');
});
test('sign-out closes the viewer sheet and releases presence',async()=>{
 const app=await setup();
 app.node('viewerToggle').click();await app.flush();
 app.signOut();await app.flush();
 assert.equal(app.counts().leaves,1);
 assert.equal(app.node('viewerSheet').hidden,true);
 assert.equal(app.node('viewerCount').textContent,'0');
});


test('a private preview does not rejoin shared presence while switching or disabling camera',async()=>{
 const app=await setup();assert.equal(app.counts().heartbeat,1);
 app.setPrivateStudio(true);await app.flush();
 app.activateCamera();await app.flush();
 app.deactivateCamera();await app.flush();
 app.node('viewerToggle').click();await app.flush();
 assert.deepEqual(app.counts(),{heartbeat:1,leaves:1});
 assert.match(app.node('viewerListNote').textContent,/prévia é privada/);
 app.setPrivateStudio(false);await app.flush();
 assert.equal(app.counts().heartbeat,2);
});
