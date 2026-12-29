'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {slotFor,identity,findThread,mount}=require('../beta-public/beta-device-rtc');
function mock({id='a',username='king1',gate=true,session=true,validated=true,rows=[{id:'t',requester_id:'a',recipient_id:'b',state:'accepted'}]}={}){
 let callback;
 return {auth:{getSession:async()=>({data:{session:session?{user:{id}}:null}}),getUser:async()=>({data:{user:{id:validated?id:'other'}}}),onAuthStateChange:fn=>{callback=fn;}},rpc:async()=>({data:gate}),from:()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{user_id:id,username}}),limit:async()=>({data:rows})}),change:(...x)=>callback?.(...x)};
}
test('slot identifies exactly one account and authorization is server checked',async()=>{
 assert.equal(slotFor('?sessao=2'),2);assert.equal(slotFor(''),1);
 assert.deepEqual(await identity(mock(),1),{id:'a',username:'king1'});
 assert.equal(await identity(mock(),2),null);
 for(const opts of [{gate:false},{session:false},{validated:false},{username:'other'}])assert.equal(await identity(mock(opts),1),null);
 assert.equal(await findThread(mock(),'a'),'t');assert.equal(await findThread(mock(),'z'),null);assert.equal(await findThread(mock({rows:[]}),'a'),null);
});
test('one client and one camera-only lab; signing out removes stage',async()=>{
 const api=mock({id:'b',username:'king2'}),els=new Map(),configs=[],opts=[];
 const getElementById=id=>{if(!els.has(id))els.set(id,{hidden:true,textContent:'',addEventListener(){}});return els.get(id);};
 const lab={reset(){getElementById('rtc-panel').hidden=true;},async load(t){this.thread=t;getElementById('rtc-panel').hidden=false;}};
 mount((u,k,c)=>{configs.push(c);return api;},(a,d,o)=>{opts.push(o);return lab;},{getElementById},2);
 await new Promise(r=>setImmediate(r));assert.equal(configs.length,1);assert.equal(configs[0].auth.storageKey,'69babo-beta-auth-secondary');assert.equal(configs[0].auth.detectSessionInUrl,false);
 assert.deepEqual(opts,[{hardwarePair:true}]);assert.equal(lab.thread,'t');assert.equal(getElementById('device-card').hidden,false);
 api.change('SIGNED_OUT',null);await new Promise(r=>setTimeout(r,10));assert.equal(getElementById('device-card').hidden,true);
});
test('device page has no payment or auto capture, both previews muted',()=>{
 const html=fs.readFileSync(require('node:path').join(__dirname,'../beta-public/homologar-aparelhos.html'),'utf8');
 assert.doesNotMatch(html,/request-paid|beta-wallet|<iframe|type="password"/);
 assert.match(html,/id="rtc-camera" type="button" hidden/);assert.match(html,/id="rtc-sample" type="button" hidden disabled/);
 assert.equal((html.match(/autoplay muted playsinline/g)||[]).length,2);
});
