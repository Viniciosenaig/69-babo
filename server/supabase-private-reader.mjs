// Candidate-only Storage GET adapter. Uses the participant's own JWT and a publishable key.
// The official restrictive Storage policies stay authoritative; there is NO service-role bypass.
import {createHash} from 'node:crypto';
import {validateStorageDescriptor} from './private-chat-storage.mjs';
const fail=()=>new Error('Objeto privado indisponível.');
export function createSupabasePrivateReader({enabled=false,projectRef,publishableKey,fetchImpl=fetch}={}){
 if(enabled===true&&(!/^[a-z0-9]{20}$/.test(projectRef)||typeof publishableKey!=='string'||!/^sb_publishable_[a-zA-Z0-9_-]{8,}$/.test(publishableKey)||typeof fetchImpl!=='function'))throw fail();
 return Object.freeze({async read(descriptor,context){
  if(enabled!==true)throw fail();
  const d=validateStorageDescriptor(descriptor),credential=context?.credential;
  if(!d.storageName||!d.ownerId||typeof credential!=='string'||credential.length>8192||!/^[-_a-zA-Z0-9]+\.[-_a-zA-Z0-9]+\.[-_a-zA-Z0-9]+$/.test(credential))throw fail();
  const target='https://'+projectRef+'.supabase.co/storage/v1/object/authenticated/'+d.bucket+'/'+d.storageName.split('/').map(encodeURIComponent).join('/');
  let reader;
  try{
   const res=await fetchImpl(target,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{apikey:publishableKey,authorization:'Bearer '+credential,accept:d.mime}});
   if(res.status!==200||res.redirected||(res.url&&res.url!==target)||!res.body||(res.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()!==d.mime){await res.body?.cancel().catch(()=>{});throw fail();}
   const advertised=res.headers.get('content-length');
   if(advertised!==null&&(!/^\d+$/.test(advertised)||Number(advertised)!==d.size)){await res.body.cancel().catch(()=>{});throw fail();}
   reader=res.body.getReader();
   const bytes=Buffer.alloc(d.size);let written=0;
   for(;;){
    const {done,value}=await reader.read();if(done)break;
    if(!(value instanceof Uint8Array)||written+value.length>d.size)throw fail();
    bytes.set(value,written);written+=value.length;
   }
   if(written!==d.size||createHash('sha256').update(bytes).digest('hex')!==d.sha256)throw fail();
   return bytes;
  }catch{try{await reader?.cancel();}catch{}throw fail();}
  finally{reader?.releaseLock();}
 }});
}
