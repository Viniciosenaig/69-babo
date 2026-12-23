// Visual rehearsal only. No provider calls, payment identifiers, card data or real balance.
export function createCheckoutPreview(packages){
 const eligible=packages.filter(p=>Number.isSafeInteger(p.coins)&&p.coins>0&&Number.isSafeInteger(p.cents)&&p.cents>0);
 const copy=p=>Object.freeze({name:String(p.name),coins:p.coins,cents:p.cents,firstPurchaseOnly:p.firstPurchaseOnly===true});
 let selected=null,order=null,method='pix',status='idle';
 const open=p=>{order=copy(p);method='pix';status='awaiting';return state();};
 function state(){return {selected,order,method,status};}
 return {
  state,reset(){selected=null;order=null;status='idle';method='pix';},
  select(coins,first){const p=eligible.find(p=>p.coins===coins&&(first||!p.firstPurchaseOnly));selected=p?copy(p):null;return selected;},
  confirm(consent){if(!consent||!selected||status!=='idle')return null;return open(selected);},
  example(){const p=eligible.find(p=>!p.firstPurchaseOnly)||eligible[0];return p&&status==='idle'?open(p):null;},
  setMethod(value){if(status!=='awaiting'||!['pix','card'].includes(value))return false;method=value;return true;},
  simulateApproval(){if(status!=='awaiting'||!order)return false;status='approved_simulated';return true;},
  close(){order=null;status='idle';method='pix';}
 };
}
