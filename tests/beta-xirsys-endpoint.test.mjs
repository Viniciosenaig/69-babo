import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRelayEndpoint,ICE} from '../relay/relay-endpoint.mjs';
const NOW=1798368000000,origin='https://69-babo-beta.viniciosenaig0.workers.dev',base='https://qbqwppcpihcunmdbcodv.supabase.co';
const callId='11111111-1111-4111-8111-111111111111',threadId='22222222-2222-4222-8222-222222222222',userId='33333333-3333-4333-8333-333333333333',sessionId='44444444-4444-4444-8444-444444444444';
const body={callId,threadId},token='Bearer mock.header.signature',grant={roomId:callId,userId,sessionId,expiresAt:NOW+120000};
function setup({authStatus=200,dbStatus=200,vendorStatus=200,dbGrant=grant,user={id:userId,email_confirmed_at:'yes'},enabled=true,secret='fixture-secret',...other}={}){
 const calls=[];
 const transport=async(url,options)=>{
  calls.push({url,options});
  if(url===base+'/auth/v1/user')return Response.json(user,{status:authStatus});
  if(url===base+'/rest/v1/rpc/beta_rtc_relay_reserve')return Response.json(dbGrant,{status:dbStatus});
  if(url==='https://sp.xirsys.com/_turn/69babo-beta?webrtc=1&expire=90')return Response.json({s:'ok',v:{iceServers:[{urls:['stun:sp-turn1.xirsys.com',...ICE],username:'temp',credential:'temp-password'}]}},{status:vendorStatus});
  throw Error('unexpected URL');
 };
 return {calls,handle:makeRelayEndpoint({enabled,secret,projectUrl:base,publicKey:'public-fixture',now:()=>NOW,transport,...other})};
}
function request(b=body,o=origin,auth=token,method='POST'){
 return new Request(base+'/functions/v1/beta-rtc-relay',{method,headers:{origin:o,authorization:auth,'content-type':'application/json'},...(method==='POST'?{body:JSON.stringify(b)}:{})});
}
test('only exact Beta origin, authenticated POST and valid request can reach database',async()=>{
 for(const [args,opts] of [[[],{enabled:false}],[[],{projectUrl:'https://other.supabase.co'}],[[body,'https://69babo.com.br'],{}],[[body,origin,'Bearer public-key'],{}],[[{...body,actor:'fake'}],{}],[[{callId:'bad',threadId}],{}]]){
  const f=setup(opts);assert.notEqual((await f.handle(request(...args))).status,200);assert.equal(f.calls.length,0);
 }
 const f=setup();assert.equal((await f.handle(request(body,origin,token,'OPTIONS'))).status,204);assert.equal(f.calls.length,0);
});
test('auth failures, missing verification, denied reservation or mismatched caller never hit TURN',async()=>{
 for(const opts of [{authStatus:401},{user:{id:userId}},{user:{id:userId,is_anonymous:true,email_confirmed_at:'yes'}},{dbStatus:403},{dbGrant:{...grant,userId:sessionId}},{dbGrant:{...grant,roomId:threadId}},{dbGrant:{...grant,expiresAt:NOW+180000}}]){
  const f=setup(opts);assert.notEqual((await f.handle(request())).status,200);
  assert.equal(f.calls.some(c=>c.url.startsWith('https://sp.xirsys.com')),false);
 }
});
test('authorized path checks user, reserves once, then requests Sao Paulo TURN, no master credential returned',async()=>{
 const f=setup(),res=await f.handle(request());
 assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
 const received=await res.json();assert.deepEqual(received,{iceServers:[{urls:ICE,username:'temp',credential:'temp-password'}],expiresAt:NOW+90000});
 assert.equal(f.calls.length,3);
 assert.deepEqual(JSON.parse(f.calls[1].options.body),{p_thread:threadId,p_call:callId});
 assert.equal(f.calls[2].options.body,undefined);assert.doesNotMatch(JSON.stringify(received),/fixture-secret|public-fixture|mock.header.signature/);
 const retry=setup({vendorStatus:503});assert.notEqual((await retry.handle(request())).status,200);
});
