import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountOwnerChatReview} from '../owner-chat-review-preview.mjs';
const owner='db2e0c73-444a-4509-aa90-6954c3843ae9';
function fixture({id=owner,aal='aal2',delay=false}={}){
 let event,complete,queryCount=0;
 const fields={ownerReviewCase:'REV-1',ownerReviewThread:'EX-01',ownerReviewReason:'suspeita_de_violacao',ownerReviewDetails:'Indício fictício de violação.',ownerReviewStart:'2026-12-21',ownerReviewEnd:'2026-12-22'};
 const nodes=new Map();
 const make=()=>({textContent:'',children:[],disabled:false,replaceChildren(...rows){this.children=rows;},reset(){},addEventListener(_,f){this.submit=f;}});
 const doc={createElement:make,getElementById(id){if(!nodes.has(id)){const node=make();node.value=fields[id]||'';nodes.set(id,node);}return nodes.get(id);}};
 const client={from(){queryCount++;throw Error('No database access');},rpc(){queryCount++;throw Error('No RPC');},auth:{getUser:()=>delay?new Promise(resolve=>{complete=()=>resolve({data:{user:{id}}});}):Promise.resolve({data:{user:{id}}}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:aal}})},onAuthStateChange:f=>{event=f;}}};
 mountOwnerChatReview(doc,client);
 return {get:doc.getElementById,submit:()=>doc.getElementById('ownerReviewForm').submit({preventDefault(){}}),event:e=>event(e),resolve:()=>complete(),queries:()=>queryCount};
}
test('visualização somente simulada; dono já verificado consulta duas vezes sem desafio novo',async()=>{
 const f=fixture();await f.submit();
 assert.equal(f.get('ownerReviewRows').children.length,2);assert.equal(f.get('ownerReviewLog').children.length,1);
 await f.submit();assert.equal(f.get('ownerReviewLog').children.length,2);assert.equal(f.queries(),0);
});
test('conta comum ou sessão sem duas etapas não visualiza',async()=>{
 for(const args of [{id:'other'},{aal:'aal1'}]){const f=fixture(args);await f.submit();assert.equal(f.get('ownerReviewRows').children.length,0);assert.equal(f.get('ownerReviewLog').children.length,0);assert.equal(f.queries(),0);}
});
test('sair elimina dados da tela e invalida consulta em andamento',async()=>{
 const f=fixture();await f.submit();f.event('SIGNED_OUT');assert.equal(f.get('ownerReviewRows').children.length,0);assert.equal(f.get('ownerReviewLog').children.length,0);
 const slow=fixture({delay:true});const p=slow.submit();slow.event('SIGNED_OUT');slow.resolve();await p;
 assert.equal(slow.get('ownerReviewRows').children.length,0);
});
test('painel integrado está rotulado como ensaio e não possui campo para enviar mensagem',()=>{
 const html=readFileSync(new URL('../admin.html',import.meta.url),'utf8');
 const block=html.match(/<details id="ownerChatReview">[\s\S]*?<\/details>/)?.[0];
 assert.ok(block);assert.match(block,/simulação/);assert.match(block,/inventados/);assert.doesNotMatch(block,/enviar mensagem/i);assert.match(html,/mountOwnerChatReview\(document, client\)/);
});
