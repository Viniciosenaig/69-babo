// Candidate only. No route, database credentials, provider calls, upload,
// moderation or consent. The trusted backend supplies a truly version-pinned
// storage adapter and an owner-controlled *atomic* database registration adapter.
// A generic service-role client must not be given access to the writer.
import {createCandidateMediaInspector} from './publication-media-inspector.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createCandidateMediaRegistration({enabled=false,loadCanonical,openPinned,registerAtomic,timeoutMs=15000}={}) {
  const inspect=createCandidateMediaInspector({enabled,loadCanonical,openPinned,timeoutMs});
  return async function register(postId) {
    // Only a post identifier is accepted; client byte/hash assertions are never used.
    if(enabled!==true||typeof registerAtomic!=='function')return null;
    const proof=await inspect(postId);
    if(!proof)return null;
    try{
      // Adapter must run the private SQL writer in a bounded transaction and
      // return its committed receipt. Ambiguous failures may be retried only
      // by re-inspecting the source; unique canonical version guards idempotency.
      const receipt=await registerAtomic(proof);
      if(!receipt||typeof receipt.proofId!=='string'||!uuid.test(receipt.proofId)
        ||!Object.keys(proof).every(key=>proof[key]===receipt[key]))return null;
      return Object.freeze({proofId:receipt.proofId,...proof});
    }catch{return null;}
  };
}
