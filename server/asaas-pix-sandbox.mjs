// Server-only adapter for isolated Asaas Sandbox QA. Never import into browser code.
// No production URL, no automatic wallet credit and no payment creation on import.
const BASE = "https://api-sandbox.asaas.com/v3";
const id = (value, prefix) => typeof value === "string" && value.startsWith(prefix) && /^[a-zA-Z0-9_-]{4,100}$/.test(value);
const cents = value => typeof value === "number" && Number.isFinite(value) ? Math.round(value * 100) : NaN;

export function validatePixOrder(order) {
  if (!order || order.environment !== "sandbox" || order.method !== "PIX" ||
      !id(order.customerId, "cus_") || !/^[a-zA-Z0-9_-]{8,100}$/.test(order.reference ?? "") ||
      !Number.isSafeInteger(order.amountCents) || order.amountCents <= 0) {
    throw new Error("Invalid sandbox Pix order");
  }
}

export function validatePixPayment(payment, order, paymentId) {
  validatePixOrder(order);
  if (!id(payment?.id, "pay_") || (paymentId && payment.id !== paymentId) ||
      payment.billingType !== "PIX" || payment.customer !== order.customerId ||
      payment.externalReference !== order.reference || cents(payment.value) !== order.amountCents ||
      payment.deleted !== false) throw new Error("Payment does not match reserved Pix order");
  return payment;
}

export function createAsaasSandboxAdapter({apiKey, request = fetch}) {
  if (typeof apiKey !== "string" || !apiKey.startsWith("$aact_") || apiKey.length < 32 || /\s/.test(apiKey)) throw new Error("Missing sandbox credential");

  async function api(path, method = "GET", body) {
    const response = await request(BASE + path, {
      method, headers: {access_token:apiKey,Accept:"application/json","User-Agent":"69BABO-Beta/1.0",...(body ? {"content-type":"application/json"} : {})},
      ...(body ? {body: JSON.stringify(body)} : {}), redirect:"error", signal:AbortSignal.timeout(10000)
    });
    if (!response.ok) { await response.body?.cancel(); throw new Error("Sandbox provider unavailable"); }
    return response.json();
  }

  // Only call after a durable server-side order has been reserved. Never accept
  // amount, customer, or reference directly from untrusted client input.
  // The caller must serialize create/retry by order reference in the database.
  async function createOrRecover(order) {
    validatePixOrder(order);
    const existing = await api("/payments?externalReference=" + encodeURIComponent(order.reference) + "&limit=2");
    if (!Array.isArray(existing?.data) || existing.data.length > 1 || existing.hasMore !== false) throw new Error("Non-unique order reference");
    const payment = existing.data[0] ?? await api("/payments","POST",{
      customer:order.customerId,billingType:"PIX",value:order.amountCents/100,
      externalReference:order.reference,description:"Recarga de teste - Sandbox",
      dueDate:new Date(Date.now()+86400000*3).toISOString().slice(0,10)
    });
    return validatePixPayment(payment,order);
  }

  async function readPayment(order, paymentId) {
    validatePixOrder(order);
    if (!id(paymentId,"pay_")) throw new Error("Invalid payment ID");
    return validatePixPayment(await api("/payments/" + paymentId),order,paymentId);
  }

  async function qrCode(order, paymentId) {
    const payment = await readPayment(order,paymentId);
    if (payment.status !== "PENDING") throw new Error("Payment is not pending");
    const qr = await api("/payments/" + paymentId + "/pixQrCode");
    if (typeof qr?.encodedImage !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(qr.encodedImage) ||
        typeof qr.payload !== "string" || qr.payload.length < 20 || typeof qr.expirationDate !== "string" ||
        !qr.expirationDate) throw new Error("Invalid Pix QR response");
    return {encodedImage:qr.encodedImage,payload:qr.payload,expirationDate:qr.expirationDate};
  }

  async function verifyReceived(order, paymentId) {
    const payment = await readPayment(order,paymentId);
    // A verified result is evidence only. A private database transaction must
    // enforce unique order/provider IDs and credit exactly once. No credit here.
    return {received: payment.status === "RECEIVED" && (!payment.refunds || (Array.isArray(payment.refunds) && payment.refunds.length===0)), paymentId:payment.id};
  }
  return {createOrRecover,qrCode,verifyReceived};
}
