// Optional integration test: local Chromium + Playwright already installed.
// No external site, user account, STUN server, real sensors, or real wallet.
'use strict';
const fs=require('node:fs'),http=require('node:http'),assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright');
const html=fs.readFileSync(path.join(__dirname,'../beta-public/index.html'),'utf8');
const section=html.slice(html.indexOf('<section id="rtc-panel"'),html.indexOf('<section id="call-lab-panel"'));
const js=fs.readFileSync(path.join(__dirname,'../beta-public/beta-rtc.js'),'utf8');
let call=null;
const view=actor=>{
 if(!call)return {call:null};
 const initiator=actor==='a';const remoteSide=initiator?'b':'a';
 return {call:{id:'loop',state:call.state,is_caller:initiator,my_ready:call.ready[actor],peer_ready:call.ready[remoteSide],offer_sent:call.offerSent,answer_sent:call.answerSent,ack:call.ack,my_connected:call.connected[actor],peer_connected:call.connected[remoteSide],remote_sdp:initiator?call.answer:call.offer}};
};
function action(actor,n,args){
 if(n==='beta_rtc_ready')return {data:true};
 const a=args.p_action;
 if(a==='request')call={state:'pending',ready:{a:false,b:false},offerSent:false,answerSent:false,ack:false,connected:{a:false,b:false},offer:null,answer:null};
 if(a==='accept')call.state='accepted';
 if(a==='ready')call.ready[actor]=true;
 if(a==='offer'){call.offerSent=true;call.offer=args.p_sdp;}
 if(a==='answer'){call.answerSent=true;call.answer=args.p_sdp;call.offer=null;}
 if(a==='ack'){call.ack=true;call.answer=null;}
 if(a==='connected')call.connected[actor]=true;
 if(a==='end'){call.state='ended';call.offer=null;call.answer=null;}
 return {data:view(actor)};
}
(async()=>{
 const server=http.createServer((req,res)=>{res.setHeader('Permissions-Policy','camera=(self), microphone=(self), geolocation=(), payment=()');res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html><body>'+section+'</body></html>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),headless:true,args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
  const create=async actor=>{
   const context=await browser.newContext({permissions:['camera','microphone']});
   const page=await context.newPage();await page.exposeFunction('mockRpc',(n,args)=>action(actor,n,args));await page.goto('http://127.0.0.1:'+server.address().port);await page.addScriptTag({content:js});
   await page.evaluate(async()=>{window.rtcLab=window.BaboBetaRTC.mount({rpc:(n,args)=>window.mockRpc(n,args)},document,{makePeer:()=>new RTCPeerConnection({iceServers:[],bundlePolicy:'max-bundle'})});await window.rtcLab.load('test-thread');});
   return page;
  };
  const a=await create('a'),b=await create('b');
  await a.locator('#rtc-consent').check();await a.locator('#rtc-request').click();await b.locator('#rtc-refresh').click();await b.locator('#rtc-consent').check();await b.locator('#rtc-accept').click();await a.locator('#rtc-refresh').click();
  await Promise.all([a.locator('#rtc-sample').click(),b.locator('#rtc-camera').click()]);
  await Promise.all([a.waitForFunction(()=>document.querySelector('#rtc-status').textContent.includes('Transmissão confirmada'),{},{timeout:40000}),b.waitForFunction(()=>document.querySelector('#rtc-status').textContent.includes('Transmissão confirmada'),{},{timeout:40000})]);
  assert.equal(call.connected.a,true);assert.equal(call.connected.b,true);
  assert.equal(call.offer,null);assert.equal(call.answer,null);
  for(const page of [a,b]){const n=await page.locator('#rtc-remote').evaluate(el=>({video:el.srcObject?.getVideoTracks().length,audio:el.srcObject?.getAudioTracks().length,width:el.videoWidth}));assert.equal(n.video,1);assert.equal(n.audio,1);assert.ok(n.width>0);}
  const tracks=await a.locator('#rtc-local').evaluate(el=>el.srcObject.getTracks().length);assert.equal(tracks,2);
  await a.locator('#rtc-end').click();await b.locator('#rtc-refresh').click();
  await Promise.all([a.waitForFunction(()=>document.querySelector('#rtc-local').srcObject===null),b.waitForFunction(()=>document.querySelector('#rtc-local').srcObject===null)]);
  assert.equal(call.state,'ended');console.log('PASS: actual two local WebRTC peers, synthetic stream + Chromium fake camera/microphone, inbound RTP audio and video both ways, remote video decoded, SDP cleared, tracks released at hangup.');
 }finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
