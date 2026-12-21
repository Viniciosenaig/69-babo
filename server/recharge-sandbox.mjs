// SERVER-ONLY SANDBOX. No real gateway call, customer data, provider credentials,
// withdrawals or spendable production balance. The trusted adapter is injected.
import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const id=v=>typeof v==='string'&&uuid.test(v);
const opaque=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(v);
const decimalId=v=>typeof v==='string'&&/^\d{1,30}$/.test(v);
const safeTime=v=>Number.isSafeInteger(v)&&v>=0;
const fail=(status=409)=>Object.freeze({ok:false,status});
const ok=x=>Object.freeze({ok:true,...x});
const current=(at,until,now)=>safeTime(at)&&safeTime(until)&&at<=now&&now<until;
const paymentId=v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0?String(v):decimalId(v)?v:null;
export function exactCents(value){
 // Parse decimal text, with at most two significant fractional digits. No rounding.
 if(typeof value!=='string'&&typeof value!=='number')return null;
 const m=/^(0|[1-9]\d{0,10})(?:\.(\d{1,2}))?$/.exec(String(value));
 if(!m)return null;const cents=Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'));
 return Number.isSafeInteger(cents)?cents:null;
}
function packages(catalog){
 if(catalog?.currency!=='BRL'||catalog?.status!=='preview'||catalog.rechargeSelection?.paymentsEnabled!==false||!Array.isArray(catalog.packages))throw Error('Invalid sandbox catalog');
 const result=new Map();
 for(const p of catalog.packages){
  if(!Number.isSafeInteger(p.coins)||p.coins<1||!Number.isSafeInteger(p.cents)||p.cents<1||result.has(p.coins)||typeof p.name!=='string')throw Error('Invalid package');
  result.set(p.coins,Object.freeze({coins:p.coins,priceCents:p.cents,firstOnly:p.firstPurchaseOnly===true}));
 }
 if(result.size!==10||catalog.finance?.platformPercent!==70||catalog.finance?.creatorPercent!==30)throw Error('Catalog mismatch');
 return result;
}
const validSession=(s,now)=>s?.environment==='sandbox'&&s.testOnly===true&&s.revoked===false&&id(s.userId)&&id(s.sessionId)&&current(s.authenticatedAt,s.expiresAt,now);
const validEligibility=(e,s,now)=>e?.environment==='sandbox'&&e.testOnly===true&&e.userId===s.userId&&e.sessionId===s.sessionId&&e.ageEvidence==='synthetic_verified'&&e.termsAccepted===true&&e.blocked===false&&e.suspended===false&&current(e.checkedAt,e.expiresAt,now);
const sandboxUrl=(raw,preferenceId)=>{
 try{const u=new URL(raw);return u.protocol==='https:'&&u.hostname==='sandbox.mercadopago.com.br'&&!u.username&&!u.password&&!u.port&&u.pathname==='/checkout/v1/redirect'&&u.searchParams.size===1&&u.searchParams.getAll('pref_id').length===1&&u.searchParams.get('pref_id')===preferenceId&&!u.hash;}catch{return false;}
};
export function createRechargeSandbox({enabled=false,catalog,verifySession,loadEligibility,createPreference,repo,now=()=>Date.now()}={}){
 const products=enabled===true?packages(catalog):null;
 if(enabled===true&&([verifySession,loadEligibility,createPreference,repo?.reserve,repo?.attachPreference,repo?.markUncertain].some(x=>typeof x!=='function')))throw Error('Sandbox dependencies unavailable');
 return async function checkout({credential,requestId,coins,confirmed,environment}={}){
  if(enabled!==true)return fail(503);
  if(environment!=='sandbox'||confirmed!==true||typeof credential!=='string'||!credential||credential.length>8192||!id(requestId)||!products.has(coins))return fail(400);
  let order;
  try{
   const session=await verifySession(credential);if(!validSession(session,now()))return fail(401);
   const eligibility=await loadEligibility({userId:session.userId,sessionId:session.sessionId});
   if(!validEligibility(eligibility,session,now()))return fail(403);
   const p=products.get(coins);
   // Atomic repository reservation: account lock; immutable package and one in-flight order.
   const reserved=await repo.reserve({requestId,buyerId:session.userId,sessionId:session.sessionId,environment:'sandbox',...p,createdAt:now()});
   if(!reserved?.order)return fail(409);
   order=reserved.order;
   if(order.buyerId!==session.userId||order.sessionId!==session.sessionId||order.requestId!==requestId||order.environment!=='sandbox'||order.coins!==p.coins||order.priceCents!==p.priceCents||!id(order.id))return fail(409);
   if(reserved.result==='existing'){
    if(order.status==='awaiting_payment'&&opaque(order.preferenceId)&&sandboxUrl(order.checkoutUrl,order.preferenceId))return ok({status:200,orderId:order.id,checkoutUrl:order.checkoutUrl,coins:p.coins,priceCents:p.priceCents,testOnly:true});
    return fail(409);
   }
   if(reserved.result!=='reserved'||order.status!=='creating')return fail(409);
   const before=await verifySession(credential);
   if(!validSession(before,now())||before.userId!==session.userId||before.sessionId!==session.sessionId||!validEligibility(await loadEligibility({userId:before.userId,sessionId:before.sessionId}),before,now())){await repo.markUncertain({orderId:order.id,requestId});return fail(403);}
   // A preference can be created only once; ambiguous provider outcome is held for reconciliation.
   const pref=await createPreference({environment:'sandbox',externalReference:order.id,requestId,coins:p.coins,priceCents:p.priceCents,currency:'BRL'});
   if(pref?.environment!=='sandbox'||pref.externalReference!==order.id||!opaque(pref.id)||!sandboxUrl(pref.sandboxInitPoint,pref.id))throw Error('Invalid sandbox preference');
   const attached=await repo.attachPreference({orderId:order.id,requestId,preferenceId:pref.id,checkoutUrl:pref.sandboxInitPoint});
   if(attached!==true)throw Error('Preference not attached');
   // Recheck session before returning any checkout URL.
   const fresh=await verifySession(credential);
   if(!validSession(fresh,now())||fresh.userId!==session.userId||fresh.sessionId!==session.sessionId||!validEligibility(await loadEligibility({userId:fresh.userId,sessionId:fresh.sessionId}),fresh,now()))return fail(403);
   return ok({status:201,orderId:order.id,checkoutUrl:pref.sandboxInitPoint,coins:p.coins,priceCents:p.priceCents,testOnly:true});
  }catch{if(order?.status==='creating')try{await repo.markUncertain({orderId:order.id,requestId});}catch{}return fail(503);}
 };
}
// Mercado Pago payment notification contract: verify query data.id and request-id,
// then query the provider server-side. Body or browser redirect cannot prove payment.
export function verifyMercadoPagoNotification({dataId,requestId,signature,secret,now}){
 if(!decimalId(dataId)||!opaque(requestId)||typeof signature!=='string'||signature.length>256||!Buffer.isBuffer(secret)||secret.length<32||!safeTime(now))return false;
 const fields=signature.split(',').map(x=>x.trim().split('='));
 if(fields.length!==2||fields.some(a=>a.length!==2)||new Set(fields.map(a=>a[0])).size!==2)return false;
 const v=Object.fromEntries(fields);
 if(!/^\d{10}$/.test(v.ts??'')||!/^\p{ASCII_Hex_Digit}{64}$/u.test(v.v1??'')||Math.abs(now-Number(v.ts)*1000)>300000)return false;
 const expected=createHmac('sha256',secret).update('id:'+dataId+';request-id:'+requestId+';ts:'+v.ts+';').digest();
 return timingSafeEqual(expected,Buffer.from(v.v1,'hex'));
}
const observedStatuses=new Set(['pending','in_process','approved','rejected','cancelled','refunded','charged_back','in_mediation']);
export function normalizeSandboxPayment(remote,{dataId,collectorId,now}){
 if(!remote||remote.live_mode!==false||paymentId(remote.id)!==dataId||paymentId(remote.collector_id)!==collectorId||!id(remote.external_reference)||remote.currency_id!=='BRL'||!observedStatuses.has(remote.status)||!opaque(remote.preference_id)||!safeTime(remote.observed_at)||remote.observed_at>now)return null;
 const amount=exactCents(remote.transaction_amount),refunded=exactCents(remote.transaction_amount_refunded);
 if(amount===null||amount<1||refunded===null||refunded>amount)return null;
 if(remote.status==='approved'&&remote.status_detail!=='accredited')return null;
 return Object.freeze({environment:'sandbox',paymentId:dataId,collectorId,orderId:remote.external_reference,preferenceId:remote.preference_id,amountCents:amount,refundedCents:refunded,status:remote.status,observedAt:remote.observed_at});
}
export function createRechargeWebhook({enabled=false,secret,collectorId,lookupPayment,repo,now=()=>Date.now()}={}){
 if(enabled===true&&(!Buffer.isBuffer(secret)||secret.length<32||!decimalId(collectorId)||typeof lookupPayment!=='function'||typeof repo?.reconcile!=='function'))throw Error('Sandbox notification unavailable');
 const key=enabled===true?Buffer.from(secret):null;
 return async function webhook({dataId,requestId,signature,body}={}){
  if(enabled!==true)return fail(503);
  try{
   if(!verifyMercadoPagoNotification({dataId,requestId,signature,secret:key,now:now()}))return fail(401);
   if(body?.type!=='payment'||body.live_mode!==false||paymentId(body.data?.id)!==dataId)return fail(400);
   const remote=await lookupPayment(dataId);
   const payment=normalizeSandboxPayment(remote,{dataId,collectorId,now:now()});
   if(!payment)return fail(409);
   const result=await repo.reconcile(payment);
   if(!['credited','duplicate','pending','terminal','reversed','review','stale'].includes(result))return fail(409);
   return ok({status:200,result});
  }catch{return fail(503);}
 };
}
// In-memory implementation of repository contract for synthetic test accounts ONLY.
// A production transaction must implement these operations atomically in PostgreSQL.
export function createRechargeSandboxLedger({expectedCollectorId,catalog}={}){
 if(!decimalId(expectedCollectorId))throw Error('Invalid synthetic collector');
 const products=packages(catalog);
 const orders=new Map(),byRequest=new Map(),paymentOrders=new Map(),balances=new Map(),frozen=new Set(),credits=new Map(),refunds=new Set();
 const snapshot=o=>Object.freeze({...o});
 const active=o=>['creating','awaiting_payment','uncertain','pending','review'].includes(o.status);
 const result=(status,order)=>({result:status,order:snapshot(order)});
 return Object.freeze({
  async reserve(input){
   const packageQuote=products.get(input.coins);
   if(!packageQuote||packageQuote.priceCents!==input.priceCents||packageQuote.firstOnly!==input.firstOnly||!safeTime(input.createdAt)||input.environment!=='sandbox'||!id(input.buyerId)||!id(input.requestId)||!id(input.sessionId)||frozen.has(input.buyerId))return null;
   const prior=byRequest.get(input.requestId);
   if(prior){const o=orders.get(prior);return o.buyerId===input.buyerId&&o.sessionId===input.sessionId&&o.coins===input.coins&&o.priceCents===input.priceCents?result('existing',o):null;}
   const owned=[...orders.values()].filter(x=>x.buyerId===input.buyerId);
   if(owned.some(active)||input.firstOnly&&owned.some(x=>credits.has(x.id)))return null;
   const o={...input,id:randomUUID(),status:'creating',preferenceId:null,checkoutUrl:null,paymentId:null,lastObserved:null,lastStatus:null,lastRefund:0};
   orders.set(o.id,o);byRequest.set(o.requestId,o.id);return result('reserved',o);
  },
  async attachPreference({orderId,requestId,preferenceId,checkoutUrl}){
   const o=orders.get(orderId);if(!o||o.requestId!==requestId||o.status!=='creating'||!sandboxUrl(checkoutUrl,preferenceId)||[...orders.values()].some(x=>x.preferenceId===preferenceId))return false;
   o.preferenceId=preferenceId;o.checkoutUrl=checkoutUrl;o.status='awaiting_payment';return true;
  },
  async markUncertain({orderId,requestId}){const o=orders.get(orderId);if(o?.requestId===requestId&&o.status==='creating')o.status='uncertain';},
  async reconcile(p){
   const o=orders.get(p.orderId);
   if(!o||p.environment!=='sandbox'||p.collectorId!==expectedCollectorId||!opaque(p.preferenceId)||o.preferenceId!==p.preferenceId||o.priceCents!==p.amountCents||!decimalId(p.paymentId)||!safeTime(p.observedAt)||p.observedAt<o.createdAt||!observedStatuses.has(p.status)||!Number.isSafeInteger(p.refundedCents)||p.refundedCents<0||p.refundedCents>p.amountCents)return 'conflict';
   const other=paymentOrders.get(p.paymentId);if(other&&other!==o.id)return 'conflict';
   if(o.paymentId&&o.paymentId!==p.paymentId){frozen.add(o.buyerId);o.status='review';return 'review';}
   if(o.lastObserved!==null&&p.observedAt<o.lastObserved)return 'stale';
   if(o.lastObserved===p.observedAt){
    if(o.lastStatus===p.status&&o.lastRefund===p.refundedCents)return 'duplicate';
    frozen.add(o.buyerId);o.status='review';return 'review';
   }
   if(['reversed','review','terminal'].includes(o.status)){if(o.status==='terminal'&&p.status==='approved'){o.status='review';frozen.add(o.buyerId);return 'review';}return 'duplicate';}
   o.paymentId=p.paymentId;paymentOrders.set(p.paymentId,o.id);o.lastObserved=p.observedAt;o.lastStatus=p.status;o.lastRefund=p.refundedCents;
   if(['refunded','charged_back','in_mediation'].includes(p.status)||p.refundedCents>0){
    // Only a verified full refund of wholly unspent synthetic credit is compensable automatically.
    if(p.status==='refunded'&&p.refundedCents===o.priceCents&&credits.has(o.id)&&!refunds.has(o.id)&&credits.get(o.id).unspent===o.coins){
     balances.set(o.buyerId,(balances.get(o.buyerId)??0)-o.coins);refunds.add(o.id);o.status='reversed';return 'reversed';
    }
    frozen.add(o.buyerId);o.status='review';return 'review';
   }
   if(credits.has(o.id)){
    if(p.status==='approved')return 'duplicate';
    frozen.add(o.buyerId);o.status='review';return 'review';
   }
   if(p.status==='approved'){credits.set(o.id,{unspent:o.coins});balances.set(o.buyerId,(balances.get(o.buyerId)??0)+o.coins);o.status='credited';return 'credited';}
   if(['rejected','cancelled'].includes(p.status)){
    // A preference can admit another payment attempt; keep locked for reconciliation.
    o.status='review';frozen.add(o.buyerId);return 'review';
   }
   o.status='pending';return 'pending';
  },
  order(id){const o=orders.get(id);return o?snapshot(o):null;},
  wallet(buyer){return Object.freeze({testOnly:true,purchasedCoins:balances.get(buyer)??0,withdrawableCents:0,frozen:frozen.has(buyer)});},
  spendSynthetic(buyer,coins){
   if(frozen.has(buyer)||!Number.isSafeInteger(coins)||coins<1||(balances.get(buyer)??0)<coins)return false;
   let left=coins;for(const [orderId,c] of credits){if(orders.get(orderId).buyerId!==buyer||refunds.has(orderId))continue;const n=Math.min(left,c.unspent);c.unspent-=n;left-=n;if(!left)break;}
   balances.set(buyer,balances.get(buyer)-coins);return true;
  }
 });
}
