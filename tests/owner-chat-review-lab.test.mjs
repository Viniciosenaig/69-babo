import test from 'node:test';
import assert from 'node:assert/strict';
import {createReviewLab} from './fixtures/owner-chat-review-lab.mjs';
const request={caseId:'REV-1',thread:'EX-01',reason:'suspeita_de_violacao',details:'Indício concreto fictício de infração ao termo.',start:'2026-12-21T00:00:00Z',end:'2026-12-22T00:00:00Z'};
test('dono pode iniciar revisão sem denúncia prévia; somente conversa e período relevantes',()=>{
 const lab=createReviewLab(),s=lab.sessionFixture();
 const rows=lab.review(s,request);assert.equal(rows.length,2);assert.ok(rows.every(m=>m.author==='Perfil A'||m.author==='Perfil B'));
 assert.equal(lab.audit(s).length,1);assert.equal(lab.audit(s)[0].action,'review_read');
 assert.equal(lab.audit(s)[0].thread,request.thread);
});
test('equipe, conta comum, sessão inválida e sem duas etapas não obtêm dados',()=>{
 const lab=createReviewLab(),s=lab.sessionFixture();
 for(const override of [{role:'staff'},{owner:'fictional-other'},{aal:'aal1'},{active:false},{session:'expired'}]){
  assert.throws(()=>lab.review({...s,...override},request),/não autorizada/);
  assert.throws(()=>lab.audit({...s,...override}),/não autorizada/);
 }
 assert.equal(lab.audit(s).length,0);
});
test('sem motivo, caso, conversa ou intervalo válido, nenhuma leitura',()=>{
 const lab=createReviewLab(),s=lab.sessionFixture();
 for(const override of [{reason:'livre'},{details:''},{caseId:''},{thread:'*'},{start:'2026-12-01T00:00:00Z'},{end:'2026-12-20T00:00:00Z'}]){
  assert.throws(()=>lab.review(s,{...request,...override}));
 }
 assert.equal(lab.audit(s).length,0);
});
test('consulta não participa, não altera mensagens e não permite apagar auditoria',()=>{
 const lab=createReviewLab(),s=lab.sessionFixture();
 const first=lab.review(s,request);
 first[0].text='tentativa de editar';
 const audit=lab.audit(s);audit.length=0;
 assert.equal(lab.audit(s).length,1);assert.equal(lab.review(s,request)[0].text,'Olá, tudo bem?');
 assert.equal(lab.send,undefined);assert.equal(lab.edit,undefined);assert.equal(lab.join,undefined);assert.equal(lab.delete,undefined);
});
