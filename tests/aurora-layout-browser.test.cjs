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
   for(let i=0;i<6;i++){const link=links.nth(i),href=await link.getAttribute('href');assert.equal(await page.locator(href).count(),1);const b=await link.boundingBox();assert(b.width>=44&&b.height>=44&&b.x>=0&&b.x+b.width<=width+1);await link.click();assert.equal(new URL(page.url()).hash,href);}
   await page.addScriptTag({content:get('beta-monetization-placement.js')});
   await page.addScriptTag({content:get('beta-aurora-events.js')});
   await page.evaluate(async()=>{
    const event={id:'22222222-2222-4222-8222-222222222222',title:'Evento Aurora de ensaio',sponsor:'Marca teste',starts_at:'2099-01-01T19:00:00-03:00',ends_at:'2099-01-01T19:30:00-03:00'};
    const api={rpc:async name=>name==='beta_mon_placements'?{data:{ads:[],boosts:[]}}:name==='beta_mon_benefits'?{data:['vip_badge','live_entrance','no_ads']}:name==='beta_aurora_events'?{data:{can_manage:true,events:[],campaigns:[{id:'11111111-1111-4111-8111-111111111111',subject:'Marca teste'}],managed:[event]}}:{error:'blocked'}};
    window.auroraFixtures=[BaboBetaMonPlacement.mount(api,document),BaboBetaEvents.mount(api,document)];
    for(const m of window.auroraFixtures)await m.refresh('mock-user');
   });
   await page.locator('#mon-vip-preview').click();await page.locator('.aurora-vip-entrance').waitFor({state:'visible'});
   assert.equal(await page.locator('.aurora-vip-entrance').evaluate(e=>getComputedStyle(e).animationName),'none');
   await page.locator('#aurora-event-admin').waitFor({state:'visible'});
   assert.match(await page.locator('#aurora-event-managed').innerText(),/Patrocinado · Marca teste/);
   assert.equal(await page.locator('#aurora-event-list article').count(),0);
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
