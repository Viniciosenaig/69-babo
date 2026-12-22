import {createCoinPreviewWallet,getBrowserPreviewWallet,COIN_SHORTAGE_TEXT,makeRechargeLink} from './coin-preview-wallet.mjs';
// Local-only conversation preview; no network, storage, or real user records.
export const demoContacts=[
 {id:'lua',name:'Lua',handle:'lua_demo',color:'#bd437f',messages:[{id:'l1',direction:'in',text:'Oi! Tudo bem com você?',time:'14:42'},{id:'l2',direction:'in',text:'Você viu a novidade do BABO?',time:'14:43'}],unread:2,order:5},
 {id:'alex',name:'Alex',handle:'alex_demo',color:'#7654bf',messages:[{id:'a1',direction:'in',text:'Vamos conversar mais tarde?',time:'13:18'}],unread:1,order:4},
 {id:'mel',name:'Mel',handle:'mel_demo',color:'#ba7254',messages:[{id:'m1',direction:'in',text:'Que bom te encontrar por aqui!',time:'11:26'},{id:'m2',direction:'out',text:'Obrigado! Até logo.',time:'11:30'}],unread:0,order:3},
 {id:'nina',name:'Nina',handle:'nina_demo',color:'#5c80ae',messages:[{id:'n1',direction:'in',text:'Até a próxima live!',time:'Ontem'}],unread:0,order:2},
 {id:'sol',name:'Sol',handle:'sol_demo',color:'#b08b4f',messages:[{id:'s1',direction:'in',text:'Olá, seja bem-vindo!',time:'Ontem'}],unread:0,order:1},
 {id:'bia',name:'Bia',handle:'bia_demo',color:'#528b87',messages:[],unread:0,order:0},
 {id:'leo',name:'Léo',handle:'leo_demo',color:'#8a5b94',messages:[],unread:0,order:0},
 {id:'iris',name:'Íris',handle:'iris_demo',color:'#a044a5',request:true,messages:[{id:'i1',direction:'in',text:'Olá! Podemos conversar?',time:'15:05'}],unread:1,order:6}
];
const normalize=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function createInbox(contacts=demoContacts){
 const items=contacts.map(c=>({...c,messages:c.messages.map(m=>({...m})),draft:'',reply:null,pinned:false,archived:false,blocked:false}));
 let selected=null,order=Math.max(0,...items.map(c=>c.order)),serial=0;
 const find=id=>items.find(c=>c.id===id);
 const matches=(c,q)=>normalize(c.name+' '+c.handle).includes(normalize(q));
 return {
  get selected(){return selected?find(selected):null},
  list(query='',filter='all'){return items.filter(c=>matches(c,query)&&(filter==='profiles'?!c.blocked&&!c.request:filter==='blocked'?c.blocked:filter==='requests'?c.request&&!c.blocked:filter==='archived'?c.archived&&!c.blocked&&!c.request:c.messages.length&&!c.blocked&&!c.archived&&!c.request&&(filter!=='unread'||c.unread>0))).sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.order-a.order)},
  contacts(query=''){return items.filter(c=>!c.blocked&&!c.request&&matches(c,query)).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'))},
  get unread(){return items.filter(c=>!c.blocked&&!c.archived&&!c.request).reduce((sum,c)=>sum+c.unread,0)},
  get requests(){return items.filter(c=>c.request&&!c.blocked).length},
  open(id){const c=find(id);if(!c||c.blocked)return null;selected=id;if(!c.request)c.unread=0;return c},
  accept(){const c=this.selected;if(!c?.request||c.blocked)return false;c.request=false;c.unread=0;c.order=++order;return true},
  decline(){const c=this.selected;if(!c?.request)return false;c.request=false;c.messages=[];c.unread=0;c.draft='';c.reply=null;selected=null;return true},
  togglePin(){const c=this.selected;if(!c||c.request||c.blocked)return false;c.pinned=!c.pinned;return true},
  toggleArchive(){const c=this.selected;if(!c||c.request||c.blocked)return false;c.archived=!c.archived;if(c.archived)c.pinned=false;return true},
  block(){const c=this.selected;if(!c)return false;c.blocked=true;c.pinned=false;c.draft='';c.reply=null;c.unread=0;selected=null;return true},
  unblock(id){const c=find(id);if(!c?.blocked)return false;c.blocked=false;return true},
  close(){selected=null},
  draft(text){if(this.selected)this.selected.draft=String(text).slice(0,2000)},
  reply(id){const c=this.selected;if(!c||c.blocked||c.request)return null;const m=c.messages.find(m=>m.id===id);if(m)c.reply={name:m.direction==='out'?'Você':c.name,text:m.text};return c.reply},
  cancelReply(){if(this.selected)this.selected.reply=null},
  send(text,time){const c=this.selected,clean=String(text??'').trim();if(!c||c.blocked||c.request||!clean||clean.length>2000)return null;const m={id:'local-'+(++serial),direction:'out',text:clean,time,reply:c.reply?{...c.reply}:null};c.messages.push(m);c.order=++order;c.draft='';c.reply=null;return m}
 };
}

