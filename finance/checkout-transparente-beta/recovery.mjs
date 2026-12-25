
const MIN=60_000, LEASE=120_000, MAX=10;
const order=/^ORD[A-Z0-9]{12,64}$/, payment=/^PAY[A-Z0-9]{12,64}$/, numeric=/^[1-9][0-9]{0,24}$/;
const bindingErrors=new Set(['order_identity_or_amount','exactly_one_payment_required','not_bound_pix','invalid_provider_time','configuration_mismatch','invalid_reservation','unbound_order']);
/** Internal bounded reconciliation only. Do not mount this as an HTTP handler. */
export async function runRecovery({cfg,bank,queue,ledger,clock=Date.now,max=8}){
 const counts={claimed:0,credited:0,retry:0,review:0,expired:0};
 if(cfg?.enabled!==true||cfg.dedicatedBetaProject!==true||cfg.verifiedDedicatedTestApp!==true||
    cfg.environment!=='sandbox'||cfg.flow!=='checkout_transparente_orders'||
    !numeric.test(String(cfg.applicationId))||!numeric.test(String(cfg.sellerId)))return counts;
 const limit=Number.isInteger(max)?Math.min(8,Math.max(0,max)):0;
 for(let i=0;i<limit;i++){
  const now=clock();
  const job=await queue.claim({now,leaseUntil:now+LEASE,maxAttempts:MAX});
  if(!job)break;
  counts.claimed++;
  const r=job.reservation;
  let result={kind:'review',reason:'reservation_binding',nextAt:null};
  const retry=reason=>({kind:job.attempt>=MAX?'review':'retry',reason,nextAt:job.attempt>=MAX?null:clock()+Math.min(15*MIN,MIN*2**(job.attempt-1))});
  if(r?.environment==='sandbox'&&r.flow===cfg.flow&&r.currency==='BRL'&&
     String(r.applicationId)===String(cfg.applicationId)&&String(r.sellerId)===String(cfg.sellerId)&&
     order.test(r.providerOrderId)&&payment.test(r.providerPaymentId)&&Number.isFinite(r.createdAt)&&
     Number.isInteger(job.attempt)&&job.attempt>=1&&job.attempt<=MAX){
   try{
    const s=await bank.inspect(r,clock());
    if(s?.providerOrderId!==r.providerOrderId||s.providerPaymentId!==r.providerPaymentId||s.reference!==r.reference||s.cents!==r.cents||!Number.isFinite(s.providerAt)){
     result.reason='observation_binding';
    }else if(s.status==='credit_candidate'){
     const status=await ledger.settle(r,s);
     result={kind:status==='credited'?'credited':'review',reason:status==='credited'?'confirmed':'ledger_rejected',nextAt:null};
    }else if(s.status==='pending'||s.status==='expired'){
     result=clock()>=r.createdAt+35*MIN?{kind:'expired',reason:'not_confirmed',nextAt:null}:retry('pending');
    }else result.reason='provider_review';
   }catch(e){
    result=bindingErrors.has(e?.message)?{kind:'review',reason:'provider_identity',nextAt:null}:retry('provider_or_ledger_error');
   }
  }
  if(await queue.finish({jobId:job.id,leaseToken:job.leaseToken,now:clock(),...result}))counts[result.kind]++;
 }
 return counts;
}
