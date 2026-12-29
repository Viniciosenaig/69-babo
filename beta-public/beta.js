'use strict';
const url='https://qbqwppcpihcunmdbcodv.supabase.co';
const key='sb_publishable_Ow2-U3a_DLTFjAszR1Otig_MQLlEPCG';
const BETA_AUTH_ORIGIN='https://69-babo-beta.viniciosenaig0.workers.dev';
const $=id=>document.getElementById(id);
// Two intentionally isolated browser sessions for the same closed beta, never production.
function betaSessionSlot(search=''){return new URLSearchParams(search).get('sessao')==='2'?'2':'1';}
function betaStorageKey(search=''){
 return betaSessionSlot(search)==='2'?'69babo-beta-auth-secondary':'69babo-beta-auth';
}
let pendingInviteFocus=!!window.location&&(new URLSearchParams(window.location?.search||'').get('convite')==='1'||window.BaboBetaEmailCallbackAccepted===true);
const api=window.BaboBetaRecoveryRedirecting?null:window.BaboBetaEmailRedirecting?null:window.supabase?.createClient(url,key,{auth:{storageKey:betaStorageKey(window.location?.search),detectSessionInUrl:true}});
const betaChat=api?window.BaboBetaChat?.mount(api,document):null;
const liveLab=api?window.BaboBetaLiveLab?.mount(api,document):null;
const betaMonPlacement=api?window.BaboBetaMonPlacement?.mount(api,document):null;
const betaEvents=api?window.BaboBetaEvents?.mount(api,document):null;
const betaWallet=api?window.BaboBetaWallet?.mount(api,document,key):null;
const signed=['image/jpeg','image/png','image/webp','video/mp4','video/webm'];
const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/webm':'webm'};
let rotation=null, account=null, epoch=0, verification=0, staffRevision=0, urls=new Set(), factor=null, loggingOut=false, authEntryBusy=false;
let resetEmailAccess=()=>{};
const visible=(id,allow)=>{$(id).hidden=!allow;};
const appStatus=s=>{$('app-status').textContent=s;};
const field=(form,k)=>form.elements.namedItem(k);
const text=(form,k)=>field(form,k).value.trim();
const tell=(form,status)=>(form.querySelector('.form-status')||$('staff-status')).textContent=status;
const strings={harassment:'Assédio',spam:'Spam',unsafe_content:'Conteúdo inadequado',impersonation:'Falsidade de identidade',underage:'Suspeita de menor de idade',other:'Outro',pending:'Pendente',reviewing:'Em análise',resolved:'Resolvida',dismissed:'Arquivada'};
function error(result){if(result.error)throw result.error;return result.data;}
function assertExtent(epochAtStart){if(epochAtStart!==epoch||!account)throw new Error('session changed');}
function releaseMedia(){for(const file of urls) URL.revokeObjectURL(file);urls.clear();}
const BETA_OWNER_ID='8df56203-6b95-4a4a-9f68-bb8b4ec73efb';
function betaOwnerLabel(isOwner){
 const heading=$('member-panel').querySelector('.member-bar h2');
 const staffHeading=$('staff-panel').querySelector('h2');
 if(heading)heading.textContent=isOwner?'♛ OWNER · Minha área':'Minha área';
 if(staffHeading)staffHeading.textContent=isOwner?'Painel do proprietário · Moderação beta':'Moderação beta';
}
function showSessionAccount(username=null,connected=false){
 const label=$('session-account');
 if(label)label.textContent=username?'Conectado: @'+username:(connected?'Conectado · perfil a confirmar':'Nenhuma conta conectada');
}
function configureSessionNavigation(){
 const slot=betaSessionSlot(window.location?.search);
 const home=$('beta-home');if(home)home.href='/?sessao='+slot;
 const monetization=$('beta-monetization-link');if(monetization)monetization.href='/monetizacao?sessao='+slot;
 for(const n of ['1','2']){
  const link=$('session-link-'+n);
  if(link){if(n===slot)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
 }
 const note=$('login-session-note');if(note)note.textContent='Sessão '+slot+' · entre com a conta que deseja usar neste acesso.';
}
function openGiftRehearsal(run){
 if(!pendingInviteFocus||run!==epoch||!account||$('member-panel').hidden)return;
 pendingInviteFocus=false;
 $('gift-rehearsal').scrollIntoView?.({block:'start'});
}
function mountEmailLink(){
 const slot=betaSessionSlot(window.location?.search);
 const form=$('email-link-form'),button=$('email-link-send'),status=$('email-link-status');
 const verifyForm=$('email-code-form'),verifyButton=$('email-code-verify'),verifyStatus=$('email-code-status');
 const hint=$('email-link-hint');
 form.hidden=false;
 hint.textContent='O link de uso único abre apenas a sessão '+slot+'. Não altera a senha nem cria conta.';
 if(window.location?.origin!==BETA_AUTH_ORIGIN){button.disabled=true;status.textContent='Solicite o acesso no endereço oficial do beta.';return;}
 let busy=false,availableAt=0,verifyAt=0,requestedEmail=null;
 const emailInput=field(form,'email'),codeInput=field(verifyForm,'code');
 const resetCode=()=>{requestedEmail=null;verifyForm.hidden=true;codeInput.value='';verifyStatus.textContent='';};
 resetEmailAccess=()=>{resetCode();form.reset();status.textContent='';};
 emailInput.addEventListener('input',resetCode);
 function updateButtons(){
  button.disabled=busy||Date.now()<availableAt;
  verifyButton.disabled=busy||!requestedEmail||Date.now()<verifyAt;
  emailInput.disabled=codeInput.disabled=busy;
 }
 function unlock(){busy=false;authEntryBusy=false;updateButtons();}
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy||authEntryBusy||loggingOut||Date.now()<availableAt||account)return;
  const email=text(form,'email');
  if(!email)return;
  resetCode();busy=true;authEntryBusy=true;availableAt=Date.now()+60000;updateButtons();
  status.textContent='Solicitando link de acesso…';
  try{
   const result=await api.auth.signInWithOtp({email,options:{shouldCreateUser:false,emailRedirectTo:BETA_AUTH_ORIGIN+'/acesso-email-'+slot}});
   if(result.error?.code==='over_email_send_rate_limit'){availableAt=Date.now()+3600000;status.textContent='Limite temporário de e-mails. Aguarde cerca de uma hora antes de solicitar outro link.';return;}
   if(Number(result.error?.status)===429){availableAt=Date.now()+300000;status.textContent='Muitas solicitações. Aguarde alguns minutos e tente novamente.';return;}
   if(result.error)throw result.error;
   if(text(form,'email')!==email||account)return;
   requestedEmail=email;verifyAt=0;verifyForm.hidden=false;
   status.textContent='Solicitação recebida. Confira o e-mail e o spam. Abra o link recebido para entrar na sessão '+slot+'. Se o e-mail contiver um código, você também pode digitá-lo abaixo.';
  }catch{status.textContent='Não foi possível solicitar agora. Confira o e-mail e tente novamente mais tarde.';}
  finally{unlock();setTimeout(updateButtons,Math.max(0,availableAt-Date.now()));}
 });
 verifyForm.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy||authEntryBusy||loggingOut||account||!requestedEmail||text(form,'email')!==requestedEmail||Date.now()<verifyAt)return;
  const token=text(verifyForm,'code'),email=requestedEmail;
  if(!/^\d{6,10}$/.test(token)){verifyStatus.textContent='Digite o código numérico recebido.';return;}
  busy=true;authEntryBusy=true;updateButtons();verifyStatus.textContent='Verificando código…';
  try{
   const result=await api.auth.verifyOtp({email,token,type:'email'});
   if(Number(result.error?.status)===429){verifyAt=Date.now()+300000;verifyStatus.textContent='Muitas tentativas. Aguarde alguns minutos.';return;}
   if(result.error||!result.data?.session||!result.data?.user)throw new Error('invalid email code');
   resetCode();status.textContent='';form.reset();
   // Supabase validates the token; the normal session path independently checks the invited user.
   await session(true);
  }catch{verifyStatus.textContent='Código inválido ou expirado. Confira os números ou solicite um novo código.';}
  finally{codeInput.value='';unlock();if(verifyAt>Date.now())setTimeout(updateButtons,verifyAt-Date.now());}
 });
}
function clearRotation(){
 rotation=null;visible('mfa-rotation',false);visible('mfa-rotation-setup',false);$('mfa-rotation-qr').removeAttribute('src');$('mfa-rotation-secret').textContent='';$('mfa-rotation-code').value='';$('mfa-rotation-status').textContent='';
}
function clearMember(){
 clearRotation();
 betaChat?.reset();
 liveLab?.reset();
 betaWallet?.reset();
 betaMonPlacement?.reset();betaEvents?.reset();
 betaOwnerLabel(false);
 showSessionAccount();
 account=null;epoch++;verification++;staffRevision++;releaseMedia();factor=null;
 for(const id of ['member-panel','staff-panel','mfa-setup','mfa-verify','mfa-enroll'])visible(id,false);
 for(const id of ['my-posts','staff-reports'])$(id).replaceChildren();
 for(const id of ['profile-form','post-form','report-form','block-form','mfa-verify']){$(id).reset();const m=$(id).querySelector('.form-status');if(m)m.textContent='';}
 $('staff-status').textContent='';$('media-status').textContent='';$('mfa-qr').removeAttribute('src');$('mfa-secret').textContent='';
}
async function session(force=false){
 if(loggingOut)return;
 const check=++verification;
 try{
  const current=error(await api.auth.getSession());
  if(check!==verification||loggingOut)return;
  if(!current.session){clearMember();visible('auth-panel',true);if(force)appStatus(new URLSearchParams(window.location?.search||'').get('email_status')==='link-invalido'?'Link inválido, expirado ou sem sessão definida. Solicite um novo acesso nesta tela.':'Acesso reservado a convidados.');return;}
  const user=error(await api.auth.getUser()).user;
  if(!user||error(await api.rpc('beta_status'))!==true)throw new Error('invite_required');
  if(check!==verification||loggingOut)return;
  if(account?.id===user.id&&!force){appStatus('Você está na versão de teste.');await Promise.allSettled([loadStaff(epoch),betaChat?.refresh(user.id),liveLab?.refresh(user.id),betaWallet?.refresh(user.id),betaMonPlacement?.refresh(user.id),betaEvents?.refresh(user.id)]);return;}
  if(account&&account.id!==user.id)clearMember();
  resetEmailAccess();account=user;showSessionAccount(null,true);const run=++epoch;visible('auth-panel',false);visible('member-panel',true);appStatus('Você está na versão de teste.');
  await Promise.allSettled([loadProfile(run),loadPosts(run),loadStaff(run),betaChat?.refresh(user.id),liveLab?.refresh(user.id),betaWallet?.refresh(user.id),betaMonPlacement?.refresh(user.id),betaEvents?.refresh(user.id)]);openGiftRehearsal(run);
 }catch{
  if(check!==verification||loggingOut)return;
  clearMember();visible('auth-panel',true);appStatus('Não foi possível confirmar seu convite. Entre novamente ou fale com quem convidou você.');
 }
}
async function logoutBeta(){
 if(loggingOut)return;
 loggingOut=true;
 try{
  clearMember();visible('auth-panel',false);appStatus('Encerrando esta sessão…');
  const result=await api.auth.signOut({scope:'local'});
  if(result.error){
   // Some SDK versions clear local storage even if server revocation fails.
   const current=await api.auth.getSession();
   if(current.error||current.data?.session)throw result.error;
   appStatus('Sessão local encerrada. A revogação no servidor não foi confirmada.');
  }else{appStatus('Sessão encerrada.');}
  visible('auth-panel',true);$('auth-panel').scrollIntoView?.({block:'start'});$('login-email').focus?.();
 }catch{
  loggingOut=false;await session(true);
  appStatus('Não foi possível encerrar esta sessão. Tente novamente.');
 }finally{loggingOut=false;}
}
function register(id,callback){
 const form=$(id);
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  const btn=form.querySelector('button[type=submit]');
  const authEntry=id==='sign-in'||id==='sign-up';
  if(btn.disabled||(authEntry&&(authEntryBusy||account||loggingOut)))return;
  if(authEntry)authEntryBusy=true;
  btn.disabled=true;
  try{await callback(form);}catch{if(form.closest('#auth-panel'))appStatus('Não foi possível continuar. Confira o e-mail convidado e tente novamente.');else tell(form,'Não foi possível concluir. Confira a sessão e tente novamente.');}
  finally{btn.disabled=false;if(authEntry)authEntryBusy=false;}
 });
}
async function loadProfile(run){
 try{const data=error(await api.from('profiles').select('username,display_name,bio').eq('user_id',account.id).maybeSingle());assertExtent(run);
 if(data){for(const k of ['username','display_name','bio'])field($('profile-form'),k).value=data[k]||'';showSessionAccount(data.username||null,true);}else showSessionAccount(null,true);}
 catch{if(run===epoch){showSessionAccount(null,true);tell($('profile-form'),'Não foi possível carregar seu perfil.');}}
}
async function loadPosts(run){
 try{
  const id=account.id;
  const data=error(await api.from('creator_posts').select('id,title,description,media_bucket,media_path,media_type,status').eq('creator_id',id).eq('status','private').order('created_at',{ascending:false}).limit(40));assertExtent(run);
  releaseMedia();const list=$('my-posts');list.replaceChildren();
  if(!data.length){const none=document.createElement('p');none.textContent='Nenhum envio privado nesta conta.';list.append(none);return;}
  for(const p of data){
   const article=document.createElement('article'), h=document.createElement('h3'), desc=document.createElement('p'), btn=document.createElement('button');
   article.className='post-item';h.textContent=p.title;desc.textContent=p.description||'Sem descrição';btn.textContent='Ver arquivo privado';btn.className='secondary';
   btn.addEventListener('click',async()=>{
    if(!account||account.id!==id||!['post-images','post-videos'].includes(p.media_bucket)||!p.media_path.startsWith(id+'/'))return;
    btn.disabled=true;const token=epoch;
    try{if(error(await api.rpc('beta_status'))!==true)throw new Error('revoked');const file=error(await api.storage.from(p.media_bucket).download(p.media_path));assertExtent(token);
      const m=p.media_type==='video'?document.createElement('video'):document.createElement('img');
      const local=URL.createObjectURL(file);urls.add(local);
      m.src=local;if(m.tagName==='VIDEO'){m.controls=true;m.playsInline=true;}else m.alt='Prévia da publicação privada';article.append(m);btn.remove();$('media-status').textContent='';
    }catch{if(token===epoch)$('media-status').textContent='Não foi possível mostrar o arquivo privado.';}
    finally{btn.disabled=false;}
   });
   article.append(h,desc,btn);list.append(article);
  }
 }catch{if(run===epoch)$('my-posts').textContent='Não foi possível carregar seus envios privados.';}
}
async function loadStaff(run){
 if(run!==epoch||!account)return;
 const revision=++staffRevision;
 const assertStaff=()=>{assertExtent(run);if(revision!==staffRevision)throw new Error('staff check changed');};
 // Do not retain reports or MFA secrets when permission or assurance changes.
 $('staff-reports').replaceChildren();
 visible('staff-panel',false);
 betaOwnerLabel(false);
 try{
  const uid=account.id;
  const p=error(await api.from('babo_staff_permissions').select('permission').eq('user_id',uid).eq('permission','reports.review').maybeSingle());assertStaff();if(!p){clearRotation();factor=null;visible('mfa-setup',false);visible('mfa-enroll',false);visible('mfa-verify',false);$('mfa-qr').removeAttribute('src');$('mfa-secret').textContent='';return;}
  visible('staff-panel',true);
  betaOwnerLabel(uid===BETA_OWNER_ID);
  const level=error(await api.auth.mfa.getAuthenticatorAssuranceLevel());assertStaff();
  if(level.currentLevel!=='aal2'){
   clearRotation();
   $('staff-status').textContent='Confirme a autenticação em duas etapas para ver denúncias.';
   const list=error(await api.auth.mfa.listFactors());assertStaff();
   const enrolled=list.totp?.find(x=>x.status==='verified')?.id??null;
   const pending=!!factor&&!$('mfa-setup').hidden&&list.all?.some(x=>x.id===factor&&x.factor_type==='totp'&&x.status==='unverified');
   factor=enrolled||(pending?factor:null);
   if(!pending||enrolled){visible('mfa-setup',false);$('mfa-qr').removeAttribute('src');$('mfa-secret').textContent='';}
   visible('mfa-enroll',!factor);visible('mfa-verify',!!factor);return;
  }
  visible('mfa-rotation',true);
  visible('mfa-enroll',false);visible('mfa-verify',false);visible('mfa-setup',false);$('mfa-qr').removeAttribute('src');$('mfa-secret').textContent='';
  const rows=error(await api.from('babo_reports').select('id,category,details,status,created_at').in('status',['pending','reviewing']).order('created_at',{ascending:false}).limit(40));assertStaff();
  $('staff-status').textContent=rows.length?rows.length+' denúncia(s) em aberto.':'Nenhuma denúncia em aberto.';
  $('staff-reports').replaceChildren();
  for(const row of rows){
   const el=document.createElement('article'), h=document.createElement('h3'), detail=document.createElement('p'), form=document.createElement('form'), label=document.createElement('label'), select=document.createElement('select'), why=document.createElement('label'), textarea=document.createElement('textarea'), button=document.createElement('button');
   el.className='post-item';h.textContent=(strings[row.category]||'Denúncia')+' · '+(strings[row.status]||'Em análise');detail.textContent=row.details;
   label.textContent='Decisão';why.textContent='Justificativa';textarea.required=true;textarea.minLength=5;textarea.maxLength=1000;why.append(textarea);
   for(const s of ['reviewing','resolved','dismissed'].filter(s=>s!==row.status)){const option=document.createElement('option');option.value=s;option.textContent=strings[s];select.append(option);}
   label.append(select);button.textContent='Registrar decisão';form.append(label,why,button);
   form.addEventListener('submit',async e=>{e.preventDefault();button.disabled=true;const t=epoch;try{assertExtent(t);error(await api.rpc('babo_decide_report',{p_report:row.id,p_status:select.value,p_reason:textarea.value.trim()}));assertExtent(t);await loadStaff(t);}catch{if(t===epoch)$('staff-status').textContent='A decisão não foi registrada.';}finally{button.disabled=false;}});
   el.append(h,detail,form);$('staff-reports').append(el);
  }
 }catch{if(run===epoch&&revision===staffRevision){clearRotation();if(!$('staff-panel').hidden)$('staff-status').textContent='Não foi possível consultar a moderação.';}}
}
// Never retire a verified factor until a new factor was verified with a real code.
async function rotationFactors(t){
 assertExtent(t);
 const level=error(await api.auth.mfa.getAuthenticatorAssuranceLevel());assertExtent(t);
 if(level.currentLevel!=='aal2'||level.nextLevel==='aal1')throw new Error('MFA required');
 return error(await api.auth.mfa.listFactors()).totp?.filter(f=>f.status==='verified')||[];
}
async function startRotation(t){
 const old=await rotationFactors(t);assertExtent(t);
 if(old.length!==1||rotation)throw new Error('Choose a single verified authenticator before rotation');
 const enrolled=error(await api.auth.mfa.enroll({factorType:'totp',friendlyName:'69 BABO '+new Date().toISOString()}));assertExtent(t);
 if(enrolled.id===old[0].id)throw new Error('Invalid new factor');
 rotation={old:old[0].id,newId:enrolled.id};return enrolled;
}
async function finishRotation(t,code){
 assertExtent(t);
 const item=rotation;
 if(!item||!/^\d{6}$/.test(code))throw new Error('Invalid code');
 // Verify only the new factor, never a code for the old one.
 error(await api.auth.mfa.challengeAndVerify({factorId:item.newId,code}));assertExtent(t);
 const verified=await rotationFactors(t);assertExtent(t);
 if(!verified.some(f=>f.id===item.newId)||item.newId===item.old)throw new Error('Replacement not verified');
 if(verified.some(f=>f.id===item.old)){
  // Only the specific previous factor is removed; the replacement stays verified.
  error(await api.auth.mfa.unenroll({factorId:item.old}));assertExtent(t);
 }
 rotation=null;
}
if(!api){appStatus(window.BaboBetaRecoveryRedirecting?'Abrindo recuperação de senha…':window.BaboBetaEmailRedirecting?'Verificando retorno do e-mail…':'Não foi possível carregar o acesso ao beta. Atualize a página.');}
else{
 configureSessionNavigation();
 mountEmailLink();
 register('sign-in',async form=>{appStatus('Entrando…');error(await api.auth.signInWithPassword({email:text(form,'email'),password:field(form,'password').value}));form.reset();await session(true);});
 // Allow a previously invited user to request a new confirmation without entering a password.
 const resend=document.createElement('button');
 resend.type='button';resend.className='secondary';resend.textContent='Reenviar confirmação de e-mail';
 $('sign-in').append(resend);
 let resendAvailableAt=0;
 resend.addEventListener('click',async()=>{
  const email=$('login-email');
  if(!email.reportValidity())return;
  if(resend.disabled||Date.now()<resendAvailableAt)return;
  resend.disabled=true;resendAvailableAt=Date.now()+60000;
  appStatus('Solicitando novo e-mail de confirmação…');
  try{
   const result=await api.auth.resend({type:'signup',email:email.value.trim(),options:{emailRedirectTo:location.origin+'/'}});
   if(result.error)throw result.error;
   appStatus('Se o endereço estiver autorizado e houver confirmação pendente, verifique sua caixa de entrada e o spam.');
  }catch{appStatus('Não foi possível concluir o reenvio agora. Confira o e-mail e tente novamente mais tarde.');}
  finally{setTimeout(()=>{resend.disabled=false;},Math.max(0,resendAvailableAt-Date.now()));}
 });
 register('sign-up',async form=>{
  if(!field(form,'age').checked||!field(form,'terms').checked)return;
  appStatus('Verificando convite…');
  error(await api.auth.signUp({email:text(form,'email'),password:field(form,'password').value,options:{emailRedirectTo:location.origin+'/',data:{beta_age_confirmed:true,beta_terms_version:'1'}}}));
  form.reset();appStatus('Confira seu e-mail para confirmar o cadastro. O beta só é liberado para e-mails convidados.');
 });
 $('sign-out').addEventListener('click',logoutBeta);
 register('profile-form',async form=>{if(!account)return;const run=epoch, display_name=text(form,'display_name'),username=text(form,'username'),bio=text(form,'bio');if(!display_name||!/^[a-z0-9_]{3,24}$/.test(username)){tell(form,'Confira o nome fictício e o usuário.');return;}error(await api.from('profiles').upsert({user_id:account.id,display_name,username,bio},{onConflict:'user_id'}));assertExtent(run);showSessionAccount(username,true);tell(form,'Perfil salvo.');});
 register('post-form',async form=>{
  if(!account)return;
  const uid=account.id,run=epoch,file=field(form,'file').files[0],title=text(form,'title'),description=text(form,'description');
  if(!file||!title||!signed.includes(file.type)){tell(form,'Escolha um arquivo fictício permitido e preencha o título.');return;}
  const video=file.type.startsWith('video/');
  if(file.size<1||file.size>(video?50:15)*1024*1024){tell(form,'Arquivo fora do limite de tamanho.');return;}
  const bucket=video?'post-videos':'post-images', name=uid+'/'+crypto.randomUUID()+'.'+ext[file.type];
  tell(form,'Enviando arquivo de teste…');
  error(await api.storage.from(bucket).upload(name,file,{contentType:file.type,upsert:false}));
  try{assertExtent(run);error(await api.from('creator_posts').insert({creator_id:uid,title,description,media_bucket:bucket,media_path:name,media_type:video?'video':'image',price_coins:0,status:'private'}));}
  catch(e){if(run===epoch)await api.storage.from(bucket).remove([name]);throw e;}
  assertExtent(run);form.reset();tell(form,'Publicação salva como privada.');await loadPosts(run);
 });
 register('report-form',async form=>{
  if(!account)return;
  const uid=account.id,run=epoch,username=text(form,'username'),category=text(form,'category'),details=text(form,'details');
  if(!/^[a-z0-9_]{3,24}$/.test(username)||details.length<5||!['harassment','spam','unsafe_content','impersonation','underage','other'].includes(category)){tell(form,'Confira o usuário, motivo e detalhes fictícios.');return;}
  const profile=error(await api.from('profiles').select('user_id').eq('username',username).maybeSingle());assertExtent(run);
  if(!profile||profile.user_id===uid){tell(form,'Escolha outro perfil ativo deste beta.');return;}
  error(await api.from('babo_reports').insert({target_id:profile.user_id,category,details}));assertExtent(run);form.reset();tell(form,'Denúncia registrada para análise.');
 });
 register('block-form',async form=>{
  if(!account)return;
  const run=epoch,username=text(form,'username');
  if(!/^[a-z0-9_]{3,24}$/.test(username)){tell(form,'Confira o usuário fictício.');return;}
  const existing=error(await api.rpc('beta_own_block_for',{p_username:username}));assertExtent(run);
  if(existing){
   error(await api.from('babo_blocks').delete().eq('blocker_id',account.id).eq('blocked_id',existing));assertExtent(run);
   tell(form,'Bloqueio removido.');await betaChat?.refresh(account.id);return;
  }
  const profile=error(await api.from('profiles').select('user_id').eq('username',username).maybeSingle());assertExtent(run);
  if(!profile||profile.user_id===account.id){tell(form,'Escolha outro perfil ativo deste beta.');return;}
  error(await api.from('babo_blocks').insert({blocked_id:profile.user_id}));assertExtent(run);
  tell(form,'Bloqueio registrado.');await betaChat?.refresh(account.id);
 });
 register('mfa-rotate-start',async form=>{
  const t=epoch;const data=await startRotation(t);assertExtent(t);
  if(data.totp.qr_code.startsWith('data:image/svg+xml'))$('mfa-rotation-qr').src=data.totp.qr_code;
  $('mfa-rotation-secret').textContent=data.totp.secret;visible('mfa-rotation-setup',true);
  $('mfa-rotation-status').textContent='Adicione a nova chave somente ao seu autenticador. Não compartilhe a chave ou QR.';
 });
 register('mfa-rotate-finish',async form=>{
  const t=epoch,code=text(form,'code');
  try{await finishRotation(t,code);assertExtent(t);clearRotation();await loadStaff(t);$('mfa-rotation-status').textContent='Nova chave verificada. Chave anterior removida.';}
  catch{if(t===epoch)$('mfa-rotation-status').textContent='Não foi possível concluir. A chave anterior só é removida após a nova ser verificada. Confira o código ou tente novamente.';}
 });
 register('mfa-enroll',async form=>{
  const t=epoch;const data=error(await api.auth.mfa.enroll({factorType:'totp',friendlyName:'69 BABO Beta'}));assertExtent(t);factor=data.id;
  if(data.totp.qr_code.startsWith('data:image/svg+xml'))$('mfa-qr').src=data.totp.qr_code;
  $('mfa-secret').textContent=data.totp.secret;visible('mfa-setup',true);visible('mfa-enroll',false);visible('mfa-verify',true);
 });
 register('mfa-verify',async form=>{
  const t=epoch,code=text(form,'code');if(!factor||!/^[0-9]{6}$/.test(code))return;
  error(await api.auth.mfa.challengeAndVerify({factorId:factor,code}));assertExtent(t);
  form.reset();await loadStaff(t);
 });
 api.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){clearMember();visible('auth-panel',true);}else if(event==='INITIAL_SESSION'||event==='SIGNED_IN'||event==='TOKEN_REFRESHED'||event==='USER_UPDATED')setTimeout(()=>session(),0);});
 session(true);
}
