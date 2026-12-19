import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createDemoVideoPreview,creatorMediaStatus} from '../chat-inbox.mjs';
const lua={id:'lua'},alex={id:'alex'},catalog=JSON.parse(fs.readFileSync(new URL('../babo-catalog.json',import.meta.url)));
test('only fictional Lua offers private demo media',()=>{const v=createDemoVideoPreview();assert.equal(v.offers(lua).length,2);assert.deepEqual(v.offers(alex),[]);assert.deepEqual(v.offers(null),[]);});
test('video and photo gifts match existing catalog and immutable quotes',()=>{const v=createDemoVideoPreview();for(const o of v.offers(lua)){const g=catalog.gifts.find(g=>g.id===o.giftId);assert.equal(o.name,g.name);assert.equal(o.icon,g.icon);assert.equal(o.price,g.coins);assert.throws(()=>{o.price=1});}assert.throws(()=>v.offers(lua).pop());});
test('opening the chat never sends a gift',()=>{const v=createDemoVideoPreview();for(const o of v.offers(lua))assert.equal(v.isConfirmed(lua,o.mediaId),false);});
test('one explicit gift tap unlocks only that item in simulation',()=>{const v=createDemoVideoPreview(),[video,photo]=v.offers(lua);assert.equal(v.sendGift(lua,video.mediaId,video),true);assert.equal(v.isConfirmed(lua,video.mediaId),true);assert.equal(v.isConfirmed(lua,photo.mediaId),false);assert.equal(v.sendGift(lua,photo.mediaId,photo),true);});
test('wrong gift, amount, media or buyer cannot unlock item',()=>{const v=createDemoVideoPreview(),[o,p]=v.offers(lua);for(const [c,k,q] of [[lua,o.mediaId,{...o,price:1}],[lua,o.mediaId,{...o,giftId:p.giftId}],[lua,o.mediaId,p],[alex,o.mediaId,o],[lua,'other',o],[lua,o.mediaId,null]])assert.equal(v.sendGift(c,k,q),false);assert.equal(v.isConfirmed(lua,o.mediaId),false);});
test('double tap never sends same gift twice',()=>{const v=createDemoVideoPreview(),[o]=v.offers(lua);assert.equal(v.sendGift(lua,o.mediaId,o),true);assert.equal(v.sendGift(lua,o.mediaId,o),false);assert.equal(v.isConfirmed(alex,o.mediaId),false);});
test('blocked or pending contact cannot purchase',()=>{const v=createDemoVideoPreview(),[o]=v.offers(lua);for(const c of [{...lua,blocked:true},{...lua,request:true}]){assert.deepEqual(v.offers(c),[]);assert.equal(v.sendGift(c,o.mediaId,o),false);assert.equal(v.isConfirmed(c,o.mediaId),false);}});
test('fresh preview has no persistent gift',()=>{const v=createDemoVideoPreview(),[o]=v.offers(lua);v.sendGift(lua,o.mediaId,o);assert.equal(createDemoVideoPreview().isConfirmed(lua,o.mediaId),false);});

test('creator media card exposes status only, never gift, cost, or buyer balance',()=>{assert.deepEqual(creatorMediaStatus('photo',false),{label:'Sua foto privada',status:'Aguardando liberação'});assert.deepEqual(creatorMediaStatus('video',true),{label:'Seu vídeo privado',status:'Conteúdo liberado'});assert.equal(creatorMediaStatus('audio',true),null);});
