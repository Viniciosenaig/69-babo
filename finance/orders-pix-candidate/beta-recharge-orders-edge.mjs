// Orders Beta candidate: not deployed; all gates default closed.
// Both handlers are intentionally restricted to the isolated beta project.
// No live-mode route, no production key, no refund/withdrawal network operation.
import {Buffer} from 'node:buffer';
import {buildTestOrder,acceptTestOrderCreated,validTestCheckout,verifyTestOrderWebhook,normalizeTestOrder,lookupTestOrderRequest,pixOnlyConfig} from './mercadopago-orders-sandbox.mjs';
const BETA='https://qbqwppcpihcunmdbcodv.supabase.co';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const JWT=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const OUTCOMES=new Set(['credited','duplicate','pending','review','stale','unmatched']);
const PROVIDER='https://api.mercadopago.com';
const providerId=v=>{if(typeof v==='number'&&!Number.isSafeInteger(v))return null;return (typeof v==='string'||typeof v==='number')&&/^[1-9]\d{0,24}$/.test(String(v))?String(v):null;};
const MAX_JSON=8192;
function response(status,object,headers={}){
 return new Response(JSON.stringify(object),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers}});
}
// Managed API-key dictionaries are injected by hosted Supabase. Only the
// explicit default entry of the correct type is used. No browser or provider
// receives the admin key. The legacy JWT fallback is solely for older projects.
function managedKey(env,name,prefix){
 try{
  const entries=JSON.parse(env(name)??'{}');
  const key=entries?.default;
  return typeof key==='string'&&key.startsWith(prefix)&&/^[A-Za-z0-9_-]{16,512}$/.test(key.slice(prefix.length))?key:null;
 }catch{return null;}
}
function readConfig(env,route,report=()=>{}) {
 const url=env('SUPABASE_URL'),gate=env(route==='checkout'?'BETA_RECHARGE_PAYMENTS_ENABLED':'BETA_RECHARGE_WEBHOOK_ENABLED');
 const collectorId=providerId(env('MP_TEST_COLLECTOR_ID')),applicationId=providerId(env('MP_TEST_APPLICATION_ID')),accessToken=env('MP_TEST_ACCESS_TOKEN'),secret=env('MP_TEST_WEBHOOK_SECRET');
 const legacyAnon=env('SUPABASE_ANON_KEY'),legacyService=env('SUPABASE_SERVICE_ROLE_KEY');
 const anon=managedKey(env,'SUPABASE_PUBLISHABLE_KEYS','sb_publishable_')||(JWT.test(legacyAnon??'')?legacyAnon:null);
 const service=managedKey(env,'SUPABASE_SECRET_KEYS','sb_secret_')||(JWT.test(legacyService??'')?legacyService:null);
 const checks=[['project',url===BETA],['gate',gate==='true'],['mode',env('BETA_RECHARGE_MODE')==='sandbox'],['collector',!!collectorId],['application',!!applicationId],['access_token_format',typeof accessToken==='string'&&accessToken.length>=16],['server_key_format',!!service],['webhook_secret_format',typeof secret==='string'&&secret.length>=32],['client_key_format',route!=='checkout'||!!anon]];
 const missing=checks.filter(([,valid])=>!valid).map(([name])=>name);
 if(missing.length){report('config_'+missing.join('_'));return null;}
 return {enabled:true,projectUrl:BETA,mode:'sandbox',collectorId,applicationId,accessToken,secret,anon,service,serviceIsJwt:JWT.test(service)};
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
 return {verified:true,projectUrl:BETA,role:'authenticated',isAnonymous:false,userId:user.id,sessionId:claims.session_id,token};
}
// Consult the existing user-scoped RPC before consuming provider API quota.
// It verifies the active session, invite, test allowlist and database gate.
// The subsequent server reservation still checks exact collector/application and price.
async function scopedStatus(auth,cfg,fetchImpl){
 const res=await fetchImpl(BETA+'/rest/v1/rpc/babo_beta_recharge_status',{method:'POST',headers:{apikey:cfg.anon,Authorization:'Bearer '+auth.token,'Content-Type':'application/json',Accept:'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!res.ok)return null;
 const state=await res.json();
 return state?.mode==='sandbox'&&state.eligible===true&&state.enabled===true?state:null;
}
async function rpc(cfg,fetchImpl,name,args){
 // Names are fixed by adapters; no client-controlled URL or SQL.
 const res=await fetchImpl(BETA+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:cfg.service,...(cfg.serviceIsJwt?{Authorization:'Bearer '+cfg.service}:{}),'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(args),redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!res.ok)throw Error('storage');
 return res.json();
}
function cors(req,env){
 const origin=req.headers.get('origin');
 if(origin===null)return {};
 // Actual approved preview origin must be configured separately. No wildcard.
 const configured=env('BETA_RECHARGE_ALLOWED_ORIGIN');
 let parsed;try{parsed=new URL(configured);}catch{return null;}
 if(parsed.protocol!=='https:'||parsed.origin!==configured||parsed.hostname==='69babo.com.br'||parsed.hostname.endsWith('.69babo.com.br')||origin!==configured)return null;
 return {'access-control-allow-origin':origin,'vary':'Origin','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type','access-control-max-age':'300'};
}
async function mpJson(cfg,fetchImpl,{path,method='GET',headers={},body},report=()=>{}){
 // The account-identity endpoint is documented on api.mercadolibre.com.
 const origin=path==='/users/me'?'https://api.mercadolibre.com':PROVIDER;
 const res=await fetchImpl(origin+path,{method,headers:{Authorization:'Bearer '+cfg.accessToken,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!res.ok){report('provider_http_'+res.status);throw Error('Provider unavailable');}return res.json();
}
const reservationArgs=(auth,input,cfg)=>({p_buyer:auth.userId,p_session:auth.sessionId,p_operation:input.operationId,p_coins:input.coins,p_price_cents:input.priceCents,p_collector:cfg.collectorId,p_application:cfg.applicationId,p_confirmed:true});
const finishArgs=(r,cfg,pid)=>({p_order:r.orderId,p_reservation:r.reservationId,p_collector:cfg.collectorId,p_application:cfg.applicationId,p_provider_order:pid});

// Read-only diagnosis of this authenticated tester's already reserved order.
// Never returns a payment URL or changes a reservation, even on a perfect match.
async function inspectExistingOrder(state,cfg,fetchImpl,now,report){
 const p=state.pending;
 const h=Array.isArray(state.history)?state.history.find(x=>x.orderId===p?.orderId):null;
 const created=Date.parse(h?.createdAt??'');
 if(p?.state!=='review'||!UUID.test(p.orderId??'')||!Number.isSafeInteger(p.priceCents)||!Number.isFinite(created)||created>now||now-created>86400000)return null;
 const query=new URLSearchParams({begin_date:new Date(created-300000).toISOString(),end_date:new Date(now).toISOString(),external_reference:p.orderId,offset:'0',limit:'2'});
 const found=await mpJson(cfg,fetchImpl,{path:'/v1/orders?'+query.toString()},report);
 if(!Array.isArray(found?.data)||found.data.length!==1||String(found.paging?.total)!=='1'){report('inspection_no_unique_match');return p.orderId;}
 const item=found.data[0];
 if(item?.external_reference!==p.orderId||!/^ORDTST[0-9A-Z]{26}$/.test(item.id??'')){report('inspection_not_bound_test_id');return p.orderId;}
 const remote=await mpJson(cfg,fetchImpl,lookupTestOrderRequest(item.id),report);
 const flags={id:remote?.id===item.id,reference:remote?.external_reference===p.orderId,seller:providerId(remote?.user_id)===cfg.collectorId,app:providerId(remote?.integration_data?.application_id)===cfg.applicationId,sandbox:!Object.hasOwn(remote??{},'live_mode')||remote.live_mode===false,type:remote?.type==='online',processing:remote?.processing_mode==='manual',country:remote?.country_code==='BRA',currency:remote?.currency==='BRL',amount:remote?.total_amount===(p.priceCents/100).toFixed(2),paid:remote?.total_paid_amount==='0.00',status:remote?.status==='created',detail:remote?.status_detail==='created',url:validTestCheckout(remote?.checkout_url,item.id)};
 report('inspection_'+(Object.entries(flags).filter(([,ok])=>!ok).map(([key])=>key).join('_')||'contract_matches'));
 // Fixed diagnostic categories only; neither the remote body nor a token is logged.
 const describeApp=v=>v==null?'absent':providerId(v)===cfg.applicationId?'match':providerId(v)?'different':'invalid';
 const paidKind=v=>v==null?'absent':typeof v==='string'&&/^0(?:\.0{1,2})?$/.test(v)||v===0?'zero':'other';
 const detailKind=v=>v==null?'absent':v==='created'?'created':v==='pending'?'pending':v==='waiting_payment'?'waiting_payment':v==='accredited'?'accredited':'other';
 report('inspection_fields_app_'+describeApp(remote?.integration_data?.application_id)+'_search_app_'+describeApp(item?.integration_data?.application_id)+'_paid_'+paidKind(remote?.total_paid_amount)+'_search_paid_'+paidKind(item?.total_paid_amount)+'_detail_'+detailKind(remote?.status_detail)+'_url_'+(remote?.checkout_url==null?'absent':flags.url?'canonical':'other'));
 // Application identifiers are non-secret numeric metadata, not credentials.
 // Record only if both authenticated lookups agree and the test seller,
 // currency, amount, reference and sandbox identity have been verified.
 const returnedApp=providerId(remote?.integration_data?.application_id);
 if(flags.id&&flags.reference&&flags.seller&&flags.sandbox&&flags.type&&flags.processing&&flags.country&&flags.currency&&flags.amount&&returnedApp&&returnedApp===providerId(item?.integration_data?.application_id))
  report('inspection_verified_application_'+returnedApp);


 return p.orderId;
}

export function createCheckoutHandler({env,fetchImpl=fetch,now=()=>Date.now(),report=code=>console.warn('beta-recharge:'+code)}){
 return async req=>{
  const headers=cors(req,env);if(headers===null)return response(403,{error:'Origem não autorizada'});
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return response(405,{error:'Método inválido'},headers);
  const cfg=readConfig(env,'checkout',report);if(!cfg)return response(503,{error:'Recarga beta indisponível'},headers);
  let stage='auth';
  try{
   const auth=await getVerifiedAuth(req,cfg,fetchImpl,Math.floor(now()/1000));
   if(!auth)return response(401,{error:'Sessão inválida'},headers);
   let input;try{input=await requestJson(req);}catch{return response(400,{error:'Pedido inválido'},headers);}
   const inspect=Object.keys(input).join(',')==='action'&&input.action==='inspect_existing';
   if(!inspect&&(Object.keys(input).sort().join(',')!=='coins,confirmed,operationId,priceCents'||
   input.confirmed!==true||!UUID.test(input.operationId??'')||!Number.isSafeInteger(input.coins)||input.coins<1||input.coins>1000000||
   !Number.isSafeInteger(input.priceCents)||input.priceCents<1||input.priceCents>1000000))return response(400,{error:'Pedido inválido'},headers);
   stage='preflight';
   const state=await scopedStatus(auth,cfg,fetchImpl);
   if(!state){report('preflight_denied');return response(503,{error:'Recarga beta indisponível'},headers);}
   // Before even reserving, separately verify the test seller with a read-only
   // authenticated request. If the provider does not expose this marker for
   // Orders credentials, STOP and verify the actual contract, never bypass it.
   stage='seller_identity';
   const seller=await mpJson(cfg,fetchImpl,{path:'/users/me'},report);
   if(providerId(seller?.id)!==cfg.collectorId||seller.site_id!=='MLB'||!Array.isArray(seller.tags)||!seller.tags.includes('test_user'))
    {report('seller_identity_mismatch');return response(503,{error:'Recebedor de teste não confirmado'},headers);}
   if(inspect){stage='inspection';const orderId=await inspectExistingOrder(state,cfg,fetchImpl,now(),report);return orderId?response(202,{state:'uncertain',orderId},headers):response(409,{error:'Nenhum pedido em revisão'},headers);}
   // New test orders are paused by default while the provider confirms the
   // application binding and merchant eligibility. Read-only inspections remain.
   if(env('BETA_RECHARGE_NEW_ORDERS_ENABLED')!=='true'){
    report('new_orders_paused');return response(503,{error:'Novos pedidos de teste temporariamente suspensos'},headers);
   }
   stage='pix_catalog';
   const paymentMethods=await mpJson(cfg,fetchImpl,{path:'/v1/payment_methods'},report);
   pixOnlyConfig(paymentMethods);
   stage='reservation';
   const args=reservationArgs(auth,input,cfg);
   const r=await rpc(cfg,fetchImpl,'babo_beta_orders_reserve',args);
   if(!UUID.test(r?.orderId??''))throw Error('Invalid reservation');
   // Earlier reservations do not prove that the provider displayed only Pix.
   if(r.state==='ready')return response(409,{error:'Checkout existente exige revisão de meios de pagamento'},headers);
   if(['in_progress','uncertain'].includes(r.state))return response(202,{state:r.state,orderId:r.orderId},headers);
   if(r.state!=='reserved'||!UUID.test(r.reservationId??'')||r.coins!==input.coins||r.priceCents!==input.priceCents)throw Error('Invalid reservation');
   try{
    const creation=buildTestOrder({environment:'sandbox',externalReference:r.orderId,requestId:r.reservationId,
      coins:r.coins,priceCents:r.priceCents,paymentMethods,payerEmail:'babo-beta@example.com'});
    stage='order_creation';
    const remote=await mpJson(cfg,fetchImpl,creation,report);
    stage='order_contract';
    const accepted=acceptTestOrderCreated(remote,{environment:'sandbox',externalReference:r.orderId,priceCents:r.priceCents,sellerId:cfg.collectorId,applicationId:cfg.applicationId});
    stage='order_binding';
    const saved=await rpc(cfg,fetchImpl,'babo_beta_orders_finish',finishArgs(r,cfg,accepted.providerOrderId));
    if(saved?.state!=='ready'||saved.orderId!==r.orderId||saved.providerOrderId!==accepted.providerOrderId)throw Error('Binding not persisted');
    const again=await rpc(cfg,fetchImpl,'babo_beta_orders_reserve',args);
    if(again?.state!=='ready'||again.orderId!==r.orderId||again.providerOrderId!==accepted.providerOrderId)throw Error('Reservation no longer active');
    return response(200,{state:'ready',orderId:r.orderId,checkoutUrl:accepted.checkoutUrl},headers);
   }catch{
    report(stage+'_failed');
    // Never repeat an uncertain provider POST. If finalization succeeded but a
    // later check failed, the immutable ready binding is preserved.
    try{await rpc(cfg,fetchImpl,'babo_beta_orders_finish',finishArgs(r,cfg,null));}catch{}
    return response(202,{state:'uncertain',orderId:r.orderId},headers);
   }
  }catch{report(stage+'_failed');return response(503,{error:'Recarga beta indisponível'},headers);}
 };
}
export function createWebhookHandler({env,fetchImpl=fetch,now=()=>Date.now()}){
 return async req=>{
  if(req.method!=='POST')return response(405,{error:'Método inválido'});
  const cfg=readConfig(env,'webhook');if(!cfg)return response(503,{error:'Webhook beta indisponível'});
  let body;try{body=await requestJson(req);}catch{return response(400,{error:'Notificação inválida'});}
  const q=new URL(req.url).searchParams,ids=q.getAll('data.id'),types=q.getAll('type');
  if(ids.length!==1||types.length!==1||types[0]!=='order')return response(401,{error:'Assinatura inválida'});
  const providerOrderId=ids[0];
  if(!verifyTestOrderWebhook({dataId:providerOrderId,requestId:req.headers.get('x-request-id'),signature:req.headers.get('x-signature'),secret:Buffer.from(cfg.secret),now:now(),body,sellerId:cfg.collectorId,applicationId:cfg.applicationId}))
   return response(401,{error:'Assinatura inválida'});
  try{
   const context=await rpc(cfg,fetchImpl,'babo_beta_orders_context',{p_provider_order:providerOrderId,p_collector:cfg.collectorId,p_application:cfg.applicationId});
   // A valid notification may be delivered before checkout binding is persisted.
   // Retry rather than acknowledge and lose it. No write for an unknown order.
   if(!context)return response(503,{error:'Pedido de teste ainda não conciliável'});
   const remote=await mpJson(cfg,fetchImpl,lookupTestOrderRequest(providerOrderId));
   const normalized=normalizeTestOrder(remote,{environment:'sandbox',externalReference:context.externalReference,providerOrderId,priceCents:context.priceCents,createdAt:context.createdAtEpochMs,sellerId:cfg.collectorId,applicationId:cfg.applicationId},now());
   const outcome=await rpc(cfg,fetchImpl,'babo_beta_orders_receive',{
    p_order:normalized.externalReference,p_provider_order:normalized.providerOrderId,p_collector:cfg.collectorId,p_application:cfg.applicationId,
    p_payment:normalized.paymentId,p_amount:normalized.priceCents,p_paid:normalized.paidCents,p_provider_at:new Date(normalized.providerUpdatedAt).toISOString(),
    p_status:remote.status,p_detail:remote.status_detail,p_evaluation:normalized.result});
   if(!OUTCOMES.has(outcome)||outcome==='unmatched')throw Error('Invalid reconciliation');
   return response(200,{received:true});
  }catch{return response(503,{error:'Conciliação indisponível'});}
 };
}
