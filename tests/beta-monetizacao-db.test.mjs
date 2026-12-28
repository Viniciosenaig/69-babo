import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const PGliteModule=process.env.PGLITE_MODULE ? pathToFileURL(process.env.PGLITE_MODULE).href : '@electric-sql/pglite';
const {PGlite}=await import(PGliteModule);
const migration=await readFile(new URL('../supabase-beta-monetizacao.sql',import.meta.url),'utf8');
const fixture=`
create role anon; create role authenticated; create role service_role;
create schema auth; create schema beta_internal;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}')$$;
create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
create function auth.role() returns text language sql stable as $$select auth.jwt()->>'role'$$;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous bool not null default false,deleted_at timestamptz,banned_until timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid,aal text,factor_id uuid,not_after timestamptz);
create table auth.mfa_factors(id uuid primary key,user_id uuid,status text);
create table beta_internal.invites(email text primary key,active bool,moderator bool);
create table beta_internal.rtc_pair_release(singleton bool,enabled bool);
create table beta_internal.payout_lab_creators(user_id uuid primary key,verified bool);
create table public.profiles(user_id uuid primary key,username text unique);
grant usage on schema auth to anon,authenticated,service_role;
grant execute on function auth.jwt(),auth.uid(),auth.role() to anon,authenticated,service_role;
`;
const u=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const accounts={buyer:u(1),creator:u(2),admin:u(3),outsider:u(4),other:u(5)};
const adminClaims={aal:'aal2',session_id:u(9999)};
const sessions={ [accounts.buyer]:u(9101),[accounts.creator]:u(9102),[accounts.admin]:u(9999),[accounts.outsider]:u(9104),[accounts.other]:u(9105) };
const rows=[
 ['ads-week',9990,7],['ads-month',39990,30],['ads-premium',79990,30],['ads-official',149990,30],
 ['boost-24h',990,1],['boost-3d',2490,3],['boost-7d',4990,7],['boost-30d',14990,30],
 ['vip-gold',1990,null],['vip-diamond',3990,null],
];
const initialize=async(db)=>{
 await db.exec(fixture);
 for(const [name,id] of Object.entries(accounts)){
  await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[id,name+'@example.test']);
  await db.query('insert into beta_internal.invites values($1,$2,$3)',[name+'@example.test',name!=='outsider',name==='admin']);
  await db.query('insert into public.profiles values($1,$2)',[id,name]);
  if(name!=='admin')await db.query("insert into auth.sessions values($1,$2,'aal1',null,now()+interval '1 hour')",[sessions[id],id]);
 }
 await db.query('insert into beta_internal.payout_lab_creators values($1,true)',[accounts.creator]);
 await db.query("insert into auth.mfa_factors values($1,$2,'verified')",[u(9998),accounts.admin]);
 await db.query("insert into auth.sessions values($1,$2,'aal2',$3,now()+interval '1 hour')",[u(9999),accounts.admin,u(9998)]);
};
async function as(db,role,user,extra,sql,args=[]){
 const claims={role,sub:user,...(user&&sessions[user]?{session_id:sessions[user]}:{}),...extra};
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(claims)]);
 await db.exec('set role '+role);
 try{return (await db.query(sql,args)).rows[0]?.result;}
 finally{await db.exec('reset role');}
}
const create=(db,user,code,request,subject=null)=>as(db,'authenticated',user,{},'select public.beta_mon_create($1,$2,$3) result',[code,u(request),subject]);
const confirm=(db,o,ref='QA-MONPAY'+o.code.replaceAll('-',''),cents=o.cents)=>as(db,'service_role',null,{},'select public.beta_mon_confirm_simulated($1,$2,$3,$4,$5) result',[o.id,ref,cents,accounts.admin,u(9999)]);
const decide=(db,o,a)=>as(db,'authenticated',accounts.admin,adminClaims,'select public.beta_mon_admin_decide($1,$2) result',[o.id,a]);
const list=(db,a)=>as(db,'authenticated',a,{},'select public.beta_mon_orders() result');
const benefits=(db,a)=>as(db,'authenticated',a,{},'select public.beta_mon_benefits() result');
const placements=(db,a)=>as(db,'authenticated',a,{},'select public.beta_mon_placements() result');
const seed=async(db)=>db.exec("select set_config('babo.monetizacao_beta_target','qbqwppcpihcunmdbcodv',false)");
const failure=(fn,code)=>assert.rejects(fn,e=>e.code===code);

