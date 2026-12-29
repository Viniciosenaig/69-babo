// Candidate only. Direct trusted database connection; never PostgREST/RPC
// exposed to a browser or the generic service role. No default pool, credentials
// or endpoint. The operator must approve and provision the connection separately.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SELECT='select babo_internal.register_publication_inspection($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::text,$8::text,$9::bigint,$10::text) as proof';
const fields=['postId','creatorId','storageObjectId','version','bucket','name','scope','mime','byteLength','contentSha256'];
function parameters(proof){
 if(!proof||!['postId','creatorId','storageObjectId'].every(key=>typeof proof[key]==='string'&&UUID.test(proof[key]))
 ||!Number.isSafeInteger(proof.byteLength)||proof.byteLength<1||typeof proof.contentSha256!=='string'||!/^[a-f0-9]{64}$/.test(proof.contentSha256)
 ||!['version','bucket','name','scope','mime'].every(k=>typeof proof[k]==='string'&&proof[k].length>0&&proof[k].length<=1024))return null;
 return fields.map(key=>proof[key]);
}
function exactReceipt(receipt,values){
 return !!receipt&&typeof receipt.proofId==='string'&&UUID.test(receipt.proofId)&&fields.every((key,i)=>receipt[key]===values[i]);
}
const deny=()=>new Error('publication inspection registration unavailable');
/** acquire must yield a fresh, exclusive, idle pg-compatible connection with
 * bounded connect/query timeouts. Its release(destroy) must support destruction
 * of a connection whose transaction state is unknown. No automatic retries.
 */
export function createCandidateInspectionDbWriter({enabled=false,acquire}={}){
 return async function registerAtomic(proof){
  if(enabled!==true||typeof acquire!=='function')throw deny();
  const values=parameters(proof);
  if(!values)throw deny();
  let client,transaction=false,discard=true,commitStarted=false;
  try{
   client=await acquire();
   if(!client||typeof client.query!=='function'||typeof client.release!=='function')throw deny();
   await client.query('begin isolation level read committed');
   transaction=true;
   // All values in these commands are fixed; no user data in SQL text.
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("set local idle_in_transaction_session_timeout = '8s'");
   const result=await client.query(SELECT,values);
   if(result?.rows?.length!==1||!exactReceipt(result.rows[0].proof,values))throw deny();
   const receipt=Object.freeze({proofId:result.rows[0].proof.proofId,...Object.fromEntries(fields.map((key,i)=>[key,values[i]]))});
   // Return only if COMMIT succeeded. On a lost commit response, the caller
   // gets a closed error, and a future attempt must re-inspect pinned bytes.
   commitStarted=true;
   const committed=await client.query('commit');
   transaction=false;
   if(committed?.command!=='COMMIT')throw deny();
   discard=false;
   return receipt;
  }catch{
   if(transaction){try{const rollback=await client.query('rollback');if(rollback?.command==='ROLLBACK'&&!commitStarted)discard=false;}catch{discard=true;}}
   throw deny();
  }finally{
   // Release only the exact acquired connection, never a generic pool.
   if(typeof client?.release==='function')try{await client.release(discard);}catch{}
  }
 };
}
