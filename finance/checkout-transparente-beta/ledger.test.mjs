import {test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {PGlite} from '@electric-sql/pglite';
test('PostgreSQL Beta candidate: immutable identities, atomic one-time credit, no public access',async t=>{
 const db=new PGlite();t.after(()=>db.close());await db.exec('create role anon; create role authenticated;');
 const sql=await readFile(new URL('./schema-lab.sql',import.meta.url),'utf8');
 await assert.rejects(db.exec(sql),/Offline test only/);
 await db.exec("rollback;set babo.transparent_test='offline-only';");await db.exec(sql);
 const id='11111111-1111-4111-8111-111111111111',ref='33333333-3333-4333-8333-333333333333';
 await db.query(`insert into transparent_beta_ledger.orders values ($1,$2,$3,$4,'app','company',100,599,'ORDX','PAYX','2026-12-21 00:00Z','2026-12-21 00:30Z')`,[id,id,id,ref]);
 const base=[id,'ORDX',ref,'app','company','PAYX',599,'credit_candidate','2026-12-21 00:01Z'];
 const settle=async args=>(await db.query('select transparent_beta_ledger.settle($1,$2,$3,$4,$5,$6,$7,$8,$9) as result',args)).rows[0].result;
 for(const [index,value] of [[1,'ORDZ'],[2,id],[3,'wrong'],[4,'wrong'],[5,'PAYZ'],[6,598],[7,'pending'],[7,'review'],[8,'2026-12-22']]){
  const x=[...base];x[index]=value;
  await t.test('rejects bad settlement '+index+' '+value,async()=>assert.equal(await settle(x),'review'));
 }
 assert.equal((await db.query('select count(*)::int as n from transparent_beta_ledger.credits')).rows[0].n,0);
 assert.equal(await settle(base),'credited');assert.equal(await settle(base),'credited');
 assert.deepEqual((await db.query('select count(*)::int as n,sum(coins)::int as coins from transparent_beta_ledger.credits')).rows[0],{n:1,coins:100});
 await assert.rejects(db.query(`insert into transparent_beta_ledger.orders values ('22222222-2222-4222-8222-222222222222',$1,$1,$1,'app','company',100,599,'ORDY','PAYX','2026-12-21','2026-12-22')`,[id]),/duplicate key/);
 await db.exec('set role authenticated;');
 await assert.rejects(db.query('select * from transparent_beta_ledger.credits'),/permission denied/);
 await assert.rejects(settle(base),/permission denied/);
});
