// Server-only reference for future live media/SFU authorization. Disabled by default.
// Grants are scoped to a single verified session and short lease. No actual SFU,
// provider credentials, live payment or publishing route exists here.
import {normalizedIdentityStatus} from './identity-provider-intake.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const id=v=>typeof v==='string'&&uuid.test(v);
const safeTime=v=>Number.isSafeInteger(v)&&v>=0;
const current=(at,until,now)=>safeTime(at)&&safeTime(until)&&at<=now&&now<until;
const DENY=Object.freeze({allowed:false}),roles=new Set(['publisher','viewer']);
const validSession=(s,now)=>s?.environment==='production'&&s.revoked===false&&id(s.userId)&&id(s.sessionId)&&current(s.authenticatedAt,s.expiresAt,now);
function identityFor(identities,user,now,full){
 if(!Array.isArray(identities))return null;
 const rows=identities.filter(x=>x?.user_id===user);if(rows.length!==1)return null;
 const x=rows[0];if(!id(x.case_id)||x.revoked!==false||!current(x.observed_at,x.valid_until,now))return null;
 const status=normalizedIdentityStatus(x,now);
 return (full?status==='verified':['verified','age_verified'].includes(status))?x:null;
}
const validRev=v=>Number.isSafeInteger(v)&&v>=1;
function sameRoom(x,room,policy){return x?.broadcastId===room.id&&x.revision===room.revision&&x.policyVersion===policy;}
export function evaluateLiveAdmission(facts,{session,broadcastId,role,policyVersion,now}={}){
 try{
  if(facts?.environment!=='production'||facts.gate!==true||!safeTime(now)||!validSession(session,now)||!id(broadcastId)||!roles.has(role)||typeof policyVersion!=='string'||!policyVersion)return DENY;
  const {room,identities,consents,manifest,moderation,access}=facts;
  // First release is free-only: Premium and live gifts retain independent commercial holds.
  if(!room||room.id!==broadcastId||room.mode!=='free'||room.revoked!==false||room.ended!==false||!id(room.hostId)||!validRev(room.revision)||!safeTime(room.createdAt)||room.createdAt>now||!id(room.providerRoomId))return DENY;
  if(role==='publisher'&&(!['prepared','live'].includes(room.state)||room.hostId!==session.userId))return DENY;
  if(role==='viewer'&&(room.state!=='live'||room.hostId===session.userId||room.transportState!=='active'||!current(room.lastMediaAt,room.lastMediaAt+10000,now)))return DENY;
  if(!access||access.userId!==session.userId||access.sessionId!==session.sessionId||access.broadcastId!==broadcastId||access.revision!==room.revision||access.blocked!==false||access.banned!==false||access.suspended!==false||access.allowed!==true)return DENY;
  const actor=identityFor(identities,session.userId,now,role==='publisher');
  if(!actor)return DENY;
  if(!sameRoom(manifest,room,policyVersion)||manifest.complete!==true||manifest.decision!=='approved'||manifest.revoked!==false||!current(manifest.reviewedAt,manifest.expiresAt,now)||manifest.reviewedAt<room.createdAt||!Array.isArray(manifest.participantIds)||manifest.participantIds.length<1||manifest.participantIds.length>20)return DENY;
  const people=new Set(manifest.participantIds);
  if(people.size!==manifest.participantIds.length||!people.has(room.hostId)||[...people].some(x=>!id(x)))return DENY;
  // Viewer is not allowed to become a co-publisher in this initial one-host release.
  if(role==='viewer'&&people.has(session.userId))return DENY;
  const independent=r=>id(r?.reviewerId)&&r.role==='moderator'&&r.aal==='aal2'&&!people.has(r.reviewerId)&&r.reviewerId!==session.userId;
  if(!independent(manifest)||!sameRoom(moderation,room,policyVersion)||moderation.decision!=='approved'||moderation.revoked!==false||moderation.active!==true||!independent(moderation)||!current(moderation.reviewedAt,moderation.expiresAt,now)||moderation.reviewedAt<room.createdAt||!current(moderation.heartbeatAt,moderation.heartbeatAt+10000,now))return DENY;
  if(!Array.isArray(consents)||consents.length!==people.size)return DENY;
  let expiresAt=Math.min(now+10000,session.expiresAt,actor.valid_until,manifest.expiresAt,moderation.expiresAt,moderation.heartbeatAt+10000,role==='viewer'?room.lastMediaAt+10000:Number.MAX_SAFE_INTEGER);
  for(const person of people){
   const verified=identityFor(identities,person,now,true),entries=consents.filter(c=>c?.participantId===person);
   if(!verified||entries.length!==1)return DENY;
   const c=entries[0];
   if(!sameRoom(c,room,policyVersion)||c.identityCaseId!==verified.case_id||c.decision!=='granted'||c.scope!=='live_broadcast'||c.independentlyConfirmed!==true||c.revoked!==false||!current(c.consentedAt,c.expiresAt,now)||c.consentedAt<room.createdAt)return DENY;
   expiresAt=Math.min(expiresAt,verified.valid_until,c.expiresAt);
  }
  if(expiresAt<=now)return DENY;
  return Object.freeze({allowed:true,broadcastId,providerRoomId:room.providerRoomId,userId:session.userId,sessionId:session.sessionId,role,revision:room.revision,scope:role==='publisher'?'live_publish':'live_subscribe',expiresAt});
 }catch{return DENY;}
}
const bindings=['broadcastId','providerRoomId','userId','sessionId','role','revision','scope'];
const same=(a,b)=>a?.allowed===true&&b?.allowed===true&&bindings.every(k=>a[k]===b[k]);
const validGrant=(g,a,now)=>g&&id(g.grantId)&&bindings.every(k=>g[k]===a[k])&&typeof g.token==='string'&&/^[A-Za-z0-9._~-]{1,8192}$/.test(g.token)&&safeTime(g.expiresAt)&&g.expiresAt<=a.expiresAt&&g.expiresAt>now&&g.leaseEnforced===true;
export function createLiveAdmission({enabled=false,verifySession,loadFacts,issueGrant,revokeGrant,policyVersion,now=()=>Date.now()}={}){
 if(enabled===true&&([verifySession,loadFacts,issueGrant,revokeGrant].some(x=>typeof x!=='function')||typeof policyVersion!=='string'||!policyVersion))throw Error('Live admission unavailable');
 async function authorize(credential,broadcastId,role){
  if(typeof credential!=='string'||credential.length<1||credential.length>8192||!id(broadcastId)||!roles.has(role))return DENY;
  const session=await verifySession(credential);if(!validSession(session,now()))return DENY;
  const facts=await loadFacts({userId:session.userId,sessionId:session.sessionId,broadcastId,role});
  return evaluateLiveAdmission(facts,{session,broadcastId,role,policyVersion,now:now()});
 }
 async function revoke(g){if(id(g?.grantId))await revokeGrant(g.grantId);}
 return async function admit({credential,broadcastId,role}={}){
  if(enabled!==true)return DENY;
  let grant;
  try{
   const first=await authorize(credential,broadcastId,role);if(!first.allowed)return DENY;
   // Grant must be revocable and enforce lease expiry at the SFU, not just in the browser.
   grant=await issueGrant(first);
   if(!validGrant(grant,first,now())){await revoke(grant);return DENY;}
   const second=await authorize(credential,broadcastId,role);
   if(!same(first,second)||!validGrant(grant,second,now())||first.expiresAt<=now()){await revoke(grant);return DENY;}
   return Object.freeze({...Object.fromEntries(bindings.map(k=>[k,grant[k]])),grantId:grant.grantId,token:grant.token,leaseEnforced:true,expiresAt:grant.expiresAt,allowed:true});
  }catch{try{await revoke(grant);}catch{}return DENY;}
 };
}
