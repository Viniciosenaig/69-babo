// Server-only Checkout Pro Orders contract. Synthetic tests only.
// No credentials, network client, ledger writes, production checkout or public endpoint.
// Docs: https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-orders/create-order
//       https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-orders/notifications
import {createHmac, timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {exactCents} from './recharge-sandbox.mjs';

const orderId = x => typeof x === 'string' && /^ORDTST[0-9A-Z]{26}$/.test(x);
const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const numeric = x => typeof x === 'string' && /^[1-9]\d{0,29}$/.test(x);
const safeId = x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(x);
const payId = x => typeof x === 'string' && /^PAY[0-9A-Z]{26}$/.test(x);
const cents = x => Number.isSafeInteger(x) && x > 0 && x <= 1_000_000;
const decimal = x => (Math.trunc(x/100)).toString() + '.' + String(x%100).padStart(2,'0');
const expected = x => x?.environment === 'sandbox' && numeric(x.sellerId) && numeric(x.applicationId) && uuid(x.externalReference) && cents(x.priceCents);
const decimalId = x => typeof x === 'number' && Number.isSafeInteger(x) && x > 0 ? String(x) : x;
const dateMs = x => typeof x === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(x) ? Date.parse(x) : NaN;
const reject = () => { throw new Error('Invalid sandbox Orders contract'); };

// The amount and coin count MUST come from the trusted immutable reservation,
// never from a browser. A synthetic payer is used only in this rehearsal.
export function pixOnlyConfig(methods) {
  if (!Array.isArray(methods) || methods.length < 1 || methods.length > 250) reject();
  const nonPix = new Set();
  let pix = 0;
  for (const m of methods) {
    if (!m || !/^[a-z0-9_]{1,64}$/.test(m.id ?? '') ||
        !/^[a-z0-9_]{1,64}$/.test(m.payment_type_id ?? '')) reject();
    if (m.id === 'pix') {
      if (m.payment_type_id !== 'bank_transfer' || m.status !== 'active') reject();
      pix++;
    } else nonPix.add(m.id);
  }
  if (pix !== 1) reject();
  // Exclusion API, not an allowlist. Require a human check of the rendered
  // hosted sandbox checkout before allowing any tester to pay.
  return {payment_method: {
    not_allowed_types: ['account_money','credit_card','debit_card','prepaid_card','ticket','atm','wallet'],
    not_allowed_ids: [...nonPix].sort()
  }};
}

export function buildTestOrder({environment,externalReference,requestId,priceCents,coins,payerEmail,paymentMethods} = {}) {
  if(environment !== 'sandbox' || !uuid(externalReference) || !uuid(requestId) || !cents(priceCents) ||
    !Number.isSafeInteger(coins) || coins < 1 || coins > 1000000 ||
    typeof payerEmail !== 'string' || !/^[a-zA-Z0-9._+-]{1,64}@example\.com$/.test(payerEmail)) reject();
  return {path:'/v1/orders',method:'POST',headers:{'X-Idempotency-Key':requestId},
    body:{type:'online',processing_mode:'manual',capture_mode:'automatic',total_amount:decimal(priceCents),
      external_reference:externalReference,payer:{email:payerEmail},config:pixOnlyConfig(paymentMethods),
      items:[{title:'69 BABO - '+coins+' moedas de teste',quantity:1,unit_price:decimal(priceCents)}]}};
}

// Orders TEST URLs use the normal Brazilian checkout domain, but MUST carry a
// test resource ID instead of a production ORD ID. Exact expected ID, path and
// parameter; no credentials, port, alternate query, redirect target or hash.
export function validTestCheckout(raw,id){
  if(!orderId(id) || typeof raw!=='string') return false;
  return raw === 'https://www.mercadopago.com.br/checkout/v1/redirect?order_id='+id;
}

function validRemote(o,x){
  return expected(x) && o && orderId(o.id) && (x.providerOrderId===undefined || o.id===x.providerOrderId) &&
    o.type==='online' && o.processing_mode==='manual' && (!Object.hasOwn(o,'live_mode') || o.live_mode===false) &&
    o.external_reference===x.externalReference && decimalId(o.user_id)===x.sellerId &&
    decimalId(o.integration_data?.application_id)===x.applicationId && o.country_code==='BRA' &&
    o.currency==='BRL' && exactCents(o.total_amount)===x.priceCents;
}

export function acceptTestOrderCreated(o,reservation){
  if(!validRemote(o,reservation) || o.status!=='created' || o.status_detail!=='created' ||
    exactCents(o.total_paid_amount)!==0 || !validTestCheckout(o.checkout_url,o.id)) reject();
  return Object.freeze({environment:'sandbox',providerOrderId:o.id,externalReference:o.external_reference,
    checkoutUrl:o.checkout_url,priceCents:reservation.priceCents});
}

// HMAC is over the query resource ID (lowercase for alphanumeric IDs), request
// header and exact timestamp. Docs show millisecond timestamps; support seconds
// for compatibility. A five-minute replay window is a conservative lab policy.
export function verifyTestOrderWebhook({dataId,requestId,signature,secret,now,body,sellerId,applicationId}={}){
  if(!orderId(dataId) || !safeId(requestId) || !Buffer.isBuffer(secret) || secret.length<32 ||
    !Number.isSafeInteger(now) || !numeric(sellerId) || !numeric(applicationId) ||
    typeof signature!=='string' || signature.length>256 ||
    body?.type!=='order' || body.live_mode!==false || body.data?.id!==dataId ||
    decimalId(body.user_id)!==sellerId || decimalId(body.application_id)!==applicationId) return false;
  const parts=signature.split(',').map(s=>s.trim().split('='));
  if(parts.length!==2 || parts.some(p=>p.length!==2) || new Set(parts.map(p=>p[0])).size!==2) return false;
  const {ts,v1}=Object.fromEntries(parts);
  if(!/^(?:\d{10}|\d{13})$/.test(ts??'') || !/^[0-9a-fA-F]{64}$/.test(v1??'')) return false;
  const ms=Number(ts)*(ts.length===10?1000:1);
  if(Math.abs(now-ms)>300000) return false;
  const mac=createHmac('sha256',secret).update('id:'+dataId.toLowerCase()+';request-id:'+requestId+';ts:'+ts+';').digest();
  return timingSafeEqual(mac,Buffer.from(v1,'hex'));
}

// Only an authenticated server-side GET /v1/orders/{id}, matched to a previously
// stored reservation, may be normalized. Webhook/return-page bodies never qualify.
// Multiple attempts, partial refunds, chargebacks and unknown states require
// review. This is NOT a writer; consumer must atomically enforce freshness,
// uniqueness and state transitions. No automatic reversal in this contract.
export function normalizeTestOrder(remote,reservation,now){
  if(!expected(reservation) || !orderId(reservation.providerOrderId) ||
    !Number.isSafeInteger(now) || !validRemote(remote,reservation)) reject();
  const updatedAt=dateMs(remote.last_updated_date);
  if(!Number.isFinite(updatedAt) || updatedAt>now || !Number.isSafeInteger(reservation.createdAt) ||
    updatedAt<reservation.createdAt) reject();
  const paid=exactCents(remote.total_paid_amount);
  if(paid===null || paid>reservation.priceCents) reject();
  const payments=remote.transactions?.payments??[];
  if(!Array.isArray(payments) || payments.length>20) reject();
  let result='review',payment=null;
  if(remote.status==='processed' && remote.status_detail==='accredited' && paid===reservation.priceCents &&
    payments.length===1) {
    const p=payments[0];
    if(payId(p?.id) && p.payment_method?.id==='pix' && p.payment_method?.type==='bank_transfer' && p.status==='processed' && p.status_detail==='accredited' &&
      exactCents(p.amount)===reservation.priceCents && exactCents(p.paid_amount)===reservation.priceCents) {
      result='credit_candidate';payment=p.id;
    }
  } else if(['created','processing','action_required'].includes(remote.status) && paid===0) result='pending';
  else if(['failed','canceled','expired'].includes(remote.status) && paid===0) result='terminal_review';
  // Any refund indication, including conflicting fields, must not credit.
  const hasRefunds = v => v!==undefined && (!Array.isArray(v) || v.length>0);
  if(hasRefunds(remote.refunds) || payments.some(p=>hasRefunds(p?.refunds) || p?.status==='refunded' || p?.status_detail==='partially_refunded')){
    result='review';payment=null;
  }
  return Object.freeze({environment:'sandbox',providerOrderId:remote.id,externalReference:remote.external_reference,
    priceCents:reservation.priceCents,paidCents:paid,paymentId:payment,providerUpdatedAt:updatedAt,result});
}

export function lookupTestOrderRequest(id){
  if(!orderId(id)) reject();
  return Object.freeze({method:'GET',path:'/v1/orders/'+id});
}
