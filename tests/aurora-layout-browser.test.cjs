const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let chromium;try{({chromium}=require('playwright'));}catch{}
const executable=process.env.CHROMIUM_BIN;
const ready=!!chromium&&!!executable&&fs.existsSync(executable);
const root=path.join(__dirname,'../beta-public');
const get=name=>fs.readFileSync(path.join(root,name),'utf8');
const fixture=get('index.html').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
 .replace('id="member-panel" hidden','id="member-panel"')
 .replace(/<link[^>]*href="\/theme.css"[^>]*>/,'<style>'+get('theme.css')+'</style>')
 .replace(/<link[^>]*href="\/beta.css[^"]*"[^>]*>/,'<style>'+get('beta.css')+'</style>');
test('Aurora layout in isolated Chromium: navigation, Diamond preview, and sponsored events', {skip:!ready}, async t=>{
 const browser=await chromium.launch({executablePath:executable,headless:true,args:['--no-sandbox','--disable-gpu','--no-first-run']});
 try{
 for(const width of [320,390,768,1200])await t.test(width+' px',async()=>{
  const page=await browser.newPage({viewport:{width,height:844},reducedMotion:'reduce'});
  try{
   await page.setContent(fixture);
   const links=page.locator('.aurora-quick a');assert.equal(await links.count(),6);
   for(let i=0;i<6;i++){const link=links.nth(i),href=await link.getAttribute('href');assert.equal(await page.locator(href).count(),1);const b=await link.boundingBox();assert(b.width>=44&&b.height>=44&&b.x>=0&&b.x+b.width<=width+1);await link.click();assert.equal(new URL(page.url()).hash,href);const target=await page.locator(href).boundingBox(),header=await page.locator('.beta-session-header').boundingBox();assert(target.y>=header.y+header.height-2,'anchor hidden beneath sticky header');}
   await page.addScriptTag({content:get('beta-monetization-placement.js')});
   await page.addScriptTag({content:get('beta-aurora-events.js')});
   await page.evaluate(async()=>{
    const event={id:'22222222-2222-4222-8222-222222222222',title:'Evento Aurora de ensaio',sponsor:'Marca teste',starts_at:'2099-01-01T19:00:00-03:00',ends_at:'2099-01-01T19:30:00-03:00'};
    const api={rpc:async name=>name==='beta_mon_placements'?{data:{ads:[],boosts:[{subject:'@criador_teste',ends_at:'2099-01-01T00:00:00Z'}]}}:name==='beta_mon_benefits'?{data:['vip_badge','live_entrance','no_ads']}:name==='beta_aurora_events'?{data:{can_manage:true,events:[],campaigns:[{id:'11111111-1111-4111-8111-111111111111',subject:'Marca teste'}],managed:[event]}}:{error:'blocked'}};
    window.auroraFixtures=[BaboBetaMonPlacement.mount(api,document),BaboBetaEvents.mount(api,document)];
    for(const m of window.auroraFixtures)await m.refresh('mock-user');
   });
   await page.locator('#mon-vip-preview').click();await page.locator('.aurora-vip-entrance').waitFor({state:'visible'});
   assert.equal(await page.locator('.aurora-vip-entrance').evaluate(e=>getComputedStyle(e).animationName),'none');
   await page.locator('#aurora-event-admin').waitFor({state:'visible'});
   assert.match(await page.locator('#aurora-event-managed').innerText(),/Patrocinado · Marca teste/);
   assert.equal(await page.locator('#aurora-event-list article').count(),0);
   assert.match(await page.locator('#mon-boosts').innerText(),/Destaque patrocinado.*Até.*Brasília/s);
   await page.addScriptTag({content:get('beta-chat.js')});
   await page.evaluate(async()=>{
    const profiles=[{user_id:'b',username:'mari',display_name:'María'},{user_id:'c',username:'luiz',display_name:'Luiz'}];
    const threads=profiles.map((p,i)=>({id:'thread'+i,requester_id:'a',recipient_id:p.user_id,state:'accepted'}));
    const api={rpc:async name=>({data:name==='beta_chat_ready'}),from:table=>({select(){return this;},order(){return this;},limit:async()=>({data:threads}),in:async()=>({data:profiles})})};
    window.auroraChat=BaboBetaChat.mount(api,document);await window.auroraChat.refresh('a');
   });
   await page.locator('#chat-filter').fill('@mari');assert.equal(await page.locator('.chat-contact:visible').count(),1);assert.match(await page.locator('.chat-contact:visible').innerText(),/María/);
   const searchBounds=await page.locator('#chat-filter').boundingBox();assert(searchBounds.height>=44&&searchBounds.x>=0&&searchBounds.x+searchBounds.width<=width+1);
   await page.evaluate(()=>{const lab=document.querySelector('#lab-effect');for(const tier of ['essential','imperial','supreme']){const e=document.createElement('span');e.className='lab-celebration lab-tier-'+tier;e.textContent='Presente simulado';lab.append(e);}});
   assert.deepEqual(await page.locator('.lab-celebration').evaluateAll(els=>els.map(e=>getComputedStyle(e).animationName)),['none','none','none']);
   await page.emulateMedia({reducedMotion:'no-preference'});
   const motions=await page.locator('.lab-celebration').evaluateAll(els=>els.map(e=>getComputedStyle(e).animationName));
   assert.deepEqual(motions,['aurora-gift-enter','aurora-gift-imperial','aurora-gift-supreme']);
   await page.emulateMedia({reducedMotion:'reduce'});
   await page.evaluate(()=>window.auroraChat.reset());assert.equal(await page.locator('#chat-filter').inputValue(),'');
   const after=await page.evaluate(()=>({width:innerWidth,body:document.documentElement.scrollWidth}));
   assert(after.body<=after.width,'unexpected horizontal overflow');
   if(process.env.AURORA_SCREENSHOT_DIR&&width===390){
    await page.locator('.aurora-quick').screenshot({path:path.join(process.env.AURORA_SCREENSHOT_DIR,'aurora-atalhos.png')});
    await page.locator('.aurora-vip-tools').screenshot({path:path.join(process.env.AURORA_SCREENSHOT_DIR,'aurora-diamond.png')});
    await page.locator('#aurora-event-section').screenshot({path:path.join(process.env.AURORA_SCREENSHOT_DIR,'aurora-events.png')});
   }
   await page.evaluate(()=>window.auroraFixtures.forEach(m=>m.reset()));assert.equal(await page.locator('#mon-vip-preview').isVisible(),false);assert.equal(await page.locator('#aurora-event-section').isVisible(),false);
  }finally{await page.close();}
 });
 }finally{await browser.close();}
});
