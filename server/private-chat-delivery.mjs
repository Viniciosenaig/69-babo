// Candidate HTTP boundary. Disabled by default, no production authorization adapter or deployment.
// The authorize dependency must derive a current session, exact purchase and consent on the trusted server.
import {createHash} from 'node:crypto';
import {validateStorageDescriptor} from './private-chat-storage.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const route=/^\/private-media\/([0-9a-f-]{36})\/([0-9a-f-]{36})$/i;
const baseHeaders=Object.freeze({
 'cache-control':'private, no-store, max-age=0','pragma':'no-cache','expires':'0','vary':'Authorization',
 'x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin',
 'referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; sandbox",'x-frame-options':'DENY'
});
const response=(status,body=null,headers={})=>new Response(body,{status,headers:{...baseHeaders,...headers}});
const denied=()=>response(404);
function ticket(result,offerId,assetId,now){
 if(result?.allowed!==true||result.offerId!==offerId||result.assetId!==assetId||result.scope!=='private_paid_chat'||
    ![result.buyerId,result.sessionId,result.receiptId].every(v=>typeof v==='string'&&uuid.test(v))||
    !Number.isFinite(result.expiresAt)||result.expiresAt<=now)return null;
 const descriptor=validateStorageDescriptor(result.descriptor);
 // Official paid delivery covers photos and videos only. Audio requires its own free authorization path.
 if(!['photo','video'].includes(descriptor.kind))return null;
 return {offerId,assetId,buyerId:result.buyerId,sessionId:result.sessionId,receiptId:result.receiptId,scope:result.scope,expiresAt:result.expiresAt,descriptor};
}
function equalTicket(a,b){return a.offerId===b.offerId&&a.assetId===b.assetId&&a.buyerId===b.buyerId&&a.sessionId===b.sessionId&&a.receiptId===b.receiptId&&a.scope===b.scope&&JSON.stringify(a.descriptor)===JSON.stringify(b.descriptor);}
function byteRange(value,size){
 if(value===null)return {start:0,end:size-1,partial:false};
 if(value.length>80)return null;
 const m=/^bytes=(\d*)-(\d*)$/.exec(value);
 if(!m||(!m[1]&&!m[2]))return null;
 const integer=v=>/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))?Number(v):null;
 let start,end;
 if(!m[1]){
  const suffix=integer(m[2]);if(suffix===null||suffix<1)return null;start=Math.max(0,size-suffix);end=size-1;
 }else{
  start=integer(m[1]);end=m[2]?integer(m[2]):size-1;
  if(start===null||end===null||start>=size||end<start)return null;end=Math.min(end,size-1);
 }
 return {start,end,partial:true};
}
export function createPrivateMediaDelivery({enabled=false,authorize,store,now=()=>Date.now()}={}){
 if(enabled===true&&(typeof authorize!=='function'||typeof store?.read!=='function'))throw new Error('Missing isolated delivery dependencies');
 return async function deliver(request){
  try{
   if(enabled!==true||!(request instanceof Request)||!['GET','HEAD'].includes(request.method))return denied();
   const url=new URL(request.url),matched=route.exec(url.pathname);
   if(url.search||url.hash||!matched||!uuid.test(matched[1])||!uuid.test(matched[2]))return denied();
   const offerId=matched[1].toLowerCase(),assetId=matched[2].toLowerCase();
   // Strict bearer syntax; do not accept URLs, cookies, path parameters or caller-supplied object keys as credentials.
   const header=request.headers.get('authorization'),credential=header?.match(/^Bearer ([A-Za-z0-9._~-]{1,8192})$/i)?.[1];
   if(!credential)return denied();
   const context=Object.freeze({credential,offerId,assetId});
   const first=ticket(await authorize(context),offerId,assetId,now());
   if(!first)return denied();
   const downloaded=await store.read(first.descriptor,context);
   if(!Buffer.isBuffer(downloaded)||downloaded.length!==first.descriptor.size)return denied();
   const bytes=Buffer.from(downloaded);if(createHash('sha256').update(bytes).digest('hex')!==first.descriptor.sha256)return denied();
   // Re-check after potentially slow IO, including receipt, session and exact immutable version.
   const second=ticket(await authorize(context),offerId,assetId,now());
   if(!second||first.expiresAt<=now()||!equalTicket(first,second))return denied();
   const range=byteRange(request.headers.get('range'),bytes.length);
   if(!range)return response(416,null,{'content-range':'bytes */'+bytes.length});
   const headers={'content-type':first.descriptor.mime,'content-disposition':'inline','accept-ranges':'bytes','content-length':String(range.end-range.start+1)};
   if(range.partial)headers['content-range']='bytes '+range.start+'-'+range.end+'/'+bytes.length;
   const body=request.method==='HEAD'?null:bytes.subarray(range.start,range.end+1);
   return response(range.partial?206:200,body,headers);
  }catch{return denied();}
 };
}
