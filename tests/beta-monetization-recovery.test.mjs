import test from 'node:test';
import assert from 'node:assert/strict';
import { betaMonPending } from '../beta-public/monetizacao.js';
const first={id:'10000000-0000-4000-8000-000000000001',code:'ads-week',cents:9990,subject:'Marca Aurora'};
const second={id:'10000000-0000-4000-8000-000000000002',code:'vip-diamond',cents:3990,subject:null};
function storage(){
 const items=new Map();
 return {items,getItem:key=>items.get(key)??null,setItem:(key,value)=>items.set(key,String(value)),removeItem:key=>items.delete(key)};
}
test('same account and tab retain the exact request between instances, clearing only the matching receipt',()=>{
 const s=storage(),a=betaMonPending(s,'account-a');assert.equal(a.read(),null);
 a.save(first);
 const reloaded=betaMonPending(s,'account-a');
 assert.deepEqual(reloaded.read(),first);
 reloaded.save(first);assert.throws(()=>reloaded.save(second),/another pending/);
 assert.throws(()=>reloaded.clear(second),/pending order changed/);
 assert.deepEqual(reloaded.read(),first);
 reloaded.clear(first);assert.equal(reloaded.read(),null);
 reloaded.save(second);assert.deepEqual(reloaded.read(),second);
});
test('two authenticated accounts cannot see or clear one another’s attempts',()=>{
 const s=storage(),a=betaMonPending(s,'account-a'),b=betaMonPending(s,'account-b');
 a.save(first);assert.equal(b.read(),null);assert.throws(()=>b.clear(first),/pending order changed/);
 b.save(second);a.clear(first);
 assert.deepEqual(b.read(),second);assert.equal(a.read(),null);
});
test('malformed UUID, price, plan and subject are rejected without overwriting the original',()=>{
 const s=storage(),a=betaMonPending(s,'account-a');
 for(const bad of [{...first,id:['10000000-0000-4000-8000-000000000001']},{...first,cents:'9990'},{...first,code:'<script>'},{...first,subject:'<img src=x>'}])assert.throws(()=>a.save(bad),/invalid pending order/);
 a.save(first);
 assert.throws(()=>a.save({...first,cents:9991}),/another pending order/);
 assert.throws(()=>a.save({...first,subject:'Outra Marca'}),/another pending order/);
 assert.deepEqual(a.read(),first);
 const key=[...s.items.keys()][0];s.setItem(key,'{"id":"bad"}');
 assert.throws(()=>a.read(),/invalid pending order/);assert.throws(()=>a.save(second),/invalid pending order/);
 assert.equal(s.getItem(key),'{"id":"bad"}');
});
test('blocked or silently unsuccessful storage writes fail before any new request can be dispatched',()=>{
 const s=storage(),a=betaMonPending(s,'account-a');
 s.setItem=()=>{};assert.throws(()=>a.save(first),/not saved/);
 s.setItem=()=>{throw Error('blocked');};assert.throws(()=>a.save(first),/blocked/);
 assert.equal(a.read(),null);
});
test('failed cleanup retains the original operation and refuses a different request',()=>{
 const s=storage(),a=betaMonPending(s,'account-a');
 a.save(first);const remove=s.removeItem;s.removeItem=()=>{};
 assert.throws(()=>a.clear(first),/not cleared/);
 assert.throws(()=>a.save(second),/another pending order/);
 s.removeItem=remove;a.clear(first);assert.equal(a.read(),null);
});