// Fictional media offers, one explicit gift tap per item. No wallet or network operations.
export function createDemoVideoPreview(wallet=createCoinPreviewWallet()){
 const offers=Object.freeze([
  Object.freeze({mediaId:'demo-video',kind:'video',label:'Vídeo privado',giftId:10,name:'Diamante',icon:'💎',price:100,simulation:true}),
  Object.freeze({mediaId:'demo-photo',kind:'photo',label:'Foto privada',giftId:7,name:'Estrela',icon:'★',price:30,simulation:true})
 ]);
 const sent=new Set();
 const available=contact=>contact?.id==='lua'&&!contact.request&&!contact.blocked;
 return Object.freeze({
  available,
  get balance(){return wallet.balance},
  offers(contact){return available(contact)?offers:[]},
  sendGift(contact,mediaId,quote){const o=offers.find(x=>x.mediaId===mediaId);if(!available(contact)||!o||sent.has(mediaId)||quote?.mediaId!==mediaId||quote?.giftId!==o.giftId||quote?.price!==o.price)return false;if(!wallet.spend(o.price).ok)return false;sent.add(mediaId);return true},
  isConfirmed(contact,mediaId){return available(contact)&&sent.has(mediaId)}
 });
}

// A sender's card receives only status, never the gift or cost.
export function creatorMediaStatus(kind,unlocked){
 if(kind!=='photo'&&kind!=='video')return null;
 return Object.freeze({label:kind==='photo'?'Sua foto privada':'Seu vídeo privado',status:unlocked?'Conteúdo liberado':'Aguardando liberação'});
}
export function mountInbox(doc,model=createInbox()){
 const $=id=>doc.getElementById(id), make=(tag,cls,text)=>{const e=doc.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
 let filter='profiles';
 const media=createDemoVideoPreview(getBrowserPreviewWallet());
 function mediaCard(c,offer){
  const item=make('article','message-item demo-media-item'),bubble=make('div','message-bubble demo-media-card');
  const done=media.isConfirmed(c,offer.mediaId);
  const heading=make('strong','',offer.label+' · exemplo');
  const preview=make('div','demo-media-preview'+(done?' demo-media-unlocked':''));
  const emblem=make('span','demo-media-emblem',done?'✓':offer.kind==='video'?'▶':'▧');emblem.setAttribute('aria-hidden','true');
  const status=make('span','demo-media-status',done?'Liberado em simulação':'Mídia protegida');status.setAttribute('role','status');
  const button=make('button','demo-media-gift',done?'Presente enviado':offer.icon+' '+offer.name+' · '+offer.price+' moedas fictícias');
  button.type='button';button.disabled=done;
  button.setAttribute('aria-label',done?'Presente enviado':('Enviar '+offer.name+' por '+offer.price+' moedas fictícias para liberar '+offer.label.toLowerCase()));
  button.addEventListener('click',()=>{if(media.sendGift(model.selected,offer.mediaId,offer))renderThread();else if(media.balance<offer.price){notice.hidden=false;notice.replaceChildren(doc.createTextNode(COIN_SHORTAGE_TEXT),makeRechargeLink(doc));}});
  const notice=make('div','coin-shortage-note');notice.hidden=done||media.balance>=offer.price;if(!notice.hidden)notice.append(doc.createTextNode(COIN_SHORTAGE_TEXT),makeRechargeLink(doc));
  preview.append(emblem,status,button,notice);bubble.append(heading,preview,make('p','demo-note',done?'Nenhum arquivo real foi aberto.':'Toque no presente para liberar. Nenhum saldo real será debitado.'));
  item.append(bubble);return item;
 }
 function creatorMediaCard(kind,unlocked){
  const view=creatorMediaStatus(kind,unlocked),item=make('article','message-item mine demo-media-item'),bubble=make('div','message-bubble demo-media-card');
  const preview=make('div','demo-media-preview'+(unlocked?' demo-media-unlocked':''));
  preview.append(make('span','demo-media-emblem',unlocked?'✓':'▧'),make('span','demo-media-status',view.status));
  bubble.append(make('strong','',view.label+' · exemplo'),preview);item.append(bubble);return item;
 }
 function avatar(el,c){el.replaceChildren();el.style.setProperty('--avatar',c.color);el.textContent=c.name.split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase();el.setAttribute('aria-hidden','true')}
 function row(c,directory=false){const b=make('button','conversation-row');b.type='button';if(model.selected?.id===c.id)b.setAttribute('aria-current','true');const av=make('span','avatar');avatar(av,c);const info=make('span','contact-info'),last=c.messages.at(-1);info.append(make('strong','',c.name),make('small','',c.blocked?'Contato bloqueado':c.request?'Solicitação de conversa':directory?'@'+c.handle:last?(last.direction==='out'?'Você: ':'')+last.text:'Nova conversa'));const meta=make('span','contact-meta');if(!directory&&last&&!c.blocked)meta.append(make('span','',last.time));if(c.pinned)meta.append(make('span','pin-mark','Fixada'));if(!directory&&c.unread&&!c.blocked){const badge=make('span','unread-count',String(c.unread));badge.setAttribute('aria-label',c.unread+' não lidas');meta.append(badge)}if(directory)meta.append(make('span','','›'));b.append(av,info,meta);b.addEventListener('click',()=>{if(c.blocked){if(window.confirm('Desbloquear '+c.name+' nesta demonstração?')){model.unblock(c.id);renderList()}return}if($('contactPicker').open)$('contactPicker').close();open(c.id)});return b}
 function renderList(){const rows=model.list($('search').value,filter);$('conversationList').replaceChildren(...rows.map(c=>row(c,filter==='profiles')));$('emptyList').hidden=!!rows.length;$('unreadTotal').textContent=model.unread?String(model.unread):'';$('requestTotal').textContent=model.requests?String(model.requests):''}
 function renderContacts(){const rows=model.contacts($('contactSearch').value);$('contactList').replaceChildren(...rows.map(c=>row(c,true)));$('emptyContacts').hidden=!!rows.length}
 function renderReply(){const r=model.selected?.reply;$('replyBar').hidden=!r;$('replyName').textContent=r?.name??'';$('replyText').textContent=r?.text??''}
 function renderThread(){const c=model.selected;if(!c)return;$('requestActions').hidden=!c.request;$('compose').hidden=!!c.request;$('conversationMenu').hidden=!!c.request;$('pinAction').textContent=c.pinned?'Desafixar conversa':'Fixar conversa';$('archiveAction').textContent=c.archived?'Desarquivar conversa':'Arquivar conversa';$('peerName').textContent=c.name;$('peerHandle').textContent='@'+c.handle+' · demonstração';avatar($('peerAvatar'),c);$('messages').replaceChildren();if(!c.messages.length)$('messages').append(make('p','empty','Comece uma conversa com '+c.name+'.'));for(const m of c.messages){const item=make('article','message-item'+(m.direction==='out'?' mine':'')),bubble=make('div','message-bubble');if(m.reply)bubble.append(make('div','quoted',m.reply.name+': '+m.reply.text));bubble.append(doc.createTextNode(m.text));const meta=make('div','message-meta'),reply=make('button','reply-action','Responder');reply.type='button';reply.addEventListener('click',()=>{model.reply(m.id);renderReply();$('message').focus()});meta.append(make('span','',m.time));if(!c.request)meta.append(reply);item.append(bubble,meta);$('messages').append(item)}for(const offer of media.offers(c))$('messages').append(mediaCard(c,offer));if(media.available(c))$('messages').append(creatorMediaCard('photo',false));$('messages').scrollTop=$('messages').scrollHeight;$('message').value=c.draft;renderReply();$('send').disabled=!c.draft.trim()}
 function open(id){if(!model.open(id))return;$('chatShell').classList.add('thread-open');$('thread').hidden=false;$('threadEmpty').hidden=true;renderList();renderThread();$('back').focus()}
 function setFilter(value){filter=value;doc.querySelectorAll('[data-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.filter===value)));renderList()}
 function close(){model.close();$('chatShell').classList.remove('thread-open');$('thread').hidden=true;$('threadEmpty').hidden=false;renderList();$('search').focus()}
 $('search').addEventListener('input',renderList);doc.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;doc.querySelectorAll('[data-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));renderList()}));
 $('acceptRequest').addEventListener('click',()=>{if(model.accept()){setFilter('all');renderThread()}});
 $('declineRequest').addEventListener('click',()=>{if(model.decline())close()});
 $('conversationMenu').addEventListener('click',()=>$('threadMenu').showModal());
 $('closeMenu').addEventListener('click',()=>$('threadMenu').close());
 $('pinAction').addEventListener('click',()=>{model.togglePin();$('threadMenu').close();renderThread();renderList()});
 $('archiveAction').addEventListener('click',()=>{if(model.toggleArchive()){$('threadMenu').close();close()}});
 $('blockAction').addEventListener('click',()=>{if(model.selected&&window.confirm('Bloquear '+model.selected.name+' nesta demonstração?')){model.block();$('threadMenu').close();close()}});

 $('newChat').addEventListener('click',()=>{$('contactSearch').value='';renderContacts();$('contactPicker').showModal();$('contactSearch').focus()});$('closePicker').addEventListener('click',()=>$('contactPicker').close());$('contactSearch').addEventListener('input',renderContacts);$('back').addEventListener('click',close);
 $('message').addEventListener('input',()=>{model.draft($('message').value);$('send').disabled=!$('message').value.trim()});$('cancelReply').addEventListener('click',()=>{model.cancelReply();renderReply();$('message').focus()});
 $('compose').addEventListener('submit',e=>{e.preventDefault();const time=new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});if(model.send($('message').value,time)){renderThread();renderList();$('message').focus()}});
 renderList();
}
if(typeof document!=='undefined')mountInbox(document);
