const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../auth-gate.js'),'utf8');
function boot(mode='protected'){
  const calls=[],pending=[],events={},classes=new Set(['babo-auth-pending']);
  const auth={getUser:()=>new Promise(resolve=>pending.push(resolve)),onAuthStateChange:fn=>{events.auth=fn}};
  const doc={currentScript:{dataset:{mode}},documentElement:{classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)}},addEventListener:(e,fn)=>events[e]=fn};
  const location={href:'https://69babo.com.br/',origin:'https://69babo.com.br',replace:x=>calls.push(x),assign:x=>calls.push(x)};
  vm.runInNewContext(source,{document:doc,window:{supabase:{createClient:()=>({auth})},addEventListener:(e,fn)=>events[e]=fn},location,URL});
  return {calls,pending,events,classes};
}
const tick=()=>new Promise(setImmediate);
test('anonymous session cannot unlock protected page',async()=>{const x=boot();x.pending.shift()({data:{user:{id:'test',is_anonymous:true}}});await tick();assert.deepEqual(x.calls,['/conta.html?required=1']);assert.ok(x.classes.has('babo-auth-pending'));});
test('stale authentication cannot unhide page after logout',async()=>{const x=boot();x.events.auth('SIGNED_OUT');x.pending.shift()({data:{user:{id:'test'}}});await tick();assert.ok(x.classes.has('babo-auth-pending'));assert.deepEqual(x.calls,['/conta.html?required=1']);});
test('restored page checks session and only latest result unlocks',async()=>{const x=boot();x.events.pageshow({persisted:true});const first=x.pending.shift(),second=x.pending.shift();first({data:{user:{id:'test'}}});await tick();assert.ok(x.classes.has('babo-auth-pending'));second({data:{user:{id:'test'}}});await tick();assert.equal(x.classes.has('babo-auth-pending'),false);});
test('new account-only destinations require login from home',async()=>{for(const path of ['moderacao','verificacao','verificacao-admin','privacidade','privacidade-admin']){const x=boot('home');const anchor={href:'https://69babo.com.br/'+path+'.html'};const click=x.events.click({target:{closest:s=>s==='a'?anchor:null},preventDefault(){},stopImmediatePropagation(){}});x.pending.shift()({data:{user:null}});await click;assert.deepEqual(x.calls,['/conta.html?required=1']);}});
