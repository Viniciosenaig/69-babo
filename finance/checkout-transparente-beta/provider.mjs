import {validPixString} from './pix-format.mjs';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
export const PROVIDER='https://api.mercadopago.com/v1/orders';
const numeric=x=>(typeof x==='number'&&Number.isSafeInteger(x)||typeof x==='string')&&/^[1-9][0-9]{0,24}$/.test(String(x))?String(x):null;
const order=x=>typeof x==='string'&&/^ORD[A-Z0-9]{12,64}$/.test(x);
const payment=x=>typeof x==='string'&&/^PAY[A-Z0-9]{12,64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const reject=key=>{throw new Error(key)};
const decimal=x=>Math.floor(x/100)+'.'+String(x%100).padStart(2,'0');
function exact(x){if(typeof x!=='string'||!/^\d{1,9}(?:\.\d{1,2})?$/.test(x))return null; const [a,b='']=x.split('.'); return 100*Number(a)+Number(b.padEnd(2,'0'))}
const incomingPix=p=>p?.payment_method?.id==='pix'&&p.payment_method.type==='bank_transfer';
function reservation(r){
 if(r?.environment!=='sandbox'||r.flow!=='checkout_transparente_orders'||r.currency!=='BRL'||!uuid(r.reference)||!uuid(r.operationId)
 ||!numeric(r.applicationId)||!numeric(r.sellerId)||!Number.isSafeInteger(r.cents)||r.cents<=0||r.cents>1e6||!Number.isSafeInteger(r.coins)||r.coins<1)reject('invalid_reservation');
}
export function sandboxRequest(r){
 reservation(r);
 // Use the immutable, globally unique server reservation reference. The buyer operation key is local only.
 return {idempotencyKey:r.reference,body:{type:'online',processing_mode:'automatic',external_reference:r.reference,total_amount:decimal(r.cents),
  payer:{email:'test_payer@example.com',first_name:'APRO'},transactions:{payments:[{amount:decimal(r.cents),expiration_time:'PT30M',payment_method:{id:'pix',type:'bank_transfer'}}]}}};
}
export function normalizeOrder(o,r,{requireBound=true,now=Date.now()}={}){
 reservation(r);
 if(!order(o?.id)||(requireBound&&(!order(r.providerOrderId)||o.id!==r.providerOrderId))
 ||o.type!=='online'||o.processing_mode!=='automatic'||o.external_reference!==r.reference
 ||numeric(o.integration_data?.application_id)!==numeric(r.applicationId)||numeric(o.user_id)!==numeric(r.sellerId)
 ||(Object.hasOwn(o,'live_mode')&&o.live_mode!==false)||(o.currency!==undefined&&o.currency!=='BRL')
 ||(o.country_code!==undefined&&o.country_code!=='BRA')||exact(o.total_amount)!==r.cents)reject('order_identity_or_amount');
 const list=o.transactions?.payments;
 if(!Array.isArray(list)||list.length!==1)reject('exactly_one_payment_required');
 const p=list[0];
 if(!payment(p?.id)||(r.providerPaymentId&&p.id!==r.providerPaymentId)||!incomingPix(p)||exact(p.amount)!==r.cents)reject('not_bound_pix');
 const updated=Date.parse(o.last_updated_date??o.created_date??'');
 if(!Number.isFinite(updated)||updated>now+30_000||(Number.isFinite(r.createdAt)&&updated<r.createdAt-30_000))reject('invalid_provider_time');
 const base={providerOrderId:o.id,providerPaymentId:p.id,cents:r.cents,reference:r.reference,providerAt:updated};
 const refunds=[o.total_refunded_amount,p.refunded_amount,p.amount_refunded].filter(x=>x!==undefined);
 if(refunds.some(x=>exact(x)!==0)||[o.refunds,p.refunds,o.transactions?.refunds].some(v=>v!==undefined&&(!Array.isArray(v)||v.length)))return {...base,status:'review'};
 if(o.status==='processed'&&o.status_detail==='accredited'&&p.status==='processed'&&p.status_detail==='accredited'
 &&exact(o.total_paid_amount)===r.cents&&exact(p.paid_amount)===r.cents)return {...base,status:'credit_candidate'};
 if(o.status==='action_required'&&o.status_detail==='waiting_transfer'&&p.status==='action_required'&&p.status_detail==='waiting_transfer'
 &&[o.total_paid_amount,p.paid_amount].every(x=>x===undefined||exact(x)===0)){
  const copyPaste=p.payment_method.qr_code;
  const created=Date.parse(o.created_date??'');const raw=Date.parse(p.date_of_expiration??'');
  const expiresAt=Number.isFinite(raw)?raw:Number.isFinite(created)?created+30*60_000:null;
  if(expiresAt!==null&&expiresAt<=now)return {...base,status:'expired'};
  if(!validPixString(copyPaste))
   return {...base,status:'review'};
  return {...base,status:'pending',copyPaste,expiresAt:expiresAt===null?null:new Date(expiresAt).toISOString()};
 }
 return {...base,status:'review'};
}
export function validateSandboxNotification(req,body,cfg,now=Date.now()){
 const url=new URL(req.url),ids=url.searchParams.getAll('data.id'),types=url.searchParams.getAll('type');
 const requestId=req.headers.get('x-request-id'),s=req.headers.get('x-signature');
 if(ids.length!==1||types.length!==1||types[0]!=='order'||!order(ids[0])||!/^[\w-]{1,128}$/.test(requestId??'')
 ||typeof cfg?.webhookSecret!=='string'||cfg.webhookSecret.length<32||!numeric(cfg.applicationId)||!numeric(cfg.sellerId)||!s||s.length>256)reject('unauthenticated');
 const fields=s.split(',').map(x=>x.trim().split('=')); if(fields.length!==2||fields.some(x=>x.length!==2)||new Set(fields.map(x=>x[0])).size!==2)reject('unauthenticated');
 const {ts,v1}=Object.fromEntries(fields);
 if(!/^\d{10}(?:\d{3})?$/.test(ts??'')||!/^[\da-f]{64}$/i.test(v1??'')||Math.abs(Number(ts)*(ts.length===10?1000:1)-now)>300_000)reject('unauthenticated');
 const expected=createHmac('sha256',cfg.webhookSecret).update('id:'+ids[0]+';request-id:'+requestId+';ts:'+ts+';').digest();
 if(!timingSafeEqual(expected,Buffer.from(v1,'hex')))reject('unauthenticated');
 if(body?.type!=='order'||body.live_mode!==false||body.data?.id!==ids[0]||numeric(body.application_id)!==numeric(cfg.applicationId)
 ||numeric(body.user_id)!==numeric(cfg.sellerId))reject('unbound_notification');
 return ids[0];
}
export function makeSandboxClient(cfg, fetchImpl=fetch){
 if(cfg?.enabled!==true||cfg.verifiedDedicatedTestApp!==true||cfg.environment!=='sandbox'||cfg.flow!=='checkout_transparente_orders'
 ||!numeric(cfg.applicationId)||!numeric(cfg.sellerId)||typeof cfg.testToken!=='string'||!/^APP_USR-[\w-]{25,}$/.test(cfg.testToken))reject('sandbox_closed');
 const call=async(path,opts)=>{
  const signal=AbortSignal.timeout(8000);
  const headers={Authorization:'Bearer '+cfg.testToken,Accept:'application/json',...(opts?.headers??{})};
  const e=await fetchImpl(PROVIDER+path,{...opts,headers,redirect:'error',signal});
  if(!e.ok)reject('provider_http_'+e.status);
  if(!e.headers.get('content-type')?.includes('application/json'))reject('invalid_provider_response');
  return e.json();
 };
 function bound(r){reservation(r);if(numeric(r.applicationId)!==numeric(cfg.applicationId)||numeric(r.sellerId)!==numeric(cfg.sellerId))reject('configuration_mismatch')}
 return {
  async create(r,now){bound(r);const q=sandboxRequest(r);const out=await call('',{method:'POST',headers:{'Content-Type':'application/json','X-Idempotency-Key':q.idempotencyKey},body:JSON.stringify(q.body)});return normalizeOrder(out,r,{requireBound:false,now})},
  async inspect(r,now){bound(r);if(!order(r.providerOrderId))reject('unbound_order');return normalizeOrder(await call('/'+r.providerOrderId,{method:'GET'}),r,{now})}
 };
}
