import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {mediaDeclaration,verifyMediaBytes} from '../server/private-chat-ingestion.mjs';
import {createPrivateRehearsal,QA} from '../server/private-chat-rehearsal.mjs';
const catalog=JSON.parse(readFileSync(new URL('../babo-catalog.json',import.meta.url)));
const fixture=JSON.parse(readFileSync(new URL('./fixtures/private-chat-synthetic.json',import.meta.url)));
const data=name=>Buffer.from(fixture[name],'base64');
const {creator,buyer,outsider}=QA;
const setup=()=>{const lab=createPrivateRehearsal({catalog,enabled:true});lab.invite(creator);lab.accept(buyer);return lab;};
const stage=(lab,name,mime,giftId)=>lab.stage(creator,{source:'device',bytes:data(name),mime,giftId});
const publish=(lab,a)=>{lab.recordConsent(creator,a.assetId,a.hash);lab.reviewSynthetic(a.assetId,a.hash);return a;};
const card=(lab,id)=>lab.list(buyer).find(x=>x.assetId===id);
test('real synthetic PNG, MP4, WebM and WAV bytes are probed and hashed',async()=>{
 const formats=[['photo.png','image/png','photo'],['video.mp4','video/mp4','video'],['video.webm','video/webm','video'],['audio.wav','audio/wav','audio']];
 for(const [name,mime,kind] of formats){
  const bytes=data(name),result=await verifyMediaBytes({bytes,mime,source:'device'});
  assert.equal(result.kind,kind);assert.equal(result.sha256,createHash('sha256').update(bytes).digest('hex'));
  assert.equal(result.size,bytes.length);assert.equal(result.hasAudio,kind==='audio');
 }
});
test('MIME spoofing, non-media bytes and oversize declarations are rejected before release',async()=>{
 for(const [name,mime] of [['photo.png','video/mp4'],['video.mp4','image/png'],['audio.wav','video/webm'],['video.mp4','audio/mp4']])await assert.rejects(verifyMediaBytes({bytes:data(name),mime}));
 await assert.rejects(verifyMediaBytes({bytes:Buffer.from('NOT A REAL IMAGE DATA STRING'),'mime':'image/png'}));
 for(const d of [{mime:'video/mp4',size:52428801,source:'device'},{mime:'image/png',size:15728641,source:'device'},{mime:'audio/wav',size:0,source:'device'},{mime:'application/pdf',size:20,source:'device'},{mime:'image/png',size:12,source:'network'}])assert.throws(()=>mediaDeclaration(d));
});
test('signature alone is insufficient: malformed PNG and MP4 metadata cannot pass the probe',async()=>{
 const valid=data('photo.png');const fake=Buffer.concat([valid.subarray(0,8),Buffer.alloc(100)]);
 await assert.rejects(verifyMediaBytes({bytes:fake,mime:'image/png'}));
 await assert.rejects(verifyMediaBytes({bytes:data('video.mp4').subarray(0,20),mime:'video/mp4'}));
});
test('closed gate and pending invitation cannot access staging, list or calls',async()=>{
 const closed=createPrivateRehearsal({catalog});assert.throws(()=>closed.invite(creator));assert.throws(()=>closed.list(buyer));
 const pending=createPrivateRehearsal({catalog,enabled:true});pending.invite(creator);await assert.rejects(stage(pending,'photo.png','image/png',7));assert.throws(()=>pending.requestCall(creator));
 assert.throws(()=>pending.accept(creator));
});
test('photo from creator profile and video from synthetic device remain private before consent and review',async()=>{
 const lab=setup(),profile=await lab.seedProfile(creator,{bytes:data('photo.png'),mime:'image/png'});
 await assert.rejects(lab.stage(buyer,{source:'profile',profileId:profile,giftId:7}));
 const photo=await lab.stage(creator,{source:'profile',profileId:profile,giftId:7});
 const video=await stage(lab,'video.mp4','video/mp4',10);
 assert.deepEqual(lab.list(buyer),[]);assert.throws(()=>lab.download(buyer,video.assetId));
 assert.throws(()=>lab.reviewSynthetic(photo.assetId,photo.hash));
 assert.throws(()=>lab.recordConsent(creator,photo.assetId,video.hash));
 lab.recordConsent(creator,photo.assetId,photo.hash);assert.deepEqual(lab.list(buyer),[]);
 lab.reviewSynthetic(photo.assetId,photo.hash);publish(lab,video);
 assert.equal(lab.list(buyer).length,2);assert.throws(()=>lab.download(buyer,photo.assetId));assert.throws(()=>lab.download(outsider,video.assetId));
});
test('official candidate gift limits for photo/video and no gift for free audio',async()=>{
 const lab=setup();
 await assert.rejects(stage(lab,'photo.png','image/png',10));await assert.rejects(stage(lab,'video.mp4','video/mp4',null));
 await assert.rejects(stage(lab,'video.mp4','video/mp4',999));await assert.rejects(stage(lab,'audio.wav','audio/wav',7));
 const audio=publish(lab,await stage(lab,'audio.wav','audio/wav',null));
 assert.equal(card(lab,audio.assetId).unlocked,true);assert.deepEqual(lab.download(buyer,audio.assetId),data('audio.wav'));
 assert.equal(lab.balances(buyer).testCoins,300);assert.equal(lab.balances(creator).netTestCoins,0);
});
test('one priced tap for exact photo/video unlocks only that item and credits 30% once',async()=>{
 const lab=setup(),photo=publish(lab,await stage(lab,'photo.png','image/png',7)),video=publish(lab,await stage(lab,'video.mp4','video/mp4',10));
 const q=card(lab,video.assetId).quote;assert.equal(q.coins,100);
 assert.throws(()=>lab.buy(buyer,{...q,coins:1},'qa-op-invalid'));
 assert.throws(()=>lab.buy(creator,q,'qa-op-self'));assert.throws(()=>lab.buy(outsider,q,'qa-op-outside'));
 const first=lab.buy(buyer,q,'qa-op-video'),duplicate=lab.buy(buyer,q,'qa-op-video');
 assert.equal(duplicate.duplicate,true);assert.equal(duplicate.receipt,first.receipt);
 assert.equal(lab.balances(buyer).testCoins,200);assert.equal(lab.balances(creator).netTestCoins,30);
 assert.throws(()=>lab.buy(buyer,q,'qa-op-video-again'));assert.throws(()=>lab.download(buyer,photo.assetId));
 assert.deepEqual(lab.download(buyer,video.assetId),data('video.mp4'));
 let photoQuote=card(lab,photo.assetId).quote;
 assert.throws(()=>lab.buy(buyer,photoQuote,'qa-op-video'));
 lab.buy(buyer,photoQuote,'qa-op-photo');assert.deepEqual(lab.download(buyer,photo.assetId),data('photo.png'));
 assert.equal(lab.balances(buyer).testCoins,170);assert.equal(lab.balances(creator).netTestCoins,39);
 assert.equal('quote' in lab.list(creator).find(a=>a.assetId===video.assetId),false);
});
test('media byte copies are independent and seller revocation denies delivery even after receipt',async()=>{
 const lab=setup(),asset=publish(lab,await stage(lab,'video.webm','video/webm',10));lab.buy(buyer,card(lab,asset.assetId).quote,'qa-op-movie');
 const mutable=lab.download(buyer,asset.assetId);mutable.fill(0);assert.deepEqual(lab.download(buyer,asset.assetId),data('video.webm'));
 lab.revoke(creator,asset.assetId);assert.throws(()=>lab.download(buyer,asset.assetId));assert.deepEqual(lab.list(buyer),[]);
});
test('gate or participant revocation clears eligibility before the tested upload can publish',async()=>{
 const lab=setup();const work=stage(lab,'video.mp4','video/mp4',10);lab.setGate(false);await assert.rejects(work);assert.throws(()=>lab.list(buyer));
 const second=setup(),a=publish(second,await stage(second,'photo.png','image/png',7));second.revokeIdentity(creator);assert.throws(()=>second.download(buyer,a.assetId));
});
test('call request is explicit; only invited peer accepts; both synthetic audio and video reports required',()=>{
 const lab=setup(),before=lab.balances(buyer);const call=lab.requestCall(creator);assert.equal(call.state,'pending');
 assert.throws(()=>lab.acceptCall(creator,call.id));assert.throws(()=>lab.acceptCall(outsider,call.id));
 assert.throws(()=>lab.reportSyntheticMedia(creator,call.id,{audio:true,video:true}));lab.acceptCall(buyer,call.id);
 assert.throws(()=>lab.reportSyntheticMedia(creator,call.id,{audio:true,video:false}));
 assert.equal(lab.reportSyntheticMedia(creator,call.id,{audio:true,video:true}).state,'accepted');
 assert.equal(lab.reportSyntheticMedia(buyer,call.id,{audio:true,video:true}).state,'active');
 assert.equal(lab.endCall(creator,call.id).state,'ended');assert.deepEqual(lab.balances(buyer),before);
});
test('expired call session stops synthetic reports and is never billed',()=>{
 let now=0;const lab=createPrivateRehearsal({catalog,enabled:true,now:()=>now});lab.invite(creator);lab.accept(buyer);
 const call=lab.requestCall(buyer);now=120001;assert.equal(lab.callState(creator).state,'expired');
 assert.throws(()=>lab.acceptCall(creator,call.id));assert.equal(lab.balances(buyer).testCoins,300);
});
test('block or identity revocation denies both messaging assets and call state',async()=>{
 const lab=setup(),a=publish(lab,await stage(lab,'photo.png','image/png',7)),c=lab.requestCall(buyer);lab.acceptCall(creator,c.id);lab.block(creator);
 assert.throws(()=>lab.callState(buyer));assert.throws(()=>lab.download(buyer,a.assetId));assert.throws(()=>lab.reportSyntheticMedia(creator,c.id,{audio:true,video:true}));
});
test('beta-rate paid rehearsal requires exact quote from both parties; debit starts only with bilateral synthetic media',()=>{
 let now=0;const lab=createPrivateRehearsal({catalog,enabled:true,now:()=>now});lab.invite(buyer);lab.accept(creator);
 const q=lab.callQuote(buyer);
 assert.throws(()=>lab.requestCall(buyer,{...q,coinsPerMinute:1}));
 const c=lab.requestCall(buyer,q);assert.equal(lab.balances(buyer).testCoins,240);
 assert.throws(()=>lab.acceptCall(creator,c.id));lab.acceptCall(creator,c.id,q);
 now=30000;lab.reportSyntheticMedia(buyer,c.id,{audio:true,video:true});now=45000;
 lab.reportSyntheticMedia(creator,c.id,{audio:true,video:true});now=76000;
 const ended=lab.endCall(buyer,c.id);assert.equal(ended.charged,15);assert.equal(lab.balances(buyer).testCoins,285);
 assert.equal(lab.balances(creator).netTestCoins,4.5);lab.endCall(buyer,c.id);assert.equal(lab.balances(buyer).testCoins,285);
});
test('paid rehearsal cancelled before bilateral synthetic media fully refunds fictitious reservation',()=>{
 let now=0;const lab=createPrivateRehearsal({catalog,enabled:true,now:()=>now});lab.invite(buyer);lab.accept(creator);
 const q=lab.callQuote(buyer),c=lab.requestCall(buyer,q);lab.acceptCall(creator,c.id,q);lab.reportSyntheticMedia(creator,c.id,{audio:true,video:true});
 now=50000;lab.endCall(buyer,c.id);assert.equal(lab.balances(buyer).testCoins,300);assert.equal(lab.balances(creator).netTestCoins,0);
});
test('insufficient fictitious balance never unlocks another asset',async()=>{
 const lab=setup();
 for(let i=0;i<3;i++){const a=publish(lab,await stage(lab,'video.mp4','video/mp4',10));lab.buy(buyer,card(lab,a.assetId).quote,'qa-op-three-'+i);}
 assert.equal(lab.balances(buyer).testCoins,0);
 const next=publish(lab,await stage(lab,'photo.png','image/png',7));
 assert.throws(()=>lab.buy(buyer,card(lab,next.assetId).quote,'qa-op-no-funds'));
 assert.throws(()=>lab.download(buyer,next.assetId));assert.equal(lab.balances(buyer).testCoins,0);
});
test('synthetic active paid call expires at 120 seconds with a single capped settlement',()=>{
 let now=0;const lab=createPrivateRehearsal({catalog,enabled:true,now:()=>now});lab.invite(buyer);lab.accept(creator);
 const q=lab.callQuote(buyer),c=lab.requestCall(buyer,q);lab.acceptCall(creator,c.id,q);
 lab.reportSyntheticMedia(buyer,c.id,{audio:true,video:true});lab.reportSyntheticMedia(creator,c.id,{audio:true,video:true});
 now=300000;assert.equal(lab.callState(buyer).state,'expired');assert.equal(lab.callState(buyer).charged,60);
 assert.equal(lab.balances(buyer).testCoins,240);assert.equal(lab.balances(creator).netTestCoins,18);
});
