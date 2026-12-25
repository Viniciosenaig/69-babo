
import {createHmac,timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
const betaProject='qbqwppcpihcunmdbcodv';
const oidRe=/^ORDTST[A-Z0-9]{26}$/;
const numeric=/^[1-9][0-9]{0,24}$/;
const signedAgeMs=300_000;
const headers={'cache-control':'no-store','content-type':'application/json'};
const out=(status)=>new Response(JSON.stringify({received:status===200}),{status,headers});
async function readLimited(req){
 if(!req.body)throw Error('body');
 const reader=req.body.getReader();let count=0;const parts=[];
 try{
  while(true){const {value,done}=await reader.read();if(done)break;count+=value.length;if(count>32_768){await reader.cancel();throw Error('body');}parts.push(Buffer.from(value));}
 }finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
const isNumeric=x=>typeof x==='string'&&numeric.test(x)||Number.isSafeInteger(x)&&x>0;
function verify(req,order,secret,now){
 const reqid=req.headers.get('x-request-id'), raw=req.headers.get('x-signature');
 if(!reqid||!/^[\w-]{1,128}$/.test(reqid)||!raw||raw.length>200)return false;
 const pairs=raw.split(',').map(x=>x.trim().split('='));
 if(pairs.length!==2||pairs.some(y=>y.length!==2)||new Set(pairs.map(y=>y[0])).size!==2)return false;
 const {ts,v1}=Object.fromEntries(pairs);
 if(!/^\d{10}(?:\d{3})?$/.test(ts??'')||!/^\p{ASCII_Hex_Digit}{64}$/u.test(v1??''))return false;
 if(Math.abs(Number(ts)*(ts.length===10?1000:1)-now)>signedAgeMs)return false;
 const digest=createHmac('sha256',secret).update('id:'+order+';request-id:'+reqid+';ts:'+ts+';').digest();
 return timingSafeEqual(digest,Buffer.from(v1,'hex'));
}
/** Dedicated Sandbox observation only. No provider GET, queue, write, or settlement in this receiver. */
export function makeObservationReceiver({config,observe=()=>{},clock=Date.now}){
 const cfg=config??{};
 const enabled=cfg.project===betaProject&&cfg.environment==='sandbox'&&cfg.enabled===true
  &&typeof cfg.secret==='string'&&cfg.secret.length>=32&&numeric.test(cfg.applicationId??'')
  &&numeric.test(cfg.receiverId??'')&&typeof cfg.expectedOrder==='string'&&oidRe.test(cfg.expectedOrder);
 return async req=>{
  if(!enabled)return out(503);
  if(req.method!=='POST')return out(405);
  const params=new URL(req.url).searchParams, ids=params.getAll('data.id'),types=params.getAll('type');
  if(ids.length!==1||ids[0]!==cfg.expectedOrder||types.length!==1||types[0]!=='order'||!verify(req,ids[0],cfg.secret,clock()))return out(401);
  let body;try{body=await readLimited(req);}catch{return out(400);}
  if(body?.live_mode!==false||body?.type!=='order'||body?.data?.id!==ids[0]||!isNumeric(body?.application_id)||!isNumeric(body?.user_id))return out(401);
  const appMatches=String(body.application_id)===cfg.applicationId, receiverMatches=String(body.user_id)===cfg.receiverId;
  const action=typeof body.action==='string'&&/^order\.[a-z_]{1,40}$/.test(body.action)?body.action:'order.unknown';
  observe({signatureVerified:true,appMatches,receiverMatches,applicationId:String(body.application_id),orderId:ids[0],action});
  return out(appMatches&&receiverMatches?200:401);
 };
}
