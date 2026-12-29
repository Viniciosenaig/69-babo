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
const sessions={ [accounts.buyer]:u(9101),[accounts.creator]:u(9102),[accounts.admin]:u(9103),[accounts.outsider]:u(9104),[accounts.other]:u(9105) };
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
  await db.query("insert into auth.sessions values($1,$2,'aal1',null,now()+interval '1 hour')",[sessions[id],id]);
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


const eventMigration=await readFile(new URL('../supabase-beta-aurora-events.sql',import.meta.url),'utf8');
const eventHardening=await readFile(new URL('../supabase-beta-aurora-events-hardening.sql',import.meta.url),'utf8');
const eventSessionGuard=await readFile(new URL('../supabase-beta-aurora-events-session-guard.sql',import.meta.url),'utf8');
const eventCall=(db,actor,action,args=[],extra={})=>as(db,'authenticated',actor,extra,
 'select public.beta_aurora_events($1,$2,$3,$4,$5,$6) result',[action,...Array.from({length:5},(_,i)=>args[i]??null)]);
test('Aurora Events: autorização, validade, recuperação e cancelamento no Postgres descartável',async t=>{
 const db=new PGlite();t.after(()=>db.close());await initialize(db);await seed(db);
 await db.exec('begin;'+migration+'commit');
 await db.exec('update monetizacao_beta.mon_release set enabled=true');
 await db.exec("select set_config('babo.monetizacao_beta_target','incorrect',false)");
 await assert.rejects(()=>db.exec(eventMigration),/Exclusivo ao Beta/);
 await seed(db);await db.exec('begin;'+eventMigration+'commit');
 await failure(()=>eventCall(db,accounts.buyer,'list'),'42501');
 await db.exec('update monetizacao_beta.mon_release set enabled=false');
 await db.exec('begin;'+eventHardening+'commit');
 await db.exec('begin;'+eventSessionGuard+'commit');
 await failure(()=>as(db,'anon',null,{},'select public.beta_aurora_events()'),'42501');
 await failure(()=>eventCall(db,accounts.buyer,'list'),'42501');
 assert.equal((await db.query("select prosecdef from pg_proc where oid='public.beta_aurora_events(text,uuid,text,timestamptz,uuid,uuid)'::regprocedure")).rows[0].prosecdef,false);
 await db.exec('update monetizacao_beta.mon_release set enabled=true');
 await db.exec('update monetizacao_beta.event_release set enabled=true');
 const campaign=await create(db,accounts.buyer,'ads-week',100,'Marca Teste');
 await confirm(db,campaign,'QA-EVENTPAY000001');await decide(db,campaign,'approve_campaign');
 const start=new Date(Date.now()+3600000).toISOString(),req=u(101);
 const args=[campaign.id,'Evento Aurora',start,null,req];
 await failure(()=>eventCall(db,accounts.outsider,'list'),'42501');
 await failure(()=>eventCall(db,accounts.buyer,'list',[],{session_id:null}),'42501');
 await failure(()=>eventCall(db,accounts.buyer,'list',[],{session_id:sessions[accounts.other]}),'42501');
 await failure(()=>eventCall(db,accounts.buyer,'list',[],{session_id:'malformed'}),'42501');
 await db.query("update auth.sessions set not_after=now()-interval '1 second' where id=$1",[sessions[accounts.buyer]]);
 await failure(()=>eventCall(db,accounts.buyer,'list'),'42501');
 await db.query("update auth.sessions set not_after=now()+interval '1 hour' where id=$1",[sessions[accounts.buyer]]);

 await failure(()=>eventCall(db,accounts.buyer,'schedule',args),'42501');
 await failure(()=>eventCall(db,accounts.admin,'schedule',args),'42501'); // no AAL2
 await failure(()=>eventCall(db,accounts.admin,'schedule',[campaign.id,'Evento Aurora',new Date(Date.now()+864000000).toISOString(),null,u(102)],adminClaims),'22023');
 await db.query("update auth.mfa_factors set status='unverified' where id=$1",[u(9998)]);
 await failure(()=>eventCall(db,accounts.admin,'schedule',args,adminClaims),'42501');
 assert.equal((await eventCall(db,accounts.admin,'list',[],adminClaims)).can_manage,false);
 await db.query("update auth.mfa_factors set status='verified' where id=$1",[u(9998)]);
 const event=await eventCall(db,accounts.admin,'schedule',args,adminClaims);
 assert.equal(event.simulated,true);
 const duplicate=await eventCall(db,accounts.admin,'schedule',args,adminClaims);
 assert.equal(duplicate.id,event.id);
 await failure(()=>eventCall(db,accounts.admin,'schedule',[campaign.id,'Outro nome',start,null,req],adminClaims),'22023');
 const recovered=await eventCall(db,accounts.admin,'lookup',[null,null,null,null,req],adminClaims);
 assert.equal(recovered.found,true);assert.equal(recovered.id,event.id);
 await failure(()=>eventCall(db,accounts.buyer,'lookup',[null,null,null,null,req]),'42501');
 const viewer=await eventCall(db,accounts.other,'list');
 assert.equal(viewer.can_manage,false);assert.equal(viewer.events.length,1);
 assert.equal(viewer.events[0].sponsor,'Marca Teste');assert.equal(viewer.campaigns.length,0);assert.equal(viewer.managed.length,0);
 const vip=await create(db,accounts.other,'vip-gold',103);await confirm(db,vip,'QA-EVENTVIP000001');
 assert.equal((await eventCall(db,accounts.other,'list')).events.length,0);
 await decide(db,campaign,'revoke');
 assert.equal((await eventCall(db,accounts.buyer,'list')).events.length,0);
 assert.equal((await eventCall(db,accounts.admin,'lookup',[null,null,null,null,req],adminClaims)).found,true);
 await eventCall(db,accounts.admin,'cancel',[null,null,null,event.id],adminClaims);
 assert.equal((await eventCall(db,accounts.admin,'lookup',[null,null,null,null,req],adminClaims)).cancelled,true);
 await failure(()=>as(db,'authenticated',accounts.buyer,{},'select * from monetizacao_beta.events'),'42501');
});
