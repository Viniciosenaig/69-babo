import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {isCelebrationGift} from '../live-net-summary.mjs';
const read=path=>fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
const sql=read('supabase-official-live-gift-catalog-hold.sql');
const reference=JSON.parse(read('babo-catalog.json'));
const catalog=JSON.parse(sql.split('$catalog$')[1]);
test('server candidate revision is an exact copy of the 40 reference LIVE gifts',()=>{
 assert.equal(catalog.length,40);
 assert.equal(new Set(catalog.map(x=>x.gift_id)).size,40);
 assert.deepEqual(catalog,reference.gifts.map(g=>({gift_id:g.id,label:g.name,coins:g.coins,category:g.category,celebration:isCelebrationGift(g)})));
});
test('only exact revision, gift and coin value match and a future revision is not selected automatically',()=>{
 assert.match(sql,/g\.revision=p_revision and g\.gift_id=p_gift and g\.coins=p_expected_coins/);
 assert.match(sql,/and p_revision=1\s+-- explicit candidate revision/);
 assert.match(sql,/primary key\(revision,gift_id\)/);
 assert.match(sql,/foreign key\(catalog_revision,catalog_gift_id,catalog_coins\)/);
});
test('LIVE catalog and receipt attribution remain private and immutable',()=>{
 assert.match(sql,/official_live_gift_catalog force row level security/);
 assert.match(sql,/revoke all on babo_internal\.official_live_gift_catalog from public,anon,authenticated,service_role/);
 assert.match(sql,/before update or delete on babo_internal\.official_live_gift_catalog/);
 assert.match(sql,/r\.coins=a\.catalog_coins/);
 assert.match(sql,/exists\(select 1 from babo_internal\.official_live_gift_allocations\)/);
});
test('no grant, payment, wallet operations or authorization bypass in the migration',()=>{
 assert.doesNotMatch(sql,/\bgrant\s+(select|execute|all|insert|update|delete)\b/i);
 assert.doesNotMatch(sql,/\b(?:insert\s+into|update|delete\s+from)\s+public\.(?:babo_coin_debits|babo_gift_receipts|babo_recharge_orders|babo_recharge_credits|bab_finance_settings)\b/i);
 assert.match(sql,/official_live_gift_transport_authorized[^;]*\$\$select false\$\$/);
 assert.match(sql,/and babo_internal\.official_live_gift_transport_authorized\(b\.id,auth\.uid\(\),s\.id\)/);
 assert.match(sql,/creator_share=30 and f\.platform_commission=70/);
 assert.match(sql,/revoke all on function babo_internal\.official_live_gift_preflight\(uuid,integer,integer,integer,uuid\) from public,anon,authenticated,service_role/);
});
