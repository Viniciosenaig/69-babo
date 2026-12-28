import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createCandidateMediaInspector} from '../server/publication-media-inspector.mjs';

const creatorId='10000000-0000-4000-8000-000000000003';
const postId='50000000-0000-4000-8000-000000000001';
const id='60000000-0000-4000-8000-000000000001';
// Synthetic non-sensitive PNG header and sample bytes; format smoke-check,
// NOT a real image, moderation verdict or complete decoder.
const bytes=Buffer.from([137,80,78,71,13,10,26,10,1,2,3,4,5,6]);
const baseline={postId,creatorId,ownerId:creatorId,storageObjectId:id,version:'v1',
  bucket:'post-images',name:creatorId+'/fixture.png',scope:'public_preview',
  mime:'image/png',byteLength:bytes.length,bucketPublic:false,archivedAt:null,
  deleteMarker:false,status:'private'};
const source=(chunks)=>new ReadableStream({start(c){for(const v of chunks)c.enqueue(v);c.close();}});
const run=(options={})=>{
  let calls=0,reads=0;
  const row={...baseline,...options.row};
  const inspector=createCandidateMediaInspector({
    enabled:options.enabled??true,timeoutMs:options.timeoutMs??1000,
    loadCanonical: options.loadCanonical??(async()=>{calls++;return calls===1?row:{...row,...options.after};}),
    openPinned:options.openPinned??(async bound=>{reads++;
      return {...bound,versionPinned:true,stream:source(options.chunks??[bytes]),...options.opened};})
  });
  return {inspect:()=>inspector(options.postId??postId),counts:()=>[calls,reads]};
};
test('disabled and invalid post identifiers never contact adapters',async()=>{
  for(const args of [{enabled:false},{postId:'https://storage.invalid/a'},{postId:'../../a'}]){
    const r=run(args);assert.equal(await r.inspect(),null);assert.deepEqual(r.counts(),[0,0]);
  }
  assert.equal(await createCandidateMediaInspector()(postId),null);
});
test('computes real SHA-256 across chunk boundaries and returns no bytes or private adapter secrets',async()=>{
  const r=run({chunks:[bytes.subarray(0,2),bytes.subarray(2,9),bytes.subarray(9)],
    row:{providerToken:'not-a-real-secret',assertedHash:'fake'}});
  const result=await r.inspect();
  assert.equal(result.contentSha256,createHash('sha256').update(bytes).digest('hex'));
  assert.equal(result.version,'v1');assert.equal(result.scope,'public_preview');assert.ok(Object.isFrozen(result));
  assert.ok(!('providerToken' in result));assert.ok(!('stream' in result));assert.ok(!('assertedHash' in result));
  assert.deepEqual(r.counts(),[2,1]);
});
test('different same-length byte streams generate different fingerprints',async()=>{
  const a=await run().inspect(),b=await run({chunks:[Buffer.from([...bytes.subarray(0,-1),99])]}).inspect();
  assert.ok(a&&b);assert.notEqual(a.contentSha256,b.contentSha256);
});
test('invalid canonical metadata never reads storage',async()=>{
  for(const row of [{ownerId:postId},{bucketPublic:true},{archivedAt:'expired'},{deleteMarker:true},
    {status:'removed'},{scope:'invalid'},{bucket:'post-videos'},{mime:'image/svg+xml'},
    {byteLength:0},{byteLength:15*1024*1024+1},{byteLength:1.5},{version:''},
    {name:creatorId+'/../other.png'},{name:creatorId+'/%2e%2e/file.png'},
    {name:'other/fixture.png'},{storageObjectId:'fake'},{postId:id}]){
      const r=run({row});assert.equal(await r.inspect(),null,JSON.stringify(row));assert.deepEqual(r.counts(),[1,0]);
  }
});
test('rejects unpinned and mismatched read responses',async()=>{
  for(const opened of [{versionPinned:false},{versionPinned:undefined},{version:'v2'},
    {storageObjectId:postId},{bucket:'other'},{name:creatorId+'/changed.png'},
    {byteLength:999},{stream:null}]){
      const r=run({opened});assert.equal(await r.inspect(),null,JSON.stringify(opened));
  }
});
test('rejects truncation, unexpected bytes and mismatched format headers',async()=>{
  for(const chunks of [[bytes.subarray(0,-1)],[bytes,Buffer.from([99])],
    [Buffer.alloc(bytes.length,1)],[new Uint8Array(0),bytes],['bad chunk']]){
    assert.equal(await run({chunks}).inspect(),null);
  }
});
test('changes during read invalidate exact version, object, scope and privacy',async()=>{
  for(const after of [{version:'v2'},{storageObjectId:postId},{name:creatorId+'/other.png'},
    {scope:'gift_locked'},{status:'removed'},{bucketPublic:true},{deleteMarker:true},
    {archivedAt:'expired'},{ownerId:postId},{byteLength:999}]){
      const r=run({after});assert.equal(await r.inspect(),null,JSON.stringify(after));assert.deepEqual(r.counts(),[2,1]);
  }
});
test('supports approved format headers for JPEG, WebP, MP4 and WebM',async()=>{
  for (const [mime,bucket,buf] of [
    ['image/jpeg','post-images',Buffer.from([255,216,255,0,1])],
    ['image/webp','post-images',Buffer.from('RIFF\x04\x00\x00\x00WEBP')],
    ['video/mp4','post-videos',Buffer.from([0,0,0,12,102,116,121,112,0,0,0,0])],
    ['video/webm','post-videos',Buffer.from([26,69,223,163,1])]]){
      const p=await run({row:{mime,bucket,byteLength:buf.length},chunks:[buf]}).inspect();
      assert.ok(p,mime);assert.equal(p.contentSha256,createHash('sha256').update(buf).digest('hex'));
  }
});
test('rejects oversized videos without opening stream',async()=>{
  const r=run({row:{mime:'video/mp4',bucket:'post-videos',byteLength:50*1024*1024+1}});
  assert.equal(await r.inspect(),null);assert.deepEqual(r.counts(),[1,0]);
});
test('adapter failures return closed result, not internal error or token',async()=>{
  for(const options of [{loadCanonical:async()=>{throw Error('internal-secret')}},
    {openPinned:async()=>{throw Error('internal-secret')}}]){
      assert.equal(await run(options).inspect(),null);
  }
});
test('timeout aborts stalled read and cancels stream',async()=>{
  let cancelled=false,signalSeen;
  const result=await run({timeoutMs:30,openPinned:async(bound,{signal})=>{
    signalSeen=signal;return {...bound,versionPinned:true,
      stream:new ReadableStream({pull(){return new Promise(()=>{})},cancel(){cancelled=true}})};
  }}).inspect();
  assert.equal(result,null);assert.equal(signalSeen.aborted,true);assert.equal(cancelled,true);
});
test('timeout closes stalled metadata adapter',async()=>{
  let signalSeen;
  const r=run({timeoutMs:30,loadCanonical:(_, {signal})=>{signalSeen=signal;return new Promise(()=>{});}});
  assert.equal(await r.inspect(),null);assert.equal(signalSeen.aborted,true);
});
test('reads actual bytes from a disposable local file via trusted stream adapter',async()=>{
  const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
  const {createReadStream}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {Readable}=await import('node:stream');
  const dir=await mkdtemp(join(tmpdir(),'babo-consent-inspection-'));
  try {
    const path=join(dir,'synthetic-fixture');await writeFile(path,bytes,{flag:'wx',mode:0o600});
    // Test-only local fixture; no real storage object or user data.
    const r=run({openPinned:async(bound,{signal})=>({...bound,versionPinned:true,
      stream:Readable.toWeb(createReadStream(path,{highWaterMark:3,signal}))})});
    const proof=await r.inspect();
    assert.equal(proof.contentSha256,createHash('sha256').update(bytes).digest('hex'));
    assert.equal(proof.byteLength,bytes.length);
  } finally {await rm(dir,{recursive:true,force:true});}
});
