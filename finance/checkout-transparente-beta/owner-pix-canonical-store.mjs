
/** Private transactional adapter; never place db or its credentials in browser code. */
const slot='babo_owner_pix_pilot.slot';
const orders='public.babo_recharge_orders';
const credits='public.babo_recharge_credits';
const fields='owner_id AS "ownerId", reference, price_cents AS cents, coins, app_id AS "appId", receiver_id AS "sellerId", currency, provider_order_id AS "providerOrderId", provider_payment_id AS "providerPaymentId", review_required AS "reviewRequired", operation_id, claimed_until, activated';
const shape=(r,g)=>r&&g&&r.reference===g.reference&&r.ownerId===g.ownerId&&r.appId===g.appId&&r.sellerId===g.sellerId&&r.cents===g.cents&&r.coins===g.coins&&r.currency===g.currency&&!r.reviewRequired;
const match=(r,p)=>r.reference===p.reference&&r.appId===p.appId&&r.sellerId===p.sellerId&&r.cents===p.cents;
export function makeCanonicalOwnerStore({db}){
 if(!db?.transaction||!db?.query)throw Error('Private transactional DB client required');
 const lookup=async(tx,lock=false)=>(await tx.query('select '+fields+' from '+slot+' where singleton=true'+(lock?' for update':''))).rows[0]??null;
 return {
  async findForOwner(ownerId){
   const r=await lookup(db);return r?.ownerId===ownerId&&r.operation_id?r:null;
  },
  async reserveOnlyOnce({ownerId,operationId,cents,coins}){
   return db.transaction(async tx=>{
    const r=await lookup(tx,true);
    if(!r||r.ownerId!==ownerId||r.cents!==cents||r.coins!==coins||r.reviewRequired)return null;
    if(r.operation_id){return r.operation_id===operationId?r:null;}
    if(!r.activated)return null;
    const t=(await tx.query('select clock_timestamp() < $1::timestamptz as ok',[r.claimed_until])).rows[0];if(t?.ok!==true)return null;
    const packageRow=(await tx.query('select price_cents,first_purchase_only from public.babo_recharge_packages where coins=$1',[coins])).rows[0];
    if(!packageRow||packageRow.price_cents!==cents||packageRow.first_purchase_only!==true)return null;
    const already=(await tx.query("select exists(select 1 from "+orders+" where buyer_id=$1 and status in ('approved','refunded')) as yes",[ownerId])).rows[0];if(already?.yes!==false)return null;
    await tx.query("insert into "+orders+" (id,buyer_id,coins,price_cents,status) values($1,$2,$3,$4,'pending')",[r.reference,ownerId,coins,cents]);
    return (await tx.query('update '+slot+' set operation_id=$1 where singleton=true returning '+fields,[operationId])).rows[0];
   });
  },
  async bindProviderOrder(reserved,p){
   return db.transaction(async tx=>{
    const r=await lookup(tx,true);
    if(!shape(r,reserved)||!r.operation_id||!match(r,p)||!['pending','confirmed'].includes(p.state))return null;
    if(r.providerPaymentId!==null)return r.providerOrderId===p.providerOrderId&&r.providerPaymentId===p.providerPaymentId?r:null;
    return (await tx.query('update '+slot+' set provider_order_id=$1,provider_payment_id=$2 where singleton=true returning '+fields,[p.providerOrderId,p.providerPaymentId])).rows[0];
   });
  },
  async recordObservation(reserved,phase,obs){
   if(!['creation','confirmation'].includes(phase))throw Error('Invalid phase');
   await db.query(`insert into babo_owner_pix_pilot.observations (reference,phase,returned_application_id,receiver_id,provider_order_id,provider_payment_id,reported_cents,paid_cents,provider_status)
    select s.reference,$3,$4,$5,$6,$7,$8,$9,$10 from ${slot} s where s.reference=$1 and s.owner_id=$2 and s.operation_id is not null
    on conflict do nothing`,[reserved.reference,reserved.ownerId,phase,obs.returnedApplicationId,obs.receiverId,obs.providerOrderId,obs.providerPaymentId,obs.reportedCents,obs.paidCents,obs.status]);
  },
  async flagReview(reserved,reason){
   if(!['identity_or_amount','provider_review'].includes(reason))return;
   await db.query('update '+slot+' set review_required=true,review_reason=$1 where reference=$2 and owner_id=$3',[reason,reserved.reference,reserved.ownerId]);
  },
  async applyCanonicalCredit(reserved,p){
   return db.transaction(async tx=>{
    const r=await lookup(tx,true);
    if(!shape(r,reserved)||!match(r,p)||p.state!=='confirmed'||!r.providerOrderId||!r.providerPaymentId||r.providerOrderId!==p.providerOrderId||r.providerPaymentId!==p.providerPaymentId)return false;
    const o=(await tx.query('select id,buyer_id,coins,price_cents,status,provider,provider_payment_id from '+orders+' where id=$1 for update',[r.reference])).rows[0];
    if(!o||o.buyer_id!==r.ownerId||o.coins!==r.coins||o.price_cents!==r.cents||!['pending','approved'].includes(o.status)||(o.provider_payment_id!==null&&(o.provider!=='mercadopago'||o.provider_payment_id!==r.providerPaymentId)))return false;
    const updated=await tx.query("update "+orders+" set provider='mercadopago',provider_payment_id=$2,status='approved',paid_at=coalesce(paid_at,clock_timestamp()) where id=$1 returning id",[r.reference,r.providerPaymentId]);
    if(updated.rows.length!==1)throw Error('Canonical order missing');
    await tx.query('insert into '+credits+'(order_id) values($1) on conflict(order_id) do nothing',[r.reference]);
    return true;
   });
  },
 };
}
