// Servidor interno, não é uma rota. O reconciliador recebe uma reserva do banco, não um payload do cliente.
const orderId=/^ORD(?!TST)[A-Z0-9]{12,48}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const join=`select o.id::text as "reference",o.buyer_id::text as "buyerId",o.coins,
 o.price_cents as cents,o.status,o.paid_at,o.provider,o.provider_payment_id as "canonicalPaymentId",
 b.external_order_id as "orderId",b.external_payment_id as "paymentId",b.application_id as "applicationId",
 b.seller_id as "sellerId",b.environment,'BRL'::text as currency
 from public.babo_recharge_orders o join babo_internal.pix_wallet_bindings b on b.recharge_order_id=o.id`;
const provider='mercadopago_orders_pix';
const same=(a,b)=>['reference','buyerId','coins','cents','orderId','paymentId','applicationId','sellerId','environment','currency'].every(k=>a[k]===b[k]);
// O portão persistente é consultado antes da API e bloqueado durante a transação.
const gateSelect='select settlement_enabled, app_id as "applicationId", seller_id as "sellerId" from babo_internal.pix_wallet_release_gate where singleton=true';
const gateAllows=(rows,r)=>rows.length===1&&rows[0].settlement_enabled===true&&
 rows[0].applicationId===r.applicationId&&rows[0].sellerId===r.sellerId;
export function makePrivateCreditWorker({db,reconcile,enabled=false}={}){
 return async id=>{
  if(enabled!==true)return {kind:'disabled'};
  if(typeof id!=='string'||!orderId.test(id))return {kind:'review'};
  try{
   const initial=(await db.query(join+' where b.external_order_id=$1',[id])).rows;
   if(initial.length!==1)return {kind:'review'};
   const r=initial[0];
   if(!uuid.test(r.reference)||r.environment!=='production'||!['pending','approved'].includes(r.status))
     return {kind:'review'};
   if(!gateAllows((await db.query(gateSelect)).rows,r))return {kind:'disabled'};
   // Fora da transação: uma indisponibilidade do provedor não prende o banco.
   const o=await reconcile({...r});
   if(o.kind!=='eligible_for_atomic_ledger')return {kind:o.kind};
   if(o.orderId!==r.orderId||o.paymentId!==r.paymentId||o.reference!==r.reference||o.cents!==r.cents)
     return {kind:'review'};
   return await db.transaction(async tx=>{
    // FOR SHARE impede mudança do portão até o commit; sem rede durante o bloqueio.
    if(!gateAllows((await tx.query(gateSelect+' for share')).rows,r))return {kind:'disabled'};
    const rows=(await tx.query(join+' where o.id=$1 for update of o,b',[r.reference])).rows;
    const locked=rows[0];
    if(rows.length!==1||!same(r,locked)||!['pending','approved'].includes(locked.status))return {kind:'review'};
    if(locked.provider!==provider||locked.canonicalPaymentId!==r.paymentId)return {kind:'review'};
    if(locked.status==='pending'){
     // Neste registro, paid_at representa a hora da conciliação verificada pelo servidor.
     const write=await tx.query("update public.babo_recharge_orders set status='approved',paid_at=clock_timestamp() where id=$1 and status='pending' returning id",[r.reference]);
     if(write.rows.length!==1)throw Error('approve_failed');
    }else if(!locked.paid_at){throw Error('approval_incomplete');}
    const row=await tx.query("insert into public.babo_recharge_credits(order_id) values ($1) on conflict (order_id) do nothing returning order_id",[r.reference]);
    return {kind:row.rows.length===1?'credited':'already_credited'};
   });
  }catch{return {kind:'retry'};}
 };
}
