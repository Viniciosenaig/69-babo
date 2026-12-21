// Test-only persistence adapter for a trusted backend. Never expose this to
// browsers or point it at the official database. The SQL writer is not deployed.
const prefix='babo_recharge_draft';
export function createRechargePostgresRehearsal({enabled=false,environment,query}={}){
 if(enabled!==true||environment!=='sandbox'||typeof query!=='function')throw Error('Isolated synthetic database required');
 async function invoke(name,args){
  const permitted={reserve:7,attach_preference:3,mark_uncertain:2,reconcile:9,wallet:1,spend_credit:5};
  if(permitted[name]!==args.length)throw Error('Unexpected rehearsal query');
  const result=await query('select '+prefix+'.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as value',args);
  if(!Array.isArray(result?.rows)||result.rows.length!==1||!Object.hasOwn(result.rows[0],'value'))throw Error('Missing result');
  return result.rows[0].value;
 }
 return Object.freeze({
  reserve(i){if(i?.environment!=='sandbox')return null;return invoke('reserve',[i.requestId,i.buyerId,i.sessionId,i.environment,i.coins,i.priceCents,i.firstOnly]);},
  attachPreference(i){
   if(typeof i?.preferenceId!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(i.preferenceId)||i.checkoutUrl!=='https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id='+i.preferenceId)return false;
   return invoke('attach_preference',[i.orderId,i.requestId,i.preferenceId]);
  },
  markUncertain(i){return invoke('mark_uncertain',[i.orderId,i.requestId]);},
  reconcile(p){if(p?.environment!=='sandbox'||p.collectorId!=='12345')return 'conflict';return invoke('reconcile',[p.orderId,p.environment,p.collectorId,p.paymentId,p.preferenceId,p.amountCents,p.refundedCents,p.status,p.observedAt]);},
  wallet(buyerId){return invoke('wallet',[buyerId]);},
  spendCredit(i){return invoke('spend_credit',[i.buyerId,i.sessionId,i.orderId,i.requestId,i.coins]);}
 });
}
