// Actual local Chromium WebRTC loopback between two isolated browser contexts.
// Synthetic canvas/oscillator; no camera, microphone, external STUN/TURN, SFU,
// user data, provider credentials, or production access. CI requires this script.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const browser=process.env.BABO_CHROME_PATH;
if(!browser)throw Error('BABO_CHROME_PATH must point to Chromium or Chrome in the disposable test environment.');
const dir=await mkdtemp(join(tmpdir(),'babo-rtc-'));
const page=await readFile(new URL('./fixtures/live-webrtc-rehearsal.html',import.meta.url));
const module=await readFile(new URL('../live-transport.mjs',import.meta.url));
const server=createServer((req,res)=>{
 if(req.url==='/publisher'||req.url==='/viewer'){res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});res.end(page);}
 else if(req.url==='/live-transport.mjs'){res.writeHead(200,{'content-type':'text/javascript','cache-control':'no-store'});res.end(module);}
 else {res.writeHead(404);res.end();}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
let chrome,ws,serial=0;const pending=new Map();
async function command(method,params={},sessionId){
 const id=++serial;
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},20000);
  pending.set(id,{resolve:r=>{clearTimeout(timer);resolve(r)},reject:e=>{clearTimeout(timer);reject(e)}});
  ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));
 });
}
async function evaluate(s,expression){
 const r=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},s);
 if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
 return r.result?.value;
}
async function until(probe,check,timeout=15000){
 const start=Date.now();while(Date.now()-start<timeout){const value=await probe();if(check(value))return value;await wait(150);}
 throw Error('Browser rehearsal condition timed out');
}
async function openTab(url){
 const {browserContextId}=await command('Target.createBrowserContext');
 const {targetId}=await command('Target.createTarget',{url:'about:blank',browserContextId});
 const {sessionId}=await command('Target.attachToTarget',{targetId,flatten:true});
 await command('Page.enable',{},sessionId);
 await command('Page.navigate',{url},sessionId);
 await until(()=>evaluate(sessionId,'typeof window.rehearsal !== "undefined"'),Boolean);
 return sessionId;
}
try{
 chrome=spawn(browser,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--mute-audio','--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding','--no-first-run','--no-default-browser-check','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{stdio:['ignore','ignore','pipe'],detached:true});
 let failed=null;chrome.on('error',e=>{failed=e});chrome.on('exit',code=>{failed=Error('Chrome exited: '+code)});
 let stderr='';chrome.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-3000)});
 const address=await until(async()=>{if(failed)throw Error(String(failed)+' '+stderr);try{return await readFile(join(dir,'DevToolsActivePort'),'utf8');}catch{return null;}},Boolean);
 const [port,path]=address.trim().split('\n');assert.match(port,/^\d+$/);assert.match(path,/^\/devtools\/browser\//);
 ws=new WebSocket('ws://127.0.0.1:'+port+path);
 await once(ws,'open');
 ws.addEventListener('message',e=>{try{const msg=JSON.parse(e.data),p=pending.get(msg.id);if(!p)return;pending.delete(msg.id);msg.error?p.reject(Error(msg.error.message)):p.resolve(msg.result);}catch{}});
 const base='http://127.0.0.1:'+server.address().port;
 const host=await openTab(base+'/publisher'),viewer=await openTab(base+'/viewer');
 const offer=await evaluate(host,'window.rehearsal.publisher()');assert.equal(offer.type,'offer');
 const answer=await evaluate(viewer,'window.rehearsal.viewer('+JSON.stringify(offer)+')');assert.equal(answer.type,'answer');
 await evaluate(host,'window.rehearsal.finishOffer('+JSON.stringify(answer)+')');
 const first=await until(()=>evaluate(viewer,'window.rehearsal.stats()'),s=>s.state==='connected'&&s.receivedAudio>0&&s.receivedVideo>0&&s.frames>0);
 assert.deepEqual(first.remoteTracks,['audio','video']);
 const next=await until(()=>evaluate(viewer,'window.rehearsal.stats()'),s=>s.receivedAudio>first.receivedAudio&&s.receivedVideo>first.receivedVideo&&s.frames>first.frames);
 const sent=await evaluate(host,'window.rehearsal.stats()');assert.ok(sent.sentAudio>0&&sent.sentVideo>0);
 console.log('PASS real browser media: audio and video byte counters and decoded frames increased in isolated viewer context');
 console.log(JSON.stringify({audioBytes:next.receivedAudio,videoBytes:next.receivedVideo,decodedFrames:next.frames}));
 assert.equal(await evaluate(host,'window.rehearsal.expire("publisher")'),true);
 assert.equal(await evaluate(viewer,'window.rehearsal.expire("viewer")'),true);
 for(const s of [host,viewer]){
  const closed=await until(()=>evaluate(s,'window.rehearsal.closed()'),s=>s.state==='closed'&&s.tracksEnded===true,5000);
  assert.equal(closed.tracksEnded,true);
 }
 console.log('PASS browser lease expiration closed both peer connections and stopped synthetic media tracks');
}catch(e){console.error(e.message);process.exitCode=1;}
finally{
 // Ask Chrome to exit cleanly before deleting its disposable profile.
 if(ws?.readyState===WebSocket.OPEN){try{ws.send(JSON.stringify({id:++serial,method:'Browser.close'}));}catch{}}
 if(chrome?.pid&&chrome.exitCode===null){
  await Promise.race([once(chrome,'exit'),wait(3000)]);
  if(chrome.exitCode===null){try{process.kill(-chrome.pid,'SIGTERM');}catch{}await Promise.race([once(chrome,'exit'),wait(2000)]);}
  if(chrome.exitCode===null){try{process.kill(-chrome.pid,'SIGKILL');}catch{}await Promise.race([once(chrome,'exit'),wait(2000)]);}
 }
 try{ws?.close();}catch{}
 await new Promise(r=>server.close(r));
 // Renderer subprocesses can finish flushing the profile just after the parent exits.
 // Retry ENOTEMPTY/EBUSY rather than masking a cleanup failure.
 await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200});
 console.log('PASS disposable browser profile removed');
}
