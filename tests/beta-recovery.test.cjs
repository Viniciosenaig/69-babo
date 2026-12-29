const vm=require('node:vm'), assert=require('node:assert/strict'), test=require('node:test');
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../beta-public/beta-recovery.js'),'utf8');
function lab({sendError=null}={}){
 const els=new Map(), events=[], calls=[];
 let eventHandler, authorized=true, user='account', failLogout=false;
 function el(id){
  if(!els.has(id)){
   const values={email:{value:'test@example.test'},password:{value:'a-password-long-enough'},confirm:{value:'a-password-long-enough'}},button={disabled:false};
   els.set(id,{hidden:id==='set-password',textContent:'',values,querySelector:()=>button,elements:{namedItem:n=>values[n]},reset(){},addEventListener(_,fn){this.send=()=>fn({preventDefault(){}})}});
  }return els.get(id);
 }
 const client={auth:{onAuthStateChange:fn=>{eventHandler=fn},getUser:async()=>({data:{user:{id:user}}}),resetPasswordForEmail:async(email,opts)=>{calls.push(['request',email,opts.redirectTo]);return {error:sendError}},updateUser:async()=>{calls.push(['update']);return {}},signOut:async(opts)=>{calls.push(['signout',opts.scope]);if(failLogout)throw Error('offline');eventHandler('SIGNED_OUT');return {}}},rpc:async()=>({data:authorized})};
 vm.runInNewContext(source,{window:{supabase:{createClient:()=>client}},document:{getElementById:el},location:{origin:'https://beta.example.test'},setTimeout:(fn,ms)=>{if(ms===0)events.push(fn)},Date,Error,URLSearchParams,TextEncoder});
 const flush=async()=>{for(const fn of events.splice(0))fn();await new Promise(resolve=>setImmediate(resolve))};
 return {el,calls,flush,event:(e='PASSWORD_RECOVERY',id='account')=>eventHandler(e,{user:{id}}),deny:()=>authorized=false,change:()=>user='other',failLogout:()=>failLogout=true};
}
test('reset request has fixed same-origin redirect; no password update',async()=>{const a=lab();await a.el('request-reset').send();assert.deepEqual(a.calls,[['request','test@example.test','https://beta.example.test/']]);await a.el('set-password').send();assert.equal(a.calls.length,1)});
test('ordinary sign-in, missing invitation or wrong authenticated user cannot unlock reset',async()=>{for(const action of ['SIGNED_IN','deny','change']){const a=lab();if(action==='SIGNED_IN')a.event(action);else {a[action]();a.event()}await a.flush();assert.equal(a.el('set-password').hidden,true);await a.el('set-password').send();assert.equal(a.calls.length,0)}});
test('recovery checks password match and revalidates account permission before update',async()=>{const a=lab();a.event();await a.flush();assert.equal(a.el('set-password').hidden,false);a.el('set-password').values.confirm.value='different-password';await a.el('set-password').send();assert.equal(a.calls.length,0);a.el('set-password').values.confirm.value='a-password-long-enough';a.deny();await a.el('set-password').send();assert.equal(a.calls.length,0)});
test('verified recovery updates password, signs out locally, and reports success even if local logout fails',async()=>{for(const fail of [false,true]){const a=lab();a.event();await a.flush();if(fail)a.failLogout();await a.el('set-password').send();assert.deepEqual(a.calls,[['update'],['signout','local']]);assert.match(a.el('recovery-status').textContent,/Senha alterada/);assert.equal(a.el('set-password').hidden,true)}});

const router=require('node:fs').readFileSync(require('node:path').join(__dirname,'../beta-public/beta-recovery-route.js'),'utf8');
function route(hash){const window={},dest=[];vm.runInNewContext(router,{window,location:{hash,replace:x=>dest.push(x)},URLSearchParams});return {redirecting:!!window.BaboBetaRecoveryRedirecting,dest};}
test('recovery callback at root goes only to same-origin recovery, preserving fragment',()=>{const hash='#access_token=fixture&refresh_token=fixture&type=recovery';assert.deepEqual(route(hash),{redirecting:true,dest:['/recuperar'+hash]});});
test('normal sign-in and signup fragments are not redirected',()=>{for(const hash of ['', '#access_token=fixture&type=signup','#type=magiclink&access_token=fixture'])assert.deepEqual(route(hash),{redirecting:false,dest:[]});});
test('expired or incomplete callbacks contain no credentials in new URL',()=>{for(const hash of ['#type=recovery&error=access_denied','#error_code=otp_expired','#type=recovery&access_token=fixture'])assert.deepEqual(route(hash),{redirecting:true,dest:['/recuperar?estado=link-invalido']});});
test('root router runs before SDK and blocks login initialization during recovery',()=>{const read=n=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../beta-public',n),'utf8'),html=read('index.html');assert.ok(html.indexOf('/beta-recovery-route.js')<html.indexOf('/supabase.js'));assert.match(read('beta.js'),/const api=window\.BaboBetaRecoveryRedirecting\?null:window\.BaboBetaEmailRedirecting\?null:window\.supabase/);});

test('provider email quota does not invite futile repeated requests',async()=>{const a=lab({sendError:{code:'over_email_send_rate_limit',status:429}});await a.el('request-reset').send();await a.el('request-reset').send();assert.equal(a.calls.length,1);assert.match(a.el('recovery-status').textContent,/uma hora/);});
test('password longer than the server byte limit is not submitted',async()=>{const a=lab();a.event();await a.flush();a.el('set-password').values.password.value='á'.repeat(40);a.el('set-password').values.confirm.value='á'.repeat(40);await a.el('set-password').send();assert.equal(a.calls.length,0);assert.match(a.el('recovery-status').textContent,/72 bytes/);});
