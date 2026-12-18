// Indicative conversion only. Historical ledger amounts and withdrawable balances are server-owned.
export function validateFinance(f){
 const fields=['buyerCoinMicrosBRL','creatorCoinMicrosBRL','platformCoinMicrosBRL','creatorPercent','platformPercent','firstWithdrawalCents','subsequentWithdrawalCents'];
 if(!f||fields.some(k=>!Number.isSafeInteger(f[k])||f[k]<=0))throw Error('Configuração financeira inválida');
 const [buyer,creator,platform]=[f.buyerCoinMicrosBRL,f.creatorCoinMicrosBRL,f.platformCoinMicrosBRL].map(BigInt);
 if(f.creatorPercent!==30||f.platformPercent!==70||creator+platform!==buyer||creator*100n!==buyer*BigInt(f.creatorPercent)||platform*100n!==buyer*BigInt(f.platformPercent))throw Error('Divisão financeira inconsistente');
 return f;
}
export function estimatedGiftCents(coins,finance){
 if(typeof coins==='number'&&!Number.isSafeInteger(coins))throw Error('Quantidade inválida');
 if(typeof coins!=='bigint'&&typeof coins!=='number'&&!(typeof coins==='string'&&/^\d+$/.test(coins)))throw Error('Quantidade inválida');
 const count=BigInt(coins);if(count<0n)throw Error('Quantidade inválida');
 return count*BigInt(validateFinance(finance).creatorCoinMicrosBRL)/10000n;
}
export function formatBRLCents(cents){
 if(typeof cents!=='bigint'||cents<0n)throw Error('Valor inválido');
 return 'R$ '+(cents/100n).toLocaleString('pt-BR')+','+(cents%100n).toString().padStart(2,'0');
}
let catalogPromise;
export function loadWalletCatalog(){
 if(!catalogPromise)catalogPromise=fetch('/babo-catalog.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Catálogo indisponível');return r.json();}).then(c=>{validateFinance(c.finance);return c;});
 return catalogPromise;
}
