// Internal, in-memory reference only. Never import into deployed application.
// No wallet, payment provider, user accounts, storage paths or playback URLs.
import assert from 'node:assert/strict';
import test from 'node:test';

function sandbox({now = () => 100, eligible = () => true} = {}) {
  const offers = new Map(), operations = new Map(), receipts = new Map();
  const require = (condition, code) => { if (!condition) throw new Error(code); };
  const id = value => typeof value === 'string' && /^qa-[a-z0-9-]+$/.test(value);
  const get = key => { const offer = offers.get(key); require(offer, 'unavailable'); return offer; };
  const active = o => !o.revoked && eligible(o);
  const fresh = o => active(o) && now() < o.expires;
  const snapshot = o => Object.freeze({id:o.id, video:o.video, price:o.price, expires:o.expires, confirmed:!!o.confirmation});
  return Object.freeze({
    offer({id: key, seller, buyer, video, price, expires}) {
      require([key,seller,buyer,video].every(id) && seller !== buyer, 'invalid synthetic identifiers');
      require(Number.isSafeInteger(price) && price > 0 && Number.isSafeInteger(expires) && expires > now(), 'invalid quote');
      require(!offers.has(key), 'duplicate offer');
      const o = {id:key,seller,buyer,video,price,expires,revoked:false};
      require(eligible(o), 'ineligible');
      offers.set(key,o); return snapshot(o);
    },
    quote(key, actor) {
      const o = get(key); require(actor === o.buyer && fresh(o), 'unavailable');
      return snapshot(o);
    },
    confirm({key, actor, price, operation, consent}) {
      const o = get(key);
      require(actor === o.buyer && consent === true && price === o.price && id(operation), 'confirmation denied');
      if (operations.has(operation)) {
        require(operations.get(operation) === key && o.confirmation === operation && active(o), 'operation conflict');
        return snapshot(o);
      }
      require(fresh(o) && !o.confirmation, 'confirmation denied');
      operations.set(operation,key); o.confirmation = operation; return snapshot(o);
    },
    // Only this synthetic test harness can simulate settlement. Not a client API.
    simulateSettlement({key, operation, reference, price, approved}) {
      const o = get(key);
      require(active(o) && o.confirmation && o.confirmation === operation && id(reference) && price === o.price && approved === true, 'settlement denied');
      if (receipts.has(reference)) {
        require(receipts.get(reference) === key && o.receipt === reference, 'receipt conflict');
        return Object.freeze({simulated:true,reference});
      }
      require(now() < o.expires && !o.receipt, 'settlement denied');
      receipts.set(reference,key); o.receipt = reference; return Object.freeze({simulated:true,reference});
    },
    revoke(key) { get(key).revoked = true; },
    decision({key, actor, video}) {
      const o = offers.get(key);
      return Object.freeze({simulated:true, wouldAuthorize:!!(o && active(o) && o.buyer === actor && o.video === video && o.receipt)});
    }
  });
}
const Q = {id:'qa-offer',seller:'qa-seller',buyer:'qa-buyer',video:'qa-video',price:100,expires:200};
const C = {key:Q.id,actor:Q.buyer,price:Q.price,operation:'qa-operation',consent:true};
const S = {key:Q.id,operation:C.operation,reference:'qa-receipt',price:Q.price,approved:true};
const D = {key:Q.id,actor:Q.buyer,video:Q.video};
function setup(opts) { const m=sandbox(opts); m.offer(Q); return m; }
function settled(opts) { const m=setup(opts); m.confirm(C); m.simulateSettlement(S); return m; }
test('quote is private to named buyer and immutable',()=>{const m=setup(); const q=m.quote(Q.id,Q.buyer); assert.equal(q.price,100); assert.throws(()=>{q.price=1}); assert.throws(()=>m.quote(Q.id,'qa-other'));});
test('non-synthetic identities rejected',()=>assert.throws(()=>sandbox().offer({...Q,buyer:'real-user'})));
test('seller cannot buy own offer',()=>assert.throws(()=>sandbox().offer({...Q,buyer:Q.seller})));
test('invalid or noninteger prices rejected',()=>{for(const price of [0,-1,1.5,Infinity,NaN,'100']) assert.throws(()=>sandbox().offer({...Q,price}));});
test('offer refuses ineligible participants',()=>assert.throws(()=>sandbox({eligible:()=>false}).offer(Q)));
test('cannot replace an existing price',()=>assert.throws(()=>setup().offer({...Q,price:1})));
test('explicit buyer consent required',()=>assert.throws(()=>setup().confirm({...C,consent:false})));
test('third party or seller cannot confirm',()=>{for(const actor of ['qa-other',Q.seller]) assert.throws(()=>setup().confirm({...C,actor}));});
test('modified price rejected',()=>assert.throws(()=>setup().confirm({...C,price:1})));
test('expired quote cannot be accepted',()=>{let t=100;const m=setup({now:()=>t});t=200;assert.throws(()=>m.confirm(C));});
test('confirmation alone never authorizes viewing',()=>{const m=setup();m.confirm(C);assert.equal(m.decision(D).wouldAuthorize,false);});
test('no settlement without confirmation',()=>assert.throws(()=>setup().simulateSettlement(S)));
test('incorrect or failed settlement rejected',()=>{const m=setup();m.confirm(C);for(const changes of [{price:1},{approved:false},{operation:'qa-other'}])assert.throws(()=>m.simulateSettlement({...S,...changes}));});
test('confirmation retries idempotently, second operation denied',()=>{const m=setup();assert.deepEqual(m.confirm(C),m.confirm(C));assert.throws(()=>m.confirm({...C,operation:'qa-extra'}));});
test('duplicate settlement retries idempotently, second receipt denied',()=>{const m=settled();assert.deepEqual(m.simulateSettlement(S),{simulated:true,reference:S.reference});assert.throws(()=>m.simulateSettlement({...S,reference:'qa-extra'}));});
test('operation and receipt cannot be replayed for another offer',()=>{const m=settled();m.offer({...Q,id:'qa-second',video:'qa-second-video'});assert.throws(()=>m.confirm({...C,key:'qa-second'}));m.confirm({...C,key:'qa-second',operation:'qa-second-op'});assert.throws(()=>m.simulateSettlement({...S,key:'qa-second',operation:'qa-second-op'}));});
test('only exact buyer and video are authorized in simulation',()=>{const m=settled();assert.deepEqual(m.decision(D),{simulated:true,wouldAuthorize:true});for(const change of [{actor:Q.seller},{actor:'qa-other'},{video:'qa-other'},{key:'qa-other'}])assert.equal(m.decision({...D,...change}).wouldAuthorize,false);});
test('revocation or refund invalidates simulated access',()=>{const m=settled();m.revoke(Q.id);assert.equal(m.decision(D).wouldAuthorize,false);assert.throws(()=>m.simulateSettlement(S));});
test('current eligibility loss denies access and payment',()=>{let ok=true;const m=settled({eligible:()=>ok});ok=false;assert.equal(m.decision(D).wouldAuthorize,false);assert.throws(()=>m.simulateSettlement(S));});
test('late initial settlement rejected; no actual access result',()=>{let t=100;const m=setup({now:()=>t});m.confirm(C);t=200;assert.throws(()=>m.simulateSettlement(S));assert.deepEqual(m.decision(D),{simulated:true,wouldAuthorize:false});});
