
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createServer} from 'node:net';
async function localPort(){
 const s=createServer();await new Promise((r,j)=>s.once('error',j).listen(0,'127.0.0.1',r));
 const p=s.address().port;await new Promise(r=>s.close(r));return p;
}
test('native PostgreSQL: competing connections and rollback never duplicate a credit', {skip:process.env.BABO_NATIVE_PG!=='1'}, async t=>{
 const {default:Embedded}=await import('embedded-postgres');
 const directory=await mkdtemp(join(tmpdir(),'babo-native-pg-'));
 const cluster=new Embedded({databaseDir:join(directory,'pg'),user:'postgres',password:'local-isolated-fixture-only',port:await localPort(),persistent:true,autoRehydrateSymlinks:true,postgresFlags:['-c','unix_socket_directories=','-h','127.0.0.1'],initdbFlags:['--no-locale'],onLog:m=>{if(process.env.BABO_NATIVE_PG_VERBOSE==='1')process.stderr.write(String(m))}});
 const clients=[]; let active=false;
 t.after(async()=>{for(const c of clients)await c.end().catch(()=>{});if(active)await cluster.stop();await rm(directory,{recursive:true,force:true});});
 await cluster.initialise();await cluster.start();active=true;
 async function connect(){const c=cluster.getPgClient();await c.connect();clients.push(c);await c.query("set statement_timeout='8s'");return c;}
 const [a,b,watch]=await Promise.all([connect(),connect(),connect()]);
 await watch.query("create role anon; create role authenticated; set babo.transparent_test='offline-only'");
 await watch.query(await readFile(new URL('./schema-lab.sql',import.meta.url),'utf8'));
 assert.notEqual(a.processID,b.processID);
 const uid='11111111-1111-4111-8111-111111111111', now=new Date();
 const q='select transparent_beta_ledger.settle($1,$2,$3,$4,$5,$6,$7,$8,$9) as outcome';
 for(const [i,finalAction] of [[1,'COMMIT'],[2,'ROLLBACK']]){
  const id='22222222-2222-4222-8222-22222222222'+i;
  const ref='33333333-3333-4333-8333-33333333333'+i;
  await watch.query('insert into transparent_beta_ledger.orders values($1,$1,$2,$3,$4,$5,100,599,$6,$7,$8,$9)',[id,uid,ref,'123','456','ORD'+i,'PAY'+i,new Date(+now-1000),new Date(+now+1800000)]);
  const args=[id,'ORD'+i,ref,'123','456','PAY'+i,599,'credit_candidate',now];
  await a.query('BEGIN');
  assert.equal((await a.query(q,args)).rows[0].outcome,'credited');
  const pending=b.query(q,args).then(c=>({value:c.rows[0].outcome}),error=>({error}));
  let blocked=false;
  try{
   for(let n=0;n<100&&!blocked;n++){
    blocked=(await watch.query('select $1::int = any(pg_blocking_pids($2::int)) as blocked',[a.processID,b.processID])).rows[0].blocked;
    if(!blocked)await delay(20);
   }
   assert.equal(blocked,true);
   assert.equal((await watch.query('select count(*)::int n from transparent_beta_ledger.credits where order_id=$1',[id])).rows[0].n,0);
  }finally{await a.query(finalAction);}
  assert.deepEqual(await pending,{value:'credited'});
  assert.deepEqual((await watch.query('select count(*)::int n,sum(coins)::int coins from transparent_beta_ledger.credits where order_id=$1',[id])).rows[0],{n:1,coins:100});
  assert.equal((await watch.query("select count(*)::int n from transparent_beta_ledger.observations where order_id=$1 and result='credited'",[id])).rows[0].n,1);
 }
});
