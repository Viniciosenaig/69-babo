// Official text chat. Demo content is never loaded by this module.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const normalizeSearch=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const brasiliaTime=new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'});
const fail=()=>new Error('Chat privado indisponível. Confira a sessão e a liberação.');
function unwrap(response){if(response?.error)throw fail();return response?.data;}
export function createOfficialChatClient(client){
 let epoch=0;
 const invalidate=()=>{epoch++;};
 const same=version=>{if(version!==epoch)throw fail();};
 async function authorized(){
  const version=epoch,user=unwrap(await client.auth.getUser())?.user;same(version);
  if(!user?.id||user.is_anonymous===true||!user.email_confirmed_at)throw fail();
  if(unwrap(await client.rpc('babo_official_chat_ready'))!==true)throw fail();
  same(version);return {version,uid:user.id};
 }
 async function run(action){const ctx=await authorized();const result=await action(ctx);same(ctx.version);return result;}
 async function rpc(name,args,ctx){same(ctx.version);return unwrap(await client.rpc(name,args));}
 const threadId=value=>{if(!uuid.test(String(value)))throw fail();return String(value);};
 return {
  invalidate,
  async ready(){try{await authorized();return true;}catch{return false;}},
  directory(query=''){return run(async ctx=>{const q=String(query).trim().replace(/^@/,'').slice(0,40);const rows=await rpc('babo_official_chat_directory',{p_search:q},ctx)||[];return rows.filter(p=>p.user_id!==ctx.uid&&uuid.test(p.user_id));});},
  discoverable(){return run(ctx=>rpc('babo_official_chat_discoverable',{},ctx));},
  setDiscoverable(value){return run(ctx=>{if(typeof value!=='boolean')throw fail();return rpc('babo_official_chat_set_discoverable',{p_enabled:value},ctx);});},
  requestPeer(id){return run(ctx=>{const peer=threadId(id);if(peer===ctx.uid)throw fail();return rpc('babo_official_chat_request',{p_peer:peer},ctx);});},
  threads(){return run(async ctx=>{
    const rows=unwrap(await client.from('babo_chat_threads').select('id,requester_id,recipient_id,state,created_at,accepted_at').order('created_at',{ascending:false}).limit(100))||[];same(ctx.version);
    const own=rows.filter(r=>r.requester_id===ctx.uid||r.recipient_id===ctx.uid);
    const ids=[...new Set(own.map(t=>t.requester_id===ctx.uid?t.recipient_id:t.requester_id))];
    const profiles=ids.length?unwrap(await client.from('profiles').select('user_id,username,display_name').in('user_id',ids))||[]:[];
    same(ctx.version);
    return own.map(t=>{const peer=t.requester_id===ctx.uid?t.recipient_id:t.requester_id,p=profiles.find(x=>x.user_id===peer);return {...t,peer,name:p?.display_name||p?.username||'Perfil indisponível',handle:p?.username||'',incoming:t.recipient_id===ctx.uid};});
  });},
  messages(id){return run(async ctx=>{const rows=unwrap(await client.from('babo_chat_texts').select('id,sender_id,body,reply_to,created_at').eq('thread_id',threadId(id)).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100))||[];return rows.reverse().map(m=>({...m,mine:m.sender_id===ctx.uid}));});},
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
export function mountOfficialChat(doc,client){
 const api=createOfficialChatClient(client),$=id=>doc.getElementById(id);
 let threads=[],directory=[],selected=null,reply=null,renderedThread=null,revision=0,busy=false,refreshQueued=false;
 const status=text=>$('officialStatus').textContent=text;
 const make=(tag,cls,text)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
 const labels={pending:'Solicitação pendente',accepted:'Conversa aceita',declined:'Solicitação recusada',closed:'Conversa encerrada'};
 function clearReply(){reply=null;$('replyBar').hidden=true;$('replyText').textContent='';}
 function clearThread(){
  selected=renderedThread=null;clearReply();$('messages').replaceChildren();$('message').value='';$('compose').hidden=true;$('requestActions').hidden=true;$('closeThread').hidden=true;
  $('thread').hidden=true;$('threadEmpty').hidden=false;$('chatShell').classList.remove('thread-open');$('peerName').textContent='';$('peerHandle').textContent='';$('peerAvatar').textContent='';$('threadNotice').textContent='';
 }
 function selectThread(id){if(selected!==id){clearThread();selected=id;}}
 function clear(){threads=[];directory=[];$('directoryList').replaceChildren();$('discoverable').checked=false;clearThread();$('conversationList').replaceChildren();$('officialControls').hidden=true;$('username').value='';$('search').value='';}
 function lock(){revision++;api.invalidate();clear();status('Chat privado indisponível para esta conta. Requer liberação e verificação de maioridade.');}
 function renderList(){
  const q=normalizeSearch($('search').value).replace(/^@/,'');const rows=threads.filter(t=>normalizeSearch(t.name+' '+t.handle).includes(q));
  $('conversationList').replaceChildren(...rows.map(t=>{const b=make('button','conversation-row');b.type='button';const av=make('span','avatar',(t.name[0]||'?').toUpperCase()),info=make('span','contact-info');info.append(make('strong','',t.name),make('small','',(t.handle?'@'+t.handle+' · ':'')+(labels[t.state]||'Conversa')));b.append(av,info);b.addEventListener('click',()=>perform(async version=>{selectThread(t.id);await renderThread(version);}));return b;}));
  $('emptyList').hidden=rows.length>0;
  const peers=new Set(threads.map(t=>t.peer));const profiles=directory.filter(p=>!peers.has(p.user_id)&&normalizeSearch(String(p.display_name||'')+' '+p.username).includes(q));
  $('directoryList').replaceChildren(...profiles.map(p=>{const name=p.display_name||p.username,b=make('button','conversation-row');b.type='button';const av=make('span','avatar',(name[0]||'?').toUpperCase()),info=make('span','contact-info');info.append(make('strong','',name),make('small','','@'+p.username),make('span','contact-meta','Solicitar conversa'));b.append(av,info);b.addEventListener('click',()=>perform(async v=>{if(!window.confirm('Solicitar conversa com @'+p.username+'?'))return;const id=await api.requestPeer(p.user_id);if(v!==revision)return;selectThread(id);await refresh(v);}));return b;}));$('emptyDirectory').hidden=profiles.length>0;
 }
 async function renderThread(version,followLatest=false){
  const t=threads.find(x=>x.id===selected);if(!t){clearThread();return;}
  const history=$('messages'),sameThread=renderedThread===t.id;
  const scrollTop=Number(history.scrollTop)||0,nearBottom=!sameThread||history.scrollHeight-history.clientHeight-scrollTop<=64;
  const canReply=t.state==='accepted'&&!!t.accepted_at;
  if(!canReply){clearReply();$('message').value='';}
  $('peerName').textContent=t.name;$('peerHandle').textContent=t.handle?'@'+t.handle:'';
  $('peerAvatar').textContent=(t.name[0]||'?').toUpperCase();$('threadNotice').textContent=labels[t.state]||'Conversa';
  $('requestActions').hidden=!(t.state==='pending'&&t.incoming);$('compose').hidden=!canReply;$('closeThread').hidden=!['pending','accepted'].includes(t.state);$('replyBar').hidden=!reply;
  $('thread').hidden=false;$('threadEmpty').hidden=true;$('chatShell').classList.add('thread-open');
  history.replaceChildren();renderedThread=null;if(!t.accepted_at)return;
  let rows;
  try{rows=await api.messages(t.id);}catch(error){if(version===revision&&selected===t.id)clearThread();throw error;}
  if(version!==revision||selected!==t.id)return;
  const byId=new Map(rows.map(m=>[m.id,m]));
  if(reply&&!byId.has(reply))clearReply();
  for(const m of rows){
   const a=make('article','message-item'+(m.mine?' mine':'')),b=make('div','message-bubble'),meta=make('div','message-meta');
   a.setAttribute('aria-label',m.mine?'Mensagem enviada por você':'Mensagem de '+t.name);
   const stamp=typeof m.created_at==='string'?Date.parse(m.created_at):NaN;
   if(Number.isFinite(stamp)){const time=make('time','',brasiliaTime.format(stamp)+' · Brasília');time.setAttribute('datetime',new Date(stamp).toISOString());meta.append(time);}
   if(m.reply_to){const prior=byId.get(m.reply_to);b.append(make('div','quoted',prior?.body||'Mensagem anterior'));}
   b.append(doc.createTextNode(m.body));
   if(canReply){const btn=make('button','reply-action','Responder');btn.type='button';btn.addEventListener('click',()=>{if(version!==revision||selected!==t.id||renderedThread!==t.id)return;reply=m.id;$('replyText').textContent=m.body;$('replyBar').hidden=false;$('message').focus();});meta.append(btn);}
   a.append(b,meta);history.append(a);
  }
  renderedThread=t.id;history.scrollTop=followLatest||nearBottom?history.scrollHeight:Math.max(0,scrollTop);
 }
 async function refresh(version,followLatest=false){
  if(!await api.ready()){if(version===revision)lock();return;}
  let list,available,optedIn;
  try{
   list=await api.threads();if(version!==revision)return;
   if(selected&&!list.some(t=>t.id===selected))clearThread();
   available=await api.directory($('search').value);optedIn=await api.discoverable();
  }catch(error){if(version===revision)clearThread();throw error;}
  if(version!==revision)return;threads=list;directory=available;$('discoverable').checked=optedIn===true;$('officialControls').hidden=false;status('Mensagens privadas · escolha com quem conversar.');renderList();
  if(selected)await renderThread(version,followLatest);
 }
 async function perform(action){if(busy)return;busy=true;const version=revision;try{await action(version);}catch(e){if(version===revision){if(!await api.ready()){if(version===revision)lock();}else if(version===revision)status(e.message||'Não foi possível concluir.');}}finally{busy=false;if(refreshQueued){refreshQueued=false;setTimeout(()=>perform(refresh),0);}}}
 function queueRefresh(){if(busy){refreshQueued=true;return;}setTimeout(()=>perform(refresh),0);}
 $('refreshChat').addEventListener('click',()=>perform(refresh));$('searchProfiles').addEventListener('click',()=>perform(refresh));$('search').addEventListener('input',renderList);
 $('discoverable').addEventListener('change',()=>{const value=$('discoverable').checked;perform(async v=>{try{await api.setDiscoverable(value);if(v===revision)await refresh(v);}catch(e){if(v===revision)$('discoverable').checked=!value;throw e;}});});
 $('contactForm').addEventListener('submit',e=>{e.preventDefault();perform(async v=>{const id=await api.request($('username').value);if(v!==revision)return;$('username').value='';selectThread(id);await refresh(v);});});
 for(const [id,accept] of [['acceptRequest',true],['declineRequest',false]])$(id).addEventListener('click',()=>perform(async v=>{await api.decide(selected,accept);if(v===revision)await refresh(v);}));
 $('closeThread').addEventListener('click',()=>{if(window.confirm('Encerrar esta conversa? Novas mensagens não serão permitidas.'))perform(async v=>{await api.close(selected);if(v===revision){clearReply();$('message').value='';await refresh(v);}});});
 $('compose').addEventListener('submit',e=>{e.preventDefault();perform(async v=>{await api.send(selected,$('message').value,reply);if(v===revision){clearReply();$('message').value='';await refresh(v,true);}});});
 $('cancelReply').addEventListener('click',clearReply);
 $('back').addEventListener('click',()=>{revision++;clearThread();});
 client.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'||event==='USER_UPDATED'){lock();queueRefresh();}});
 window.addEventListener('pagehide',lock);window.addEventListener('pageshow',e=>{if(e.persisted)queueRefresh();});
 clear();perform(refresh);
}
if(typeof document!=='undefined'){
 if(window.supabase){const client=window.supabase.createClient('https://kbaesuwpsrbnijtfepfz.supabase.co','sb_publishable_qE0EpgPySkLK1x2HZf-VDQ_CMbBcUcQ');mountOfficialChat(document,client);}
 else document.getElementById('officialStatus').textContent='Serviço indisponível. Atualize a página.';
}
