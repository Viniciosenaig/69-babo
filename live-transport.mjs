// Browser-side lifecycle ONLY. No actual media provider or public connection is configured.
// Server-side SFU enforcement is required; this timer is defense in depth.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isId=v=>typeof v==='string'&&uuid.test(v);
function valid(a,now){
 return a?.allowed===true&&a.leaseEnforced===true&&['broadcastId','providerRoomId','userId','sessionId','grantId'].every(k=>isId(a[k]))
  &&['publisher','viewer'].includes(a.role)&&a.scope===(a.role==='publisher'?'live_publish':'live_subscribe')&&Number.isSafeInteger(a.revision)&&a.revision>=1
  &&typeof a.token==='string'&&/^[A-Za-z0-9._~-]{1,8192}$/.test(a.token)&&Number.isSafeInteger(a.expiresAt)&&a.expiresAt>now&&a.expiresAt<=now+10000;
}
function close(connection){try{const result=connection?.close();if(result&&typeof result.catch==='function')result.catch(()=>{});}catch{}}
export class LiveTransport {
 #generation=0;#connection=null;#controller=null;#timer=null;#now;#schedule;#cancel;
 constructor({now=()=>Date.now(),schedule=(fn,ms)=>setTimeout(fn,ms),cancel=t=>clearTimeout(t)}={}){
  this.#now=now;this.#schedule=schedule;this.#cancel=cancel;
 }
 async connect(provider,authorization){
  this.disconnect();const generation=this.#generation;
  if(!provider||typeof provider.connect!=='function'||!valid(authorization,this.#now()))throw Error('Autorização de transmissão indisponível');
  const a=Object.freeze({...authorization});const controller=new AbortController();this.#controller=controller;
  // Stop both a pending connection and an active one when the lease expires.
  this.#timer=this.#schedule(()=>{if(generation===this.#generation)this.disconnect();},Math.max(0,a.expiresAt-this.#now()));
  let connection;
  try{
   connection=await provider.connect(a,{signal:controller.signal});
   if(!connection||typeof connection.close!=='function')throw Error('Conexão inválida');
   if(generation!==this.#generation||controller.signal.aborted||!valid(a,this.#now())){close(connection);if(generation===this.#generation)this.disconnect();return false;}
   this.#connection=connection;return true;
  }catch(error){if(generation!==this.#generation||controller.signal.aborted){close(connection);return false;}close(connection);this.disconnect();throw error;}
 }
 disconnect(){
  ++this.#generation;
  if(this.#timer!==null){this.#cancel(this.#timer);this.#timer=null;}
  const controller=this.#controller;this.#controller=null;controller?.abort();
  const connection=this.#connection;this.#connection=null;close(connection);
 }
}
