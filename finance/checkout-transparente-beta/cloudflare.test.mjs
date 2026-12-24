import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
import {readFile} from 'node:fs/promises';
const files=await Promise.all(['provider.mjs','beta-service.mjs','pix-format.mjs'].map(async path=>({type:'ESModule',path,contents:await readFile(new URL(path,import.meta.url),'utf8')})));
test('Cloudflare Workers local runtime: closed by default; unauthorized signals rejected in Sandbox',async t=>{
 const mf=new Miniflare({compatibilityDate:'2025-04-01',compatibilityFlags:['nodejs_compat'],modules:[{type:'ESModule',path:'entry.mjs',contents:`
 import {makeBetaService} from './beta-service.mjs';
 import {sandboxRequest} from './provider.mjs';
 const cfg={enabled:true,environment:'sandbox',flow:'checkout_transparente_orders',dedicatedBetaProject:true};
 export default {async fetch(req){
  const url=new URL(req.url);
  if(url.pathname==='/fixture'){
   const s=sandboxRequest({environment:'sandbox',flow:cfg.flow,currency:'BRL',reference:'11111111-1111-4111-8111-111111111111',operationId:'22222222-2222-4222-8222-222222222222',applicationId:'123',sellerId:'456',cents:599,coins:100});
   return Response.json({total:s.body.total_amount,method:s.body.transactions.payments[0].payment_method.id});
  }
  return makeBetaService({cfg:url.pathname==='/webhook'?cfg:{},bank:{},db:{}})(req);
 }};`},...files]});
 t.after(()=>mf.dispose());
 assert.equal((await mf.dispatchFetch('https://beta.example.test/orders')).status,503);
 assert.equal((await mf.dispatchFetch('https://beta.example.test/webhook?data.id=ORD01QACHECKOUTTEST99999999&type=order',{method:'POST',body:'{}'})).status,401);
 assert.deepEqual(await (await mf.dispatchFetch('https://beta.example.test/fixture')).json(),{total:'5.99',method:'pix'});
});
