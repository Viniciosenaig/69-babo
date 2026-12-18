import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {finance: rates}=JSON.parse(readFileSync(new URL('../babo-catalog.json',import.meta.url),'utf8'));
const net=(credits,debits,reversed)=>credits-debits+reversed;
const earnings=(gifts,reversed)=>(gifts-reversed)*BigInt(rates.creatorCoinMicrosBRL);
test('full reversal restores buyer balance',()=>assert.equal(net(1000n,300n,300n),1000n));
test('full gift reversal removes creator earnings',()=>assert.equal(earnings(300n,300n),0n));
test('creator conversion uses integer micros',()=>assert.equal(earnings(1000n,0n),13500000n));
test('withdrawal thresholds',()=>{const eligible=(cents,previous)=>cents>=(previous?10000:5000);assert.equal(eligible(4999,false),false);assert.equal(eligible(5000,false),true);assert.equal(eligible(9999,true),false);assert.equal(eligible(10000,true),true);});
test('base revenue split matches 70% platform and 30% creator',()=>{const {buyerCoinMicrosBRL:base,creatorCoinMicrosBRL:creator,platformCoinMicrosBRL:platform}=rates;assert.equal(rates.platformPercent,70);assert.equal(rates.creatorPercent,30);assert.equal(creator+platform,base);assert.equal(creator*100,base*30);assert.equal(platform*100,base*70);});
// Reference-model tests only; database permissions, concurrency and RPCs require integration tests.
