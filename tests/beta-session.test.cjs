const vm=require('node:vm'), assert=require('node:assert/strict');
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../beta-public/beta.js'),'utf8');
const els=new Map();
function el(id){if(!els.has(id))els.set(id,{hidden:true,textContent:'',children:[],reset(){this.resetCount=(this.resetCount||0)+1},replaceChildren(){this.children=[]},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},querySelector(){return null}});return els.get(id)}
let currentUser={id:'new'},permission=false;
const api={auth:{getSession:async()=>({data:{session:{}}}),getUser:async()=>({data:{user:currentUser}}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1'}}),listFactors:async()=>({data:{totp:[]}})}},rpc:async()=>({data:true}),from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:permission?{permission:'reports.review'}:null})})};
const ctx=vm.createContext({window:{},document:{getElementById:el},URL:{revokeObjectURL(){}},URLSearchParams,console,Promise});
const cut=source.slice(0,source.indexOf('if(!api){appStatus'));
vm.runInContext(cut.replace(/^const api=.*?window\.supabase\?\.createClient\([^\n]+;/m,"const api=globalApi;"),Object.assign(ctx,{globalApi:api}));
(async()=>{
vm.runInContext("account={id:'old'}; epoch=1; showSessionAccount('old');loadProfile=async()=>{};loadPosts=async()=>{}",ctx);
assert.equal(el('session-account').textContent,'Conectado: @old');
el('my-posts').children=['old media'];el('staff-reports').children=['old report'];el('mfa-secret').textContent='secret';el('mfa-qr').src='data:old';
await vm.runInContext('session(true)',ctx);
assert.equal(vm.runInContext('account.id',ctx),'new');assert.deepEqual(el('my-posts').children,[]);assert.deepEqual(el('staff-reports').children,[]);assert.equal(el('mfa-secret').textContent,'');assert.equal(el('member-panel').hidden,false);assert.equal(el('staff-panel').hidden,true);assert.equal(el('session-account').textContent,'Conectado · perfil a confirmar');console.log('PASS: account change clears private content, MFA data and the previous nickname');
el('staff-reports').children=['old report'];el('staff-panel').hidden=false;el('mfa-secret').textContent='secret';
await vm.runInContext('loadStaff(epoch)',ctx);assert.deepEqual(el('staff-reports').children,[]);assert.equal(el('staff-panel').hidden,true);assert.equal(el('mfa-secret').textContent,'');console.log('PASS: removed staff permission hides all prior reports');
permission=true;el('staff-reports').children=['old report'];await vm.runInContext('loadStaff(epoch)',ctx);assert.deepEqual(el('staff-reports').children,[]);assert.equal(el('staff-panel').hidden,false);assert.equal(el('mfa-enroll').hidden,false);console.log('PASS: AAL1 requires MFA and hides old reports');
assert.match(source,/event==='TOKEN_REFRESHED'/);console.log('PASS: token refresh triggers revalidation');
assert.equal(vm.runInContext("betaStorageKey('')",ctx),'69babo-beta-auth');
assert.equal(vm.runInContext("betaStorageKey('?sessao=2')",ctx),'69babo-beta-auth-secondary');
assert.equal(vm.runInContext("betaStorageKey('?sessao=3')",ctx),'69babo-beta-auth');
console.log('PASS: only the explicit secondary link selects an independent storage key');
for(const n of ['1','2']){
 ctx.window.location={search:'?sessao='+n};
 vm.runInContext('configureSessionNavigation()',ctx);
 assert.equal(el('beta-home').href,'/?sessao='+n);
 assert.equal(el('session-link-'+n)['aria-current'],'page');
 assert.equal(el('session-link-'+(n==='1'?'2':'1'))['aria-current'],undefined);
 assert.match(el('login-session-note').textContent,new RegExp('Sessão '+n));
}
vm.runInContext("showSessionAccount('king2',true)",ctx);
assert.equal(el('session-account').textContent,'Conectado: @king2');
console.log('PASS: both slots have distinct active labels and preserve their own home link');

let logoutScope;api.auth.signOut=async opts=>{logoutScope=opts.scope;return {error:null};};
await vm.runInContext('logoutBeta()',ctx);
assert.equal(logoutScope,'local');assert.equal(el('member-panel').hidden,true);assert.equal(el('auth-panel').hidden,false);assert.equal(vm.runInContext('account',ctx),null);assert.equal(el('session-account').textContent,'Nenhuma conta conectada');
api.auth.signOut=async()=>({error:new Error('offline')});api.auth.getSession=async()=>({data:{session:null}});
await vm.runInContext('logoutBeta()',ctx);
assert.equal(el('auth-panel').hidden,false);assert.match(el('app-status').textContent,/Sessão local encerrada/);
api.auth.getSession=async()=>({data:{session:{}}});
await vm.runInContext('logoutBeta()',ctx);
assert.match(el('app-status').textContent,/Não foi possível encerrar/);
assert.equal(vm.runInContext('account.id',ctx),'new');
console.log('PASS: local logout, failure after local clear, and retained-session failure');
})().catch(e=>{console.error(e);process.exitCode=1});
