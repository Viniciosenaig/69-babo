import test from 'node:test';
import assert from 'node:assert/strict';
import {LiveTransport} from '../live-transport.mjs';
const auth=()=>({broadcastId:'demo',token:'test-only',expiresAt:Date.now()+60000});
test('reject expired authorization before connecting',async()=>{const t=new LiveTransport();await assert.rejects(t.connect({connect(){assert.fail('provider called')}},{...auth(),expiresAt:0}));});
test('reject missing token',async()=>{await assert.rejects(new LiveTransport().connect({connect(){assert.fail('provider called')}},{...auth(),token:''}));});
test('disconnect closes connection once',async()=>{let closed=0;const t=new LiveTransport();assert.equal(await t.connect({connect:async()=>({close(){closed++}})},auth()),true);t.disconnect();t.disconnect();assert.equal(closed,1);});
test('late connection after disconnect is closed',async()=>{let resolve,closed=0;const t=new LiveTransport();const p=t.connect({connect:()=>new Promise(r=>resolve=r)},auth());t.disconnect();resolve({close(){closed++}});assert.equal(await p,false);assert.equal(closed,1);});
test('replacement closes previous connection',async()=>{let closed=0;const t=new LiveTransport();const provider={connect:async()=>({close(){closed++}})};await t.connect(provider,auth());await t.connect(provider,auth());assert.equal(closed,1);t.disconnect();assert.equal(closed,2);});
test('invalid provider result rejected',async()=>{await assert.rejects(new LiveTransport().connect({connect:async()=>null},auth()));});
test('authorization expiration closes a connected session without waiting for client action',async()=>{
 let now=1000,closed=0,timer;
 const t=new LiveTransport({now:()=>now,schedule:(fn,delay)=>{assert.equal(delay,1000);timer=fn;return 1},cancel:()=>{}});
 assert.equal(await t.connect({connect:async()=>({close(){closed++}})},{...auth(),expiresAt:2000}),true);
 now=2000;timer();assert.equal(closed,1);t.disconnect();assert.equal(closed,1);
});
test('a mutated authorization cannot extend the snapshotted grant during negotiation',async()=>{
 let now=1000,closed=0,finish;
 const t=new LiveTransport({now:()=>now}), mutable={...auth(),expiresAt:2000};
 const pending=t.connect({connect:grant=>{assert.equal(grant.expiresAt,2000);return new Promise(r=>finish=r)}},mutable);
 mutable.expiresAt=3000;now=2001;finish({close(){closed++}});assert.equal(await pending,false);assert.equal(closed,1);
});
