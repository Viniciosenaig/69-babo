const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'../beta-public',f),'utf8');
const script=read('beta-email-return.js');
const magic='#type=magiclink&access_token=fake-access&refresh_token=fake-refresh';
function run(pathname,search='',hash='',store=new Map()){
 const window={},dest=[];
 const sessionStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 vm.runInNewContext(script,{window,location:{pathname,search,hash,replace:value=>dest.push(value)},sessionStorage,URLSearchParams});
 return {accepted:!!window.BaboBetaEmailCallbackAccepted,redirecting:!!window.BaboBetaEmailRedirecting,dest,store};
}
for(const slot of ['1','2']){
 test('email callback opens only slot '+slot,()=>{
  const a=run('/acesso-email-'+slot,'',magic);
  assert.equal(a.dest[0],'/?sessao='+slot+'&via=email'+magic);
  assert.equal(a.store.size,1);
  const b=run('/','?sessao='+slot+'&via=email',magic,a.store);
  assert.equal(b.accepted,true);assert.equal(b.redirecting,false);assert.equal(b.store.size,0);
 });
 test('invalid callback for slot '+slot+' discards credentials and returns to selected slot',()=>{
  for(const hash of ['', '#error_code=otp_expired','#type=magiclink&access_token=fake','#type=recovery&access_token=fake&refresh_token=fake']){
   const a=run('/acesso-email-'+slot,'',hash);
   assert.deepEqual(a.dest,['/?sessao='+slot+'&email_status=link-invalido']);assert.equal(a.accepted,false);
  }
 });
}
test('magic link returned to home or wrong slot cannot replace a session',()=>{
 for(const search of ['','?sessao=1','?sessao=2','?sessao=1&via=email','?sessao=3&via=email']){
  const a=run('/',search,magic);
  assert.equal(a.accepted,false);assert.equal(a.redirecting,true);assert(!a.dest[0].includes('fake'));
 }
 const fromTwo=run('/acesso-email-2','',magic);
 const wrong=run('/','?sessao=1&via=email',magic,fromTwo.store);
 assert.equal(wrong.accepted,false);assert.equal(wrong.redirecting,true);assert.equal(wrong.store.size,0);
});
test('refresh after SDK removes the fragment does not invalidate an existing slot',()=>{assert.equal(run('/','?sessao=2&via=email','').redirecting,false);});
test('ordinary signup and password-recovery callbacks are not intercepted',()=>{
 for(const type of ['signup','recovery','invite','email_change'])assert.equal(run('/','','#type='+type+'&access_token=fake&refresh_token=fake').redirecting,false);
});
test('callback documents use no SDK; guard runs on root before SDK',()=>{
 for(const slot of ['1','2']){const html=read('acesso-email-'+slot+'.html');assert.match(html,/beta-email-return\.js/);assert.doesNotMatch(html,/supabase\.js|beta\.js/);}
 const index=read('index.html');assert(index.indexOf('beta-email-return.js')<index.indexOf('supabase.js'));
});
