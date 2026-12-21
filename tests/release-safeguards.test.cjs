const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync,readdirSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const root=join(__dirname,'..');
const read=file=>readFileSync(join(root,file),'utf8');
const origin='https://69babo.com.br';
const url=path=>origin+path;
function harness(){
  const handlers={},stored=new Map(),deleted=[],oldCaches=['69-babo-v16','other-app'];
  let network=async()=>new Response('ok');
  let skipped=false,claimed=false;
  const cache={put:async(key,res)=>{stored.set(key,await res.text());},match:async key=>stored.has(key)?new Response(stored.get(key)):undefined,delete:async key=>stored.delete(key)};
  vm.runInNewContext(read('service-worker.js'),{URL,Response,fetch:(...args)=>network(...args),caches:{open:async()=>cache,keys:async()=>oldCaches,delete:async k=>deleted.push(k)},self:{location:{origin},addEventListener:(name,fn)=>handlers[name]=fn,skipWaiting:async()=>{skipped=true;},clients:{claim:async()=>{claimed=true;}}}});
  const fire=(name)=>{let result;handlers[name]({waitUntil:p=>result=p});return result;};
  const request=(path,options={})=>{
    let result;const request={url:path.startsWith('https://')?path:url(path),method:'GET',mode:'cors',destination:'style',headers:new Headers(),...options};
    handlers.fetch({request,respondWith:p=>result=p});return result;
  };
  return {stored,deleted,fire,request,setNetwork:fn=>{network=fn;},skipped:()=>skipped,claimed:()=>claimed};
}
const offline=async()=>{throw new Error('offline');};
test('private, navigation, cross-origin and unknown query requests bypass the worker',()=>{
  const h=harness();
  for(const path of ['/area.html','/conta.html','/wallet.html','/storage/v1/object/private/a','/theme.css?token=x','https://external.invalid/theme.css'])assert.equal(h.request(path),undefined,path);
  assert.equal(h.request('/theme.css',{mode:'navigate'}),undefined);
  assert.equal(h.request('/theme.css',{destination:'document'}),undefined);
  assert.equal(h.request('/theme.css',{method:'POST'}),undefined);
  assert.equal(h.request('/theme.css',{headers:new Headers({Authorization:'Bearer opaque'})}),undefined);
});
test('precache refuses private, no-store and redirected static responses',async()=>{
  const h=harness();
  h.setNetwork(async key=>{
    if(key.endsWith('theme.css'))return new Response('private',{headers:{'Cache-Control':'private'}});
    if(key.endsWith('premium-ui.css'))return new Response('no-store',{headers:{'Cache-Control':'no-store'}});
    if(key.endsWith('babo-art.css'))return {ok:true,redirected:true};
    return new Response('public');
  });
  await h.fire('install');
  assert.equal(h.stored.has(url('/theme.css')),false);
  assert.equal(h.stored.has(url('/premium-ui.css')),false);
  assert.equal(h.stored.has(url('/babo-art.css')),false);
  assert.equal(h.stored.get(url('/social-ui.css')),'public');
  assert.equal(h.skipped(),true);
});
test('offline fallback is exact-version only',async()=>{
  const h=harness();
  h.setNetwork(async()=>new Response('version 2'));
  assert.equal(await (await h.request('/theme.css?v=2')).text(),'version 2');
  h.setNetwork(offline);
  assert.equal(await (await h.request('/theme.css?v=2')).text(),'version 2');
  assert.equal((await h.request('/theme.css?v=3')).type,'error');
  assert.equal((await h.request('/theme.css')).type,'error');
});
test('non-cacheable response invalidates older cached content and stays authoritative',async()=>{
  const h=harness();
  h.setNetwork(async()=>new Response('old'));
  await h.request('/theme.css?v=2');
  h.setNetwork(async()=>new Response('private',{headers:{'Cache-Control':'no-store'}}));
  assert.equal(await (await h.request('/theme.css?v=2')).text(),'private');
  h.setNetwork(offline);
  assert.equal((await h.request('/theme.css?v=2')).type,'error');
});
test('activation removes only the older application caches',async()=>{
  const h=harness();await h.fire('activate');assert.deepEqual(h.deleted,['69-babo-v16']);assert.equal(h.claimed(),true);
});
test('official frontend uses the official project only, without beta endpoint or secret keys',()=>{
  const expected='kbaesuwpsrbnijtfepfz.supabase.co';
  const files=readdirSync(root).filter(path=>/\.(html|mjs|js|json|css)$/.test(path));
  let count=0;
  for(const f of files){
    const s=read(f);
    for(const match of s.matchAll(/https:\/\/([a-z0-9-]+\.supabase\.co)/g)){assert.equal(match[1],expected,f);count++;}
    assert.doesNotMatch(s,/sb_secret_[\w-]+/,f);
    assert.doesNotMatch(s,/qbqwppcpihcunmdbcodv/i,f);
  }
  assert.ok(count>0,'must actually examine project references');
});
test('release prevents public deployment of isolated beta, SQL, tests and provider source',()=>{
  const ignore=read('.assetsignore').split(/\r?\n/);
  for(const rule of ['beta-public/**','**/*.sql','**/*.md','tests/**','supabase/**','finance/**','server/**','.env*','.git/**'])assert.ok(ignore.includes(rule),rule);
});
test('account, media and admin routes explicitly opt out of browser HTTP cache',()=>{
  const headers=read('_headers');
  for(const path of ['/conta*','/recuperar*','/area*','/admin*','/moderacao*','/privacidade*','/verificacao*','/chat*','/wallet*','/publicar*','/minhas-publicacoes*','/perfil*','/live*','/ao-vivo*','/connect*','/ranking*','/explorar*']){
    assert.ok(headers.includes(path+'\n  Cache-Control: no-store'),path);
  }
});
