'use strict';
(function(root){
 const states=new Set(['pending','active','ended','declined','cancelled','expired']);
 const duration=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 const num=n=>Number(n).toLocaleString('pt-BR',{maximumFractionDigits:2});
 function createCallLab(api,doc,scheduler={set:(fn,ms)=>setTimeout(fn,ms),clear:id=>clearTimeout(id)}){
  const $=id=>doc.getElementById('call-lab-'+id);
  const panel=$('panel'),actions=['request','accept','decline','cancel','end'],buttons=[...actions,'refresh'];
  let generation=0,thread=null,timer=null,busy=false,current=null;
  const valid=t=>t===generation&&!!thread;
  const rpc=async(name,args)=>{const r=await api.rpc(name,args);if(r.error)throw r.error;return r.data;};
  const hideActions=()=>{for(const id of actions)$(id).hidden=true;};
  const disable=flag=>{for(const id of buttons)$(id).disabled=flag;};
  const clearTimer=()=>{if(timer!==null)scheduler.clear(timer);timer=null;};
  function reset(){
   generation++;clearTimer();thread=null;current=null;busy=false;panel.hidden=true;hideActions();disable(false);
   $('status').textContent='';$('balance').textContent='';$('time').textContent='00:00';$('cost').textContent='';$('stage').hidden=true;
  }
  function render(result){
   if(!result||!Number.isFinite(Number(result.test_coins))||Number(result.test_coins)<0||!Number.isFinite(Number(result.earned_test_coins)))throw Error('invalid balance');
   const c=result.call;
   if(c!==null&&(!c||typeof c.id!=='string'||!states.has(c.state)||typeof c.is_caller!=='boolean'||!Number.isInteger(c.seconds)||c.seconds<0||c.seconds>120||!Number.isInteger(c.estimated_coins)||c.estimated_coins<0||c.estimated_coins>60||!Number.isInteger(c.charged_coins)||c.charged_coins<0||c.charged_coins>60||!Number.isFinite(Number(c.creator_coins))))throw Error('invalid call');
   current=c;panel.hidden=false;hideActions();$('stage').hidden=c?.state!=='active';
   $('balance').textContent=num(result.test_coins)+' moedas fictícias de chamada · '+num(result.earned_test_coins)+' recebidas líquidas';
   $('time').textContent=duration(c?.seconds||0);$('cost').textContent='';
   if(c===null){$('status').textContent='Nenhuma chamada em andamento.';$('request').hidden=false;return;}
   if(c.state==='pending'){
    $('status').textContent=c.is_caller?'Convite enviado. Aguardando a outra conta aceitar.':'Você recebeu um convite de chamada simulada. Aceitar inicia o cronômetro.';
    if(c.is_caller)$('cancel').hidden=false;else{$('accept').hidden=false;$('decline').hidden=false;}
   }else if(c.state==='active'){
    $('status').textContent='Ensaio em andamento. Câmera e microfone continuam desligados.';
    $('cost').textContent=c.is_caller?'Estimativa a pagar: '+num(c.estimated_coins)+' moedas fictícias':'Estimativa líquida a receber: '+num(c.estimated_coins*.30)+' moedas fictícias';
    $('end').hidden=false;
   }else{
    $('status').textContent={ended:'Ensaio encerrado.',declined:'Convite recusado.',cancelled:'Convite cancelado.',expired:'Convite expirado.'}[c.state];
    if(c.state==='ended')$('cost').textContent=c.is_caller?'Pago: '+num(c.charged_coins)+' moedas fictícias':'Recebido líquido: '+num(c.creator_coins)+' moedas fictícias';
    else $('cost').textContent='Nenhuma moeda debitada.';
    $('request').hidden=false;
   }
  }
  function schedule(t){
   clearTimer();if(!valid(t)||panel.hidden||doc.hidden===true)return;
   timer=scheduler.set(()=>{timer=null;if(valid(t)&&!busy)perform('state');},6000);
  }
  async function perform(action){
   if(!thread||busy||panel.hidden)return;
   const t=generation,id=thread,c=current;clearTimer();busy=true;disable(true);
   try{
    const args={p_thread:id,p_action:action,p_call:action==='state'||action==='request'?null:c?.id||null};
    const result=await rpc('beta_call_action',args);
    if(valid(t))render(result);
   }catch{
    if(valid(t)){current=null;hideActions();$('stage').hidden=true;$('time').textContent='00:00';$('cost').textContent='';$('balance').textContent='';$('status').textContent='Ensaio indisponível ou saldo insuficiente. Atualize para verificar antes de tentar novamente.';}
   }finally{if(valid(t)){busy=false;disable(false);schedule(t);}}
  }
  async function load(id){
   reset();thread=id;const t=generation;busy=true;
   try{
    const ready=await rpc('beta_call_ready');if(!valid(t)||ready!==true){if(valid(t))reset();return;}
    const result=await rpc('beta_call_action',{p_thread:id,p_action:'state',p_call:null});
    if(valid(t))render(result);
   }catch{if(valid(t))reset();}
   finally{if(valid(t)){busy=false;disable(false);schedule(t);}}
  }
  for(const id of actions)$(id).addEventListener('click',()=>{if(!$(id).hidden)return perform(id);});
  $('refresh').addEventListener('click',()=>perform('state'));
  doc.addEventListener?.('visibilitychange',()=>{if(doc.hidden===true)clearTimer();else if(thread&&!busy&&!panel.hidden)perform('state');});
  reset();return {reset,load};
 }
 if(typeof module==='object'&&module.exports)module.exports={createCallLab,duration};else root.BaboBetaCallLab={mount:createCallLab};
})(typeof window==='object'?window:globalThis);