test('69 BABO: monetização isolada no Postgres',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await initialize(db);
 await t.test('nega alvo ausente ou semelhante à produção',async()=>{
  await assert.rejects(()=>db.exec(migration),/Exclusivo ao Beta/);
  await seed(db);
  await db.exec('create schema babo_internal');
  await assert.rejects(()=>db.exec(migration),/Exclusivo ao Beta/);
  await db.exec('drop schema babo_internal');
  await db.exec('begin;'+migration+'commit');
 });
 await t.test('gate fechado e todos os preços vigentes preservados em centavos',async()=>{
  const c=await as(db,'authenticated',accounts.buyer,{},'select public.beta_mon_catalog() result');
  assert.deepEqual(c.map(o=>[o.code,o.cents,o.duration_days]),rows);
  assert.ok(c.every(o=>!o.enabled));
  assert.ok(c.find(o=>o.code==='vip-diamond').benefits.includes('Entrada animada nas lives'));
  assert.ok(!c.find(o=>o.code==='vip-diamond').benefits.includes('live_entrance'));
  await failure(()=>create(db,accounts.buyer,'vip-gold',91),'42501');
  await failure(()=>as(db,'service_role',null,{},'select public.beta_mon_confirm_simulated($1,$2,$3,$4,$5) result',[u(900),'QA-0123456789',1990,accounts.admin,u(9999)]),'42501');
  await db.exec('update monetizacao_beta.mon_release set enabled=true');
 });
 await t.test('papéis, isolamento, validação de autoria e bloqueio de acesso privilegiado',async()=>{
  await failure(()=>as(db,'anon',null,{},'select public.beta_mon_catalog() result'),'42501');
  await failure(()=>as(db,'authenticated',accounts.outsider,{},'select public.beta_mon_catalog() result'),'42501');
  await failure(()=>as(db,'authenticated',accounts.buyer,{},'select * from monetizacao_beta.mon_orders'),'42501');
  await failure(()=>as(db,'service_role',null,{},'select * from monetizacao_beta.mon_orders'),'42501');
  await failure(()=>create(db,accounts.buyer,'boost-24h',92),'42501');
  await failure(()=>create(db,accounts.creator,'boost-24h',93,'@buyer'),'42501');
  await failure(()=>create(db,accounts.buyer,'vip-gold',94,'@other'),'22023');
  await failure(()=>create(db,accounts.buyer,'ads-week',95,'<script>alert(1)</script>'),'22023');
  await failure(()=>as(db,'authenticated',accounts.buyer,adminClaims,'select public.beta_mon_admin_overview() result'),'42501');
  await failure(()=>as(db,'authenticated',accounts.admin,{aal:'aal2',session_id:u(765)},'select public.beta_mon_admin_overview() result'),'42501');
  await failure(()=>as(db,'authenticated',accounts.buyer,{role:'service_role'},'select public.beta_mon_confirm_simulated($1,$2,$3,$4,$5) result',[u(900),'QA-0123456789',1990,accounts.admin,u(9999)]),'42501');
 });
 let activeAd;
 await t.test('quatro planos Ads: pagamento exato, moderação, publicação, revogação e replay',async()=>{
  for(const [i,[code,cents,d]] of rows.slice(0,4).entries()){
   const order=await create(db,accounts.buyer,code,100+i,'  Marca Laboratório  ');
   assert.deepEqual(await create(db,accounts.buyer,code,100+i,'Marca Laboratório'),order);
   await failure(()=>create(db,accounts.buyer,code,100+i,'Outra Marca'),'55000');
   assert.deepEqual(await list(db,accounts.other),[]);
   assert.equal((await placements(db,accounts.other)).ads.length,0);
   assert.equal(order.status,'pending_payment');
   await failure(()=>decide(db,order,'approve_campaign'),'55000');
   await failure(()=>confirm(db,order,undefined,cents-1),'55000');
   await failure(()=>confirm(db,order,'ord_REAL_VALUE'),'22023');
   await failure(()=>as(db,'service_role',null,{},'select public.beta_mon_confirm_simulated($1,$2,$3,$4,$5) result',
    [order.id,'QA-BADADMIN09',cents,accounts.admin,u(765)]),'42501');
   const reviewed=await confirm(db,order);
   assert.equal(reviewed.status,'pending_review');
   assert.equal(reviewed.starts_at,null);
   assert.deepEqual(await confirm(db,order),reviewed);
   assert.equal((await placements(db,accounts.other)).ads.length,0);
   const active=await decide(db,order,'approve_campaign');
   assert.equal(active.status,'active');
   assert.equal(Date.parse(active.ends_at)-Date.parse(active.starts_at),d*86_400_000);
   assert.equal((await placements(db,accounts.other)).ads[0].subject,'Marca Laboratório');
   assert.deepEqual(await decide(db,order,'approve_campaign'),active);
   if(i===3){activeAd=active;continue;}
   const revoked=await decide(db,order,'revoke');
   assert.equal(revoked.status,'revoked');
   assert.deepEqual(await confirm(db,order),revoked);
   assert.equal((await placements(db,accounts.other)).ads.length,0);
  }
 });
 await t.test('quatro Boost: somente perfil verificado, termina em prazo exato, sem monetização alheia',async()=>{
  for(const [i,[code,cents,d]] of rows.slice(4,8).entries()){
   const order=await create(db,accounts.creator,code,200+i);
   assert.equal(order.subject,'@creator');
   await failure(()=>create(db,accounts.creator,code,300+i),'BM001');
   await failure(()=>confirm(db,order,'QA-MONPAYadsweek'),'23505');
   const active=await confirm(db,order);
   assert.equal(Date.parse(active.ends_at)-Date.parse(active.starts_at),d*86_400_000);
   assert.equal((await placements(db,accounts.other)).boosts[0].subject,'@creator');
   await db.query('update beta_internal.payout_lab_creators set verified=false where user_id=$1',[accounts.creator]);
   assert.deepEqual((await placements(db,accounts.other)).boosts,[]);
   await db.query('update beta_internal.payout_lab_creators set verified=true where user_id=$1',[accounts.creator]);
   await db.query("update monetizacao_beta.mon_orders set starts_at=now()-interval '80 days',ends_at=now()-interval '1 second' where id=$1",[active.id]);
   assert.equal((await list(db,accounts.creator)).find(r=>r.id===active.id).status,'expired');
   assert.deepEqual((await placements(db,accounts.other)).boosts,[]);
  }
 });
 await t.test('VIP Gold/Diamond: Pix mensal manual, nenhum benefício antes do pagamento, anúncios e expiração',async()=>{
  const code=['vip-gold','vip-diamond'];
  for(const [i,p] of code.entries()){
   const order=await create(db,accounts.other,p,400+i);
   assert.deepEqual(await benefits(db,accounts.other),[]);
   assert.equal((await placements(db,accounts.other)).ads[0].id,activeAd.id);
   await failure(()=>create(db,accounts.other,code[1-i],500+i),'BM001');
   assert.equal((await confirm(db,order)).status,'active');
   assert.deepEqual((await placements(db,accounts.other)).ads,[]);
   assert.equal((await placements(db,accounts.buyer)).ads[0].id,activeAd.id);
   const b=await benefits(db,accounts.other);
   assert.ok(['vip_badge','profile_customization','no_ads','exclusive_animations'].every(x=>b.includes(x)));
   for(const x of ['live_entrance','custom_name','exclusive_gifts_purchase']) assert.equal(b.includes(x),i===1);
   assert.ok(!b.some(x=>x.includes('private')));
   await failure(()=>create(db,accounts.other,code[1-i],505+i),'55000');
   await db.query("update monetizacao_beta.mon_orders set starts_at=now()-interval '40 days',ends_at=now()-interval '1 second' where id=$1",[order.id]);
   assert.deepEqual(await benefits(db,accounts.other),[]);
   assert.equal((await placements(db,accounts.other)).ads[0].id,activeAd.id);
  }
  assert.equal((await db.query("select monetizacao_beta.mon_end_at('2027-01-31T18:00:00Z'::timestamptz,null)::text as end_at")).rows[0].end_at,'2027-02-28 18:00:00+00');
 });
 await t.test('pedidos vencidos não reativam; auditoria e totais não duplicam',async()=>{
  const overdue=await create(db,accounts.buyer,'vip-gold',800);
  await db.query("update monetizacao_beta.mon_orders set created_at=now()-interval '25 hours' where id=$1",[overdue.id]);
  assert.equal((await list(db,accounts.buyer)).find(o=>o.id===overdue.id).status,'expired');
  await failure(()=>confirm(db,overdue),'55000');
  const a=await as(db,'authenticated',accounts.admin,adminClaims,'select public.beta_mon_admin_overview() result');
  for(const [kind,start,end] of [['ads',0,4],['boost',4,8],['vip',8,10]]){
   const total=a.totals.find(t=>t.kind===kind);
   assert.equal(total.simulated_cents,rows.slice(start,end).reduce((s,r)=>s+r[1],0));
   assert.equal(total.paid_orders,end-start);
  }
  const audit=(await db.query("select count(*)::int n,count(*) filter(where actor=$1)::int verified_actor from monetizacao_beta.mon_audit where action='confirm_simulated'",[accounts.admin])).rows[0];
  assert.deepEqual(audit,{n:10,verified_actor:10});
  await db.query("update auth.sessions set not_after=now()-interval '1 second' where id=$1",[u(9999)]);
  await failure(()=>decide(db,activeAd,'revoke'),'42501');
 });
});

