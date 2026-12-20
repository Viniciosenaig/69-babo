'use strict';
(function(root){
 const ORIGIN='https://69-babo-beta.viniciosenaig0.workers.dev';
 const URL='https://qbqwppcpihcunmdbcodv.supabase.co';
 const KEY='sb_publishable_Ow2-U3a_DLTFjAszR1Otig_MQLlEPCG';
 const SLOTS=[{storageKey:'69babo-beta-auth',label:'Sessão 1'},{storageKey:'69babo-beta-auth-secondary',label:'Sessão 2'}];
 const value=r=>{if(!r||r.error)throw Error('unavailable');return r.data;};
 const pairMatches=(row,a,b)=>row?.state==='accepted'&&((row.requester_id===a&&row.recipient_id===b)||(row.requester_id===b&&row.recipient_id===a));
 async function verifiedProfile(api){
  const session=value(await api.auth.getSession())?.session;
  if(!session)return null;
  const user=value(await api.auth.getUser())?.user;
  if(!user?.id||user.id!==session.user?.id)return null;
  if(value(await api.rpc('beta_status'))!==true||value(await api.rpc('beta_rtc_ready'))!==true)return null;
  const profile=value(await api.from('profiles').select('user_id,username').eq('user_id',user.id).maybeSingle());
  if(profile?.user_id!==user.id||!['king1','king2'].includes(profile.username))return null;
  return {id:user.id,username:profile.username};
 }
 async function commonThread(apis,profiles){
  if(profiles.length!==2||!profiles[0]||!profiles[1]||profiles[0].id===profiles[1].id||profiles[0].username===profiles[1].username)return null;
  const [a,b]=profiles.map(p=>p.id);
  const results=await Promise.all(apis.map(async api=>value(await api.from('beta_chat_threads').select('id,requester_id,recipient_id,state').eq('state','accepted').limit(100))||[]));
  const first=results[0].find(r=>pairMatches(r,a,b)&&typeof r.id==='string'&&results[1].some(s=>s.id===r.id&&pairMatches(s,a,b)));
  return first?.id||null;
 }
 function mount(apiFactory,rtcFactory,doc,options={}){
  const hardware=options.hardware===true;
  const $=id=>doc.getElementById(id),status=$('dual-status'),grid=$('dual-grid'),refresh=$('dual-refresh');
  // Existing, distinct origin-scoped login slots. No password or token copying.
  const apis=SLOTS.map(({storageKey})=>apiFactory(URL,KEY,{auth:{storageKey,detectSessionInUrl:false,persistSession:true,autoRefreshToken:true}}));
  const cards=SLOTS.map((slot,i)=>{
   const fragment=$('dual-template').content.cloneNode(true),prefix='dual-'+(i+1)+'-';
   for(const el of fragment.querySelectorAll('[data-rtc]'))el.id=prefix+el.dataset.rtc;
   grid.append(fragment);
   if(hardware){doc.getElementById(prefix+'source').textContent=i===0?'Câmera e microfone reais':'Vídeo e áudio sintéticos';}
   return rtcFactory(apis[i],doc,{prefix,syntheticOnly:!hardware||i===1,cameraOnly:hardware&&i===0,hardwareMixed:hardware,meterEnabled:!hardware,sampleLabel:slot.label});
  });
  let generation=0,busy=false,active=false,profiles=[null,null];
  function clear(message){
   generation++;active=false;busy=false;profiles=[null,null];cards.forEach(x=>x.reset());grid.hidden=true;refresh.hidden=false;refresh.disabled=false;
   for(let i=1;i<=2;i++){$('dual-'+i+'-name').textContent='';$('dual-link-'+i).hidden=false;}
   status.textContent=message;
  }
  async function verify(){
   if(busy||active)return;
   clear('Verificando as duas sessões…');busy=true;refresh.disabled=true;const run=generation;
   try{
    const checked=await Promise.all(apis.map(verifiedProfile));if(run!==generation)return;
    for(let i=0;i<2;i++)$('dual-link-'+(i+1)).hidden=!!checked[i];
    if(checked.some(x=>!x)){status.textContent='Entre em cada sessão com a conta de teste autorizada e retorne a esta tela.';return;}
    if(checked[0].id===checked[1].id||checked[0].username===checked[1].username){for(let i=1;i<=2;i++)$('dual-link-'+i).hidden=false;status.textContent='As duas sessões estão na mesma conta. Entre em uma como @king1 e na outra como @king2.';return;}
    const thread=await commonThread(apis,checked);if(run!==generation)return;
    if(!thread){status.textContent='Não há uma conversa aceita e autorizada entre as duas contas. Aceite o convite no chat e retorne.';for(let i=1;i<=2;i++)$('dual-link-'+i).hidden=false;return;}
    profiles=checked;
    for(let i=0;i<2;i++)$('dual-'+(i+1)+'-name').textContent=SLOTS[i].label+' · @'+checked[i].username;
    await Promise.all(cards.map(x=>x.load(thread)));if(run!==generation)return;
    // Both panels must independently pass the database gate and thread membership.
    if([1,2].some(i=>$('dual-'+i+'-panel').hidden)){clear('A videochamada não está disponível nas duas contas. Confira os acessos e tente novamente.');return;}
    active=true;grid.hidden=false;refresh.hidden=true;status.textContent='Duas contas verificadas. Faça o convite e o aceite sem trocar de tela.';
   }catch{if(run===generation)clear('Não foi possível verificar as duas contas. Confirme os acessos e a internet.');}
   finally{if(run===generation){busy=false;refresh.disabled=false;}}
  }
  // Never reuse a mounted panel if its authenticated identity changes.
  apis.forEach((api,i)=>api.auth.onAuthStateChange((event,session)=>{
   if(event==='INITIAL_SESSION')return;
   if(event==='SIGNED_OUT'||(profiles[i]&&session?.user?.id!==profiles[i].id)){
    setTimeout(()=>clear('Uma sessão foi alterada. Verifique as duas contas novamente.'),0);
   }
  }));
  refresh.addEventListener('click',verify);verify();return {verify,clear};
 }
 if(typeof module==='object'&&module.exports)module.exports={verifiedProfile,commonThread,mount,SLOTS};
 else if(root.location.origin===ORIGIN&&root.supabase&&root.BaboBetaRTC){const hardware=root.document.body.dataset.testMode==='hardware'&&['/homologar-camera','/homologar-camera/','/homologar-camera.html'].includes(root.location.pathname);mount(root.supabase.createClient,root.BaboBetaRTC.mount,root.document,{hardware});}
 else root.document.getElementById('dual-status').textContent='Abra esta página diretamente no endereço oficial do beta.';
})(typeof window==='object'?window:globalThis);
