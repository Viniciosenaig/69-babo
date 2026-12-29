'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMedia}=require('../beta-public/beta-chat-media.js');
class El{
 constructor(tag){this.tag=tag;this.children=[];this.events={};this.files=[];this.value='';this.textContent='';}
 set value(v){this._value=v;if(v==='')this.files=[];}
 get value(){return this._value;}
 addEventListener(n,fn){this.events[n]=fn;}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=children;}
 fire(n){return this.events[n]?.({preventDefault(){}});}
}
const locked={id:'a1',message_id:'m1',kind:'video',gift_id:10,gift_coins:100,unlocked:false,path:null,is_mine:false};
const unlocked={...locked,unlocked:true,path:'sender/a1'};
function setup(opts={}){
 const elements=new Map(),doc={getElementById(id){if(!elements.has(id))elements.set(id,new El(id));return elements.get(id);},createElement(tag){return new El(tag);}};
 const calls=[],revoked=[];let refreshes=0;
 const response=(data)=>({data,error:null});
 const api={rpc:async(n,args)=>{calls.push([n,args]);const key=n.replace('beta_chat_media_','');
  if(opts.rpc?.[key])return opts.rpc[key](args);
  return response({ready:true,list:opts.items||[locked],balance:{test_coins:1500,earned_test_coins:0},prepare:{id:'a1',path:'sender/a1'},finish:'m1',unlock:{unlocked:true}}[key]);
 },storage:{from(bucket){assert.equal(bucket,'beta-chat-media');return {
  upload:async(...args)=>{calls.push(['upload',...args]);return opts.upload?opts.upload(...args):response({path:args[0]});},
  download:async(...args)=>{calls.push(['download',...args]);return response({file:true});},
  remove:async(...args)=>{calls.push(['remove',...args]);return response([]);}
 };}}};
 const media=createMedia(api,doc,{createObjectURL:()=> 'blob:fake',revokeObjectURL:u=>revoked.push(u)});
 const $=id=>doc.getElementById('chat-media-'+id);
 const open=()=>media.load('thread',async()=>{refreshes++;});
 return {media,$,calls,revoked,open,refreshes:()=>refreshes,response,bubble:()=>new El('article')};
}
test('closed gate keeps upload hidden and requests no media or balance',async()=>{
 const f=setup({rpc:{ready:async()=>({data:false})}});assert.equal((await f.open()).size,0);assert.equal(f.$('form').hidden,true);
 assert.deepEqual(f.calls.map(c=>c[0]),['beta_chat_media_ready']);
});
test('locked video has no download until explicit gift unlock',async()=>{
 const f=setup();const items=await f.open();const b=f.bubble();f.media.decorate(b,items.get('m1'));
 assert.match(b.children[0].children[0].textContent,/100 moedas/);
 assert.match(b.children[0].children[1].textContent,/Diamante/);
 assert.equal(f.calls.some(c=>c[0]==='download'||c[0].endsWith('_unlock')),false);
 await b.children[0].children[1].fire('click');
 assert.deepEqual(f.calls.find(c=>c[0].endsWith('_unlock')),['beta_chat_media_unlock',{p_attachment:'a1'}]);
 assert.equal(f.refreshes(),1);assert.equal(f.calls.some(c=>c[0]==='download'),false);
});
test('unlocked media only downloads private path on request and revokes on reset',async()=>{
 const f=setup({items:[unlocked]});const items=await f.open();const b=f.bubble();f.media.decorate(b,items.get('m1'));
 await b.children[0].children[0].fire('click');
 assert.deepEqual(f.calls.find(c=>c[0]==='download'),['download','sender/a1']);
 assert.equal(b.children[0].children[0].tag,'video');assert.equal(b.children[0].children[0].src,'blob:fake');
 f.media.reset();assert.deepEqual(f.revoked,['blob:fake']);assert.equal(f.$('form').hidden,true);
});
test('video requires supported gift, consent and valid size before reserve',async()=>{
 const f=setup();await f.open();f.$('file').files=[{type:'video/mp4',size:200}];
 await f.$('form').fire('submit');f.$('consent').checked=true;await f.$('form').fire('submit');
 f.$('gift').value='10';f.$('file').files=[{type:'video/mp4',size:52428801}];await f.$('form').fire('submit');
 assert.equal(f.calls.some(c=>c[0].endsWith('_prepare')),false);
 f.$('file').files=[{type:'video/mp4',size:200}];await f.$('form').fire('submit');
 assert.deepEqual(f.calls.find(c=>c[0].endsWith('_prepare'))[1],{p_thread:'thread',p_mime:'video/mp4',p_size:200,p_gift:10});
 assert.equal(f.calls.find(c=>c[0]==='upload')[3].upsert,false);
 assert.deepEqual(f.calls.find(c=>c[0].endsWith('_finish'))[1],{p_attachment:'a1'});assert.equal(f.refreshes(),1);
});
test('audio cannot charge a gift; valid free audio can reserve',async()=>{
 const f=setup();await f.open();f.$('file').files=[{type:'audio/mpeg',size:400}];f.$('consent').checked=true;f.$('gift').value='10';
 await f.$('form').fire('submit');assert.equal(f.calls.some(c=>c[0].endsWith('_prepare')),false);
 f.$('file').fire('change');assert.equal(f.$('gift').value,'');await f.$('form').fire('submit');
 assert.equal(f.calls.find(c=>c[0].endsWith('_prepare'))[1].p_gift,null);
});
test('late upload cannot finish after session reset',async()=>{
 let resolve;const f=setup({upload:()=>new Promise(r=>{resolve=r;})});await f.open();
 f.$('file').files=[{type:'image/png',size:20}];f.$('consent').checked=true;
 const pending=f.$('form').fire('submit');while(!resolve)await new Promise(r=>setImmediate(r));f.media.reset();resolve(f.response({}));await pending;
 assert.equal(f.calls.some(c=>c[0].endsWith('_finish')),false);assert.equal(f.refreshes(),0);
});
test('late readiness cannot repopulate the form after reset',async()=>{
 let resolve;const f=setup({rpc:{ready:()=>new Promise(r=>{resolve=r;})}});const pending=f.open();f.media.reset();resolve(f.response(true));
 assert.equal((await pending).size,0);assert.equal(f.$('form').hidden,true);assert.equal(f.calls.length,1);
});
test('failed unlock never downloads or refreshes',async()=>{
 const f=setup({rpc:{unlock:async()=>({error:new Error('insufficient')})}});const items=await f.open();const b=f.bubble();f.media.decorate(b,items.get('m1'));
 await b.children[0].children[1].fire('click');assert.equal(f.refreshes(),0);assert.equal(f.calls.some(c=>c[0]==='download'),false);assert.match(f.$('status').textContent,/não confirmado/);
});

