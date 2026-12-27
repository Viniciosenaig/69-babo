import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simulationHandler} from '../supabase/functions/beta-monetization-simulate/core.mjs';

const betaApi='https://qbqwppcpihcunmdbcodv.supabase.co';
const origin='https://69-babo-beta.viniciosenaig0.workers.dev';
const id='7f094608-0b4b-4e17-96b3-1287437adb72';
const admin='9f094608-0b4b-4e17-96b3-1287437adb72',session='8f094608-0b4b-4e17-96b3-1287437adb72';
const jwt='test.'+Buffer.from(JSON.stringify({role:'authenticated',aal:'aal2',sub:admin,session_id:session})).toString('base64url')+'.fixture';

const env={SUPABASE_URL:betaApi,BABO_MONETIZATION_SIM_ENABLED:'true',SUPABASE_ANON_KEY:'just-a-fixture',SUPABASE_SERVICE_ROLE_KEY:'never-public-fixture'};
function setup({config={},adminStatus=200,adminBody,orderStatus='pending_payment',settlementStatus=200,cents=1990}={}) {
 const calls=[];
 const handler=simulationHandler({env:k=>({...env,...config})[k],fetcher:async (url,opt)=>{
  calls.push({url,...opt,body:JSON.parse(opt.body)});
  if(url.endsWith('beta_mon_admin_overview'))return Response.json(adminBody??{orders:[{id,status:orderStatus,cents}]},{status:adminStatus});
  return Response.json({id,status:'active'},{status:settlementStatus});
 }});
 const send=(body={order_id:id},headers={},method='POST')=>handler(new Request('https://example.test/',{
  method,headers:{origin,authorization:'Bearer '+jwt,'content-type':'application/json',...headers},
  ...(!['OPTIONS','GET'].includes(method)?{body:JSON.stringify(body)}:{})
 }));
 return {calls,send};
}

test('settles only an authorized Beta order through service-role using its server-sourced price',async()=>{
 const {calls,send}=setup();const r=await send();assert.equal(r.status,200);
 assert.deepEqual(await r.json(),{simulated:true,order:{id,status:'active'}});
 assert.equal(calls[0].url,betaApi+'/rest/v1/rpc/beta_mon_admin_overview');
 assert.equal(calls[0].headers.apikey,env.SUPABASE_ANON_KEY);
 assert.equal(calls[1].headers.apikey,env.SUPABASE_SERVICE_ROLE_KEY);
 assert.deepEqual(calls[1].body,{p_order:id,p_payment_ref:'QA-'+id,p_cents:1990,p_admin:admin,p_admin_session:session});
 assert.equal(r.headers.get('cache-control'),'no-store');
});

for (const [label,config,body,headers,expected] of [
 ['off by default',{config:{BABO_MONETIZATION_SIM_ENABLED:undefined}},undefined,{},404],
 ['production rejected',{config:{SUPABASE_URL:'https://kbaesuwpsrbnijtfepfz.supabase.co'}},undefined,{},404],
 ['foreign origin rejected',{},undefined,{origin:'https://69babo.com.br'},403],
 ['non-JSON rejected',{},undefined,{'content-type':'text/plain'},415],
 ['missing token rejected',{},undefined,{authorization:''},401],
 ['body too large',{},{order_id:'a'.repeat(300)},{},413],
 ['price from browser rejected',{},{order_id:id,cents:1},{},400],
 ['payment status from browser rejected',{},{order_id:id,paid:true},{},400],
 ['invalid UUID rejected',{},{order_id:'bad'},{},400],
])test(label,async()=>{const {calls,send}=setup(config);assert.equal((await send(body,headers)).status,expected);assert.equal(calls.length,0);});

test('invalid credentials and admin/MFA denial never reach service credential',async()=>{
 for(const adminStatus of [401,403]){const {calls,send}=setup({adminStatus});assert.equal((await send()).status,adminStatus);assert.equal(calls.length,1);}
});
test('only authorized CORS preflight, no payment effect',async()=>{
 const {calls,send}=setup();const r=await send(undefined,{},'OPTIONS');
 assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),origin);assert.equal(calls.length,0);
});
test('unknown and revoked orders never settle',async()=>{
 const a=setup({adminBody:{orders:[]}}),b=setup({orderStatus:'revoked'});
 assert.equal((await a.send()).status,404);assert.equal((await b.send()).status,409);
 assert.equal(a.calls.length,1);assert.equal(b.calls.length,1);
});
test('transient retry uses exactly the same simulated reference; database arbitrates atomicity',async()=>{
 const {send,calls}=setup();await Promise.all([send(),send(),send()]);
 assert.equal(new Set(calls.filter(x=>x.body.p_payment_ref).map(x=>x.body.p_payment_ref)).size,1);
});
