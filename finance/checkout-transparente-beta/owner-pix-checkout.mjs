
import {Buffer} from 'node:buffer';
import {validPixString} from './pix-format.mjs';
const ENDPOINT='https://api.mercadopago.com/v1/orders';
const project='kbaesuwpsrbnijtfepfz';
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const LIVE_ORDER=/^ORD(?!TST)[A-Z0-9]{12,64}$/;
const PAYMENT=/^PAY[A-Z0-9]{12,64}$/;
const NUM=/^[1-9][0-9]{0,24}$/;
const CURRENCY='BRL';
const expectedCoins=100,expectedCents=599;
const num=x=>typeof x==='string'&&NUM.test(x)||Number.isSafeInteger(x)&&x>0?String(x):null;
const amount=x=>typeof x==='string'&&/^\d{1,8}(?:\.\d{1,2})?$/.test(x)?Math.round(Number(x)*100):null;
const out=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const mismatch=()=>{throw Error('identity_or_amount');};
function configured(cfg){
 return cfg?.project===project&&cfg.mode==='production_owner_pilot' 
 &&cfg.credentialsVerifiedOutOfBand===true&&cfg.providerBindingVerifiedOutOfBand===true
 &&UUID.test(cfg.ownerId??'')&&NUM.test(cfg.applicationId??'')&&NUM.test(cfg.sellerId??'')
 &&typeof cfg.token==='string'&&/^APP_USR-[\w-]{25,}$/.test(cfg.token)
 &&Number.isFinite(cfg.stopAt);
}
const ready=(cfg,clock)=>configured(cfg)&&cfg.armed===true&&clock()<cfg.stopAt;
function verifyReservation(r,cfg){
 if(r?.ownerId!==cfg.ownerId||!UUID.test(r.reference??'')||r.cents!==expectedCents||r.coins!==expectedCoins||
 r.appId!==cfg.applicationId||r.sellerId!==cfg.sellerId||r.currency!==CURRENCY)return false;
 return (r.providerOrderId===null&&r.providerPaymentId===null)||(LIVE_ORDER.test(r.providerOrderId??'')&&PAYMENT.test(r.providerPaymentId??''));
}
function normalized(d,r){
 const pay=Array.isArray(d?.transactions?.payments)&&d.transactions.payments.length===1?d.transactions.payments[0]:null;
 if(!LIVE_ORDER.test(d?.id??'')||!PAYMENT.test(pay?.id??'')||d.type!=='online'||d.processing_mode!=='automatic'
 ||d.external_reference!==r.reference||num(d.integration_data?.application_id)!==r.appId||num(d.user_id)!==r.sellerId
 ||(Object.hasOwn(d,'live_mode')&&d.live_mode!==true)||(Object.hasOwn(d,'currency')&&d.currency!=='BRL')
 ||(Object.hasOwn(d,'country_code')&&d.country_code!=='BRA')||amount(d.total_amount)!==r.cents||amount(pay.amount)!==r.cents
 ||pay.payment_method?.id!=='pix'||pay.payment_method.type!=='bank_transfer'
 ||(r.providerOrderId!==null&&(r.providerOrderId!==d.id||r.providerPaymentId!==pay.id)))mismatch();
 const core={providerOrderId:d.id,providerPaymentId:pay.id,reference:r.reference,appId:r.appId,sellerId:r.sellerId,cents:r.cents};
 if([d.total_refunded_amount,pay.refunded_amount,pay.amount_refunded].some(v=>v!==undefined&&amount(v)!==0)
 ||[d.refunds,pay.refunds,d.transactions.refunds].some(v=>v!==undefined&&(!Array.isArray(v)||v.length)))return {...core,state:'review'};
 if(d.status==='processed'&&d.status_detail==='accredited'&&pay.status==='processed'&&pay.status_detail==='accredited'
 &&amount(d.total_paid_amount)===r.cents&&amount(pay.paid_amount)===r.cents)return {...core,state:'confirmed'};
 const qr=pay.payment_method.qr_code;
 if(d.status==='action_required'&&d.status_detail==='waiting_transfer'&&pay.status==='action_required'&&pay.status_detail==='waiting_transfer'
 &&[d.total_paid_amount,pay.paid_amount].every(v=>v===undefined||amount(v)===0)&&validPixString(qr))return {...core,state:'pending',qr};
 return {...core,state:'review'};
}
/**
 * Owner-only release candidate. verifyBuyer MUST verify the signed session then
 * load current role server-side; storage MUST implement the private operations
 * atomically in the canonical recharge ledger. Never mount this without both.
 */
