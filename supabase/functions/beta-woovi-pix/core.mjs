import { Buffer } from 'node:buffer';
import { createPublicKey, timingSafeEqual } from 'node:crypto';
import { E2E, signedEvent, wooviLab } from './charge.mjs';
const BETA='https://qbqwppcpihcunmdbcodv.supabase.co';
const SANDBOX='https://api.woovi-sandbox.com';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const response=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function bounded(req,limit){
  const reader=req.body?.getReader();
  if(!reader) return new Uint8Array();
  const chunks=[];let n=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    n+=value.length;
    if(n>limit){await reader.cancel();throw new Error('oversize');}
    chunks.push(value);
  }
  return Buffer.concat(chunks,n);
}
const same=(x,y)=>{
  if(typeof x!=='string'||!y||x.length!==y.length)return false;
  const a=Buffer.from(x),b=Buffer.from(y);
  return a.length===b.length&&timingSafeEqual(a,b);
};
// Never log provider payloads, IDs, credentials, or raw exception text.
const diagnosticCodes = new Set(['invalid_signature','configuration','order','charge_mismatch','event_mismatch','event_environment_mismatch','event_payment_id_format','not_confirmed','provider_unavailable','database_unavailable','invalid_qr','transaction_mismatch','refund_unavailable','transaction_unavailable']);
export function handler({env,transport=fetch,diagnostic=(code)=>console.warn('woovi_beta_reconciliation:'+code)}){
  return async req=>{
    const relative=new URL(req.url).pathname.replace(/^\/(functions\/v1\/)?beta-woovi-pix(?=\/|$)/,'');
    // Dashboard test calls the function root; this alias has the same operator gate.
    const path=relative===''||relative==='/'?'/pix/woovi':relative;
    if(!['/webhook/woovi','/pix/woovi'].includes(path))return response(404,{error:'not_found'});
    if(req.method!=='POST')return response(405,{error:'method'});
    const appId=env('WOOVI_SANDBOX_APP_ID'), publicKey=env('WOOVI_SANDBOX_PUBLIC_KEY'), recipientPixKey=env('WOOVI_SANDBOX_RECIPIENT_PIX_KEY');
    const service=env('SUPABASE_SERVICE_ROLE_KEY'), operator=env('WOOVI_BETA_OPERATOR_KEY');
    let namedService='';
    try {const k=JSON.parse(env('SUPABASE_SECRET_KEYS')??'{}').beta_backend_20261230;
      if(typeof k==='string'&&/^sb_secret_[A-Za-z0-9_-]{16,512}$/.test(k))namedService=k;
    } catch {}
    const backendKey=namedService||service;
    if(env('SUPABASE_URL')!==BETA) return response(503,{error:'beta_disabled'});
    const enabled=env('WOOVI_BETA_ENABLED')==='true'&&[appId,publicKey,recipientPixKey,backendKey].every(Boolean);
    const probe=path==='/webhook/woovi'&&Boolean(publicKey)&&(enabled||env('WOOVI_BETA_REGISTRATION_PROBE')==='true');
    if(!enabled&&!probe)return response(503,{error:'beta_disabled'});
    let raw,sig;
    if(probe){
      sig=req.headers.get('x-webhook-signature');
      if(!sig)return response(401,{error:'unauthorized'});
      try{
        raw=await bounded(req,65536);
        const key=createPublicKey(publicKey);
        if(key.asymmetricKeyType!=='rsa')return response(503,{error:'beta_disabled'});
        const event=signedEvent(raw,sig,key);
        if(event?.event==='OPENPIX:CHARGE_COMPLETED'&&typeof event.data_criacao==='string'&&
           /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(event.data_criacao)&&
           Number.isFinite(Date.parse(event.data_criacao))&&(Object.keys(event).sort().join(',')==='data_criacao,event'||
            (Object.keys(event).sort().join(',')==='data_criacao,event,evento'&&event.evento==='teste_webhook'))){
          diagnostic('registration_probe');
          return new Response(null,{status:200,headers:{'Cache-Control':'no-store'}});
        }
      }catch(e){
        if(e?.code==='invalid_signature')return response(401,{error:'unauthorized'});
        if(e?.message==='oversize')return response(413,{error:'too_large'});
        return response(503,{error:'reconciliation_pending'});
      }
      if(!enabled)return response(503,{error:'beta_disabled'});
    }
    const rpc=async(name,data)=>{
      const res=await transport(BETA+'/rest/v1/rpc/'+name,{method:'POST',redirect:'error',signal:AbortSignal.timeout(4000),
        headers:{'Content-Type':'application/json',apikey:backendKey,...(namedService?{}:{Authorization:'Bearer '+service})},body:JSON.stringify(data)});
      if(!res.ok)throw new Error('database_unavailable');
      return res.json();
    };
    const lookup=id=>rpc('beta_woovi_order',{p_order:id});
    const settle=p=>rpc('beta_woovi_credit',{p_order:p.orderId,p_amount:p.amount,p_transaction:p.transactionId,p_payment:p.endToEndId});
    const readPayment=async(c,id)=>{
      const get=async (pathname,stage)=>{
        const res=await transport(SANDBOX+pathname,{method:'GET',headers:{Authorization:appId},redirect:'error',signal:AbortSignal.timeout(4000)});
        if(!res.ok)throw Object.assign(new Error('provider_unavailable'),{code:stage+'_unavailable'});
        return res.json();
      };
      const d=await get('/api/v1/transaction/'+id,'transaction');
      const tx=d?.transaction;
      if(tx?.type!=='PAYMENT'||tx?.charge?.correlationID!==c.correlationID||tx?.endToEndId!==id)throw Object.assign(new Error('transaction_mismatch'),{code:'transaction_mismatch'});
      // The charge refund list is anchored to our stable charge correlation ID.
      // Do not confuse it with an individual refund identified by endToEndId.
      if(!UUID.test(c.correlationID))return null;
      const r=await get('/api/v1/charge/'+c.correlationID+'/refund','refund');
      // Woovi Pix operates in BRL. Reject an explicit different currency.
      return {endToEndId:tx.endToEndId,transactionId:c.transactionID,value:tx.value,currency:tx.currency??'BRL',refunds:r?.refunds};
    };
    try {
      const client=wooviLab({appId,publicKey,recipientPixKey,transport,lookup,settle,readPayment});
      if(path==='/webhook/woovi'){
        const result=await client.webhook(raw,sig);
        diagnostic(result==='credited'?'credited':result==='already_credited'?'already_credited':'ignored_event');
        return response(200,{result});
      }
      // Recovery accepts the privileged backend or a separate random, least-privilege
      // Beta recovery credential. A custom header avoids gateway JWT rewriting.
      // Neither credential grants charge creation through this branch.
      const recovery=env('WOOVI_BETA_RECOVERY_KEY');
      const recoveryAuth=typeof recovery==='string'&&/^[a-f0-9]{64}$/.test(recovery)&&same(req.headers.get('x-woovi-recovery'),recovery);
      if((relative===''||relative==='/') && ((service && same(req.headers.get('authorization'),'Bearer '+service))||recoveryAuth)){
        const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(req,1024)));
        if(!body||Object.keys(body).sort().join(',')!=='action,endToEndId,orderId'||body.action!=='reconcile'||!UUID.test(body.orderId)||!E2E.test(body.endToEndId))
          return response(400,{error:'invalid_order'});
        const order=await lookup(body.orderId);
        if(!order||order.id!==body.orderId)return response(404,{error:'unknown_order'});
        const result=await client.reconcile(order,body.endToEndId);
        diagnostic(result==='credited'?'credited':result==='already_credited'?'already_credited':'ignored_event');
        return response(200,{result,testOnly:true,backendKey:namedService?'named':'legacy'});
      }
      if(!operator||operator.length<32||!same(req.headers.get('authorization'),'Bearer '+operator))
        return response(401,{error:'unauthorized'});
      const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(req,1024)));
      if(!body||Object.keys(body).length!==1||!UUID.test(body.orderId))return response(400,{error:'invalid_order'});
      const order=await lookup(body.orderId);
      if(!order||order.id!==body.orderId)return response(404,{error:'unknown_order'});
      const qr=await client.create(order);
      await rpc('beta_woovi_bind',{p_order:body.orderId,p_transaction:qr.transactionId});
      return response(200,{...qr,testOnly:true});
    }catch(e){
      if(e?.code==='invalid_signature')return response(401,{error:'unauthorized'});
      if(path==='/webhook/woovi'&&e?.code==='order'){diagnostic('unknown_order');return response(200,{result:'ignored'});}
      if(e?.message==='oversize')return response(413,{error:'too_large'});
      diagnostic(diagnosticCodes.has(e?.code)?e.code:(e?.message==='database_unavailable'?'database_unavailable':'unexpected'));
      return response(503,{error:'reconciliation_pending'});
    }
  };
}
