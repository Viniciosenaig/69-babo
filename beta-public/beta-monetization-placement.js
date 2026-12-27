'use strict';
(function(root){
 function mount(api,doc,scheduler=root){
  const shelf=doc.getElementById('mon-placement'),ads=doc.getElementById('mon-ads');
  const boosts=doc.getElementById('mon-boosts'),badge=doc.getElementById('mon-badge');
  if(!shelf||!ads||!boosts||!badge)return null;
  let revision=0, timer=null, account=null;
  function clear(){
   ads.replaceChildren();boosts.replaceChildren();
   badge.hidden=true;badge.textContent='';badge.classList.remove('mon-diamond','mon-gold');shelf.hidden=true;
  }
  function reset(){
   revision++;account=null;
   if(timer!==null)scheduler.clearTimeout(timer);
   timer=null;clear();
  }
  function fill(list,rows,disclosure){
   for(const row of Array.isArray(rows)?rows.slice(0,12):[]){
    if(!row||typeof row.subject!=='string'||typeof row.ends_at!=='string'||!(Date.parse(row.ends_at)>Date.now()))continue;
    if(disclosure==='Perfil impulsionado'&&!/^@[a-z0-9_]{3,24}$/.test(row.subject))continue;
    const li=doc.createElement('li'),name=doc.createElement('strong'),label=doc.createElement('small');
    name.textContent=row.subject.slice(0,100);label.textContent=disclosure;
    li.append(name,label);list.append(li);
   }
   list.hidden=!list.children.length;
  }
  async function refresh(uid){
   if(!uid){reset();return;}
   if(uid!==account){reset();account=uid;}
   if(timer!==null)scheduler.clearTimeout(timer);
   timer=null;
   const run=++revision;
   try {
    const [p,b]=await Promise.all([api.rpc('beta_mon_placements'),api.rpc('beta_mon_benefits')]);
    if(run!==revision||account!==uid)return;
    clear();
    if(p.error||b.error||!Array.isArray(b.data)||!p.data)return;
    fill(ads,b.data.includes('no_ads')?[]:p.data.ads,'Patrocinado');
    fill(boosts,p.data.boosts,'Perfil impulsionado');
    shelf.hidden=!ads.children.length&&!boosts.children.length;
    if(b.data.includes('vip_badge')){
     const diamond=b.data.includes('live_entrance');
     badge.textContent=diamond?'VIP Diamond':'VIP Gold';
     badge.classList.add(diamond?'mon-diamond':'mon-gold');badge.hidden=false;
    }
    timer=scheduler.setTimeout(()=>{clear(); if(!doc.hidden)void refresh(uid);},30000);
   }catch{if(run===revision)clear();}
  }
  doc.addEventListener('visibilitychange',()=>{if(!doc.hidden&&account)void refresh(account);});
  return {refresh,reset};
 }
 root.BaboBetaMonPlacement={mount};
})(globalThis);
