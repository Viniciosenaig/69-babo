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
