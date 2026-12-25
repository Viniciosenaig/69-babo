import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareLiveCards,mountLivePreview} from '../home-live-preview.mjs';
const origin='https://example.test',now=Date.parse('2026-12-21T20:00:00Z');
const base={id:'broadcast-1',hostId:'host-1',status:'live',visibility:'public',previewAllowed:true,playbackReady:true,test:false,
 username:'criador',displayName:'Criador',title:'Conversa',heartbeatAt:now-1000,previewExpiresAt:now+20000,
 roomUrl:'/live.html?broadcast=broadcast-1',posterUrl:'/api/live/broadcast-1/poster',previewUrl:'/api/live/broadcast-1/preview',avatarUrl:'/api/live/broadcast-1/avatar',viewerCount:7};
const get=records=>prepareLiveCards(records,{origin,now});
test('only confirmed public live cards with a direct matching playback route are prepared',()=>{
 const cards=get([base]);assert.equal(cards.length,1);assert.equal(cards[0].roomUrl,base.roomUrl);assert.equal(cards[0].clipUrl,base.previewUrl);assert.equal(cards[0].displayName,'Criador');assert.equal(cards[0].viewers,7);
});
test('private or premium rooms, rehearsals, unconfirmed, inactive and stale broadcasts never appear',()=>{
 for(const bad of [{visibility:'private'},{visibility:'premium'},{previewAllowed:false},{test:true},{test:undefined},{playbackReady:false},{status:'ended'},{heartbeatAt:now-61000},{heartbeatAt:now+6000},{previewExpiresAt:now},{username:undefined}]){
  assert.deepEqual(get([{...base,...bad}]),[],JSON.stringify(bad));
 }
});
test('never treats studio/demo URLs or untrusted media as real playable broadcasts',()=>{
 for(const bad of [{roomUrl:'/live.html?studio=1'},{roomUrl:'/live.html?broadcast=wrong'},{roomUrl:'https://other.test/live.html?broadcast=broadcast-1'},{posterUrl:'https://other.test/poster.png'},{posterUrl:'/private-media/a'}])assert.deepEqual(get([{...base,...bad}]),[]);
 assert.equal(get([{...base,previewUrl:'https://other.test/clip'}])[0].clipUrl,null);
 assert.equal(get([{...base,avatarUrl:'https://other.test/avatar'}])[0].avatarUrl,null);
});
test('one card per creator, viewer count is absent unless supplied and no connection means no cards',()=>{
 assert.equal(get([base,{...base,id:'broadcast-2',roomUrl:'/live.html?broadcast=broadcast-2'}]).length,1);
 assert.equal(get([{...base,viewerCount:undefined}])[0].viewers,null);
 const root={hidden:false,replaceChildren(){this.cleared=true}},status={hidden:true,textContent:''};
 mountLivePreview({root,status});assert.equal(root.hidden,true);assert.equal(root.cleared,true);assert.match(status.textContent,/preparação/);
});

