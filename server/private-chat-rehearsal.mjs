// ISOLATED REHEARSAL ONLY. This is not an official API or authorization service.
// Fixed synthetic actors, memory-only bytes and wallet; no network, camera, storage backend, or payments.
import {verifyMediaBytes} from './private-chat-ingestion.mjs';
export const QA=Object.freeze({creator:'qa-creator',buyer:'qa-buyer',outsider:'qa-outsider',thread:'qa-thread'});
const testCallQuote=Object.freeze({simulation:true,coinsPerMinute:30,maximumSeconds:120,reserve:60});
const unlockedGiftIds=new Set([7,8,9,10,11,12,13,14,15,16,17,18,35]);
const fail=()=>{throw Error('Operação de homologação não autorizada.');};
const require=(ok)=>{if(!ok)fail();};
export function createPrivateRehearsal({catalog,enabled=false,now=()=>Date.now()}){
 const actors=new Set([QA.creator,QA.buyer]), verified=new Set(actors), consented=new Set();
 const gifts=new Map(catalog.gifts.filter(g=>unlockedGiftIds.has(g.id)).map(g=>[g.id,Object.freeze({id:g.id,coins:g.coins,name:g.name})]));
 require(gifts.size===13&&catalog.finance.creatorPercent===30&&catalog.finance.platformPercent===70);
 const level=catalog.contentUnlock.levels.find(l=>l.id==='beginner'),minimum=catalog.contentUnlock.minimumCoins;
 require(level&&minimum===30);
 const assets=new Map(),profiles=new Map(),receipts=new Map(),operations=new Map(),wallets=new Map([[QA.creator,300],[QA.buyer,300]]),earnings=new Map([[QA.creator,0],[QA.buyer,0]]);
 let gate=enabled===true,accepted=false,blocked=false,serial=0,revision=0,call=null;
 const other=actor=>actor===QA.creator?QA.buyer:QA.creator;
 const key=prefix=>prefix+'-'+(++serial);
 const allowed=(actor)=>gate&&accepted&&!blocked&&actors.has(actor)&&verified.has(actor)&&verified.has(other(actor));
 const access=actor=>require(allowed(actor));
 const activeAsset=a=>a&&a.reviewed&&a.consented&&!a.revoked&&a.hash===a.meta.sha256&&allowed(a.sender)&&a.recipient===other(a.sender);
 const get=(id)=>assets.get(id)||fail();
 function invalidate(){
  revision++;
  if(call&&['pending','accepted','active'].includes(call.state))finishCall('cancelled');
 }
 function validGift(kind,giftId){
  if(kind==='audio')return giftId===null;
  const gift=gifts.get(giftId),max=kind==='photo'?level.photoMax:level.videoMax;
  return !!gift&&Number.isSafeInteger(gift.coins)&&gift.coins>=minimum&&gift.coins<=max;
 }
 function quote(a){return Object.freeze({assetId:a.id,thread:QA.thread,buyer:a.recipient,giftId:a.giftId,coins:gifts.get(a.giftId).coins,hash:a.hash});}
 function buyerHas(a){return a.meta.kind==='audio'||receipts.has(a.id);}
 function view(actor,a){
  require(activeAsset(a)&&(a.sender===actor||a.recipient===actor));
  const mine=a.sender===actor,unlocked=buyerHas(a);
  // Seller sees only delivery status. Buyer sees immutable gift and total, not seller earnings.
  return Object.freeze({assetId:a.id,kind:a.meta.kind,mine,unlocked:mine||unlocked,status:unlocked?'liberado':'protegido',...(!mine&&!unlocked?{quote:quote(a)}:{})});
 }
 function finishCall(state){
  if(!call||!['pending','accepted','active'].includes(call.state))return;
  const seconds=call.startedAt===null?0:Math.min(120,Math.max(0,Math.floor((now()-call.startedAt)/1000)));
  const charged=call.paid?Math.floor(seconds/2):0;
  if(call.paid){wallets.set(call.caller,wallets.get(call.caller)+testCallQuote.reserve-charged);earnings.set(other(call.caller),earnings.get(other(call.caller))+charged*30);}
  call.state=state;call.media.clear();call.charged=charged;
 }
 function callView(actor){
  access(actor);if(!call)return null;
  return Object.freeze({id:call.id,state:call.state,mine:call.caller===actor,myMedia:call.media.has(actor),peerMedia:call.media.has(other(actor)),paid:call.paid,...(call.caller===actor&&call.paid?{reserved:['pending','accepted','active'].includes(call.state)?testCallQuote.reserve:0,charged:call.charged}:{} )});
 }
 return Object.freeze({
  // Lab-only administration: an actual identity, content or moderation service is not simulated as "production verified".
  setGate(next){gate=next===true;if(!gate)invalidate();},
  invite(actor){require(gate&&actors.has(actor)&&verified.has(actor)&&verified.has(other(actor))&&!blocked);consented.add(actor);},
  accept(actor){require(gate&&actors.has(actor)&&verified.has(actor)&&verified.has(other(actor))&&!blocked&&consented.has(other(actor)));consented.add(actor);accepted=true;},
  block(actor){require(actors.has(actor));blocked=true;accepted=false;invalidate();},
  revokeIdentity(actor){require(actors.has(actor));verified.delete(actor);invalidate();},
  async seedProfile(actor,{bytes,mime}){
   access(actor);require(Buffer.isBuffer(bytes));const copy=Buffer.from(bytes),v=revision;
   const meta=await verifyMediaBytes({bytes:copy,mime,source:'profile'});access(actor);require(v===revision);
   require(meta.kind!=='audio');const id=key('profile');profiles.set(id,{actor,bytes:copy,mime});return id;
  },
  async stage(actor,{source,profileId=null,bytes=null,mime=null,giftId=null}){
   access(actor);const v=revision;
   let data;
   if(source==='profile'){const entry=profiles.get(profileId);require(entry?.actor===actor&&bytes===null&&mime===null);data={bytes:Buffer.from(entry.bytes),mime:entry.mime};}
   else{require(source==='device'&&profileId===null&&Buffer.isBuffer(bytes));data={bytes:Buffer.from(bytes),mime};}
   const meta=await verifyMediaBytes({...data,source});access(actor);require(v===revision);
   require(validGift(meta.kind,giftId));
   const id=key('asset');assets.set(id,{id,sender:actor,recipient:other(actor),meta,hash:meta.sha256,bytes:data.bytes,giftId,reviewed:false,consented:false,revoked:false});
   return Object.freeze({assetId:id,hash:meta.sha256,kind:meta.kind});
  },
  // Explicit synthetic evidence. In production these decisions must be derived independently from trusted verification/moderation.
  recordConsent(actor,id,hash){access(actor);const a=get(id);require(a.sender===actor&&hash===a.hash&&!a.revoked);a.consented=true;},
  reviewSynthetic(id,hash){const a=get(id);require(gate&&a.consented&&hash===a.hash&&!a.revoked);a.reviewed=true;},
  list(actor){access(actor);return [...assets.values()].filter(activeAsset).map(a=>view(actor,a));},
  buy(actor,offer,operation){
   access(actor);require(typeof operation==='string'&&/^qa-op-[a-z0-9-]{1,40}$/.test(operation));
   const a=get(offer?.assetId);require(activeAsset(a)&&a.recipient===actor&&a.meta.kind!=='audio');
   const q=quote(a);require(Object.keys(q).every(k=>offer[k]===q[k]));
   if(operations.has(operation)){const r=operations.get(operation);require(r.actor===actor&&r.assetId===a.id);return Object.freeze({accepted:true,duplicate:true,receipt:r.id});}
   if(receipts.has(a.id))fail();
   const price=q.coins;require(wallets.get(actor)>=price);
   const r=Object.freeze({id:key('receipt'),actor,assetId:a.id,coins:price,netHundredths:price*30});
   wallets.set(actor,wallets.get(actor)-price);earnings.set(a.sender,earnings.get(a.sender)+r.netHundredths);
   receipts.set(a.id,r);operations.set(operation,r);return Object.freeze({accepted:true,duplicate:false,receipt:r.id});
  },
  download(actor,id){access(actor);const a=get(id);require(activeAsset(a)&&(a.sender===actor||a.recipient===actor&&buyerHas(a)));return Buffer.from(a.bytes);},
  revoke(actor,id){access(actor);const a=get(id);require(a.sender===actor);a.revoked=true;a.bytes=Buffer.alloc(0);},
  balances(actor){access(actor);return Object.freeze({testCoins:wallets.get(actor),netTestCoins:earnings.get(actor)/100});},
  // Synthetic call rehearsal, including the existing beta tariff solely for fake coins.
  // No physical media, SDP, TURN, transport claim or real tariff activation.
  callQuote(actor){access(actor);return testCallQuote;},
  requestCall(actor,offer=null){
   access(actor);require(!call||!['pending','accepted','active'].includes(call.state));
   const paid=offer!==null;
   if(paid){require(Object.keys(testCallQuote).every(k=>offer?.[k]===testCallQuote[k])&&wallets.get(actor)>=testCallQuote.reserve);wallets.set(actor,wallets.get(actor)-testCallQuote.reserve);}
   call={id:key('call'),caller:actor,state:'pending',media:new Set(),expiresAt:now()+120000,startedAt:null,paid,charged:0};return callView(actor);
  },
  acceptCall(actor,id,offer=null){
   access(actor);require(call?.id===id&&call.state==='pending'&&call.caller!==actor&&now()<call.expiresAt);
   require(call.paid?Object.keys(testCallQuote).every(k=>offer?.[k]===testCallQuote[k]):offer===null);
   call.state='accepted';call.expiresAt=now()+120000;return callView(actor);
  },
  reportSyntheticMedia(actor,id,{audio,video}){
   access(actor);require(call?.id===id&&['accepted','active'].includes(call.state)&&now()<call.expiresAt&&audio===true&&video===true);
   call.media.add(actor);if(call.media.size===2&&call.state==='accepted'){call.state='active';call.startedAt=now();call.expiresAt=now()+120000;}return callView(actor);
  },
  endCall(actor,id){access(actor);require(call?.id===id);if(!['pending','accepted','active'].includes(call.state))return callView(actor);finishCall(call.state==='pending'?'cancelled':'ended');return callView(actor);},
  callState(actor){access(actor);if(call&&['pending','accepted','active'].includes(call.state)&&now()>=call.expiresAt)finishCall('expired');return callView(actor);}
 });
}
