// Candidate policy over trusted server facts only. Browser declarations are never evidence.
// It is not an identity provider, moderation provider or a replacement for database RLS.
import {normalizedIdentityStatus} from './identity-provider-intake.mjs';
import {validateStorageDescriptor} from './private-chat-storage.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId=v=>typeof v==='string'&&uuid.test(v);
const safeTime=n=>Number.isSafeInteger(n)&&n>=0;
const current=(since,until,now)=>safeTime(since)&&safeTime(until)&&since<=now&&now<until;
const DENY=Object.freeze({allowed:false});
function sameAsset(obj,asset,scope){
 return obj?.assetId===asset.id&&obj.sha256===asset.descriptor.sha256&&obj.version===asset.descriptor.version&&obj.scope===scope;
}
function trustedReviewer(review,participants){
 // Human reviewer must be independent and strongly authenticated; provider integrations must be separately trusted.
 return isId(review?.reviewerId)&&review.aal==='aal2'&&review.role==='moderator'&&!participants.has(review.reviewerId)&&review.revoked===false;
}
function identityFor(records,userId,now,full){
 if(!Array.isArray(records))return null;
 const matches=records.filter(r=>r.user_id===userId);
 if(matches.length!==1)return null;
 const id=matches[0],status=normalizedIdentityStatus(id,now);
 if(!isId(id.case_id)||id.environment!=='production'||!current(id.observed_at,id.valid_until,now)||id.revoked===true)return null;
 return (full?status==='verified':['age_verified','verified'].includes(status))?id:null;
}
export function evaluatePrivateContent(facts,{offerId,assetId,session,now,policyVersion}={}){
 try{
  if(facts?.gate!==true||facts.environment!=='production'||!isId(offerId)||!isId(assetId)||!isId(session?.userId)||!isId(session?.sessionId)||!safeTime(now)||!current(session.authenticatedAt,session.expiresAt,now)||session.revoked!==false||session.environment!=='production'||typeof policyVersion!=='string'||!policyVersion)return DENY;
  const {offer,asset,thread,receipt,manifest,moderation,consents,identities}=facts,scope='private_paid_chat';
  if(!offer||offer.id!==offerId||offer.assetId!==assetId||offer.buyerId!==session.userId||!isId(offer.sellerId)||offer.sellerId===offer.buyerId||offer.scope!==scope||offer.revoked!==false||!safeTime(offer.createdAt)||offer.createdAt>now)return DENY;
  if(!asset||asset.id!==assetId||asset.creatorId!==offer.sellerId||asset.revoked!==false||!safeTime(asset.createdAt)||asset.createdAt>offer.createdAt)return DENY;
  const descriptor=validateStorageDescriptor(asset.descriptor);
  if(!['photo','video'].includes(descriptor.kind)||descriptor.ownerId!==asset.creatorId||!descriptor.storageName)return DENY;
  if(!thread||thread.id!==offer.threadId||!isId(thread.id)||thread.state!=='accepted'||thread.blocked!==false||!safeTime(thread.acceptedAt)||thread.acceptedAt>offer.createdAt||!Array.isArray(thread.participants)||thread.participants.length!==2||new Set(thread.participants).size!==2||!thread.participants.includes(offer.sellerId)||!thread.participants.includes(offer.buyerId))return DENY;
  if(!receipt||!isId(receipt.id)||receipt.offerId!==offerId||receipt.assetId!==assetId||receipt.buyerId!==offer.buyerId||receipt.sellerId!==offer.sellerId||receipt.state!=='settled'||receipt.revoked!==false||receipt.reversed!==false||!Number.isSafeInteger(offer.priceCoins)||offer.priceCoins<=0||receipt.priceCoins!==offer.priceCoins||!Number.isSafeInteger(offer.giftId)||offer.giftId<1||receipt.giftId!==offer.giftId||receipt.sha256!==descriptor.sha256||receipt.version!==descriptor.version||!safeTime(receipt.settledAt)||receipt.settledAt<offer.createdAt||receipt.settledAt>now)return DENY;
  const buyerIdentity=identityFor(identities,offer.buyerId,now,false);
  if(!buyerIdentity)return DENY;
  if(!sameAsset(manifest,asset,scope)||manifest.complete!==true||manifest.decision!=='approved'||manifest.policyVersion!==policyVersion||!current(manifest.reviewedAt,manifest.expiresAt,now)||manifest.reviewedAt<asset.createdAt||!Array.isArray(manifest.participantIds)||manifest.participantIds.length<1||manifest.participantIds.length>100)return DENY;
  const people=new Set(manifest.participantIds);
  if(people.size!==manifest.participantIds.length||!people.has(asset.creatorId)||[...people].some(id=>!isId(id))||!trustedReviewer(manifest,people)||manifest.reviewerId===offer.buyerId)return DENY;
  if(!sameAsset(moderation,asset,scope)||moderation.decision!=='approved'||moderation.policyVersion!==policyVersion||!current(moderation.reviewedAt,moderation.expiresAt,now)||moderation.reviewedAt<asset.createdAt||!trustedReviewer(moderation,people)||moderation.reviewerId===offer.buyerId)return DENY;
  if(!Array.isArray(consents)||consents.length!==people.size)return DENY;
  let expiry=Math.min(now+15000,session.expiresAt,buyerIdentity.valid_until,manifest.expiresAt,moderation.expiresAt);
  for(const person of people){
   const identity=identityFor(identities,person,now,true);
   const set=consents.filter(c=>c.participantId===person);
   if(!identity||set.length!==1)return DENY;
   const c=set[0];
   if(!sameAsset(c,asset,scope)||c.identityCaseId!==identity.case_id||c.decision!=='granted'||c.revoked!==false||c.independentlyConfirmed!==true||c.policyVersion!==policyVersion||!current(c.consentedAt,c.expiresAt,now)||c.consentedAt<asset.createdAt)return DENY;
   expiry=Math.min(expiry,identity.valid_until,c.expiresAt);
  }
  // A very short server-side authorization decision; rechecked after reading bytes.
  return Object.freeze({allowed:true,offerId,assetId,buyerId:session.userId,sessionId:session.sessionId,receiptId:receipt.id,scope,expiresAt:expiry,descriptor});
 }catch{return DENY;}
}
export function createContentAuthorizer({enabled=false,verifySession,loadFacts,policyVersion,now=()=>Date.now()}={}){
 if(enabled===true&&(typeof verifySession!=='function'||typeof loadFacts!=='function'||typeof policyVersion!=='string'||!policyVersion))throw Error('Autorização candidata incompleta.');
 return async context=>{
  if(enabled!==true)return DENY;
  try{
   const {credential,offerId,assetId}=context??{};
   if(typeof credential!=='string'||!credential||credential.length>8192||!isId(offerId)||!isId(assetId))return DENY;
   const session=await verifySession(credential);
   if(!isId(session?.userId)||!isId(session?.sessionId)||session.revoked!==false||session.environment!=='production'||!current(session.authenticatedAt,session.expiresAt,now()))return DENY;
   // loadFacts must read a consistent current snapshot from trusted storage, not from the request.
   const facts=await loadFacts({userId:session.userId,sessionId:session.sessionId,offerId,assetId});
   return evaluatePrivateContent(facts,{offerId,assetId,session,policyVersion,now:now()});
  }catch{return DENY;}
 };
}
