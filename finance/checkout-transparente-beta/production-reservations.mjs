// Internal transaction adapter. Never exposed as a public RPC; the caller verifies buyer and session.
const provider='mercadopago_orders_pix';
const select=`select o.id::text as reference,o.buyer_id::text as "buyerId",o.coins,o.price_cents as cents,
 floor(extract(epoch from o.created_at)*1000)::float8 as "reservedAt",a.environment,
 a.application_id as "applicationId",a.seller_id as "sellerId",
 b.external_order_id as "orderId",b.external_payment_id as "paymentId",
 case when o.status='approved' and c.order_id is not null then 'credited' else a.state end as state,o.status
 from public.babo_recharge_orders o
 join babo_internal.pix_wallet_attempts a on a.recharge_order_id=o.id
 left join babo_internal.pix_wallet_bindings b on b.recharge_order_id=o.id
 left join public.babo_recharge_credits c on c.order_id=o.id`;
export function makePrivatePixReservations(db){
 return {
  async reserve({buyerId,operationId,coins,displayedCents,applicationId,sellerId}){
   return db.transaction(async tx=>{
    await tx.query("select pg_advisory_xact_lock(hashtextextended($1,0))",['pix-wallet:'+buyerId]);
    const old=(await tx.query(select+' where a.buyer_operation_id=$1 and o.buyer_id=$2',[operationId,buyerId])).rows[0];
    if(old)return old;
    const offer=(await tx.query('select coins,price_cents,first_purchase_only from public.babo_recharge_packages where coins=$1',[coins])).rows[0];
    if(!offer||offer.price_cents!==displayedCents)return null;
    const prior=(await tx.query("select exists (select 1 from public.babo_recharge_orders where buyer_id=$1 and status='pending') as pending, exists(select 1 from public.babo_recharge_orders where buyer_id=$1 and status in ('approved','refunded')) as settled",[buyerId])).rows[0];
    if(prior.pending||(offer.first_purchase_only&&prior.settled))return null;
    const inserted=(await tx.query("insert into public.babo_recharge_orders (buyer_id,coins,price_cents,status) values($1,$2,$3,'pending') returning id",[buyerId,coins,offer.price_cents])).rows[0];
    await tx.query("insert into babo_internal.pix_wallet_attempts(recharge_order_id,buyer_operation_id,environment,application_id,seller_id) values($1,$2,'production',$3,$4)",[inserted.id,operationId,applicationId,sellerId]);
    return (await tx.query(select+' where o.id=$1',[inserted.id])).rows[0];
   });
  },
  async claimEmission({reference,buyerId,operationId}){
   const r=await db.query(`update babo_internal.pix_wallet_attempts a set state='attempted',attempted_at=clock_timestamp()
    from public.babo_recharge_orders o where o.id=a.recharge_order_id and o.id=$1 and o.buyer_id=$2 and o.status='pending'
    and o.created_at > clock_timestamp()-interval '5 minutes' and a.buyer_operation_id=$3 and a.state='reserved' returning a.recharge_order_id`,[reference,buyerId,operationId]);
   return r.rows.length===1;
  },
  async bindEmission({reference,buyerId,operationId,orderId,paymentId}){
   return db.transaction(async tx=>{
    const r=(await tx.query(`select a.application_id,a.seller_id from public.babo_recharge_orders o
     join babo_internal.pix_wallet_attempts a on a.recharge_order_id=o.id
     where o.id=$1 and o.buyer_id=$2 and o.status='pending' and o.provider_payment_id is null
     and a.buyer_operation_id=$3 and a.state='attempted' for update of o,a`,[reference,buyerId,operationId])).rows[0];
    if(!r)return null;
    await tx.query("insert into babo_internal.pix_wallet_bindings (recharge_order_id,environment,external_order_id,external_payment_id,application_id,seller_id) values ($1,'production',$2,$3,$4,$5)",[reference,orderId,paymentId,r.application_id,r.seller_id]);
    await tx.query("update public.babo_recharge_orders set provider=$2,provider_payment_id=$3 where id=$1",[reference,provider,paymentId]);
    await tx.query("update babo_internal.pix_wallet_attempts set state='bound' where recharge_order_id=$1",[reference]);
    return (await tx.query(select+' where o.id=$1 and o.buyer_id=$2',[reference,buyerId])).rows[0];
   });
  },
  async findBuyerOrder(buyerId,reference){
   return (await db.query(select+' where o.id=$1 and o.buyer_id=$2',[reference,buyerId])).rows[0]??null;
  }
 };
}
