// This only persists authenticated notifications. Reservation creation and worker lease are separate.
export function makePrivateOrderInbox(db){
 return {
  async enqueueVerifiedDelivery({orderId,requestId,action,signedAt}){
    await db.query(`insert into babo_internal.pix_wallet_delivery_inbox
      (request_id,external_order_id,action,signed_at)
      values($1,$2,$3,$4)
      on conflict(request_id) do nothing`,[requestId,orderId,action,signedAt]);
  }
 };
}
