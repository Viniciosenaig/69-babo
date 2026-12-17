// Transport lifecycle for a future authorized media provider.
// No network connection or public broadcast is created by this module.
export class LiveTransport {
 #generation=0;
 #connection=null;
 async connect(provider, authorization) {
  this.disconnect();
  const generation=this.#generation;
  if(!provider || typeof provider.connect!=='function' || !authorization || typeof authorization.broadcastId!=='string' || !authorization.broadcastId || typeof authorization.token!=='string' || !authorization.token || !Number.isFinite(authorization.expiresAt) || authorization.expiresAt<=Date.now()) throw new Error('Autorização de transmissão indisponível');
  const connection=await provider.connect(authorization);
  if(!connection || typeof connection.close!=='function') throw new Error('Conexão inválida');
  if(generation!==this.#generation || authorization.expiresAt<=Date.now()){connection.close();return false;}
  this.#connection=connection;
  return true;
 }
 disconnect(){
  ++this.#generation;
  const connection=this.#connection;
  this.#connection=null;
  connection?.close();
 }
}
