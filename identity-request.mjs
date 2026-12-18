import {readCase,verificationLabel,creatorEligible} from './identity-review.mjs';
export const REQUEST_VERSION='beta-identity-2026-12-18';
export const ACK_VERSION='beta-safety-2026-12-18';
export async function readIdentityState(client,id){
 const [ack,request]=await Promise.all([
  client.from('babo_safety_acknowledgements').select('version').eq('user_id',id).eq('version',ACK_VERSION).maybeSingle(),
  client.from('babo_identity_requests').select('request_version,requested_at').eq('user_id',id).maybeSingle()
 ]);
 if(ack.error||request.error)throw Error('Não foi possível consultar sua situação.');
 return {acknowledged:!!ack.data,request:request.data};
}
export async function requestIdentity(client){
 const {error}=await client.from('babo_identity_requests').insert({request_version:REQUEST_VERSION});
 if(error&&error.code!=='23505')throw Error('Não foi possível registrar. Confira a confirmação de maioridade e tente novamente.');
}
export async function cancelIdentity(client,id){
 const {data,error}=await client.from('babo_identity_requests').delete().eq('user_id',id).select('user_id');
 if(error||!Array.isArray(data)||data.length!==1)throw Error('Cancelamento não confirmado. Atualize a situação.');
}
export function mountIdentity(client,doc){
 const el=id=>doc.getElementById(id);let seq=0,busy=false,account=null;
 const status=el('identityStatus'),request=el('requestIdentity'),cancel=el('cancelIdentity'),ack=el('missingAck');
 function hideActions(){request.hidden=true;cancel.hidden=true;ack.hidden=true;}
 async function load(){
  const v=++seq;account=null;hideActions();status.textContent='Consultando situação...';
  try{
   const {data,error}=await client.auth.getUser();if(error||!data?.user)throw Error('Entre na sua conta.');
   const [state,verification]=await Promise.all([readIdentityState(client,data.user.id),readCase(client,data.user.id)]);if(v!==seq)return;
   account=data.user.id;
   if(verification){status.textContent=verificationLabel(verification.access_status)+(creatorEligible(verification)?' · Requisito de identidade para criação e ganhos atendido; recursos reais ainda em homologação.':' · Não autoriza criação ou ganhos.');}
   else if(state.request){status.textContent='Solicitação registrada. Aguardando integração de verificação independente.';cancel.hidden=false;}
   else if(!state.acknowledged){status.textContent='Primeiro, registre a declaração de maioridade e aceite as regras da versão beta.';ack.hidden=false;}
   else {status.textContent='Você pode registrar interesse em realizar a verificação.';request.hidden=false;}
  }catch(e){if(v===seq){status.textContent=e.message;hideActions();}}
 }
 async function mutate(fn){if(busy||!account)return;busy=true;request.disabled=true;cancel.disabled=true;const v=seq,id=account;
  try{await fn(id);await load();}catch(e){if(v===seq)status.textContent=e.message;}finally{busy=false;request.disabled=false;cancel.disabled=false;}}
 request.onclick=()=>mutate(()=>requestIdentity(client));cancel.onclick=()=>mutate(id=>cancelIdentity(client,id));el('refreshIdentity').onclick=load;
 client.auth.onAuthStateChange(()=>setTimeout(load,0));load();
}