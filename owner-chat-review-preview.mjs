import {createReviewLab} from './owner-chat-demo-data.mjs';

const OWNER='db2e0c73-444a-4509-aa90-6954c3843ae9';
export function mountOwnerChatReview(doc,client){
 const get=id=>doc.getElementById(id),form=get('ownerReviewForm');
 let generation=0,lab=createReviewLab();
 const reset=()=>{
  ++generation;lab=createReviewLab();form.reset();get('ownerReviewRows').replaceChildren();
  get('ownerReviewLog').replaceChildren();get('ownerReviewStatus').textContent='';get('ownerReviewSubmit').disabled=false;
 };
 const item=text=>{const e=doc.createElement('li');e.textContent=text;return e;};
 const status=text=>get('ownerReviewStatus').textContent=text;
 form.addEventListener('submit',async e=>{
  e.preventDefault();const v=++generation;get('ownerReviewSubmit').disabled=true;
  get('ownerReviewRows').replaceChildren();get('ownerReviewLog').replaceChildren();status('Verificando sessão…');
  try{
   const {data,error}=await client.auth.getUser();if(v!==generation)return;
   if(error||data?.user?.id!==OWNER||data.user.is_anonymous===true)throw Error('Exclusivo da conta de dono.');
   const {data:level,error:levelError}=await client.auth.mfa.getAuthenticatorAssuranceLevel();
   if(v!==generation)return;
   if(levelError||level?.currentLevel!=='aal2')throw Error('Confirme duas etapas no painel Segurança OWNER. Não será necessário repetir enquanto a sessão permanecer válida.');
   // Only a hardcoded fictional fixture; never query users, chats or storage.
   const session=lab.sessionFixture();
   const rows=lab.review(session,{caseId:get('ownerReviewCase').value,thread:get('ownerReviewThread').value,reason:get('ownerReviewReason').value,details:get('ownerReviewDetails').value,start:get('ownerReviewStart').value+'T00:00:00Z',end:get('ownerReviewEnd').value+'T00:00:00Z'});
   get('ownerReviewRows').replaceChildren(...rows.map(r=>item(r.author+' · '+r.time+' — '+r.text)));
   get('ownerReviewLog').replaceChildren(...lab.audit(session).map(r=>item(r.caseId+' · '+r.thread+' · '+r.reason+' · '+r.at)));
   status(rows.length+' mensagem(ns) fictícia(s). Nenhuma conversa real acessada.');
  }catch(err){if(v===generation)status(err.message||'Revisão indisponível.');}
  finally{if(v===generation)get('ownerReviewSubmit').disabled=false;}
 });
 client.auth.onAuthStateChange(event=>{if(['SIGNED_OUT','SIGNED_IN','USER_UPDATED'].includes(event))reset();});
 return {reset};
}
