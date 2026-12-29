'use strict';
(function(root){
 function createChat(api, doc){
  const $=id=>doc.getElementById('chat-'+id);
  const show=(id,on)=>{$(id).hidden=!on;};
  const status=s=>{$('status').textContent=s;};
  const data=r=>{if(r.error)throw r.error;return r.data;};
  let uid=null, generation=0, selected=null, reply=null, busy=false, ready=false, contacts=[];
  const filter=$('filter'),filterStatus=$('filter-status');
  const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const messageTime=new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',timeZone:'America/Sao_Paulo'});
  function filterContacts(){
   const q=normalize(filter?.value).replace(/^@/,'');
   let visible=0;
   for(const contact of contacts){contact.button.hidden=!!q&&!contact.search.includes(q);if(!contact.button.hidden)visible++;}
   if(filterStatus){filterStatus.hidden=!q;filterStatus.textContent=q?(visible?visible+' conversa(s) encontrada(s).':'Nenhuma conversa encontrada.') : '';}
  }
  const media=root.BaboBetaChatMedia?.mount(api,doc);
  const calls=root.BaboBetaCallLab?.mount(api,doc);
  const rtc=root.BaboBetaRTC?.mount(api,doc);
  const current=t=>t===generation&&!!uid;
  const node=(tag,value,cls)=>{const n=doc.createElement(tag);n.textContent=value;if(cls)n.className=cls;return n;};
  const button=(label,fn)=>{const b=node('button',label,'secondary');b.type='button';b.addEventListener('click',fn);return b;};
  function clearConversation(){
   media?.reset();calls?.reset();rtc?.reset();selected=null;reply=null;$('messages').replaceChildren();$('reply').textContent='';$('body').value='';$('title').textContent='';
   show('detail',false);show('compose',false);show('decisions',false);show('cancel-reply',false);
  }
  function reset(){
   generation++;uid=null;ready=false;busy=false;contacts=[];if(filter)filter.value='';filterContacts();clearConversation();$('list').replaceChildren();$('username').value='';show('workspace',false);show('inbox',true);status('Mensagens aguardando homologação.');
  }
  async function check(t){
   const allowed=data(await api.rpc('beta_chat_ready'))===true;
   if(!current(t))return false;
   if(!allowed){reset();return false;}return true;
  }
  async function refresh(user){
   reset();if(!user)return;
   uid=user;const t=generation;
   try{
    if(!await check(t))return;
    const rows=data(await api.from('beta_chat_threads').select('id,requester_id,recipient_id,state,created_at').order('created_at',{ascending:false}).limit(100))||[];
    if(!current(t))return;
    const peers=[...new Set(rows.map(r=>r.requester_id===uid?r.recipient_id:r.requester_id))];
    const profiles=peers.length?data(await api.from('profiles').select('user_id,username,display_name').in('user_id',peers)):[];
    if(!current(t))return;
    const names=new Map((profiles||[]).map(p=>[p.user_id,p]));
    for(const row of rows){
     if(row.requester_id!==uid&&row.recipient_id!==uid)continue;
     const peer=names.get(row.requester_id===uid?row.recipient_id:row.requester_id);if(!peer)continue;
     const label=peer.display_name||peer.username;
     const caption=row.state==='accepted'?'Conversa disponível':row.state==='pending'?'Convite pendente':'Convite recusado';
     const b=button('',()=>{if(current(t)&&!busy)open(row,peer);});
     b.className='chat-contact';const avatar=node('span',label.slice(0,1).toUpperCase(),'chat-avatar');avatar.setAttribute('aria-hidden','true');
     const info=node('span','','chat-contact-info');info.append(node('strong',label),node('small','@'+peer.username+' · '+caption));b.append(avatar,info);$('list').append(b);contacts.push({button:b,search:normalize(label+' '+peer.username)});
    }
    if(!$('list').children.length)$('list').append(node('p','Nenhuma conversa. Escolha um perfil pelo nome de usuário.'));
    filterContacts();ready=true;show('workspace',true);status('Escolha quem você quer conversar ou responder.');
   }catch{if(current(t)){reset();status('Não foi possível verificar o acesso às mensagens.');}}
  }
  async function open(row,peer,preserved=null){
   if(!ready||!uid)return;
   const t=++generation;busy=true;clearConversation();selected={row,peer};show('inbox',false);show('detail',true);$('title').textContent=peer.display_name||peer.username;
   try{
    if(!await check(t))return;
    if(row.state==='pending'){
     show('decisions',row.recipient_id===uid);status(row.recipient_id===uid?'Você decide se aceita este convite.':'Aguardando a outra pessoa aceitar.');return;
    }
    if(row.state!=='accepted'){status('Convite recusado.');return;}
    const messages=data(await api.from('beta_chat_messages').select('id,sender_id,body,reply_to,created_at').eq('thread_id',row.id).order('created_at',{ascending:false}).limit(100))||[];
    if(!current(t))return;
    const [attachments]=await Promise.all([media?media.load(row.id,()=>{if(current(t))return reloadSelected();}):new Map(),calls?.load(row.id),rtc?.load(row.id)]);
    if(!current(t))return;
    const byId=new Map(messages.map(m=>[m.id,m]));
    for(const m of [...messages].reverse()){
     const bubble=node('article','',m.sender_id===uid?'chat-bubble mine':'chat-bubble');
     if(m.reply_to){const original=byId.get(m.reply_to);bubble.append(node('small',original?original.body.slice(0,100):'Mensagem anterior','chat-quote'));}
     bubble.append(node('p',m.body));
     if(media)media.decorate(bubble,attachments.get(m.id));
     bubble.append(button('Responder',()=>{if(!current(t)||busy)return;reply=m.id;$('reply').textContent='Respondendo: '+m.body.slice(0,100);show('cancel-reply',true);$('body').focus();}));
     const stamp=typeof m.created_at==='string'?Date.parse(m.created_at):NaN;
     if(Number.isFinite(stamp)){
      const time=node('time',messageTime.format(stamp)+' · Brasília','chat-time');
      time.setAttribute('datetime',new Date(stamp).toISOString());bubble.append(time);
     }
     bubble.setAttribute('aria-label',m.sender_id===uid?'Mensagem enviada por você':'Mensagem de '+(peer.display_name||peer.username));
     $('messages').append(bubble);
    }
    show('compose',true);status('Conversa privada entre participantes.');
    const history=$('messages');
    if(preserved&&preserved.user===uid&&preserved.thread===row.id){
     $('body').value=preserved.draft;
     const quoted=byId.get(preserved.reply);
     if(quoted){reply=quoted.id;$('reply').textContent='Respondendo: '+quoted.body.slice(0,100);show('cancel-reply',true);}
     history.scrollTop=preserved.nearBottom?history.scrollHeight:Math.max(0,preserved.scrollTop);
    }else history.scrollTop=history.scrollHeight;
   }catch{if(current(t)){clearConversation();show('inbox',true);status('Conversa indisponível. Atualize a lista.');}}
   finally{if(current(t))busy=false;}
  }
  async function action(fn){
   if(!uid||!ready||busy)return;
   const t=generation,user=uid;busy=true;
   try{if(!await check(t))return;await fn(t);if(current(t))await refresh(user);}
   catch{if(current(t))status('Não foi possível concluir. Verifique o convite ou o bloqueio do perfil.');}
   finally{if(current(t))busy=false;}
  }
  function reloadSelected(){
   if(!selected||busy)return;
   const item=selected,user=uid,history=$('messages');
   if(item.row.state!=='accepted')return refresh(user);
   const scrollTop=Number(history.scrollTop)||0;
   const nearBottom=(Number(history.scrollHeight)||0)-(Number(history.clientHeight)||0)-scrollTop<=64;
   return open(item.row,item.peer,{user,thread:item.row.id,draft:$('body').value,reply,nearBottom,scrollTop});
  }
  filter?.addEventListener('input',filterContacts);
  $('request').addEventListener('submit',e=>{
   e.preventDefault();const name=$('username').value.trim().replace(/^@/,'').toLowerCase();
   if(!/^[a-z0-9_]{3,24}$/.test(name)){status('Informe um nome de usuário válido.');return;}
   action(async t=>{const p=data(await api.from('profiles').select('user_id').eq('username',name).maybeSingle());if(!current(t))return;if(!p||p.user_id===uid)throw Error('peer');data(await api.rpc('beta_chat_request',{p_peer:p.user_id}));});
  });
  for(const [id,accept] of [['accept',true],['decline',false]])$(id).addEventListener('click',()=>{
   if(!selected||selected.row.state!=='pending'||selected.row.recipient_id!==uid)return;
   const thread=selected.row.id;action(async()=>{data(await api.rpc('beta_chat_decide',{p_thread:thread,p_accept:accept}));});
  });
  $('compose').addEventListener('submit',e=>{
   e.preventDefault();if(!selected||selected.row.state!=='accepted')return;
   const message=$('body').value.trim(),thread=selected.row.id,quoted=reply;
   if(!message||message.length>2000)return;
   const item=selected;
   if(busy||!ready)return;const t=generation;busy=true;
   (async()=>{try{if(!await check(t))return;data(await api.rpc('beta_chat_send',{p_thread:thread,p_body:message,p_reply:quoted}));if(current(t))await open(item.row,item.peer);}
   catch{if(current(t))status('Mensagem não enviada. Confira se a conversa ainda está autorizada.');}finally{if(current(t))busy=false;}})();
  });
  $('cancel-reply').addEventListener('click',()=>{reply=null;$('reply').textContent='';show('cancel-reply',false);});
  $('back').addEventListener('click',()=>{if(uid)refresh(uid);});
  $('refresh').addEventListener('click',()=>{if(uid)refresh(uid);});
  $('refresh-thread').addEventListener('click',reloadSelected);
  reset();return {reset,refresh};
 }
 if(typeof module==='object'&&module.exports)module.exports={createChat};else root.BaboBetaChat={mount:createChat};
})(typeof window==='object'?window:globalThis);
