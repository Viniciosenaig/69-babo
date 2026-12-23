import {activeBroadcasts} from './live-directory.mjs';

const MAX_RECORD_AGE=60_000, REFRESH_MS=15_000;
function asTime(value){return typeof value==='number'?value:Date.parse(value);}
function safeUrl(value,origin){
 if(typeof value!=='string'||!value)return null;
 try{const u=new URL(value,origin);if(u.origin!==origin||u.username||u.password||u.hash||!/^https?:$/.test(u.protocol))return null;return u;}catch{return null;}
}
function media(value,origin){const u=safeUrl(value,origin);return u&&u.pathname.startsWith('/api/live/')?u.pathname+u.search:null;}
function entry(value,id,origin){
 const u=safeUrl(value,origin);
 if(!u||!['/live','/live.html'].includes(u.pathname)||u.searchParams.get('broadcast')!==id||[...u.searchParams.keys()].length!==1)return null;
 return u.pathname+u.search;
}
const shortText=(value,limit)=>typeof value==='string'?value.trim().slice(0,limit):'';

/* The directory must come from a verified server-side playback service.
   A camera rehearsal, client-supplied status, private/Premium room, or a stale
   heartbeat is never sufficient for inclusion. No provider is wired in the beta. */
export function prepareLiveCards(records,{origin,now=Date.now()}={}){
 if(typeof origin!=='string'||!Number.isFinite(now))return [];
 const hosts=new Set(),out=[];
 for(const record of activeBroadcasts(records)){
  if(record.visibility!=='public'||record.previewAllowed!==true||record.playbackReady!==true||record.test!==false||hosts.has(record.hostId))continue;
  if(!/^[\w-]{1,128}$/.test(record.id)||typeof record.username!=='string'||!/^@[A-Za-z0-9_]{3,24}$/.test('@'+record.username))continue;
  const heartbeat=asTime(record.heartbeatAt),expires=asTime(record.previewExpiresAt);
  if(!Number.isFinite(heartbeat)||heartbeat<now-MAX_RECORD_AGE||heartbeat>now+5000||!Number.isFinite(expires)||expires<=now)continue;
  const roomUrl=entry(record.roomUrl,record.id,origin),posterUrl=media(record.posterUrl,origin);
  if(!roomUrl||!posterUrl)continue;
  const clipUrl=media(record.previewUrl,origin),avatarUrl=media(record.avatarUrl,origin);
  hosts.add(record.hostId);
  out.push({id:record.id,hostId:record.hostId,username:record.username,displayName:shortText(record.displayName,80)||record.username,
   title:shortText(record.title,80),roomUrl,posterUrl,clipUrl,avatarUrl,expiresAt:Math.min(expires,heartbeat+MAX_RECORD_AGE),
   viewers:Number.isSafeInteger(record.viewerCount)&&record.viewerCount>=0?record.viewerCount:null});
  if(out.length>=24)break;
 }
 return out;
}
function node(tag,cls,text){
 const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;
}
function createCard(card){
 const link=node('a','home-live-card');link.href=card.roomUrl;link.dataset.broadcast=card.id;
 link.setAttribute('aria-label','Assistir à LIVE de '+card.displayName);
 const visual=node('span','home-live-visual');
 const poster=node('img','home-live-poster');poster.alt='';poster.loading='lazy';poster.decoding='async';poster.src=card.posterUrl;visual.append(poster);
 let video=null;
 if(card.clipUrl){
  video=node('video','home-live-video');video.muted=true;video.defaultMuted=true;video.playsInline=true;video.loop=true;video.preload='none';video.poster=card.posterUrl;video.setAttribute('aria-hidden','true');
  video.dataset.clip=card.clipUrl;video.addEventListener('error',()=>{video.hidden=true;video.pause()});visual.append(video);
 }
 const badge=node('span','home-live-label','● AO VIVO');visual.append(badge);
 if(card.viewers!==null)visual.append(node('span','home-live-viewers',card.viewers.toLocaleString('pt-BR')+' assistindo'));
 const identity=node('span','home-live-identity'),avatar=node('span','home-live-avatar',Array.from(card.displayName)[0]?.toUpperCase()||'B');
 if(card.avatarUrl){const img=node('img');img.alt='';img.loading='lazy';img.decoding='async';img.src=card.avatarUrl;img.addEventListener('load',()=>avatar.replaceChildren(img));}
 const copy=node('span','home-live-copy');copy.append(node('strong','home-live-name',card.displayName),node('small','home-live-username','@'+card.username));
 if(card.title)copy.append(node('small','home-live-title',card.title));identity.append(avatar,copy);
 visual.append(identity);link.append(visual);return {link,video};
}
/* readAuthorizedDirectory is supplied only after real playback, public-preview
   consent, role/age verification, URL issuance and route enforcement are deployed.
   Leaving it null makes the home page fail closed, without any video requests. */
