import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm,readdir,writeFile,chmod,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {createIsolatedDiskStore,validateStorageDescriptor} from '../server/private-chat-storage.mjs';
import {createPrivateMediaDelivery} from '../server/private-chat-delivery.mjs';
import {verifyMediaBytes} from '../server/private-chat-ingestion.mjs';
const fixture=JSON.parse(readFileSync(new URL('./fixtures/private-chat-synthetic.json',import.meta.url)));
const bytes=Buffer.from(fixture['video.mp4'],'base64');
const O='00000000-0000-4000-8000-000000000001',A='00000000-0000-4000-8000-000000000002',B='00000000-0000-4000-8000-000000000003',S='00000000-0000-4000-8000-000000000004',R='00000000-0000-4000-8000-000000000005',OBJ='00000000-0000-4000-8000-000000000006',OTHER='00000000-0000-4000-8000-000000000007';
const hash=createHash('sha256').update(bytes).digest('hex');
const desc={bucket:'chat-videos',kind:'video',mime:'video/mp4',size:bytes.length,sha256:hash,objectId:OBJ,version:'verified-v1'};
const path='/private-media/'+O+'/'+A;
const req=(options={},where=path)=>new Request('http://localhost'+where,{headers:{authorization:'Bearer synthetic-buyer',...options.headers},...Object.fromEntries(Object.entries(options).filter(([k])=>k!=='headers'))});
const withTicket=(descriptor=desc,options={})=>({allowed:true,offerId:O,assetId:A,buyerId:B,sessionId:S,receiptId:R,scope:'private_paid_chat',expiresAt:2000,descriptor,...options});
async function disk(t,write=true){
 const root=await mkdtemp(join(tmpdir(),'69babo-private-'));await chmod(root,0o700);t.after(()=>rm(root,{recursive:true,force:true}));
 const store=await createIsolatedDiskStore(root);
 if(write)await store.write(desc,bytes);return {root,store};
}
const auth=async ({credential,offerId,assetId})=>credential==='synthetic-buyer'&&offerId===O&&assetId===A?withTicket():null;
const deliver=store=>createPrivateMediaDelivery({enabled:true,authorize:auth,store,now:()=>1000});
test('real inspection descriptor can be persisted, read on a fresh instance, and cannot overwrite the immutable version',async t=>{
 const {root,store}=await disk(t,false),d=await verifyMediaBytes({bytes,mime:'video/mp4'});
 const verified={...desc,...d};assert.equal(verified.sha256,desc.sha256);await store.write(verified,bytes);
 const second=await createIsolatedDiskStore(root);assert.deepEqual(await second.read(desc),bytes);
 await assert.rejects(store.write(desc,bytes));assert.equal((await readdir(root)).length,1);
});
test('exclusive publication of an object prevents racing duplicate writes',async t=>{
 const {store,root}=await disk(t,false);const pair=await Promise.allSettled([store.write(desc,bytes),store.write(desc,bytes)]);
 assert.equal(pair.filter(x=>x.status==='fulfilled').length,1);assert.equal((await readdir(root)).length,1);
});
test('metadata, storage bucket, MIME, size and official audio limits are exact',()=>{
 assert.equal(validateStorageDescriptor(desc).kind,'video');
 for(const invalid of [{bucket:'public'},{bucket:'chat-images'},{mime:'video/avi'},{size:52428801},{version:''},{objectId:'../../other'},{sha256:'bad'}])assert.throws(()=>validateStorageDescriptor({...desc,...invalid}));
 const audio={...desc,bucket:'chat-audio',kind:'audio',mime:'audio/ogg',size:10485760};
 assert.equal(validateStorageDescriptor(audio).kind,'audio');
 assert.throws(()=>validateStorageDescriptor({...audio,size:10485761}));
 assert.throws(()=>validateStorageDescriptor({...audio,mime:'audio/wav'}));
});
test('storage rejects unverified bytes, nonexistent version and on-disk tampering',async t=>{
 const {store,root}=await disk(t,false);
 await assert.rejects(store.write(desc,Buffer.alloc(bytes.length)));await store.write(desc,bytes);
 await assert.rejects(store.read({...desc,version:'another-version'}));
 const [name]=await readdir(root);await writeFile(join(root,name),Buffer.alloc(bytes.length),{mode:0o600});
 await assert.rejects(store.read(desc));
});
test('storage refuses world-readable roots or symbolic-link objects',async t=>{
 const {root,store}=await disk(t);
 const [name]=await readdir(root);
 await rm(join(root,name));await symlink('/dev/null',join(root,name));await assert.rejects(store.read(desc));
 await chmod(root,0o755);await assert.rejects(createIsolatedDiskStore(root));await chmod(root,0o700);
});
test('closed endpoint never contacts authorization or storage',async()=>{
 let calls=0;const h=createPrivateMediaDelivery({authorize:async()=>{calls++;return withTicket();},store:{read:async()=>{calls++;return bytes;}}});
 assert.equal((await h(req())).status,404);assert.equal(calls,0);
});
test('authorized buyer receives exact real bytes with private HTTP response and no public address',async t=>{
 const {store}=await disk(t);const h=deliver(store);
 const r=await h(req());assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes);
 const cc=r.headers.get('cache-control');assert.match(cc,/private/);assert.match(cc,/no-store/);assert.equal(r.headers.get('content-type'),'video/mp4');assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');assert.equal(r.headers.get('location'),null);
});
test('range playback supports bounded, open-ended and suffix ranges and authenticated HEAD',async t=>{
 const {store}=await disk(t);const h=deliver(store);
 for(const [range,start,end] of [['bytes=0-9',0,9],['bytes=100-',100,bytes.length-1],['bytes=-20',bytes.length-20,bytes.length-1],['bytes=0-999999',0,bytes.length-1]]){
  const r=await h(req({headers:{range}}));assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),`bytes ${start}-${end}/${bytes.length}`);assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes.subarray(start,end+1));
 }
 const head=await h(req({method:'HEAD'}));assert.equal(head.status,200);assert.equal(Number(head.headers.get('content-length')),bytes.length);assert.equal((await head.arrayBuffer()).byteLength,0);
 for(const range of ['bytes=999999-','bytes=0-1,4-5','bytes=-0','items=0-2','bytes=2-1']){
  const r=await h(req({headers:{range}}));assert.equal(r.status,416);assert.equal(r.headers.get('content-range'),'bytes */'+bytes.length);
 }
});
test('unauthorized callers, wrong asset, URL token/paths, method and invalid authorization never read the store',async()=>{
 let reads=0;const h=createPrivateMediaDelivery({enabled:true,authorize:auth,store:{read:async()=>{reads++;return bytes;}},now:()=>1000});
 for(const request of [req({headers:{authorization:'Bearer synthetic-outsider'}}),req({headers:{authorization:''}}),req({headers:{authorization:'Basic x'}}),req({},'/private-media/'+O+'/'+OTHER),req({},path+'?token=synthetic-buyer'),req({},'/private-media/'+O+'/%2e%2e'),req({method:'POST'}),req({headers:{authorization:'Bearer synthetic-outsider',range:'bytes=99999-'}})]){
  const r=await h(request);assert.equal(r.status,404);assert.equal(r.headers.get('content-range'),null);
 }
 assert.equal(reads,0);
});
test('free audio is not routed through paid authorization even with a supplied ticket',async()=>{
 let reads=0;const h=createPrivateMediaDelivery({enabled:true,authorize:async()=>withTicket({...desc,bucket:'chat-audio',kind:'audio',mime:'audio/ogg'}),store:{read:async()=>{reads++;return bytes;}},now:()=>1000});
 assert.equal((await h(req())).status,404);assert.equal(reads,0);
});
test('lost receipt, revoked consent, session change, version change and expiration during read all deny the response',async()=>{
 for(const next of [null,withTicket(desc,{receiptId:OTHER}),withTicket(desc,{sessionId:OTHER}),withTicket({...desc,version:'changed'}),withTicket(desc,{expiresAt:999})]){
  let calls=0;const h=createPrivateMediaDelivery({enabled:true,authorize:async()=>++calls===1?withTicket():next,store:{read:async()=>Buffer.from(bytes)},now:()=>1000});
  assert.equal((await h(req())).status,404);assert.equal(calls,2);
 }
 let now=1000;const h=createPrivateMediaDelivery({enabled:true,authorize:async()=>withTicket(desc,{expiresAt:now+200}),store:{read:async()=>{now=1300;return bytes;}},now:()=>now});
 assert.equal((await h(req())).status,404);
});
test('mutated adapter bytes cannot be returned even if the ticket is valid',async()=>{
 const h=createPrivateMediaDelivery({enabled:true,authorize:auth,store:{read:async()=>Buffer.alloc(bytes.length)},now:()=>1000});
 assert.equal((await h(req())).status,404);
});
test('real loopback HTTP requests from two distinct synthetic credentials enforce access and repeat checks',async t=>{
 const {store}=await disk(t);let access=true;
 const handler=createPrivateMediaDelivery({enabled:true,authorize:async c=>access?auth(c):null,store,now:()=>1000});
 const server=createServer(async(incoming,outgoing)=>{
  const request=new Request('http://127.0.0.1'+incoming.url,{method:incoming.method,headers:incoming.headers});
  const result=await handler(request);
  outgoing.writeHead(result.status,Object.fromEntries(result.headers));outgoing.end(Buffer.from(await result.arrayBuffer()));
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const endpoint='http://127.0.0.1:'+server.address().port+path;
 const [buyer,outsider]=await Promise.all([fetch(endpoint,{headers:{authorization:'Bearer synthetic-buyer',range:'bytes=0-11'}}),fetch(endpoint,{headers:{authorization:'Bearer synthetic-outsider'}})]);
 assert.equal(buyer.status,206);assert.deepEqual(Buffer.from(await buyer.arrayBuffer()),bytes.subarray(0,12));assert.equal(outsider.status,404);
 access=false;const revoked=await fetch(endpoint,{headers:{authorization:'Bearer synthetic-buyer'}});assert.equal(revoked.status,404);
});

test('Supabase reader respects the participant JWT and exact private bucket path, no service role',async()=>{
 const {createSupabasePrivateReader}=await import('../server/supabase-private-reader.mjs');
 const remote={...desc,ownerId:B,storageName:B+'/verified-v1.mp4'};
 let calls=0;const reader=createSupabasePrivateReader({enabled:true,projectRef:'abcdefghijklmnopqrst',publishableKey:'sb_publishable_synthetic_only',fetchImpl:async(url,options)=>{
  calls++;assert.equal(url,'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/authenticated/chat-videos/'+B+'/verified-v1.mp4');assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.headers.authorization,'Bearer header.payload.sig');assert.equal(options.headers.apikey,'sb_publishable_synthetic_only');return new Response(bytes,{headers:{'content-type':'video/mp4','content-length':String(bytes.length)}});
 }});
 assert.deepEqual(await reader.read(remote,{credential:'header.payload.sig'}),bytes);assert.equal(calls,1);
 for(const bad of [{storageName:'../other.mp4'},{storageName:B+'/../other.mp4'},{storageName:OTHER+'/image.mp4'},{storageName:B+'/%2fetc'}, {ownerId:undefined}]){
  await assert.rejects(reader.read({...remote,...bad},{credential:'header.payload.sig'}));
 }
 await assert.rejects(reader.read(remote,{credential:'not-a-jwt'}));assert.equal(calls,1);
 assert.throws(()=>createSupabasePrivateReader({enabled:true,projectRef:'abcdefghijklmnopqrst',publishableKey:'sb_secret_fake'}));
});
test('Supabase remote reader refuses RLS denial, redirected URL, wrong size, wrong MIME and wrong hash',async()=>{
 const {createSupabasePrivateReader}=await import('../server/supabase-private-reader.mjs');
 const remote={...desc,ownerId:B,storageName:B+'/verified-v1.mp4'};
 for(const response of [
  ()=>new Response(null,{status:403}),()=>new Response(bytes,{headers:{'content-type':'image/png'}}),
  ()=>new Response(bytes,{headers:{'content-type':'video/mp4','content-length':String(bytes.length+1)}}),
  ()=>new Response(Buffer.alloc(bytes.length+1),{headers:{'content-type':'video/mp4'}}),
  ()=>new Response(Buffer.alloc(bytes.length),{headers:{'content-type':'video/mp4'}}),
  ()=>{const r=new Response(bytes,{headers:{'content-type':'video/mp4'}});Object.defineProperty(r,'redirected',{value:true});return r;}
 ]){
  const reader=createSupabasePrivateReader({enabled:true,projectRef:'abcdefghijklmnopqrst',publishableKey:'sb_publishable_synthetic_only',fetchImpl:async()=>response()});
  await assert.rejects(reader.read(remote,{credential:'header.payload.sig'}));
 }
 let calls=0;const off=createSupabasePrivateReader({fetchImpl:async()=>{calls++;return new Response(bytes);}});
 await assert.rejects(off.read(remote,{credential:'header.payload.sig'}));assert.equal(calls,0);
});
test('candidate SQL descriptor is private, independently denied, and does not modify RLS or issue a URL',()=>{
 const sql=readFileSync(new URL('../server/private-chat-storage-descriptor-draft.sql',import.meta.url),'utf8');
 assert.match(sql,/official_chat_media_proxy_enabled\(\)[\s\S]*?select false/);
 assert.match(sql,/official_chat_media_delivery_ready\(p_offer,p_media\)/);
 assert.match(sql,/revoke all on function babo_internal\.official_chat_media_proxy_descriptor\(uuid,uuid\) from public,anon,authenticated,service_role/);
 assert.doesNotMatch(sql,/\b(?:grant execute|create policy|alter table|security definer)\b/i);
});
test('verified photo has identical persistent bytes and correct private response type',async t=>{
 const {store}=await disk(t,false),photo=Buffer.from(fixture['photo.png'],'base64'),meta=await verifyMediaBytes({bytes:photo,mime:'image/png'});
 const pd={...desc,...meta,bucket:'chat-images',objectId:OTHER};
 await store.write(pd,photo);
 const h=createPrivateMediaDelivery({enabled:true,authorize:async()=>withTicket(pd),store,now:()=>1000});
 const result=await h(req());assert.equal(result.status,200);assert.equal(result.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await result.arrayBuffer()),photo);
});
test('delivery-to-Supabase reader wiring only forwards current JWT and never exposes Storage name or key',async()=>{
 const {createSupabasePrivateReader}=await import('../server/supabase-private-reader.mjs');
 const remote={...desc,ownerId:B,storageName:B+'/verified-v1.mp4'};let n=0,reads=0;
 const store=createSupabasePrivateReader({enabled:true,projectRef:'abcdefghijklmnopqrst',publishableKey:'sb_publishable_synthetic_only',fetchImpl:async(url,opts)=>{
  reads++;assert.match(url,/\/object\/authenticated\/chat-videos\//);assert.equal(opts.headers.authorization,'Bearer header.payload.sig');
  return new Response(bytes,{headers:{'content-type':'video/mp4'}});
 }});
 const handler=createPrivateMediaDelivery({enabled:true,authorize:async({credential})=>{n++;return credential==='header.payload.sig'?withTicket(remote):null;},store,now:()=>1000});
 const response=await handler(req({headers:{authorization:'Bearer header.payload.sig',range:'bytes=0-11'}}));
 assert.equal(response.status,206);assert.equal(n,2);assert.equal(reads,1);
 for(const value of response.headers.values()){assert.doesNotMatch(value,/supabase|verified-v1|synthetic_only|payload/);}
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes.subarray(0,12));
});
