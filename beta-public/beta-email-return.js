'use strict';
(function(){
 const slot=new URLSearchParams(location.search||'').get('sessao');
 const explicitSlot=slot==='1'||slot==='2'?slot:null;
 const params=new URLSearchParams((location.hash||'').slice(1));
 const path=(location.pathname||'').match(/^\/acesso-email-([12])(?:\.html|\/)?$/);
 const markerKey='69babo-beta-email-return';
 const validMagic=(params.get('type')==='magiclink'||params.get('type')==='email')&&!!params.get('access_token')&&!!params.get('refresh_token')&&!params.has('error')&&!params.has('error_code');
 const invalid=(n)=>{window.BaboBetaEmailRedirecting=true;location.replace('/?sessao='+n+'&email_status=link-invalido');};
 if(path){
  const n=path[1];window.BaboBetaEmailRedirecting=true;
  if(!validMagic){invalid(n);return;}
  try{sessionStorage.setItem(markerKey,n);}catch{invalid(n);return;}
  // The marker is scoped to this tab; no credential is stored in it. The SDK
  // consumes credentials only in the correct session's client on the home page.
  location.replace('/?sessao='+n+'&via=email'+location.hash);
  return;
 }
 const magic=params.get('type')==='magiclink'||params.get('type')==='email';
 const via=new URLSearchParams(location.search||'').get('via')==='email';
 if(magic||via){
  let matched=false;
  try{matched=!!explicitSlot&&sessionStorage.getItem(markerKey)===explicitSlot;sessionStorage.removeItem(markerKey);}catch{}
  if(via&&matched&&validMagic){window.BaboBetaEmailCallbackAccepted=true;return;}
  // The SDK removes credentials after successful login; refreshing that page
  // must not trigger an invalid-link message.
  if(via&&explicitSlot&&!location.hash)return;
  // Never consume a magic link fallback at the homepage, potentially overwriting slot 1.
  if(magic||params.has('access_token')||params.has('refresh_token')||params.has('error'))invalid(explicitSlot||'1');
  else if(via)invalid(explicitSlot||'1');
  return;
 }
 // Legitimate signup/invite/email-change/recovery flows are handled normally.
 // An untyped token pair is not sufficient to identify a legitimate callback.
 if(params.has('access_token')&&!['signup','invite','email_change','recovery'].includes(params.get('type')))invalid(explicitSlot||'1');
})();
