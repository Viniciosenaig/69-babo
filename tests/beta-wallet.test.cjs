const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {normalizeStatus,purchasePayload,sandboxLink,checkoutRequest,mount}=require('../beta-public/beta-wallet.js');
const uid='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',op='33333333-3333-4333-8333-333333333333',orderId='44444444-4444-4444-8444-444444444444';
const checkoutUrl='https://www.mercadopago.com.br/checkout/v1/redirect?order_id=ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9';
function model(patch={}){return {mode:'sandbox',enabled:true,eligible:true,packages:[{coins:100,priceCents:599,firstPurchaseOnly:true,available:true},{coins:180,priceCents:864,firstPurchaseOnly:false,available:true}],pending:null,history:[],totals:{credited:0,held:0,reversed:0},...patch};}
const pending=(state='ready')=>({orderId,operationId:op,coins:100,priceCents:599,state});
function fakeDoc(){
 const map=new Map();
 function node(tag){return {tag,hidden:true,children:[],listeners:{},attrs:{},checked:false,disabled:false,textContent:'',append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},addEventListener(name,fn){this.listeners[name]=fn;},setAttribute(k,v){this.attrs[k]=v;},getAttribute(k){return this.attrs[k]??this[k]??null;},removeAttribute(k){delete this.attrs[k];delete this[k];},async fire(name){return this.listeners[name]?.({preventDefault(){}});}};}
 return {getElementById(id){if(!map.has(id))map.set(id,node(id));return map.get(id);},createElement:node};
}
function fixture(initial=model()){
 const doc=fakeDoc(),$=id=>doc.getElementById(id),calls=[];let status=initial,sessionUser=uid,reply={state:'ready',orderId,checkoutUrl};
 const api={rpc:async name=>{assert.equal(name,'babo_beta_recharge_status');return {data:status};},auth:{getSession:async()=>({data:{session:{user:{id:sessionUser},access_token:'fixture-only'}}})}};
 const fetchImpl=async(url,options)=>{calls.push({url,options});if(reply===null)throw Error('timeout');if(reply.state==='ready')status=model({pending:pending()});return Response.json(reply);};
 const controller=mount(api,doc,'fixture-publishable',{fetchImpl,uuid:()=>op});
 return {doc,$,calls,api,controller,setStatus(v){status=v;},setReply(v){reply=v;},setUser(v){sessionUser=v;}};
}
test('status only accepts sandbox shape and valid counts',()=>{
 assert.equal(normalizeStatus(model()).packages.length,2);
 for(const patch of [{mode:'live'},{eligible:false},{pending:false},{totals:{credited:0,held:1,reversed:0}},{packages:[{coins:100,priceCents:5.99}]}])assert.throws(()=>normalizeStatus(model(patch)));
});
test('fixed catalog price, explicit confirmation and stable operation',()=>{
 const s=normalizeStatus(model());assert.deepEqual(purchasePayload(s,100,true,op),{operationId:op,coins:100,priceCents:599,confirmed:true});
 assert.equal(purchasePayload(s,100,false,op),null);assert.equal(purchasePayload(s,999,true,op),null);
 assert.equal(purchasePayload(normalizeStatus(model({enabled:false})),100,true,op),null);
});
test('pending ready only reopens same operation, no new packages or uncertain retry',()=>{
 const s=normalizeStatus(model({pending:pending()}));assert.equal(purchasePayload(s,180,true,op),null);
 assert.equal(purchasePayload(s,100,true,other),null);assert.equal(purchasePayload(s,100,true,op).operationId,op);
 for(const state of ['in_progress','payment_pending','review'])assert.equal(purchasePayload(normalizeStatus(model({pending:pending(state)})),100,true,op),null);
});
test('Orders test link exact origin/path, only ORDTST order_id, never live, legacy or external',()=>{
 assert.equal(sandboxLink(checkoutUrl),checkoutUrl);
 for(const url of [checkoutUrl.replace('ORDTST','ORD'),checkoutUrl.replace('www.','sandbox.'),checkoutUrl.replace('.com.br','.com.br.evil.test'),checkoutUrl+'&next=https://evil.test',checkoutUrl+'#frag',checkoutUrl+'\n',checkoutUrl+'&order_id=ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9',checkoutUrl.replace('https://','https://user@'),'https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id=555555-fixture-0001','javascript:alert(1)'])assert.equal(sandboxLink(url),null);
});
test('checkout request takes current matching account token, beta origin only',async()=>{
 const f=fixture();const r=await checkoutRequest(f.api,'fixture-publishable',uid,{operationId:op,coins:100,priceCents:599,confirmed:true},async(url,options)=>{assert.equal(url,'https://qbqwppcpihcunmdbcodv.supabase.co/functions/v1/beta-recharge');assert.equal(options.headers.Authorization,'Bearer fixture-only');assert.equal(options.redirect,'error');return Response.json({state:'ready',orderId,checkoutUrl});});
 assert.equal(r.checkoutUrl,checkoutUrl);
 await assert.rejects(checkoutRequest(f.api,'fixture-publishable',other,{},()=>assert.fail('unexpected network')));
});
test('no checkout link or form for closed or unauthorized tester',async()=>{
 const f=fixture(model({enabled:false,eligible:false}));await f.controller.refresh(uid);
 assert.equal(f.$('wallet-workspace').hidden,false);assert.equal(f.$('wallet-form').hidden,true);assert.equal(f.$('wallet-checkout').hidden,true);assert.ok(f.$('wallet-packages').children.every(x=>x.disabled));assert.equal(f.calls.length,0);
});
test('explicit user consent, server re-read, manual link only, no optimistic credit',async()=>{
 const f=fixture();await f.controller.refresh(uid);
 const pack=f.$('wallet-packages').children[0];await pack.fire('click');assert.equal(f.$('wallet-form').hidden,false);assert.equal(f.$('wallet-submit').disabled,true);await f.$('wallet-form').fire('submit');assert.equal(f.calls.length,0);
 f.$('wallet-consent').checked=true;await f.$('wallet-consent').fire('change');await f.$('wallet-form').fire('submit');assert.equal(f.calls.length,1);assert.equal(f.$('wallet-checkout').href,checkoutUrl);assert.equal(f.$('wallet-checkout').hidden,false);assert.equal(f.$('wallet-credited').textContent,'0');
 f.controller.reset();assert.equal(f.$('wallet-checkout').hidden,true);assert.equal(f.$('wallet-checkout').href,undefined);
});
test('pending payment/review can only be checked, cannot create checkout',async()=>{
 for(const state of ['payment_pending','review','in_progress']){
 const f=fixture(model({pending:pending(state)}));await f.controller.refresh(uid);assert.equal(f.$('wallet-form').hidden,true);assert.equal(f.$('wallet-checkout').hidden,true);assert.ok(f.$('wallet-packages').children.every(p=>p.disabled));}
});
test('timeout retains same operation and never automatically retries',async()=>{
 const f=fixture();f.setReply(null);await f.controller.refresh(uid);await f.$('wallet-packages').children[0].fire('click');f.$('wallet-consent').checked=true;await f.$('wallet-form').fire('submit');
 assert.equal(f.calls.length,1);assert.equal(f.$('wallet-checkout').hidden,true);
 f.setReply({state:'ready',orderId,checkoutUrl});f.$('wallet-consent').checked=true;await f.$('wallet-form').fire('submit');assert.equal(f.calls.length,2);assert.equal(JSON.parse(f.calls[0].options.body).operationId,JSON.parse(f.calls[1].options.body).operationId);
});
test('stale response cannot expose old account link after logout',async()=>{
 const doc=fakeDoc(),$=id=>doc.getElementById(id);let release;const wait=new Promise(resolve=>{release=resolve;});
 const api={rpc:async()=>({data:model()}),auth:{getSession:async()=>({data:{session:{user:{id:uid},access_token:'fixture'}}})}};
 const c=mount(api,doc,'fixture',{uuid:()=>op,fetchImpl:async()=>wait});await c.refresh(uid);await $('wallet-packages').children[0].fire('click');$('wallet-consent').checked=true;const task=$('wallet-form').fire('submit');
 c.reset();release(Response.json({state:'ready',orderId,checkoutUrl}));await task;assert.equal($('wallet-workspace').hidden,true);assert.equal($('wallet-checkout').hidden,true);
});
test('wired to beta member lifecycle, no financial client credential or code in production',()=>{
 const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8'),app=read('beta-public/beta.js'),html=read('beta-public/index.html'),code=read('beta-public/beta-wallet.js');
 assert.match(app,/betaWallet\?\.reset\(\)/);assert.match(app,/betaWallet\?\.refresh\(user\.id\)/);assert.match(html,/id="wallet-checkout"[^>]*rel="noopener noreferrer"[^>]*hidden/);assert.doesNotMatch(code,/kbaesuwpsrbnijtfepfz|MP_TEST_ACCESS_TOKEN|SUPABASE_SERVICE_ROLE_KEY/);assert.doesNotMatch(code,/location\.href|window\.open/);
});
test('refresh in review invokes read-only inspection action, no checkout or credit',async()=>{
 const f=fixture(model({pending:pending('review')}));f.setReply({state:'uncertain',orderId});
 await f.controller.refresh(uid);await f.$('wallet-refresh').fire('click');
 assert.equal(f.calls.length,1);
 assert.deepEqual(JSON.parse(f.calls[0].options.body),{action:'inspect_existing'});
 assert.equal(f.$('wallet-checkout').hidden,true);
 assert.equal(f.$('wallet-credited').textContent,'0');
});
test('Buck offline price estimate enforces API bounds and published cent-level bands',()=>{
 const {buckEstimate}=require('../beta-public/beta-wallet.js');
 for(const bad of [0,599,300001,Infinity,600.1,'600'])assert.equal(buckEstimate(bad),null);
 assert.deepEqual(buckEstimate(600),{feeCents:205,netCents:395});
 assert.equal(buckEstimate(4999).feeCents,249);
 assert.equal(buckEstimate(5000).feeCents,449);
 assert.equal(buckEstimate(10000).feeCents,948);
 assert.equal(buckEstimate(300000).netCents,278781);
});
test('Buck offline preview is independent of the pending Mercado Pago order and cannot create a payment or credit',async()=>{
 const f=fixture(model({pending:pending('review')}));
 await f.controller.refresh(uid);
 assert.equal(f.$('buck-preview').hidden,false);
 assert.equal(f.$('buck-package').children[0].disabled,true);
 assert.equal(f.$('buck-package').value,'180');
 await f.$('buck-simulate').fire('click');
 assert.match(f.$('buck-result').textContent,/Pix fictício/);
 await f.$('buck-simulate').fire('click');
 assert.match(f.$('buck-result').textContent,/Confirmação simulada/);
 assert.equal(f.calls.length,0);
 assert.equal(f.$('wallet-credited').textContent,'0');
 f.controller.reset();assert.equal(f.$('buck-preview').hidden,true);
});
