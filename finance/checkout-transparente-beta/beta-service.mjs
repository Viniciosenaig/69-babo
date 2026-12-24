import {pngDataUrl} from './pix-format.mjs';
import {Buffer} from 'node:buffer';
import {validateSandboxNotification} from './provider.mjs';
const EXPIRE=30*60_000;
const id=x=>typeof x==='string'&&/^[0-9a-f-]{36}$/.test(x);
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
const reject=(key)=>{throw new Error(key)};
export function makeBetaService({cfg,bank,db,verifyBuyer,verifyOwner,encodePng,clock=Date.now}){
 if(cfg?.environment!=='sandbox'||cfg?.flow!=='checkout_transparente_orders'||cfg?.dedicatedBetaProject!==true||cfg?.enabled!==true)
  return async()=>response({error:'Beta Pix desligado'},503);
 const isBetaReservation=r=>r?.environment==='sandbox'&&r.flow===cfg.flow&&String(r.applicationId)===String(cfg.applicationId)&&String(r.sellerId)===String(cfg.sellerId);
 async function present(r,state){
  if(state.status!=='pending')return {orderId:r.id,status:state.status,expiresAt:null};
  const png=await encodePng(state.copyPaste);
  if(!pngDataUrl(png))reject('invalid_qr_image');
  return {orderId:r.id,status:'pending',qrPngBase64:png,copyPaste:state.copyPaste,expiresAt:state.expiresAt??new Date(r.createdAt+EXPIRE).toISOString()};
 }
 async function reconcile(r){
  if(!isBetaReservation(r))reject('wrong_binding');
  const known=await db.credited(r.id);
  const state=await bank.inspect(r,clock());
  if(state.status!=='credit_candidate')return known&&state.status!=='review'?{orderId:r.id,status:'credited',expiresAt:null}:present(r,state);
  return {orderId:r.id,status:await db.settle(r,state),expiresAt:null};
 }
 async function jsonLimited(req,n=4096){
  if(!req.body)return null;const rd=req.body.getReader();let size=0;const chunks=[];
  try{while(true){const {done,value}=await rd.read();if(done)break;size+=value.byteLength;if(size>n){await rd.cancel();reject('oversize')}chunks.push(Buffer.from(value));}}
  finally{rd.releaseLock()}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }
 return async req=>{
  const path=new URL(req.url).pathname;
  if(path==='/webhook'&&req.method==='POST'){
   let providerOrderId;try{providerOrderId=validateSandboxNotification(req,await jsonLimited(req,32_768),cfg,clock());}catch{return response({error:'Notificação não autorizada'},401)}
   try{const r=await db.findProviderOrder(providerOrderId);if(!isBetaReservation(r))return response({error:'Pedido não vinculado'},401);
    await reconcile(r);return response({received:true});
   }catch{return response({error:'Não foi possível conciliar'},503)}
  }
  if(path==='/admin/transactions'&&req.method==='GET'){
   try{const owner=await verifyOwner(req);if(!owner?.id||owner.role!=='owner'||owner.aal!=='aal2')return response({error:'Acesso não autorizado'},403);
    return response({data:(await db.listAdmin(50)).map(x=>({orderId:x.orderId,status:x.status,coins:x.coins,cents:x.cents,openedAt:x.openedAt,settledAt:x.settledAt}))});
   }catch{return response({error:'Painel indisponível'},503)}
  }
  if((path==='/orders'&&req.method==='POST')||(/^\/orders\/[0-9a-f-]{36}$/.test(path)&&req.method==='GET')){
   try{
    const buyer=await verifyBuyer(req);if(!buyer?.id||buyer.tester!==true||!buyer.sessionId)return response({error:'Acesso não autorizado'},403);
    if(req.method==='GET'){const r=await db.findBuyerOrder(buyer.id,path.split('/').at(-1));return r?response(await reconcile(r)):response({error:'Pedido não encontrado'},404);}
    const b=await jsonLimited(req);
    if(!b||b.confirmed!==true||!id(b.operationId)||!Number.isInteger(b.coins)||Object.keys(b).some(k=>!['confirmed','operationId','coins'].includes(k)))return response({error:'Pedido inválido'},400);
    let r=await db.reserve({buyer,operationId:b.operationId,coins:b.coins});
    if(!isBetaReservation(r))reject('wrong_binding');
    if(r.providerOrderId)return response(await reconcile(r));
    const s=await bank.create(r,clock());
    if(!['pending','credit_candidate'].includes(s.status))return response({orderId:r.id,status:'review'});
    r=await db.bind(r,s);
    if(!isBetaReservation(r)||r.providerOrderId!==s.providerOrderId||r.providerPaymentId!==s.providerPaymentId)reject('unbound_order');
    // Even if POST returns approved, only an independently queried provider GET can unlock.
    return response(s.status==='credit_candidate'?await reconcile(r):await present(r,s),201);
   }catch{return response({error:'Pix de teste não disponível'},503)}
  }
  return response({error:'Não encontrado'},404);
 };
}
