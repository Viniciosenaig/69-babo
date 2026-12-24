import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
test('direct Pix uses verified bank evidence and credits exactly once without owner approval',async(t)=>{
 const db=new PGlite();
 t.after(()=>db.close());
 const schema=await readFile(new URL('./direct-pix-reconcile.sql',import.meta.url),'utf8');
 await assert.rejects(db.exec(schema), /Isolated local test only/);
 await db.exec("rollback; set babo.simulated_direct_pix='local-tests-only';");
 await db.exec(schema);
 await db.exec(`insert into babo_direct_pix_sim.orders values
 ('11111111-1111-4111-8111-111111111111','SIM-ORDER-A','SIM-ACCOUNT-BABO','33333333-3333-4333-8333-333333333333',100,599,'2026-01-01'),
 ('22222222-2222-4222-8222-222222222222','SIM-ORDER-B','SIM-ACCOUNT-BABO','44444444-4444-4444-8444-444444444444',100,599,'2026-01-01');`);
 const base=['SIM-ORDER-A','SIM-ACCOUNT-BABO','SIM-TRANSFER-1',599,'BRL','incoming','settled','2026-01-02'];
 const check=async(p)=> (await db.query('select babo_direct_pix_sim.reconcile($1,$2,$3,$4,$5,$6,$7,$8) as result',p)).rows[0].result;
 for(const [index,value] of [[0,null],[0,'SIM-ORDER-Z'],[1,'SIM-ACCOUNT-OTHER'],[2,'not-a-simulation'],[3,598],[4,'USD'],[5,'outgoing'],[6,'pending'],[6,'reversed'],[7,'2025-01-01'],[7,'2100-01-01']]){
  const p=[...base];p[index]=value;
  await t.test('rejects unsuitable settlement '+index+' '+value,async()=>assert.equal(await check(p),'review'));
 }
 await t.test('credits the exact settled amount once',async()=>assert.equal(await check(base),'credited'));
 await t.test('ignores replay for same order',async()=>assert.equal(await check(base),'already_credited'));
 await t.test('rejects transfer reused for another purchase of same amount',async()=>{
  const p=[...base];p[0]='SIM-ORDER-B';assert.equal(await check(p),'review');
 });
 await t.test('rejects a distinct transfer for an already credited order',async()=>{
  const p=[...base];p[2]='SIM-TRANSFER-2';assert.equal(await check(p),'review');
 });
 await t.test('ledger has exactly 100 simulated coins',async()=>{
   const r=(await db.query('select count(*)::int as entries,sum(coins)::int as coins from babo_direct_pix_sim.credits')).rows[0];
   assert.deepEqual(r,{entries:1,coins:100});
 });
});
