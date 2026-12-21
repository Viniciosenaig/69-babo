import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mkdtemp,rm,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {evaluatePrivateContent,createContentAuthorizer} from '../server/content-authorization.mjs';
import {createPrivateMediaDelivery} from '../server/private-chat-delivery.mjs';
import {createIsolatedDiskStore} from '../server/private-chat-storage.mjs';
const T=1760000000000,until=T+60000,policy='candidate-v1',scope='private_paid_chat';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const [offerId,assetId,buyer,creator,participant,moderator,sessionId,threadId,receiptId,objectId]=Array.from({length:10},(_,i)=>id(i+1));
const bytes=Buffer.from(JSON.parse(readFileSync(new URL('./fixtures/private-chat-synthetic.json',import.meta.url)))['video.mp4'],'base64');
const descriptor={bucket:'chat-videos',kind:'video',mime:'video/mp4',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),objectId,version:'v1',ownerId:creator,storageName:creator+'/'+objectId+'.mp4'};
const same={assetId,sha256:descriptor.sha256,version:descriptor.version,scope,policyVersion:policy};
const identity=(userId,n,decision_scope='identity')=>({case_id:id(n),user_id:userId,environment:'production',decision_scope,provider_outcome:'completed',adult_confirmed:true,holder_confirmed:true,registry_match_confirmed:true,document_confirmed:null,liveness_confirmed:true,face_match_confirmed:true,observed_at:T-8000,valid_until:until});
const session={userId:buyer,sessionId,environment:'production',authenticatedAt:T-5000,expiresAt:until,revoked:false};
const context={offerId,assetId,session,now:T,policyVersion:policy};
function fixture(){
 const review={...same,decision:'approved',reviewedAt:T-4000,expiresAt:until,reviewerId:moderator,aal:'aal2',role:'moderator',revoked:false};
 const consents=[creator,participant].map((person,i)=>({...same,participantId:person,identityCaseId:id(21+i),decision:'granted',independentlyConfirmed:true,revoked:false,consentedAt:T-5000,expiresAt:until}));
 return {gate:true,environment:'production',offer:{id:offerId,assetId,buyerId:buyer,sellerId:creator,threadId,scope,revoked:false,priceCoins:100,giftId:2,createdAt:T-3000},asset:{id:assetId,creatorId:creator,createdAt:T-6000,revoked:false,descriptor:{...descriptor}},thread:{id:threadId,state:'accepted',blocked:false,acceptedAt:T-7000,participants:[buyer,creator]},receipt:{id:receiptId,offerId,assetId,buyerId:buyer,sellerId:creator,state:'settled',revoked:false,reversed:false,priceCoins:100,giftId:2,sha256:descriptor.sha256,version:descriptor.version,settledAt:T-2000},manifest:{...review,complete:true,participantIds:[creator,participant]},moderation:{...review},consents,identities:[identity(buyer,20,'age'),identity(creator,21),identity(participant,22)]};
}
test('synthetic complete trusted facts yield scoped short-lived authorization, limited by all prerequisite expiries',()=>{
 const facts=fixture();assert.equal(evaluatePrivateContent(facts,context).expiresAt,T+15000);
 facts.consents[1].expiresAt=T+100;const result=evaluatePrivateContent(facts,context);
 assert.equal(result.allowed,true);assert.equal(result.expiresAt,T+100);assert.equal(result.receiptId,receiptId);
});
for(const [name,mutate] of [
 ['closed gate',f=>f.gate=false],['sandbox facts',f=>f.environment='sandbox'],['wrong buyer',f=>f.offer.buyerId=id(99)],['wrong owner',f=>f.asset.descriptor.ownerId=id(99)],
 ['blocked conversation',f=>f.thread.blocked=true],['unaccepted conversation',f=>f.thread.state='pending'],['wrong conversation',f=>f.thread.participants=[buyer,id(99)]],
 ['reversed receipt',f=>f.receipt.reversed=true],['unsettled receipt',f=>f.receipt.state='pending'],['wrong coin value',f=>f.receipt.priceCoins=10],['wrong gift',f=>f.receipt.giftId=3],['wrong immutable version',f=>f.receipt.version='v2'],['future receipt',f=>f.receipt.settledAt=T+1],
 ['age-only creator',f=>f.identities[1].decision_scope='age'],['unverified participant',f=>f.identities[2].holder_confirmed=false],['expired identity',f=>f.identities[2].valid_until=T],
 ['sandbox identity',f=>f.identities[1].environment='sandbox'],['duplicate identity records',f=>f.identities.push(f.identities[1])],['missing buyer age verification',f=>f.identities.shift()],
 ['incomplete manifest',f=>f.manifest.complete=false],['creator omitted',f=>f.manifest.participantIds=[participant]],['duplicate participant',f=>f.manifest.participantIds=[creator,creator]],
 ['self review',f=>f.manifest.reviewerId=creator],['buyer reviews',f=>f.moderation.reviewerId=buyer],['weak reviewer authentication',f=>f.moderation.aal='aal1'],['unspecified review revocation',f=>delete f.moderation.revoked],
 ['moderation rejected',f=>f.moderation.decision='denied'],['moderation expired',f=>f.moderation.expiresAt=T],['wrong moderation policy',f=>f.moderation.policyVersion='old'],
 ['missing consent',f=>f.consents.pop()],['duplicate consent',f=>f.consents[1]=f.consents[0]],['revoked consent',f=>f.consents[1].revoked=true],['unconfirmed consent',f=>f.consents[1].independentlyConfirmed=false],
 ['wrong consent scope',f=>f.consents[1].scope='public'],['wrong consent file',f=>f.consents[1].sha256='0'.repeat(64)],['wrong identity case',f=>f.consents[1].identityCaseId=id(99)],['expired consent',f=>f.consents[1].expiresAt=T]
]){
 test('content authorization refuses '+name,()=>{const f=fixture();mutate(f);assert.deepEqual(evaluatePrivateContent(f,context),{allowed:false});});
}
test('invalid, expired and revoked sessions fail before facts load',async()=>{
 let read=0;for(const patch of [{revoked:true},{expiresAt:T},{environment:'sandbox'},{userId:null}]){
 const auth=createContentAuthorizer({enabled:true,policyVersion:policy,now:()=>T,verifySession:async()=>({...session,...patch}),loadFacts:async()=>{read++;return fixture();}});
 assert.deepEqual(await auth({credential:'synthetic',offerId,assetId}),{allowed:false});}
 assert.equal(read,0);assert.deepEqual(await createContentAuthorizer()({}),{allowed:false});
});
test('integrated private byte delivery rechecks consent after storage I/O and denies an outsider',async t=>{
 const root=await mkdtemp(join(tmpdir(),'69babo-consent-'));t.after(()=>rm(root,{recursive:true,force:true}));await chmod(root,0o700);
 const disk=await createIsolatedDiskStore(root);await disk.write(descriptor,bytes);
 const facts=fixture();let revoke=false,reads=0;
 const authorize=createContentAuthorizer({enabled:true,verifySession:async token=>token==='synthetic-buyer'?session:{...session,userId:id(99)},loadFacts:async()=>facts,now:()=>T,policyVersion:policy});
 const deliver=createPrivateMediaDelivery({enabled:true,authorize,now:()=>T,store:{async read(desc){reads++;const data=await disk.read(desc);if(revoke)facts.consents[1].revoked=true;return data;}}});
 const request=token=>new Request('http://localhost/private-media/'+offerId+'/'+assetId,{headers:{authorization:'Bearer '+token}});
 const first=await deliver(request('synthetic-buyer'));assert.equal(first.status,200);assert.deepEqual(Buffer.from(await first.arrayBuffer()),bytes);
 assert.equal((await deliver(request('outsider'))).status,404);assert.equal(reads,1);
 revoke=true;const second=await deliver(request('synthetic-buyer'));assert.equal(second.status,404);assert.equal((await second.arrayBuffer()).byteLength,0);
});
