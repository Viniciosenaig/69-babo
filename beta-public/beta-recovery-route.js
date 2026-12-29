'use strict';
(function(){
 // Supabase can return to the allowed beta homepage when the recovery route
 // is absent from Redirect URLs. Keep credentials in the same-origin fragment.
 const params=new URLSearchParams(location.hash.slice(1));
 if(params.get('type')==='recovery'){
  window.BaboBetaRecoveryRedirecting=true;
  if(params.get('access_token')&&params.get('refresh_token')&&!params.has('error')){
   location.replace('/recuperar'+location.hash);
  }else{
   location.replace('/recuperar?estado=link-invalido');
  }
 }else if(params.get('error_code')==='otp_expired'){
  // A used or expired signup/recovery link is not an authenticated callback.
  // Do not initialize the login client with this invalid auth result.
  window.BaboBetaRecoveryRedirecting=true;
  location.replace('/recuperar?estado=link-invalido');
 }
})();
