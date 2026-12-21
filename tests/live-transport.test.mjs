import test from 'node:test';
import assert from 'node:assert/strict';
import {LiveTransport} from '../live-transport.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const auth=(now=Date.now())=>({allowed:true,leaseEnforced:true,broadcastId:id(1),providerRoomId:id(2),userId:id(3),sessionId:id(4),grantId:id(5),role:'viewer',scope:'live_subscribe',revision:1,token:'test-only',expiresAt:now+9000});
test('reject expired authorization before connecting',async()=>{const t=new LiveTransport();await assert.rejects(t.connect({connect(){assert.fail('provider called')}},{...auth(),expiresAt:0}));});
test('reject missing token',async()=>{await assert.rejects(new LiveTransport().connect({connect(){assert.fail('provider called')}},{...auth(),token:''}));});
test('disconnect closes connection once',async()=>{let closed=0;const t=new LiveTransport();assert.equal(await t.connect({connect:async()=>({close(){closed++}})},auth()),true);t.disconnect();t.disconnect();assert.equal(closed,1);});
test('late connection after disconnect is closed',async()=>{let resolve,closed=0;const t=new LiveTransport();const p=t.connect({connect:()=>new Promise(r=>resolve=r)},auth());t.disconnect();resolve({close(){closed++}});assert.equal(await p,false);assert.equal(closed,1);});
test('replacement closes previous connection',async()=>{let closed=0;const t=new LiveTransport();const provider={connect:async()=>({close(){closed++}})};await t.connect(provider,auth());await t.connect(provider,auth());assert.equal(closed,1);t.disconnect();assert.equal(closed,2);});
test('invalid provider result rejected',async()=>{await assert.rejects(new LiveTransport().connect({connect:async()=>null},auth()));});
test('reject forged roles, unenforced lease and excessive validity',async()=>{
 for(const patch of [{role:'publisher'},{leaseEnforced:false},{expiresAt:Date.now()+60000},{sessionId:'foreign'}, {allowed:false}]){
  await assert.rejects(new LiveTransport().connect({connect:()=>assert.fail('provider called')},{...auth(),...patch}));
 }
});
const clock=()=>{let time=1000000,timer=null;return {now:()=>time,schedule:(fn,ms)=>{timer=fn;return 1;},cancel:()=>{timer=null},advance(ms){time+=ms;timer?.();}};};
test('active lease expiration aborts and closes transport exactly once',async()=>{
 const c=clock(),t=new LiveTransport(c);let signal,closed=0;
 await t.connect({connect:async(_a,options)=>{signal=options.signal;return {close(){closed++}};}},auth(c.now()));
 c.advance(9000);assert.equal(signal.aborted,true);assert.equal(closed,1);t.disconnect();assert.equal(closed,1);
});
test('expiration while connecting closes a late result; cannot restore it',async()=>{
 const c=clock(),t=new LiveTransport(c);let resolve,signal,closed=0;
 const p=t.connect({connect:(_a,options)=>{signal=options.signal;return new Promise(r=>resolve=r)}},auth(c.now()));
 c.advance(9000);assert.equal(signal.aborted,true);resolve({close(){closed++}});assert.equal(await p,false);assert.equal(closed,1);
});
test('cancelled rejection does not overwrite newer connection',async()=>{
 let reject,closed=0;const t=new LiveTransport();const old=t.connect({connect:()=>new Promise((_r,j)=>reject=j)},auth());
 assert.equal(await t.connect({connect:async()=>({close(){closed++}})},auth()),true);
 reject(Error('cancelled'));assert.equal(await old,false);assert.equal(closed,0);t.disconnect();assert.equal(closed,1);
});
test('close error on replacement does not block safe shutdown or next connection',async()=>{
 const t=new LiveTransport();await t.connect({connect:async()=>({close(){throw Error('close failed')}})},auth());
 assert.equal(await t.connect({connect:async()=>({close(){}})},auth()),true);t.disconnect();
});
