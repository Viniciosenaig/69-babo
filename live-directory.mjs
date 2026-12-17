// Accept only records from an authenticated, authorized broadcast directory.
// This module does not establish whether a broadcast is actually streaming.
export function activeBroadcasts(records) {
 const seen=new Set();
 return (Array.isArray(records)?records:[]).filter(r=>{
  if(!r||typeof r.id!=='string'||!r.id||typeof r.hostId!=='string'||!r.hostId||r.status!=='live'||seen.has(r.id))return false;
  seen.add(r.id);return true;
 });
}
export function adjacentBroadcast(records,currentId,direction) {
 const list=activeBroadcasts(records);
 if(!list.length)return null;
 const i=list.findIndex(r=>r.id===currentId);
 if(i<0)return list[direction<0?list.length-1:0];
 return list[(i+(direction<0?-1:1)+list.length)%list.length];
}

// Classify stage gestures without triggering a reaction for diagonal drags.
export function stageGesture(dx,dy,{swipe=55,tap=12,dominance=1.3}={}) {
 if(!Number.isFinite(dx)||!Number.isFinite(dy))return 'none';
 const x=Math.abs(dx),y=Math.abs(dy);
 if(x>swipe&&x>y*dominance)return dx<0?'clean':'restore';
 if(y>swipe&&y>x*dominance)return dy<0?'next':'previous';
 return x<tap&&y<tap?'tap':'none';
}
