import test from 'node:test';
import assert from 'node:assert/strict';
// Reference release contract only; not a deployed classifier or storage policy.
function canPublish(object, verdict) {
 return Boolean(object && verdict && object.owner && object.owner === verdict.owner && object.version && object.version === verdict.version && verdict.trusted === true && verdict.technical === 'pass' && verdict.content === 'pass' && !verdict.revoked);
}
const image={owner:'user-a',version:'v1'};
const valid={owner:'user-a',version:'v1',trusted:true,technical:'pass',content:'pass'};
test('validated exact version',()=>assert.equal(canPublish(image,valid),true));
test('replacement invalidates result',()=>assert.equal(canPublish({...image,version:'v2'},valid),false));
test('missing or unavailable classifier',()=>assert.equal(canPublish(image,null),false));
test('inconclusive or prohibited content',()=>{for(const content of ['unknown','fail','error'])assert.equal(canPublish(image,{...valid,content}),false)});
test('untrusted client verdict',()=>assert.equal(canPublish(image,{...valid,trusted:false}),false));
test('invalid technical result',()=>assert.equal(canPublish(image,{...valid,technical:'fail'}),false));
test('revoked or deleted image',()=>{assert.equal(canPublish(image,{...valid,revoked:true}),false);assert.equal(canPublish(null,valid),false)});

test('verdict cannot be reused across accounts',()=>assert.equal(canPublish({...image,owner:'user-b'},valid),false));
test('missing owner fails closed',()=>assert.equal(canPublish({version:'v1'},valid),false));
test('missing version fails closed',()=>assert.equal(canPublish({owner:'user-a'},valid),false));
