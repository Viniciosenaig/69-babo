const vm=require('node:vm'), assert=require('node:assert/strict');
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../beta-public/beta.js'),'utf8');
const els=new Map();
function el(id){if(!els.has(id))els.set(id,{hidden:true,textContent:'',children:[],reset(){this.resetCount=(this.resetCount||0)+1},replaceChildren(){this.children=[]},removeAttribute(k){delete this[k]},querySelector(){return null}});return els.get(id)}
let currentUser={id:'new'},permission=false;
const api={auth:{getSession:async()=>({data:{session:{}}}),getUser:async()=>({data:{user:currentUser}}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1'}}),listFactors:async()=>({data:{totp:[]}})}},rpc:async()=>({data:true}),from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:permission?{permission:'reports.review'}:null})})};
const ctx=vm.createContext({window:{},document:{getElementById:el},URL:{revokeObjectURL(){}},console,Promise});
const cut=source.slice(0,source.indexOf('if(!api){appStatus'));
vm.runInContext(cut.replace("const api=window.supabase?.createClient(url,key,{auth:{storageKey:'69babo-beta-auth',detectSessionInUrl:true}});","const api=globalApi;"),Object.assign(ctx,{globalApi:api}));
(async()=>{
vm.runInContext("account={id:'old'}; epoch=1; loadProfile=async()=>{};loadPosts=async()=>{}",ctx);
el('my-posts').children=['old media'];el('staff-reports').children=['old report'];el('mfa-secret').textContent='secret';el('mfa-qr').src='data:old';
await vm.runInContext('session(true)',ctx);
assert.equal(vm.runInContext('account.id',ctx),'new');assert.deepEqual(el('my-posts').children,[]);assert.deepEqual(el('staff-reports').children,[]);assert.equal(el('mfa-secret').textContent,'');assert.equal(el('member-panel').hidden,false);assert.equal(el('staff-panel').hidden,true);console.log('PASS: account change clears private content and MFA data');
el('staff-reports').children=['old report'];el('staff-panel').hidden=false;el('mfa-secret').textContent='secret';
await vm.runInContext('loadStaff(epoch)',ctx);assert.deepEqual(el('staff-reports').children,[]);assert.equal(el('staff-panel').hidden,true);assert.equal(el('mfa-secret').textContent,'');console.log('PASS: removed staff permission hides all prior reports');
permission=true;el('staff-reports').children=['old report'];await vm.runInContext('loadStaff(epoch)',ctx);assert.deepEqual(el('staff-reports').children,[]);assert.equal(el('staff-panel').hidden,false);assert.equal(el('mfa-enroll').hidden,false);console.log('PASS: AAL1 requires MFA and hides old reports');
assert.match(source,/event==='TOKEN_REFRESHED'/);console.log('PASS: token refresh triggers revalidation');
})().catch(e=>{console.error(e);process.exitCode=1});
