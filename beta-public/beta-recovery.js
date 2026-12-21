'use strict';
(function(){
 const url='https://qbqwppcpihcunmdbcodv.supabase.co';
 const key='sb_publishable_Ow2-U3a_DLTFjAszR1Otig_MQLlEPCG';
 const initialHash=new URLSearchParams((location.hash||'').slice(1));
 const api=window.supabase?.createClient(url,key,{auth:{storageKey:'69babo-beta-auth-recovery',detectSessionInUrl:true,flowType:'implicit',persistSession:false,autoRefreshToken:false}});
 const request=document.getElementById('request-reset'), reset=document.getElementById('set-password'), status=document.getElementById('recovery-status');
 let authorizedUser=null, revision=0, busy=false, availableAt=0;
 const message=t=>{status.textContent=t;};
 const submit=(form)=>form.querySelector('button[type=submit]');
 const showRequest=()=>{authorizedUser=null;reset.reset();reset.hidden=true;request.hidden=false;};
 async function verifyRecovery(session,t){
  try{
   const verified=await api.auth.getUser();
   if(t!==revision)return;
   if(verified.error||!verified.data?.user||verified.data.user.id!==session.user.id)throw Error('session');
   const invite=await api.rpc('beta_status');
   if(t!==revision)return;
   if(invite.error||invite.data!==true)throw Error('invite');
   authorizedUser=session.user.id;request.hidden=true;reset.hidden=false;message('Link confirmado. Escolha uma senha exclusiva para o beta.');
  }catch{if(t===revision){showRequest();message('Não foi possível confirmar o link. Solicite uma nova recuperação.');}}
 }
 if(new URLSearchParams(location.search||'').get('estado')==='link-invalido'||initialHash.has('error')||initialHash.has('error_code'))message('Este link está inválido, expirado ou já foi utilizado. Solicite um novo link abaixo.');
 if(!api){request.hidden=true;message('Não foi possível carregar o serviço de autenticação.');return;}
 api.auth.onAuthStateChange((event,session)=>{
  if(event==='PASSWORD_RECOVERY'&&session?.user?.id){
   const t=++revision;showRequest();request.hidden=true;message('Verificando o link de recuperação…');
   // Avoid calling the SDK from inside its auth callback lock.
   setTimeout(()=>void verifyRecovery(session,t),0);
  }else if(event==='SIGNED_OUT'){revision++;showRequest();}
 });
 request.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy||Date.now()<availableAt)return;
  const email=request.elements.namedItem('email').value.trim();if(!email)return;
  busy=true;availableAt=Date.now()+60000;submit(request).disabled=true;
  message('Solicitando recuperação…');
  try{
   const result=await api.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/'});
   if(result.error?.code==='over_email_send_rate_limit'){availableAt=Date.now()+3600000;message('Limite temporário de envio de e-mails. Aguarde cerca de uma hora antes de tentar novamente. Sua conta não está bloqueada por esse limite.');return;}
   if(Number(result.error?.status)===429){availableAt=Date.now()+300000;message('Muitas solicitações. Aguarde alguns minutos antes de tentar novamente.');return;}
   if(result.error)throw result.error;
   message('Se o e-mail estiver cadastrado, verifique sua caixa de entrada e spam. Abra somente o link de recuperação recebido.');
  }catch{message('Não foi possível solicitar o envio agora. Verifique o e-mail e aguarde antes de tentar novamente.');}
  finally{busy=false;setTimeout(()=>{submit(request).disabled=false;},Math.max(0,availableAt-Date.now()));}
 });
 reset.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!authorizedUser)return;
  const password=reset.elements.namedItem('password').value, confirmation=reset.elements.namedItem('confirm').value;
  if(password.length<12||new TextEncoder().encode(password).length>72||password!==confirmation){message('As senhas devem coincidir e ter pelo menos 12 caracteres e no máximo 72 bytes.');return;}
  busy=true;submit(reset).disabled=true;
  const t=revision, uid=authorizedUser;
  try{
   const verified=await api.auth.getUser();
   if(t!==revision||verified.error||verified.data?.user?.id!==uid)throw Error('session');
   const invite=await api.rpc('beta_status');
   if(t!==revision||invite.error||invite.data!==true)throw Error('invite');
   const result=await api.auth.updateUser({password});
   if(result.error)throw result.error;
   revision++;showRequest();request.hidden=true;
   let logoutOk=false;
   try{const logout=await api.auth.signOut({scope:'local'});logoutOk=!logout.error;}catch{}
   request.hidden=true;
   message(logoutOk?'Senha alterada. Volte ao login do beta e entre com a nova senha.':'Senha alterada. Feche esta página e use o novo acesso do beta.');
  }catch{message('Não foi possível definir a senha. Confira os requisitos ou solicite outro link.');}
  finally{busy=false;reset.reset();submit(reset).disabled=false;}
 });
})();
