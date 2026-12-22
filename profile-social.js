(()=>{
const $=id=>document.getElementById(id);
const showStats=(f,g,p)=>{ $('followerCount').textContent=Number(f).toLocaleString('pt-BR'); $('followingCount').textContent=Number(g).toLocaleString('pt-BR'); $('postCount').textContent=Number(p).toLocaleString('pt-BR');};
const demoItems=[{type:'image',title:'Foto de apresentação',price:0},{type:'video',title:'Vídeo de apresentação',price:0},{type:'image',title:'Foto exclusiva',price:100},{type:'video',title:'Vídeo exclusivo',price:300}];
async function gallery(demo=false){
 const coin=demo?await import('/coin-preview-wallet.mjs?v=1'):null;const wallet=coin?.getBrowserPreviewWallet();const opened=new Set();
 $('profileGallery').hidden=false;
 const items=demo?demoItems:[];
 const render=filter=>{
  $('mediaGrid').replaceChildren();
  const filtered=items.filter(x=>filter==='all'||(filter==='locked'?x.price>0:x.type===filter));
  for(const item of filtered){
   const card=document.createElement('article');card.className='media-item';
   const art=document.createElement('div');art.className='media-art';const unlocked=opened.has(item.title);art.textContent=item.price&&!unlocked?'🔒':item.type==='image'?'▧':'▶';art.setAttribute('aria-hidden','true');
   const meta=document.createElement('div');meta.className='media-meta';
   const title=document.createElement('strong');title.textContent=item.title;
   const label=document.createElement('small');label.textContent=item.price?'🎁 '+item.price+' moedas (exemplo)':'Prévia gratuita · exemplo';
   meta.append(title,label);
   if(demo&&item.type==='image'&&!item.price){const link=document.createElement('a');link.href='/vertical-preview.html';link.textContent='Abrir prévia';link.className='btn';art.classList.add('editorial-demo-art');art.textContent='';art.style.backgroundImage="url('/babo-live-editorial.webp')";art.style.backgroundSize='cover';art.style.backgroundPosition='center 40%';meta.append(link);}
   if(item.price){const button=document.createElement('button');button.type='button';button.className='btn';button.textContent=unlocked?'Liberado em teste':'Enviar presente';button.disabled=unlocked;const notice=document.createElement('div');notice.className='coin-shortage-note';const showShortage=()=>{notice.hidden=false;notice.replaceChildren(document.createTextNode(coin.COIN_SHORTAGE_TEXT),coin.makeRechargeLink(document))};notice.hidden=unlocked||wallet.balance>=item.price;if(!notice.hidden)showShortage();button.onclick=()=>{if(opened.has(item.title))return;const paid=wallet.spend(item.price);if(!paid.ok){showShortage();return;}opened.add(item.title);render(filter);$('galleryNote').textContent='Exemplo liberado. Saldo de teste: '+paid.balance.toLocaleString('pt-BR')+' moedas. Nenhum arquivo real foi aberto.';};meta.append(button,notice);}
   card.append(art,meta);$('mediaGrid').append(card);
  }
  $('galleryNote').textContent=demo?'Exemplos ilustrativos de publicação. Nenhum arquivo ou saldo real.':'Nenhuma publicação pública disponível. As mídias aguardam liberação segura.';
 };
 for(const button of document.querySelectorAll('[data-gallery]'))button.onclick=()=>{for(const tab of document.querySelectorAll('[data-gallery]'))tab.setAttribute('aria-selected',String(tab===button));render(button.dataset.gallery);};
 render('all');
}
window.BaboProfileSocial={
 demo(){ $('socialPanel').hidden=false;let following=false;showStats(128,42,4);const button=$('followButton');button.hidden=false;button.onclick=()=>{following=!following;button.setAttribute('aria-pressed',String(following));button.textContent=following?'✓ Seguindo':'+ Seguir';showStats(128+Number(following),42,4);$('followStatus').textContent='Apenas demonstração; nenhuma conta real foi alterada.';};gallery(true);},
 async init(client,user,profile){
  $('socialPanel').hidden=false;gallery();const button=$('followButton'),status=$('followStatus');let ready=false,following=false;
  const message=$('messageButton');
  message.hidden=true;
  if(user?.id&&profile.user_id&&user.id!==profile.user_id&&/^[a-z0-9_]{3,24}$/i.test(profile.username)){
   message.href='/chat.html?u='+encodeURIComponent(profile.username.toLowerCase());
   message.hidden=false;
   client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){message.hidden=true;message.removeAttribute('href');}});
  }
  if(!user||!profile.user_id){status.textContent='Entre na conta para seguir criadores e ver estatísticas.';return;}
  const refresh=async()=>{const {data,error}=await client.rpc('babo_profile_social_stats',{target_username:profile.username});if(error||!data?.length){status.textContent='Estatísticas indisponíveis.';return false;}const s=data[0];showStats(s.followers,s.following,s.posts);return true;};
  try{ready=await refresh();if(!ready)return;if(user.id===profile.user_id){$('followingLink').disabled=false;$('followingLink').onclick=()=>location.assign('/ao-vivo.html?following=1#creatorSearch');return;}
   const {data,error}=await client.from('babo_follows').select('followed_id').eq('follower_id',user.id).eq('followed_id',profile.user_id).maybeSingle();if(error)throw error;following=!!data;
   const paint=()=>{button.textContent=following?'✓ Seguindo':'+ Seguir';button.setAttribute('aria-pressed',String(following));};
   paint();button.hidden=false;
   button.onclick=async()=>{button.disabled=true;status.textContent='';try{const query=following?client.from('babo_follows').delete().eq('follower_id',user.id).eq('followed_id',profile.user_id):client.from('babo_follows').insert({follower_id:user.id,followed_id:profile.user_id});const {error}=await query;if(error)throw error;following=!following;paint();await refresh();status.textContent=following?'Perfil adicionado à sua lista Seguindo.':'Você deixou de seguir este perfil.';}catch{status.textContent='Não foi possível alterar a lista. Atualize o perfil e tente novamente.';}finally{button.disabled=false;}};
   client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){button.hidden=true;for(const id of ['followerCount','followingCount','postCount'])$(id).textContent='—';status.textContent='Entre novamente para seguir.';}});
  }catch{status.textContent='Não foi possível carregar os seguidores.';}
 }
};
})();