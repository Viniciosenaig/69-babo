// Candidate, server-only, offline/closed QA. Does not expose routes, upload, sign,
// moderate, verify identity, persist consent, or open any production gate.
// A trusted adapter MUST obtain canonical records and a version-pinned,
// immutable byte stream. A plain current-object URL, ETag or client claim is
// not a version-pinned read. No default network/storage adapter is supplied.
import {createHash} from 'node:crypto';

const MB = 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCOPE = new Set(['private', 'public_preview', 'gift_locked']);
const MIME = {
  'image/jpeg': ['post-images', 15*MB],
  'image/png': ['post-images', 15*MB],
  'image/webp': ['post-images', 15*MB],
  'video/mp4': ['post-videos', 50*MB],
  'video/webm': ['post-videos', 50*MB],
};
const uuid = v => typeof v === 'string' && UUID.test(v);
const text = (v,n) => typeof v === 'string' && v.length>0 && v.length<=n && /^[\x20-\x7e]+$/.test(v);
const safePath = (v,owner) => typeof v === 'string' && v.length<=1024 &&
  v.startsWith(owner+'/') && v.split('/').every(s=>s!=='.'&&s!=='..'&&/^[A-Za-z0-9_.-]+$/.test(s));
const reject = () => { throw new Error('publication inspection unavailable'); };
function canonical(row, postId) {
  const type = Object.hasOwn(MIME,row?.mime) ? MIME[row.mime] : null;
  if (!row || !uuid(postId) || row.postId!==postId || !uuid(row.creatorId) ||
    row.ownerId!==row.creatorId || !uuid(row.storageObjectId) || !text(row.version,200) ||
    !safePath(row.name,row.creatorId) || !type || row.bucket!==type[0] ||
    row.bucketPublic!==false || row.archivedAt!==null || row.deleteMarker!==false ||
    row.status!=='private' || !SCOPE.has(row.scope) ||
    !Number.isSafeInteger(row.byteLength) || row.byteLength<1 || row.byteLength>type[1]) reject();
  // Copy only trusted scalar fields. Never return provider URLs, tokens or bytes.
  return Object.freeze({postId,creatorId:row.creatorId,storageObjectId:row.storageObjectId,
    version:row.version,bucket:row.bucket,name:row.name,scope:row.scope,
    mime:row.mime,byteLength:row.byteLength});
}
const equals = (a,b) => Object.keys(a).every(key=>a[key]===b[key]);
function hasExpectedHeader(mime, bytes) {
  switch (mime) {
    case 'image/jpeg': return bytes.length>=3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
    case 'image/png': return bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    case 'image/webp': return bytes.length>=12 && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP';
    case 'video/mp4': return bytes.length>=12 && bytes.toString('ascii',4,8)==='ftyp' && bytes.readUInt32BE(0)>=8;
    case 'video/webm': return bytes.subarray(0,4).equals(Buffer.from([26,69,223,163]));
    default: return false;
  }
}
// Abort settles the inspection even if an adapter stalls. Adapters are also
// required to honor the signal and bound individual stream chunks.
function cancellable(operation, signal) {
  if (signal.aborted) return Promise.reject(new Error('aborted'));
  return new Promise((resolve,reject_)=>{
    const stop=()=>reject_(new Error('aborted'));
    signal.addEventListener('abort',stop,{once:true});
    Promise.resolve().then(()=>{
      if (signal.aborted) throw new Error('aborted');
      return operation();
    }).then(resolve,reject_).finally(()=>signal.removeEventListener('abort',stop));
  });
}
function closeReader(reader) {
  if (!reader) return;
  try { Promise.resolve(reader.cancel()).catch(()=>{}); } catch {}
  try { reader.releaseLock(); } catch {}
}
export function createCandidateMediaInspector({enabled=false,loadCanonical,openPinned,timeoutMs=15000}={}) {
  return async function inspect(postId) {
    if (enabled!==true || !uuid(postId) || typeof loadCanonical!=='function' ||
      typeof openPinned!=='function' || !Number.isSafeInteger(timeoutMs) ||
      timeoutMs<1 || timeoutMs>60000) return null;
    const controller=new AbortController();
    const {signal}=controller;
    const timer=setTimeout(()=>controller.abort(),timeoutMs);
    let reader, stream;
    try {
      const before=canonical(await cancellable(()=>loadCanonical(postId,{signal}),signal),postId);
      const opened=await cancellable(()=>openPinned(before,{signal}),signal);
      stream=opened?.stream;
      if (opened?.versionPinned!==true || opened?.storageObjectId!==before.storageObjectId ||
        opened?.version!==before.version || opened?.bucket!==before.bucket ||
        opened?.name!==before.name || opened?.byteLength!==before.byteLength ||
        !(stream instanceof ReadableStream) || stream.locked) reject();
      reader=stream.getReader();
      const hash=createHash('sha256'), header=Buffer.alloc(32);
      let size=0, prefix=0;
      for (;;) {
        const {done,value}=await cancellable(()=>reader.read(),signal);
        if (done) break;
        if (!(value instanceof Uint8Array) || value.byteLength===0 ||
          size+value.byteLength>before.byteLength) reject();
        size+=value.byteLength;
        hash.update(value);
        if (prefix<header.length) {
          const n=Math.min(header.length-prefix,value.byteLength);
          header.set(value.subarray(0,n),prefix);prefix+=n;
        }
      }
      if (size!==before.byteLength || !hasExpectedHeader(before.mime,header.subarray(0,prefix))) reject();
      const contentSha256=hash.digest('hex');
      // Detect concurrent replacement, deletion, public bucket, owner/visibility
      // change or post removal before accepting the computed hash. This does not
      // replace atomic comparison when a future trusted writer persists proof.
      const after=canonical(await cancellable(()=>loadCanonical(postId,{signal}),signal),postId);
      if (signal.aborted || !equals(before,after)) reject();
      return Object.freeze({...before,contentSha256});
    } catch { return null; }
    finally {
      clearTimeout(timer);
      controller.abort();
      if (reader) closeReader(reader);
      else if (stream instanceof ReadableStream && !stream.locked) {
        try { Promise.resolve(stream.cancel()).catch(()=>{}); } catch {}
      }
    }
  };
}
