const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'../beta-public/beta.js'),'utf8');
function fixture({level='aal2',badCode=false,validAfter=true}={}){
 let factors=[{id:'old',status:'verified'}];const calls=[];
 const api={auth:{mfa:{
 getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:level,nextLevel:'aal2'}}),
 listFactors:async()=>({data:{totp:factors}}),
 enroll:async()=>{calls.push('enroll');return {data:{id:'new'}};},
 challengeAndVerify:async({factorId})=>{calls.push('verify:'+factorId);if(badCode)return {error:new Error('invalid code')};if(validAfter)factors=[...factors,{id:'new',status:'verified'}];return {data:{}};},
 unenroll:async({factorId})=>{calls.push('remove:'+factorId);factors=factors.filter(f=>f.id!==factorId);return {data:{}};}
 }}};
 const c=vm.createContext({window:{},document:{},globalApi:api});
 vm.runInContext(source.slice(0,source.indexOf('if(!api){appStatus')).replace("const api=window.supabase?.createClient(url,key,{auth:{storageKey:'69babo-beta-auth',detectSessionInUrl:true}});","const api=globalApi;"),c);
 vm.runInContext("account={id:'owner'};epoch=1;",c);return {calls,c};
}
test('AAL1 never enrolls a replacement',async()=>{const {calls,c}=fixture({level:'aal1'});await assert.rejects(vm.runInContext('startRotation(1)',c));assert.deepEqual(calls,[]);});
test('invalid code retains previous factor',async()=>{const {calls,c}=fixture({badCode:true});await vm.runInContext('startRotation(1)',c);await assert.rejects(vm.runInContext("finishRotation(1,'123456')",c));assert.deepEqual(calls,['enroll','verify:new']);});
test('missing verification retains previous factor',async()=>{const {calls,c}=fixture({validAfter:false});await vm.runInContext('startRotation(1)',c);await assert.rejects(vm.runInContext("finishRotation(1,'123456')",c));assert.deepEqual(calls,['enroll','verify:new']);});
test('only verified new factor authorizes removal of exact old factor',async()=>{const {calls,c}=fixture();await vm.runInContext('startRotation(1)',c);await vm.runInContext("finishRotation(1,'123456')",c);assert.deepEqual(calls,['enroll','verify:new','remove:old']);assert.equal(vm.runInContext('rotation',c),null);});
test('stale session cannot verify or remove',async()=>{const {calls,c}=fixture();await vm.runInContext('startRotation(1)',c);vm.runInContext('epoch++',c);await assert.rejects(vm.runInContext("finishRotation(1,'123456')",c));assert.deepEqual(calls,['enroll']);});
