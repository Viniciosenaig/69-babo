import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateLiveAdmission,createLiveAdmission} from '../server/live-admission.mjs';
const T=1760000000000,until=T+60000,policy='live-candidate-v1';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [broadcastId,providerRoomId,host,viewer,participant,moderator,hostSession,viewerSession,grantId]=Array.from({length:9},(_,i)=>id(i+1));
const age=(userId,n,decision_scope='identity')=>({case_id:id(n),user_id:userId,environment:'production',decision_scope,provider_outcome:'completed',adult_confirmed:true,holder_confirmed:true,registry_match_confirmed:true,document_confirmed:null,liveness_confirmed:true,face_match_confirmed:true,observed_at:T-8000,valid_until:until,revoked:false});
const session=(role='viewer')=>({userId:role==='publisher'?host:viewer,sessionId:role==='publisher'?hostSession:viewerSession,environment:'production',authenticatedAt:T-5000,expiresAt:until,revoked:false});
const context=(role='viewer')=>({broadcastId,role,session:session(role),now:T,policyVersion:policy});
function fixture(role='viewer'){
 const s=session(role),same={broadcastId,revision:1,policyVersion:policy},review={...same,decision:'approved',reviewedAt:T-4000,expiresAt:until,reviewerId:moderator,role:'moderator',aal:'aal2',revoked:false};
 return {gate:true,environment:'production',room:{id:broadcastId,providerRoomId,hostId:host,mode:'free',revoked:false,ended:false,state:role==='publisher'?'prepared':'live',revision:1,createdAt:T-6000,transportState:'active',lastMediaAt:T-500},identities:[age(host,21),age(viewer,22,'age'),age(participant,23)],manifest:{...review,complete:true,participantIds:[host,participant]},moderation:{...review,active:true,heartbeatAt:T-1000},access:{userId:s.userId,sessionId:s.sessionId,broadcastId,revision:1,allowed:true,blocked:false,banned:false,suspended:false},consents:[host,participant].map((person,i)=>({...same,participantId:person,identityCaseId:id(i===0?21:23),decision:'granted',scope:'live_broadcast',independentlyConfirmed:true,revoked:false,consentedAt:T-5000,expiresAt:until}))};
}
test('publisher prepared and viewer actively streaming have strictly different scopes',()=>{
 const publisher=evaluateLiveAdmission(fixture('publisher'),context('publisher')),audience=evaluateLiveAdmission(fixture(),context());
 assert.equal(publisher.scope,'live_publish');assert.equal(audience.scope,'live_subscribe');
 assert.equal(publisher.userId,host);assert.equal(audience.userId,viewer);assert.equal(audience.expiresAt,T+9000);
});
for(const [name,mutate] of [
 ['gate closed',f=>f.gate=false],['sandbox',f=>f.environment='sandbox'],['Premium held',f=>f.room.mode='premium'],
 ['ended room',f=>f.room.ended=true],['revoked room',f=>f.room.revoked=true],['preview only',f=>f.room.state='prepared'],
 ['transport not active',f=>f.room.transportState='waiting'],['stale publisher media heartbeat',f=>f.room.lastMediaAt=T-10000],
 ['wrong room',f=>f.room.id=id(99)],['different provider room missing',f=>delete f.room.providerRoomId],['stale admission revision',f=>f.access.revision=2],
 ['blocked account',f=>f.access.blocked=true],['banned account',f=>f.access.banned=true],['suspended account',f=>f.access.suspended=true],
 ['wrong session',f=>f.access.sessionId=hostSession],['missing viewer age evidence',f=>f.identities[1].adult_confirmed=null],
 ['viewer sandbox identity',f=>f.identities[1].environment='sandbox'],['host age-only',f=>f.identities[0].decision_scope='age'],
 ['participant not verified',f=>f.identities[2].liveness_confirmed=false],['participant decision revoked',f=>f.identities[2].revoked=true],
 ['expired identity',f=>f.identities[0].valid_until=T],['duplicate identity',f=>f.identities.push(f.identities[0])],
 ['incomplete participants',f=>f.manifest.complete=false],['host omitted',f=>f.manifest.participantIds=[participant]],
 ['viewer appears as publisher',f=>f.manifest.participantIds=[host,viewer]],['duplicate participant',f=>f.manifest.participantIds=[host,host]],
 ['missing consent',f=>f.consents.pop()],['consent revoked',f=>f.consents[1].revoked=true],['consent not independent',f=>f.consents[1].independentlyConfirmed=false],
 ['consent wrong room revision',f=>f.consents[1].revision=2],['consent wrong case',f=>f.consents[1].identityCaseId=id(99)],
 ['consent for a different purpose',f=>f.consents[1].scope='private_paid_chat'],['expired consent',f=>f.consents[0].expiresAt=T],
 ['unapproved moderation',f=>f.moderation.decision='pending'],['moderator unavailable',f=>f.moderation.active=false],
 ['stale moderation heartbeat',f=>f.moderation.heartbeatAt=T-10000],['weak authentication',f=>f.moderation.aal='aal1'],['participant self-review',f=>f.moderation.reviewerId=participant],
 ['viewer reviewing own access',f=>f.moderation.reviewerId=viewer],['different policy',f=>f.moderation.policyVersion='old']
])test('denies '+name,()=>{const f=fixture();mutate(f);assert.deepEqual(evaluateLiveAdmission(f,context()),{allowed:false});});
test('publisher is host only, no owner or client-declared bypass',()=>{
 const c=context('publisher');c.session={...c.session,userId:viewer};assert.deepEqual(evaluateLiveAdmission(fixture('publisher'),c),{allowed:false});
 assert.deepEqual(evaluateLiveAdmission(fixture(),{...context(),role:'owner'}),{allowed:false});
});
test('lease ends at earliest evidence expiry across participants and moderation',()=>{
 const f=fixture();f.consents[1].expiresAt=T+25;assert.equal(evaluateLiveAdmission(f,context()).expiresAt,T+25);
});
const grant=a=>({...a,grantId,token:'synthetic.scoped.token',leaseEnforced:true});
test('server disabled by default and refuses expired session without loading facts',async()=>{
 assert.deepEqual(await createLiveAdmission()({}),{allowed:false});
 let loads=0;
 const a=createLiveAdmission({enabled:true,policyVersion:policy,now:()=>T,verifySession:async()=>({...session(),expiresAt:T}),loadFacts:async()=>{loads++;return fixture();},issueGrant:async()=>assert.fail(),revokeGrant:async()=>{}});
 assert.deepEqual(await a({credential:'synthetic',broadcastId,role:'viewer'}),{allowed:false});assert.equal(loads,0);
});
const call={credential:'synthetic',broadcastId,role:'viewer'};
test('issues a role-scoped grant and rechecks authorization before delivery',async()=>{
 let loads=0,revokes=0;
 const a=createLiveAdmission({enabled:true,policyVersion:policy,now:()=>T,verifySession:async()=>session(),loadFacts:async()=>{loads++;return fixture();},issueGrant:async a=>({...grant(a),internal:'not exposed'}),revokeGrant:async()=>{revokes++;}});
 const result=await a(call);assert.equal(result.allowed,true);assert.equal(result.scope,'live_subscribe');assert.equal(result.internal,undefined);assert.equal(loads,2);assert.equal(revokes,0);
});
for(const [name,mutate] of [['role escalation',g=>g.role='publisher'],['provider room substitution',g=>g.providerRoomId=id(99)],['lease not enforced',g=>g.leaseEnforced=false],['long lease',g=>g.expiresAt=T+20000],['session substitution',g=>g.sessionId=hostSession]]){
 test('revokes grant on '+name,async()=>{
  const revoked=[];const a=createLiveAdmission({enabled:true,policyVersion:policy,now:()=>T,verifySession:async()=>session(),loadFacts:async()=>fixture(),issueGrant:async d=>{const g=grant(d);mutate(g);return g;},revokeGrant:async x=>revoked.push(x)});
  assert.deepEqual(await a(call),{allowed:false});assert.deepEqual(revoked,[grantId]);
 });
}
for(const [name,mutate] of [['consent withdrawal',f=>f.consents[0].revoked=true],['suspended moderator',f=>f.moderation.active=false],['room changed',f=>f.room.revision=2],['shortened evidence lease',f=>f.consents[1].expiresAt=T+2]]){
 test('revokes newly minted grant on concurrent '+name,async()=>{
  const f=fixture(),revoked=[];const a=createLiveAdmission({enabled:true,policyVersion:policy,now:()=>T,verifySession:async()=>session(),loadFacts:async()=>f,issueGrant:async d=>{mutate(f);return grant(d);},revokeGrant:async x=>revoked.push(x)});
  assert.deepEqual(await a(call),{allowed:false});assert.deepEqual(revoked,[grantId]);
 });
}
test('revoked session on second check cancels the provider grant',async()=>{
 let checks=0;const revoked=[];const a=createLiveAdmission({enabled:true,policyVersion:policy,now:()=>T,verifySession:async()=>({...session(),revoked:++checks>1}),loadFacts:async()=>fixture(),issueGrant:async d=>grant(d),revokeGrant:async x=>revoked.push(x)});
 assert.deepEqual(await a(call),{allowed:false});assert.deepEqual(revoked,[grantId]);
});
