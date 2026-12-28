'use strict';
(function(root){
 function mount(api,doc,scheduler=root){
  const $=id=>doc.getElementById('aurora-event-'+id);
  if(!$('section'))return null;
  const format=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});
  const node=(tag,value)=>{const el=doc.createElement(tag);el.textContent=value;return el;};
  const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
  let uid=null,revision=0,session=0,timer=null,busy=false,allowed=false,pending=null,managed=new Set(),campaigns=new Set();
  function clear(){allowed=false;managed.clear();campaigns.clear();$('section').hidden=true;$('admin').hidden=true;$('list').replaceChildren();$('managed').replaceChildren();$('campaign').replaceChildren();$('title').value='';$('start').value='';$('status').textContent='';}
  function stop(){if(timer!==null)scheduler.clearTimeout(timer);timer=null;}
  function reset(){stop();revision++;session++;uid=null;busy=false;pending=null;clear();}
  function eventRow(item,admin){
   if(!uuid(item?.id)||typeof item.title!=='string'||typeof item.sponsor!=='string'||!Number.isFinite(Date.parse(item.starts_at))||!(Date.parse(item.ends_at)>Date.now()))return;
   const row=node('article','');row.className='aurora-event-card';
   const name=node('strong',item.title.slice(0,80));const info=node('p',format.format(new Date(item.starts_at))+' · horário de Brasília');
   const sponsor=node('small','Patrocinado · '+item.sponsor.slice(0,80));row.append(name,info,sponsor);
   if(admin){managed.add(item.id);const button=node('button','Cancelar ensaio');button.type='button';button.className='secondary';button.addEventListener('click',()=>mutate('cancel',{p_event:item.id}));row.append(button);}
   return row;
  }
  async function refresh(user=uid){
   if(!user){reset();return;}
   if(user!==uid){reset();uid=user;}
   stop();const token=++revision;
   try{
    const res=await api.rpc('beta_aurora_events',{p_action:'list'});
    if(token!==revision||uid!==user)return;
    if(res.error||!res.data||!Array.isArray(res.data.events)){clear();return;}
    const data=res.data;allowed=data.can_manage===true;
    const oldCampaign=$('campaign').value;
    $('list').replaceChildren();$('managed').replaceChildren();$('campaign').replaceChildren();managed.clear();campaigns.clear();
    for(const item of data.events.slice(0,25)){const row=eventRow(item,false);if(row)$('list').append(row);}
    $('admin').hidden=!allowed;
    if(allowed){
     for(const item of Array.isArray(data.campaigns)?data.campaigns.slice(0,50):[]){if(!uuid(item?.id)||typeof item.subject!=='string')continue;const opt=node('option',item.subject.slice(0,80));opt.value=item.id;$('campaign').append(opt);campaigns.add(item.id);}
     if(campaigns.has(oldCampaign))$('campaign').value=oldCampaign;
     for(const item of Array.isArray(data.managed)?data.managed.slice(0,50):[]){const row=eventRow(item,true);if(row)$('managed').append(row);}
     // Recover a committed request even if its campaign disappeared from the available list.
     const uncertain=pending;
     if(uncertain){
      try{
       const lookup=await api.rpc('beta_aurora_events',{p_action:'lookup',p_request:uncertain.request});
       if(token!==revision||uid!==user||pending!==uncertain)return;
       if(!lookup.error&&lookup.data?.simulated===true){
        if(lookup.data.found===true&&uuid(lookup.data.id)){
         pending=null;$('title').value='';$('start').value='';
         $('status').textContent=lookup.data.cancelled===true?'Solicitação localizada; o evento foi cancelado.':'Agendamento localizado e confirmado. Nenhum envio duplicado.';
        }else if(lookup.data.found===false&&!campaigns.has(uncertain.order)){
         pending=null;$('title').value='';$('start').value='';
         $('status').textContent='Solicitação não localizada; a campanha não está mais disponível. Revise a agenda antes de novo agendamento.';
        }
       }
      }catch{if(token!==revision||uid!==user)return;}
     }
    }
    $('schedule').disabled=!allowed||campaigns.size===0||busy;
    $('section').hidden=!allowed&&!$('list').children.length;
    timer=scheduler.setTimeout(()=>{if(!doc.hidden)void refresh(uid);else clear();},30000);
   }catch{if(token===revision)clear();}
  }
  async function mutate(action,args){
   if(!uid||!allowed||busy)return;
   if(action==='cancel'&&!managed.has(args.p_event))return;
   if(action==='schedule'&&!campaigns.has(args.p_order))return;
   const account=uid,scope=session;busy=true;$('schedule').disabled=true;
   try{
    const r=await api.rpc('beta_aurora_events',{p_action:action,...args});
    if(uid!==account||session!==scope)return;
    if(r.error||r.data?.simulated!==true)throw Error('not confirmed');
    if(action==='schedule'){pending=null;$('title').value='';$('start').value='';}
    $('status').textContent='Ensaio registrado. Nenhuma transmissão ou cobrança.';
    await refresh(account);
   }catch{if(uid===account&&session===scope){$('status').textContent='Não confirmado. Atualize e repita a mesma solicitação.';await refresh(account);}}
   finally{if(uid===account&&session===scope){busy=false;$('schedule').disabled=!allowed||campaigns.size===0;}}
  }
  $('refresh').addEventListener('click',()=>refresh());
  $('form').addEventListener('submit',e=>{
   e.preventDefault();if(!uid||!allowed||busy)return;
   const title=$('title').value.trim(),order=$('campaign').value,raw=$('start').value;
   // datetime-local is explicitly São Paulo time (UTC-03), independent of device timezone.
   const start=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)?raw+':00-03:00':'';
   if(!campaigns.has(order)||title.length<3||title.length>80||!Number.isFinite(Date.parse(start))||Date.parse(start)<Date.now()+300000){$('status').textContent='Preencha campanha, título e horário futuro de Brasília.';return;}
   const key=JSON.stringify([order,title,start]);
   if(pending&&pending.key!==key){$('status').textContent='Uma solicitação aguarda confirmação. Repita os mesmos dados.';return;}
   if(!pending)pending={key,order,request:scheduler.crypto.randomUUID()};
   return mutate('schedule',{p_order:order,p_title:title,p_start:start,p_request:pending.request});
  });
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden){stop();revision++;clear();}else if(uid)void refresh(uid);});
  reset();return {refresh,reset};
 }
 if(typeof module==='object'&&module.exports)module.exports={mount};else root.BaboBetaEvents={mount};
})(typeof window==='object'?window:globalThis);
