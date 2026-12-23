const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../admin.html'),'utf8');
const block=source.slice(source.indexOf('  // OWNER MFA:'),source.indexOf("  document.getElementById('auditForm')"));
function fixture({initial=[],level='aal1',bad=false,user='db2e0c73-444a-4509-aa90-6954c3843ae9'}={}){
 const events={},nodes={},calls=[];let factors=initial.slice(),aal=level;
 const document={hidden:false,addEventListener:(e,f)=>events[e]=f,getElementById(id){return nodes[id]??=( {hidden:true,textContent:'',value:'',disabled:false,addEventListener(e,fn){this.click=fn;}});}};
 const client={auth:{getUser:async()=>({data:{user:{id:user}}}),onAuthStateChange:fn=>events.auth=fn,mfa:{
 getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:aal}}),listFactors:async()=>({data:{all:factors}}),
 enroll:async()=>{calls.push('enroll');factors.push({id:'new',factor_type:'totp',status:'unverified'});return {data:{id:'new',totp:{secret:'FAKE_TEST_SECRET'}}};},
 unenroll:async({factorId})=>{calls.push('remove:'+factorId);factors=factors.filter(f=>f.id!==factorId);return {data:{}};},
 challengeAndVerify:async({factorId})=>{calls.push('verify:'+factorId);if(bad)return {error:{}};aal='aal2';factors=factors.map(f=>({...f,status:f.id===factorId?'verified':f.status}));return {data:{}};}
 }}};
 vm.runInNewContext(block,{client,document,window:{addEventListener:(e,f)=>events[e]=f}});
 return {calls,events,nodes,document,setup:()=>nodes.mfaSetup.click(),reset:()=>nodes.mfaReset.click(),verify:()=>{nodes.mfaCode.value='123456';return nodes.mfaVerify.click();}};
}
const pend={id:'pending',factor_type:'totp',status:'unverified'},verified={id:'verified',factor_type:'totp',status:'verified'};
test('new enrollment is not duplicated by repeated setup',async()=>{const x=fixture();await x.setup();await x.setup();assert.deepEqual(x.calls,['enroll']);assert.match(x.nodes.mfaSecret.textContent,/FAKE_TEST_SECRET/);});
test('existing pending enrollment resumes without new secret',async()=>{const x=fixture({initial:[pend]});await x.setup();assert.deepEqual(x.calls,[]);assert.equal(x.nodes.mfaSecret.textContent,'');await x.verify();assert.deepEqual(x.calls,['verify:pending']);assert.equal(x.nodes.mfaChallenge.hidden,true);});
test('explicit restart removes only exact pending factor',async()=>{const x=fixture({initial:[pend]});await x.setup();await x.reset();assert.deepEqual(x.calls,['remove:pending','enroll']);});
test('verified factor cannot be reset',async()=>{const x=fixture({initial:[verified,pend]});await x.setup();await x.reset();assert.deepEqual(x.calls,[]);await x.verify();assert.deepEqual(x.calls,['verify:verified']);});
test('invalid code retains pending factor and clears input',async()=>{const x=fixture({initial:[pend],bad:true});await x.setup();await x.verify();assert.deepEqual(x.calls,['verify:pending']);assert.equal(x.nodes.mfaCode.value,'');assert.equal(x.nodes.mfaChallenge.hidden,false);});
test('hidden page clears secret, signout clears challenge',async()=>{const x=fixture();await x.setup();x.document.hidden=true;x.events.visibilitychange();assert.equal(x.nodes.mfaSecret.textContent,'');x.events.auth('SIGNED_OUT',null);await x.verify();assert.deepEqual(x.calls,['enroll']);assert.equal(x.nodes.mfaChallenge.hidden,true);});
test('non-owner never enrolls or verifies',async()=>{const x=fixture({user:'ordinary'});await x.setup();assert.deepEqual(x.calls,[]);});
test('already AAL2 no enrollment or reset',async()=>{const x=fixture({initial:[verified],level:'aal2'});await x.setup();await x.reset();assert.deepEqual(x.calls,[]);});

function ownerPanelFixture(user){
 const panel={hidden:true},login={hidden:true};
 let resolveRole,started,authEvent;
 const querying=new Promise(resolve=>{started=resolve;});
 const client={auth:{getUser:async()=>({data:{user}}),onAuthStateChange:fn=>{authEvent=fn;}},
  from(){return {select(){return this;},eq(){return this;},maybeSingle(){started();return new Promise(resolve=>{resolveRole=resolve;});}};}};
 const document={querySelector:()=>({}),getElementById:()=>({})};
 const verify=source.slice(source.indexOf('  let adminAccessVersion=0;'),source.indexOf('const levelForm='));
 const listener=source.match(/  client\.auth\.onAuthStateChange\(\(event\) => \{\n    if\(event==='SIGNED_OUT'\)[\s\S]*?\n  \}\);/)?.[0];
 assert.ok(listener);
 const context=vm.createContext({client,document,adminContent:panel,loginPanel:login,showMessage(){},setTimeout});
 vm.runInContext(verify+listener+'globalThis.verifyOwner=verifyAdmin;',context);
 const run=context.verifyOwner();
 return {panel,login,run,querying,adminRole:()=>resolveRole({data:{role:'admin'}}),signOut:()=>authEvent('SIGNED_OUT')};
}

test('fiscalização is inside the OWNER panel and uses existing moderation routes',()=>{
 const section=source.match(/<section[^>]+id="ownerOversight"[\s\S]*?<\/section>/)?.[0];
 assert.ok(section);
 assert.ok(source.indexOf('id="adminContent" hidden') < source.indexOf('id="ownerOversight"'));
 for(const path of ['/moderacao.html','/verificacao-admin.html','/penalidades.html','/recursos.html','#adminSecurity']){
  assert.ok(section.includes('href="'+path+'"'));
 }
});
test('moderation entry stays hidden for another admin',async()=>{
 const x=ownerPanelFixture({id:'non-owner'});
 await x.querying;x.adminRole();await x.run;
 assert.equal(x.panel.hidden,true);
});
test('confirmed OWNER can enter the existing panel',async()=>{
 const x=ownerPanelFixture({id:'db2e0c73-444a-4509-aa90-6954c3843ae9'});
 await x.querying;x.adminRole();await x.run;
 assert.equal(x.panel.hidden,false);
});
test('sign-out discards an unfinished OWNER authorization check',async()=>{
 const x=ownerPanelFixture({id:'db2e0c73-444a-4509-aa90-6954c3843ae9'});
 await x.querying;x.signOut();x.adminRole();await x.run;
 assert.equal(x.panel.hidden,true);assert.equal(x.login.hidden,false);
});