export function makeOwnerPixCheckout({cfg={},verifyBuyer,store,clock=Date.now,fetchImpl=fetch}={}){
 async function api(path,opts){
  const result=await fetchImpl(ENDPOINT+path,{...opts,headers:{Authorization:'Bearer '+cfg.token,Accept:'application/json',...(opts?.headers??{})},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!result.ok||!result.headers.get('content-type')?.includes('application/json'))throw Error('provider_unavailable');
  return result.json();
 }
 async function record(r,phase,d){
  if(typeof store.recordObservation!=='function')return;
  const p=Array.isArray(d?.transactions?.payments)&&d.transactions.payments.length===1?d.transactions.payments[0]:null;
  await store.recordObservation(r,phase,{returnedApplicationId:num(d?.integration_data?.application_id),receiverId:num(d?.user_id),providerOrderId:LIVE_ORDER.test(d?.id??'')?d.id:null,providerPaymentId:PAYMENT.test(p?.id??'')?p.id:null,reportedCents:amount(d?.total_amount),paidCents:amount(d?.total_paid_amount),status:typeof d?.status==='string'&&/^[a-z_]{1,40}$/.test(d.status)?d.status:null});
 }
 async function inspect(r){
  const raw=await api('/'+r.providerOrderId,{method:'GET'});
  await record(r,'confirmation',raw);
  const details=normalized(raw,r);
  if(details.state==='confirmed'){
   const ok=await store.applyCanonicalCredit(r,details);
   return ok?out({reference:r.reference,status:'credited'}):out({reference:r.reference,status:'review'},409);
  }
  if(details.state==='review'){await store.flagReview(r,'provider_review');return out({reference:r.reference,status:'review'},409);}
  if(!ready(cfg,clock))return out({reference:r.reference,status:'pending'});
  return out({reference:r.reference,status:'pending',pixCopyPaste:details.qr});
 }
 return async req=>{
  if(!configured(cfg)||(req.method!=='GET'&&!ready(cfg,clock)))return out({status:'closed'},503);
  if(!verifyBuyer||!store)return out({status:'closed'},503);
  let buyer;
  try{buyer=await verifyBuyer(req);}catch{return out({status:'denied'},403);}
  if(!buyer||buyer.id!==cfg.ownerId||buyer.role!=='owner'||buyer.aal!=='aal2'||!UUID.test(buyer.sessionId??''))return out({status:'denied'},403);
  let row;
  try{
   if(req.method==='GET'){
    row=await store.findForOwner(buyer.id);
    if(!verifyReservation(row,cfg)||!row.providerOrderId)return out({status:'not_found'},404);
    if(row.reviewRequired)return out({status:'review'},409);
    return await inspect(row);
   }
   if(req.method!=='POST')return out({status:'not_found'},405);
   const reader=req.body?.getReader();if(!reader)return out({status:'invalid_request'},400);
   const chunks=[];let bytes=0;
   try{while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.length;if(bytes>1024){await reader.cancel();return out({status:'invalid_request'},400);}chunks.push(value);}}finally{reader.releaseLock();}
   let body;try{body=JSON.parse(chunks.map(x=>Buffer.from(x)).reduce((a,b)=>Buffer.concat([a,b]),Buffer.alloc(0)).toString('utf8'));}catch{return out({status:'invalid_request'},400);}
   if(!body||body.confirmed!==true||!UUID.test(body.operationId??'')||Object.keys(body).some(k=>!['confirmed','operationId'].includes(k)))return out({status:'invalid_request'},400);
   if(typeof buyer.email!=='string'||buyer.email.length>254||!/^\S+@\S+\.\S+$/.test(buyer.email))return out({status:'denied'},403);
   row=await store.reserveOnlyOnce({ownerId:buyer.id,operationId:body.operationId,cents:expectedCents,coins:expectedCoins});
   if(!verifyReservation(row,cfg)||row.reviewRequired)return out({status:'unavailable'},409);
   if(row.providerOrderId)return await inspect(row);
   if(!ready(cfg,clock))return out({status:'closed'},503);
   const raw=await api('',{method:'POST',headers:{'Content-Type':'application/json','X-Idempotency-Key':row.reference},body:JSON.stringify({
    type:'online',processing_mode:'automatic',external_reference:row.reference,total_amount:'5.99',payer:{email:buyer.email},
    transactions:{payments:[{amount:'5.99',expiration_time:'PT30M',payment_method:{id:'pix',type:'bank_transfer'}}]},
   })});
   await record(row,'creation',raw);
   const details=normalized(raw,row);
   if(details.state==='review'){await store.flagReview(row,'provider_review');return out({status:'review'},409);}
   row=await store.bindProviderOrder(row,details);
   if(!verifyReservation(row,cfg)||row.providerOrderId!==details.providerOrderId||row.providerPaymentId!==details.providerPaymentId||row.reviewRequired)mismatch();
   return await inspect(row);
  }catch(e){
   if(row&&e?.message==='identity_or_amount'){
    try{await store.flagReview(row,'identity_or_amount');}catch{return out({status:'unavailable'},503);}
    return out({status:'review'},409);
   }
   // Uncertain network result leaves reservation consumed; only the same reference may be retried.
   return out({status:'unavailable'},503);
  }
 };
}
