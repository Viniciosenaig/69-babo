import {mountPixAdminBeta} from './pix-admin-beta.mjs';

// Standalone fixture adapter. No automatic startup, remote host, or live transport.
export function mountPixAdminFixture({root,enabled=false,location=globalThis.location,
  getSessionToken,subscribeLogout,fetchImpl=globalThis.fetch}={}){
 if(enabled!==true)return ()=>{};
 if(!root||typeof getSessionToken!=='function'||typeof subscribeLogout!=='function'||typeof fetchImpl!=='function')throw Error('Configuração de teste inválida');
 const base=new URL(location.origin);
 if(base.origin!==location.origin||!((base.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(base.hostname))||
    (base.protocol==='https:'&&base.hostname.endsWith('.test'))))throw Error('Painel de teste bloqueado neste endereço');
 const endpoint=new URL('/admin/transactions',base).href;
 let active=true,dispose=()=>{},unsubscribe=()=>{};
 function stop(){if(!active)return;active=false;dispose();unsubscribe();}
 const unsub=subscribeLogout(stop);
 if(typeof unsub!=='function'){stop();throw Error('Sessão de teste inválida');}
 unsubscribe=unsub;
 if(!active){unsubscribe();return stop;}
 try{
  dispose=mountPixAdminBeta({root,environment:'sandbox',readTransactions:async({signal})=>{
   const token=await getSessionToken();
   if(!active||signal.aborted||typeof token!=='string'||!/^[A-Za-z0-9._~-]{1,8192}$/.test(token))return new Response(null,{status:401});
   return fetchImpl(endpoint,{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
    headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal});
  }});
 }catch(error){stop();throw error;}
 return stop;
}
