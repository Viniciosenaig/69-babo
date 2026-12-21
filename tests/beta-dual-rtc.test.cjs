'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {verifiedProfile,commonThread,mount,SLOTS}=require('../beta-public/beta-dual-rtc');
const profile=(id,username)=>({user_id:id,username});
const thread={id:'chat-1',requester_id:'a',recipient_id:'b',state:'accepted'};
function mockApi({id='a',username='king1',session=true,validated=true,gate=true,rows=[thread]}={}){
 let signedOut;const log=[];
 const auth={getSession:async()=>({data:{session:session?{user:{id}}:null}}),getUser:async()=>({data:{user:{id:validated?id:'other'}}}),onAuthStateChange:cb=>{signedOut=cb;}};
 const rpc=async name=>{log.push(name);return {data:gate};};
 const from=table=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:profile(id,username)}),limit:async()=>({data:rows})});
 return {auth,rpc,from,log,change:(e,s)=>signedOut?.(e,s)};
}
test('dual slots keep the existing separate auth stores',()=>assert.deepEqual(SLOTS.map(s=>s.storageKey),['69babo-beta-auth','69babo-beta-auth-secondary']));
test('profile identity verified against server, both gates and exact tester username',async()=>{
 assert.deepEqual(await verifiedProfile(mockApi()),{id:'a',username:'king1'});
 for(const settings of [{session:false},{validated:false},{gate:false},{username:'unknown'}])assert.equal(await verifiedProfile(mockApi(settings)),null);
 assert.equal(await verifiedProfile(mockApi({id:'b',username:'king2'})).then(x=>x.id),'b');
});
test('both authenticated accounts must see the same accepted thread, with exact pair',async()=>{
 const a={id:'a',username:'king1'},b={id:'b',username:'king2'};
 const apis=[mockApi(),mockApi({id:'b',username:'king2'})];
 assert.equal(await commonThread(apis,[a,b]),'chat-1');assert.equal(await commonThread(apis,[a,a]),null);
 assert.equal(await commonThread([apis[0],mockApi({rows:[]})],[a,b]),null);
 assert.equal(await commonThread([apis[0],mockApi({rows:[{...thread,state:'pending'}]})],[a,b]),null);
 assert.equal(await commonThread([apis[0],mockApi({rows:[{...thread,recipient_id:'c'}]})],[a,b]),null);
});
function harness(options=[],mode={}){
 const els=new Map(),labs=[],apis=[],configs=[],names=['name','panel','source'];
 const el=id=>{if(!els.has(id))els.set(id,{hidden:true,disabled:false,textContent:'',addEventListener(n,f){this[n]=f;},append(fragment){for(const node of fragment.querySelectorAll())el(node.id);}});return els.get(id);};
 el('dual-template').content={cloneNode:()=>{const nodes=names.map(n=>({id:'',dataset:{rtc:n}}));return {querySelectorAll:()=>nodes};}};
 const factory=(url,key,config)=>{const n=apis.length;configs.push(config);let api=mockApi({id:n?'b':'a',username:n?'king2':'king1',...options[n]});apis.push(api);return api;};
 const rtcFactory=(api,doc,opts)=>{const lab={opts,load:async tid=>{lab.thread=tid;el(opts.prefix+'panel').hidden=false;},reset:()=>{lab.resetCount=(lab.resetCount||0)+1;el(opts.prefix+'panel').hidden=true;}};labs.push(lab);return lab;};
 const app=mount(factory,rtcFactory,{getElementById:el},mode);
 return {app,els,el,labs,apis,configs};
}
const flush=()=>new Promise(r=>setTimeout(r,10));
test('two panels only load after verified distinct identities; each disables physical media',async()=>{
 const f=harness();await flush();assert.equal(f.el('dual-grid').hidden,false);assert.equal(f.labs[0].thread,'chat-1');assert.equal(f.labs[1].thread,'chat-1');
 assert.deepEqual(f.labs.map(l=>l.opts.prefix),['dual-1-','dual-2-']);assert.ok(f.labs.every(l=>l.opts.syntheticOnly));assert.deepEqual(f.configs.map(c=>c.auth.storageKey),SLOTS.map(s=>s.storageKey));assert.ok(f.configs.every(c=>c.auth.detectSessionInUrl===false));
 assert.match(f.el('dual-1-name').textContent,/@king1/);assert.match(f.el('dual-2-name').textContent,/@king2/);
 f.apis[0].change('SIGNED_OUT',null);await flush();assert.equal(f.el('dual-grid').hidden,true);assert.equal(f.el('dual-1-panel').hidden,true);assert.equal(f.el('dual-2-panel').hidden,true);
});
test('same user in both slots cannot launch a transmission, missing auth cannot mount',async()=>{
 for(const options of [[{}, {id:'a',username:'king1'}],[{}, {session:false}],[{}, {rows:[]}],[{}, {gate:false}]]){
  const f=harness(options);await flush();assert.equal(f.el('dual-grid').hidden,true);assert.ok(f.labs.every(l=>l.thread===undefined));
 }
});
test('dedicated page blocks hardware sensors, does not embed private pages or expose billing',()=>{
 const dir=path.join(__dirname,'../beta-public'),html=fs.readFileSync(path.join(dir,'homologar.html'),'utf8'),headers=fs.readFileSync(path.join(dir,'_headers'),'utf8');
 assert.match(html,/data-rtc="camera" type="button" hidden disabled/);assert.doesNotMatch(html,/<iframe|<input[^>]+type="(?:password|email)"|beta-wallet|beta-call-lab/);
 for(const route of ['/homologar','/homologar/','/homologar.html'])assert.ok(headers.includes(route+'\n  ! Permissions-Policy\n  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()'));
});

test('dedicated mixed route has exactly one physical source with paid controls disabled',async()=>{
 const f=harness([],{hardware:true});await flush();assert.equal(f.el('dual-grid').hidden,false);assert.equal(f.labs[0].opts.cameraOnly,true);assert.equal(f.labs[0].opts.syntheticOnly,false);assert.equal(f.labs[1].opts.syntheticOnly,true);assert.ok(f.labs.every(l=>l.opts.hardwareMixed&&l.opts.meterEnabled===false));assert.match(f.el('dual-1-source').textContent,/Câmera e microfone/);assert.match(f.el('dual-2-source').textContent,/sintéticos/);
 const html=fs.readFileSync(path.join(__dirname,'../beta-public/homologar-camera.html'),'utf8');assert.match(html,/data-test-mode="hardware"/);assert.doesNotMatch(html,/data-rtc="request-paid"/);assert.match(html,/autoplay muted playsinline/);assert.match(html,/Ativar câmera e microfone/);
});
