import test from 'node:test';
import assert from 'node:assert/strict';
import {makeProductionBuyerVerifier} from './production-buyer-auth.mjs';
const origin='https://aaaaaaaaaaaaaaaaaaaa.supabase.co';
const user='1be93640-43c8-4e72-93fb-80ea3c90f3f0',ses='2be93640-43c8-4e72-93fb-80ea3c90f3f0';
const payload={iss:origin+'/auth/v1',sub:user,session_id:ses,role:'authenticated',exp:1798168000};
const fakeToken=x=>['fixture-header-abcdef',Buffer.from(JSON.stringify(x)).toString('base64url'),'fixture-signature-abcdef'].join('.');
const fakeRequest=x=>new Request('https://69babo.com.br/orders',{headers:{Authorization:'Bearer '+fakeToken(x)}});
const authUser={id:user,email:'fixture@example.invalid',email_confirmed_at:'2026-12-01T00:00:00Z',is_anonymous:false};
const config={authOrigin:origin,publicAuthKey:'public-fixture-key-for-no-network-1234',clock:()=>1798165000000};
test('identity service must approve exact bearer and server must approve purchaser eligibility',async()=>{
 const fn=makeProductionBuyerVerifier({...config,transport:async(url,opts)=>{
  assert.equal(url,origin+'/auth/v1/user');assert.equal(opts.headers.Authorization,'Bearer '+fakeToken(payload));assert.equal(opts.redirect,'error');
  return Response.json(authUser);
 },eligibility:async p=>p.buyerId===user&&p.sessionId===ses});
 assert.deepEqual(await fn(fakeRequest(payload)),{id:user,sessionId:ses,email:'fixture@example.invalid',eligible:true,confirmed:true});
});
test('unverified session and non-approved buyer never become eligible',async()=>{
 for(const [response,expected] of [[Response.json({error:'unauthorized'},{status:401}),false],[Response.json({...authUser,is_anonymous:true}),false],[Response.json(authUser),true]]){
  let called=false;const fn=makeProductionBuyerVerifier({...config,transport:async()=>response,eligibility:async()=>{called=true;return false;}});
  assert.equal(await fn(fakeRequest(payload)),null);assert.equal(called,expected);
 }
});
