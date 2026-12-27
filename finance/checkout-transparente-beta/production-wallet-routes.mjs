import {validPixString,pngDataUrl} from './pix-format.mjs';
const endpoint='https://api.mercadopago.com/v1/orders';
const id=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const mpOrder=/^ORD(?!TST)[A-Z0-9]{12,48}$/;
const mpPayment=/^PAY(?!TST)[A-Z0-9]{12,48}$/;
const numeric=/^[1-9]\d{0,24}$/;
const mailbox=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const money=n=>(Math.floor(n/100)+'.'+String(n%100).padStart(2,'0'));
const cents=v=>typeof v==='string'&&/^\d{1,8}(?:\.\d{1,2})?$/.test(v)?Number(v.split('.')[0])*100+Number((v.split('.')[1]??'').padEnd(2,'0')):null;
const parseId=v=>typeof v==='string'?v:Number.isSafeInteger(v)?String(v):'';
const supported=new Set(['operationId','coins','confirmed','displayedCents']);
const out=(status,body)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
async function jsonLimited(body,max){
 const reader=body?.getReader();if(!reader)throw Error('body');
 let text='',n=0;const d=new TextDecoder();
 try{for(;;){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){await reader.cancel();throw Error('size');}text+=d.decode(value,{stream:true});}
 return JSON.parse(text+d.decode());}finally{reader.releaseLock();}
}
function bankFacts(o,r,cfg){
 if(!o||!mpOrder.test(o.id??'')||o.type!=='online'||o.processing_mode!=='automatic'||
  o.external_reference!==r.reference||parseId(o.integration_data?.application_id)!==cfg.applicationId||
  parseId(o.user_id)!==cfg.sellerId||cents(o.total_amount)!==r.cents||
  (Object.hasOwn(o,'live_mode')&&o.live_mode!==true)||(o.country_code!==undefined&&o.country_code!=='BRA')||
  (o.currency_id!==undefined&&o.currency_id!=='BRL')||!Array.isArray(o.transactions?.payments)||o.transactions.payments.length!==1)
  return null;
 const p=o.transactions.payments[0],pm=p?.payment_method;
 if(!mpPayment.test(p?.id??'')||pm?.id!=='pix'||pm.type!=='bank_transfer'||cents(p.amount)!==r.cents||
   (p.currency_id!==undefined&&p.currency_id!=='BRL'))return null;
 return {orderId:o.id,paymentId:p.id,p,pm};
}
function pending(o,f,r,now){
 if(o.status!=='action_required'||o.status_detail!=='waiting_transfer'||f.p.status!=='action_required'||f.p.status_detail!=='waiting_transfer'||
    [[o,'total_paid_amount'],[f.p,'paid_amount']].some(([x,k])=>Object.hasOwn(x,k)&&cents(x[k])!==0))return null;
 const created=Date.parse(o.created_date??''),expiry=Date.parse(f.p.date_of_expiration??'');
 if(!Number.isFinite(created)||!Number.isFinite(expiry)||created>now+30_000||expiry<=now||expiry-created>31*60_000||
    created<r.reservedAt-60_000||!validPixString(f.pm.qr_code))return null;
 return {copyPaste:f.pm.qr_code,expiresAt:new Date(expiry).toISOString()};
}
export function makeProductionPixRoutes({config,accessToken,db,verifyBuyer,reconcile,renderQr,transport=fetch,clock=Date.now}={}){
 const cfg={...config};
 const on=cfg.enabled===true&&cfg.environment==='production'&&cfg.releaseApproved===true&&cfg.webhookAndCreditVerified===true&&
  cfg.origin==='https://69babo.com.br'&&typeof cfg.applicationId==='string'&&numeric.test(cfg.applicationId)&&
  typeof cfg.sellerId==='string'&&numeric.test(cfg.sellerId)&&typeof accessToken==='string'&&accessToken.length>=32&&!/[\r\n]/.test(accessToken);
 const isBound=r=>r?.environment==='production'&&id.test(r.reference??'')&&id.test(r.buyerId??'')&&
  r.applicationId===cfg.applicationId&&r.sellerId===cfg.sellerId&&Number.isSafeInteger(r.reservedAt)&&
  Number.isSafeInteger(r.cents)&&r.cents>0&&Number.isSafeInteger(r.coins)&&r.coins>0;
 async function bank(path,options={}){
  const res=await transport(endpoint+path,{method:options.method??'GET',signal:AbortSignal.timeout(9500),redirect:'error',cache:'no-store',
     headers:{Authorization:'Bearer '+accessToken,Accept:'application/json',...options.headers},body:options.body});
  return {status:res.status,data:await jsonLimited(res.body,1_048_576)};
 }
 async function show(r){
  if(!isBound(r)||!mpOrder.test(r.orderId??'')||!mpPayment.test(r.paymentId??''))return out(409,{status:'review'});
  if(r.state==='credited')return out(200,{status:'credited',orderId:r.reference});
  const got=await bank('/'+r.orderId);
  const f=got.status===200&&bankFacts(got.data,r,cfg);
  if(!f||f.orderId!==r.orderId||f.paymentId!==r.paymentId)return out(409,{status:'review'});
  if(got.data.status==='processed'){
   const x=await reconcile(r.orderId);
   return out(200,{status:['credited','already_credited'].includes(x.kind)?'credited':'verifying',orderId:r.reference});
  }
  const view=pending(got.data,f,r,clock());
  if(!view)return out(409,{status:'review'});
  const png=await renderQr(view.copyPaste);
  if(!pngDataUrl(png))return out(503,{status:'unavailable'});
  return out(200,{status:'pending',orderId:r.reference,priceCents:r.cents,coins:r.coins,qrPngBase64:png,...view});
 }
 return async req=>{
  if(!on)return out(503,{status:'closed'});
  const url=new URL(req.url),get=req.method==='GET'&&/^\/orders\/[a-f0-9-]{36}$/.test(url.pathname);
  const post=req.method==='POST'&&url.pathname==='/orders';
  if(!(get||post))return out(404,{status:'not_found'});
  try{
   if(post&&req.headers.get('origin')!==cfg.origin)return out(403,{status:'not_allowed'});
   const buyer=await verifyBuyer(req);
   if(!id.test(buyer?.id??'')||buyer?.confirmed!==true||buyer?.eligible!==true||!id.test(buyer?.sessionId??'')||
    typeof buyer?.email!=='string'||buyer.email.length>128||!mailbox.test(buyer.email))
    return out(403,{status:'not_allowed'});
   if(get){
    const ownerOrder=url.pathname.split('/').at(-1);
    if(!id.test(ownerOrder))return out(404,{status:'not_found'});
    const r=await db.findBuyerOrder(buyer.id,ownerOrder);
    return r?.buyerId===buyer.id?await show(r):out(404,{status:'not_found'});
   }
   let b;try{b=await jsonLimited(req.body,4096);}catch{return out(400,{status:'bad_request'});}
   if(!b||b.confirmed!==true||!id.test(b.operationId??'')||!Number.isInteger(b.coins)||b.coins<1||
    !Number.isInteger(b.displayedCents)||b.displayedCents<1||Object.keys(b).some(k=>!supported.has(k)))
    return out(400,{status:'bad_request'});
   const r=await db.reserve({buyerId:buyer.id,operationId:b.operationId,coins:b.coins,displayedCents:b.displayedCents,applicationId:cfg.applicationId,sellerId:cfg.sellerId});
   if(!isBound(r)||r.buyerId!==buyer.id||r.coins!==b.coins||r.cents!==b.displayedCents)return out(409,{status:'offer_changed'});
   if(r.orderId)return await show(r);
   // Enter the creation attempt in a transaction before any external write.
   // Recovery of an ambiguous result must query this reference; never mint a second Pix.
   if(!await db.claimEmission({reference:r.reference,buyerId:buyer.id,operationId:b.operationId}))
    return out(202,{status:'verifying',orderId:r.reference});
   const sent=await bank('',{method:'POST',headers:{'Content-Type':'application/json','X-Idempotency-Key':r.reference},body:JSON.stringify({
    type:'online',processing_mode:'automatic',total_amount:money(r.cents),external_reference:r.reference,payer:{email:buyer.email},
    transactions:{payments:[{amount:money(r.cents),expiration_time:'PT30M',payment_method:{id:'pix',type:'bank_transfer'}}]}
   })});
   const tuple=sent.status===201&&bankFacts(sent.data,r,cfg);
   if(!tuple)return out(202,{status:'verifying',orderId:r.reference});
   // POST alone never authorizes disclosure of the QR; independent GET checks the exact tuple.
   const read=await bank('/'+tuple.orderId);
   const facts=read.status===200&&bankFacts(read.data,r,cfg);
   if(!facts||facts.orderId!==tuple.orderId||facts.paymentId!==tuple.paymentId)return out(202,{status:'verifying',orderId:r.reference});
   const bound=await db.bindEmission({reference:r.reference,buyerId:buyer.id,operationId:b.operationId,orderId:facts.orderId,paymentId:facts.paymentId});
   if(bound?.buyerId!==buyer.id||bound?.reference!==r.reference||bound?.orderId!==facts.orderId||bound?.paymentId!==facts.paymentId)
    return out(202,{status:'verifying',orderId:r.reference});
   return await show(bound);
  }catch{return out(503,{status:'unavailable'});}
 };
}
