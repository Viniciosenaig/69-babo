// Admin-only one-shot Asaas Sandbox static Pix probe. Never issues or pays real Pix.
const BETA="https://qbqwppcpihcunmdbcodv.supabase.co";
const BANK="https://api-sandbox.asaas.com/v3";
const ADDRESS=Deno.env.get("ASAAS_SANDBOX_PIX_ADDRESS_KEY")??""; // configure only after verifying the Sandbox recipient
const REF="69babo-asaas-static-qr-qa-v1";
const reply=(status:number,body:object)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const same=(a:string,b:string)=>{if(!a||!b||a.length!==b.length||a.length>4096)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;};
const id=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9_-]{8,100}$/.test(x);
const safeKeys=(x:unknown)=>x&&typeof x==="object"?Object.keys(x).filter(k=>/^[a-zA-Z0-9_]{1,50}$/.test(k)).slice(0,30):[];
function tlv(bytes:Uint8Array){
  const m=new Map<string,Uint8Array>(); const dec=new TextDecoder("utf-8",{fatal:true});
  for(let i=0;i<bytes.length;){if(i+4>bytes.length)throw Error();
    const k=dec.decode(bytes.slice(i,i+2)), n=dec.decode(bytes.slice(i+2,i+4));i+=4;
    if(!/^\d{2}$/.test(k)||!/^\d{2}$/.test(n)||m.has(k)||i+Number(n)>bytes.length)throw Error();
    m.set(k,bytes.slice(i,i+Number(n)));i+=Number(n);}
  return m;
}
function checkPayload(input:unknown){
  if(typeof input!=="string"||input.length<30||input.length>4096)return false;
  try {
    let payload=input;if(!payload.startsWith("000201"))payload=new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(atob(payload), c=>c.charCodeAt(0)));
    const bytes=new TextEncoder().encode(payload), m=tlv(bytes), dec=new TextDecoder("utf-8",{fatal:true});
    const field=(k:string)=>dec.decode(m.get(k)??new Uint8Array());
    if(field("00")!=="01"||field("53")!=="986"||field("58")!=="BR"||!/^1(?:\.0{1,2})?$/.test(field("54"))||!/^6304[0-9A-Fa-f]{4}$/.test(payload.slice(-8)))return false;
    let crc=0xffff;for(const b of bytes.slice(0,-4)){crc^=b<<8;for(let j=0;j<8;j++)crc=((crc&0x8000)?(crc<<1)^0x1021:crc<<1)&0xffff;}
    if(crc.toString(16).toUpperCase().padStart(4,"0")!==field("63").toUpperCase())return false;
    for(let i=26;i<=51;i++){const v=m.get(String(i));if(!v)continue;const nested=tlv(v);
      if(dec.decode(nested.get("00")??new Uint8Array()).toLowerCase()==="br.gov.bcb.pix"&&dec.decode(nested.get("01")??new Uint8Array())===ADDRESS)return true;}
    return false;
  }catch{return false;}
}
Deno.serve(async(req:Request)=>{
  if(Deno.env.get("SUPABASE_URL")!==BETA)return reply(503,{ok:false});
  if(req.method!=="POST")return reply(405,{ok:false});
  if(!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(ADDRESS))return reply(503,{ok:false,stage:"missing_sandbox_pix_address"});
  const legacy=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??"";
  let managed="";try{const km=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}");if(typeof km.default==="string"&&km.default.startsWith("sb_secret_"))managed=km.default;}catch{}
  if(!(legacy&&same(req.headers.get("authorization")??"","Bearer "+legacy))&&!(managed&&same(req.headers.get("apikey")??"",managed)))return reply(403,{ok:false});
  let body;try{body=await req.json();}catch{return reply(400,{ok:false});}
  if(body?.action!=="generate_sandbox_qr")return reply(400,{ok:false});
  const key=Deno.env.get("ASAAS_SANDBOX_API_KEY")??"";
  if(!key.startsWith("$aact_")||key.length<32||/\s/.test(key))return reply(503,{ok:false,environment:"sandbox",stage:"missing_sandbox_secret"});
  const rpc=async(name:string,body:object)=>{
    const credentials=managed?{apikey:managed}:{apikey:legacy,authorization:"Bearer "+legacy};
    const r=await fetch(BETA+"/rest/v1/rpc/"+name,{method:"POST",headers:{...credentials,"content-type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(10000)});
    if(!r.ok){await r.body?.cancel();throw Error("qa_database");}return r.json();
  };
  let stage="recipient_check",providerStatus=0,claimed=false;
  const api=async(path:string,method="GET",payload?:object)=>{
    const r=await fetch(BANK+path,{method,headers:{access_token:key,Accept:"application/json","User-Agent":"69BABO-Beta/1.0",...(payload?{"content-type":"application/json"}:{})},...(payload?{body:JSON.stringify(payload)}:{}),redirect:"error",signal:AbortSignal.timeout(10000)});
    providerStatus=r.status;const data=await r.json();
    if(!r.ok){const errorCode=data?.errors?.[0]?.code;throw Error(typeof errorCode==="string"&&/^[A-Za-z0-9_-]{1,80}$/.test(errorCode)?errorCode:"provider_error");}
    return data;
  };
  const base={environment:"sandbox",amountCents:100,realMoneyMoved:false,realWalletCredited:false};
  async function finish(result:object){let recorded=false;if(claimed){try{recorded=(await rpc("asaas_static_qr_qa_finish",{p_result:result}))===true;}catch{}}return {...result,recorded};}
  try{
    const keys=await api("/pix/addressKeys?status=ACTIVE&limit=100");
    const candidates=Array.isArray(keys?.data)?keys.data:[];
    const candidate=candidates.find((k:any)=>(k.key===ADDRESS||k.addressKey===ADDRESS)&&k.status==="ACTIVE");
    if(keys?.hasMore!==false||!candidate)return reply(409,{...base,ok:false,stage,providerStatus,recipientVerified:false,keyFields:safeKeys(candidates[0])});
    stage="reserve";
    if(await rpc("asaas_static_qr_qa_claim",{})!==true)return reply(409,{...base,ok:false,stage:"already_attempted",recipientVerified:true});
    claimed=true;
    stage="create_qr";
    const qr=await api("/pix/qrCodes/static","POST",{addressKey:ADDRESS,value:1,description:"69 BABO - teste Sandbox",format:"ALL",expirationSeconds:900,allowsMultiplePayments:false,externalReference:REF});
    const createHttp=providerStatus;
    const payloadVerified=checkPayload(qr?.payload);
    const imageReturned=typeof qr?.encodedImage==="string"&&qr.encodedImage.length>100;
    const qrId=id(qr?.id)?qr.id:null;
    if(!qrId||!payloadVerified)return reply(503,await finish({...base,ok:false,stage,createHttp,qrId,payloadVerified,imageReturned,responseFields:safeKeys(qr),recipientVerified:true}));
    stage="read_before_payment";
    const payments=await api("/payments?pixQrCodeId="+encodeURIComponent(qrId)+"&limit=2");
    const count=Array.isArray(payments?.data)?payments.data.length:null;
    const noCharge=count===0&&payments.hasMore===false;
    const result={...base,ok:noCharge,stage:"finished",createHttp,readHttp:providerStatus,qrId,payloadVerified,imageReturned,recipientVerified:true,prePaymentChargeCount:count,prePaymentCheck:noCharge,paymentSimulated:false};
    return reply(noCharge?200:409,await finish(result));
  }catch(e){return reply(503,await finish({...base,ok:false,stage,providerStatus,errorCode:e instanceof Error&&/^[A-Za-z0-9_-]{1,80}$/.test(e.message)?e.message:"unknown_error"}));}
});