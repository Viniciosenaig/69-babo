import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const catalog=JSON.parse(read('babo-catalog.json'));
test('production money remains disabled and PIX only',()=>{
  assert.equal(catalog.rechargeSelection.paymentsEnabled,false);
  assert.deepEqual(catalog.rechargeSelection.paymentMethods,['PIX']);
  assert.equal(catalog.rechargeSelection.commercialApprovalRequired,true);
  assert.equal(catalog.rechargeSelection.productionChargesBlocked,true);
  assert.equal(catalog.finance.platformPercent+catalog.finance.creatorPercent,100);
});
test('18+ rules and reports require human review',()=>{
  const p=catalog.contentPolicy;
  assert.equal(p.audienceMinimumAge,18);
  for(const key of ['pornographyAllowed','explicitIntimateNudityAllowed','sexualActsAllowed','automaticAccountBlocksFromReports']) assert.equal(p[key],false);
  assert.equal(p.reportsRequireManualReview,true);
  assert.equal(p.appliesToPaidAndFreeContent,true);
});
test('PWA manifest has stable identity, scope, install icons',()=>{
  const m=JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.id,'/'); assert.equal(m.scope,'/'); assert.equal(m.start_url,'/');
  assert.equal(m.display,'standalone');
  for(const size of ['192x192','512x512']) assert.ok(m.icons.some(i=>i.sizes===size));
});
test('server and internal files are excluded from deployment assets',()=>{
  const ignored=read('.assetsignore').split(/\r?\n/);
  for(const path of ['server/**','supabase/**','scripts/**','**/.env*','tests/**','**/*.sql','**/*.md']) assert.ok(ignored.includes(path),path);
});
test('private documents and auth routes cannot enter HTTP cache',()=>{
  const h=read('_headers');
  for(const p of ['/conta*','/recuperar*','/documentos*','/wallet*','/chat*','/admin*','/service-worker.js','/regras*','/termos*']) assert.ok(h.includes(p+'\n  Cache-Control: no-store'),p);
});
const origin='https://69babo.com.br';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function gate(mode,user){
  const events={},redirects=[],classes=new Set(); let authEvent;
  const window={supabase:{createClient:()=>({auth:{getUser:async()=>({data:{user}}),onAuthStateChange:f=>{authEvent=f}}})},addEventListener:(n,f)=>events[n]=f};
  const document={currentScript:{dataset:{mode}},documentElement:{classList:{add:c=>classes.add(c),remove:c=>classes.delete(c)}},addEventListener:(n,f)=>events[n]=f};
  const location={origin,href:origin+'/',assign:u=>redirects.push(u),replace:u=>redirects.push(u)};
  vm.runInNewContext(read('auth-gate.js'),{window,document,location,URL});
  return {events,redirects,classes,signOut:()=>authEvent('SIGNED_OUT')};
}
for(const [name,user] of [['unauthenticated',null],['unconfirmed',{id:'one'}],['anonymous',{id:'one',email_confirmed_at:'yes',is_anonymous:true}]]){
  test('protected route rejects '+name,async()=>{
    const g=gate('protected',user); await flush();
    assert.deepEqual(g.redirects,['/conta.html?required=1']);
    assert.ok(g.classes.has('babo-auth-pending'));
  });
}
test('confirmed user can view protected page; sign out hides it',async()=>{
  const g=gate('protected',{id:'one',email_confirmed_at:'yes'});
  await flush(); assert.equal(g.classes.size,0); assert.equal(g.redirects.length,0);
  g.signOut(); assert.ok(g.classes.has('babo-auth-pending')); assert.equal(g.redirects[0],'/conta.html?required=1');
});
test('document center links require verified session',async()=>{
  const g=gate('nav',null); let prevented=false;
  const a={href:origin+'/documentos.html'};
  await g.events.click({target:{closest:s=>s==='a'?a:null},preventDefault:()=>prevented=true,stopImmediatePropagation:()=>{}});
  assert.ok(prevented); assert.equal(g.redirects[0],'/conta.html?required=1');
});
test('service worker never intercepts documents, private requests or APIs',()=>{
  const events={};
  vm.runInNewContext(read('service-worker.js'),{self:{location:{origin},addEventListener:(n,f)=>events[n]=f},URL});
  const cases=[
    {url:origin+'/conta.html',mode:'navigate',destination:'document'},
    {url:origin+'/documentos.html'},
    {url:origin+'/api/wallet'},
    {url:origin+'/storage/private.jpg'},
    {url:origin+'/theme.css',method:'POST'},
    {url:origin+'/theme.css',authorization:true},
    {url:origin+'/theme.css?token=abc'},
    {url:'https://other.example/theme.css'}
  ];
  for(const c of cases){
    let caught=false;
    events.fetch({request:{method:'GET',mode:'cors',destination:'',headers:{has:()=>!!c.authorization},...c},respondWith:()=>{caught=true}});
    assert.equal(caught,false,c.url);
  }
});
