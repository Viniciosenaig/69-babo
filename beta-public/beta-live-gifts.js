'use strict';
(function(root){
 const GIFTS=Object.freeze([
  {id:7,icon:'⭐',name:'Estrela',coins:30},
  {id:10,icon:'💎',name:'Diamante',coins:100},
  {id:17,icon:'🎆',name:'Show de fogos',coins:400},
  {id:18,icon:'🚀',name:'Foguete',coins:500}
 ]);
 const states={pending:'Aguardando aceite',open:'Em ensaio',ended:'Encerrada',cancelled:'Cancelada',expired:'Expirada'};
 const giftById=id=>GIFTS.find(g=>g.id===Number(id));
 function createLiveLab(api,doc,scheduler=root){
  const $=id=>doc.getElementById('lab-'+id);
  const show=(id,on)=>{$(id).hidden=!on;};
  const status=t=>{$('status').textContent=t;};
  const node=(tag,text,cls)=>{const n=doc.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
  const button=(label,fn,cls='secondary')=>{const n=node('button',label,cls);n.type='button';n.addEventListener('click',fn);return n;};
  const rpc=async(action,args={})=>{const r=await api.rpc('beta_live_gift_lab',{p_action:action,...args});if(r.error)throw r.error;return r.data;};
  let uid=null,revision=0,busy=false,ready=false,timer=null,selected=null,detail=null,detailPeer=null,seen=new Set(),firstEvents=true;
  const current=t=>t===revision&&!!uid;
  // One uncertain operation per account and room in this browser tab. Storage
  // survives reload, but does not contain names, tokens, prices or balances.
  const pendingKey=room=>'69babo-beta-gift-pending:v1:'+encodeURIComponent(uid)+':'+encodeURIComponent(room);
  function readPending(room){
   const raw=scheduler.sessionStorage.getItem(pendingKey(room));
   if(raw===null)return null;
   const p=JSON.parse(raw);
   if(!p||!Number.isInteger(p.gift)||!giftById(p.gift)||typeof p.operation!=='string'||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.operation))throw Error('invalid pending gift');
   return {gift:p.gift,operation:p.operation};
  }
  function savePending(room,pending){
   const value=JSON.stringify(pending),key=pendingKey(room);
   scheduler.sessionStorage.setItem(key,value);
   if(scheduler.sessionStorage.getItem(key)!==value)throw Error('pending gift not saved');
  }
  function confirmPending(room,operation){
   const pending=readPending(room);
   if(pending?.operation!==operation)throw Error('pending gift changed');
   const key=pendingKey(room);
   scheduler.sessionStorage.removeItem(key);
   if(scheduler.sessionStorage.getItem(key)!==null)throw Error('pending gift not cleared');
  }
  function stopTimer(){if(timer!==null)scheduler.clearInterval(timer);timer=null;}
  function clearSelection(){
   selected=null;detail=null;detailPeer=null;seen=new Set();firstEvents=true;
   $('events').replaceChildren();$('gifts').replaceChildren();$('actions').replaceChildren();$('effect').replaceChildren();
   $('summary').textContent='';$('room-name').textContent='';show('detail',false);show('summary',false);
  }
  function reset(){
   revision++;uid=null;busy=false;ready=false;stopTimer();clearSelection();$('rooms').replaceChildren();$('peer').value='';
   show('workspace',false);status('Presentes entre contas aguardando homologação.');
  }
  function failClosed(message){
   ready=false;stopTimer();clearSelection();$('rooms').replaceChildren();show('workspace',false);status(message);
  }
  function selectRoom(id){if(busy||!ready||!uid)return;clearSelection();selected=id;return sync();}
  function renderRows(rooms){
   $('rooms').replaceChildren();
   for(const room of rooms){
    const b=button('@'+room.peer+' · '+(states[room.state]||'Indisponível')+' · '+(room.role==='host'?'Criador':'Convidado'),()=>selectRoom(room.id),'lab-room');
    b.setAttribute('aria-pressed',String(room.id===selected));$('rooms').append(b);
   }
   if(!rooms.length)$('rooms').append(node('p','Nenhuma sala de ensaio.'));
  }
  function renderDetails(d,peer){
   detail=d;detailPeer=peer;$('room-name').textContent='@'+peer+' · '+(states[d.state]||'Indisponível');
   show('detail',true);$('events').replaceChildren();$('gifts').replaceChildren();$('actions').replaceChildren();$('effect').replaceChildren();
   $('summary').textContent='';show('summary',false);
   if(d.state==='pending'&&d.role==='guest')$('actions').append(button('Aceitar convite',()=>roomAction('accept')),button('Recusar',()=>roomAction('cancel')));
   if(d.state==='pending'&&d.role==='host')$('actions').append(button('Cancelar convite',()=>roomAction('cancel')));
   if(d.state==='expired')$('actions').append(button('Finalizar sala expirada',()=>roomAction('finish-expired')));
   if(d.state==='open'){
    // The room's server-validated role identifies its only permitted sender: the guest.
    // The displayed handle is the peer returned by the room list, never user-entered markup.
    const sender=d.role==='guest'?'Você':(typeof peer==='string'&&/^[a-z0-9_]{3,24}$/.test(peer)?'@'+peer:'Convidado');
    const arrivals=[];
    for(const event of Array.isArray(d.events)?d.events:[]){
     const gift=giftById(event.gift_id);if(!gift||event.id===null||event.id===undefined)continue;
     $('events').append(node('p',sender+' enviou '+gift.icon+' '+gift.name+' · '+gift.coins.toLocaleString('pt-BR')+' moedas de teste','lab-event'));
     if(!firstEvents&&!seen.has(event.id))arrivals.push(gift);
     seen.add(event.id);
    }
    // One compact visual per poll, avoiding overlapping celebrations. History retains every gift.
    if(arrivals.length){
     const gift=arrivals[arrivals.length-1];
     const tier=gift.id===17||gift.id===18?'supreme':gift.id===10?'imperial':'essential';
     const extra=arrivals.length>1?' · +'+(arrivals.length-1)+' presente(s)':'';
     const celebration=node('span',sender+' enviou '+gift.icon+' '+gift.name+extra,'lab-celebration lab-tier-'+tier);
     $('effect').append(celebration);
    }
    firstEvents=false;
    if(!$('events').children.length)$('events').append(node('p','Nenhum presente recebido neste ensaio.'));
    if(d.role==='guest'){
     let pending=null,storageOk=true;
     try{pending=readPending(selected);}catch{storageOk=false;}
     for(const gift of GIFTS){
      const item=button(gift.icon+' '+gift.name+' · '+gift.coins.toLocaleString('pt-BR'),()=>send(gift.id),'lab-gift');
      if(!storageOk)item.disabled=true;
      if(pending){item.disabled=pending.gift!==gift.id;if(!item.disabled)item.textContent='Repetir '+gift.name+' · '+gift.coins.toLocaleString('pt-BR');}
      $('gifts').append(item);
     }
     if(!storageOk)$('gifts').append(node('p','Não foi possível ler a tentativa anterior. Envio pausado até o armazenamento voltar.'));
     $('actions').append(button('Sair da sala',()=>roomAction('leave')));
    }else $('actions').append(button('Encerrar ensaio',()=>roomAction('end')));
   }else if(d.state==='ended'&&d.role==='host'&&d.net_coins!==null&&d.net_coins!==undefined){
    const net=Number(d.net_coins);
    if(Number.isFinite(net)&&net>=0){$('summary').textContent=net.toLocaleString('pt-BR',{maximumFractionDigits:2})+' moedas fictícias líquidas';show('summary',true);}
   }
   if(d.role==='guest'&&['ended','cancelled'].includes(d.state)){
    // Terminal room IDs are not reused. Never clear an uncertain operation
    // merely because the gate closed or the session was interrupted.
    try{scheduler.sessionStorage.removeItem(pendingKey(selected));}catch{}
   }
  }
  async function load(t){
   const gate=await rpc('ready');if(!current(t))return;
   if(gate?.ready!==true){failClosed('Presentes entre contas aguardando homologação.');return;}
   const response=await rpc('list');if(!current(t))return;
   const rooms=Array.isArray(response?.rooms)?response.rooms:[];
   if(selected&&!rooms.some(r=>r.id===selected))clearSelection();
   renderRows(rooms);show('workspace',true);ready=true;
   if(selected){
    const chosen=selected,room=rooms.find(r=>r.id===chosen);
    const d=await rpc('details',{p_room:chosen});
    if(!current(t)||selected!==chosen)return;
    if(d?.room_id!==chosen||d.role!==room.role)throw Error('room changed');
    renderDetails(d,room.peer);
   }
   status('Ambiente de ensaio · sem transmissão ou dinheiro real.');
   if(timer===null)timer=scheduler.setInterval(()=>{if(!doc.hidden)void sync();},4000);
  }
  async function sync(){
   if(!uid||busy)return;const t=revision;busy=true;
   try{await load(t);}catch{if(current(t))failClosed('Não foi possível confirmar o acesso ao ensaio. Atualize a sessão.');}
   finally{if(current(t))busy=false;}
  }
  async function refresh(user){
   if(!user){reset();return;}
   if(user!==uid){reset();uid=user;}
   await sync();
  }
  async function mutate(action,args={}){
   if(!ready||!uid||busy)return;
   const t=revision;busy=true;let confirmed=false;
   try{
    let r;
    if(action==='finish-expired'){
     // Both transitions close this selected expired room; the server enforces its actual state.
     try{r=await rpc(detail.role==='host'?'end':'leave',args);}
     catch(e){if(!current(t)||e?.code!=='42501')throw e;r=await rpc('cancel',args);}
    }else r=await rpc(action,args);
    if(!current(t))return;
    if(action==='create'){if(typeof r?.room_id!=='string')throw Error('room');clearSelection();selected=r.room_id;$('peer').value='';}
    let cleared=true;
    if(action==='send'){
     if(r?.accepted!==true)throw Error('gift');
     confirmed=true;
     try{confirmPending(args.p_room,args.p_operation);}catch{cleared=false;}
    }
    await load(t);
    if(current(t)&&!cleared)status('Presente confirmado. Repita a mesma tentativa para reconciliar o recibo antes de enviar outro.');
   }catch{
    if(current(t)){
     // Keep the original operation UUID for an uncertain send. Retrying the same gift never doubles it.
     if(action==='send'&&!confirmed&&selected&&detail?.state==='open'){renderDetails(detail,detailPeer);status('Não foi possível confirmar. Toque em Repetir para consultar o mesmo envio.');}
     else{clearSelection();status(confirmed?'Presente confirmado. Atualize as salas para visualizar.':'Operação indisponível. Atualize as salas.');}
    }
   }finally{if(current(t))busy=false;}
  }
  function send(giftId){
   if(!ready||busy||!selected||detail?.state!=='open'||detail.role!=='guest'||!giftById(giftId))return;
   let pending;
   try{
    pending=readPending(selected);
    if(pending&&pending.gift!==giftId)return;
    if(!pending){
     pending={gift:giftId,operation:scheduler.crypto.randomUUID()};
     // Persist before dispatch. If storage fails, do not send an operation
     // whose idempotency key would be lost on reload.
     savePending(selected,pending);
    }
   }catch{
    status('Não foi possível guardar a tentativa com segurança. Nenhum novo envio foi iniciado.');
    return;
   }
   return mutate('send',{p_room:selected,p_gift:giftId,p_operation:pending.operation});
  }
  $('create').addEventListener('submit',e=>{e.preventDefault();const peer=$('peer').value.trim().replace(/^@/,'').toLowerCase();if(!/^[a-z0-9_]{3,24}$/.test(peer)){status('Informe o usuário de teste.');return;}return mutate('create',{p_peer:peer});});
  $('refresh').addEventListener('click',()=>sync());
  $('back').addEventListener('click',()=>{if(!busy){clearSelection();return sync();}});
  reset();
  return {refresh,reset};
  // Room operations never accept a room ID supplied outside the currently selected room.
  function roomAction(action){return selected?mutate(action,{p_room:selected}):undefined;}
 }
 if(typeof module==='object'&&module.exports)module.exports={createLiveLab,GIFTS};else root.BaboBetaLiveLab={mount:createLiveLab};
})(typeof window==='object'?window:globalThis);
