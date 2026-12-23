import {createCoinPreviewWallet} from './coin-preview-wallet.mjs';
// Local-only test wallet. Never call a payment service or grant real media access.
export function createPremiumPreviewWallet(initialBalance=1000,wallet=createCoinPreviewWallet(initialBalance)){
 if(!Number.isSafeInteger(initialBalance)||initialBalance<0)throw new TypeError('Invalid test balance');
 let offer=null,unlocked=false;
 const state=()=>({balance:wallet.balance,offer:offer?{...offer}:null,unlocked});
 return {
  state,
  setOffer(gift){
   if(offer||!gift||!Number.isSafeInteger(gift.coins)||gift.coins<30||typeof gift.name!=='string'||!gift.name.trim())return false;
   offer={id:String(gift.id),name:gift.name,coins:gift.coins,icon:String(gift.icon||'🎁'),exclusive:gift.exclusive===true};return true;
  },
  resetAccess(){offer=null;unlocked=false;return state();},
  purchase(){
   if(!offer)return {ok:false,reason:'no_offer',charged:0,...state()};
   if(unlocked)return {ok:true,reason:'already_unlocked',charged:0,...state()};
   const result=wallet.spend(offer.coins);if(!result.ok)return {...result,...state()};
   const charged=result.charged;unlocked=true;
   return {ok:true,reason:'purchased',charged,...state()};
  }
 };
}
