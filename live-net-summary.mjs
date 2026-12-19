// Local demonstration only. No wallet or real gift ingestion.
export function createLiveEarnings(creatorPercent){
 if(!Number.isInteger(creatorPercent)||creatorPercent<0||creatorPercent>100)throw new Error('invalid share');
 let gross=0n,finished=null;const seen=new Set();
 return Object.freeze({
  acceptTestGift(operation,coins){if(finished!==null||typeof operation!=='string'||!operation||seen.has(operation)||!Number.isSafeInteger(coins)||coins<=0)return false;seen.add(operation);gross+=BigInt(coins);return true;},
  finish(){if(finished===null){const hundredths=gross*BigInt(creatorPercent);const integer=hundredths/100n;const fraction=String(hundredths%100n).padStart(2,'0').replace(/0+$/,'');finished=Object.freeze({netCoins:integer.toLocaleString('pt-BR')+(fraction?','+fraction:'')});}return finished;}
 });
}

// Selected higher-value gifts use a transparent celebration in the demo.
export function isCelebrationGift(gift){return Number.isSafeInteger(gift?.coins)&&gift.coins>0&&(gift.id===17||gift.coins>=500);}
