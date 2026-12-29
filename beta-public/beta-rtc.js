'use strict';
(function(root){
 const STATES=new Set(['pending','accepted','ended','declined','cancelled','expired']);
 // The server closes an inactive ready participant after 20s; keep any single negotiation cycle bounded below it.
 const NEGOTIATION_DEADLINE_MS=14000;
 // A short grace for an already connected FREE private call, not ICE restart.
 // The browser never reopens devices or negotiates a new route on recovery.
 const RECOVERY_GRACE_MS=8000;
 const CONFIG={iceServers:[{urls:'stun:stun.cloudflare.com:3478'}],bundlePolicy:'max-bundle'};
 // Only lower initial camera constraints when the browser itself reports slow
 // connectivity or data saving. Hardware homologation retains the original
 // settings; no camera opens automatically and the network/consent gates stay unchanged.
 function cameraConstraints(connection,hardwareTest=false){
  const save=!hardwareTest&&(connection?.saveData===true||['slow-2g','2g','3g'].includes(connection?.effectiveType));
  return {video:{width:{ideal:save?320:480},height:{ideal:save?240:360},frameRate:{ideal:save?10:15,max:save?15:24},facingMode:hardwareTest?{ideal:'environment'}:'user'},audio:{echoCancellation:true,noiseSuppression:true}};
 }
 function stopStream(stream){for(const track of stream?.getTracks?.()||[])try{track.stop();}catch{}}
 async function browserMedia(mode,doc,sampleLabel,hardwareMixed=false){
  if(mode==='camera'){
   if(!root.navigator?.mediaDevices?.getUserMedia)throw Error('media unavailable');
   const stream=await root.navigator.mediaDevices.getUserMedia(cameraConstraints(root.navigator.connection,hardwareMixed));
   return {stream,cleanup:()=>stopStream(stream)};
  }
  // Real WebRTC test tracks generated locally, no camera or microphone access.
  const canvas=doc.createElement('canvas');canvas.width=480;canvas.height=360;
  const ctx=canvas.getContext('2d'),AC=root.AudioContext||root.webkitAudioContext;
  if(!ctx||typeof canvas.captureStream!=='function'||!AC)throw Error('sample unsupported');
  let video=null,audio=null,ac=null,osc=null,interval=null;
  const cleanup=()=>{if(interval!==null)clearInterval(interval);stopStream(video);stopStream(audio);try{osc?.stop();}catch{}try{ac?.close()?.catch(()=>{});}catch{}};
  try{
   let frame=0;
   const draw=()=>{frame++;ctx.fillStyle='#151020';ctx.fillRect(0,0,480,360);ctx.fillStyle='#eb4389';ctx.fillRect((frame*9)%480,0,24,360);ctx.fillStyle='#fff';ctx.font='bold 34px sans-serif';ctx.fillText('69 BABO',32,95);ctx.font='22px sans-serif';ctx.fillText('VÍDEO SINTÉTICO',32,145);if(sampleLabel){ctx.font='bold 18px sans-serif';ctx.fillText(sampleLabel,32,175);ctx.font='22px sans-serif';}ctx.fillText('Quadro '+frame,32,310);ctx.fillStyle='#bd8be8';ctx.beginPath();ctx.arc(240,225,45+Math.sin(frame/5)*12,0,Math.PI*2);ctx.fill();};
   draw();video=canvas.captureStream(12);interval=setInterval(draw,90);
   ac=new AC();const dest=ac.createMediaStreamDestination(),gain=ac.createGain();osc=ac.createOscillator();osc.frequency.value=sampleLabel==='Sessão 2'?660:440;gain.gain.value=.025;
   osc.connect(gain);gain.connect(dest);osc.start();audio=dest.stream;
   if(ac.state==='suspended')await ac.resume();
   for(const track of audio.getAudioTracks())video.addTrack(track);
   return {stream:video,cleanup};
  }catch(e){cleanup();throw e;}
 }
 function gather(pc,timeout=6500){
  if(pc.iceGatheringState==='complete')return Promise.resolve();
  return new Promise(resolve=>{let timer;const finish=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',change);resolve();};const change=()=>{if(pc.iceGatheringState==='complete')finish();};pc.addEventListener('icegatheringstatechange',change);timer=setTimeout(finish,timeout);change();});
 }
 function mediaBytes(stats){
  const counts={audio:0,video:0};
  stats?.forEach?.(v=>{const kind=v.kind||v.mediaType,n=Number(v.bytesReceived);if(v.type==='inbound-rtp'&&!v.isRemote&&Object.hasOwn(counts,kind)&&Number.isFinite(n)&&n>0)counts[kind]+=n;});
  return counts;
 }
 function relayConfig(value,now=Date.now()){
  const allow=/^(?:turn:sp-turn1\.xirsys\.com:(?:80|3478)\?transport=(?:udp|tcp)|turns:sp-turn1\.xirsys\.com:(?:443|5349)\?transport=tcp)$/;
  const printable=v=>typeof v==='string'&&/^[!-~]{1,4096}$/.test(v);
  if(!Number.isSafeInteger(value?.expiresAt)||value.expiresAt<now+20000||value.expiresAt>now+120000||
     !Array.isArray(value.iceServers)||!value.iceServers.length||value.iceServers.length>4)throw Error('relay unavailable');
  const iceServers=value.iceServers.map(e=>{
   if(!Array.isArray(e?.urls)||!e.urls.length||e.urls.length>8||!e.urls.every(u=>typeof u==='string'&&allow.test(u))||
      !printable(e.username)||!printable(e.credential))throw Error('relay unavailable');
   return {urls:[...e.urls],username:e.username,credential:e.credential};
  });
  return {iceServers,iceTransportPolicy:'relay',bundlePolicy:'max-bundle'};
 }
 // Validate the selected ICE pair for the receiving media transports, not arbitrary candidates.
 // Retain only the route classification; never store IPs or credentials.
 function relayRoute(stats){
  const rows=new Map(), inbound=[];
  stats?.forEach?.((v,k)=>{rows.set(v.id||k,v);if(v.type==='inbound-rtp'&&!v.isRemote&&['audio','video'].includes(v.kind||v.mediaType)&&Number(v.bytesReceived)>0)inbound.push(v);});
  const transports=[...rows.values()].filter(v=>v.type==='transport'&&typeof v.selectedCandidatePairId==='string');
  const kinds=new Set(inbound.map(v=>v.kind||v.mediaType));
  if(!kinds.has('audio')||!kinds.has('video'))return 'unknown';
  let unknown=false;
  for(const r of inbound){
   const t=r.transportId?rows.get(r.transportId):transports.length===1?transports[0]:null;
   const pair=t?.type==='transport'?rows.get(t.selectedCandidatePairId):null;
   const local=pair?.type==='candidate-pair'&&pair.state==='succeeded'?rows.get(pair.localCandidateId):null;
   if(local?.type!=='local-candidate'||typeof local.candidateType!=='string'){unknown=true;continue;}
   if(local.candidateType!=='relay')return 'direct';
  }
  return unknown?'unknown':'relay';
 }
 const receivedBoth=stats=>{const n=mediaBytes(stats);return n.audio>0&&n.video>0;};
 const freshBoth=(next,prior)=>next.audio>prior.audio&&next.video>prior.video;
 function createRTC(api,doc,opts={}){
  const prefix=opts.prefix||'rtc-',syntheticOnly=opts.syntheticOnly===true,meterUI=syntheticOnly&&opts.meterEnabled===true,hardwareMixed=opts.hardwareMixed===true,hardwarePair=opts.hardwarePair===true,hardwareTest=hardwareMixed||hardwarePair,cameraOnly=hardwarePair||(hardwareMixed&&opts.cameraOnly===true);
  const $=id=>doc.getElementById(prefix+id),panel=$('panel'),local=$('local'),remote=$('remote');
  const collabButton=prefix==='rtc-'&&!hardwareTest&&!syntheticOnly?$('collab'):null,collabNote=collabButton?$('collab-note'):null;
  const actions=['request','accept','decline','cancel','end','camera','sample','mute','pause','listen','refresh',...(meterUI?['request-paid']:[])];
  const sched=opts.scheduler||{set:(f,n)=>setTimeout(f,n),clear:id=>clearTimeout(id)};
  const requestRelay=hardwarePair&&typeof opts.requestRelay==='function'?opts.requestRelay:null;
  const makePeer=opts.makePeer||((config=CONFIG)=>new root.RTCPeerConnection(config));
  const makeRemote=opts.makeRemote||(()=>new root.MediaStream());
  const getMedia=opts.getMedia||((m)=>browserMedia(m,doc,opts.sampleLabel,hardwareTest));
  const waitICE=opts.gather||gather;
  const now=opts.now||(()=>Date.now());
  let thread=null,call=null,generation=0,timer=null,cancelNegotiation=null,lastFailure=null,busy=false,pc=null,media=null,remoteStream=null,negotiatedAt=0,appliedAnswer=false,appliedOffer=false,mode=null,gettingMedia=false,meter=null,meterGate=false,meterBalance=0,lastBytes={audio:0,video:0};
  let collaborative=false,recovery=null;
  function abandonRecovery(){
   if(!recovery)return;
   const pending=recovery;recovery=null;sched.clear(pending.timer);
  }
  function transportState(p){
   const c=p.connectionState,i=p.iceConnectionState;
   if(['failed','closed'].includes(c)||['failed','closed'].includes(i))return 'dead';
   if(c==='disconnected'||i==='disconnected')return 'interrupted';
   if((c==='connected'||c===undefined)&& (i===undefined||['connected','completed'].includes(i))&&(c==='connected'||['connected','completed'].includes(i)))return 'connected';
   return 'waiting';
  }
  function freeRecoveryAllowed(id,p){
   return pc===p&&!!media&&call?.id===id&&call.state==='accepted'&&call.ack&&call.my_ready&&call.peer_ready&&call.my_connected&&call.peer_connected&&
     !hardwareTest&&!syntheticOnly&&!meter&&!requestRelay&&doc.hidden!==true&&$('consent').checked===true&&
     media.stream.getTracks().length>0&&media.stream.getTracks().every(track=>track.readyState!=='ended');
  }
  function recoveryMessage(){status('Conexão temporariamente interrompida. Câmera e microfone pausados; verificando a mesma chamada…');}
  function beginRecovery(t,id,p){
   if(recovery){if(recovery.reconnected){recovery.reconnected=false;recovery.round++;}return;}
   if(!freeRecoveryAllowed(id,p)){fail(t,id,'A conexão direta terminou. Faça um novo teste na mesma rede ou em outro navegador.');return;}
   const previous=media.stream.getTracks().map(track=>[track,track.enabled===true]);
   // Stop outgoing media immediately. Only exact tracks already explicitly
   // enabled can be restored, after a fresh successful server state check.
   for(const [track] of previous)track.enabled=false;
   const attempt={id,p,previous,timer:null,round:0,reconnected:false};
   recovery=attempt;setCollab(false);$('mute').hidden=true;$('pause').hidden=true;$('listen').hidden=true;
   recoveryMessage();
   attempt.timer=sched.set(()=>{
    if(recovery===attempt&&valid(t,id))fail(t,id,'Não foi possível recuperar a chamada com segurança. Inicie um novo teste.');
   },RECOVERY_GRACE_MS);
  }
  function finishRecovery(snapshot,t){
   const attempt=snapshot?.attempt;
   if(!attempt||recovery!==attempt||attempt.round!==snapshot.round||!attempt.reconnected||!valid(t,attempt.id)||transportState(attempt.p)!=='connected')return;
   if(!freeRecoveryAllowed(attempt.id,attempt.p)){fail(t,attempt.id,'A autorização da chamada mudou. Inicie um novo teste.');return;}
   abandonRecovery();
   for(const [track,enabled] of attempt.previous)if(track.readyState!=='ended')track.enabled=enabled;
   render({call,meter,meter_enabled:meterGate,meter_balance:meterBalance});
  }
  function collabReady(){
   const tracks=remoteStream?.getTracks?.()||[];
   return !!collabButton&&!!media&&!meter&&!recovery&&!doc.hidden&&$('consent').checked&&call?.state==='accepted'&&call.my_connected&&call.peer_connected&&tracks.some(t=>t.kind==='audio'&&t.readyState!=='ended')&&tracks.some(t=>t.kind==='video'&&t.readyState!=='ended');
  }
  function setCollab(active){
   collaborative=active===true&&collabReady();
   if(!collabButton)return;
   $('stage').setAttribute?.('data-collaborative',String(collaborative));
   collabButton.setAttribute?.('aria-pressed',String(collaborative));
   collabButton.textContent=collaborative?'Voltar à chamada':'Visual colaborativo';
   collabButton.hidden=!collabReady();if(collabNote)collabNote.hidden=!collaborative;
  }
  function syncCollab(){setCollab(collaborative);}
  const valid=(t,id)=>generation===t&&!!thread&&(!id||call?.id===id);
  const status=s=>{$('status').textContent=s;};
  const clearTimer=()=>{if(timer!==null)sched.clear(timer);timer=null;};
  const rpc=async(action,id=null,sdp=null,tid=thread)=>{const r=await api.rpc('beta_rtc_action',{p_thread:tid,p_action:action,p_call:id,p_sdp:sdp});if(r.error)throw r.error;return r.data;};
  const hideAll=()=>{for(const id of actions)if(id!=='refresh')$(id).hidden=true;};
  const disable=x=>{for(const id of actions)$(id).disabled=x||(syntheticOnly&&id==='camera')||(cameraOnly&&id==='sample')||(id==='request-paid'&&(!meterGate||meterBalance<60)); $('consent').disabled=x;};
  const bestEnd=(tid,id)=>{if(tid&&id)rpc('end',id,null,tid).catch(()=>{});};
  function stopLocal(){
   abandonRecovery();cancelNegotiation?.();cancelNegotiation=null;
   const p=pc,m=media;pc=null;media=null;mode=null;negotiatedAt=0;appliedAnswer=false;appliedOffer=false;lastBytes={audio:0,video:0};
   if(p){p.ontrack=null;p.onconnectionstatechange=null;p.oniceconnectionstatechange=null;try{p.close();}catch{}}
   try{m?.cleanup?.();}catch{}stopStream(m?.stream);stopStream(remoteStream);remoteStream=null;
   local.srcObject=null;remote.srcObject=null;if(hardwareTest)remote.muted=true;local.hidden=true;remote.hidden=true;$('stage').hidden=true;
   setCollab(false);$('mute').textContent='Silenciar mic/áudio';$('pause').textContent='Pausar vídeo';
  }
  function reset(){
   const oldThread=thread,oldId=call?.id,hadMedia=!!media||!!pc||gettingMedia;generation++;clearTimer();thread=null;call=null;lastFailure=null;busy=false;gettingMedia=false;
   stopLocal();if(hadMedia)bestEnd(oldThread,oldId);panel.hidden=true;hideAll();disable(false);$('consent').checked=false;meter=null;meterGate=false;meterBalance=0;if(meterUI){$('meter').hidden=true;$('meter').textContent='';}status('');
  }
  function render(result){
   if(!result||!Object.prototype.hasOwnProperty.call(result,'call'))throw Error('invalid state');
   const c=result.call;
   if(c!==null&&(!c||typeof c.id!=='string'||!STATES.has(c.state)||typeof c.is_caller!=='boolean'||['my_ready','peer_ready','offer_sent','answer_sent','ack','my_connected','peer_connected'].some(k=>typeof c[k]!=='boolean')||(c.remote_sdp!==null&&typeof c.remote_sdp!=='string')))throw Error('invalid call');
   if(call?.id&&call.id!==c?.id&&media){stopLocal();}
   if(call&&['pending','accepted'].includes(call.state)&&(!c||!['pending','accepted'].includes(c.state)))$('consent').checked=false;
   if(c&&lastFailure&&c.id!==lastFailure.id)lastFailure=null;
   call=c;meter=result.meter?.paid===true?result.meter:null;meterGate=result.meter_enabled===true;meterBalance=Number.isInteger(result.meter_balance)?result.meter_balance:0;
   panel.hidden=false;hideAll();syncCollab();
   if(meterUI){
    $('meter').hidden=!meterGate&&!meter;
    const parts=['Saldo de teste: '+meterBalance+' moedas disponíveis.'];
    if(meter){
     const seconds=Number.isInteger(meter.seconds)?Math.max(0,Math.min(120,meter.seconds)):0;
     const time=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
     parts.push('Tempo confirmado: '+time+'.');
     if(meter.held>0)parts.push('Reserva: '+meter.held+' moedas.');
     if(c?.is_caller)parts.push((['pending','accepted'].includes(c.state)?'Consumo confirmado: ':'Débito final: ')+Number(meter.cost||0)+' moedas fictícias.');
     else parts.push((['pending','accepted'].includes(c?.state)?'Ganho estimado: ':'Ganho final: ')+Number(meter.net||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+' moedas fictícias.');
     if(!meter.started&&['pending','accepted'].includes(c?.state))parts.push('Ainda sem cobrança: aguardando mídia dos dois perfis.');
    }
    $('meter').textContent=parts.join(' ');
   }
   if(!c||!['pending','accepted'].includes(c.state)){
    stopLocal();$('request').hidden=false;if(meterUI)$('request-paid').hidden=!meterGate;
    if(lastFailure&&(!c||c.id===lastFailure.id)){status(lastFailure.message);return;}
    if(c?.state==='expired'&&c.offer_sent&&!c.answer_sent){status('A resposta da outra sessão não chegou. Mantenha este teste aberto nos dois aparelhos, sem alternar entre contas, e tente novamente.');return;}
    status(c?{ended:'Chamada de teste encerrada.',declined:'Convite recusado.',cancelled:'Convite cancelado.',expired:'Chamada expirada. Inicie um novo teste.'}[c.state]:'Nenhuma videochamada real em andamento.');return;
   }
   if(c.state==='pending'){
    status(meter?(meterUI?(c.is_caller?'Convite tarifado enviado. Aguarde o aceite.':'Convite tarifado de teste: 30 moedas fictícias/min. Quem convidou paga.'):'Convite tarifado de teste. Abra a tela dupla para continuar.'):(c.is_caller?'Convite enviado. Aguardando o outro perfil.':'Convite de videochamada gratuita recebido. Confirme a declaração para aceitar.'));
    if(c.is_caller)$('cancel').hidden=false;else{$('accept').textContent=meter?'Aceitar teste tarifado':'Aceitar';$('accept').hidden=!!meter&&!meterUI;$('decline').hidden=false;}return;
   }
   $('end').hidden=false;
   if(meter&&!meterUI){status('Abra a tela dupla para testar a cobrança fictícia.');return;}
   if(!media){
    if(lastFailure?.id===c.id){status(lastFailure.message+' Encerre e tente novamente.');return;}
    if(c.my_ready){status('Esta sessão perdeu a mídia local. Encerre e crie uma nova chamada.');return;}
    $('camera').hidden=syntheticOnly;$('sample').hidden=cameraOnly;status(cameraOnly?'Chamada aceita. Ative a câmera e o microfone quando estiver pronto.':syntheticOnly?'Chamada aceita. Inicie a mídia sintética.':'Chamada aceita. Escolha câmera/microfone ou mídia sintética.');return;
   }
   $('stage').hidden=false;local.hidden=false;remote.hidden=!remoteStream?.getTracks?.().length;
   $('mute').hidden=false;$('pause').hidden=false;$('listen').hidden=remote.hidden;
   if(recovery){
    if(!freeRecoveryAllowed(c.id,recovery.p)){fail(generation,c.id,'A autorização da chamada mudou. Inicie um novo teste.');return;}
    $('mute').hidden=true;$('pause').hidden=true;$('listen').hidden=true;recoveryMessage();return;
   }
   if(c.my_connected&&c.peer_connected)status(requestRelay?'Transmissão por relay confirmada nos dois perfis (relato dos navegadores).':'Transmissão confirmada nos dois perfis (relato dos navegadores).');
   else if(c.my_connected)status('Recebendo áudio e vídeo. Aguardando confirmação do outro perfil.');
   else if(c.peer_ready)status(requestRelay?'Conectando áudio e vídeo pelo relay de teste…':'Conectando áudio e vídeo diretamente…');
   else status('Prévia local ativa. Aguardando a outra conta escolher a mídia.');
  }
  function schedule(t){
   clearTimer();if(!valid(t)||panel.hidden||doc.hidden===true)return;
   timer=sched.set(()=>{timer=null;if(valid(t)&&!busy)perform('state');},call?.state==='accepted'?2000:5000);
  }
  function fail(t,id,message){
   if(!valid(t,id))return;
   const tid=thread;lastFailure={id,message};generation++;clearTimer();busy=false;gettingMedia=false;stopLocal();call=null;hideAll();disable(false);$('consent').checked=false;status(message);bestEnd(tid,id);schedule(generation);
  }
  function attachPeer(t,id,config=CONFIG){
   const p=makePeer(config);pc=p;remoteStream=makeRemote();for(const track of media.stream.getTracks())p.addTrack(track,media.stream);
   p.ontrack=e=>{if(!valid(t,id)||pc!==p)return;const track=e.track;if(!remoteStream.getTracks().some(x=>x.id===track.id))remoteStream.addTrack(track);remote.srcObject=remoteStream;remote.hidden=false;$('listen').hidden=!!recovery;syncCollab();try{remote.play()?.catch(()=>{});}catch{}};
   const changed=()=>{
    if(!valid(t,id)||pc!==p)return;
    const state=transportState(p);
    if(state==='dead'||(state==='interrupted'&&!freeRecoveryAllowed(id,p))){fail(t,id,requestRelay?'A conexão por relay terminou. Faça um novo teste.':'A conexão direta terminou. Faça um novo teste na mesma rede ou em outro navegador.');return;}
    if(state==='interrupted'){beginRecovery(t,id,p);return;}
    // Only a state RPC initiated AFTER recovery of the transport may restore
    // the former track flags. A pre-interruption reply may never do so.
    if(recovery){
     if(state!=='connected'){if(recovery.reconnected){recovery.reconnected=false;recovery.round++;}return;}
     recovery.reconnected=true;if(!busy)return perform('state');
    }
   };
   p.onconnectionstatechange=changed;p.oniceconnectionstatechange=changed;
   return p;
  }
  async function sendDescription(p,type,t,id){
   const desc=type==='offer'?await p.createOffer():await p.createAnswer();if(!valid(t,id)||pc!==p)return;
   await p.setLocalDescription(desc);if(!valid(t,id)||pc!==p)return;
   await waitICE(p);if(!valid(t,id)||pc!==p)return;
   const sdp=p.localDescription?.sdp;if(typeof sdp!=='string'||!sdp.includes('m=video ')||!sdp.includes('m=audio '))throw Error('invalid offer');
   // Negotiation is non-trickle: there is no later transport for ICE candidates.
   if(!/^a=candidate:[^\r\n]+/m.test(sdp)||(requestRelay&&!/^a=candidate:[^\r\n]+ typ relay(?: |\r?$)/m.test(sdp))){
    fail(t,id,requestRelay?'Não houve rota pelo retransmissor de teste. Encerre e tente novamente.':'A rede não disponibilizou uma rota para a chamada direta. Tente novamente em outra rede.');return;
   }
   const next=await rpc(type,id,sdp);if(valid(t,id)&&pc===p){negotiatedAt=now();render(next);}
  }
  async function advance(t){
   const c=call;let p=pc;if(!c||!media||c.state!=='accepted'||!c.my_ready||!c.peer_ready)return;
   const id=c.id;
   if(!p&&requestRelay){
    try{
     const cfg=relayConfig(await requestRelay(thread,id),now());
     if(!valid(t,id)||call?.state!=='accepted'||!media)return;
     p=attachPeer(t,id,cfg);
    }catch{if(valid(t,id))fail(t,id,'Relay de teste indisponível. Encerre e tente novamente.');return;}
   }
   if(!p)return;
   if(c.is_caller&&!c.offer_sent){await sendDescription(p,'offer',t,id);}
   else if(!c.is_caller&&c.remote_sdp&&!c.answer_sent&&!appliedOffer){
    await p.setRemoteDescription({type:'offer',sdp:c.remote_sdp});if(!valid(t,id)||pc!==p)return;appliedOffer=true;await sendDescription(p,'answer',t,id);
   }else if(c.is_caller&&c.remote_sdp&&!c.ack&&!appliedAnswer){
    await p.setRemoteDescription({type:'answer',sdp:c.remote_sdp});if(!valid(t,id)||pc!==p)return;appliedAnswer=true;
    const next=await rpc('ack',id);if(valid(t,id)&&pc===p)render(next);
   }
   if(!valid(t,id)||pc!==p||call?.state!=='accepted'||recovery)return;
   if(negotiatedAt&&now()-negotiatedAt>30000&&!call.my_connected){fail(t,id,'A rede não completou a transmissão de áudio e vídeo. Tente outra rede ou use a mídia sintética.');return;}
   const connected=p.connectionState==='connected'||['connected','completed'].includes(p.iceConnectionState);
   if(call.ack&&connected&&typeof p.getStats==='function'&&(!call.my_connected||(meterUI&&meter?.started&&call.peer_connected))){
    const stats=await p.getStats();if(!valid(t,id)||pc!==p)return;
    const counts=mediaBytes(stats);
    if(!call.my_connected&&receivedBoth(stats)){
     if(requestRelay){
      const route=relayRoute(stats);
      if(route==='direct'){fail(t,id,'O navegador não confirmou a rota exclusiva pelo relay. A chamada foi encerrada.');return;}
      if(route!=='relay'){status('Recebendo mídia. Aguardando a confirmação da rota pelo relay…');return;}
     }
     lastBytes=counts;const next=await rpc('connected',id);if(valid(t,id)&&pc===p)render(next);
    }
    else if(meterUI&&meter?.started&&call.my_connected&&call.peer_connected&&freshBoth(counts,lastBytes)){lastBytes=counts;const next=await rpc('meter',id);if(valid(t,id)&&pc===p)render(next);}
   }
  }
  // A pending browser/WebRTC promise must not hold the next poll indefinitely.
  // No longer server lease, extra credentials, or background capture are permitted.
  async function advanceWithDeadline(t){
   const id=call?.id,p=pc;
   if(!id||(!p&&!requestRelay)||!media||call.state!=='accepted'||!call.my_ready||!call.peer_ready){return advance(t);}
   let timerId,finish;
   const stopped=new Promise(resolve=>{finish=resolve;});
   cancelNegotiation=finish;
   timerId=sched.set(()=>{
    if(valid(t,id)&&(p?pc===p:!!requestRelay))fail(t,id,'A negociação de áudio e vídeo demorou demais. Mantenha os dois aparelhos nesta tela e tente novamente.');
    finish();
   },NEGOTIATION_DEADLINE_MS);
   try{await Promise.race([advance(t),stopped]);}
   finally{sched.clear(timerId);if(cancelNegotiation===finish)cancelNegotiation=null;}
  }
  async function perform(action){
   if(!thread||panel.hidden||busy)return;
   if(['request','request_paid','accept','accept_paid'].includes(action)&&!$('consent').checked){status('Confirme a declaração de teste antes de convidar ou aceitar.');return;}
   if(action==='request_paid'&&(!meterUI||!meterGate||meterBalance<60)){status('São necessárias 60 moedas fictícias disponíveis para reservar o teste.');return;}
   if(action==='accept_paid'&&(!meterUI||!meter))return;
   if(['request','request_paid'].includes(action))lastFailure=null;
   const t=generation,id=call?.id||null;
   const resume=action==='state'&&recovery?.reconnected&&transportState(recovery.p)==='connected'?{attempt:recovery,round:recovery.round}:null;
   clearTimer();busy=true;disable(true);
   // On end, stop capture immediately, even if the network request fails.
   if(action==='end')stopLocal();
   try{
    const result=await rpc(action,['state','request','request_paid'].includes(action)?null:id);if(!valid(t))return;
    render(result);
    if(valid(t)&&resume)finishRecovery(resume,t);
    if(valid(t))await advanceWithDeadline(t);
   }catch{if(valid(t)){const had=!!media||!!pc;if(had&&id)fail(t,id,'Conexão ou convite indisponível. Atualize e tente novamente.');else{stopLocal();call=null;hideAll();status('Conexão ou convite indisponível. Atualize e tente novamente.');}}}
   finally{if(valid(t)){busy=false;disable(false);schedule(t);}}
  }
  async function start(which){
   if((cameraOnly&&which!=='camera')||(syntheticOnly&&which!=='sample')||(meter&&(!meterUI||which!=='sample')))return;
   if(!thread||busy||call?.state!=='accepted'||call.my_ready||media||!$('consent').checked){if(thread)status('Aceite o convite e confirme a declaração antes de ativar a mídia.');return;}
   const t=generation,id=call.id;clearTimer();busy=true;gettingMedia=true;disable(true);status(which==='camera'?'Aguardando sua permissão de câmera e microfone…':'Gerando mídia sintética…');
   let m;
   try{
    m=await getMedia(which);if(!valid(t,id)){try{m.cleanup();}catch{}stopStream(m.stream);return;}
    if(!m?.stream?.getAudioTracks?.().length||!m?.stream?.getVideoTracks?.().length)throw Error('stream missing tracks');
    media=m;mode=which;local.srcObject=m.stream;local.muted=true;local.hidden=false;$('stage').hidden=false;try{local.play()?.catch(()=>{});}catch{}
    if(!requestRelay)attachPeer(t,id);
    let result;if(hardwareTest){const r=await api.rpc('beta_rtc_hardware_mark_ready',{p_thread:thread,p_call:id,p_mode:hardwarePair?'camera_pair':which});if(r.error)throw r.error;result=r.data;}else result=await rpc('ready',id);if(!valid(t,id))return;
    render(result);await advanceWithDeadline(t);
   }catch{
    if(m&&m!==media){try{m.cleanup();}catch{}stopStream(m.stream);}
    if(valid(t,id)){stopLocal();status(cameraOnly?'Não foi possível ativar câmera e microfone. Confira as permissões do navegador, encerre e tente novamente.':'Não foi possível ativar a mídia. Use o Chrome/Safari, verifique a permissão ou tente o vídeo sintético.');bestEnd(thread,id);hideAll();$('end').hidden=false;}
   }finally{if(valid(t)){busy=false;gettingMedia=false;disable(false);schedule(t);}}
  }
  async function load(id){
   reset();thread=id;const t=generation;busy=true;
   try{const r=await api.rpc('beta_rtc_ready');if(r.error||r.data!==true||!valid(t)){if(valid(t))reset();return;}
    if(hardwareTest){const h=await api.rpc(hardwarePair?'beta_rtc_pair_available':'beta_rtc_hardware_available');if(h.error||h.data!==true||!valid(t)){if(valid(t))reset();return;}}
    const result=await rpc('state');if(valid(t))render(result);
   }catch{if(valid(t))reset();}finally{if(valid(t)){busy=false;disable(false);schedule(t);}}
  }
  for(const name of ['request','accept','decline','cancel','end'])$(name).addEventListener('click',()=>{if(!$(name).hidden)return perform(name==='accept'&&meter?'accept_paid':name);});
  if(meterUI)$('request-paid').addEventListener('click',()=>{if(!$('request-paid').hidden&&!$('request-paid').disabled)return perform('request_paid');});
  $('refresh').addEventListener('click',()=>perform('state'));
  for(const name of ['camera','sample'])$(name).addEventListener('click',()=>{if(!$(name).hidden)return start(name);});
  $('mute').addEventListener('click',()=>{if(!media||recovery)return;const tracks=media.stream.getAudioTracks();const enable=tracks.every(x=>!x.enabled);for(const x of tracks)x.enabled=enable;$('mute').textContent=enable?'Silenciar mic/áudio':'Ativar mic/áudio';});
  $('pause').addEventListener('click',()=>{if(!media||recovery)return;const tracks=media.stream.getVideoTracks();const enable=tracks.every(x=>!x.enabled);for(const x of tracks)x.enabled=enable;$('pause').textContent=enable?'Pausar vídeo':'Retomar vídeo';});
  if(collabButton)collabButton.addEventListener('click',()=>{if(collabReady())setCollab(!collaborative);else setCollab(false);});
  $('consent').addEventListener('change',()=>{if(recovery&&!$('consent').checked)fail(generation,recovery.id,'Consentimento retirado. A chamada foi encerrada.');else syncCollab();});
  $('listen').addEventListener('click',async()=>{if(recovery||!remote.srcObject)return;remote.muted=false;try{await remote.play();}catch{status('Toque novamente para iniciar a reprodução.');}});
  function background(){
   clearTimer();if(media||pc||gettingMedia){const oldThread=thread,oldId=call?.id;generation++;busy=false;gettingMedia=false;stopLocal();call=null;hideAll();disable(false);status('A transmissão foi interrompida ao sair da tela. Atualize para começar de novo.');bestEnd(oldThread,oldId);}
  }
  doc.addEventListener?.('visibilitychange',()=>{if(doc.hidden===true)background();else if(thread&&!busy&&!panel.hidden)perform('state');});
  root.addEventListener?.('pagehide',background);
  reset();return {reset,load};
 }
 if(typeof module==='object'&&module.exports)module.exports={createRTC,receivedBoth,mediaBytes,freshBoth,CONFIG,NEGOTIATION_DEADLINE_MS,relayConfig,relayRoute,cameraConstraints,RECOVERY_GRACE_MS};else root.BaboBetaRTC={mount:createRTC};
})(typeof window==='object'?window:globalThis);
