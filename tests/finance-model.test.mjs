import test from 'node:test';
import assert from 'node:assert/strict';
const net=(credits,debits,reversed)=>credits-debits+reversed;
const earnings=(gifts,reversed)=>(gifts-reversed)*18000n;
test('full reversal restores buyer balance',()=>assert.equal(net(1000n,300n,300n),1000n));
test('full gift reversal removes creator earnings',()=>assert.equal(earnings(300n,300n),0n));
test('creator conversion uses integer micros',()=>assert.equal(earnings(1000n,0n),18000000n));
test('withdrawal thresholds',()=>{const eligible=(cents,previous)=>cents>=(previous?10000:5000);assert.equal(eligible(4999,false),false);assert.equal(eligible(5000,false),true);assert.equal(eligible(9999,true),false);assert.equal(eligible(10000,true),true);});
test('base revenue split',()=>assert.equal(18000n+27000n,45000n));
// Reference-model tests only; database permissions, concurrency and RPCs require integration tests.
