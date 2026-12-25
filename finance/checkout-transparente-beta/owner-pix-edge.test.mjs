
import {test} from 'node:test';import assert from 'node:assert/strict';
import {makeCheckoutEdge} from './owner-pix-edge.mjs';
const owner='11111111-1111-4111-8111-111111111111',session='22222222-2222-4222-8222-222222222222';
const envs={SUPABASE_URL:'https://kbaesuwpsrbnijtfepfz.supabase.co',SUPABASE_ANON_KEY:'anon-test-only',MP_OWNER_PILOT_UID:owner,
 MP_OWNER_PILOT_LIVE_APP_ID:'123',MP_OWNER_PILOT_LIVE_SELLER_ID:'456',MP_OWNER_PILOT_ARMED:'true',MP_OWNER_PILOT_PREFLIGHT_OK:'true',
 MP_OWNER_PILOT_LIVE_APP_VERIFIED:'true',MP_OWNER_PILOT_STOP_AT:'2099-01-01T00:00:00Z',MP_OWNER_PILOT_LIVE_ACCESS_TOKEN:'APP_USR-fictitious-do-not-send-credential'};
function fixture(activate=false,authorizedRole=true){
 let calls=0,sql=0,checkout=0;
 const db={transaction:async()=>{sql++;throw Error('unexpected transaction');},query:async q=>{sql++;if(q.includes('public.user_roles'))return {rows:[{ok:authorizedRole}]};return {rows:[]};}};
 const api=makeCheckoutEdge({db,clock:()=>10_000,env:key=>key==='MP_OWNER_PILOT_ROUTE_ENABLED'?String(activate):envs[key],fetchImpl:async(url)=>{
  if(url.includes('/auth/v1/user')){calls++;return Response.json({id:owner,email_confirmed_at:'2026-01-01T00:00:00Z',email:'owner@example.test'});}
  checkout++;throw Error('unexpected provider request');
 }});
 const jwt=aal=>['fake',Buffer.from(JSON.stringify({sub:owner,iss:'https://kbaesuwpsrbnijtfepfz.supabase.co/auth/v1',session_id:session,exp:999,aal})).toString('base64url'),'fake'].join('.');
 const req=(origin,aal)=>new Request('https://pilot.test',{method:'GET',headers:{Origin:origin,Authorization:'Bearer '+jwt(aal)}});
 return {api,req,stats:()=>({calls,sql,checkout})};
}
test('not published by default and rejects unexpected origins before any credential or provider request',async()=>{
 const x=fixture();
 assert.equal((await x.api(x.req('https://69babo.com.br','aal2'))).status,503);
 assert.deepEqual(x.stats(),{calls:0,sql:0,checkout:0});
 const y=fixture(true);
 assert.equal((await y.api(y.req('https://other.test','aal2'))).status,403);
 assert.deepEqual(y.stats(),{calls:0,sql:0,checkout:0});
});
test('AAL2 and current matching role are required; status reads cannot create an order',async()=>{
 const x=fixture(true);
 assert.equal((await x.api(x.req('https://69babo.com.br','aal1'))).status,403);
 assert.deepEqual(x.stats(),{calls:1,sql:0,checkout:0});
 const y=fixture(true,false);
 assert.equal((await y.api(y.req('https://69babo.com.br','aal2'))).status,403);
 assert.deepEqual(y.stats(),{calls:1,sql:1,checkout:0});
 const z=fixture(true,true);assert.equal((await z.api(z.req('https://69babo.com.br','aal2'))).status,404);
 assert.deepEqual(z.stats(),{calls:1,sql:2,checkout:0});
});
