import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createIdentityIntake,normalizeIdentityDecision,normalizedIdentityStatus,identityTransition} from '../server/identity-provider-intake.mjs';
const T=1760000000000, secret=Buffer.alloc(32,17);
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const attempt={current:true,case_id:id(1),user_id:id(2),provider:'synthetic',provider_session_id:'session_123',subject_ref:'subject_123',flow_version:'version_123',environment:'production',decision_scope:'identity',created_at:T-10000};
const remote={provider:attempt.provider,session_id:attempt.provider_session_id,subject_ref:attempt.subject_ref,flow_version:attempt.flow_version,environment:attempt.environment,decision_scope:attempt.decision_scope,revision:1,observed_at:T-1000,valid_until:T+60000,provider_outcome:'completed',adult_confirmed:true,holder_confirmed:true,registry_match_confirmed:true,document_confirmed:null,liveness_confirmed:true,face_match_confirmed:true};
const sign=(body={event_id:'event_123',session_id:attempt.provider_session_id},stamp=String(T))=>{
 const raw=Buffer.from(JSON.stringify(body));return {raw,stamp,signature:'sha256='+createHmac('sha256',secret).update(stamp+'.').update(raw).digest('hex')};
};
function harness({a=attempt,r=remote,lookup}={}){
 let currentAttempt=a,decision=null,reads=0,writes=0;const events=new Map();
 const repo={
  async lookupAttempt(){return currentAttempt},
  async commit({eventId,attempt:a,decision:next}){
   writes++;
   if(currentAttempt?.case_id!==a.case_id||currentAttempt.current!==true)return 'conflict';
   if(events.has(eventId)){
    const old=events.get(eventId);return old.case_id===next.case_id&&old.provider_session_id===next.provider_session_id?'duplicate':'conflict';
   }
   const action=identityTransition(decision,next);
   if(action==='reject')return 'conflict';
   if(action==='apply')decision=next;
   events.set(eventId,next);return action==='apply'?'applied':action;
  }
 };
 const intake=createIdentityIntake({enabled:true,secret,provider:a.provider,environment:a.environment,repo,now:()=>T,lookupDecision:async x=>{reads++;return lookup?lookup(x):r;}});
 return {intake,get decision(){return decision},get reads(){return reads},get writes(){return writes},replace(a){currentAttempt=a}};
}
test('identity bridge is closed by default and rejects an undersized key',async()=>{
 assert.deepEqual(await createIdentityIntake()(),{status:503});
 assert.throws(()=>createIdentityIntake({enabled:true,secret:Buffer.alloc(4)}));
});
test('signed opaque event fetches authoritative decision and persists only normalized fields',async()=>{
 const h=harness({r:{...remote,raw_private_field:'not retained'}});
 assert.deepEqual(await h.intake(sign()),{status:200});assert.equal(h.reads,1);assert.equal(h.decision.access_status,'verified');assert.equal(h.decision.raw_private_field,undefined);
});
test('forged, tampered, stale and oversized events never query provider',async()=>{
 const h=harness();const invalid=[{...sign(),signature:'sha256='+'0'.repeat(64)},sign(undefined,String(T-300001)),sign(undefined,String(T+300001)),{...sign(),raw:Buffer.alloc(4097)}, {...sign(),raw:Buffer.from('{}')}];
 for(const event of invalid)assert.deepEqual(await h.intake(event),{status:401});assert.equal(h.reads,0);assert.equal(h.writes,0);
});
test('signed browser claims or extra fields cannot influence the decision',async()=>{
 const h=harness();assert.deepEqual(await h.intake(sign({event_id:'event_123',session_id:'session_123',adult_confirmed:true})),{status:400});assert.equal(h.reads,0);
});
test('missing, replaced or cross-environment attempts cannot bind a webhook',async()=>{
 const h=harness();h.replace({...attempt,current:false});assert.equal((await h.intake(sign())).status,409);
 h.replace({...attempt,environment:'sandbox'});assert.equal((await h.intake(sign())).status,409);assert.equal(h.reads,0);
});
for(const [field,value] of [['subject_ref','other_123'],['session_id','other_123'],['flow_version','wrong_123'],['environment','sandbox'],['decision_scope','age'],['revision',0],['observed_at',T+1],['adult_confirmed','true']]){
 test('authoritative response rejects mismatched or malformed '+field,async()=>{
  const h=harness({r:{...remote,[field]:value}});assert.equal((await h.intake(sign())).status,503);assert.equal(h.writes,0);
 });
}
test('sandbox never verifies access, even with all positive flags',async()=>{
 const h=harness({a:{...attempt,environment:'sandbox'},r:{...remote,environment:'sandbox'}});assert.equal((await h.intake(sign())).status,200);assert.equal(h.decision.access_status,'test_only');
});
test('age-only decision cannot authorize creator; unconfirmed holder, selfie or registry fail closed',()=>{
 const age=normalizeIdentityDecision({...attempt,decision_scope:'age'},{...remote,decision_scope:'age'},T);
 assert.equal(age.access_status,'age_verified');
 for(const patch of [{holder_confirmed:false},{liveness_confirmed:null},{face_match_confirmed:false},{registry_match_confirmed:false}])assert.equal(normalizeIdentityDecision(attempt,{...remote,...patch},T).access_status,'review_required');
});
test('expired, revoked or manually denied decisions cannot count as current identity',()=>{
 const d=normalizeIdentityDecision(attempt,remote,T);assert.equal(normalizedIdentityStatus(d,T+60000),'expired');
 assert.equal(normalizedIdentityStatus({...d,provider_outcome:'revoked'},T),'expired');
 assert.equal(normalizedIdentityStatus({...d,review_action:'deny'},T),'denied');
 assert.equal(normalizedIdentityStatus({...d,valid_until:null},T),'expired');
});
test('same revision is immutable, independent of serialization order and derived status',()=>{
 const d=normalizeIdentityDecision(attempt,remote,T);
 assert.equal(identityTransition(Object.fromEntries(Object.entries(d).reverse()),{...d,access_status:'expired'}),'duplicate');
 assert.equal(identityTransition(d,{...d,holder_confirmed:false}),'reject');
 assert.equal(identityTransition({...d,review_action:'deny'},{...d,revision:2}),'reject');
 assert.equal(identityTransition(d,{...d,provider:'another',revision:2}),'reject');
});
test('replayed event never duplicates an applied decision; older revision cannot overwrite newer',async()=>{
 let result={...remote,revision:3};const h=harness({lookup:()=>result});assert.equal((await h.intake(sign())).status,200);
 assert.equal((await h.intake(sign())).status,200);result={...remote,revision:1};
 assert.equal((await h.intake(sign({event_id:'event_456',session_id:'session_123'}))).status,200);assert.equal(h.decision.revision,3);
});
test('terminal revocation cannot be resurrected by a newer event',async()=>{
 let result={...remote,provider_outcome:'revoked'};const h=harness({lookup:()=>result});
 assert.equal((await h.intake(sign())).status,200);result={...remote,revision:2};
 assert.equal((await h.intake(sign({event_id:'event_456',session_id:'session_123'}))).status,409);assert.equal(h.decision.access_status,'expired');
});
test('concurrent out-of-order provider responses cannot regress the current revision',async()=>{
 let release;const wait=new Promise(r=>{release=r});let call=0;
 const h=harness({lookup:async()=>++call===1?(await wait,remote):{...remote,revision:2}});
 const older=h.intake(sign());await new Promise(r=>setImmediate(r));
 assert.equal((await h.intake(sign({event_id:'event_456',session_id:'session_123'}))).status,200);release();assert.equal((await older).status,200);assert.equal(h.decision.revision,2);
});
test('attempt superseded while provider call is in flight cannot commit',async()=>{
 let release;const wait=new Promise(r=>{release=r});const h=harness({lookup:async()=>{await wait;return remote;}});
 const task=h.intake(sign());await new Promise(r=>setImmediate(r));h.replace({...attempt,case_id:id(7)});release();assert.equal((await task).status,409);assert.equal(h.decision,null);
});
