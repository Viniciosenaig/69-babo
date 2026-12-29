'use strict';
(function(root){
 const ORIGIN='https://69-babo-beta.viniciosenaig0.workers.dev';
 const URL='https://qbqwppcpihcunmdbcodv.supabase.co',KEY='sb_publishable_Ow2-U3a_DLTFjAszR1Otig_MQLlEPCG';
 const slotFor=search=>new URLSearchParams(search).get('sessao')==='2'?2:1;
 const value=r=>{if(!r||r.error)throw Error('unavailable');return r.data;};
 async function identity(api,slot){
  const session=value(await api.auth.getSession())?.session;if(!session)return null;
  const user=value(await api.auth.getUser())?.user;if(!user?.id||user.id!==session.user?.id)return null;
  if(value(await api.rpc('beta_status'))!==true||value(await api.rpc('beta_rtc_ready'))!==true||value(await api.rpc('beta_rtc_pair_available'))!==true)return null;
  const profile=value(await api.from('profiles').select('user_id,username').eq('user_id',user.id).maybeSingle());
  if(profile?.user_id!==user.id||profile.username!=='king'+slot)return null;
  return {id:user.id,username:profile.username};
 }
 async function findThread(api,id){
  const rows=value(await api.from('beta_chat_threads').select('id,requester_id,recipient_id,state').eq('state','accepted').limit(100))||[];
  const matches=rows.filter(r=>r.state==='accepted'&&typeof r.id==='string'&&[r.requester_id,r.recipient_id].includes(id)&&r.requester_id!==r.recipient_id);
  // The existing guarded RTC RPC checks the other person is an authorized tester.
  return matches.length===1?matches[0].id:null;
 }
 function mount(apiFactory,rtcFactory,doc,slot,relay=false){
  const $=id=>doc.getElementById(id),status=$('device-status'),card=$('device-card'),refresh=$('device-refresh'),login=$('device-login');
  const api=apiFactory(URL,KEY,{auth:{storageKey:slot===2?'69babo-beta-auth-secondary':'69babo-beta-auth',detectSessionInUrl:false,persistSession:true,autoRefreshToken:true}});
  const options={hardwarePair:true};
  if(relay===true)options.requestRelay=async(threadId,callId)=>{
   const r=await api.functions.invoke('beta-rtc-relay',{body:{threadId,callId}});
   return value(r);
  };
  const lab=rtcFactory(api,doc,options);
  login.href=$('device-home').href='/?sessao='+slot;
  $('device-other').href='/homologar-aparelhos?sessao='+(slot===1?2:1)+(relay?'&relay=1':'');
  $('device-other').textContent='Link do outro aparelho (@king'+(slot===1?2:1)+')';
  login.textContent='Entrar como @king'+slot;
  let epoch=0,busy=false,active=false,checkedId=null;
  function clear(message){epoch++;busy=false;active=false;checkedId=null;lab.reset();card.hidden=true;login.hidden=false;refresh.hidden=false;refresh.disabled=false;status.textContent=message;}
  async function verify(){
   if(busy||active)return;clear('Verificando @king'+slot+'…');busy=true;refresh.disabled=true;const t=epoch;
   try{
    const profile=await identity(api,slot);if(t!==epoch)return;
    if(!profile){status.textContent='Entre como @king'+slot+' no beta autorizado e retorne a este link.';return;}
    checkedId=profile.id;
    const tid=await findThread(api,profile.id);if(t!==epoch)return;
    if(!tid){status.textContent='Não há uma única conversa aceita. Confira a conexão entre as contas no chat.';return;}
    await lab.load(tid);if(t!==epoch)return;
    if($('rtc-panel').hidden){status.textContent='Videochamada indisponível para esta conta. Confira os acessos.';return;}
    active=true;card.hidden=false;login.hidden=true;refresh.hidden=true;$('device-name').textContent='@'+profile.username+' · aparelho '+slot;status.textContent=relay?'Conta verificada. Teste com retransmissor: confirme e envie ou aceite o convite.':'Conta verificada. Confirme o teste e envie ou aceite o convite.';
   }catch{if(t===epoch)clear('Não foi possível verificar a conta. Confira sua conexão e tente novamente.');}
   finally{if(t===epoch){busy=false;refresh.disabled=false;}}
  }
  api.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||(checkedId&&session?.user?.id!==checkedId))setTimeout(()=>clear('A conta foi alterada. Verifique o acesso novamente.'),0);});
  refresh.addEventListener('click',verify);verify();return {verify,clear};
 }
 if(typeof module==='object'&&module.exports)module.exports={slotFor,identity,findThread,mount};
 else if(root.location.origin===ORIGIN&&['/homologar-aparelhos','/homologar-aparelhos/','/homologar-aparelhos.html'].includes(root.location.pathname)&&root.supabase&&root.BaboBetaRTC)mount(root.supabase.createClient,root.BaboBetaRTC.mount,root.document,slotFor(root.location.search),new URLSearchParams(root.location.search).get('relay')==='1');
 else root.document.getElementById('device-status').textContent='Abra o endereço oficial do beta para testar.';
})(typeof window==='object'?window:globalThis);
