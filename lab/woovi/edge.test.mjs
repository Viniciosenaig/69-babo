import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {handler} from '../../supabase/functions/beta-woovi-pix/core.mjs';
const {PGlite}=await import(process.env.WOOVI_PGLITE||'@electric-sql/pglite');
const keys=generateKeyPairSync('rsa',{modulusLength:2048});
const root='https://qbqwppcpihcunmdbcodv.supabase.co';
const vendor='https://api.woovi-sandbox.com';
const path=root+'/functions/v1/beta-woovi-pix';
const envs={SUPABASE_URL:root,WOOVI_BETA_ENABLED:'true',WOOVI_SANDBOX_APP_ID:'fixture-only',
 WOOVI_SANDBOX_PUBLIC_KEY:keys.publicKey.export({type:'spki',format:'pem'}),WOOVI_SANDBOX_RECIPIENT_PIX_KEY:'fixture-key',
 SUPABASE_SERVICE_ROLE_KEY:'fake-connector',WOOVI_BETA_OPERATOR_KEY:'fixture-operator-key-not-a-real-key'};
const eventType='OPENPIX:CHARGE_COMPLETED';
const post=(route,payload,headers={})=>new Request(path+route,{method:'POST',body:payload,headers});
const signed=(obj)=>{const text=JSON.stringify(obj);return post('/webhook/woovi',text,{'x-webhook-signature':sign('sha256',Buffer.from(text),keys.privateKey).toString('base64')});};
test('routes are separate; no requests when disabled or outside Beta',async()=>{
  for(const patch of [{WOOVI_BETA_ENABLED:'false'},{SUPABASE_URL:'https://production.example'},{WOOVI_SANDBOX_APP_ID:undefined,WOOVI_APP_ID:'never-consume-production'}]){
    const fn=handler({env:k=>({...envs,...patch})[k],transport:async()=>assert.fail('called')});
    assert.equal((await fn(post('/webhook/woovi','{}'))).status,503);
    assert.equal((await fn(new Request(path+'/webhook/woovi'))).status,405);
    assert.equal((await fn(post('/webhook/mercado-pago','{}'))).status,404);
  }
});
test('HTTP integration: recovery without duplicate order or coin credit',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create schema auth;create schema beta_internal;create role anon;create role authenticated;create role service_role;
  create table auth.users(id uuid primary key);
  create table beta_internal.recharge_lab_testers(user_id uuid primary key);
  create table beta_internal.recharge_lab_packages(coins int,price_cents int,primary key(coins,price_cents));
  create function beta_internal.recharge_lab_eligible(p uuid) returns bool language sql as
  $$select exists(select 1 from beta_internal.recharge_lab_testers where user_id=p)$$;`);
  await db.exec(await readFile(new URL('../../supabase-beta-woovi.sql',import.meta.url),'utf8'));
  const id=randomUUID(),buyer=randomUUID(),tx='transaction-fixture-1',e2e='E12345678'+'x'.repeat(23);
  await db.query('insert into auth.users values($1)',[buyer]);
  await db.query('insert into beta_internal.recharge_lab_testers values($1)',[buyer]);
  await db.exec('insert into beta_internal.recharge_lab_packages values(100,599)');
  await db.query('insert into beta_internal.woovi_orders(id,buyer,coins,amount) values($1,$2,100,599)',[id,buyer]);
  await db.exec(await readFile(new URL('./beta-retry.sql',import.meta.url),'utf8'));
  await assert.rejects(db.query('select public.beta_woovi_order($1)',[id]),/beta order unavailable/);
  assert.equal((await db.query('select public.beta_woovi_order($1) result',[randomUUID()])).rows[0].result,null);
  const roles=await db.query(`select has_function_privilege('anon','public.beta_woovi_credit(uuid,int,text,text)','EXECUTE') guest,has_function_privilege('authenticated','public.beta_woovi_credit(uuid,int,text,text)','EXECUTE') member,has_function_privilege('service_role','public.beta_woovi_credit(uuid,int,text,text)','EXECUTE') backend`);
  assert.deepEqual(roles.rows[0],{guest:false,member:false,backend:true});
  await db.exec('update beta_internal.woovi_release set enabled=true');
  let created=false,creates=0,paid=false,refunds=[],badTx=false;
  const c=()=>({correlationID:id,transactionID:tx,value:599,pixKey:'fixture-key',status:paid?'COMPLETED':'ACTIVE',
   brCode:'000201'+'Q'.repeat(30),qrCodeImage:vendor+'/openpix/charge/brcode/image/fixture.png'});
  const fn=handler({env:k=>envs[k],transport:async(url,opt)=>{
    assert.equal(opt.redirect,'error');
    if(url.startsWith(root)){
      const rpc=url.split('/').at(-1),p=JSON.parse(opt.body);
      const sql={beta_woovi_order:'$1',beta_woovi_bind:'$1,$2',beta_woovi_credit:'$1,$2,$3,$4'}[rpc];
      assert.ok(sql);
      return Response.json((await db.query('select public.'+rpc+'('+sql+') result',Object.values(p))).rows[0].result);
    }
    assert.ok(url.startsWith(vendor));
    if(url===vendor+'/api/v1/charge'&&opt.method==='POST'){
      assert.deepEqual(JSON.parse(opt.body),{correlationID:id,value:599});
      created=true;creates++;
      throw new Error('response lost after provider created charge');
    }
    if(url===vendor+'/api/v1/charge/'+id)return created?Response.json({charge:c()}):new Response(null,{status:404});
    if(url===vendor+'/api/v1/transaction/'+e2e)return Response.json({transaction:{type:'PAYMENT',endToEndId:e2e,value:599,charge:{correlationID:badTx?randomUUID():id}}});
    if(url===vendor+'/api/v1/charge/'+id+'/refund')return Response.json({refunds});
    assert.fail(url);
  }});
  const issue=()=>post('/pix/woovi',JSON.stringify({orderId:id}),{Authorization:'Bearer '+envs.WOOVI_BETA_OPERATOR_KEY});
  const evt={event:eventType,account:{environment:'TESTING'},charge:{correlationID:id,status:'COMPLETED',value:599},pix:{endToEndId:e2e,value:599}};
  assert.equal((await fn(post('/pix/woovi','{}'))).status,401);
  assert.equal((await fn(post('','{}'))).status,401);
  assert.equal((await fn(issue())).status,503);
  const issued=await fn(post('',JSON.stringify({orderId:id}),{Authorization:'Bearer '+envs.WOOVI_BETA_OPERATOR_KEY}));
  assert.equal(issued.status,200);
  assert.match((await issued.json()).brCode,/^000201/);
  assert.equal(creates,1);
  assert.equal((await fn(post('/webhook/woovi','{}'))).status,401);
  assert.equal((await fn(signed(evt))).status,503);
  paid=true;badTx=true;
  assert.equal((await fn(signed(evt))).status,503);
  badTx=false;refunds=[{value:599}];
  assert.equal((await fn(signed(evt))).status,503);
  refunds=[];
  await db.exec(`create function public.fixture_fail() returns trigger language plpgsql as $$begin raise exception 'forced';end$$;
    create trigger fixture_fail before insert on beta_internal.woovi_credits for each row execute function public.fixture_fail()`);
  assert.equal((await fn(signed(evt))).status,503);
  assert.equal((await db.query('select count(*)::int n from beta_internal.woovi_credits')).rows[0].n,0);
  await db.exec('drop trigger fixture_fail on beta_internal.woovi_credits');
  await db.exec('update beta_internal.woovi_release set enabled=false');
  const paused=await fn(signed(evt));
  assert.equal(paused.status,503);
  assert.equal((await paused.json()).error,'reconciliation_pending');
  const unknown=await fn(signed({...evt,charge:{...evt.charge,correlationID:randomUUID()}}));
  assert.equal(unknown.status,200);
  assert.equal((await unknown.json()).result,'ignored');
  assert.equal((await db.query('select count(*)::int n from beta_internal.woovi_credits')).rows[0].n,0);
  await db.exec('update beta_internal.woovi_release set enabled=true');
  const res=await Promise.all(Array.from({length:8},()=>fn(signed(evt)).then(r=>r.json())));
  assert.equal(res.filter(r=>r.result==='credited').length,1);
  assert.equal(res.filter(r=>r.result==='already_credited').length,7);
  assert.deepEqual((await db.query('select count(*)::int n,sum(coins)::int coins from beta_internal.woovi_credits c join beta_internal.woovi_orders o on o.id=c.order_id')).rows[0],{n:1,coins:100});
 }finally{await db.close();}
});

test('signed, exact Sandbox registration probe returns empty 200 without any provider or ledger calls',async()=>{
  const vars={SUPABASE_URL:root,WOOVI_SANDBOX_PUBLIC_KEY:envs.WOOVI_SANDBOX_PUBLIC_KEY,WOOVI_BETA_REGISTRATION_PROBE:'true'};
  const fn=handler({env:k=>vars[k],transport:async()=>assert.fail('probe made external call')});
  const pulse={event:eventType,data_criacao:'2026-12-29T18:20:00.000Z'};
  const ack=await fn(signed(pulse));
  assert.equal(ack.status,200);
  assert.equal(await ack.text(),'');
  assert.equal((await fn(signed({...pulse,evento:'teste_webhook'}))).status,200);
  assert.equal((await fn(signed({...pulse,evento:'outro'}))).status,503);
  assert.equal((await fn(post('/webhook/woovi',JSON.stringify(pulse)))).status,401);
  assert.equal((await fn(signed({...pulse,charge:{}}))).status,503);
  assert.equal((await fn(signed({...pulse,data_criacao:'not-a-date'}))).status,503);
  assert.equal((await fn(signed({...pulse,event:'OPENPIX:TRANSACTION_RECEIVED'}))).status,503);
  assert.equal((await fn(post('/pix/woovi','{}'))).status,503);
  vars.SUPABASE_URL='https://production.example';
  assert.equal((await fn(signed(pulse))).status,503);
});


test('existing Beta upgrades safely and accepts one short Sandbox ID only once',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create schema auth;create schema beta_internal;create role anon;create role authenticated;create role service_role;
  create table auth.users(id uuid primary key);
  create table beta_internal.recharge_lab_packages(coins int,price_cents int,primary key(coins,price_cents));
  create table beta_internal.recharge_lab_testers(user_id uuid primary key);
  create function beta_internal.recharge_lab_eligible(p uuid) returns bool language sql as
  $$select exists(select 1 from beta_internal.recharge_lab_testers where user_id=p)$$;`);
  await db.exec(await readFile(new URL('../../supabase-beta-woovi.sql',import.meta.url),'utf8'));
  const upgrade=await readFile(new URL('./beta-retry.sql',import.meta.url),'utf8');
  await db.exec(upgrade);
  const buyer=randomUUID(),a=randomUUID(),b=randomUUID(),short='E555202612301721AbCdEf12345';
  await db.query('insert into auth.users values($1)',[buyer]);
  await db.query('insert into beta_internal.recharge_lab_testers values($1)',[buyer]);
  await db.exec('insert into beta_internal.recharge_lab_packages values(100,599)');
  await db.query('insert into beta_internal.woovi_orders(id,buyer,coins,amount,transaction_id) values($1,$3,100,599,$1::uuid::text),($2,$3,100,599,$2::uuid::text)',[a,b,buyer]);
  await db.exec('update beta_internal.woovi_release set enabled=true');
  await assert.rejects(db.exec(upgrade),/requires paused Woovi Beta/);
  const settle=async(id,payment)=>(await db.query('select public.beta_woovi_credit($1,599,$2,$3) result',[id,id,payment])).rows[0].result;
  assert.equal(await settle(a,short),'credited');
  assert.equal(await settle(a,short),'already_credited');
  await assert.rejects(settle(b,short),/credit conflict/);
  await assert.rejects(settle(a,short.slice(0,-1)+'6'),/credit conflict/);
  assert.equal((await db.query('select count(*)::int n from beta_internal.woovi_credits')).rows[0].n,1);
 }finally{await db.close();}
});
