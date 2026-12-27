import {makeXirsysTurnIssuer} from './live-xirsys-turn-issuer.mjs';
const ORIGIN='https://69-babo-beta.viniciosenaig0.workers.dev';
const BASE='https://qbqwppcpihcunmdbcodv.supabase.co';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JWT=/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
export const ICE=Object.freeze([
 'turn:sp-turn1.xirsys.com:80?transport=udp',
 'turn:sp-turn1.xirsys.com:3478?transport=udp',
 'turn:sp-turn1.xirsys.com:80?transport=tcp',
 'turn:sp-turn1.xirsys.com:3478?transport=tcp',
 'turns:sp-turn1.xirsys.com:443?transport=tcp',
 'turns:sp-turn1.xirsys.com:5349?transport=tcp',
]);
const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Origin':ORIGIN,
 'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'};
const response=(status,body)=>new Response(JSON.stringify(body),{status,headers});
const denied=(status=403)=>response(status,{error:'Relay de teste indisponível'});
export function makeRelayEndpoint({enabled=false,projectUrl,publicKey,secret,transport=fetch,now=Date.now}={}){
 const issue=makeXirsysTurnIssuer({enabled,environment:'beta',ident:'69babo',secret,channel:'69babo-beta',
  gateway:'https://sp.xirsys.com',iceUrls:ICE,transport,now});
 return async req=>{
  try{
   if(req.headers.get('origin')!==ORIGIN)return denied();
   if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
   if(req.method!=='POST')return denied(405);
   if(enabled!==true||projectUrl!==BASE||typeof publicKey!=='string'||!publicKey||typeof secret!=='string'||!secret)return denied(503);
   const auth=req.headers.get('authorization')||'';
   if(!JWT.test(auth)||auth.length>8192)return denied(401);
   if(!req.headers.get('content-type')?.startsWith('application/json'))return denied(400);
   const raw=await req.text();if(raw.length>512)return denied(400);
   const b=JSON.parse(raw);
   if(!b||Object.keys(b).sort().join(',')!=='callId,threadId'||typeof b.callId!=='string'||typeof b.threadId!=='string'||!UUID.test(b.callId)||!UUID.test(b.threadId))return denied(400);
   const h={Authorization:auth,apikey:publicKey,Accept:'application/json','Content-Type':'application/json'};
   const u=await transport(BASE+'/auth/v1/user',{method:'GET',headers:h,redirect:'error',signal:AbortSignal.timeout(5000)});
   if(u.status!==200||u.redirected)return denied(401);
   const user=await u.json();
   if(!UUID.test(user?.id||'')||user.is_anonymous===true||!user.email_confirmed_at)return denied(401);
   // One atomic, authenticated reservation rechecks call, testers, consent, session, and limits.
   const r=await transport(BASE+'/rest/v1/rpc/beta_rtc_relay_reserve',{method:'POST',headers:h,
    redirect:'error',body:JSON.stringify({p_thread:b.threadId,p_call:b.callId}),signal:AbortSignal.timeout(5000)});
   if(r.status!==200||r.redirected)return denied();
   const grant=await r.json();
   if(grant?.roomId!==b.callId||grant?.userId!==user.id||!UUID.test(grant?.sessionId||'')||
      !Number.isSafeInteger(grant?.expiresAt)||grant.expiresAt>now()+120000||grant.expiresAt<now()+70000)return denied();
   const issued=await issue({roomId:b.callId,use:'private-ice',role:'participant',canPublish:false,expiresAt:grant.expiresAt});
   return response(200,issued);
  }catch{return denied();}
 };
}
