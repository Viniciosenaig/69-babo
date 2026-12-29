'use strict';
(function(root){
 function mount(api,doc,scheduler=root){
  const shelf=doc.getElementById('mon-placement'),ads=doc.getElementById('mon-ads');
  const boosts=doc.getElementById('mon-boosts'),badge=doc.getElementById('mon-badge');
  if(!shelf||!ads||!boosts||!badge)return null;
  const previewButton=doc.getElementById('mon-vip-preview'),previewStage=doc.getElementById('mon-vip-stage');
  let revision=0, timer=null, account=null, canPreview=false;
  const validity=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});
  function clearPreview(){
   canPreview=false;
   if(previewButton)previewButton.hidden=true;
   if(previewStage){previewStage.hidden=true;previewStage.replaceChildren();}
  }
  function clear(){
   clearPreview();
   ads.replaceChildren();boosts.replaceChildren();
   badge.hidden=true;badge.textContent='';badge.classList.remove('mon-diamond','mon-gold');shelf.hidden=true;
  }
  function reset(){
   revision++;account=null;
   if(timer!==null)scheduler.clearTimeout(timer);
   timer=null;clear();
  }
  function fill(list,rows,disclosure){
   let earliest=Infinity;
   for(const row of Array.isArray(rows)?rows.slice(0,12):[]){
    if(!row||typeof row.subject!=='string'||typeof row.ends_at!=='string'||!(Date.parse(row.ends_at)>Date.now()))continue;
    if(disclosure==='Perfil impulsionado'&&!/^@[a-z0-9_]{3,24}$/.test(row.subject))continue;
    const li=doc.createElement('li'),name=doc.createElement('strong'),label=doc.createElement('small');
    name.textContent=row.subject.slice(0,100);label.textContent=disclosure;
    const end=Date.parse(row.ends_at),time=doc.createElement('time');
    time.className='mon-validity';time.textContent='Até '+validity.format(end)+' (Brasília)';time.dateTime=new Date(end).toISOString();
    if(disclosure==='Perfil impulsionado'){
     const paid=doc.createElement('small');paid.className='mon-paid-label';paid.textContent='Destaque patrocinado';
     li.append(name,label,paid,time);
    }else li.append(name,label,time);
    list.append(li);earliest=Math.min(earliest,end);
   }
   list.hidden=!list.children.length;
   return earliest;
  }
  async function refresh(uid){
   if(!uid){reset();return;}
   if(uid!==account){reset();account=uid;}
   if(timer!==null)scheduler.clearTimeout(timer);
   timer=null;
   const run=++revision;
   clear();
   if(doc.hidden)return false;
   try {
    const [p,b]=await Promise.all([api.rpc('beta_mon_placements'),api.rpc('beta_mon_benefits')]);
    if(run!==revision||account!==uid||doc.hidden)return;
    clear();
    if(p.error||b.error||!Array.isArray(b.data)||!p.data)return;
    const adsEnd=fill(ads,b.data.includes('no_ads')?[]:p.data.ads,'Patrocinado');
    const boostEnd=fill(boosts,p.data.boosts,'Perfil impulsionado');
    shelf.hidden=!ads.children.length&&!boosts.children.length;
    if(b.data.includes('vip_badge')){
     const diamond=b.data.includes('live_entrance');
     badge.textContent=diamond?'VIP Diamond':'VIP Gold';
     badge.classList.add(diamond?'mon-diamond':'mon-gold');badge.hidden=false;
     canPreview=diamond&&!!previewButton&&!!previewStage&&!doc.hidden;
     if(previewButton)previewButton.hidden=!canPreview;
    }
    // Remove expired placements at their own deadline, not up to 30s later.
    // The periodic server check still verifies VIP entitlements and revocations.
    const delay=Math.max(1,Math.min(30000,adsEnd-Date.now(),boostEnd-Date.now()));
    timer=scheduler.setTimeout(()=>{if(run!==revision||account!==uid)return;timer=null;clear();if(!doc.hidden)void refresh(uid);},delay);
    return canPreview;
   }catch{if(run===revision)clear();return false;}
  }
  if(previewButton&&previewStage)previewButton.addEventListener('click',async()=>{
   const uid=account;
   if(!uid||!canPreview||doc.hidden)return;
   // A new server check is required for each local preview; no event is published.
   if(await refresh(uid)!==true||account!==uid||!canPreview||doc.hidden)return;
   const panel=doc.createElement('div'),symbol=doc.createElement('span'),copy=doc.createElement('div');
   const title=doc.createElement('strong'),subtitle=doc.createElement('small');
   panel.className='aurora-vip-entrance';symbol.className='aurora-vip-symbol';symbol.textContent='◆';symbol.setAttribute('aria-hidden','true');
   title.textContent='VIP Diamond chegou à LIVE';subtitle.textContent='Prévia local · sem transmissão';
   copy.append(title,subtitle);panel.append(symbol,copy);previewStage.replaceChildren(panel);previewStage.hidden=false;
  });
  clearPreview();
  doc.addEventListener('visibilitychange',()=>{
   if(doc.hidden){revision++;if(timer!==null)scheduler.clearTimeout(timer);timer=null;clear();}
   else if(account)void refresh(account);
  });
  return {refresh,reset};
 }
 root.BaboBetaMonPlacement={mount};
})(globalThis);
