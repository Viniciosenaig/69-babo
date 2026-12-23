(()=>{
 if(window.BaboRecoveryRedirecting)return;
 const mode=document.currentScript.dataset.mode;
 const account='/conta.html?required=1';
 const openAccount=()=>location.replace(account);
 const client=window.supabase?.createClient('https://kbaesuwpsrbnijtfepfz.supabase.co','sb_publishable_qE0EpgPySkLK1x2HZf-VDQ_CMbBcUcQ');
 let generation=0;
 const check=async()=>{try{if(!client)return false;const {data,error}=await client.auth.getUser();return !error&&!!data?.user&&data.user.is_anonymous!==true&&!!data.user.email_confirmed_at;}catch{return false;}};
 if(mode==='protected'){
  const hide=()=>document.documentElement.classList.add('babo-auth-pending');
  const revalidate=async()=>{const version=++generation;hide();const ok=await check();if(version!==generation)return;if(!ok){openAccount();return;}document.documentElement.classList.remove('babo-auth-pending');};
  client?.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){++generation;hide();openAccount();}});
  revalidate();
  window.addEventListener('pageshow',event=>{if(event.persisted)revalidate();});
  return;
 }
 const guarded=new Set(['/perfil','/live','/ao-vivo','/explorar','/chat','/connect','/wallet','/gifts','/ranking','/area','/publicar','/minhas-publicacoes','/seguranca','/admin','/moderacao','/verificacao','/verificacao-admin','/documentos','/privacidade-admin','/equipe','/penalidades','/recursos']);
 const isGuardedLink=a=>{try{const u=new URL(a.href,location.href);return u.origin===location.origin&&guarded.has(u.pathname.replace(/\.html$/,'').replace(/\/$/,''));}catch{return false;}};
 client?.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')++generation;});
 let replay=false,busy=false;
 document.addEventListener('click',async ev=>{
  if(replay)return;
  const target=ev.target;if(!target?.closest)return;
  const a=target.closest('a'),action=target.closest('[data-login],[data-feed],.feed-preview,.story:not(.own-story),[data-feature]');
  if(!(a&&isGuardedLink(a))&&!action)return;
  ev.preventDefault();ev.stopImmediatePropagation();if(busy)return;busy=true;
  const version=generation;
  try{if(!await check()||version!==generation){location.assign(account);return;}if(a&&isGuardedLink(a)){location.assign(a.href);return;}
   replay=true;try{if(action?.matches('.story:not(.own-story),.feed-preview')){location.assign('/explorar.html');}else action?.click();}finally{replay=false;}
  }finally{busy=false;}
 },true);
})();
