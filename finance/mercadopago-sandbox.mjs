// Server-only candidate for homologation. Not an endpoint or a wallet writer.
// Only test-mode responses may be evaluated. No production switch is provided.
import {createHmac, timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';

const PAYMENT_ID = /^[1-9][0-9]{0,24}$/;
const ORDER_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const REQUEST_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const HOLD = reason => Object.freeze({decision:'hold',reason});

export function providerId(value) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return null;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const v = String(value);
  return PAYMENT_ID.test(v) ? v : null;
}
export function exactCents(amount) {
  if (typeof amount !== 'number' && typeof amount !== 'string') return null;
  const s = String(amount);
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac=''] = s.split('.');
  const c = Number(whole) * 100 + Number(frac.padEnd(2,'0'));
  return Number.isSafeInteger(c) ? c : null;
}

export function authenticatedPaymentEvent({url,headers,body,secret,nowSeconds,windowSeconds=300}) {
  // Date/window enforcement is a conservative lab policy; validate retries before rollout.
  if(typeof secret!=='string'||secret.length<16||!Number.isSafeInteger(nowSeconds)||!Number.isSafeInteger(windowSeconds)||windowSeconds<1||windowSeconds>900) return null;
  let query;
  try { query = new URL(url).searchParams; } catch {return null;}
  const ids=query.getAll('data.id'), types=query.getAll('type');
  if(ids.length!==1||types.length!==1||types[0]!=='payment') return null;
  const id=providerId(ids[0]);
  if(!id||body?.type!=='payment'||providerId(body?.data?.id)!==id||body?.live_mode!==false) return null;
  const requestId=headers.get('x-request-id'), signature=headers.get('x-signature');
  if(!REQUEST_ID.test(requestId??'')||typeof signature!=='string') return null;
  const fields=new Map();
  for(const part of signature.split(',')) {
    const m=part.trim().match(/^(ts|v1)=([^=,]+)$/);
    if(!m||fields.has(m[1])) return null;
    fields.set(m[1],m[2]);
  }
  const ts=fields.get('ts'), v1=fields.get('v1');
  if(!/^\d{10}$/.test(ts??'')||!(/^[\da-f]{64}$/i.test(v1??''))||Math.abs(nowSeconds-Number(ts))>windowSeconds) return null;
  const mac=createHmac('sha256',secret).update('id:'+id+';request-id:'+requestId+';ts:'+ts+';').digest();
  return timingSafeEqual(mac,Buffer.from(v1,'hex')) ? id : null;
}

export async function readSandboxPayment({paymentId,accessToken,fetchImpl=fetch}) {
  const id=providerId(paymentId);
  if(!id||typeof accessToken!=='string'||!accessToken) throw new Error('Provider configuration unavailable');
  // Strictly a read; fixed official API origin; never creates or refunds payments.
  const response=await fetchImpl('https://api.mercadopago.com/v1/payments/'+id,{method:'GET',headers:{Authorization:'Bearer '+accessToken,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok) throw new Error('Provider verification unavailable');
  const payment=await response.json();
  if(payment?.live_mode!==false||providerId(payment?.id)!==id) throw new Error('Test payment required');
  return payment;
}

export function evaluateSandboxSettlement({order,payment,verifiedPaymentId,collectorId,priorPaymentId=null,creditExists=false}) {
  // Invoke ONLY with the result of a fresh authenticated provider API read;
  // never a browser redirect, client request, or notification body.
  const intendedId=providerId(verifiedPaymentId), seller=providerId(collectorId);
  if(!order||!ORDER_ID.test(order.id??'')||!Number.isSafeInteger(order.coins)||order.coins<=0||!Number.isSafeInteger(order.price_cents)||order.price_cents<=0) return HOLD('order');
  if(order.environment!=='sandbox'||payment?.live_mode!==false) return HOLD('environment');
  if(!intendedId||providerId(payment?.id)!==intendedId||!seller||providerId(payment.collector_id)!==seller||payment.external_reference!==order.id) return HOLD('identity');
  if(payment.currency_id!=='BRL'||exactCents(payment.transaction_amount)!==order.price_cents) return HOLD('amount');
  if(payment.status!=='approved'||payment.status_detail!=='accredited'||exactCents(payment.transaction_amount_refunded)!==0) return HOLD('status');
  if(priorPaymentId!==null&&providerId(priorPaymentId)!==intendedId) return HOLD('payment_conflict');
  if(order.status==='approved'&&creditExists===true&&providerId(priorPaymentId)===intendedId) return Object.freeze({decision:'duplicate',paymentId:intendedId});
  if(order.status!=='pending'||creditExists!==false||priorPaymentId!==null) return HOLD('ledger_state');
  // This is an authorization candidate, NOT a credit. A locked DB transaction
  // must independently check order/payment uniqueness and apply the ledger.
  return Object.freeze({decision:'credit_candidate',orderId:order.id,paymentId:intendedId,coins:order.coins,priceCents:order.price_cents});
}
