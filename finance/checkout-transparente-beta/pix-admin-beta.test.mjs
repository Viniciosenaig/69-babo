
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mountPixAdminBeta} from './pix-admin-beta.mjs';
import {makeBetaService} from './beta-service.mjs';
function rootBuilder(){const doc={createElement:tag=>({tag,children:[],style:{},attrs:{},ownerDocument:doc,
 append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},setAttribute(k,v){this.attrs[k]=v;},
 addEventListener(k,f){this[k]=f;},removeEventListener(k){delete this[k];},remove(){this.removed=true;} })};return doc.createElement('div');}
test('admin UI admits only OWNER with two steps and never renders extra provider metadata',async()=>{
 let role='member',aal='aal2',loads=0,malformed=false;
 const cfg={environment:'sandbox',flow:'checkout_transparente_orders',dedicatedBetaProject:true,enabled:true};
 const svc=makeBetaService({cfg,bank:{},db:{listAdmin:async lim=>{assert.equal(lim,50);loads++;return [{orderId:malformed?'bad':'20000000-0000-4000-8000-000000000001',status:'credited',coins:100,cents:599,
 openedAt:'2026-12-25T00:40:00Z',settledAt:'2026-12-25T00:41:00Z',privateToken:'must never render'}];}},verifyOwner:async()=>({id:'owner-test',role,aal})});
 const root=rootBuilder();let signal;
 const readTransactions=async x=>{signal=x.signal;return svc(new Request('https://beta.test/admin/transactions',{signal}));};
 assert.throws(()=>mountPixAdminBeta({root,environment:'production',readTransactions}),/Beta/);
 const clean=mountPixAdminBeta({root,environment:'sandbox',readTransactions});const panel=root.children[0];const refresh=panel.children[2], status=panel.children[3],content=panel.children[4];
 assert.equal(loads,0);
 await refresh.click();assert.match(status.textContent,/restrito/);assert.equal(loads,0);
 role='owner';aal='aal1';await refresh.click();assert.match(status.textContent,/restrito/);assert.equal(loads,0);
 aal='aal2';await refresh.click();assert.equal(content.children[0].tag,'table');
 const row=content.children[0].children[1].children[0].children.map(c=>c.textContent);
 assert.equal(row.length,6);assert.match(row[3],/5,99/);assert.ok(!row.join(' ').includes('must never render'));
 malformed=true;await refresh.click();assert.equal(content.children.length,0);assert.match(status.textContent,/Não foi possível/);clean();assert.equal(panel.removed,true);
});
