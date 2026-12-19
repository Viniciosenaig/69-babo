import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const sql=fs.readFileSync(new URL('../supabase-official-live-gift-atomic-hold.sql',import.meta.url),'utf8');
const catalog=JSON.parse(fs.readFileSync(new URL('../babo-catalog.json',import.meta.url))).gifts;
const sendSQL=sql.slice(sql.indexOf('create function babo_internal.official_live_gift_send('));
test('private hard hold, release and transport checks precede any wallet write',()=>{
 const firstDebit=sendSQL.indexOf('insert into public.babo_coin_debits');
 assert.ok(firstDebit>0);
 for (const phrase of ['not babo_internal.official_live_gift_atomic_enabled()', 'official_live_gift_release', 'official_live_gift_transport_authorized(v_broadcast.id,v_buyer,v_session)', 'official_live_gift_preflight(p_broadcast']) {
  assert.ok(sendSQL.indexOf(phrase)>=0&&sendSQL.indexOf(phrase)<firstDebit,phrase);
 }
 assert.match(sql,/official_live_gift_atomic_enabled\(\)[\s\S]*?\$\$select false\$\$/);
 assert.doesNotMatch(sql,/\bgrant\s+(execute|select|all|insert|update|delete)\b/i);
 assert.match(sql,/revoke all on function babo_internal\.official_live_gift_send\(uuid,integer,integer,integer,uuid\) from public,anon,authenticated,service_role/);
});
test('wallet lock, operation lock, room lock and immutable allocation are ordered before receipt verification',()=>{
 const order=['hashtextextended(v_buyer::text,6901)','hashtextextended(p_operation::text,6902)','where b.id=p_broadcast for share','v_event_at:=clock_timestamp()','insert into public.babo_coin_debits','insert into public.babo_gift_receipts','insert into babo_internal.official_live_gift_allocations','is distinct from v_debit','return v_debit'];
 let last=-1;
 for(const term of order){const index=sendSQL.indexOf(term,last+1);assert.ok(index>last,term);last=index;}
 assert.match(sendSQL,/v_catalog\.coins,'gift',v_event_at/);
 assert.match(sendSQL,/v_catalog\.coins,v_event_at/);
 assert.match(sendSQL,/v_finance\.creator_share,v_event_at,v_catalog\.revision,v_catalog\.gift_id,v_catalog\.coins/);
 assert.doesNotMatch(sendSQL,/exception\s+when/i);
});
test('receipt replay checks original actor, operation, room, price and reversals; both channels lock the same debit row',()=>{
 assert.match(sql,/d\.buyer_id=auth\.uid\(\) and d\.operation_id=p_operation/);
 assert.match(sql,/a\.broadcast_id=p_broadcast and a\.catalog_revision=p_revision and a\.catalog_gift_id=p_gift/);
 assert.match(sql,/a\.catalog_coins=p_expected_coins and r\.coins=p_expected_coins and d\.coins=p_expected_coins/);
 assert.match(sql,/d\.created_at<=coalesce\(b\.ended_at,clock_timestamp\(\)\)/);
 assert.match(sql,/coin_reversal_entries e where e\.debit_id=d\.id/);
 assert.match(sql,/babo_coin_reversal_reviews rv where rv\.debit_id=d\.id/);
 assert.match(sql,/official_chat_video_confirmations c where c\.gift_receipt_debit_id=d\.id or c\.operation_id=d\.operation_id/);
 assert.match(sql,/where d\.id=new\.debit_id for update/);
 assert.match(sql,/where d\.id=new\.gift_receipt_debit_id for update/);
 assert.match(sql,/official_live_gift_allocations a where a\.debit_id=new\.gift_receipt_debit_id/);
});

