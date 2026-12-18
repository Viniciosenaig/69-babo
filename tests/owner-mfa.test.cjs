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
