(()=>{
 const $=id=>document.getElementById(id),stage=$('liveStage'),toggle=$('viewerToggle'),sheet=$('viewerSheet');
 if(!stage||!toggle||!sheet||!window.supabase)return;
 const client=window.supabase.createClient('https://kbaesuwpsrbnijtfepfz.supabase.co','sb_publishable_qE0EpgPySkLK1x2HZf-VDQ_CMbBcUcQ');
 const studio=new URLSearchParams(location.search).get('studio')==='1';
 let user=null,viewers=[],total=0,joined=false,busy=false,revision=0,selected=null,followed=false,profileRevision=0,connectionFailed=false;
 const privateMode=()=>studio||stage.classList.contains('private-studio')||stage.classList.contains('camera-on');
 function updateToggle(){ $('viewerCount').textContent=String(total);toggle.setAttribute('aria-label','Ver quem está assistindo: '+total+' na sala de testes');
  const rail=$('refViewerAvatars');rail.replaceChildren();
  if(!privateMode()&&!connectionFailed)for(const p of viewers.slice(0,2)){const b=document.createElement('button');b.type='button';b.className='reference-viewer-avatar';b.textContent=initials(p.display_name||p.username);b.setAttribute('aria-label','Ver perfil de '+(p.display_name||p.username));b.onclick=()=>preview(p.username);rail.append(b);}
 }
 function openSheet(){sheet.hidden=false;toggle.setAttribute('aria-expanded','true');$('supportProfile').hidden=true;$('safetyPanel').hidden=true;if(!$('giftPanel').hidden)$('closeGifts').click();}
 function closeSheet(restore=false){sheet.hidden=true;toggle.setAttribute('aria-expanded','false');profileRevision++;selected=null;if(restore)toggle.focus();}
 function initials(name){return Array.from(name||'B')[0]?.toUpperCase()||'B';}
 function list(){
  profileRevision++;selected=null;$('viewerSheetTitle').textContent='Quem está assistindo';$('viewerPreview').hidden=true;$('viewerListPane').hidden=false;
  renderList();
 }
 function renderList(){
  const box=$('viewerList');box.replaceChildren();const note=$('viewerListNote');
  if(privateMode()){note.textContent='Sua prévia é privada. Nenhum espectador externo pode ver sua câmera.';return;}
  if(connectionFailed){note.textContent='Não foi possível consultar os participantes agora.';return;}
  note.textContent=total?total+' '+(total===1?'participante':'participantes')+' na sala de testes · sem vídeo transmitido.':'Nenhum participante conectado à sala de testes.';
  for(const p of viewers){
   const b=document.createElement('button');b.type='button';b.className='viewer-row';const av=document.createElement('span');av.className='viewer-row-avatar';av.textContent=initials(p.display_name||p.username);const label=document.createElement('span'),name=document.createElement('strong'),handle=document.createElement('small');name.textContent=p.display_name||p.username;handle.textContent='@'+p.username;label.append(name,handle);const arrow=document.createElement('span');arrow.className='viewer-row-arrow';arrow.textContent='›';b.append(av,label,arrow);b.onclick=()=>preview(p.username);box.append(b);
  }
 }
 async function removePresence(){if(!joined)return;joined=false;try{await client.rpc('babo_preview_room_viewers',{p_action:'leave'});}catch{/* Expires automatically. */}}
 async function pulse(){
  if(busy)return;busy=true;const rev=revision;
  try{
   if(!user||privateMode()||document.hidden){await removePresence();viewers=[];total=0;connectionFailed=false;return;}
   const {data,error}=await client.rpc('babo_preview_room_viewers',{p_action:'heartbeat'});
   if(rev!==revision||privateMode()||document.hidden){joined=true;await removePresence();return;}
   if(error)throw error;joined=true;connectionFailed=false;viewers=Array.isArray(data)?data:[];total=Number(viewers[0]?.total_count||0);
  }catch{connectionFailed=true;viewers=[];total=0;}
  finally{busy=false;updateToggle();if(!sheet.hidden&&!$('viewerListPane').hidden)renderList();}
 }
 async function stats(username){const {data,error}=await client.rpc('babo_profile_social_stats',{target_username:username});if(error||!data?.length)return null;return data[0];}
 function displayStats(s){$('viewerProfileStats').hidden=!s;if(s){$('viewerFollowers').textContent=Number(s.followers).toLocaleString('pt-BR');$('viewerFollowing').textContent=Number(s.following).toLocaleString('pt-BR');$('viewerPosts').textContent=Number(s.posts).toLocaleString('pt-BR');}}
 function paintFollow(){const button=$('viewerFollow');button.textContent=followed?'✓ Seguindo':'+ Seguir';button.setAttribute('aria-pressed',String(followed));}
 async function preview(username){
  if(!user||!/^[a-zA-Z0-9_]{3,24}$/.test(username))return;const key=++profileRevision;selected=null;followed=false;openSheet();$('viewerSheetTitle').textContent='Prévia do perfil';$('viewerListPane').hidden=true;$('viewerPreview').hidden=false;$('viewerFollow').hidden=true;$('viewerFollow').disabled=true;$('viewerProfileName').textContent='@'+username;$('viewerProfileHandle').textContent='';$('viewerProfileBio').textContent='';$('viewerProfileAvatar').textContent=initials(username);$('viewerFullProfile').href='/perfil.html?u='+encodeURIComponent(username);$('viewerProfileStatus').textContent='Carregando perfil…';displayStats(null);
  try{
   const {data:p,error}=await client.from('profiles').select('user_id,username,display_name,bio').eq('username',username).maybeSingle();
   if(key!==profileRevision)return;
   if(error||!p)throw Error();const s=await stats(p.username);if(key!==profileRevision)return;
   if(!s){$('viewerProfileStatus').textContent='Perfil indisponível ou com interação restrita.';return;}
   selected=p;$('viewerProfileName').textContent=p.display_name||p.username;$('viewerProfileHandle').textContent='@'+p.username;$('viewerProfileAvatar').textContent=initials(p.display_name||p.username);$('viewerProfileBio').textContent=p.bio||'';displayStats(s);
   if(p.user_id===user.id){$('viewerProfileStatus').textContent='Este é seu perfil.';return;}
   const {data:relation,error:relationError}=await client.from('babo_follows').select('followed_id').eq('follower_id',user.id).eq('followed_id',p.user_id).maybeSingle();
   if(key!==profileRevision)return;if(relationError)throw Error();followed=!!relation;paintFollow();$('viewerFollow').hidden=false;$('viewerFollow').disabled=false;$('viewerProfileStatus').textContent='';
  }catch{if(key===profileRevision)$('viewerProfileStatus').textContent='Não foi possível carregar o perfil.';}
 }
 $('viewerFollow').onclick=async()=>{
  if(!selected||!user||selected.user_id===user.id)return;const key=profileRevision,p=selected;const button=$('viewerFollow');button.disabled=true;
  try{const q=followed?client.from('babo_follows').delete().eq('follower_id',user.id).eq('followed_id',p.user_id):client.from('babo_follows').insert({follower_id:user.id,followed_id:p.user_id});const {error}=await q;if(error)throw Error();if(key!==profileRevision)return;followed=!followed;paintFollow();const s=await stats(p.username);if(key!==profileRevision)return;displayStats(s);$('viewerProfileStatus').textContent=followed?'Adicionado à sua lista Seguindo.':'Você deixou de seguir este perfil.';}
  catch{if(key===profileRevision)$('viewerProfileStatus').textContent='Não foi possível alterar o seguimento.';}
  finally{if(key===profileRevision)button.disabled=false;}
 };
 toggle.onclick=()=>{if(!sheet.hidden){closeSheet(true);return;}openSheet();list();pulse();$('viewerSheetClose').focus();};
 $('refViewers').onclick=()=>toggle.click();$('viewerSheetClose').onclick=()=>closeSheet(true);$('viewerBack').onclick=list;
 $('hostAvatar').addEventListener('click',event=>{const u=new URL(event.currentTarget.href,location.href).searchParams.get('u');if(u&&user){event.preventDefault();preview(u);}});
 document.addEventListener('pointerdown',event=>{if(!sheet.hidden&&!event.target.closest('#viewerSheet,#viewerToggle,#hostAvatar,#refViewers,#refViewerAvatars'))closeSheet();});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!sheet.hidden)closeSheet(true);});
 document.addEventListener('visibilitychange',()=>{revision++;pulse();});
 let wasPrivate=privateMode();new MutationObserver(()=>{const now=privateMode();if(now!==wasPrivate){wasPrivate=now;revision++;closeSheet();pulse();}if(stage.classList.contains('clean'))closeSheet();}).observe(stage,{attributes:true,attributeFilter:['class']});
 client.auth.getUser().then(({data,error})=>{user=error?null:data?.user;updateToggle();pulse();});
 client.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){revision++;user=null;closeSheet();viewers=[];total=0;updateToggle();removePresence();}});
 const timer=setInterval(pulse,12000);window.addEventListener('pagehide',()=>{clearInterval(timer);revision++;removePresence();});
 window.addEventListener('pageshow',event=>{if(event.persisted){location.reload();}});
})();