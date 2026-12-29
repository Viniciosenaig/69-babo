// Candidate only: never mount before Beta membership, consent, and atomic budget are wired.
// Xirsys Free is a development relay, not a public LIVE/SFU. Keep credentials server-side.
// https://docs.xirsys.com/api/turn (dynamic ICE credentials, webrtc=1)
import {transportGrants} from './live-transport-grant.mjs';
const failure=()=>new Error('Transporte autorizado indisponível');
const HOST='[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.xirsys\\.(?:com|net)';
const RELAY=new RegExp('^(?:turn:'+HOST+':(?:80|3478)\\?transport=(?:udp|tcp)|turns:'+HOST+':(?:443|5349)\\?transport=tcp)$');
const STUN=new RegExp('^stun:('+HOST+')(?::3478)?$');
const opaque=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&/^[!-~]+$/.test(v);
const channelPattern=/^[A-Za-z0-9_-]{1,64}$/;
function approved(urls){
 if(!Array.isArray(urls)||!urls.length||urls.length>24||!urls.every(url=>typeof url==='string'&&RELAY.test(url)))throw failure();
 return new Set(urls);
}
function relayOnly(body,allowed,ident,secret){
 const all=body?.v?.iceServers;
 if(body?.s!=='ok'||!Array.isArray(all)||!all.length||all.length>4)throw failure();
 const hosts=new Set([...allowed].map(url=>url.split(':')[1]));
 const entries=[];
 for(const entry of all){
  const urls=entry?.urls;
  if(!Array.isArray(urls)||!urls.length||urls.length>8||new Set(urls).size!==urls.length||
     !urls.every(url=>typeof url==='string'))throw failure();
  const relays=[];
  for(const url of urls){
   if(allowed.has(url)){relays.push(url);continue;}
   const match=STUN.exec(url);
   if(!match||!hosts.has(match[1]))throw failure();
  }
  if(!relays.length)throw failure();
  if(!opaque(entry.username,256)||!opaque(entry.credential,4096)||
     [ident,secret].includes(entry.username)||[ident,secret].includes(entry.credential)||
     (entry.credentialType!==undefined&&entry.credentialType!=='password'))throw failure();
  entries.push({urls:relays,username:entry.username,credential:entry.credential});
 }
 return entries;
}
export function makeXirsysTurnIssuer({enabled=false,environment,ident,secret,channel,iceUrls,gateway='https://global.xirsys.net',transport=fetch,now=Date.now}={}){
 return async scope=>{
  try{
   if(enabled!==true||environment!=='beta'||scope?.use!=='private-ice'||
      scope.role!=='participant'||scope.canPublish!==false||!opaque(ident,128)||ident.includes(':')||
      !opaque(secret,512)||typeof channel!=='string'||!channelPattern.test(channel)||!['https://global.xirsys.net','https://sp.xirsys.com'].includes(gateway))throw failure();
   const allowed=approved(iceUrls);
   const start=now();
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(scope.expiresAt))throw failure();
   const ttl=Math.min(90,Math.floor((scope.expiresAt-start-10000)/1000));
   if(ttl<60)throw failure();
   // Never pass a user ID, IP, room identifier or session value to the provider.
   const url=gateway+'/_turn/'+encodeURIComponent(channel)+'?webrtc=1&expire='+ttl;
   const res=await transport(url,{method:'PUT',redirect:'error',
    headers:{Authorization:'Basic '+btoa(ident+':'+secret),Accept:'application/json'},
    signal:AbortSignal.timeout(5000)});
   if(res?.status!==200||res.redirected===true)throw failure();
   const raw=await res.text();
   if(raw.length>32768||now()-start>=5000)throw failure();
   const iceServers=relayOnly(JSON.parse(raw),allowed,ident,secret);
   // This deadline controls new allocation authentication, not ongoing allocation revocation.
   const expiresAt=start+ttl*1000;
   if(now()>=expiresAt)throw failure();
   return {iceServers,expiresAt};
  }catch{throw failure();}
 };
}
export function makeXirsysPrivateTransport({enabled=false,environment,resolve,reserve,ident,secret,channel,iceUrls,transport,now=Date.now}={}){
 let allowed=[];
 try{allowed=[...approved(iceUrls)];}catch{}
 return transportGrants({enabled:enabled===true&&environment==='beta'&&allowed.length>0,publicLive:false,
  iceUrls:allowed,resolve,reserve,now,
  issue:makeXirsysTurnIssuer({enabled,environment,ident,secret,channel,iceUrls:allowed,transport,now})});
}
