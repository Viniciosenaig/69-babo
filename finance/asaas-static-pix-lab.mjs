// Isolated server-side QA candidate. No production URLs, real wallet, or default network transport.
// Orders and credentials must come from trusted server configuration, never the browser.
const BASE = "https://api-sandbox.asaas.com/v3";
const TTL = 900;
const tokenId = v => typeof v === "string" && /^[a-zA-Z0-9_-]{8,100}$/.test(v);
const paymentId = v => tokenId(v) && v.startsWith("pay_");
const date = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
const cents = v => typeof v === "number" && Number.isFinite(v) &&
  Math.abs(v * 100 - Math.round(v * 100)) < 0.000001 ? Math.round(v * 100) : NaN;
const noRefunds = v => v === null || (Array.isArray(v) && v.length === 0);
const safePositive = v => Number.isSafeInteger(v) && v > 0;
const validKey = v => typeof v === "string" && v.startsWith("$aact_") && !/\s/.test(v);
const clone = v => structuredClone(v);

export function createStaticPixLab({environment, qrApiKey, readApiKey, addressKey, request, now = Date.now}) {
  if (environment !== "sandbox" || typeof request !== "function" ||
      !validKey(qrApiKey) || !validKey(readApiKey) || qrApiKey === readApiKey ||
      typeof addressKey !== "string" || !addressKey.trim() || addressKey.length > 140)
    throw new Error("Sandbox configuration required");
  // Deliberately in-memory: this is a disposable test ledger, NOT the wallet.
  const orders = new Map(), qrBindings = new Map(), paymentBindings = new Map(), credits = new Map();
  async function api(path, method = "GET", body) {
    const res = await request(BASE + path, {
      method, redirect:"error", signal:AbortSignal.timeout(10000),
      headers:{access_token:method === "POST" ? qrApiKey : readApiKey, Accept:"application/json", "User-Agent":"69BABO-Beta/1.0",
        ...(body ? {"Content-Type":"application/json"} : {})},
      ...(body ? {body:JSON.stringify(body)} : {})
    });
    if (!res.ok) throw new Error("Asaas sandbox unavailable");
    return res.json();
  }
  function reserve({id, userId, amountCents, coins}) {
    if (!tokenId(id) || !tokenId(userId) || !safePositive(amountCents) || !safePositive(coins))
      throw new Error("Invalid server reservation");
    const existing = orders.get(id);
    if (existing) {
      if (existing.userId !== userId || existing.amountCents !== amountCents || existing.coins !== coins)
        throw new Error("Immutable order mismatch");
      return;
    }
    orders.set(id,{id,userId,amountCents,coins,state:"reserved"});
  }
  function owned(id,userId) {
    const o = orders.get(id);
    if (!o || o.userId !== userId) throw new Error("Order not available");
    return o;
  }
  async function issue(id,userId) {
    const o = owned(id,userId);
    if(o.state === "issued" && now() < o.expiresAt)
      return clone({testOnly:true, qrId:o.qrId, payload:o.payload, expiresAt:o.expiresAt});
    if(o.state !== "reserved") throw new Error("Issue unavailable; do not reissue");
    o.state = "issuing"; // Claim before awaiting I/O; production needs a durable SQL reservation.
    const requestedAt = now();
    try {
      const q = await api("/pix/qrCodes/static","POST",{
        addressKey, description:"Recarga 69 BABO - Sandbox",
        value:o.amountCents / 100, format:"PAYLOAD", expirationSeconds:TTL,
        allowsMultiplePayments:false, externalReference:o.id
      });
      if (!tokenId(q?.id) || typeof q.payload !== "string" || q.payload.length < 20 ||
          q.payload.length > 8192 || qrBindings.has(q.id) || now() >= requestedAt + TTL*1000)
        throw new Error("Invalid or duplicate QR");
      // Treat the provider payload as opaque in the lab; do not display it to real users.
      qrBindings.set(q.id,o.id);
      Object.assign(o,{state:"issued",qrId:q.id,payload:q.payload,expiresAt:requestedAt+TTL*1000});
      return clone({testOnly:true,qrId:o.qrId,payload:o.payload,expiresAt:o.expiresAt});
    } catch(e) {
      o.state="review"; // Timeout/ambiguous response never triggers another POST.
      throw e;
    }
  }
  const result = (state,creditedNow=false) => ({state,creditedNow,testOnly:true,realWalletCredited:false});
  function review(o) { o.state="review"; return result("review"); }
  const matches = (p,o,id) => p && p.id === id && paymentId(p.id) &&
    p.pixQrCodeId === o.qrId && p.billingType === "PIX" && p.deleted === false &&
    cents(p.value) === o.amountCents;
  async function statement(payment, o) {
    if (!date(payment.creditDate)) return null;
    // Consult the statement for the credit date, bounded pagination; incomplete data fails closed.
    const base = "/financialTransactions?startDate="+payment.creditDate+"&finishDate="+payment.creditDate+"&limit=100";
    const related = [];
    const seen = new Set();
    for(let offset=0;offset<1000;offset+=100) {
      const page=await api(base+"&offset="+offset);
      if(!Array.isArray(page?.data) || page.data.length>100 || typeof page.hasMore!=="boolean" ||
         (page.hasMore && page.data.length!==100)) return null;
      for(const e of page.data) {
        if(!tokenId(e?.id) || seen.has(e.id)) return null;
        seen.add(e.id);
        if(e.paymentId===payment.id) related.push(e);
      }
      if(!page.hasMore) {
        const received=related.filter(e=>e.type==="PAYMENT_RECEIVED");
        // Fee is separate; unknown/refund/reversal/custody entries require manual review.
        if(related.some(e=>!["PAYMENT_RECEIVED","PAYMENT_FEE"].includes(e.type)) ||
           received.length!==1 || cents(received[0].value)!==o.amountCents) return null;
        return received[0].id;
      }
    }
    return null;
  }
  async function reconcile(id,userId) {
    const o=owned(id,userId);
    if (!["issued","credited"].includes(o.state)) return result("review");
    const page=await api("/payments?pixQrCodeId="+encodeURIComponent(o.qrId)+"&limit=2");
    if(!Array.isArray(page?.data) || page.hasMore!==false || page.data.length>1) return review(o);
    if(page.data.length===0) {
      if(credits.has(id) || now()>=o.expiresAt) return review(o);
      return result("pending");
    }
    const pId=page.data[0]?.id;
    if(!matches(page.data[0],o,pId)) return review(o);
    // Re-read the source of truth instead of trusting browser data or a notification.
    const p=await api("/payments/"+encodeURIComponent(pId));
    if(!matches(p,o,pId) || !noRefunds(p.refunds)) return review(o);
    if(p.status!=="RECEIVED") {
      if(["PENDING","CONFIRMED"].includes(p.status) && !credits.has(id) && now()<o.expiresAt)
        return result("pending");
      return review(o);
    }
    // In the lab we cannot confirm an exact bank settlement timestamp. Late
    // evidence is reviewed, not discarded or automatically credited.
    if(!credits.has(id) && now() >= o.expiresAt) return review(o);
    const statementId=await statement(p,o);
    if(!statementId) return review(o);
    // Synchronous atomic section in this process only. Replace with a DB transaction +
    // unique QR, provider payment and credit IDs before enabling a real wallet.
    if(o.state==="review" || (!credits.has(id) && now() >= o.expiresAt)) return review(o);
    const prior=credits.get(id);
    if(prior) return prior.paymentId===p.id && prior.statementId===statementId ? result("credited") : review(o);
    if(paymentBindings.has(p.id) || [...credits.values()].some(c=>c.statementId===statementId)) return review(o);
    paymentBindings.set(p.id,id);
    credits.set(id,{userId:o.userId,coins:o.coins,amountCents:o.amountCents,paymentId:p.id,statementId});
    o.state="credited";
    return result("credited",true);
  }
  function testBalance(userId) {
    return [...credits.values()].filter(c=>c.userId===userId).reduce((sum,c)=>sum+c.coins,0);
  }
  return {reserve,issue,reconcile,testBalance};
}
