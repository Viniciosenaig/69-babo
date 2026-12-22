import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCheckoutPreview} from '../wallet-checkout-preview.mjs';
const packages=[{name:'Boas-vindas',coins:100,cents:599,firstPurchaseOnly:true},{name:'Básico',coins:180,cents:864}];
test('checkout preview validates package and consent and preserves selected total',()=>{
 const c=createCheckoutPreview(packages);assert.equal(c.select(100,false),null);assert.equal(c.confirm(true),null);
 c.select(180,false);assert.equal(c.confirm(false),null);const state=c.confirm(true);assert.equal(state.order.coins,180);assert.equal(state.order.cents,864);assert.equal(state.status,'awaiting');assert.equal(c.confirm(true),null);
});
test('method selection and single fictional approval never produce a real payment',()=>{
 const c=createCheckoutPreview(packages);c.example();assert.equal(c.state().order.coins,180);assert.equal(c.state().selected,null);assert.equal(c.setMethod('card'),true);assert.equal(c.setMethod('invalid'),false);assert.equal(c.simulateApproval(),true);assert.equal(c.state().status,'approved_simulated');assert.equal(c.simulateApproval(),false);assert.equal(c.setMethod('pix'),false);c.close();assert.equal(c.state().order,null);
});