test('distinct session UUIDs reconcile identical unpaid Ads and pending VIP/Boost without blocking independent campaigns',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await initialize(db);await seed(db);await db.exec('begin;'+migration+'commit');
 await db.exec('update monetizacao_beta.mon_release set enabled=true');
 const first=await create(db,accounts.buyer,'ads-week',610,'Marca Aurora');
 await failure(()=>create(db,accounts.buyer,'ads-week',611,'  Marca Aurora  '),'BM001');
 assert.deepEqual(await create(db,accounts.buyer,'ads-week',610,'Marca Aurora'),first);
 assert.deepEqual((await list(db,accounts.buyer)).map(o=>o.id),[first.id]);
 assert.equal((await db.query('select count(*)::int n from monetizacao_beta.mon_orders where purchaser=$1 and request_id=$2',[accounts.buyer,u(611)])).rows[0].n,0);
 const independent=await create(db,accounts.buyer,'ads-week',612,'Outra Marca');
 const otherOffer=await create(db,accounts.buyer,'ads-month',613,'Marca Aurora');
 const otherBuyer=await create(db,accounts.other,'ads-week',614,'Marca Aurora');
 assert.notEqual(independent.id,first.id);assert.notEqual(otherOffer.id,first.id);assert.notEqual(otherBuyer.id,first.id);
 const vip=await create(db,accounts.buyer,'vip-gold',615);
 await failure(()=>create(db,accounts.buyer,'vip-diamond',616),'BM001');
 assert.deepEqual(await create(db,accounts.buyer,'vip-gold',615),vip);
 const boost=await create(db,accounts.creator,'boost-24h',617);
 await failure(()=>create(db,accounts.creator,'boost-7d',618),'BM001');
 assert.deepEqual(await create(db,accounts.creator,'boost-24h',617),boost);
 await failure(()=>as(db,'authenticated',accounts.buyer,{},'select public.beta_mon_admin_decide($1,$2) result',[first.id,'cancel_pending']),'42501');
 await failure(()=>as(db,'authenticated',accounts.admin,{aal:'aal1',session_id:u(9999)},'select public.beta_mon_admin_decide($1,$2) result',[first.id,'cancel_pending']),'42501');
 const cancelled=await decide(db,first,'cancel_pending');assert.equal(cancelled.status,'revoked');assert.equal(cancelled.paid_at,null);
 assert.deepEqual(await decide(db,first,'cancel_pending'),cancelled);
 assert.deepEqual(await create(db,accounts.buyer,'ads-week',610,'Marca Aurora'),cancelled);
 await failure(()=>confirm(db,first,'QA-CANCELLED01'),'55000');
 const replacement=await create(db,accounts.buyer,'ads-week',619,'Marca Aurora');assert.notEqual(replacement.id,first.id);
 const reviewed=await confirm(db,replacement,'QA-PAIDREVIEW01');assert.equal(reviewed.status,'pending_review');
 await failure(()=>decide(db,replacement,'cancel_pending'),'55000');
 assert.deepEqual((await list(db,accounts.buyer)).find(o=>o.id===replacement.id),reviewed);
 const active=await confirm(db,vip,'QA-PAIDVIP001');assert.equal(active.status,'active');
 await failure(()=>decide(db,vip,'cancel_pending'),'55000');
 assert.deepEqual((await list(db,accounts.buyer)).find(o=>o.id===vip.id),active);
 await db.query("update monetizacao_beta.mon_orders set created_at=now()-interval '25 hours' where id=$1",[otherBuyer.id]);
 const afterExpiry=await create(db,accounts.other,'ads-week',620,'Marca Aurora');assert.notEqual(afterExpiry.id,otherBuyer.id);
 assert.equal((await db.query("select count(*)::int n from monetizacao_beta.mon_audit where order_id=$1 and action='revoke'",[first.id])).rows[0].n,1);
});

