
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const owner='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
const ref='20000000-0000-4000-8000-000000000001',op='30000000-0000-4000-8000-000000000001',op2='30000000-0000-4000-8000-000000000002';
const order='ORDTST00000000000000000000000001',payment='PAYTESTFIXTURE0000000000000001';
const schema='transparent_owner_pilot_lab';
async function setup(t){
 const db=new PGlite();t.after(()=>db.close());const sql=await readFile(new URL('./owner-pilot-lab.sql',import.meta.url),'utf8');
 await db.exec('create role anon;create role authenticated;');
 await assert.rejects(db.exec(sql),/Offline test only/);await db.exec("rollback;set babo.transparent_test='offline-only';");await db.exec(sql);
 await db.query(`insert into ${schema}.slot(owner_id,reference,app_id,receiver,coins,cents,expires_at) values($1,$2,'123','456',100,599,clock_timestamp()+interval '5 minutes')`,[owner,ref]);
 return db;
}
const claim=async(db,args)=>(await db.query(`select ${schema}.claim($1,$2,$3,$4,$5) as x`,args)).rows[0].x;
const bind=async(db,app='123')=>(await db.query(`select ${schema}.bind_order($1,$2,'456',$3,$4) as x`,[ref,app,order,payment])).rows[0].x;
const settle=async(db,state,mode='fixture_sandbox')=>(await db.query(`select ${schema}.settle($1,'123','456',$2,$3,599,$4,$5,'pix') as x`,[ref,order,payment,state,mode])).rows[0].x;
test('owner pilot blocks the public, is closed by default and earns one credit only after confirmed Pix',async t=>{
 const db=await setup(t);const own=[owner,'aal2',op,599,100];
 assert.equal(await claim(db,own),null);
 await db.exec(`update ${schema}.slot set activated=true`);
 assert.equal(await claim(db,[other,'aal2',op,599,100]),null);
 assert.equal(await claim(db,[owner,'aal1',op,599,100]),null);
 assert.equal(await claim(db,[owner,'aal2',op,1,100]),null);
 assert.equal(await claim(db,own),ref);assert.equal(await claim(db,own),ref);
 assert.equal(await claim(db,[owner,'aal2',op2,599,100]),null);
 assert.equal(await settle(db,'accredited'),'review');assert.equal(await bind(db),true);
 assert.equal(await settle(db,'waiting_transfer'),'pending');
 assert.equal((await db.query(`select count(*)::int n from ${schema}.credits`)).rows[0].n,0);
 assert.deepEqual(await Promise.all(Array.from({length:4},()=>settle(db,'accredited'))),Array(4).fill('credited'));
 assert.deepEqual((await db.query(`select owner_id,coins,provider_payment_id from ${schema}.credits`)).rows,[{owner_id:owner,coins:100,provider_payment_id:payment}]);
 assert.equal((await db.query(`select has_function_privilege('authenticated','${schema}.claim(uuid,text,uuid,int,int)','execute') as x`)).rows[0].x,false);
});
test('wrong app freezes the only slot and leaves zero credit',async t=>{
 const db=await setup(t);await db.exec(`update ${schema}.slot set activated=true`);await claim(db,[owner,'aal2',op,599,100]);assert.equal(await bind(db,'999'),false);
 assert.equal(await bind(db),false);assert.equal(await settle(db,'accredited','production'),'review');
 assert.equal((await db.query(`select count(*)::int n from ${schema}.credits`)).rows[0].n,0);
});

test('a properly bound fixture still cannot settle in production mode',async t=>{
 const db=await setup(t);
 await db.exec(`update ${schema}.slot set activated=true`);
 assert.equal(await claim(db,[owner,'aal2',op,599,100]),ref);
 assert.equal(await bind(db),true);
 assert.equal(await settle(db,'accredited','production'),'review');
 assert.equal((await db.query(`select count(*)::int n from ${schema}.credits`)).rows[0].n,0);
});
