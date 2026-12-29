// Explicitly disposable CI database only. Uses the real pg driver and private
// SQL writer without any deployed Supabase project, media or identity records.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {createCandidateInspectionDbWriter} from '../server/publication-inspection-db-writer.mjs';
if(process.env.PGHOST!=='127.0.0.1'||process.env.PGDATABASE!=='babo_publication_consent_qa')throw Error('refuse non-disposable database');
const proof={postId:'50000000-0000-4000-8000-000000000001',creatorId:'10000000-0000-4000-8000-000000000003',storageObjectId:'60000000-0000-4000-8000-000000000001',version:'v1',bucket:'post-images',name:'10000000-0000-4000-8000-000000000003/fixture.png',scope:'public_preview',mime:'image/png',byteLength:12,contentSha256:'a'.repeat(64)};
test('real PostgreSQL driver: default closure, concurrent retries, mismatch rollback and unchanged consent',async()=>{
 const pool=new pg.Pool({max:4,connectionTimeoutMillis:2000,query_timeout:7000});
 const writer=createCandidateInspectionDbWriter({enabled:true,acquire:()=>pool.connect()});
 try{
  assert.equal((await pool.query('select enabled from babo_internal.publication_inspection_release where singleton')).rows[0].enabled,false);
  await assert.rejects(writer(proof),/registration unavailable/);
  await pool.query('update babo_internal.publication_inspection_release set enabled=true');
  const receipts=await Promise.all([writer(proof),writer(proof),writer(proof)]);
  assert.ok(receipts[0].proofId);assert.ok(receipts.every(r=>r.proofId===receipts[0].proofId&&r.contentSha256===proof.contentSha256));
  await assert.rejects(writer({...proof,contentSha256:'b'.repeat(64)}),/registration unavailable/);
  await assert.rejects(writer({...proof,version:'v2'}),/registration unavailable/);
  const p=await pool.query('select content_sha256 from babo_internal.publication_inspection_proofs where post_id=$1',[proof.postId]);assert.equal(p.rows.length,1);assert.equal(p.rows[0].content_sha256,proof.contentSha256);
  assert.equal((await pool.query('select count(*)::integer as n from babo_internal.publication_consent_assets')).rows[0].n,0);
  assert.equal((await pool.query('select enabled from babo_internal.publication_consent_release where singleton')).rows[0].enabled,false);
 }finally{
  try{
   await pool.query('update babo_internal.publication_inspection_release set enabled=false');
   await pool.query('delete from babo_internal.publication_inspection_proofs where post_id=$1',[proof.postId]);
  }finally{await pool.end();}
 }
});