test('session validity protects catalog, orders, benefits, placements, new and repeated requests, and paid/admin decisions',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await initialize(db);await seed(db);await db.exec('begin;'+migration+'commit');
 await db.exec('update monetizacao_beta.mon_release set enabled=true');
 const order=await create(db,accounts.buyer,'ads-week',701,'Marca Segurança');
 const checks=['select public.beta_mon_catalog() result','select public.beta_mon_orders() result','select public.beta_mon_benefits() result','select public.beta_mon_placements() result'];
 for(const session_id of [null,'invalid format',u(8888),sessions[accounts.other]]){
  for(const sql of checks)await failure(()=>as(db,'authenticated',accounts.buyer,{session_id},sql),'42501');
  await failure(()=>as(db,'authenticated',accounts.buyer,{session_id},'select public.beta_mon_create($1,$2,$3) result',['ads-week',u(702),'Outra Marca']),'42501');
 }
 await db.query('delete from auth.sessions where id=$1',[sessions[accounts.buyer]]);
 for(const sql of checks)await failure(()=>as(db,'authenticated',accounts.buyer,{},sql),'42501');
 await failure(()=>create(db,accounts.buyer,'ads-week',701,'Marca Segurança'),'42501');
 await failure(()=>create(db,accounts.buyer,'ads-week',702,'Outra Marca'),'42501');
 const secondSession=u(9201);
 await db.query("insert into auth.sessions values($1,$2,'aal1',null,now()+interval '1 hour')",[secondSession,accounts.buyer]);
 const prior=await as(db,'authenticated',accounts.buyer,{session_id:secondSession},'select public.beta_mon_create($1,$2,$3) result',['ads-week',u(701),'Marca Segurança']);
 assert.deepEqual(prior,order);
 await db.query("update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id=$1",[secondSession]);
 await failure(()=>as(db,'authenticated',accounts.buyer,{session_id:secondSession},'select public.beta_mon_orders() result'),'42501');
 await failure(()=>as(db,'authenticated',accounts.buyer,{session_id:secondSession},'select public.beta_mon_create($1,$2,$3) result',['ads-month',u(703),'Outra Marca']),'42501');
 // Even a still-signed AAL2 claim ceases to authorize decisions after the
 // factor/session is removed or expired. No order status or money changes.
 await db.query("update auth.mfa_factors set status='unverified' where id=$1",[u(9998)]);
 await failure(()=>decide(db,order,'cancel_pending'),'42501');
 await failure(()=>confirm(db,order,'QA-SESSIONDENY01'),'42501');
 await db.query("update auth.mfa_factors set status='verified' where id=$1",[u(9998)]);
 await db.query('delete from auth.sessions where id=$1',[u(9999)]);
 await failure(()=>decide(db,order,'cancel_pending'),'42501');
 await failure(()=>confirm(db,order,'QA-SESSIONDENY02'),'42501');
 const counts=await db.query("select count(*)::int orders,count(*) filter (where status='pending_payment' and paid_at is null)::int pending from monetizacao_beta.mon_orders");
 assert.deepEqual(counts.rows[0],{orders:1,pending:1});
 assert.equal((await db.query('select count(*)::int n from monetizacao_beta.mon_audit')).rows[0].n,1);
});

