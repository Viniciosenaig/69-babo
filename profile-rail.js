(()=>{
 if(window.BaboRecoveryRedirecting)return;
const root=document.querySelector('[data-profile-rail]');if(!root)return;
const rail=root.querySelector('[data-rail-list]'),status=root.querySelector('[data-rail-status]'),more=root.querySelector('[data-rail-more]'),prev=root.querySelector('[data-rail-prev]'),next=root.querySelector('[data-rail-next]');
const isHome=root.dataset.profileRail==='home',client=window.supabase?.createClient('https://kbaesuwpsrbnijtfepfz.supabase.co','sb_publishable_qE0EpgPySkLK1x2HZf-VDQ_CMbBcUcQ');
let cursor=null,busy=false,hasMore=true,epoch=0,user=null,seen=new Set();
function clear(){for(const a of rail.querySelectorAll('.rail-profile'))a.remove();seen.clear();cursor=null;hasMore=true;}
function render(name,username,demo=false){
 const a=document.createElement('a');a.className='rail-profile';a.href=demo?'/explorar.html':'/perfil.html?u='+encodeURIComponent(username);
 const avatar=document.createElement('span');avatar.className='rail-avatar';avatar.textContent=Array.from(name)[0]?.toUpperCase()||'B';
 const label=document.createElement('strong');label.className='rail-name';label.textContent=name;
 a.append(avatar,label);if(!isHome||demo){const sub=document.createElement('small');sub.textContent=demo?'Exemplo':'@'+username;a.append(sub);}rail.append(a);
}
function controls(){prev.disabled=rail.scrollLeft<=1;next.disabled=rail.scrollLeft+rail.clientWidth>=rail.scrollWidth-2&&!hasMore;more.hidden=!user||!hasMore;more.disabled=busy;}
async function load(){
 if(busy||!hasMore||!user)return;busy=true;const generation=epoch;controls();
 try{let q=client.from('profiles').select('username,display_name').not('username','is',null).order('username',{ascending:true}).limit(25);if(cursor)q=q.gt('username',cursor);const {data,error}=await q;if(generation!==epoch)return;if(error)throw error;const page=data.slice(0,24);hasMore=data.length>24;for(const p of page){if(!p.username||seen.has(p.username))continue;seen.add(p.username);render(p.display_name||p.username,p.username);}cursor=page.at(-1)?.username||cursor;status.textContent=seen.size?'Deslize para ver mais perfis.':'Nenhum perfil cadastrado disponível.';}
 catch{if(generation===epoch)status.textContent='Não foi possível carregar os perfis. Tente novamente.';}finally{if(generation===epoch){busy=false;controls();}}
}
async function initialize(){const generation=++epoch;busy=false;clear();try{const {data,error}=await client.auth.getUser();if(generation!==epoch)return;user=!error?data?.user:null;}catch{if(generation!==epoch)return;user=null;}
 if(user){await load();}else{hasMore=false;if(isHome){for(const name of ['Lua','Mel','Nina','Alex','Bia','Sol','Léo','Luna'])render(name,'',true);status.textContent='Deslize para os lados. Entre para conhecer perfis reais.';}else status.textContent='Entre para conhecer os perfis.';controls();}
}
prev.onclick=()=>rail.scrollBy({left:-Math.max(rail.clientWidth*.75,100),behavior:'smooth'});
next.onclick=async()=>{if(rail.scrollLeft+rail.clientWidth>=rail.scrollWidth-12&&hasMore)await load();rail.scrollBy({left:Math.max(rail.clientWidth*.75,100),behavior:'smooth'});};
more.onclick=async()=>{await load();rail.scrollBy({left:Math.max(rail.clientWidth*.75,100),behavior:'smooth'});};
rail.addEventListener('scroll',()=>{controls();if(user&&hasMore&&rail.scrollLeft+rail.clientWidth>=rail.scrollWidth-25)load();},{passive:true});
window.addEventListener('resize',controls);client?.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||(event==='SIGNED_IN'&&session?.user?.id!==user?.id))setTimeout(initialize,0);});initialize();
})();
