const betaOrigin='https://69-babo-beta.viniciosenaig0.workers.dev';
const betaApi='https://qbqwppcpihcunmdbcodv.supabase.co';
const orderId=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export function simulationHandler({env, fetcher=fetch}) {
  return async request => {
    const origin=request.headers.get('origin');
    const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','vary':'origin',
      ...(origin===betaOrigin?{'access-control-allow-origin':betaOrigin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type, x-client-info'}:{})};
    const response=(status,value)=>new Response(JSON.stringify(value),{status,headers});
    if(origin && origin!==betaOrigin)return response(403,{error:'beta_origin_required'});
    if(env('SUPABASE_URL')!==betaApi||env('BABO_MONETIZATION_SIM_ENABLED')!=='true')return response(404,{error:'simulation_disabled'});
    if(request.method==='OPTIONS'&&origin===betaOrigin)return new Response(null,{status:204,headers});
    if(request.method!=='POST')return response(405,{error:'method_not_allowed'});
    if(request.headers.get('content-type')?.split(';')[0]?.trim()!=='application/json')return response(415,{error:'json_required'});
    const auth=request.headers.get('authorization')||'';
    if(!/^Bearer [^\s,]{25,4000}$/i.test(auth))return response(401,{error:'authentication_required'});
    const publicKey=env('SUPABASE_ANON_KEY'),serviceKey=env('SUPABASE_SERVICE_ROLE_KEY');
    if(!publicKey||!serviceKey)return response(404,{error:'simulation_disabled'});
    try {
      if(Number(request.headers.get('content-length'))>256)return response(413,{error:'body_too_large'});
      const reader=request.body?.getReader();
      if(!reader)return response(400,{error:'invalid_order'});
      let size=0, body='';
      const decoder=new TextDecoder('utf-8',{fatal:true});
      while(true){
        const {done,value}=await reader.read();
        if(done){body+=decoder.decode();break;}
        size+=value.byteLength;
        if(size>256){await reader.cancel();return response(413,{error:'body_too_large'});}
        body+=decoder.decode(value,{stream:true});
      }
      let p;
      try { p=JSON.parse(body); } catch { return response(400,{error:'invalid_order'}); }
      if(!p||Object.keys(p).length!==1||typeof p.order_id!=='string'||!orderId.test(p.order_id))
        return response(400,{error:'invalid_order'});
      const id=p.order_id.toLowerCase();
      const rpc=(name,apikey,authorization,args)=>fetcher(betaApi+'/rest/v1/rpc/'+name,{
        method:'POST',redirect:'error',headers:{apikey,authorization,'content-type':'application/json'},
        body:JSON.stringify(args),signal:AbortSignal.timeout(8000)
      });
      // The beta admin RPC validates the signed JWT and current invite/owner and AAL2 state server-side.
      // The service-role credential is never used unless that call authorizes this subject.
      const access=await rpc('beta_mon_admin_overview',publicKey,auth,{});
      if(access.status===401||access.status===403)return response(access.status,{error:'admin_mfa_required'});
      if(!access.ok)return response(503,{error:'simulation_unavailable'});
      // This only extracts the already-authenticated caller for the second, atomic MFA check.
      // The REST gateway and admin RPC above, not decoding, authenticate the token.
      let actor;
      try {
        const parts=auth.slice(7).split('.');
        if(parts.length!==3)throw Error();
        const decoded=JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')));
        if(decoded.role!=='authenticated'||decoded.aal!=='aal2'||!orderId.test(decoded.sub)||!orderId.test(decoded.session_id))throw Error();
        actor={p_admin:decoded.sub,p_admin_session:decoded.session_id};
      } catch { return response(403,{error:'admin_mfa_required'}); }
      const overview=await access.json();
      if(!Array.isArray(overview?.orders))return response(403,{error:'admin_mfa_required'});
      const order=overview.orders.find(o=>String(o.id).toLowerCase()===id);
      if(!order||!Number.isSafeInteger(order.cents)||order.cents<=0)return response(404,{error:'order_not_found'});
      if(!['pending_payment','pending_review','active','scheduled','expired'].includes(order.status))
        return response(409,{error:'order_not_eligible'});
      const out=await rpc('beta_mon_confirm_simulated',serviceKey,'Bearer '+serviceKey,{
        p_order:id,p_payment_ref:'QA-'+id,p_cents:order.cents,...actor
      });
      if(!out.ok)return response(out.status===409||out.status===400?409:503,{error:'simulation_not_settled'});
      return response(200,{simulated:true,order:await out.json()});
    } catch { return response(503,{error:'simulation_unavailable'}); }
  };
}
