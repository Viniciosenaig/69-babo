// Server-only candidate. Local disk adapter for isolated synthetic rehearsals; no Supabase credentials.
import {createHash,randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {open,link,unlink,realpath,lstat} from 'node:fs/promises';
import {join} from 'node:path';

const MiB=1024*1024,uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=/^[0-9a-f]{64}$/;
const policies=Object.freeze({
 'chat-images':Object.freeze({kind:'photo',max:15*MiB,types:Object.freeze(['image/jpeg','image/png','image/webp'])}),
 'chat-videos':Object.freeze({kind:'video',max:50*MiB,types:Object.freeze(['video/mp4','video/webm'])}),
 'chat-audio':Object.freeze({kind:'audio',max:10*MiB,types:Object.freeze(['audio/mpeg','audio/ogg','audio/webm'])})
});
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const refuse=()=>new Error('Objeto privado indisponível.');
export function validateStorageDescriptor(d){
 const p=d&&Object.hasOwn(policies,d.bucket)?policies[d.bucket]:null;
 if(!p||p.kind!==d.kind||!p.types.includes(d.mime)||!Number.isSafeInteger(d.size)||d.size<1||d.size>p.max||typeof d.sha256!=='string'||!hash.test(d.sha256)||typeof d.objectId!=='string'||!uuid.test(d.objectId)||typeof d.version!=='string'||d.version.length<1||d.version.length>200||/[\u0000-\u001f\u007f]/.test(d.version))throw refuse();
 const normalized={bucket:d.bucket,kind:d.kind,mime:d.mime,size:d.size,sha256:d.sha256,objectId:d.objectId.toLowerCase(),version:d.version};
 if(d.storageName!==undefined||d.ownerId!==undefined){
  if(typeof d.ownerId!=='string'||!uuid.test(d.ownerId)||typeof d.storageName!=='string'||d.storageName.length>1024)throw refuse();
  const segments=d.storageName.split('/');
  // Candidate-generated object keys only: owner UUID prefix and safe path segments.
  if(segments.length<2||segments[0]!==d.ownerId.toLowerCase()||segments.some(s=>!/^[a-zA-Z0-9._-]{1,128}$/.test(s)||s==='.'||s==='..'))throw refuse();
  normalized.ownerId=d.ownerId.toLowerCase();normalized.storageName=d.storageName;
 }
 return Object.freeze(normalized);
}
const filename=d=>d.bucket+'-'+d.objectId+'-'+digest(Buffer.from(d.version));
const verify=(d,bytes)=>{if(!Buffer.isBuffer(bytes)||bytes.length!==d.size||digest(bytes)!==d.sha256)throw refuse();};

// Root must be a local, operator-provisioned private directory. Never point it to the static site root.
// This adapter is not intended for public file upload; its caller must provide trusted verification metadata.
export async function createIsolatedDiskStore(root){
 const canonical=await realpath(root),info=await lstat(canonical);
 if(!info.isDirectory()||(info.mode&0o077)!==0)throw refuse();
 return Object.freeze({
  async write(descriptor,bytes){
   const d=validateStorageDescriptor(descriptor);if(!Buffer.isBuffer(bytes)||bytes.length!==d.size)throw refuse();const copy=Buffer.from(bytes);verify(d,copy);
   const path=join(canonical,filename(d)),temporary=join(canonical,'.tmp-'+randomUUID());
   let handle,created=false;
   try{
    handle=await open(temporary,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);created=true;
    await handle.writeFile(copy);await handle.sync();await handle.close();handle=null;
    // No replacement is possible even if a concurrent upload races with this one.
    await link(temporary,path);return d;
   }finally{try{await handle?.close();}finally{if(created)await unlink(temporary).catch(()=>{});}}
  },
  async read(descriptor){
   const d=validateStorageDescriptor(descriptor),path=join(canonical,filename(d));let handle;
   try{
    handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
    const info=await handle.stat();
    if(!info.isFile()||info.size!==d.size||(info.mode&0o077)!==0)throw refuse();
    // Read at most the verified expected size, then prove size/hash before release.
    const bytes=Buffer.alloc(d.size);let offset=0;
    while(offset<bytes.length){const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);if(!bytesRead)throw refuse();offset+=bytesRead;}
    if((await handle.stat()).size!==d.size)throw refuse();
    verify(d,bytes);return bytes;
   }finally{await handle?.close();}
  }
 });
}
