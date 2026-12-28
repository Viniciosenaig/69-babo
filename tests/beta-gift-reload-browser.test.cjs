'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../beta-public/beta-live-gifts.js'),'utf8');
const enabled=process.env.AURORA_PLAYWRIGHT==='1';
test('Chromium reload preserves uncertain gift receipt without resending until explicitly retried',{skip:!enabled},async t=>{
 const {chromium}=require('playwright');
 const room='10000000-0000-4000-8000-000000000001';
 const guest='10000000-0000-4000-8000-000000000002';
 let interrupted=true;
 const events=[],sends=[];
 const gifts={7:30,10:100,17:400,18:500};
 const html='<!doctype html><meta charset="utf-8"><title>Gift laboratory fixture</title>'+
  '<div id="lab-status" role="status"></div><section id="lab-workspace"><form id="lab-create"><input id="lab-peer"></form>'+
  '<button id="lab-refresh">Atualizar</button><div id="lab-rooms"></div><section id="lab-detail">'+
  '<div id="lab-room-name"></div><div id="lab-events"></div><div id="lab-gifts"></div><div id="lab-actions"></div>'+
  '<div id="lab-effect"></div><div id="lab-summary"></div><button id="lab-back">Voltar</button></section></section>'+
  '<script src="/lab.js"></script><script>const api={rpc:async(name,args)=>{const res=await fetch("/fixture",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(args)});return res.json();}};'+
  'window.BaboBetaLiveLab.mount(api,document,window).refresh('+JSON.stringify(guest)+');</script>';
 const server=http.createServer(async(req,res)=>{
  if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(html);}
  if(req.url==='/lab.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});return res.end(source);}
  if(req.url!=='/fixture'||req.method!=='POST'){res.writeHead(404);return res.end();}
  try{
   let body='';for await(const chunk of req)body+=chunk;
   const a=JSON.parse(body);let answer;
   if(a.p_action==='ready')answer={data:{ready:true}};
   else if(a.p_action==='list')answer={data:{rooms:[{id:room,role:'guest',state:'open',peer:'criador_teste'}]}};
   else if(a.p_action==='details'&&a.p_room===room)answer={data:{room_id:room,role:'guest',state:'open',events}};
   else if(a.p_action==='send'&&a.p_room===room&&gifts[a.p_gift]){
    sends.push(a);const existing=events.find(e=>e.operation===a.p_operation);
    if(!existing)events.push({id:events.length+1,operation:a.p_operation,gift_id:a.p_gift,coins:gifts[a.p_gift]});
    if(interrupted){interrupted=false;answer={error:{message:'fixture response interrupted'}};}
    else answer={data:{accepted:true,duplicate:!!existing}};
   }else answer={error:{code:'42501'}};
   res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(answer));
  }catch{res.writeHead(500);res.end();}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 t.after(()=>new Promise(resolve=>{server.closeAllConnections?.();server.close(resolve);}));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,headless:true,args:['--no-sandbox']});
 t.after(()=>browser.close());
 const page=await browser.newPage();
 const origin='http://127.0.0.1:'+server.address().port;
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await page.goto(origin);
 const enterRoom=async()=>page.getByRole('button',{name:/@criador_teste/}).click();
 await enterRoom();await page.getByRole('button',{name:/Diamante/}).click();
 const repeat=page.getByRole('button',{name:/Repetir Diamante/});
 await repeat.waitFor();assert.equal(sends.length,1);assert.equal(events.length,1);
 const first=sends[0].p_operation;
 await page.reload();await enterRoom();await repeat.waitFor();
 assert.equal(sends.length,1,'no automatic retry across reload');
 assert.equal(await page.getByRole('button',{name:/Estrela/}).isDisabled(),true);
 await repeat.click();
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('#lab-gifts button')).some(b=>b.textContent.includes('Estrela')&&!b.disabled));
 assert.equal(sends.length,2);assert.equal(sends[1].p_operation,first);assert.equal(events.length,1);
 assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('69babo-beta-gift-pending:')).length),0);
 await page.getByRole('button',{name:/Estrela/}).click();
 await page.waitForFunction(()=>document.getElementById('lab-events').textContent.includes('Estrela'));
 assert.equal(sends.length,3);assert.notEqual(sends[2].p_operation,first);assert.equal(events.length,2);
});
