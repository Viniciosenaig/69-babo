// Candidate-only adapter: no route, real key, activation, or subscription.
// Caller must enforce canonical session/room eligibility and atomically reserve usage.
// Short credentials and per-session limits mitigate abuse; they are not a guaranteed billing cap.
import {transportGrants} from './live-transport-grant.mjs';
const failure=()=>new Error('Transporte autorizado indisponível');
const STUN=new Set(['stun:stun.cloudflare.com:3478','stun:stun.cloudflare.com:443']);
export const CLOUDFLARE_TURN_URLS=Object.freeze([
 'turn:turn.cloudflare.com:3478?transport=udp',
 'turn:turn.cloudflare.com:3478?transport=tcp',
 'turns:turn.cloudflare.com:5349?transport=tcp',
 'turn:turn.cloudflare.com:443?transport=udp',
 'turn:turn.cloudflare.com:80?transport=tcp',
 'turns:turn.cloudflare.com:443?transport=tcp',
]);
const TURN=new Set(CLOUDFLARE_TURN_URLS);
const opaque=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&/^[!-~]+$/.test(v);
function relayOnly(body) {
 if(!Array.isArray(body?.iceServers)||!body.iceServers.length||body.iceServers.length>4)throw failure();
 const entries=[];
 for(const entry of body.iceServers){
  const urls=typeof entry?.urls==='string'?[entry.urls]:entry?.urls;
  if(!Array.isArray(urls)||!urls.length||urls.length>8)throw failure();
  if(urls.every(url=>STUN.has(url))) {
   if(entry.username!==undefined||entry.credential!==undefined)throw failure();
   continue;
  }
  if(!urls.every(url=>TURN.has(url))||!opaque(entry.username,126)||!opaque(entry.credential,4096)||
     (entry.credentialType!==undefined&&entry.credentialType!=='password'))throw failure();
  entries.push({urls:[...urls],username:entry.username,credential:entry.credential});
 }
 if(!entries.length)throw failure();
 return entries;
}
export function makeCloudflareTurnIssuer({enabled=false,keyId,keySecret,transport=fetch,now=Date.now}={}){
 return async scope=>{
  try{
   if(enabled!==true||scope?.use!=='private-ice'||scope.role!=='participant'||scope.canPublish!==false||
      typeof keyId!=='string'||!/^[a-f0-9]{32}$/.test(keyId)||!opaque(keySecret,512)||
      !(keySecret.startsWith('k1')||/^[a-fA-F0-9]{64}$/.test(keySecret)))throw failure();
   const start=now(),ttl=Math.min(110,Math.floor((scope.expiresAt-start-10000)/1000));
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(scope.expiresAt)||ttl<60)throw failure();
   // Provider credential duration is finite; advertise an earlier client deadline.
   // Request timeout and margin reduce drift. No personal identifier or cookie is sent.
   const res=await transport('https://rtc.live.cloudflare.com/v1/turn/keys/'+keyId+'/credentials/generate-ice-servers',{
    method:'POST',redirect:'error',headers:{Authorization:'Bearer '+keySecret,'Content-Type':'application/json','Accept':'application/json'},
    body:JSON.stringify({ttl}),signal:AbortSignal.timeout(5000),
   });
   if(res?.status!==201||res.redirected===true)throw failure();
   const raw=await res.text();
   if(raw.length>32768||now()-start>=5000)throw failure();
   const iceServers=relayOnly(JSON.parse(raw));
   const expiresAt=start+ttl*1000;
   if(now()>=expiresAt)throw failure();
   return {iceServers,expiresAt};
  }catch{throw failure();}
 };
}
// Does not expose an endpoint or implement the required canonical database resolver/budget reservation.
export function makeCloudflarePrivateTransport({enabled=false,resolve,reserve,keyId,keySecret,transport,now=Date.now}={}){
 return transportGrants({enabled,publicLive:false,iceUrls:CLOUDFLARE_TURN_URLS,resolve,reserve,
  issue:makeCloudflareTurnIssuer({enabled,keyId,keySecret,transport,now}),now});
}
