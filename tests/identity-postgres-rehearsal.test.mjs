import test from 'node:test';
import assert from 'node:assert/strict';
import {createSandboxPostgresIdentityRepository} from '../server/identity-postgres-rehearsal.mjs';
import {createIdentityIntake,normalizeIdentityDecision,identityTransition} from '../server/identity-provider-intake.mjs';
import {createHmac} from 'node:crypto';
const T=1760000000000;
const a={case_id:'00000000-0000-4000-8000-000000000001',user_id:'00000000-0000-4000-8000-000000000002',provider:'synthetic',environment:'sandbox',provider_session_id:'session_001',subject_ref:'subject_001',flow_version:'version_001',decision_scope:'identity',created_at:T-1000,current:true};
const remote={provider:a.provider,session_id:a.provider_session_id,subject_ref:a.subject_ref,flow_version:a.flow_version,environment:a.environment,decision_scope:a.decision_scope,provider_outcome:'completed',revision:1,observed_at:T-500,valid_until:T+60000,adult_confirmed:true,registry_match_confirmed:true,holder_confirmed:true,document_confirmed:null,liveness_confirmed:true,face_match_confirmed:true};
const decision=normalizeIdentityDecision(a,remote,T);
const setup=handler=>{const calls=[];const repo=createSandboxPostgresIdentityRepository({enabled:true,now:()=>T,query:async(sql,params)=>{calls.push({sql,params});return {rows:handler(sql,params)};}});return {calls,repo};};
test('sandbox repository is disabled unless explicitly configured',async()=>{
 await assert.rejects(createSandboxPostgresIdentityRepository().registerAttempt(a));
 assert.throws(()=>createSandboxPostgresIdentityRepository({enabled:true}));
});
test('register uses only validated opaque and account fields as parameters',async()=>{
 const {calls,repo}=setup(()=>[{result:'applied'}]);assert.equal(await repo.registerAttempt({...a,raw_payload:'never saved'}),'applied');
 assert.equal(calls[0].params.length,8);assert.match(calls[0].sql,/register_attempt\(\$1,\$2,\$3,\$4,\$5,\$6,\$7,\$8\)/);assert.ok(!calls[0].params.includes('never saved'));
});
test('production, malformed identifiers, and mismatched cases never reach database',async()=>{
 const {calls,repo}=setup(()=>[{result:'applied'}]);
 assert.equal(await repo.registerAttempt({...a,environment:'production'}),'conflict');
 assert.equal(await repo.registerAttempt({...a,subject_ref:"xyz'; drop table"}),'conflict');
 assert.equal(await repo.lookupAttempt({provider:'synthetic',environment:'production',sessionId:'session_001'}),null);
 assert.equal(await repo.commit({eventId:'event_001',attempt:a,decision:{...decision,user_id:a.case_id}}),'conflict');
 assert.equal(calls.length,0);
});
test('lookup binds exact current attempt and normalizes bigint timestamp',async()=>{
 const {repo,calls}=setup(()=>[{...a,created_at:String(a.created_at),raw_payload:'hidden'}]);
 const result=await repo.lookupAttempt({provider:a.provider,environment:a.environment,sessionId:a.provider_session_id});
 assert.equal(result.created_at,a.created_at);assert.equal(result.raw_payload,undefined);
 assert.deepEqual(calls[0].params,[a.provider,a.environment,a.provider_session_id]);
});
test('lookup rejects superseded or wrong session before normalization',async()=>{
 for(const row of [{...a,current:false},{...a,provider_session_id:'session_999'}]){
  const {repo}=setup(()=>[row]);assert.equal(await repo.lookupAttempt({provider:a.provider,environment:'sandbox',sessionId:a.provider_session_id}),null);
 }
});
test('commit sends exactly nineteen typed parameters and ignores derived status/raw content',async()=>{
 const {repo,calls}=setup(()=>[{result:'applied'}]);
 assert.equal(await repo.commit({eventId:'event_001',attempt:a,decision:{...decision,access_status:'verified',raw_payload:'never saved'}}),'applied');
 assert.ok(calls[0].sql.includes('$19'));assert.equal(calls[0].params.length,19);assert.equal(calls[0].params[4],'sandbox');
 assert.ok(!calls[0].params.includes('verified'));assert.ok(!calls[0].params.includes('never saved'));
});
test('signed bridge and sandbox SQL adapter share compatible contracts',async()=>{
 const {repo,calls}=setup(sql=>sql.includes('as current')?[a]:[{result:'applied'}]);
 const secret=Buffer.alloc(32,7);
 const intake=createIdentityIntake({enabled:true,secret,provider:a.provider,environment:'sandbox',lookupDecision:async()=>remote,repo,now:()=>T});
 const raw=Buffer.from(JSON.stringify({event_id:'event_001',session_id:a.provider_session_id})),stamp=String(T);
 const signature='sha256='+createHmac('sha256',secret).update(stamp+'.').update(raw).digest('hex');
 assert.equal((await intake({raw,stamp,signature})).status,200);assert.equal(calls.length,2);
});
test('database sandbox read can never yield production access',async()=>{
 const {repo}=setup(()=>[{...a,...decision,observed_at:String(decision.observed_at),valid_until:String(decision.valid_until),access_status:'verified'}]);
 assert.equal(await repo.readStatus(a.user_id),'test_only');
});
test('unknown database response fails closed',async()=>{
 const {repo}=setup(()=>[{result:'verified'}]);await assert.rejects(repo.registerAttempt(a));
});
test('a negative age result cannot be reversed in the same identity attempt',()=>{
 const d={...decision,adult_confirmed:false};
 assert.equal(identityTransition(d,{...decision,revision:2}),'reject');
});
