const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync, mkdtempSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createServer } = require('node:http');
const { execFile, spawnSync } = require('node:child_process');
const { promisify } = require('node:util');
const { rm } = require('node:fs/promises');
const exec = promisify(execFile);
const browser = process.env.CHROMIUM_BIN || '/usr/bin/chromium';
const usePlaywright = process.env.AURORA_PLAYWRIGHT === '1';
let playwright;
if (usePlaywright) playwright = require('playwright');
const browserReady = existsSync(browser) && spawnSync(browser, ['--version'], { timeout: 5000 }).status === 0;
const root = join(__dirname, '..', 'beta-public');
const client = `
const mode = new URLSearchParams(location.search).get('mode');
const calls = [];
const plans=[
 ['ads-week','ads','Divulgação semanal',9990,7,['Identificação Patrocinado']],
 ['ads-month','ads','Patrocínio mensal',39990,30,[]],
 ['ads-premium','ads','Patrocínio premium',79990,30,[]],
 ['ads-official','ads','Patrocinador oficial',149990,30,[]],
 ['boost-24h','boost','Boost 24 horas',990,1,[]],
 ['boost-3d','boost','Boost 3 dias',2490,3,[]],
 ['boost-7d','boost','Boost 7 dias',4990,7,[]],
 ['boost-30d','boost','Boost 30 dias',14990,30,[]],
 ['vip-gold','vip','VIP Gold',1990,30,['Sem anúncios']],
 ['vip-diamond','vip','VIP Diamond',3990,30,['Benefícios Gold','Presentes exclusivos para compra']]
].map(([code,kind,label,cents,duration_days,benefits])=>({code,kind,label,cents,duration_days,benefits,enabled:!mode.startsWith('closed')}));
const retryMode=mode==='retry';
const orders=retryMode?JSON.parse(sessionStorage.getItem('qa-mon-orders')||'[]'):mode==='remote-duplicate'?[{id:'20000000-0000-4000-8000-000000000001',code:'ads-week',kind:'ads',cents:9990,subject:'Marca Aurora',status:'pending_payment'}]:[];
const attempts=retryMode?JSON.parse(sessionStorage.getItem('qa-mon-attempts')||'[]'):[];
let authListener;
window.fixture = { mode, calls, orders, signout:()=>authListener('SIGNED_OUT',null) };
window.confirm = () => true;
window.supabase={createClient(url,key,config){
 window.fixture.config=config;
 return {
 auth:{ onAuthStateChange: cb=>{authListener=cb;}, getUser:async()=>({data:{user:mode==='guest'?null:{id:'tester'}}}) },
 rpc:async (name, data)=>{
  calls.push([name,data]);
  if(name==='beta_mon_catalog') return {data:plans};
  if(name==='beta_mon_orders') {
    if(mode==='closed') return {error:{code:'42501'}};
    if(mode==='closed-network') return {error:{code:'503'}};
    return {data:orders.slice()};
  }
  if(name==='beta_mon_admin_overview') return mode==='admin'?{data:{orders:orders.slice(),totals:{vip:{paid_cents:1990}}}}:{error:{message:'denied'}};
  if(name==='beta_mon_create') {
    if(mode==='denied'&&data.p_code.startsWith('boost'))return {error:{code:'42501'}};
    if(mode==='remote-duplicate'&&data.p_code==='ads-week'&&data.p_subject==='Marca Aurora'){
      const n=Number(sessionStorage.getItem('qa-duplicate-attempts')||0)+1;
      sessionStorage.setItem('qa-duplicate-attempts',String(n));
      return {error:{code:n===1?'503':'BM001'}};
    }
    const p=plans.find(x=>x.code===data.p_code);
    if(retryMode){
      attempts.push(data);
      sessionStorage.setItem('qa-mon-attempts',JSON.stringify(attempts));
      let order=orders.find(o=>o.id===data.p_request_id);
      if(!order){
        order={id:data.p_request_id,code:p.code,kind:p.kind,cents:p.cents,subject:data.p_subject,status:'pending_payment'};
        orders.push(order);sessionStorage.setItem('qa-mon-orders',JSON.stringify(orders));
      }
      if(attempts.length===1)return {error:{code:'503',message:'response interrupted after commit'}};
      return {data:order};
    }
    orders.push({id:data.p_request_id,code:p.code,kind:p.kind,cents:p.cents,subject:data.p_subject ? '<img src=x>' + data.p_subject : null,status:'pending_payment'});
    return {data:orders.at(-1)};
  }
  if(name==='beta_mon_admin_decide') {
    const o=orders.find(x=>x.id===data.p_order);
    o.status=data.p_action==='approve_campaign'?'active':'revoked';
    return {data:o};
  }
  throw Error(name);
 }, functions:{invoke:async(name,{body})=>{
   calls.push([name,body]);
   const order=orders.find(o=>o.id===body.order_id);
   order.status=order.kind==='ads'?'pending_review':'active';
   return {data:{simulated:true,order}};
 }}
 };
}};
`;
const harness = `
const f=window.fixture;
const assert=(ok,label)=>{if(!ok) throw Error(label);};
const $=id=>document.getElementById(id);
const wait=()=>new Promise(resolve=>setTimeout(resolve,30));
const submit=async(code,subject)=>{
 document.querySelector('[data-code="'+code+'"] button').click();
 if(subject) $('mon-subject').value=subject;
 $('mon-purchase-form').elements.consent.checked=true;
 $('mon-purchase-form').requestSubmit();
 await wait();
};
const adminAction=async name=>{
 [...$('mon-admin-orders').querySelectorAll('button')].find(b=>b.textContent===name).click();
 await wait();
};
async function scenario(){
 try {
  await wait();
  assert(f.config.auth.storageKey==='69babo-beta-auth-secondary','sessao 2');
  assert($('mon-home').getAttribute('href').endsWith('sessao=2'),'back to same slot');
  if(f.mode==='guest'){
    assert(!$('mon-signin').hidden && $('mon-content').hidden && !f.calls.length,'guest gate');
  }else{
    assert(!$('mon-content').hidden && document.querySelectorAll('.mon-plan').length===10,'catalog');
    assert(document.documentElement.scrollWidth<=innerWidth,'responsive width');
    if(f.mode.startsWith('closed')){
      assert([...document.querySelectorAll('.mon-plan button')].every(b=>b.disabled && b.getAttribute('aria-label').includes('Indisponível no Beta')),'disabled plans labeled accurately');
      assert($('mon-admin').hidden,'admin withheld');
      if(f.mode==='closed') assert($('mon-history-status').textContent.includes('enquanto a monetização estiver desativada'),'closed gate explained');
      else if(f.mode==='closed-network') assert($('mon-history-status').textContent.includes('Não foi possível atualizar'),'network error preserved');
      else assert(!$('mon-history-status').textContent,'valid history stays available');
      $('mon-refresh').click();
      await wait();
      if(f.mode==='closed') assert($('mon-history-status').textContent.includes('enquanto a monetização estiver desativada'),'refresh explains closed gate');
    }else if(f.mode==='admin'){
      assert(!$('mon-admin').hidden,'admin shown');
      await submit('ads-week','Campanha fictícia');
      assert(!$('mon-admin-orders').querySelector('img'),'campaign rendered as text');
      await adminAction('Simular confirmação do Pix');
      assert(f.orders[0].status==='pending_review','paid Ads enters review');
      await adminAction('Aprovar campanha');
      assert(f.orders[0].status==='active','approval shown');
      await adminAction('Revogar benefício');
      assert(f.orders[0].status==='revoked','revoke shown');
      await submit('vip-gold');
      await adminAction('Simular confirmação do Pix');
      assert(f.orders[1].status==='active','simulated VIP activation');
      await submit('ads-month','Campanha cancelada');
      await adminAction('Cancelar pedido simulado');
      assert(f.orders[2].status==='revoked','unpaid cancellation recorded');
      assert(f.calls.some(c=>c[0]==='beta_mon_admin_decide'&&c[1].p_action==='cancel_pending'),'specific unpaid action rather than revoke');
    }else{
      assert($('mon-admin').hidden,'admin denial');
      await submit('boost-24h');
      assert(f.orders[0].subject===null && f.orders[0].status==='pending_payment','boost pending without client confirmation');
      assert($('mon-orders').textContent.includes('Aguardando Pix simulado'),'own order renders');
    }
    f.signout();
    assert($('mon-content').hidden && $('mon-admin').hidden && !$('mon-orders').childElementCount,'signout clears data');
  }
  document.body.dataset.fixture='PASS';
 }catch(e){document.body.dataset.fixture='FAIL '+e.message;}
}
if(document.readyState==='complete') scenario(); else window.addEventListener('load',scenario,{once:true});
`;
test('isolated Beta UI in headless Chromium: guest, member, and AAL2 admin fixture', { skip: !browserReady }, async (t) => {
  const rawHtml = readFileSync(join(root,'monetizacao.html'),'utf8');
  const html = rawHtml.replace('</body>','<script src="/fixture.js" defer></script></body>');
  const mime = { js:'text/javascript', css:'text/css', html:'text/html', png:'image/png' };
  const server = createServer((req,res)=>{
    const url = new URL(req.url,'http://localhost');
    const path = url.pathname;
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'");
    if(path==='/monetizacao'){
      res.setHeader('Content-Type','text/html'); return res.end(url.searchParams.has('visual') ? rawHtml : html);
    }
    if(path==='/supabase.js' || path==='/fixture.js'){
      res.setHeader('Content-Type','text/javascript'); return res.end(path==='/supabase.js'?client:harness);
    }
    if (!/^\/[a-z0-9.-]+\.(js|css|png)$/.test(path)) {res.statusCode=404;return res.end();}
    try{
      res.setHeader('Content-Type',mime[path.split('.').pop()]);
      res.end(readFileSync(join(root,path.slice(1))));
    } catch {res.statusCode=404;res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let pwBrowser;
  try {
    if (usePlaywright) pwBrowser = await playwright.chromium.launch({ executablePath:browser,headless:true,args:['--no-sandbox','--disable-gpu','--no-first-run'] });
    for(const mode of ['guest','member','admin','closed','closed-network','closed-history']){
      await t.test(mode,async()=>{
        if (pwBrowser) {
          const page = await pwBrowser.newPage({viewport:{width:360,height:760}});
          try {
            await page.goto(`http://127.0.0.1:${server.address().port}/monetizacao?mode=${mode}&sessao=2`);
            await page.waitForFunction(()=>!!document.body.dataset.fixture,null,{timeout:5000});
            assert.equal(await page.locator('body').getAttribute('data-fixture'),'PASS');
          } finally { await page.close(); }
          return;
        }
        const profile=mkdtempSync(join(tmpdir(),'babo-mon-ui-'));
        try{
          const { stdout } = await exec(browser,['--no-sandbox','--headless','--disable-gpu','--no-first-run','--disable-background-networking','--window-size=360,760','--virtual-time-budget=4000','--dump-dom','--user-data-dir='+profile,`http://127.0.0.1:${server.address().port}/monetizacao?mode=${mode}&sessao=2`],{timeout:20000,maxBuffer:2000000});
          assert.equal(stdout.match(/data-fixture="([^"]+)"/)?.[1], 'PASS');
        } finally { await rm(profile,{recursive:true,force:true}); }
      });
    }
    if (pwBrowser) for (const width of [320,390,768,1200]) await t.test('layout '+width+'px',async()=>{
      const page=await pwBrowser.newPage({viewport:{width,height:844}});
      try {
        await page.goto(`http://127.0.0.1:${server.address().port}/monetizacao?mode=member&sessao=2&visual=1`);
        await page.locator('.mon-plan').last().waitFor({state:'visible'});
        const layout=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,count:document.querySelectorAll('.mon-plan').length,gold:getComputedStyle(document.querySelector('[data-code="vip-gold"]')).backgroundImage,diamond:getComputedStyle(document.querySelector('[data-code="vip-diamond"]')).backgroundImage,buttons:[...document.querySelectorAll('.mon-plan button')].every(b=>b.getBoundingClientRect().height>=44)}));
        assert.equal(layout.count,10);assert(layout.scroll<=layout.width);assert.notEqual(layout.gold,layout.diamond);assert(layout.buttons);
      } finally { await page.close(); }
    });
    if(pwBrowser) {
      const url=mode=>`http://127.0.0.1:${server.address().port}/monetizacao?mode=${mode}&sessao=2&visual=1`;
      const submit=async(page,code,subject)=>{
        await page.locator('[data-code="'+code+'"] button').click();
        if(subject)await page.locator('#mon-subject').fill(subject);
        await page.locator('[name="consent"]').check();
        await page.locator('#mon-submit').click();
      };
      await t.test('lost Ads response: reload, exact subject and UUID, no automatic replay or other order',async()=>{
        const page=await pwBrowser.newPage({viewport:{width:390,height:844}});
        try{
          await page.goto(url('retry'));
          await page.locator('.mon-plan').last().waitFor({state:'visible'});
          await submit(page,'ads-week','Marca Aurora');
          await page.getByText('Pedido não confirmado.',{exact:false}).waitFor();
          const readAttempts=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('qa-mon-attempts')||'[]'));
          const readOrders=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('qa-mon-orders')||'[]'));
          assert.equal((await readOrders()).length,1);
          const original=(await readAttempts())[0];
          await page.reload();
          await page.getByRole('button',{name:'Retomar Divulgação semanal'}).waitFor();
          assert.equal((await readAttempts()).length,1);
          assert.equal(await page.locator('[data-code="vip-diamond"] button').isDisabled(),true);
          await page.getByRole('button',{name:'Retomar Divulgação semanal'}).click();
          assert.equal(await page.locator('#mon-subject').inputValue(),'Marca Aurora');
          assert.equal(await page.locator('#mon-subject').evaluate(e=>e.readOnly),true);
          assert.equal(await page.locator('[name="consent"]').isChecked(),false);
          await page.locator('[name="consent"]').check();
          await page.locator('#mon-submit').click();
          await page.getByText('Pedido confirmado.',{exact:false}).waitFor();
          const after=await readAttempts();
          assert.equal(after.length,2);assert.deepEqual(after[1],original);
          assert.equal((await readOrders()).length,1);
          await page.locator('[data-code="vip-diamond"] button:not([disabled])').waitFor();
          await submit(page,'vip-diamond');
          await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('qa-mon-orders')||'[]').length===2);
          assert.notEqual((await readAttempts())[2].p_request_id,original.p_request_id);
        }finally{await page.close();}
      });
      await t.test('a first atomic SQL rejection allows another simulated plan, without retaining a false pending order',async()=>{
        const page=await pwBrowser.newPage();
        try{
          await page.goto(url('denied'));
          await page.locator('.mon-plan').last().waitFor();
          await submit(page,'boost-24h');
          await page.getByText('Para usar o Boost, entre com um perfil de criador verificado no Beta.',{exact:true}).waitFor();
          assert.equal(await page.locator('[data-code="vip-gold"] button').isDisabled(),false);
          await submit(page,'vip-gold');
          await page.getByText('Pedido confirmado.',{exact:false}).waitFor();
          assert.equal(await page.evaluate(()=>window.fixture.orders.length),1);
        }finally{await page.close();}
      });
      await t.test('other device order: timeout, explicit retry, server duplicate rejection and history reconciliation',async()=>{
        const page=await pwBrowser.newPage();
        try{
          await page.goto(url('remote-duplicate'));
          await page.locator('#mon-orders').getByText('Marca Aurora').waitFor();
          await submit(page,'ads-week','Marca Aurora');
          await page.getByText('Pedido não confirmado.',{exact:false}).waitFor();
          await page.reload();
          await page.getByRole('button',{name:'Retomar Divulgação semanal'}).waitFor();
          assert.equal(await page.evaluate(()=>Number(sessionStorage.getItem('qa-duplicate-attempts'))),1);
          await page.getByRole('button',{name:'Retomar Divulgação semanal'}).click();
          await page.locator('[name="consent"]').check();
          await page.locator('#mon-submit').click();
          await page.getByText('Já existe um pedido pendente desta modalidade ou campanha.',{exact:false}).waitFor();
          assert.equal(await page.evaluate(()=>window.fixture.orders.length),1);
          assert.equal(await page.evaluate(()=>sessionStorage.getItem('69babo-beta-mon-pending:v1:tester')),null);
          assert.equal(await page.locator('#mon-checkout').isHidden(),true);
          assert.equal(await page.locator('[data-code="vip-gold"] button').isDisabled(),false);
        }finally{await page.close();}
      });
      await t.test('storage blocked before dispatch creates no simulated request',async()=>{
        const page=await pwBrowser.newPage();
        try{
          await page.addInitScript(()=>{
            const original=Storage.prototype.setItem;
            Storage.prototype.setItem=function(k,v){
              if(k.startsWith('69babo-beta-mon-pending:'))throw Error('storage blocked');
              return original.call(this,k,v);
            };
          });
          await page.goto(url('member'));
          await page.locator('.mon-plan').last().waitFor();
          await submit(page,'vip-gold');
          await page.getByText('Não foi possível guardar a tentativa. Nenhum novo pedido foi enviado.',{exact:true}).waitFor();
          assert.equal(await page.evaluate(()=>window.fixture.calls.filter(c=>c[0]==='beta_mon_create').length),0);
        }finally{await page.close();}
      });
      await t.test('changed catalog price cannot silently turn an old attempt into a new order',async()=>{
        const page=await pwBrowser.newPage();
        try{
          await page.addInitScript(()=>sessionStorage.setItem('69babo-beta-mon-pending:v1:tester',
            JSON.stringify({id:'10000000-0000-4000-8000-000000000001',code:'vip-gold',cents:1991,subject:null})));
          await page.goto(url('member'));
          await page.getByText('A tentativa anterior está preservada.',{exact:false}).waitFor();
          assert.ok(await page.locator('.mon-plan button').evaluateAll(buttons=>buttons.every(b=>b.disabled)));
          assert.equal(await page.evaluate(()=>window.fixture.calls.filter(c=>c[0]==='beta_mon_create').length),0);
        }finally{await page.close();}
      });
    }
  } finally { if(pwBrowser) await pwBrowser.close(); await new Promise(resolve=>server.close(resolve)); }
});
