'use strict';
(function(root){
 const gifts={7:{name:'Estrela',icon:'⭐',coins:30},10:{name:'Diamante',icon:'💎',coins:100},17:{name:'Show de fogos',icon:'🎆',coins:400},18:{name:'Foguete',icon:'🚀',coins:500}};
 const types={'image/jpeg':'image','image/png':'image','image/webp':'image','video/mp4':'video','video/webm':'video','audio/mpeg':'audio','audio/mp4':'audio','audio/ogg':'audio','audio/webm':'audio','audio/wav':'audio','audio/x-wav':'audio','audio/aac':'audio'};
 const labels={image:'Foto',video:'Vídeo',audio:'Áudio'};
 const bucket='beta-chat-media';
 // A quiet one-second PCM WAV tone; never accesses microphone or user files.
 function createTestAudio(){
  const rate=16000,samples=rate,bytes=samples*2,buffer=new ArrayBuffer(44+bytes),view=new DataView(buffer);
  const ascii=(offset,value)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i));};
  ascii(0,'RIFF');view.setUint32(4,36+bytes,true);ascii(8,'WAVE');ascii(12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
  ascii(36,'data');view.setUint32(40,bytes,true);
  for(let i=0;i<samples;i++){
   const fade=Math.min(1,i/(rate*.03),(samples-1-i)/(rate*.03));
   view.setInt16(44+i*2,Math.round(3500*fade*Math.sin(2*Math.PI*440*i/rate)),true);
  }
  return new Blob([buffer],{type:'audio/wav'});
 }
 function createMedia(api,doc,urlApi=URL){
  const $=id=>doc.getElementById('chat-media-'+id);
  const form=$('form'),fileField=$('file'),price=$('gift'),consent=$('consent'),send=$('send'),sample=$('sample');
  const pickers=[fileField,$('video'),$('photo'),$('audio')];
  let rev=0,active=null,busy=false,urls=new Set(),selectedField=null;
  const selectedFile=()=>selectedField?.files?.[0]||pickers.find(field=>field.files?.length)?.files[0];
  const current=t=>!!active&&rev===t;
  const status=text=>{$('status').textContent=text;};
  const value=r=>{if(r.error)throw r.error;return r.data;};
  const rpc=async(name,args)=>value(await api.rpc('beta_chat_media_'+name,args));
  const el=(tag,text,cls)=>{const n=doc.createElement(tag);n.textContent=text||'';if(cls)n.className=cls;return n;};
  const btn=(text,cb)=>{const n=el('button',text,'secondary chat-attachment-button');n.type='button';n.addEventListener('click',cb);return n;};
  function disable(flag){send.disabled=flag;sample.disabled=flag;for(const field of pickers)field.disabled=flag;price.disabled=flag;consent.disabled=flag;}
  function reset(){
   rev++;active=null;busy=false;for(const u of urls)urlApi.revokeObjectURL(u);urls.clear();
   form.hidden=true;selectedField=null;for(const field of pickers)field.value='';price.value='';consent.checked=false;disable(false);
   $('balance').textContent='';status('');
  }
  async function load(thread,refresh){
   reset();const t=rev;active={thread,refresh};
   try{
    if(await rpc('ready')!==true||!current(t)){if(current(t))reset();return new Map();}
    const [items,balances]=await Promise.all([rpc('list',{p_thread:thread}),rpc('balance')]);
    if(!current(t))return new Map();
    if(!Array.isArray(items)||!balances||!Number.isFinite(Number(balances.test_coins)))throw Error('invalid media response');
    $('balance').textContent=Number(balances.test_coins).toLocaleString('pt-BR')+' moedas fictícias para usar · '+Number(balances.earned_test_coins||0).toLocaleString('pt-BR')+' recebidas líquidas';
    form.hidden=false;
    return new Map(items.map(item=>[item.message_id,item]));
   }catch{if(current(t)){reset();status('Anexos indisponíveis neste momento.');}return new Map();}
  }
  for(const field of pickers)field.addEventListener('change',()=>{
   if(!active||busy||form.hidden)return;
   const f=field.files?.[0];if(!f)return;
   selectedField=field;for(const other of pickers)if(other!==field)other.value='';
   const kind=types[f.type];
   if(!kind){status('Formato de arquivo não permitido. Escolha MP4, WebM, uma foto ou áudio compatível.');return;}
   if(kind==='video'&&!price.value)price.value='10';
   if(kind==='audio')price.value='';
   status(kind==='video'?'Vídeo selecionado. Escolha um presente para liberar.':kind==='image'?'Foto selecionada. Presente opcional.':'Áudio selecionado. Envio gratuito.');
  });
  form.addEventListener('submit',async e=>{
   e.preventDefault();
   return upload(selectedFile(),price.value?Number(price.value):null,false);
  });
  sample.addEventListener('click',async()=>{
   if(!active||busy||form.hidden)return;
   return upload(createTestAudio(),null,true);
  });
  async function upload(f,gift,generated){
   if(!active||busy||form.hidden)return;
   const kind=types[f?.type];
   if(!f||!kind||!Number.isInteger(f.size)||f.size<1||f.size>(kind==='video'?52428800:15728640)||(!generated&&!consent.checked)|| (kind==='video'&&!gift)||(kind==='audio'&&gift)||(gift&&!gifts[gift])){
    status('Use somente um arquivo fictício permitido, confirme a declaração e selecione o presente quando exigido.');return;
   }
   const t=rev,ctx=active;busy=true;disable(true);status('Preparando anexo privado…');let reservation=null,uploaded=false;
   try{
    const prepared=await rpc('prepare',{p_thread:ctx.thread,p_mime:f.type,p_size:f.size,p_gift:gift});
    if(!current(t))return;
    if(!prepared?.id||typeof prepared.path!=='string')throw Error('invalid reservation');
    reservation=prepared;
    value(await api.storage.from(bucket).upload(reservation.path,f,{contentType:f.type,upsert:false,cacheControl:'0'}));
    uploaded=true;if(!current(t))return;
    status('Confirmando envio…');
    await rpc('finish',{p_attachment:reservation.id});
    if(current(t)){status('Anexo enviado.');await ctx.refresh();}
   }catch{
    // Only still-reserved objects are deletable. A successful finish cannot be undone by a lost response.
    if(current(t)&&reservation&&uploaded){try{await api.storage.from(bucket).remove([reservation.path]);}catch{}}
    if(current(t))status('Não foi possível confirmar o envio. Atualize as mensagens antes de tentar novamente.');
   }finally{if(current(t)){busy=false;disable(false);}}
  }
  function decorate(bubble,item){
   if(!item||!labels[item.kind]||!active)return;
   const t=rev,ctx=active,wrap=el('div','','chat-attachment'),label=labels[item.kind];
   if(item.unlocked===true&&typeof item.path==='string'&&item.path){
    const open=btn('Abrir '+label.toLowerCase(),async()=>{
     if(!current(t)||busy||open.disabled)return;
     open.disabled=true;status('Carregando mídia privada…');
     try{
      const blob=value(await api.storage.from(bucket).download(item.path));
      if(!current(t))return;
      if(!blob)throw Error('missing media');
      const u=urlApi.createObjectURL(blob);urls.add(u);
      const player=el(item.kind==='image'?'img':item.kind);player.src=u;
      if(item.kind==='image')player.alt='Foto fictícia compartilhada';
      else{player.controls=true;player.preload='metadata';if(item.kind==='video')player.playsInline=true;}
      wrap.replaceChildren(player);status('');
     }catch{if(current(t)){status('Não foi possível abrir a mídia. Verifique se você ainda possui acesso.');open.disabled=false;}}
    });wrap.append(open);
   }else{
    const gift=gifts[item.gift_id];
    if(!gift||item.is_mine||Number(item.gift_coins)!==gift.coins){wrap.append(el('p','Mídia indisponível.'));bubble.append(wrap);return;}
    wrap.append(el('p','🔒 '+label+' protegido · '+gift.coins+' moedas de teste','chat-attachment-label'));
    const unlock=btn(gift.icon+' Enviar '+gift.name+' e desbloquear',async()=>{
     if(!current(t)||busy)return;
     busy=true;unlock.disabled=true;status('Confirmando presente de teste…');
     try{
      const result=await rpc('unlock',{p_attachment:item.id});
      if(!current(t))return;
      if(result?.unlocked!==true)throw Error('unlock not confirmed');
      status('Presente registrado.');await ctx.refresh();
     }catch{if(current(t))status('Presente não confirmado. Confira o saldo fictício e atualize a conversa.');}
     finally{if(current(t)){busy=false;unlock.disabled=false;}}
    });
    wrap.append(unlock);
   }
   bubble.append(wrap);
  }
  reset();return {reset,load,decorate};
 }
 if(typeof module==='object'&&module.exports)module.exports={createMedia,createTestAudio,types,gifts};else root.BaboBetaChatMedia={mount:createMedia};
})(typeof window==='object'?window:globalThis);
