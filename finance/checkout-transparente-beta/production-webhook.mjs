import {WebhookSignatureValidator} from 'mercadopago';
const oid=/^ORD(?!TST)[A-Z0-9]{12,48}$/;
const numeric=/^[1-9]\d{0,24}$/;
const id=v=>typeof v==='string'?v:Number.isSafeInteger(v)?String(v):'';
const response=status=>new Response(null,{status,headers:{'cache-control':'no-store'}});
async function limited(req){
 const reader=req.body?.getReader();if(!reader)throw Error('body');
 const decoder=new TextDecoder();let n=0,s='';
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   n+=value.byteLength;if(n>32768){await reader.cancel();throw Error('size');}
   s+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(s+decoder.decode());
 }finally{reader.releaseLock();}
}
// Validates delivery and writes only to a private inbox. It never approves a payment directly.
export function makeProductionOrderReceiver({configuration,webhookSecret,inbox,clock=Date.now}={}){
 const cfg={...configuration};
 const enabled=cfg.environment==='production'&&cfg.enabled===true&&cfg.bindingConfirmed===true&&
  typeof webhookSecret==='string'&&webhookSecret.length>=32&&numeric.test(cfg.applicationId??'')&&numeric.test(cfg.sellerId??'')&&
  typeof inbox?.enqueueVerifiedDelivery==='function';
 return async req=>{
  if(!enabled)return response(503);
  if(req.method!=='POST')return response(405);
  const {searchParams}=new URL(req.url);
  const orders=searchParams.getAll('data.id'), types=searchParams.getAll('type'), rawId=orders[0]??'', orderId=rawId.toUpperCase();
  const xRequestId=req.headers.get('x-request-id')??'', xSignature=req.headers.get('x-signature')??'';
  if(orders.length!==1||types.length!==1||types[0]!=='order'||!oid.test(orderId)||!/^[\w-]{8,120}$/.test(xRequestId)||xSignature.length>256)
   return response(401);
  const fields=xSignature.split(',').map(x=>x.trim().split('='));
  if(fields.length!==2||fields.some(p=>p.length!==2)||new Set(fields.map(p=>p[0])).size!==2)return response(401);
  const {ts,v1}=Object.fromEntries(fields);
  if(!/^\d{10}(?:\d{3})?$/.test(ts??'')||!/^[a-f0-9]{64}$/i.test(v1??''))return response(401);
  const signedAt=Number(ts)*(ts.length===10?1000:1);
  if(Math.abs(clock()-signedAt)>10*60*1000)return response(401);
  try{WebhookSignatureValidator.validate({xSignature,xRequestId,dataId:rawId,secret:webhookSecret});}
  catch{return response(401);}
  let body;try{body=await limited(req);}catch{return response(400);}
  if(body?.live_mode!==true||body.type!=='order'||id(body.application_id)!==cfg.applicationId||
   id(body.user_id)!==cfg.sellerId||typeof body.data?.id!=='string'||body.data.id.toUpperCase()!==orderId||
   !/^order\.[a-z_]{2,35}$/.test(body.action??''))
   return response(401);
  try{
   await inbox.enqueueVerifiedDelivery({orderId,requestId:xRequestId,action:body.action,signedAt:new Date(signedAt)});
   return response(200);
  }catch{return response(503);}
 };
}
