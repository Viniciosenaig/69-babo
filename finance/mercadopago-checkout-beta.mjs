// Isolated server candidate. No route, database credentials, or default-enabled path.
// Adapters must run private SQL functions under a trusted server identity.
import {providerId, exactCents} from './mercadopago-sandbox.mjs';

const BETA = 'https://qbqwppcpihcunmdbcodv.supabase.co';
const PROVIDER = 'https://api.mercadopago.com';
const SANDBOX = 'https://sandbox.mercadopago.com.br';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREF = /^[1-9][0-9]{0,24}-[a-zA-Z0-9-]{8,100}$/;
const fail = () => new Error('Checkout beta indisponível');
function requireCondition(ok) {if(!ok)throw fail();}
function sandboxUrl(id, collector){
  requireCondition(typeof id==='string'&&PREF.test(id)&&id.split('-')[0]===collector);
  return SANDBOX+'/checkout/v1/redirect?pref_id='+encodeURIComponent(id);
}
async function mpJson(fetchImpl, token, path, method='GET', body) {
  const response=await fetchImpl(PROVIDER+path,{method,headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(10000)});
  requireCondition(response.ok);
  return response.json();
}
export async function startSandboxCheckout({config,auth,input,db,fetchImpl=fetch}) {
  // The auth adapter MUST verify the JWT with beta Auth. A decoded client JWT
  // is not evidence of authentication. SQL additionally checks active session.
  const collector=providerId(config?.collectorId);
  requireCondition(config?.enabled===true&&config.projectUrl===BETA&&config.mode==='sandbox'&&collector&&typeof config.accessToken==='string'&&config.accessToken.length>=16);
  requireCondition(auth?.verified===true&&auth.projectUrl===BETA&&auth.role==='authenticated'&&auth.isAnonymous===false&&UUID.test(auth.userId??'')&&UUID.test(auth.sessionId??''));
  requireCondition(input?.confirmed===true&&UUID.test(input.operationId??'')&&Number.isSafeInteger(input.coins)&&input.coins>0&&Number.isSafeInteger(input.priceCents)&&input.priceCents>0);
  // Prefix alone is not proof of test credentials. Conservative seller marker:
  // the required test_user tag must be confirmed experimentally with MP before launch.
  const seller=await mpJson(fetchImpl,config.accessToken,'/users/me');
  requireCondition(providerId(seller?.id)===collector&&seller.site_id==='MLB'&&Array.isArray(seller.tags)&&seller.tags.includes('test_user'));
  const reserved=await db.reserve({buyer:auth.userId,session:auth.sessionId,operation:input.operationId,coins:input.coins,priceCents:input.priceCents,collector,confirmed:true});
  requireCondition(UUID.test(reserved?.orderId??''));
  if(reserved.state==='ready')return {state:'ready',orderId:reserved.orderId,checkoutUrl:sandboxUrl(reserved.preferenceId,collector)};
  if(reserved.state==='in_progress'||reserved.state==='uncertain')return {state:reserved.state,orderId:reserved.orderId};
  requireCondition(reserved.state==='reserved'&&UUID.test(reserved.reservationId??'')&&reserved.coins===input.coins&&reserved.priceCents===input.priceCents);
  const resultArgs={order:reserved.orderId,reservation:reserved.reservationId,collector};
  try{
    const preference=await mpJson(fetchImpl,config.accessToken,'/checkout/preferences','POST',{
      items:[{id:'babo-beta-'+reserved.coins,title:'69 BABO • Recarga de teste',quantity:1,currency_id:'BRL',unit_price:reserved.priceCents/100}],
      external_reference:reserved.orderId,
      notification_url:BETA+'/functions/v1/beta-recharge-webhook?source_news=webhooks'
    });
    requireCondition(providerId(preference?.collector_id)===collector&&preference.external_reference===reserved.orderId);
    const url=sandboxUrl(preference.id,collector);
    // Do not fall back to init_point. Unexpected sandbox URL requires review.
    requireCondition(preference.sandbox_init_point===url);
    const items=preference.items;
    requireCondition(Array.isArray(items)&&items.length===1&&items[0].id==='babo-beta-'+reserved.coins&&items[0].quantity===1&&items[0].currency_id==='BRL'&&exactCents(items[0].unit_price)===reserved.priceCents);
    const saved=await db.finish({...resultArgs,preference:preference.id});
    requireCondition(saved?.state==='ready'&&saved.orderId===reserved.orderId&&saved.preferenceId===preference.id);
    // Recheck the gate and current session after the external round-trip.
    const release=await db.reserve({buyer:auth.userId,session:auth.sessionId,operation:input.operationId,coins:input.coins,priceCents:input.priceCents,collector,confirmed:true});
    requireCondition(release?.state==='ready'&&release.orderId===reserved.orderId&&release.preferenceId===preference.id);
    return {state:'ready',orderId:reserved.orderId,checkoutUrl:url};
  }catch{
    // A timeout can happen after provider creation. Never blindly retry it.
    // If persistence already succeeded, the immutable state remains ready.
    try{await db.finish({...resultArgs,preference:null});}catch{}
    return {state:'uncertain',orderId:reserved.orderId};
  }
}
