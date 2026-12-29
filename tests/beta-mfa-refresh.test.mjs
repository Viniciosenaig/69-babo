import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
async function runMfaRegression(source, check){
 const nodes=new Map(), node=id=>{
  if(!nodes.has(id))nodes.set(id,{hidden:true,textContent:'',src:null,querySelector(){return null},replaceChildren(){},reset(){},removeAttribute(name){this[name]=null;}});
  return nodes.get(id);
 };
 let factors={all:[{id:'new',factor_type:'totp',status:'unverified'}],totp:[]};
 const db={auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1'}}),listFactors:async()=>({data:factors})}},from(){const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{permission:'reports.review'}})};return q;}};
 const boot=source.indexOf('if(!api){appStatus');
 check(boot>0,'boot boundary');
 const expose="\nreturn {loadStaff,clearMember,start(){account={id:'test-account'};factor='new';$('mfa-setup').hidden=false;$('mfa-secret').textContent='fixture';$('mfa-qr').src='fixture';return epoch;},getFactor(){return factor;}};";
 const app=Function('window','document',source.slice(0,boot)+expose)({supabase:{createClient:()=>db}},{getElementById:node});
 let stamp=app.start();
 await app.loadStaff(stamp);
 check(app.getFactor()==='new'&&!node('mfa-setup').hidden&&!node('mfa-verify').hidden&&node('mfa-enroll').hidden&&node('mfa-secret').textContent==='fixture','refresh retains only current pending TOTP');
 factors={all:[{id:'new',factor_type:'phone',status:'unverified'}],totp:[]};
 await app.loadStaff(stamp);
 check(app.getFactor()===null&&node('mfa-setup').hidden&&node('mfa-secret').textContent==='','unrelated factor does not retain secret');
 stamp=app.start();
 factors={all:[{id:'new',factor_type:'totp',status:'unverified'}],totp:[{id:'verified',status:'verified'}]};
 await app.loadStaff(stamp);
 check(app.getFactor()==='verified'&&node('mfa-setup').hidden&&node('mfa-secret').textContent==='','verified setup takes precedence');
 app.start();
 app.clearMember();
 check(app.getFactor()===null&&node('mfa-setup').hidden&&node('mfa-verify').hidden&&node('mfa-secret').textContent===''&&node('mfa-qr').src===null,'logout clears setup');
}

test('beta moderation keeps only the active TOTP setup across a refresh',async()=>{
 const source=readFileSync(new URL('../beta-public/beta.js',import.meta.url),'utf8');
 await runMfaRegression(source,assert.ok);
});