export function mountLivePreview({root,status,readAuthorizedDirectory=null}={}){
 if(!root||!status)return ()=>{};
 let observer,timer,expiryTimer,epoch=0,closed=false;
 const videos=new Set(),visible=new Set(),reduce=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
 function stopMedia(){
  clearTimeout(expiryTimer);observer?.disconnect();observer=null;
  for(const video of videos){video.pause();video.removeAttribute('src');video.load();}
  videos.clear();visible.clear();root.replaceChildren();root.hidden=true;
 }
 function setStatus(text){status.textContent=text;status.hidden=false;}
 function play(video){
  if(reduce||document.hidden||video.hidden)return;
  if(!video.src)video.src=video.dataset.clip;
  video.play().catch(()=>{/* A blocked autoplay leaves the poster visible. */});
 }
 function pause(video){video.pause();}
 function visibility(){
  if(document.hidden){if(readAuthorizedDirectory){epoch++;stopMedia();setStatus('Verificando transmissões ao vivo…');}}
  else {for(const video of visible)play(video);if(readAuthorizedDirectory)refresh();}
 }
 async function refresh(){
  if(closed||document.hidden||typeof readAuthorizedDirectory!=='function')return;
  const revision=++epoch;
  try{
   const records=await readAuthorizedDirectory();
   if(closed||revision!==epoch)return;
   const cards=prepareLiveCards(records,{origin:location.origin});stopMedia();
   if(!cards.length){setStatus('Nenhuma transmissão pública em andamento agora.');return;}
   status.hidden=true;root.hidden=false;
   expiryTimer=setTimeout(()=>{if(closed)return;epoch++;stopMedia();setStatus('Verificando transmissões ao vivo…');refresh();},Math.max(0,Math.min(...cards.map(card=>card.expiresAt))-Date.now()));
   if(!reduce&&typeof IntersectionObserver==='function'){
    observer=new IntersectionObserver(items=>{for(const item of items){const v=item.target._baboPreview;if(!v)continue;
     if(item.isIntersecting&&item.intersectionRatio>=.5){visible.add(v);play(v);}else{visible.delete(v);pause(v);}
    }},{threshold:[0,.5]});
   }
   for(const card of cards){
    const {link,video}=createCard(card);root.append(link);
    if(video){videos.add(video);link._baboPreview=video;observer?.observe(link);}
   }
  }catch{if(!closed&&revision===epoch){stopMedia();setStatus('Não foi possível confirmar as transmissões agora. Tente novamente em instantes.');}}
 }
 if(typeof readAuthorizedDirectory!=='function'){
  stopMedia();setStatus('As transmissões reais ainda estão em preparação. Quando forem liberadas, os criadores que estiverem ao vivo aparecerão aqui.');
 }else{
  setStatus('Verificando transmissões ao vivo…');refresh();timer=setInterval(refresh,REFRESH_MS);
  document.addEventListener('visibilitychange',visibility);
 }
 return ()=>{closed=true;epoch++;clearInterval(timer);document.removeEventListener('visibilitychange',visibility);stopMedia();};
}
if(typeof document!=='undefined'){
 const root=document.getElementById('homeLiveCards'),status=document.getElementById('homeLiveStatus');
 if(root&&status)mountLivePreview({root,status});
}
