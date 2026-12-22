/* A visual greeting, not an authentication gate. Nothing is stored except a session marker. */
(()=> {
 const el=document.getElementById('baboLaunchSplash');
 if(!el||window.BaboRecoveryRedirecting||location.hash)return;
 const explicit=location.search==='?abertura=1';
 const installed=window.matchMedia?.('(display-mode: standalone)').matches===true||navigator.standalone===true;
 if(!explicit&&(!installed||location.search))return;
 if(!['/','/index','/index.html'].includes(location.pathname))return;
 const key='babo-launch-art-shown';
 if(!explicit){
  try{if(sessionStorage.getItem(key))return;sessionStorage.setItem(key,'1');}catch{/* Storage can be unavailable; the timed artwork still cannot block access. */}
 }
 el.hidden=false;
 const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
 let finished=false;
 const dismiss=()=>{if(finished)return;finished=true;el.hidden=true;el.classList.remove('launch-leaving');};
 window.addEventListener('pagehide',dismiss,{once:true});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)dismiss();});
 window.addEventListener('pointerdown',dismiss,{once:true,capture:true});
 const fade=()=>{if(finished)return;if(reduced){dismiss();return;}el.classList.add('launch-leaving');setTimeout(dismiss,160);};
 setTimeout(fade,reduced?100:740);
 setTimeout(dismiss,1000);
})();
