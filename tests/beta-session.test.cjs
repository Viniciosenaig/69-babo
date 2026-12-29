const vm=require('node:vm'), assert=require('node:assert/strict');
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../beta-public/beta.js'),'utf8');
const els=new Map();
function el(id){if(!els.has(id))els.set(id,{hidden:true,textContent:'',children:[],reset(){this.resetCount=(this.resetCount||0)+1},replaceChildren(){this.children=[]},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},querySelector(){return null}});return els.get(id)}
let currentUser={id:'new'},permission=false;
const timers=[];
const api={auth:{getSession:async()=>({data:{session:{}}}),getUser:async()=>({data:{user:currentUser}}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1'}}),listFactors:async()=>({data:{totp:[]}})}},rpc:async()=>({data:true}),from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:permission?{permission:'reports.review'}:null})})};
const ctx=vm.createContext({window:{},document:{getElementById:el},URL:{revokeObjectURL(){}},URLSearchParams,console,Promise,setTimeout:(fn,ms)=>{timers.push({fn,ms});}});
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
for(const slot of ['1','2']){
 const form=el('email-link-form'),button=el('email-link-send'),status=el('email-link-status');
 const codeForm=el('email-code-form'),codeStatus=el('email-code-status');
 let email=' invited@example.invalid ',inputEvent,send,verify,req,verified,code='123456';
 const emailField={get value(){return email},addEventListener(_,cb){inputEvent=cb;}};
 const codeField={get value(){return code},set value(v){code=v;}};
 form.elements={namedItem:()=>emailField};codeForm.elements={namedItem:()=>codeField};
 form.addEventListener=(_,cb)=>send=cb;codeForm.addEventListener=(_,cb)=>verify=cb;
 api.auth.signInWithOtp=async input=>{req=input;return {error:null};};
 api.auth.verifyOtp=async input=>{verified=input;return {error:null,data:{session:{},user:{id:'new'}}};};
 ctx.window.location={search:'?sessao='+slot,origin:'https://69-babo-beta.viniciosenaig0.workers.dev'};
 vm.runInContext('mountEmailLink()',ctx);
 assert.equal(form.hidden,false);assert.match(el('email-link-hint').textContent,new RegExp('sessão '+slot));
 vm.runInContext("account={id:'new'}",ctx);await send({preventDefault(){}});assert.equal(req,undefined);
 vm.runInContext('account=null',ctx);await verify({preventDefault(){}});assert.equal(verified,undefined);
 await send({preventDefault(){}});
 assert.equal(req.email,'invited@example.invalid');assert.equal(req.options.shouldCreateUser,false);assert.equal(req.options.emailRedirectTo,'https://69-babo-beta.viniciosenaig0.workers.dev/acesso-email-'+slot);
 assert.equal(codeForm.hidden,false);assert.equal(button.disabled,true);assert.match(status.textContent,/Solicitação recebida/);
 code='not-a-code';await verify({preventDefault(){}});assert.equal(verified,undefined);
 code='123456';api.auth.verifyOtp=async input=>{verified=input;return {error:{status:403}};};
 await verify({preventDefault(){}});assert.equal(verified.email,'invited@example.invalid');assert.equal(verified.token,'123456');assert.equal(verified.type,'email');assert.match(codeStatus.textContent,/Código inválido/);assert.equal(code,'');
 // Changing the email invalidates a pending request, even when the code is valid.
 email='other@example.invalid';inputEvent();verified=undefined;code='123456';await verify({preventDefault(){}});assert.equal(verified,undefined);assert.equal(codeForm.hidden,true);
 // A fresh mount simulates re-opening the slot. Successful verification calls the normal invite check.
 email='invited@example.invalid';vm.runInContext('mountEmailLink()',ctx);await send({preventDefault(){}});
 code='123456';api.auth.verifyOtp=async input=>{verified=input;return {error:null,data:{session:{},user:{id:'new'}}};};
 await verify({preventDefault(){}});assert.equal(verified.email,'invited@example.invalid');assert.equal(vm.runInContext('account.id',ctx),'new');assert.equal(codeForm.hidden,true);
 // Verify provider quota is respected without a retry loop.
 vm.runInContext('account=null;mountEmailLink()',ctx);let count=0;
 api.auth.signInWithOtp=async()=>{count++;return {error:{code:'over_email_send_rate_limit'}};};
 await send({preventDefault(){}});await send({preventDefault(){}});assert.equal(count,1);assert.match(status.textContent,/Limite temporário/);assert(timers.at(-1).ms>3500000);
}
// The OTP provider can authenticate a user who has lost beta permission; the invitation guard still blocks access.
vm.runInContext('account=null',ctx);
let deniedSend,deniedVerify,deniedCode='123456';
const deniedForm=el('email-link-form'),deniedCodeForm=el('email-code-form');
deniedForm.elements={namedItem:()=>({value:'denied@example.invalid',addEventListener(){}})};
deniedCodeForm.elements={namedItem:()=>({get value(){return deniedCode},set value(v){deniedCode=v;}})};
// Mount after injecting the test fields, to bind the correct controls.
deniedForm.addEventListener=(_,cb)=>deniedSend=cb;deniedCodeForm.addEventListener=(_,cb)=>deniedVerify=cb;
vm.runInContext('mountEmailLink()',ctx);
api.auth.signInWithOtp=async()=>({error:null});api.auth.verifyOtp=async()=>({data:{session:{},user:{id:'denied'}},error:null});api.rpc=async()=>({data:false});
await deniedSend({preventDefault(){}});deniedCode='123456';await deniedVerify({preventDefault(){}});
assert.equal(vm.runInContext('account',ctx),null);assert.equal(el('member-panel').hidden,true);assert.match(el('app-status').textContent,/confirmar seu convite/);
api.rpc=async()=>({data:true});
console.log('PASS: both independent slots use a one-time code; no new accounts, no verification before request, no email changes, provider rate limits and normal invitation validation');
let scrolled=0;el('gift-rehearsal').scrollIntoView=()=>scrolled++;
vm.runInContext('pendingInviteFocus=true;openGiftRehearsal(epoch)',ctx);assert.equal(scrolled,0);
el('member-panel').hidden=false;vm.runInContext("account={id:'new'};openGiftRehearsal(epoch-1)",ctx);assert.equal(scrolled,0);
vm.runInContext('openGiftRehearsal(epoch);openGiftRehearsal(epoch)',ctx);assert.equal(scrolled,1);
console.log('PASS: invite scrolling only with a verified session');

})().catch(e=>{console.error(e);process.exitCode=1});
