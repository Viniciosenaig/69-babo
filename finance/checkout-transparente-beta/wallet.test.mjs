import {test} from 'node:test';import assert from 'node:assert/strict';import QRCode from 'qrcode';
import {mountPixBeta} from './pix-wallet-beta.mjs';
import {pixChecksum,validPixString,pngDataUrl} from './pix-format.mjs';
const prefix='00020126580014br.gov.bcb.pix013600000000-0000-4000-8000-00000000000052040000530398654045.995802BR5907FIXTURE6009SAO PAULO6304';
const code=prefix+pixChecksum(prefix);
class E{
 constructor(tag){this.tag=tag;this.children=[];this.style={};this.l={};}
 setAttribute(k,v){this[k]=v}
 append(...e){this.children.push(...e)}
 replaceChildren(){this.children=[]}
 addEventListener(k,v){this.l[k]=v}
 removeEventListener(k){delete this.l[k]}
 remove(){this.removed=true}
}
test('isolated wallet: confirms once, renders safe QR and moves to credited after server recheck',async()=>{
 const png=(await QRCode.toDataURL(code,{type:'image/png',width:180})).split(',')[1];
 assert.equal(validPixString(code),true);assert.equal(validPixString(code.slice(0,-4)+'0000'),false);
 assert.match(pngDataUrl(png),/^data:image\/png/);assert.equal(pngDataUrl(btoa('<svg onload=alert(1)>')),null);
 const root=new E('root'), button=new E('button');root.ownerDocument={createElement:tag=>new E(tag)};
 let created=0,confirmed=false;
 const orderId='11111111-1111-4111-8111-111111111111';
 const cfg={root,button,environment:'sandbox',coins:100,confirm:()=>confirmed,pollMs:1000,
  async createOrder(input){created++;assert.equal(input.coins,100);assert.equal(input.confirmed,true);return {orderId,status:'pending',qrPngBase64:png,copyPaste:code,expiresAt:new Date(Date.now()+60000).toISOString()};},
  async readOrder(input){assert.equal(input.orderId,orderId);return {orderId,status:'credited'};}};
 assert.throws(()=>mountPixBeta({...cfg,environment:'production'}));let dispose=mountPixBeta(cfg);
 let evt={preventDefault(){}};
 await button.l.click(evt);assert.equal(created,0);confirmed=true;await button.l.click(evt);await button.l.click(evt);assert.equal(created,1);
 const panel=root.children[0], media=panel.children[1];assert.equal(media.children[0].tag,'img');assert.equal(media.children[1].textContent,code);
 await new Promise(resolve=>setTimeout(resolve,1100));assert.equal(media.children.length,0);assert.match(panel.children[0].textContent,/creditadas/);
 dispose();assert.equal(panel.removed,true);
});
