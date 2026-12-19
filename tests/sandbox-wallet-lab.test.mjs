// Install @electric-sql/pglite externally and set BABO_PGLITE_MODULE to its file URL.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const Pg=(await import(process.env.BABO_PGLITE_MODULE || '@electric-sql/pglite')).PGlite;
const schema=readFileSync(new URL('../finance/sandbox-wallet-lab.sql',import.meta.url),'utf8');
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const req=n=>`aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12,'0')}`;
test('lab: immutable offer, order and payment consistency, and atomic rollback',async()=>{
 const db=new Pg();
 try{
  await db.exec(schema);
  await db.exec("insert into lab_wallet_packages values ('welcome',100,599,true),('regular',180,864,false)");
  const val=async(sql,params=[])=>Object.values((await db.query(sql,params)).rows[0])[0];
  const order=(buyer,n,pkg)=>val('select pg_temp.lab_order($1,$2,$3)',[buyer,req(n),pkg]);
  const settle=(id,payment,price,mode='sandbox')=>val('select pg_temp.lab_settle($1,$2,$3,$4)',[id,payment,price,mode]);
  const intro=await order(A,1,'welcome');
  assert.equal(await order(A,1,'welcome'),intro);
  await assert.rejects(order(A,1,'regular'),/payload conflict/);
  await assert.rejects(order(A,2,'welcome'),/duplicate key/);
  const other=await order(B,3,'regular');
  await db.exec("update lab_wallet_packages set price_cents=1200,coins=999 where id='welcome'");
  assert.equal(await settle(intro,'123',1200),'hold');
  assert.equal(await settle(intro,'123',599,'production'),'hold');
  assert.equal(await settle(intro,'123',599),'credited');
  assert.equal(await settle(intro,'123',599),'duplicate');
  assert.equal(await settle(intro,'456',599),'hold');
  assert.equal(await settle(other,'123',864),'hold');
  await assert.rejects(order(A,4,'welcome'),/duplicate key/);
  await db.exec('begin');
  assert.equal(await settle(other,'456',864),'credited');
  assert.equal(await val("select status from lab_wallet_orders where id=$1",[other]),'credited');
  await db.exec('rollback');
  assert.equal(await val("select status from lab_wallet_orders where id=$1",[other]),'pending');
  assert.equal(await val("select count(*)::int from lab_wallet_credits where payment_id='456'"),0);
  assert.equal(await settle(other,'456',864),'credited');
  const rows=(await db.query('select buyer,coins from lab_wallet_credits order by buyer')).rows;
  assert.deepEqual(rows,[{buyer:A,coins:100},{buyer:B,coins:180}]);
 }finally{await db.close();}
});
