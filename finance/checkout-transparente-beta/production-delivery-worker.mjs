// Private scheduled worker, never directly exposed to buyers.
export function makeProductionDeliveryDrain({db,creditWorker,enabled=false}={}){
 return async (max=5)=>{
  const counts={claimed:0,credited:0,deferred:0,review:0,leaseLost:0};
  if(enabled!==true)return counts;
  const limit=Number.isInteger(max)?Math.max(0,Math.min(max,8)):0;
  for(let i=0;i<limit;i++){
   const job=(await db.query('select babo_internal.pix_wallet_delivery_claim() as job')).rows[0]?.job;
   if(!job)break;
   counts.claimed++;
   let outcome;try{outcome=await creditWorker(job.orderId);}catch{outcome={kind:'retry'};}
   const credited=['credited','already_credited'].includes(outcome?.kind),deferred=['retry','pending','disabled'].includes(outcome?.kind);
   const result=credited?'done':deferred?'retry':'review';
   const cause=credited?'confirmed':deferred?(outcome.kind==='pending'?'pending':'credit_retry'):'requires_review';
   const ok=(await db.query('select babo_internal.pix_wallet_delivery_finish($1,$2,$3,$4) as ok',[job.requestId,job.attempt,result,cause])).rows[0]?.ok===true;
   if(!ok)counts.leaseLost++; else counts[credited?'credited':deferred?'deferred':'review']++;
  }
  return counts;
 };
}
