'use strict';
(()=>{
 // Some Auth configurations return the recovery email to the allowed home
 // or account page. Forward only the recovery fragment, never to another host.
 const hash=new URLSearchParams(location.hash.slice(1));
 const query=new URLSearchParams(location.search);
 if(hash.get('type')==='recovery'){
   window.BaboRecoveryRedirecting=true;
   location.replace(hash.get('access_token')&&hash.get('refresh_token')&&!hash.has('error')
     ? '/recuperar'+location.hash : '/recuperar?estado=link-invalido');
 }else if(hash.get('error_code')==='otp_expired'||query.get('error_code')==='otp_expired'){
   window.BaboRecoveryRedirecting=true;
   location.replace('/recuperar?estado=link-invalido');
 }
})();
