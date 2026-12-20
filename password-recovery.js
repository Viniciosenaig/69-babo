(()=>{
 const $=id=>document.getElementById(id),request=$('requestReset'),change=$('changeReset'),status=$('recoveryStatus'),send=$('sendReset'),save=$('saveReset');
 if(!window.supabase){status.textContent='Serviço de autenticação indisponível. Tente novamente.';send.disabled=true;return;}
 const startingHash=new URLSearchParams(location.hash.slice(1));
 const startingQuery=new URLSearchParams(location.search);
 const invalidLink=startingQuery.get('estado')==='link-invalido';
 if(invalidLink){status.textContent='Link inválido, expirado ou já utilizado. Solicite uma nova recuperação. Se era uma confirmação de cadastro, volte ao login para reenviá-la.';history.replaceState(null,'',location.pathname);}
 const isReturn=startingHash.has('access_token')||startingHash.has('error')||startingHash.has('error_code')||startingQuery.has('error')||startingQuery.has('code');
 const client=window.supabase.createClient('https://kbaesuwpsrbnijtfepfz.supabase.co','sb_publishable_qE0EpgPySkLK1x2HZf-VDQ_CMbBcUcQ',{auth:{storageKey:'69babo-official-recovery',detectSessionInUrl:true,flowType:'implicit',persistSession:false,autoRefreshToken:false}});
 let recoveryUser=null,pending=false,saving=false,nextRequestAt=0,revision=0,completed=false;
 let cooldownMessage="Aguarde um minuto antes de solicitar outro link.";
 const confirmEvent=async(session,t)=>{
  if(!session?.user?.id)return;
  const {data,error}=await client.auth.getUser();
  if(t!==revision||completed||error||!data?.user||data.user.id!==session.user.id||data.user.is_anonymous===true||!data.user.email_confirmed_at)return;
  recoveryUser=data.user.id;request.hidden=true;change.hidden=false;save.disabled=false;
  $('recoveryHeading').textContent='Definir nova senha';status.textContent='';
  history.replaceState(null,'',location.pathname);
 };
 client.auth.onAuthStateChange((event,session)=>{
  if(event==='PASSWORD_RECOVERY'&&session&&!completed){const t=++revision;setTimeout(()=>confirmEvent(session,t).catch(()=>{if(t===revision)status.textContent='Não foi possível validar o link. Solicite outro.';}),0);}
  if(event==='SIGNED_OUT'){revision++;recoveryUser=null;save.disabled=true;change.hidden=true;$('newPassword').value='';$('repeatPassword').value='';if(!completed)request.hidden=false;}
 });
 if(isReturn){
  request.hidden=true;status.textContent='Validando link de recuperação…';
  setTimeout(()=>{if(!recoveryUser){request.hidden=false;status.textContent='Link inválido, expirado ou não confirmado. Solicite outro.';history.replaceState(null,'',location.pathname);}},4500);
 }
 request.addEventListener('submit',async e=>{
  e.preventDefault();if(pending)return;
  if(Date.now()<nextRequestAt){status.textContent=cooldownMessage;return;}
  pending=true;send.disabled=true;nextRequestAt=Date.now()+60000;cooldownMessage='Aguarde um minuto antes de solicitar outro link.';
  const email=$('resetEmail').value.trim();
  status.textContent='Solicitando link…';
  try{
   const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo:'https://69babo.com.br/'});
   if(error?.code==='over_email_send_rate_limit'){nextRequestAt=Date.now()+3600000;cooldownMessage='Limite temporário de envio de e-mails. Aguarde cerca de uma hora antes de tentar novamente.';status.textContent=cooldownMessage;return;}
   if(error&&Number(error.status)===429){nextRequestAt=Date.now()+300000;cooldownMessage='Muitas solicitações. Aguarde alguns minutos antes de tentar novamente.';status.textContent=cooldownMessage;return;}
   if(error&&Number(error.status)>=500){status.textContent='Serviço indisponível no momento. Tente novamente mais tarde.';return;}
   status.textContent='Se houver uma conta elegível para esse e-mail, você receberá um link. Confira também a pasta de spam.';
  }catch{status.textContent='Não foi possível solicitar o link agora. Tente novamente mais tarde.';}
  finally{pending=false;send.disabled=false;}
 });
 change.addEventListener('submit',async e=>{
  e.preventDefault();if(!recoveryUser||saving)return;
  const password=$('newPassword').value,repeat=$('repeatPassword').value;
  if(password.length<12||new TextEncoder().encode(password).length>72){status.textContent='Use uma senha de pelo menos 12 caracteres e até 72 bytes.';return;}
  if(password!==repeat){status.textContent='As senhas não coincidem.';return;}
  saving=true;const t=revision,uid=recoveryUser;save.disabled=true;status.textContent='Atualizando senha…';
  try{
   const {data,error:check}=await client.auth.getUser();if(t!==revision||check||data?.user?.id!==uid||data.user.is_anonymous===true||!data.user.email_confirmed_at)throw Error();
   const {error}=await client.auth.updateUser({password});if(error){status.textContent='Não foi possível salvar essa senha. Escolha outra e tente novamente.';return;}
   completed=true;revision++;recoveryUser=null;$('newPassword').value='';$('repeatPassword').value='';change.hidden=true;request.hidden=true;
   let logoutError=true;try{const result=await client.auth.signOut({scope:'global'});logoutError=!!result.error;}catch{/* Password was already changed; don't report failure or retry the write. */}
   status.textContent=logoutError?'Senha atualizada. Não foi possível encerrar todas as sessões. Saia da conta e entre novamente.':'Senha atualizada. Entre novamente com sua nova senha.';
   if(!logoutError)setTimeout(()=>location.assign('/conta.html'),1800);
  }catch{status.textContent='Não foi possível validar a recuperação. Solicite um novo link.';}
  finally{saving=false;save.disabled=!recoveryUser;}
 });
})();
