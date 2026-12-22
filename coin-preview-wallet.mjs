// Fictional balance for UI rehearsal only. No credentials, backend balances or payments.
export const COIN_RECHARGE_PATH='/wallet.html#recarga';
export const COIN_SHORTAGE_TEXT='Saldo insuficiente. Faça uma recarga se desejar continuar.';
const KEY='babo-simulation-coins-v1';
export function createCoinPreviewWallet(initial=1000,onChange=()=>{}){
 if(!Number.isSafeInteger(initial)||initial<0)throw new TypeError('Invalid test balance');
 let balance=initial;
 return Object.freeze({
  get balance(){return balance},
  spend(coins){
   if(!Number.isSafeInteger(coins)||coins<=0)return {ok:false,reason:'invalid',charged:0,balance};
   if(balance<coins)return {ok:false,reason:'insufficient',charged:0,balance};
   balance-=coins;onChange(balance);return {ok:true,reason:'purchased',charged:coins,balance};
  }
 });
}
let browserWallet;
export function getBrowserPreviewWallet(){
 if(browserWallet)return browserWallet;
 let initial=1000;
 try{const saved=globalThis.sessionStorage?.getItem(KEY);if(saved!==null&&saved!==undefined&&/^\d+$/.test(saved)&&Number.isSafeInteger(Number(saved)))initial=Number(saved);}catch{}
 browserWallet=createCoinPreviewWallet(initial,balance=>{try{globalThis.sessionStorage?.setItem(KEY,String(balance));}catch{}});
 return browserWallet;
}
export function makeRechargeLink(doc){
 const a=doc.createElement('a');a.href=COIN_RECHARGE_PATH;a.target='_blank';a.rel='noopener noreferrer';a.className='coin-recharge-link';a.textContent='Comprar mais moedas';return a;
}
