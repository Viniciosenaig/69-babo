import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRechargePostgresRehearsal} from '../server/recharge-postgres-rehearsal.mjs';
const cat=JSON.parse(readFileSync(new URL('../babo-catalog.json',import.meta.url)));
const sql=readFileSync(new URL('../server/recharge-postgres-draft.sql',import.meta.url),'utf8');
const i={environment:'sandbox',requestId:'request',buyerId:'buyer',sessionId:'session',coins:100,priceCents:599,firstOnly:true};
test('draft catalog exactly matches visible ten packages',()=>{
 const rows=sql.match(/insert into babo_recharge_draft.packages values([\s\S]*?);/)[1].match(/\((\d+),(\d+),(true|false)\)/g);
 assert.deepEqual(rows,cat.packages.map(p=>'('+p.coins+','+p.cents+','+(p.firstPurchaseOnly===true)+')'));
});
test('draft is rollback-only, private, invoker and not linked to real account tables',()=>{
 assert.match(sql,/^rollback;\s*$/m);assert.doesNotMatch(sql,/security definer|\bauth\.users\b|\bpublic\.babo_/i);
 assert.match(sql,/force row level security/);assert.match(sql,/revoke all on all functions/);
});
test('disabled or production adapter refuses to construct',()=>{
 for(const a of [{},{enabled:true,environment:'production',query:()=>{}},{enabled:true,environment:'sandbox'}])assert.throws(()=>createRechargePostgresRehearsal(a));
});
test('adapter parameterizes reservation and refuses production or incorrect checkout URL',async()=>{
 const calls=[];const repo=createRechargePostgresRehearsal({enabled:true,environment:'sandbox',query:async(...x)=>{calls.push(x);return {rows:[{value:true}]}}});
 assert.equal(await repo.reserve({...i,environment:'production'}),null);
 assert.equal(await repo.reserve(i),true);assert.deepEqual(calls[0],['select babo_recharge_draft.reserve($1,$2,$3,$4,$5,$6,$7) as value',['request','buyer','session','sandbox',100,599,true]]);
 assert.equal(await repo.attachPreference({preferenceId:'pref',checkoutUrl:'https://www.mercadopago.com.br'}),false);
 assert.equal(await repo.attachPreference({orderId:'order',requestId:'request',preferenceId:'pref',checkoutUrl:'https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id=pref'}),true);
 assert.equal(calls.length,2);
});
test('adapter only accepts synthetic collector and normalized sandbox payment',async()=>{
 const calls=[];const repo=createRechargePostgresRehearsal({enabled:true,environment:'sandbox',query:async(...x)=>{calls.push(x);return {rows:[{value:'credited'}]}}});
 const p={orderId:'order',environment:'sandbox',collectorId:'12345',paymentId:'9001',preferenceId:'pref',amountCents:599,refundedCents:0,status:'approved',observedAt:100};
 assert.equal(await repo.reconcile({...p,collectorId:'999'}),'conflict');assert.equal(await repo.reconcile({...p,environment:'production'}),'conflict');
 assert.equal(await repo.reconcile(p),'credited');assert.deepEqual(calls[0],['select babo_recharge_draft.reconcile($1,$2,$3,$4,$5,$6,$7,$8,$9) as value',['order','sandbox','12345','9001','pref',599,0,'approved',100]]);
});
test('malformed SQL response fails closed',async()=>{
 const repo=createRechargePostgresRehearsal({enabled:true,environment:'sandbox',query:async()=>({rows:[]})});
 await assert.rejects(repo.reserve(i),/Missing result/);
});
