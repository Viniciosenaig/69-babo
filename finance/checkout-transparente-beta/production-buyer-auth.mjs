// Canonical session verification. No caller-supplied buyer ID, role, email, or eligibility.
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const jwt=/^[A-Za-z0-9_-]{16,4096}\.[A-Za-z0-9_-]{16,4096}\.[A-Za-z0-9_-]{16,1024}$/;
export function makeProductionBuyerVerifier({authOrigin,publicAuthKey,eligibility,transport=fetch,clock=Date.now}={}){
 const on=typeof authOrigin==='string'&&/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(authOrigin)&&typeof publicAuthKey==='string'&&publicAuthKey.length>20;
 return async req=>{
  if(!on)return null;
  const a=req.headers.get('authorization')??'';
  if(!a.startsWith('Bearer ')||!jwt.test(a.slice(7)))return null;
  const token=a.slice(7);
  const res=await transport(authOrigin+'/auth/v1/user',{headers:{Authorization:a,apikey:publicAuthKey,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000)});
  if(res.status!==200)return null;
  const u=await res.json();
  // The identity service has verified this exact bearer before we inspect its session claims.
  const raw=token.split('.')[1].replaceAll('-','+').replaceAll('_','/');
  const c=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw),v=>v.charCodeAt(0))));
  if(!uuid.test(u?.id??'')||u.is_anonymous===true||!u.email_confirmed_at||!uuid.test(c?.session_id??'')||
   c?.iss!==authOrigin+'/auth/v1'||c.sub!==u.id||c.role!=='authenticated'||!Number.isFinite(c.exp)||c.exp*1000<=clock())
    return null;
  const eligible=await eligibility({buyerId:u.id,sessionId:c.session_id});
  if(eligible!==true)return null;
  return {id:u.id,email:u.email,sessionId:c.session_id,confirmed:true,eligible:true};
 };
}
