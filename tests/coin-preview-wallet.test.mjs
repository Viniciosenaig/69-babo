import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCoinPreviewWallet,COIN_RECHARGE_PATH,COIN_SHORTAGE_TEXT} from '../coin-preview-wallet.mjs';
import {createPremiumPreviewWallet} from '../live-premium-preview.mjs';
import {createDemoVideoPreview} from '../chat-inbox.mjs';
test('shared fictional balance protects gift, media and Premium operations from insufficient funds',()=>{
 const wallet=createCoinPreviewWallet(140);
 const media=createDemoVideoPreview(wallet),contact={id:'lua'},[video,photo]=media.offers(contact);
 assert.equal(media.sendGift(contact,video.mediaId,video),true);assert.equal(wallet.balance,40);
 const p=createPremiumPreviewWallet(1000,wallet);p.setOffer({id:8,name:'Borboleta',coins:50,icon:'🦋'});
 assert.equal(p.purchase().reason,'insufficient');assert.equal(wallet.balance,40);assert.equal(p.state().unlocked,false);
 assert.equal(media.sendGift(contact,photo.mediaId,photo),true);assert.equal(wallet.balance,10);
 assert.deepEqual(wallet.spend(11),{ok:false,reason:'insufficient',charged:0,balance:10});
 assert.equal(media.sendGift(contact,photo.mediaId,photo),false);assert.equal(wallet.balance,10);
});
test('invalid amounts cannot debit; recharge path never auto-pays or reveals a deficit',()=>{
 const w=createCoinPreviewWallet(20);
 for(const n of [0,-1,2.5,NaN,Infinity,'5'])assert.equal(w.spend(n).ok,false);
 assert.equal(w.balance,20);assert.equal(COIN_RECHARGE_PATH,'/wallet.html#recarga');assert.doesNotMatch(COIN_SHORTAGE_TEXT,/\d/);
});
