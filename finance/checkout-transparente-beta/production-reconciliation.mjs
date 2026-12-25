// Servidor: só classifica a consulta autenticada de um pedido já vinculado.
// Não emite PIX, não grava no saldo e não interpreta o corpo do webhook como prova de pagamento.
const api='https://api.mercadopago.com/v1/orders/';
const oid=/^ORD(?!TST)[A-Z0-9]{12,48}$/;
const payid=/^PAY(?!TST)[A-Z0-9]{12,48}$/;
const numeric=/^[1-9]\d{0,24}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const id=v=>typeof v==='string'?v:Number.isSafeInteger(v)?String(v):'';
const own=(o,k)=>Object.hasOwn(o,k);
function cents(v){
 if(typeof v!=='string'||!/^\d{1,8}(?:\.\d{1,2})?$/.test(v))return null;
 const [n,c='']=v.split('.');
 return Number(n)*100+Number(c.padEnd(2,'0'));
}
function reserved(r,cfg){
 return !!r&&r.environment==='production'&&r.currency==='BRL'&&
   uuid.test(r.reference??'')&&uuid.test(r.buyerId??'')&&oid.test(r.orderId??'')&&payid.test(r.paymentId??'')&&
   Number.isSafeInteger(r.cents)&&r.cents>0&&Number.isSafeInteger(r.coins)&&r.coins>0&&
   r.applicationId===cfg.applicationId&&r.sellerId===cfg.sellerId;
}
const fail=(reason,kind='review')=>({kind,reason});
const adjustments=(o,p)=>{
 const money=[[o,'total_refunded_amount'],[p,'refunded_amount'],[p,'amount_refunded'],[o,'total_chargeback_amount'],[p,'chargeback_amount']];
 if(money.some(([x,k])=>own(x,k)&&cents(x[k])!==0))return true;
 return [[o,'refunds'],[p,'refunds'],[o.transactions,'refunds'],[o,'chargebacks'],[p,'chargebacks'],[o,'disputes'],[p,'disputes']]
 .some(([x,k])=>own(x,k)&&(!Array.isArray(x[k])||x[k].length>0));
};
function classify(o,r,cfg){
 if(!o||typeof o!=='object'||o.id!==r.orderId||o.external_reference!==r.reference||
   id(o.user_id)!==cfg.sellerId||id(o.integration_data?.application_id)!==cfg.applicationId||
   o.type!=='online'||o.processing_mode!=='automatic'||(own(o,'live_mode')&&o.live_mode!==true)||
   (own(o,'country_code')&&o.country_code!=='BRA')||
   (own(o,'currency_id')&&o.currency_id!=='BRL')||
   cents(o.total_amount)!==r.cents)
   return fail('order_mismatch');
 const entries=o.transactions?.payments;
 if(!Array.isArray(entries)||entries.length!==1)return fail('payment_count');
 const p=entries[0];
 if(!p||p.id!==r.paymentId||p.payment_method?.id!=='pix'||p.payment_method?.type!=='bank_transfer'||
   (own(p,'currency_id')&&p.currency_id!=='BRL')||cents(p.amount)!==r.cents)
   return fail('payment_mismatch');
 if(adjustments(o,p))return fail('adjusted_or_disputed');
 if(o.status==='processed'&&o.status_detail==='accredited'&&p.status==='processed'&&p.status_detail==='accredited'&&
   cents(o.total_paid_amount)===r.cents&&cents(p.paid_amount)===r.cents)
   return {kind:'eligible_for_atomic_ledger',orderId:r.orderId,paymentId:r.paymentId,reference:r.reference,cents:r.cents};
 if(o.status==='action_required'&&o.status_detail==='waiting_transfer'&&p.status==='action_required'&&
   p.status_detail==='waiting_transfer'&&[[o,'total_paid_amount'],[p,'paid_amount']].every(([x,k])=>!own(x,k)||cents(x[k])===0))
   return {kind:'pending'};
 return fail('not_accredited');
}
async function boundedJson(response){
 if(!response.body)throw Error('body');
 const reader=response.body.getReader(),d=new TextDecoder();
 let bytes=0,text='';
 try{
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   bytes+=value.byteLength;
   if(bytes>65536){await reader.cancel();throw Error('oversize');}
   text+=d.decode(value,{stream:true});
  }
  return JSON.parse(text+d.decode());
 }finally{reader.releaseLock();}
}
export function makeProductionReconciliation({config,accessToken,transport=fetch}={}){
 const cfg={...config};
 const enabled=cfg.environment==='production'&&cfg.enabled===true&&cfg.bindingConfirmed===true&&
   typeof cfg.applicationId==='string'&&numeric.test(cfg.applicationId)&&typeof cfg.sellerId==='string'&&numeric.test(cfg.sellerId)&&
   typeof accessToken==='string'&&accessToken.length>=32&&!/[\r\n]/.test(accessToken);
 return async reservation=>{
  if(!enabled)return fail('production_reconciliation_disabled','disabled');
  if(!reserved(reservation,cfg))return fail('invalid_reservation');
  const r={...reservation};
  try{
   const response=await transport(api+r.orderId,{method:'GET',redirect:'error',cache:'no-store',
     headers:{Authorization:'Bearer '+accessToken,Accept:'application/json'},signal:AbortSignal.timeout(8000)});
   if(response.status!==200)return fail('provider_unavailable',[408,429].includes(response.status)||response.status>=500?'retry':'review');
   return classify(await boundedJson(response),r,cfg);
  }catch{return fail('provider_unavailable','retry');}
 };
}
