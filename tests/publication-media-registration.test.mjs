import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createCandidateMediaRegistration} from '../server/publication-media-registration.mjs';
const postId='50000000-0000-4000-8000-000000000001',creatorId='10000000-0000-4000-8000-000000000003',storageObjectId='60000000-0000-4000-8000-000000000001';
const proofId='90000000-0000-4000-8000-000000000001';
const bytes=Buffer.from([137,80,78,71,13,10,26,10,1,2,3,4]);
const base={postId,creatorId,ownerId:creatorId,storageObjectId,version:'v1',bucket:'post-images',name:creatorId+'/fixture.png',scope:'public_preview',status:'private',bucketPublic:false,archivedAt:null,deleteMarker:false,mime:'image/png',byteLength:bytes.length};
function setup(overrides={}){
 const writes=[],calls=[];
 const options={
  enabled:true,loadCanonical:async()=>{calls.push('load');return {...base};},
  openPinned:async row=>{calls.push('open');return {versionPinned:true,...row,stream:new ReadableStream({start(c){c.enqueue(bytes);c.close();}})};},
  registerAtomic:async proof=>{writes.push(proof);return {...proof,proofId};},...overrides
 };
 return {register:createCandidateMediaRegistration(options),calls,writes};
}
test('registration default closed and rejects invalid post ID before storage or write',async()=>{
 const disabled=setup({enabled:false});assert.equal(await disabled.register(postId),null);assert.deepEqual(disabled.calls,[]);assert.deepEqual(disabled.writes,[]);
 const f=setup();assert.equal(await f.register('not-a-post'),null);assert.deepEqual(f.calls,[]);assert.deepEqual(f.writes,[]);
});
test('only the byte-computed frozen record reaches the atomic writer; exact committed receipt',async()=>{
 const f=setup();
 const r=await f.register(postId,{contentSha256:'client-controlled',creatorId:'untrusted'});
 assert.deepEqual(f.calls,['load','open','load']);assert.equal(f.writes.length,1);assert.ok(Object.isFrozen(f.writes[0]));
 assert.equal(r.proofId,proofId);assert.equal(r.contentSha256,createHash('sha256').update(bytes).digest('hex'));
 assert.equal(r.ownerId,undefined);assert.equal(r.status,undefined);assert.ok(Object.isFrozen(r));
});
test('changed source, rejected adapter or incorrect committed receipt cannot return a proof',async()=>{
 let count=0;const stale=setup({loadCanonical:async()=>({...base,version:count++?'v2':'v1'})});assert.equal(await stale.register(postId),null);assert.equal(stale.writes.length,0);
 const noAdapter=setup({registerAtomic:undefined});assert.equal(await noAdapter.register(postId),null);assert.deepEqual(noAdapter.calls,[]);
 const rejected=setup({registerAtomic:async()=>{throw Error('canonical row changed');}});assert.equal(await rejected.register(postId),null);
 const mismatch=setup({registerAtomic:async proof=>({...proof,version:'v2',proofId})});assert.equal(await mismatch.register(postId),null);
});
