// Candidate server policy only. Dependencies must read canonical server state, never request body.
// No HTTP route, provider, debit, or feature flag is enabled by this module.
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(v);
export function makePublicLiveResolver({verifySession,loadBroadcast,loadReceipt,now=Date.now}={}) {
 return async ({request,roomId,use}={})=>{
  if(use!=='public-live'||!id(roomId))return null;
  try {
   const t=now(), user=await verifySession(request);
   if(!Number.isSafeInteger(t)||!id(user?.userId)||!id(user.sessionId)||
      user.adultVerified!==true||user.eligible!==true||user.sessionActive!==true||
      !Number.isSafeInteger(user.expiresAt)||user.expiresAt<=t)return null;
   // roomId is the unique broadcast instance, not a reusable studio or profile identifier.
   const room=await loadBroadcast({broadcastId:roomId,userId:user.userId,sessionId:user.sessionId});
   if(room?.id!==roomId||!id(room.hostId)||!Number.isSafeInteger(room.generation)||room.generation<1||
      room.active!==true||room.transportAuthorized!==true||room.creatorVerified!==true||
      room.consentValid!==true||room.viewerAllowed!==true||room.blocked!==false||
      !Number.isSafeInteger(room.expiresAt)||room.expiresAt<=t||
      !['free','premium'].includes(room.mode))return null;
   const host=room.hostId===user.userId;
   if(host&&room.hostSessionId!==user.sessionId)return null;
   if(!host&&room.mode==='premium'){
    if(!Number.isSafeInteger(room.giftId)||room.giftId<1||!Number.isSafeInteger(room.coins)||room.coins<30)return null;
    const receipt=await loadReceipt({broadcastId:roomId,generation:room.generation,viewerId:user.userId});
    if(!id(receipt?.receiptId)||receipt.viewerId!==user.userId||receipt.broadcastId!==roomId||
       receipt.generation!==room.generation||receipt.giftId!==room.giftId||receipt.coins!==room.coins||
       receipt.accepted!==true||receipt.settled!==true||receipt.reversed!==false)return null;
   }
   const expiresAt=Math.min(user.expiresAt,room.expiresAt);
   if(expiresAt<=now())return null;
   return {roomId,use,userId:user.userId,sessionId:user.sessionId,role:host?'host':'viewer',safe:true,canJoin:true,expiresAt};
  }catch{return null}
 }
}
