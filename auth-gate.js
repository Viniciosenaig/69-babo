(()=>{
 const mode=document.currentScript.dataset.mode;
 const account='/conta.html?required=1';
 const openAccount=()=>location.replace(account);
 const client=window.supabase?.createClient('https://kbaesuwpsrbnijtfepfz.supabase.co','sb_publishable_qE0EpgPySkLK1x2HZf-VDQ_CMbBcUcQ');
 let authenticated=false;
 const check=async()=>{try{if(!client)return false;const {data,error}=await client.auth.getUser();return !error&&!!data?.user;}catch{return false;}};
 if(mode==='protected'){
  check().then(ok=>{if(!ok){openAccount();return;}authenticated=true;document.documentElement.classList.remove('babo-auth-pending');});
  client?.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){document.documentElement.classList.add('babo-auth-pending');openAccount();}});
  window.addEventListener('pageshow',event=>{if(event.persisted){document.documentElement.classList.add('babo-auth-pending');check().then(ok=>ok?document.documentElement.classList.remove('babo-auth-pending'):openAccount());}});
  return;
 }
 const guarded=new Set(['/perfil','/live','/ao-vivo','/explorar','/chat','/connect','/wallet','/gifts','/ranking','/area','/publicar','/minhas-publicacoes','/seguranca','/admin']);
 const isGuardedLink=a=>{try{const u=new URL(a.href,location.href);return u.origin===location.origin&&guarded.has(u.pathname.replace(/\.html$/,'').replace(/\/$/,''));}catch{return false;}};
 let replay=false,busy=false;
 document.addEventListener('click',async ev=>{
  if(replay)return;
  const a=ev.target.closest('a'),action=ev.target.closest('[data-login],[data-feed],.feed-preview,.story:not(.own-story),[data-feature]');
  if(!(a&&isGuardedLink(a))&&!action)return;
  ev.preventDefault();ev.stopImmediatePropagation();if(busy)return;busy=true;
  try{if(!await check()){location.assign(account);return;}if(a&&isGuardedLink(a)){location.assign(a.href);return;}
   replay=true;try{if(action?.matches('.story:not(.own-story),.feed-preview')){location.assign('/explorar.html');}else action?.click();}finally{replay=false;}
  }finally{busy=false;}
 },true);
})();