// Synthetic specification model, never used for actual payments. Commit the cloned
// state only after every stage succeeds; this cannot prove PostgreSQL concurrency.
function model(){
 let state={wallet:{viewer:200,other:600,host:100},rooms:{a:{host:'host',open:true},b:{host:'host2',open:true}},debits:[],receipts:[],allocations:[],chatOps:[],reversed:[],reviewed:[]};
 const inspect=()=>structuredClone(state);
 const deny=()=>{throw Error('unavailable');};
 function send({buyer='viewer',room='a',revision=1,gift=10,coins=100,op='op',authorized=true,failStage}={}){
  if(!authorized)deny();
  const prior=state.debits.find(d=>d.op===op);
  if(prior){
   const r=state.receipts.find(x=>x.op===op),a=state.allocations.find(x=>x.op===op);
   if(prior.buyer!==buyer||a?.room!==room||a?.gift!==gift||a?.revision!==revision||r?.coins!==coins||state.reversed.includes(op)||state.reviewed.includes(op)||state.chatOps.includes(op))deny();
   return prior.op;
  }
  const next=structuredClone(state),live=next.rooms[room],item=catalog.find(g=>g.id===gift);
  if(revision!==1||!item||item.coins!==coins||!live?.open||live.host===buyer||next.wallet[buyer]<coins||next.wallet[buyer]===undefined||next.chatOps.includes(op))deny();
  next.wallet[buyer]-=coins;next.debits.push({op,buyer,coins});
  if(failStage==='debit')deny();
  next.receipts.push({op,recipient:live.host,coins});
  if(failStage==='receipt')deny();
  next.allocations.push({op,room,revision,gift,coins,share:30});
  if(failStage==='allocation')deny();
  state=next;return op;
 }
 function totalHundredths(room){
  return state.allocations.filter(a=>a.room===room&&!state.reversed.includes(a.op)&&!state.reviewed.includes(a.op)&&!state.chatOps.includes(a.op)).reduce((n,a)=>n+BigInt(a.coins)*BigInt(a.share),0n);
 }
 return {send,inspect,totalHundredths,close:room=>state.rooms[room].open=false,chat:op=>state.chatOps.push(op),reverse:op=>state.reversed.push(op),review:op=>state.reviewed.push(op)};
}
test('synthetic all-or-nothing model keeps wallet and ledgers unchanged at every injected failure',()=>{
 for(const stage of ['debit','receipt','allocation']){
  const f=model(),before=f.inspect();assert.throws(()=>f.send({failStage:stage}),/unavailable/);assert.deepEqual(f.inspect(),before);
 }
});
test('synthetic replay returns one receipt and rejects cross-room, cross-user and altered price reuse',()=>{
 const f=model();assert.equal(f.send(),f.send());assert.equal(f.inspect().debits.length,1);assert.equal(f.inspect().wallet.viewer,100);
 for(const args of [{room:'b'},{buyer:'other'},{gift:7,coins:30},{revision:2},{coins:101}])assert.throws(()=>f.send(args),/unavailable/);
 assert.equal(f.inspect().receipts.length,1);assert.equal(f.inspect().allocations.length,1);
 f.close('a');assert.equal(f.send(),'op');assert.throws(()=>f.send({op:'new'}),/unavailable/);
});
test('synthetic separate LIVE summaries are exact and exclude reversed, disputed or private media operations',()=>{
 const f=model();f.send();f.send({gift:7,coins:30,op:'star'});f.send({buyer:'other',room:'b',gift:18,coins:500,op:'rocket'});
 assert.equal(f.totalHundredths('a'),3900n);assert.equal(f.totalHundredths('b'),15000n);
 f.review('star');assert.equal(f.totalHundredths('a'),3000n);assert.throws(()=>f.send({gift:7,coins:30,op:'star'}),/unavailable/);
 f.reverse('op');assert.equal(f.totalHundredths('a'),0n);
 f.chat('rocket');assert.equal(f.totalHundredths('b'),0n);
});
test('synthetic unavailable cases do not create a debit, receipt or allocation',()=>{
 const f=model();f.chat('private-gift');const before=f.inspect();
 for(const args of [{authorized:false},{op:'private-gift'},{buyer:'host'},{gift:18,coins:500},{gift:999},{coins:0},{revision:2}]){
  assert.throws(()=>f.send(args),/unavailable/);assert.deepEqual(f.inspect(),before);
 }
});
