// Both handlers are intentionally restricted to the isolated beta project.
// No live-mode route, no production key, no refund/withdrawal network operation.
import {Buffer} from 'node:buffer';
import {startSandboxCheckout} from './mercadopago-checkout-beta.mjs';
import {authenticatedPaymentEvent,readSandboxPayment,providerId,exactCents} from './mercadopago-sandbox.mjs';
const BETA='https://qbqwppcpihcunmdbcodv.supabase.co';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const JWT=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const OUTCOMES=new Set(['credited','adverse','review','not_approved','unmatched']);
const MAX_JSON=8192;
function response(status,object,headers={}){
 return new Response(JSON.stringify(object),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers}});
}
function readConfig(env,route) {
 const url=env('SUPABASE_URL'),gate=env(route==='checkout'?'BETA_RECHARGE_PAYMENTS_ENABLED':'BETA_RECHARGE_WEBHOOK_ENABLED');
 const collectorId=providerId(env('MP_TEST_COLLECTOR_ID')),accessToken=env('MP_TEST_ACCESS_TOKEN'),secret=env('MP_TEST_WEBHOOK_SECRET'),anon=env('SUPABASE_ANON_KEY'),service=env('SUPABASE_SERVICE_ROLE_KEY');
 // Legacy server API JWT deliberately required for REST auth headers. Never
 // treat a new sb_secret key as a bearer JWT, or copy keys into source.
 if(url!==BETA||gate!=='true'||env('BETA_RECHARGE_MODE')!=='sandbox'||!collectorId||
 typeof accessToken!=='string'||accessToken.length<16||!JWT.test(service??'')||
 typeof secret!=='string'||secret.length<16||(route==='checkout'&&!JWT.test(anon??'')))return null;
 return {enabled:true,projectUrl:BETA,mode:'sandbox',collectorId,accessToken,secret,anon,service};
}
async function requestJson(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')??''))throw Error('json');
 const declared=req.headers.get('content-length');
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_JSON))throw Error('size');
 if(!req.body)throw Error('body');
 const reader=req.body.getReader();let size=0;
 const chunks=[];
 try{for(;;){const {value,done}=await reader.read();if(done)break;
 size+=value.byteLength;if(size>MAX_JSON){await reader.cancel();throw Error('size');}chunks.push(value);}}
 finally{reader.releaseLock();}
 const obj=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('json');
 return obj;
}
async function getVerifiedAuth(req,cfg,fetchImpl,now){
 const bearer=req.headers.get('authorization')??'';
 if(bearer.length>12000||!bearer.startsWith('Bearer '))return null;
 const token=bearer.slice(7);
 if(!JWT.test(token))return null;
 // Auth server, not the unverified decoded JWT, establishes authenticity.
 const res=await fetchImpl(BETA+'/auth/v1/user',{method:'GET',headers:{apikey:cfg.anon,Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!res.ok)return null;
 const user=await res.json();
 let claims;try{claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));}catch{return null;}
 if(!UUID.test(user?.id??'')||user.id!==claims?.sub||user.is_anonymous!==false||claims.is_anonymous!==false||
 claims.iss!==BETA+'/auth/v1'||claims.role!=='authenticated'||!(claims.aud==='authenticated'||(Array.isArray(claims.aud)&&claims.aud.includes('authenticated')))||
 !UUID.test(claims.session_id??'')||!Number.isSafeInteger(claims.exp)||claims.exp<=now)return null;
 return {verified:true,projectUrl:BETA,role:'authenticated',isAnonymous:false,userId:user.id,sessionId:claims.session_id};
}
async function rpc(cfg,fetchImpl,name,args){
 // Names are fixed by adapters; no client-controlled URL or SQL.
 const res=await fetchImpl(BETA+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:cfg.service,Authorization:'Bearer '+cfg.service,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!res.ok)throw Error('storage');
 return res.json();
}
const reserveArgs=arg=>({p_buyer:arg.buyer,p_session:arg.session,p_operation:arg.operation,p_coins:arg.coins,p_price_cents:arg.priceCents,p_collector:arg.collector,p_confirmed:arg.confirmed});
function cors(req,env){
 const origin=req.headers.get('origin');
 if(origin===null)return {};
 // Actual approved preview origin must be configured separately. No wildcard.
 const configured=env('BETA_RECHARGE_ALLOWED_ORIGIN');
 let parsed;try{parsed=new URL(configured);}catch{return null;}
 if(parsed.protocol!=='https:'||parsed.origin!==configured||parsed.hostname==='69babo.com.br'||parsed.hostname.endsWith('.69babo.com.br')||origin!==configured)return null;
 return {'access-control-allow-origin':origin,'vary':'Origin','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type','access-control-max-age':'300'};
}
export function createCheckoutHandler({env,fetchImpl=fetch,now=()=>Math.floor(Date.now()/1000)}){
 return async req=>{
  const headers=cors(req,env);if(headers===null)return response(403,{error:'Origem não autorizada'});
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return response(405,{error:'Método inválido'},headers);
  const cfg=readConfig(env,'checkout');if(!cfg)return response(503,{error:'Recarga beta indisponível'},headers);
  try{
   const auth=await getVerifiedAuth(req,cfg,fetchImpl,now());
   if(!auth)return response(401,{error:'Sessão inválida'},headers);
   let input;try{input=await requestJson(req);}catch{return response(400,{error:'Pedido inválido'},headers);}
   if(Object.keys(input).sort().join(',')!=='coins,confirmed,operationId,priceCents'||
   input.confirmed!==true||!UUID.test(input.operationId??'')||!Number.isSafeInteger(input.coins)||input.coins<1||input.coins>2147483647||
   !Number.isSafeInteger(input.priceCents)||input.priceCents<1||input.priceCents>2147483647)return response(400,{error:'Pedido inválido'},headers);
   const preflight=await rpc(cfg,fetchImpl,'babo_beta_recharge_preflight',{p_buyer:auth.userId,p_session:auth.sessionId,p_collector:cfg.collectorId});
   if(preflight!==true)return response(403,{error:'Conta ou recarga não autorizada'},headers);
   const db={reserve:args=>rpc(cfg,fetchImpl,'babo_beta_recharge_reserve',reserveArgs(args)),
    finish:args=>rpc(cfg,fetchImpl,'babo_beta_recharge_finish',{p_order:args.order,p_reservation:args.reservation,p_collector:args.collector,p_preference:args.preference})};
   const result=await startSandboxCheckout({config:cfg,auth,input,db,fetchImpl});
   return response(result.state==='ready'?200:202,result,headers);
  }catch{return response(503,{error:'Recarga beta indisponível'},headers);}
 };
}
export function createWebhookHandler({env,fetchImpl=fetch,now=()=>Math.floor(Date.now()/1000)}){
 return async req=>{
  if(req.method!=='POST')return response(405,{error:'Método inválido'});
  const cfg=readConfig(env,'webhook');if(!cfg)return response(503,{error:'Webhook beta indisponível'});
  let body;try{body=await requestJson(req);}catch{return response(400,{error:'Notificação inválida'});}
  const paymentId=authenticatedPaymentEvent({url:req.url,headers:req.headers,body,secret:cfg.secret,nowSeconds:now()});
  if(!paymentId)return response(401,{error:'Assinatura inválida'});
  try{
   const payment=await readSandboxPayment({paymentId,accessToken:cfg.accessToken,fetchImpl});
   if(providerId(payment.collector_id)!==cfg.collectorId)return response(403,{error:'Recebedor inválido'});
   if(!UUID.test(payment.external_reference??''))return response(200,{received:true});
   const amount=exactCents(payment.transaction_amount),refunded=exactCents(payment.transaction_amount_refunded);
   if(!Number.isInteger(amount)||amount<1||amount>2147483647||!Number.isInteger(refunded)||refunded<0||refunded>amount||
   !/^[A-Z]{3}$/.test(payment.currency_id??'')||!(/^[a-z_]{1,64}$/).test(payment.status??'')||!(/^[a-z_0-9]{1,80}$/).test(payment.status_detail??''))return response(503,{error:'Conciliação indisponível'});
   const outcome=await rpc(cfg,fetchImpl,'babo_beta_recharge_receive',{p_order:payment.external_reference,p_payment:paymentId,p_collector:cfg.collectorId,p_currency:payment.currency_id,p_amount_cents:amount,p_refunded_cents:refunded,p_status:payment.status,p_status_detail:payment.status_detail,p_live_mode:false});
   if(!OUTCOMES.has(outcome))throw Error('outcome');
   // Acknowledgement says only that the authenticated event was handled. The
   // provider never receives wallet/identity details or internal review state.
   return response(200,{received:true});
  }catch{return response(503,{error:'Conciliação indisponível'});}
 };
}
