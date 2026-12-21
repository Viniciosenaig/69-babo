// Server-only candidate: normalized INTERNAL bridge, not a vendor-specific webhook.
// No external provider configured; no CPF, date of birth, ID document, selfie or raw payload persisted.
import {createHmac,timingSafeEqual} from 'node:crypto';
const outcomes=new Set(['pending','completed','in_review','retry','denied','expired','revoked']);
const scopes=new Set(['age','identity']);
const environments=new Set(['sandbox','production']);
const flags=['adult_confirmed','registry_match_confirmed','holder_confirmed','document_confirmed','liveness_confirmed','face_match_confirmed'];
const opaque=/^[A-Za-z0-9_-]{8,150}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const terminal=new Set(['revoked','expired','denied','retry']);
const refuse=()=>new Error('Decisão de identidade indisponível.');
const safeTime=n=>Number.isSafeInteger(n)&&n>=0;
const isOpaque=v=>typeof v==='string'&&opaque.test(v);
const isId=v=>typeof v==='string'&&uuid.test(v);
export function normalizedIdentityStatus(record,now){
 if(!record||!environments.has(record.environment)||!outcomes.has(record.provider_outcome)||!scopes.has(record.decision_scope)||!safeTime(now)||!safeTime(record.observed_at)||record.observed_at>now)return 'review_required';
 if(record.environment!=='production')return 'test_only';
 if(['expired','revoked'].includes(record.provider_outcome))return 'expired';
 if(record.adult_confirmed===false||record.provider_outcome==='denied'||record.review_action==='deny')return 'denied';
 if(record.review_action==='retry'||record.provider_outcome==='retry')return 'retry_required';
 if(record.provider_outcome==='pending')return 'pending';
 if(record.provider_outcome!=='completed')return 'review_required';
 if(!safeTime(record.valid_until)||record.valid_until<=record.observed_at||record.valid_until<=now)return 'expired';
 if(record.adult_confirmed!==true||record.holder_confirmed!==true)return 'review_required';
 if(record.decision_scope==='age')return record.registry_match_confirmed===true?'age_verified':'review_required';
 return (record.document_confirmed===true||record.registry_match_confirmed===true)&&record.liveness_confirmed===true&&record.face_match_confirmed===true?'verified':'review_required';
}
export function normalizeIdentityDecision(attempt,remote,now){
 if(!attempt||!remote||!safeTime(now)||!isId(attempt.user_id)||!isId(attempt.case_id)||
    !isOpaque(attempt.provider_session_id)||!isOpaque(attempt.subject_ref)||!isOpaque(attempt.flow_version)||
    !environments.has(attempt.environment)||!scopes.has(attempt.decision_scope)||
    typeof attempt.provider!=='string'||!/^[a-z0-9_-]{1,40}$/.test(attempt.provider)||
    remote.provider!==attempt.provider||remote.session_id!==attempt.provider_session_id||remote.environment!==attempt.environment||
    remote.subject_ref!==attempt.subject_ref||remote.flow_version!==attempt.flow_version||remote.decision_scope!==attempt.decision_scope||
    !outcomes.has(remote.provider_outcome)||!Number.isSafeInteger(remote.revision)||remote.revision<1||
    !safeTime(remote.observed_at)||remote.observed_at>now||remote.observed_at<attempt.created_at||!safeTime(attempt.created_at))throw refuse();
 if(remote.valid_until!==null&&(!safeTime(remote.valid_until)||remote.valid_until<=remote.observed_at))throw refuse();
 if(flags.some(k=>remote[k]!==null&&typeof remote[k]!=='boolean'))throw refuse();
 const clean={case_id:attempt.case_id,user_id:attempt.user_id,provider:attempt.provider,provider_session_id:attempt.provider_session_id,
  environment:attempt.environment,decision_scope:attempt.decision_scope,provider_outcome:remote.provider_outcome,
  revision:remote.revision,observed_at:remote.observed_at,valid_until:remote.valid_until,
  ...Object.fromEntries(flags.map(k=>[k,remote[k]]))};
 return Object.freeze({...clean,access_status:normalizedIdentityStatus(clean,now)});
}
function authenticated(raw,stamp,signature,secret,now){
 if(!Buffer.isBuffer(raw)||raw.length<1||raw.length>4096||typeof stamp!=='string'||!/^\d{10,13}$/.test(stamp)||
    !safeTime(Number(stamp))||Math.abs(now-Number(stamp))>300000||
    typeof signature!=='string'||!/^sha256=[0-9a-f]{64}$/.test(signature))return false;
 const expected=createHmac('sha256',secret).update(stamp+'.').update(raw).digest();
 return timingSafeEqual(expected,Buffer.from(signature.slice(7),'hex'));
}
// Production implementation of repo.commit must provide one atomic transaction with current-attempt
// binding, unique event receipt, revision monotonicity, and terminal-state protection.
export function identityTransition(current,next){
 if(!next||!Number.isSafeInteger(next.revision)||next.revision<1)return 'reject';
 if(!current)return 'apply';
 if(current.provider!==next.provider||current.case_id!==next.case_id||current.user_id!==next.user_id||current.provider_session_id!==next.provider_session_id||current.environment!==next.environment||current.decision_scope!==next.decision_scope)return 'reject';
 if(next.revision===current.revision){
  // The authoritative provider revision must have immutable content, excluding derived access_status (which changes with time).
  const fields=Object.keys(next).filter(k=>k!=='access_status');
  return fields.every(k=>Object.hasOwn(current,k)&&Object.is(current[k],next[k]))?'duplicate':'reject';
 }
 if(next.revision<current.revision)return 'stale';
 if(next.observed_at<current.observed_at||terminal.has(current.provider_outcome)||current.adult_confirmed===false||['deny','retry'].includes(current.review_action))return 'reject';
 return 'apply';
}
export function createIdentityIntake({enabled=false,secret,provider,environment,lookupDecision,repo,now=()=>Date.now()}={}){
 if(enabled===true&&(!Buffer.isBuffer(secret)||secret.length<32||typeof provider!=='string'||!/^[a-z0-9_-]{1,40}$/.test(provider)||!environments.has(environment)||typeof lookupDecision!=='function'||typeof repo?.lookupAttempt!=='function'||typeof repo?.commit!=='function'))throw refuse();
 const signingKey=enabled===true?Buffer.from(secret):null;
 return async function intake({raw,stamp,signature}={}){
  if(enabled!==true)return Object.freeze({status:503});
  try{
   const time=now();if(!safeTime(time)||!authenticated(raw,stamp,signature,signingKey,time))return Object.freeze({status:401});
   const envelope=JSON.parse(raw.toString('utf8'));
   if(!envelope||typeof envelope!=='object'||Array.isArray(envelope)||Object.keys(envelope).sort().join(',')!=='event_id,session_id'||!isOpaque(envelope.event_id)||!isOpaque(envelope.session_id))return Object.freeze({status:400});
   const attempt=await repo.lookupAttempt({provider,environment,sessionId:envelope.session_id});
   if(!attempt||attempt.current!==true||attempt.provider!==provider||attempt.environment!==environment||attempt.provider_session_id!==envelope.session_id)return Object.freeze({status:409});
   // Signed notification alone is not proof: fetch the decision through the server's configured provider adapter.
   const remote=await lookupDecision({provider,environment,sessionId:attempt.provider_session_id,flowVersion:attempt.flow_version});
   const normalized=normalizeIdentityDecision(attempt,remote,now());
   const committed=await repo.commit({eventId:envelope.event_id,attempt,decision:normalized});
   if(!['applied','duplicate','stale'].includes(committed))return Object.freeze({status:409});
   return Object.freeze({status:200});
  }catch{return Object.freeze({status:503});}
 };
}
