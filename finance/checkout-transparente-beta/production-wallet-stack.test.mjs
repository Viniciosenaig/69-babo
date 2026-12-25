import test from 'node:test';
import assert from 'node:assert/strict';
import {makeProductionWalletStack} from './production-wallet-stack.mjs';
test('unconfigured stack closes wallet and webhook without touching database or provider',async()=>{
 const s=makeProductionWalletStack({db:{query(){assert.fail('database');}},transport:()=>assert.fail('provider')});
 assert.equal((await s.wallet(new Request('https://69babo.com.br/orders',{method:'POST'}))).status,503);
 assert.equal((await s.webhook(new Request('https://edge.example.invalid/webhook',{method:'POST'}))).status,503);
 assert.equal((await s.drain()).claimed,0);
});
test('settlement can continue after public pause without enabling order emission',async()=>{
 let dbContact=0;
 const s=makeProductionWalletStack({config:{environment:'production',bindingConfirmed:true,privateSettlementEnabled:true,publicOrdersEnabled:false,releaseApproved:true,webhookAndCreditVerified:true,applicationId:'111',sellerId:'222'},
 webhookSecret:'fixture-reconciliation-webhook-only-1234',marketplaceToken:'fixture-marketplace-token-only-1234',
 db:{async query(){dbContact++;return {rows:[{job:null}]};}},transport:()=>assert.fail('provider')});
 assert.equal((await s.wallet(new Request('https://69babo.com.br/orders',{method:'POST'}))).status,503);
 assert.equal((await s.drain()).claimed,0);
 assert.equal(dbContact,1);
});
