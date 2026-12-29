// Lifecycle of a future authorized media provider. No public broadcast is created here.
export class LiveTransport {
 #generation=0;
 #connection=null;
 #timer=null;
 #now; #set; #clear;
 constructor({now=Date.now,schedule=setTimeout,cancel=clearTimeout}={}){
  this.#now=now;this.#set=schedule;this.#clear=cancel;
 }
 #watch(generation,expiresAt){
  if(generation!==this.#generation||!this.#connection)return;
  const remaining=expiresAt-this.#now();
  if(remaining<=0){this.disconnect();return;}
  this.#timer=this.#set(()=>{
    if(generation!==this.#generation)return;
    this.#timer=null;
    this.#watch(generation,expiresAt);
  },Math.min(remaining,2147483647));
  this.#timer?.unref?.();
 }
 async connect(provider, authorization) {
  this.disconnect();
  const generation=this.#generation;
  if(!provider || typeof provider.connect!=='function' || !authorization || typeof authorization.broadcastId!=='string' || !authorization.broadcastId || typeof authorization.token!=='string' || !authorization.token || !Number.isSafeInteger(authorization.expiresAt) || authorization.expiresAt<=this.#now()) throw new Error('Autorização de transmissão indisponível');
  // Snapshot immutable fields; a caller cannot extend a grant while connection awaits.
  const auth=Object.freeze({broadcastId:authorization.broadcastId,token:authorization.token,expiresAt:authorization.expiresAt});
  const connection=await provider.connect(auth);
  if(!connection || typeof connection.close!=='function') throw new Error('Conexão inválida');
  if(generation!==this.#generation || auth.expiresAt<=this.#now()){connection.close();return false;}
  this.#connection=connection;
  this.#watch(generation,auth.expiresAt);
  return true;
 }
 disconnect(){
  ++this.#generation;
  if(this.#timer!==null){this.#clear(this.#timer);this.#timer=null;}
  const connection=this.#connection;
  this.#connection=null;
  connection?.close();
 }
}
