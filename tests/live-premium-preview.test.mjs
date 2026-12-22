import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPremiumPreviewWallet} from '../live-premium-preview.mjs';
const gift={id:7,name:'Estrela',coins:30,icon:'★'};
test('single tap deducts the exact selected gift and unlocks simultaneously',()=>{
 const w=createPremiumPreviewWallet(1000);assert.equal(w.setOffer(gift),true);
 assert.deepEqual(w.state(),{balance:1000,offer:{id:'7',name:'Estrela',coins:30,icon:'★',exclusive:false},unlocked:false});
 const one=w.purchase();assert.equal(one.ok,true);assert.equal(one.balance,970);assert.equal(one.charged,30);assert.equal(one.unlocked,true);
 const repeated=w.purchase();assert.equal(repeated.charged,0);assert.equal(repeated.balance,970);assert.equal(repeated.unlocked,true);
});
test('insufficient funds or invalid gift cannot debit or unlock',()=>{
 const w=createPremiumPreviewWallet(25);assert.equal(w.setOffer({...gift,coins:29}),false);assert.equal(w.purchase().reason,'no_offer');
 assert.equal(w.setOffer(gift),true);assert.equal(w.purchase().reason,'insufficient');assert.equal(w.state().balance,25);assert.equal(w.state().unlocked,false);
});
test('new broadcast expires access but does not restore test money; offer cannot change after activation',()=>{
 const w=createPremiumPreviewWallet(100);w.setOffer(gift);assert.equal(w.setOffer({...gift,coins:50}),false);w.purchase();w.resetAccess();assert.equal(w.state().balance,70);assert.equal(w.state().unlocked,false);assert.equal(w.setOffer({...gift,coins:50}),true);w.purchase();assert.equal(w.state().balance,20);
});
