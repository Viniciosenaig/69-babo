import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../password-recovery.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../recuperar.html',import.meta.url),'utf8');

function fixture({hash='',query='',user={id:'fixture-1',email_confirmed_at:'2026-12-18'},sendError=null,logoutThrows=false}={}){
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 const elements=new Map(ids.map(id=>[id,{id,hidden:id==='changeReset',disabled:id==='saveReset',value:'',textContent:'',addEventListener(event,fn){this[event]=fn;}}]));
 const node=id=>{assert.ok(elements.has(id),id);return elements.get(id);};
 const calls=[],timers=[];let authCallback;
 const auth={getUser:async()=>({data:{user},error:null}),onAuthStateChange(fn){authCallback=fn;},resetPasswordForEmail:async(email,options)=>{calls.push(['request',email,options.redirectTo]);return {error:sendError};},updateUser:async({password})=>{calls.push(['change',password]);return {error:null};},signOut:async({scope})=>{calls.push(['logout',scope]);if(logoutThrows)throw Error('offline');return {error:null};}};
 const location={hash,search:query,pathname:'/recuperar',assign(url){calls.push(['navigate',url]);}};
 vm.runInNewContext(source,{document:{getElementById:node},window:{supabase:{createClient:()=>({auth})}},URLSearchParams,TextEncoder,location,history:{replaceState(){calls.push(['clear-url']);}},setTimeout(fn,delay){timers.push({fn,delay});}});
 const event={preventDefault(){}};
 return {node,calls,timers,submit:form=>node(form).submit(event),event:async(event,session)=>{authCallback(event,session);const timer=timers.find(t=>t.delay===0);if(timer){timer.fn();await new Promise(resolve=>setImmediate(resolve));}}};
}
test('password reset request uses only the official allowed root; the callback routes separately',async()=>{
 const f=fixture();f.node('resetEmail').value='fixture@example.test';await f.submit('requestReset');
 assert.equal(f.calls[0][0],'request');assert.equal(f.calls[0][2],'https://69babo.com.br/');assert.match(f.node('recoveryStatus').textContent,/Se houver uma conta/);
 await f.submit('requestReset');assert.equal(f.calls.filter(c=>c[0]==='request').length,1);
});
test('normal sign-in event cannot unlock password recovery form',async()=>{
 const f=fixture();await f.event('SIGNED_IN',{user:{id:'fixture-1'}});assert.equal(f.node('changeReset').hidden,true);await f.submit('changeReset');assert.equal(f.calls.some(c=>c[0]==='change'),false);
});
test('recovery event with mismatched account fails closed',async()=>{
 const f=fixture({hash:'#type=recovery&access_token=fixture-only'});await f.event('PASSWORD_RECOVERY',{user:{id:'different-account'}});assert.equal(f.node('changeReset').hidden,true);assert.equal(f.node('saveReset').disabled,true);
});
test('confirmed recovery requires match, updates password and signs out globally',async()=>{
 const f=fixture({hash:'#type=recovery&access_token=fixture-only'});await f.event('PASSWORD_RECOVERY',{user:{id:'fixture-1'}});
 assert.equal(f.node('changeReset').hidden,false);assert.equal(f.node('saveReset').disabled,false);assert.ok(f.calls.some(c=>c[0]==='clear-url'));
 f.node('newPassword').value='fixture-password-2026';f.node('repeatPassword').value='different-password';await f.submit('changeReset');assert.match(f.node('recoveryStatus').textContent,/não coincidem/);assert.equal(f.calls.some(c=>c[0]==='change'),false);
 f.node('repeatPassword').value='fixture-password-2026';await f.submit('changeReset');assert.ok(f.calls.some(c=>c[0]==='change'));assert.ok(f.calls.some(c=>c[0]==='logout'&&c[1]==='global'));assert.equal(f.node('changeReset').hidden,true);assert.equal(f.node('newPassword').value,'');
});
test('expired link offers a new request but does not authorize update',async()=>{
 const f=fixture({query:'?error=access_denied'});assert.equal(f.node('requestReset').hidden,true);f.timers.find(t=>t.delay===4500).fn();
 assert.equal(f.node('requestReset').hidden,false);assert.equal(f.node('changeReset').hidden,true);assert.match(f.node('recoveryStatus').textContent,/inválido, expirado/);
});

const routeSource=readFileSync(new URL('../auth-recovery-route.js',import.meta.url),'utf8');
function route(hash='',search=''){const window={},redirects=[];vm.runInNewContext(routeSource,{window,location:{hash,search,replace:x=>redirects.push(x)},URLSearchParams});return {redirecting:!!window.BaboRecoveryRedirecting,redirects};}
test('complete implicit recovery fragment forwarded to same origin only',()=>{const hash='#type=recovery&access_token=fixture&refresh_token=fixture';assert.deepEqual(route(hash),{redirecting:true,redirects:['/recuperar'+hash]});});
test('expired or incomplete callback sends no credentials to its new URL',()=>{for(const hash of ['#type=recovery','#type=recovery&access_token=fixture','#error_code=otp_expired'])assert.deepEqual(route(hash),{redirecting:true,redirects:['/recuperar?estado=link-invalido']});assert.deepEqual(route('','?error_code=otp_expired'),{redirecting:true,redirects:['/recuperar?estado=link-invalido']});});
test('normal login and signup are not redirected',()=>{for(const hash of ['','#type=signup&access_token=fixture&refresh_token=fixture','#type=magiclink&access_token=fixture'])assert.deepEqual(route(hash),{redirecting:false,redirects:[]});});
test('both entry pages load route before any SDK and other scripts respect the recovery guard',()=>{for(const page of ['index.html','conta.html']){const contents=readFileSync(new URL('../'+page,import.meta.url),'utf8');assert.ok(contents.indexOf('/auth-recovery-route.js')>=0);assert.ok(contents.indexOf('/auth-recovery-route.js')<contents.indexOf('@supabase/supabase-js'));assert.match(contents,/if\(window\.BaboRecoveryRedirecting/);}for(const page of ['auth-gate.js','profile-rail.js'])assert.match(readFileSync(new URL('../'+page,import.meta.url),'utf8'),/if\(window\.BaboRecoveryRedirecting\)return/);});
test('provider email rate limit blocks retries and shows a clear message',async()=>{const f=fixture({sendError:{status:429,code:'over_email_send_rate_limit'}});f.node('resetEmail').value='fixture@example.test';await f.submit('requestReset');await f.submit('requestReset');assert.equal(f.calls.filter(c=>c[0]==='request').length,1);assert.match(f.node('recoveryStatus').textContent,/uma hora/);});
test('a password saved before logout failure is still reported as updated',async()=>{const f=fixture({hash:'#type=recovery',logoutThrows:true});await f.event('PASSWORD_RECOVERY',{user:{id:'fixture-1'}});f.node('newPassword').value=f.node('repeatPassword').value='fixture-password-2026';await f.submit('changeReset');assert.match(f.node('recoveryStatus').textContent,/Senha atualizada/);assert.equal(f.node('changeReset').hidden,true);});
test('anonymous or unconfirmed recovery never enables the password form',async()=>{for(const user of [{id:'fixture-1',is_anonymous:true,email_confirmed_at:'2026-12-18'},{id:'fixture-1',email_confirmed_at:null}]){const f=fixture({user});await f.event('PASSWORD_RECOVERY',{user});assert.equal(f.node('changeReset').hidden,true);}});