test('Edge simulation drives exact Postgres settlement, eligibility and display for the three modalities',async t=>{
 const {simulationHandler}=await import('../supabase/functions/beta-monetization-simulate/core.mjs');
 const db=new PGlite();
 t.after(()=>db.close());
 await initialize(db);await seed(db);await db.exec('begin;'+migration+'commit');
 await db.exec('update monetizacao_beta.mon_release set enabled=true');
 const config={SUPABASE_URL:'https://qbqwppcpihcunmdbcodv.supabase.co',BABO_MONETIZATION_SIM_ENABLED:'true',
  SUPABASE_ANON_KEY:'anon-fixture',SUPABASE_SERVICE_ROLE_KEY:'service-fixture'};
 const signedFixture='header.'+Buffer.from(JSON.stringify({...adminClaims,role:'authenticated',sub:accounts.admin})).toString('base64url')+'.fixture';
 const handler=simulationHandler({env:k=>config[k],fetcher:async(url,opts)=>{
  let v;
  try{
   if(url.endsWith('beta_mon_admin_overview')){
    if(opts.headers.authorization!=='Bearer '+signedFixture || opts.headers.apikey!==config.SUPABASE_ANON_KEY)return Response.json({}, {status:403});
    v=await as(db,'authenticated',accounts.admin,adminClaims,'select public.beta_mon_admin_overview() result');
   }else{
    if(opts.headers.apikey!==config.SUPABASE_SERVICE_ROLE_KEY)return Response.json({}, {status:403});
    const {p_order,p_payment_ref,p_cents,p_admin,p_admin_session}=JSON.parse(opts.body);
    v=await as(db,'service_role',null,{},'select public.beta_mon_confirm_simulated($1,$2,$3,$4,$5) result',[p_order,p_payment_ref,p_cents,p_admin,p_admin_session]);
   }
   return Response.json(v);
  }catch(e){return Response.json({}, {status:e.code==='42501'?403:400});}
 }});
 const settle=(id,token=signedFixture)=>handler(new Request('https://example.test/simulate',{method:'POST',
  headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({order_id:id})}));
 const ad=await create(db,accounts.buyer,'ads-week',310,'Marca Beta Aurora');
 const boost=await create(db,accounts.creator,'boost-24h',311);
 const vip=await create(db,accounts.buyer,'vip-diamond',312);
 assert.equal((await settle(ad.id,'x'.repeat(70))).status,403);
 for(const [o,status] of [[ad,'pending_review'],[boost,'active'],[vip,'active']]){
  for(let i=0;i<2;i++){
   const r=await settle(o.id);
   assert.equal(r.status,200); const result=await r.json();
   assert.equal(result.simulated,true);
   assert.equal(result.order.status,status);
  }
 }
 assert.equal((await placements(db,accounts.other)).ads.length,0);
 await decide(db,ad,'approve_campaign');
 assert.equal((await placements(db,accounts.other)).ads.length,1);
 assert.equal((await placements(db,accounts.other)).boosts[0].subject,'@creator');
 assert.deepEqual((await placements(db,accounts.buyer)).ads,[]);
 assert.ok((await benefits(db,accounts.buyer)).includes('live_entrance'));
 const overview=await as(db,'authenticated',accounts.admin,adminClaims,'select public.beta_mon_admin_overview() result');
 assert.equal(overview.totals.reduce((sum,o)=>sum+o.paid_orders,0),3);
});
