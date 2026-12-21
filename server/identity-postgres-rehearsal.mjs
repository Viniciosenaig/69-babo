// Server-only sandbox repository for the rolled-back PostgreSQL design.
// Inject a trusted parameterized driver query function; no credentials, no driver
// dependency, and no actual production connection or access grant.
import {normalizeIdentityDecision,normalizedIdentityStatus} from './identity-provider-intake.mjs';
const providerPattern=/^[a-z0-9_-]{1,40}$/,opaque=/^[A-Za-z0-9_-]{8,150}$/,uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const is=(r,v)=>typeof v==='string'&&r.test(v);
const integer=v=>{if(typeof v==='string'&&!/^\d{1,16}$/.test(v))throw Error('Invalid timestamp');const n=typeof v==='number'||typeof v==='string'?Number(v):NaN;if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid timestamp');return n;};
const attemptFields=['case_id','user_id','provider','environment','provider_session_id','subject_ref','flow_version','decision_scope'];
const validAttempt=a=>a?.environment==='sandbox'&&is(uuid,a.case_id)&&is(uuid,a.user_id)&&is(providerPattern,a.provider)&&is(opaque,a.provider_session_id)&&is(opaque,a.subject_ref)&&is(opaque,a.flow_version)&&['age','identity'].includes(a.decision_scope);
const columns=attemptFields.join(', ');
const flags=['adult_confirmed','registry_match_confirmed','holder_confirmed','document_confirmed','liveness_confirmed','face_match_confirmed'];
const resultStates=new Set(['applied','duplicate','stale','conflict']);
const argumentsSQL=n=>Array.from({length:n},(_,i)=>'$'+(i+1)).join(',');
const error=()=>new Error('Repositório de identidade sandbox indisponível.');
export function createSandboxPostgresIdentityRepository({enabled=false,query,now=()=>Date.now()}={}){
 if(enabled===true&&typeof query!=='function')throw error();
 async function rows(sql,params){
  if(enabled!==true)throw error();
  const result=await query(sql,params);
  if(!Array.isArray(result?.rows)||result.rows.length>1)throw error();
  return result.rows;
 }
 async function operation(sql,params){
  const [row]=await rows(sql,params);
  if(!resultStates.has(row?.result))throw error();
  return row.result;
 }
 return Object.freeze({
  async registerAttempt(a){
   // Never create from a browser callback. Caller must authenticate account and
   // bind a server-created provider session to an opaque subject before use.
   if(!validAttempt(a))return 'conflict';
   return operation('select babo_identity_intake_draft.register_attempt('+argumentsSQL(8)+') as result',attemptFields.map(k=>a[k]));
  },
  async lookupAttempt({provider,environment,sessionId}={}){
   if(environment!=='sandbox'||!is(providerPattern,provider)||!is(opaque,sessionId))return null;
   const [row]=await rows('select '+columns+', created_at, (superseded_at is null) as current from babo_identity_intake_draft.attempts where provider=$1 and environment=$2 and provider_session_id=$3',[provider,environment,sessionId]);
   if(!row)return null;
   if(!validAttempt(row)||row.provider!==provider||row.environment!==environment||row.provider_session_id!==sessionId||row.current!==true)return null;
   return Object.freeze({...Object.fromEntries(attemptFields.map(k=>[k,row[k]])),created_at:integer(row.created_at),current:true});
  },
  async commit({eventId,attempt,decision}={}){
   if(!is(opaque,eventId)||!validAttempt(attempt)||attempt.current!==true||!decision||decision.case_id!==attempt.case_id||decision.user_id!==attempt.user_id||decision.environment!==attempt.environment||decision.provider!==attempt.provider||decision.provider_session_id!==attempt.provider_session_id||decision.decision_scope!==attempt.decision_scope)return 'conflict';
   let clean;
   try {
    // Revalidate the allowlist; do not trust a caller's derived access_status or extra keys.
    clean=normalizeIdentityDecision(attempt,{provider:decision.provider,session_id:decision.provider_session_id,subject_ref:attempt.subject_ref,
     flow_version:attempt.flow_version,environment:decision.environment,decision_scope:decision.decision_scope,
     provider_outcome:decision.provider_outcome,revision:decision.revision,observed_at:decision.observed_at,valid_until:decision.valid_until,
     ...Object.fromEntries(flags.map(k=>[k,decision[k]]))},now());
   }catch{return 'conflict';}
   return operation('select babo_identity_intake_draft.record_decision('+argumentsSQL(19)+') as result',
    [eventId,attempt.case_id,attempt.user_id,attempt.provider,attempt.environment,attempt.provider_session_id,attempt.subject_ref,attempt.flow_version,attempt.decision_scope,
     clean.revision,clean.observed_at,clean.valid_until,clean.provider_outcome,...flags.map(k=>clean[k])]);
  },
  async readStatus(userId){
   if(!is(uuid,userId))return 'review_required';
   const [row]=await rows('select '+columns+', observed_at,valid_until,provider_outcome,review_action,'+flags.join(',')+' from babo_identity_intake_draft.attempts where user_id=$1 and environment=$2 and superseded_at is null',[userId,'sandbox']);
   if(!row||!validAttempt(row)||row.user_id!==userId||row.observed_at===null)return 'review_required';
   return normalizedIdentityStatus({...row,observed_at:integer(row.observed_at),valid_until:row.valid_until===null?null:integer(row.valid_until)},now());
  }
 });
}
