import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mountPixAdminFixture} from './pix-admin-fixture.mjs';
import {makeBetaService} from './beta-service.mjs';

function ui(){
 const doc={createElement:tag=>({tag,ownerDocument:doc,children:[],style:{},append(...x){this.children.push(...x);},
 replaceChildren(...x){this.children=x;},setAttribute(){},addEventListener(k,f){this[k]=f;},removeEventListener(k){delete this[k];},remove(){this.removed=true;}})};
 return doc.createElement('div');
}
test('explicit .test mount sends only same-origin GET and actual route projects records for OWNER+AAL2', async()=>{
 const root=ui(), location={origin:'https://fixture.test'};
 const cfg={environment:'sandbox',flow:'checkout_transparente_orders',dedicatedBetaProject:true,enabled:true};
 let token, requests=0, reads=0, logout, unsubscribed=false;
 const records=[{orderId:'20000000-0000-4000-8000-000000000001',status:'credited',coins:100,cents:599,
  openedAt:'2026-12-25T00:40:00Z',settledAt:'2026-12-25T00:41:00Z',privateToken:'not projected'}];
 const svc=makeBetaService({cfg,db:{listAdmin:async limit=>{assert.equal(limit,50);reads++;return records;}},
  verifyOwner:async req=>{
   const auth=req.headers.get('authorization');
   if(!['Bearer member','Bearer owner1','Bearer owner2'].includes(auth))return null;
   return {id:'fixture-user',role:auth==='Bearer member'?'member':'owner',aal:auth==='Bearer owner1'?'aal1':'aal2'};
  }});
 const args={root,location,subscribeLogout:f=>{logout=f;return ()=>{unsubscribed=true;};},getSessionToken:async()=>token,
  fetchImpl:(url,opts)=>{requests++;assert.equal(url,'https://fixture.test/admin/transactions');assert.equal(opts.cache,'no-store');
   assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.method,'GET');return svc(new Request(url,opts));}};
 mountPixAdminFixture(args);assert.equal(root.children.length,0);
 assert.throws(()=>mountPixAdminFixture({...args,enabled:true,location:{origin:'https://69babo.com.br'}}),/bloqueado/);
 const clean=mountPixAdminFixture({...args,enabled:true}),panel=root.children[0],button=panel.children[2],body=panel.children[4];
 assert.equal(requests,0);
 await button.click();assert.equal(requests,0);
 for(const denied of ['member','owner1']){token=denied;await button.click();assert.equal(reads,0);assert.equal(body.children.length,0);}
 token='owner2';await button.click();assert.equal(reads,1);const cells=body.children[0].children[1].children[0].children;
 assert.equal(cells.length,6);assert.match(cells[3].textContent,/5,99/);assert.ok(!cells.map(c=>c.textContent).join().includes('not projected'));
 logout();assert.equal(panel.removed,true);assert.equal(body.children.length,0);assert.equal(button.click,undefined);assert.equal(unsubscribed,true);
 clean();
});