test('native video picker selects one video and defaults to the test gift',async()=>{
 const f=setup();await f.open();f.$('photo').files=[{type:'image/png',size:20}];f.$('photo').fire('change');
 f.$('video').files=[{type:'video/mp4',size:200}];f.$('video').fire('change');
 assert.equal(f.$('photo').files.length,0);assert.equal(f.$('gift').value,'10');assert.match(f.$('status').textContent,/Vídeo selecionado/);
 f.$('consent').checked=true;await f.$('form').fire('submit');
 assert.deepEqual(f.calls.find(c=>c[0].endsWith('_prepare'))[1],{p_thread:'thread',p_mime:'video/mp4',p_size:200,p_gift:10});
});
test('unfiltered file browser can send valid video but not unsupported MIME',async()=>{
 const f=setup();await f.open();f.$('file').files=[{type:'application/octet-stream',size:200}];f.$('file').fire('change');
 assert.match(f.$('status').textContent,/Formato de arquivo não permitido/);
 f.$('consent').checked=true;await f.$('form').fire('submit');assert.equal(f.calls.some(c=>c[0].endsWith('_prepare')),false);
 f.$('file').files=[{type:'video/webm',size:200}];f.$('file').fire('change');await f.$('form').fire('submit');
 assert.equal(f.calls.find(c=>c[0].endsWith('_prepare'))[1].p_mime,'video/webm');
});
test('all file selection fields are cleared when switching account or chat',async()=>{
 const f=setup();await f.open();f.$('video').files=[{type:'video/mp4',size:200}];f.$('video').fire('change');f.media.reset();
 assert.equal(f.$('video').files.length,0);assert.equal(f.$('file').files.length,0);assert.equal(f.$('gift').value,'');
});
test('HTML uses individual native video, photo, audio and unfiltered file inputs',()=>{
 const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../beta-public/index.html'),'utf8');
 for(const [id,accept] of [['video','video/*'],['photo','image/*'],['audio','audio/*']]){
  const input=html.match(new RegExp('<input id="chat-media-'+id+'"[^>]+>'))?.[0];
  assert.ok(input);assert.ok(input.includes('type="file"'));assert.ok(input.includes('accept="'+accept+'"'));assert.ok(!input.includes('capture'));assert.ok(!input.includes('required'));
 }
 const all=html.match(/<input id="chat-media-file"[^>]+>/)[0];assert.match(all,/type="file"/);assert.doesNotMatch(all,/accept=|required|capture/);
});

test('generated audio is a valid one-second quiet PCM WAV with no external input',async()=>{
 const {createTestAudio}=require('../beta-public/beta-chat-media.js');
 const blob=createTestAudio();assert.equal(blob.type,'audio/wav');assert.equal(blob.size,32044);
 const buf=Buffer.from(await blob.arrayBuffer());assert.equal(buf.toString('ascii',0,4),'RIFF');assert.equal(buf.toString('ascii',8,12),'WAVE');
 assert.equal(buf.readUInt32LE(4),blob.size-8);assert.equal(buf.readUInt16LE(20),1);assert.equal(buf.readUInt16LE(22),1);
 assert.equal(buf.readUInt32LE(24),16000);assert.equal(buf.readUInt16LE(34),16);assert.equal(buf.toString('ascii',36,40),'data');assert.equal(buf.readUInt32LE(40),32000);
 let max=0;for(let i=44;i<buf.length;i+=2)max=Math.max(max,Math.abs(buf.readInt16LE(i)));assert.ok(max>1000&&max<=3500);
});
test('sample button uploads only generated audio for free even if a paid video is selected',async()=>{
 const f=setup();await f.open();f.$('video').files=[{type:'video/mp4',size:200}];f.$('video').fire('change');
 assert.equal(f.$('gift').value,'10');assert.equal(f.$('consent').checked,false);
 await f.$('sample').fire('click');
 assert.deepEqual(f.calls.find(c=>c[0].endsWith('_prepare'))[1],{p_thread:'thread',p_mime:'audio/wav',p_size:32044,p_gift:null});
 const call=f.calls.find(c=>c[0]==='upload');assert.equal(call[2].type,'audio/wav');assert.equal(call[3].contentType,'audio/wav');assert.equal(f.refreshes(),1);
 assert.equal(f.calls.some(c=>c[0].endsWith('_unlock')),false);
});
test('sample is not uploaded before an authorized conversation is open or after reset',async()=>{
 const f=setup();await f.$('sample').fire('click');await f.open();f.media.reset();await f.$('sample').fire('click');
 assert.equal(f.calls.some(c=>c[0].endsWith('_prepare')),false);
});
