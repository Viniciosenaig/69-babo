import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCandidateInspectionDbWriter} from '../server/publication-inspection-db-writer.mjs';
const proof={postId:'50000000-0000-4000-8000-000000000001',creatorId:'10000000-0000-4000-8000-000000000003',storageObjectId:'60000000-0000-4000-8000-000000000001',version:'v1',bucket:'post-images',name:'10000000-0000-4000-8000-000000000003/fixture.png',scope:'public_preview',mime:'image/png',byteLength:12,contentSha256:'a'.repeat(64)};
const receipt={...proof,proofId:'90000000-0000-4000-8000-000000000001'};
function setup(mode='success'){
 const calls=[];
 const writer=createCandidateInspectionDbWriter({enabled:true,acquire:async()=>{
  calls.push(['acquire']);
  return {async query(sql,params){calls.push([sql,params]);
    if(sql.startsWith('select')){
      if(mode==='write-fails'||mode==='rollback-fails')throw Error('private connection diagnostic');
      return {rows:[mode==='wrong-proof'?{proof:{...receipt,version:'v2'}}:{proof:receipt}]};
    }
    if(sql==='commit'){if(mode==='lost-commit')throw Error('connection lost');return {command:mode==='commit-rollback'?'ROLLBACK':'COMMIT'};}
    if(sql==='rollback'){if(mode==='rollback-fails')throw Error('lost');return {command:'ROLLBACK'};}
    return {command:'SET'};
   },release(destroy){calls.push(['release',destroy]);}};
 }});
 return {writer,calls};
}
test('closed default, missing connection and invalid fields never open database',async()=>{
 let attempts=0;const closed=createCandidateInspectionDbWriter({acquire:async()=>{attempts++;}});await assert.rejects(closed(proof),/registration unavailable/);assert.equal(attempts,0);
 const f=setup();await assert.rejects(f.writer({...proof,byteLength:0}));assert.deepEqual(f.calls,[]);
});
test('private parameterized writer, bounded transaction, exact committed receipt',async()=>{
 const f=setup();const r=await f.writer(proof);assert.deepEqual(r,receipt);assert.ok(Object.isFrozen(r));
 assert.equal(f.calls[0][0],'acquire');assert.equal(f.calls[1][0],'begin isolation level read committed');assert.ok(f.calls[2][0].includes('statement_timeout'));assert.ok(f.calls[3][0].includes('lock_timeout'));assert.ok(f.calls[4][0].includes('idle_in_transaction_session_timeout'));
 const [sql,params]=f.calls[5];assert.match(sql,/select babo_internal\.register_publication_inspection\(\$1::uuid,/);
 assert.deepEqual(params,Object.values(proof));assert.ok(!sql.includes(proof.postId));assert.equal(f.calls[6][0],'commit');assert.deepEqual(f.calls[7],['release',false]);
});
test('invalid receipt or writer error rolls back and never returns a proof or private diagnostics',async()=>{
 for(const mode of ['wrong-proof','write-fails']){
  const f=setup(mode);await assert.rejects(f.writer(proof),{message:'publication inspection registration unavailable'});
  assert.ok(!f.calls.some(([sql])=>sql==='commit'));assert.equal(f.calls.at(-2)[0],'rollback');assert.deepEqual(f.calls.at(-1),['release',false]);
 }
});
test('lost commit acknowledgement returns a closed error; no automatic retry',async()=>{
 const f=setup('lost-commit');await assert.rejects(f.writer(proof),/registration unavailable/);assert.equal(f.calls.filter(([sql])=>sql.startsWith('select')).length,1);assert.equal(f.calls.at(-2)[0],'rollback');assert.deepEqual(f.calls.at(-1),['release',true]);
});
test('unexpected commit result or failed rollback must destroy the uncertain connection',async()=>{
 for(const mode of ['commit-rollback','rollback-fails']){
  const f=setup(mode);await assert.rejects(f.writer(proof),/registration unavailable/);assert.deepEqual(f.calls.at(-1),['release',true]);
 }
});
