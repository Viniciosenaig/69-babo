import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {estimatedGiftCents,formatBRLCents,validateFinance} from '../wallet-conversion.mjs';
const {finance: rates}=JSON.parse(readFileSync(new URL('../babo-catalog.json',import.meta.url),'utf8'));
const net=(credits,debits,reversed)=>credits-debits+reversed;
const earnings=(gifts,reversed)=>(gifts-reversed)*BigInt(rates.creatorCoinMicrosBRL);
test('full reversal restores buyer balance',()=>assert.equal(net(1000n,300n,300n),1000n));
test('full gift reversal removes creator earnings',()=>assert.equal(earnings(300n,300n),0n));
test('creator conversion uses integer micros',()=>assert.equal(earnings(1000n,0n),13500000n));
test('withdrawal thresholds',()=>{const eligible=(cents,previous)=>cents>=(previous?10000:5000);assert.equal(eligible(4999,false),false);assert.equal(eligible(5000,false),true);assert.equal(eligible(9999,true),false);assert.equal(eligible(10000,true),true);});
test('base revenue split matches 70% platform and 30% creator',()=>{const {buyerCoinMicrosBRL:base,creatorCoinMicrosBRL:creator,platformCoinMicrosBRL:platform}=rates;assert.equal(rates.platformPercent,70);assert.equal(rates.creatorPercent,30);assert.equal(creator+platform,base);assert.equal(creator*100,base*30);assert.equal(platform*100,base*70);});
// Reference-model tests only; database permissions, concurrency and RPCs require integration tests.

test('wallet and simulator use the same 30% estimate',()=>{assert.equal(estimatedGiftCents(10000,rates),13500n);assert.equal(formatBRLCents(13500n),'R$ 135,00');assert.equal(estimatedGiftCents(1,rates),1n);assert.equal(estimatedGiftCents(0,rates),0n);});
test('invalid or inconsistent rate is refused',()=>{assert.throws(()=>validateFinance({...rates,creatorCoinMicrosBRL:18000}));assert.throws(()=>estimatedGiftCents(-1,rates));assert.throws(()=>estimatedGiftCents(1.5,rates));assert.throws(()=>estimatedGiftCents(null,rates));});
test('wallet both views use common implementation and never old hard-coded rate',()=>{const html=readFileSync(new URL('../wallet.html',import.meta.url),'utf8');assert.equal((html.match(/estimatedGiftCents\(/g)||[]).length,2);assert.doesNotMatch(html,/count\*18n\/10n/);assert.match(html,/pagamentos|pagamento indisponível/i);});

test('internally consistent but unauthorized commission split is refused',()=>{assert.throws(()=>validateFinance({...rates,creatorPercent:40,platformPercent:60,creatorCoinMicrosBRL:18000,platformCoinMicrosBRL:27000}));});
test('commercial preview stays disabled and withdrawal rules are preserved',()=>{const catalog=JSON.parse(readFileSync(new URL('../babo-catalog.json',import.meta.url),'utf8'));assert.equal(catalog.status,'preview');assert.equal(catalog.rechargeSelection.paymentsEnabled,false);assert.equal(catalog.contentUnlock.enabled,false);assert.equal(rates.manual,true);assert.equal(rates.firstWithdrawalCents,5000);assert.equal(rates.subsequentWithdrawalCents,10000);});
