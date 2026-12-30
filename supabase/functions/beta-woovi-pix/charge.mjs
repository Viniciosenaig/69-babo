import { Buffer } from 'node:buffer';
import { createPublicKey, verify } from 'node:crypto';

const SANDBOX = 'https://api.woovi-sandbox.com';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const E2E = /^E[0-9]{8}[0-9A-Za-z]{23}$/;
const COMPLETE = 'OPENPIX:CHARGE_COMPLETED';
const cents = n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
const failure = code => Object.assign(new Error(code), { code });

export function signedEvent(raw, signature, key) {
      if (!(raw instanceof Uint8Array) || raw.byteLength > 65536 ||
          typeof signature !== 'string' || !/^[A-Za-z0-9+/]{64,1024}={0,2}$/.test(signature) ||
          !verify('sha256',raw,key,Buffer.from(signature,'base64'))) throw failure('invalid_signature');
      return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
}
export function wooviLab({appId, publicKey, recipientPixKey, transport, lookup, readPayment, settle}) {
  if (!appId || !recipientPixKey || ![transport,lookup,readPayment,settle].every(x => typeof x === 'function')) throw failure('configuration');
  const key = createPublicKey(publicKey);
  if (key.asymmetricKeyType !== 'rsa') throw failure('configuration');
  const env = 'woovi-sandbox';
  function validate(o) {
    if (!o || !UUID.test(o.id) || !cents(o.amount) || !cents(o.coins) || o.provider !== env) throw failure('order');
  }
  async function api(method, path, body) {
    const res = await transport(SANDBOX + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: {Authorization: appId, Accept: 'application/json', ...(body ? {'Content-Type':'application/json'} : {})},
      ...(body ? {body:JSON.stringify(body)} : {})
    });
    if (!res.ok) throw failure('provider_unavailable');
    return (await res.json())?.charge;
  }
  function assertMatch(c,o) {
    if (c?.correlationID !== o.id || c?.value !== o.amount || c?.pixKey !== recipientPixKey ||
        typeof c?.transactionID !== 'string' || !/^[0-9a-zA-Z-]{12,100}$/.test(c.transactionID) ||
        (o.transactionId && c.transactionID !== o.transactionId)) throw failure('charge_mismatch');
  }
  function qr(c,o) {
    assertMatch(c,o);
    if (c.status !== 'ACTIVE' || typeof c.brCode !== 'string' || !/^000201[\x20-\x7e]{20,4090}$/.test(c.brCode)) throw failure('invalid_qr');
    const image = new URL(c.qrCodeImage);
    if (image.origin !== SANDBOX || image.username || image.password || !image.pathname.startsWith('/openpix/charge/brcode/image/')) throw failure('invalid_qr');
    return {transactionId:c.transactionID,brCode:c.brCode,qrCodeImage:image.href};
  }
  return {
    async create(o) {
      validate(o);
      const existing = await transport(SANDBOX+'/api/v1/charge/'+o.id,{
        method:'GET',headers:{Authorization:appId},redirect:'error',signal:AbortSignal.timeout(5000)
      });
      if (existing.ok) return qr((await existing.json())?.charge,o);
      if (existing.status !== 404 || o.transactionId) throw failure('provider_unavailable');
      return qr(await api('POST','/api/v1/charge',{correlationID:o.id,value:o.amount}),o);
    },
    async webhook(raw, signature) {
      const event = signedEvent(raw,signature,key);
      if (event?.event !== COMPLETE) return 'ignored';
      const id = event.charge?.correlationID;
      if (!UUID.test(id)) throw failure('order');
      const o = await lookup(id);
      validate(o);
      if (o.id !== id || !o.transactionId || (event.charge.transactionID != null && event.charge.transactionID !== o.transactionId) ||
          event.charge.status !== 'COMPLETED' || event.charge.value !== o.amount ||
          event.pix?.value !== o.amount) throw failure('event_mismatch');
      if (!E2E.test(event.pix?.endToEndId)) throw failure('event_payment_id_format');
      const c = await api('GET','/api/v1/charge/'+id);
      assertMatch(c,o);
      // A struct with incomplete provider data stays uncredited; no fallbacks to the event alone.
      const pay = await readPayment(c, event.pix.endToEndId);
      if (c.status !== 'COMPLETED' || pay?.endToEndId !== event.pix.endToEndId ||
          pay?.currency !== 'BRL' || pay?.transactionId !== o.transactionId || pay?.value !== o.amount || pay?.refunds?.length !== 0 || !Array.isArray(pay?.refunds)) throw failure('not_confirmed');
      return settle({orderId:id, amount:o.amount, transactionId:o.transactionId, endToEndId:pay.endToEndId});
    }
  };
}
