// Official text chat. Demo content is never loaded by this module.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function parseChatTarget(search){
 const name=new URLSearchParams(search).get('u');
 return /^[a-z0-9_]{3,24}$/i.test(name||'')?name.toLowerCase():null;
}
export function selectPeerThread(rows,peer){
 const matches=rows.filter(t=>t.peer===peer);
 return matches.find(t=>['accepted','pending'].includes(t.state))||matches[0]||null;
}
const fail=()=>new Error('Chat privado indisponível. Confira a sessão e a liberação.');
function unwrap(response){if(response?.error)throw fail();return response?.data;}
export function createOfficialChatClient(client){
 let epoch=0,accountId=null;
 const invalidate=()=>{epoch++;accountId=null;};
 const same=version=>{if(version!==epoch)throw fail();};
 async function authorized(){
  const version=epoch,user=unwrap(await client.auth.getUser())?.user;same(version);
  if(!user?.id||!uuid.test(user.id)||user.is_anonymous===true||!user.email_confirmed_at||accountId!==null&&accountId!==user.id)throw fail();
  if(unwrap(await client.rpc('babo_official_chat_ready'))!==true)throw fail();
  same(version);if(accountId!==null&&accountId!==user.id)throw fail();accountId=user.id;return {version,uid:user.id};
 }
 async function run(action){const ctx=await authorized();const result=await action(ctx);same(ctx.version);return result;}
 async function rpc(name,args,ctx){same(ctx.version);return unwrap(await client.rpc(name,args));}
 const threadId=value=>{if(!uuid.test(String(value)))throw fail();return String(value);};
 const directoryFor=async(query,ctx)=>{const q=String(query).trim().replace(/^@/,'').slice(0,40);const rows=await rpc('babo_official_chat_directory',{p_search:q},ctx)||[];return rows.filter(p=>p.user_id!==ctx.uid&&uuid.test(p.user_id));};
 async function threadsFor(ctx,peer=null){
   let query=client.from('babo_chat_threads').select('id,requester_id,recipient_id,state,created_at,accepted_at');
   if(peer!==null){const id=threadId(peer);if(id===ctx.uid)throw fail();query=query.or('and(requester_id.eq.'+ctx.uid+',recipient_id.eq.'+id+'),and(requester_id.eq.'+id+',recipient_id.eq.'+ctx.uid+')');}
   const rows=unwrap(await query.order('created_at',{ascending:false}).limit(100))||[];same(ctx.version);
   const own=rows.filter(r=>uuid.test(r.id)&&uuid.test(r.requester_id)&&uuid.test(r.recipient_id)&&r.requester_id!==r.recipient_id&&(r.requester_id===ctx.uid||r.recipient_id===ctx.uid)&&['pending','accepted','declined','closed'].includes(r.state));
   const ids=[...new Set(own.map(t=>t.requester_id===ctx.uid?t.recipient_id:t.requester_id))];
   const profiles=ids.length?unwrap(await client.from('profiles').select('user_id,username,display_name').in('user_id',ids))||[]:[];
   same(ctx.version);
   return own.map(t=>{const peer=t.requester_id===ctx.uid?t.recipient_id:t.requester_id,p=profiles.find(x=>x.user_id===peer);return {...t,peer,name:p?.display_name||p?.username||'Perfil indisponível',handle:p?.username||'',incoming:t.recipient_id===ctx.uid};});
 }
 return {
  invalidate,
  async ready(){try{await authorized();return true;}catch{return false;}},
  directory(query=''){return run(ctx=>directoryFor(query,ctx));},
  discoverable(){return run(ctx=>rpc('babo_official_chat_discoverable',{},ctx));},
  setDiscoverable(value){return run(ctx=>{if(typeof value!=='boolean')throw fail();return rpc('babo_official_chat_set_discoverable',{p_enabled:value},ctx);});},
  requestPeer(id){return run(ctx=>{const peer=threadId(id);if(peer===ctx.uid)throw fail();return rpc('babo_official_chat_request',{p_peer:peer},ctx);});},
  lookupPeer(name){return run(async ctx=>{
   if(!/^[a-z0-9_]{3,24}$/.test(name))throw fail();
   const profile=unwrap(await client.from('profiles').select('user_id,username,display_name').eq('username',name).maybeSingle());same(ctx.version);
   if(!profile?.user_id||profile.user_id===ctx.uid||!uuid.test(profile.user_id)||profile.username!==name)throw Error('Perfil indisponível.');
   return profile;
  });},
  threads(peer=null){return run(ctx=>threadsFor(ctx,peer));},
  snapshot(query=''){return run(async ctx=>{
    // A single account-scoped readiness check for the inbox; RLS still guards every read.
    const [threads,directory,discoverable]=await Promise.all([threadsFor(ctx),directoryFor(query,ctx),rpc('babo_official_chat_discoverable',{},ctx)]);
    return {threads,directory,discoverable,uid:ctx.uid};
  });},
  messages(id,peer){return run(async ctx=>{const thread=threadId(id),other=threadId(peer);if(other===ctx.uid)throw fail();const rows=unwrap(await client.from('babo_chat_texts').select('id,thread_id,sender_id,body,reply_to,created_at').eq('thread_id',thread).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100))||[];if(rows.some(m=>m.thread_id!==thread||!uuid.test(m.id)||![ctx.uid,other].includes(m.sender_id)))throw fail();return [...rows].reverse().map(m=>({...m,mine:m.sender_id===ctx.uid}));});},
  request(username){return run(async ctx=>{
    const name=String(username??'').trim().replace(/^@/,'').toLowerCase();
    if(!/^[a-z0-9_]{3,24}$/.test(name))throw Error('Informe um nome de usuário válido.');
    const profile=unwrap(await client.from('profiles').select('user_id').eq('username',name).maybeSingle());same(ctx.version);
    if(!profile?.user_id||profile.user_id===ctx.uid)throw Error('Perfil indisponível.');
    return rpc('babo_official_chat_request',{p_peer:threadId(profile.user_id)},ctx);
  });},
  decide(id,accept){return run(ctx=>{if(typeof accept!=='boolean')throw fail();return rpc('babo_official_chat_decide',{p_thread:threadId(id),p_accept:accept},ctx);});},
  send(id,body,reply=null){return run(ctx=>{
    const clean=String(body??'').trim();if(!clean||clean.length>2000)throw Error('Mensagem deve ter de 1 a 2.000 caracteres.');
    return rpc('babo_official_chat_send',{p_thread:threadId(id),p_body:clean,p_reply:reply===null?null:threadId(reply)},ctx);
  });},
  close(id){return run(ctx=>rpc('babo_official_chat_close',{p_thread:threadId(id)},ctx));}
 };
}
export function mountOfficialChat(doc,client,host=window){
 const api=createOfficialChatClient(client),$=id=>doc.getElementById(id);
 let threads=[],directory=[],selected=null,reply=null,revision=0,busy=false,refreshQueued=false,scheduled=false,enabled=false,suspended=false,signedOut=false,activeUid=null,lastRendered=null;
 let directTarget=parseChatTarget(host.location?.search),directProfile=null;
 const leaveDirect=()=>{directTarget=null;directProfile=null;$('directRequest').hidden=true;};
 const visible=()=>!doc.hidden&&!suspended&&!signedOut;
 const status=text=>$('officialStatus').textContent=text;
 const feedback=text=>{status(text);$('threadFeedback').textContent=text;$('threadFeedback').hidden=!selected&&!directProfile;};
 const make=(tag,cls,text)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
 const labels={pending:'Solicitação pendente',accepted:'Conversa aceita',declined:'Solicitação recusada',closed:'Conversa encerrada'};
 const valid=version=>version===revision&&visible();
 function clearReply(){reply=null;$('replyBar').hidden=true;$('replyText').textContent='';}
 function clearThread(){
  selected=null;directProfile=null;$('directRequest').hidden=true;lastRendered=null;clearReply();$('messages').replaceChildren();$('message').value='';
  $('thread').hidden=true;$('threadEmpty').hidden=false;$('chatShell').classList.remove('thread-open');
  $('compose').hidden=true;$('requestActions').hidden=true;$('closeThread').hidden=true;
  $('peerName').textContent='';$('peerHandle').textContent='';$('peerAvatar').textContent='';$('threadNotice').textContent='';
  $('threadFeedback').hidden=true;$('threadFeedback').textContent='';
  if($('mediaMenu').open)$('mediaMenu').close();
 }
 function clear(){
  threads=[];directory=[];activeUid=null;enabled=false;$('directoryList').replaceChildren();$('discoverable').checked=false;
  $('conversationList').replaceChildren();$('officialControls').hidden=true;$('username').value='';$('search').value='';clearThread();
 }
 function lock(message='Chat privado indisponível para esta conta. Requer liberação e verificação de maioridade.'){
  revision++;refreshQueued=false;api.invalidate();clear();status(message);
 }
 function renderList(){
  const q=$('search').value.trim().replace(/^@/,'').toLowerCase();const rows=threads.filter(t=>(t.name+' '+t.handle).toLowerCase().includes(q));
  $('conversationList').replaceChildren(...rows.map(t=>{
   const b=make('button','conversation-row');b.type='button';if(t.id===selected)b.setAttribute('aria-current','true');
   const av=make('span','avatar',(t.name[0]||'?').toUpperCase()),info=make('span','contact-info');info.append(make('strong','',t.name),make('small','',labels[t.state]||'Conversa'));b.append(av,info);
   b.addEventListener('click',()=>perform(async version=>{if(!threads.some(row=>row.id===t.id))return;leaveDirect();openThread(t.id);renderList();await renderThread(version);}));return b;
  }));
  $('emptyList').hidden=rows.length>0;
  const peers=new Set(threads.map(t=>t.peer));const profiles=directory.filter(p=>!peers.has(p.user_id)&&(String(p.display_name||'')+' '+p.username).toLowerCase().includes(q));
  $('directoryList').replaceChildren(...profiles.map(p=>{
   const name=p.display_name||p.username,b=make('button','conversation-row');b.type='button';
   const av=make('span','avatar',(name[0]||'?').toUpperCase()),info=make('span','contact-info');info.append(make('strong','',name),make('small','','@'+p.username),make('span','contact-meta','Solicitar conversa'));b.append(av,info);
   b.addEventListener('click',()=>perform(async v=>{if(!directory.some(row=>row.user_id===p.user_id)||!host.confirm('Solicitar conversa com @'+p.username+'?'))return;leaveDirect();const id=await api.requestPeer(p.user_id);if(!valid(v))return;openThread(id);await refresh(v);}));return b;
  }));$('emptyDirectory').hidden=profiles.length>0;
 }
 function openThread(id){
  if(selected!==id){clearThread();selected=id;lastRendered=null;}
 }
 function showThread(t){
  $('directRequest').hidden=true;directProfile=null;
  $('peerName').textContent=t.name;$('peerHandle').textContent=t.handle?'@'+t.handle:'';
  $('peerAvatar').textContent=(t.name[0]||'?').toUpperCase();$('threadNotice').textContent=labels[t.state]||'Conversa';
  $('requestActions').hidden=!(t.state==='pending'&&t.incoming);$('compose').hidden=t.state!=='accepted';$('closeThread').hidden=!['pending','accepted'].includes(t.state);
  if(t.state!=='accepted'){$('message').value='';clearReply();if($('mediaMenu').open)$('mediaMenu').close();}
  $('replyBar').hidden=!reply;$('thread').hidden=false;$('threadEmpty').hidden=true;$('chatShell').classList.add('thread-open');
 }
 async function renderThread(version){
  const t=threads.find(x=>x.id===selected);
  if(!t){clearThread();status('Conversa indisponível. Escolha outro perfil.');return;}
  // Keep consent controls disabled until a fresh server read has succeeded.
  const id=t.id,prior=lastRendered;
  if(!prior||prior.id!==id)$('compose').hidden=true;
  let rows=[];
  if(t.accepted_at)rows=await api.messages(id,t.peer);
  if(!valid(version)||selected!==id)return;
  showThread(t);
  const signature=JSON.stringify([t.state,rows]);
  if(prior?.id===id&&prior.signature===signature)return;
  const panel=$('messages'),atBottom=!prior||prior.id!==id||panel.scrollHeight-panel.scrollTop-panel.clientHeight<50,oldTop=panel.scrollTop;
  const byId=new Map(rows.map(m=>[m.id,m]));
  if(reply&&!byId.has(reply))clearReply();
  const elements=rows.map(m=>{
   const a=make('article','message-item'+(m.mine?' mine':'')),b=make('div','message-bubble'),meta=make('div','message-meta',new Date(m.created_at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}));
   if(m.reply_to){const p=byId.get(m.reply_to);b.append(make('div','quoted',p?.body||'Mensagem anterior'));}
   b.append(doc.createTextNode(m.body));
   if(t.state==='accepted'){const btn=make('button','reply-action','Responder');btn.type='button';btn.addEventListener('click',()=>{if(!enabled||!visible()||selected!==id||!threads.some(row=>row.id===id&&row.state==='accepted'))return;reply=m.id;$('replyText').textContent=m.body.slice(0,200);$('replyBar').hidden=false;$('message').focus();});meta.append(btn);}
   a.append(b,meta);return a;
  });
  panel.replaceChildren(...elements);panel.scrollTop=atBottom?panel.scrollHeight:oldTop;
  lastRendered={id,signature};
 }
 function showDirectProfile(p){
  clearThread();directProfile=p;
  const name=p.display_name||p.username;
  $('peerName').textContent=name;$('peerHandle').textContent='@'+p.username;$('peerAvatar').textContent=(name[0]||'?').toUpperCase();
  $('threadNotice').textContent='Nova conversa';$('directRequest').hidden=false;
  $('thread').hidden=false;$('threadEmpty').hidden=true;$('chatShell').classList.add('thread-open');
 }
 async function openDirect(version){
  const p=await api.lookupPeer(directTarget);if(!valid(version))return;
  const rows=await api.threads(p.user_id);if(!valid(version))return;
  const found=selectPeerThread(rows,p.user_id);
  if(found){
   threads=threads.filter(t=>t.id!==found.id);threads.unshift(found);
   openThread(found.id);renderList();await renderThread(version);
  }else showDirectProfile(p);
 }
 async function refresh(version){
  if(!valid(version))return false;
  try{
   const data=await api.snapshot($('search').value);
   if(!valid(version))return false;
   if(activeUid!==null&&activeUid!==data.uid){lock();return false;}
   activeUid=data.uid;threads=data.threads;directory=data.directory;$('discoverable').checked=data.discoverable===true;
   enabled=true;$('officialControls').hidden=false;status('Mensagens privadas · escolha com quem conversar.');renderList();
   if(directTarget)await openDirect(version);else if(selected)await renderThread(version);
   if(valid(version)){$('threadFeedback').textContent='';$('threadFeedback').hidden=true;}
   return valid(version)&&enabled;
  }catch{
   if(valid(version))lock();return false;
  }
 }
 function queueRefresh(){
  if(!visible())return;
  refreshQueued=true;
  if(busy||scheduled)return;
  scheduled=true;
  // Defer network calls out of the auth callback; never await the auth client inside it.
  setTimeout(()=>{scheduled=false;if(!refreshQueued||!visible())return;refreshQueued=false;perform(refresh,true);},0);
 }
 async function perform(action,background=false){
  if(!visible())return;
  if(busy){if(background)queueRefresh();else feedback('Aguarde a sincronização.');return;}
  busy=true;const version=revision;
  try{await action(version);}
  catch(e){
   // Revalidate the selected conversation before leaving private content or controls visible.
   if(valid(version)&&await refresh(version)&&valid(version))feedback(e.message||'Não foi possível concluir.');
  }finally{busy=false;if(refreshQueued)queueRefresh();}
 }
 const selectedThread=()=>threads.find(t=>t.id===selected);
 $('refreshChat').addEventListener('click',queueRefresh);$('refreshThread').addEventListener('click',queueRefresh);$('searchProfiles').addEventListener('click',queueRefresh);$('search').addEventListener('input',renderList);
 $('discoverable').addEventListener('change',()=>{const value=$('discoverable').checked;perform(async v=>{await api.setDiscoverable(value);if(valid(v))await refresh(v);});});
 $('requestDirect').addEventListener('click',()=>perform(async v=>{
  if(!enabled||!directTarget||!directProfile)return;
  const peer=directProfile.user_id,button=$('requestDirect');button.disabled=true;
  try{await api.requestPeer(peer);if(valid(v))await refresh(v);}finally{button.disabled=false;}
 }));
 $('contactForm').addEventListener('submit',e=>{e.preventDefault();perform(async v=>{leaveDirect();const id=await api.request($('username').value);if(!valid(v))return;$('username').value='';openThread(id);await refresh(v);});});
 for(const [id,accept] of [['acceptRequest',true],['declineRequest',false]])$(id).addEventListener('click',()=>perform(async v=>{
  const t=selectedThread();if(!t||t.state!=='pending'||!t.incoming)return;
  await api.decide(t.id,accept);if(valid(v))await refresh(v);
 }));
 $('closeThread').addEventListener('click',()=>{const t=selectedThread();if(t&&['pending','accepted'].includes(t.state)&&host.confirm('Encerrar esta conversa? Novas mensagens não serão permitidas.'))perform(async v=>{await api.close(t.id);if(valid(v)){clearReply();$('message').value='';await refresh(v);}});});
 $('compose').addEventListener('submit',e=>{e.preventDefault();const t=selectedThread();if(!t||t.state!=='accepted'||!enabled)return;
  const body=$('message').value,quoted=reply;
  perform(async v=>{await api.send(t.id,body,quoted);if(valid(v)&&selected===t.id){if($('message').value===body)$('message').value='';if(reply===quoted)clearReply();await refresh(v);}});
 });
 $('cancelReply').addEventListener('click',clearReply);
 $('back').addEventListener('click',()=>{revision++;leaveDirect();clearThread();renderList();});
 client.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'){signedOut=true;leaveDirect();lock();return;}
  if(event==='SIGNED_IN'){signedOut=false;if(activeUid!==session?.user?.id){lock();queueRefresh();}return;}
  if(event==='USER_UPDATED'&&!signedOut){lock();queueRefresh();}
 });
 host.addEventListener('pagehide',()=>{suspended=true;lock();});
 host.addEventListener('pageshow',e=>{if(e.persisted||suspended){suspended=false;queueRefresh();}});
 host.addEventListener('online',queueRefresh);
 doc.addEventListener?.('visibilitychange',()=>{if(doc.hidden)lock('Mensagens protegidas enquanto a tela está em segundo plano.');else queueRefresh();});
 // Poll only an already authorized, visible screen, serializing reads with user actions.
 host.setInterval?.(()=>{if(enabled&&visible()&&!busy)queueRefresh();},20000);
 clear();perform(refresh,true);
}
if(typeof document!=='undefined'){
 if(window.supabase){const client=window.supabase.createClient('https://kbaesuwpsrbnijtfepfz.supabase.co','sb_publishable_qE0EpgPySkLK1x2HZf-VDQ_CMbBcUcQ');mountOfficialChat(document,client);}
 else document.getElementById('officialStatus').textContent='Serviço indisponível. Atualize a página.';
}
