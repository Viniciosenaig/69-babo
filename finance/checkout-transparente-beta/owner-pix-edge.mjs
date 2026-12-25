
import {makeOwnerPixCheckout} from './owner-pix-checkout.mjs';
import {makeCanonicalOwnerStore} from './owner-pix-canonical-store.mjs';

const PROJECT='kbaesuwpsrbnijtfepfz';
const API_ORIGIN='https://'+PROJECT+'.supabase.co';
const SITE='https://69babo.com.br';
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const NUM=/^[1-9][0-9]{0,24}$/;
const deny=(status=503)=>Response.json({status:'unavailable'},{status,headers:{'cache-control':'no-store'}});
function claimsFrom(verifiedToken){
 const value=verifiedToken.split('.')[1];if(!value||value.length>10000)throw Error('invalid claims');
 return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))));
}
/** Edge app wiring. Auth verifies the signature before any claim is trusted. */
export function makeCheckoutEdge({db, env, fetchImpl=fetch, clock=Date.now}){
 const ownerId=env('MP_OWNER_PILOT_UID'), applicationId=env('MP_OWNER_PILOT_LIVE_APP_ID'), sellerId=env('MP_OWNER_PILOT_LIVE_SELLER_ID');
 const apiKey=env('SUPABASE_ANON_KEY');
 const cfg={project:PROJECT,mode:'production_owner_pilot',
  armed:env('MP_OWNER_PILOT_ARMED')==='true',credentialsVerifiedOutOfBand:env('MP_OWNER_PILOT_PREFLIGHT_OK')==='true',
  providerBindingVerifiedOutOfBand:env('MP_OWNER_PILOT_LIVE_APP_VERIFIED')==='true',stopAt:Date.parse(env('MP_OWNER_PILOT_STOP_AT')??''),
  ownerId,applicationId,sellerId,token:env('MP_OWNER_PILOT_LIVE_ACCESS_TOKEN')};
 const store=makeCanonicalOwnerStore({db});
 const verifyBuyer=async req=>{
  if(!UUID.test(ownerId??'')||!apiKey)return null;
  const header=req.headers.get('authorization');if(!header?.startsWith('Bearer ')||header.length>20000)return null;
  const token=header.slice(7);
  const server=await fetchImpl(API_ORIGIN+'/auth/v1/user',{headers:{Authorization:header,apikey:apiKey,Accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!server.ok)return null;
  const who=await server.json(), c=claimsFrom(token);
  if(who?.id!==ownerId||c.sub!==who.id||c.iss!==API_ORIGIN+'/auth/v1'||c.aal!=='aal2'||!UUID.test(c.session_id??'')||
   !Number.isInteger(c.exp)||c.exp*1000<=clock()||!who.email_confirmed_at||typeof who.email!=='string')return null;
  const rights=await db.query("select exists(select 1 from public.user_roles where user_id=$1 and role::text='admin') as ok",[who.id]);
  if(rights.rows[0]?.ok!==true)return null;
  // The exact allowlisted administrator represents the pilot owner. No other admin is admitted.
  return {id:who.id,role:'owner',aal:'aal2',sessionId:c.session_id,email:who.email};
 };
 const serve=makeOwnerPixCheckout({cfg,verifyBuyer,store,clock,fetchImpl});
 return async req=>{
  if(env('SUPABASE_URL')!==API_ORIGIN||!NUM.test(applicationId??'')||!NUM.test(sellerId??'')||env('MP_OWNER_PILOT_ROUTE_ENABLED')!=='true')return deny();
  const origin=req.headers.get('origin');
  if(origin&&origin!==SITE)return deny(403);
  const cors={'Access-Control-Allow-Origin':SITE,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Vary':'Origin','Cache-Control':'no-store'};
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  const resp=await serve(req),headers=new Headers(resp.headers);
  for(const [k,v] of Object.entries(cors))headers.set(k,v);
  return new Response(resp.body,{status:resp.status,headers});
 };
}
