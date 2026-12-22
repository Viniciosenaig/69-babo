import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeStudioMeta} from '../live-studio-meta.mjs';

test('LIVE accepts empty title and description',()=>{
 assert.deepEqual(normalizeStudioMeta('',''),{title:'',description:''});
 assert.deepEqual(normalizeStudioMeta('  ','\n'),{title:'',description:''});
});
test('optional title and description are independent and bounded',()=>{
 assert.deepEqual(normalizeStudioMeta(' Uma LIVE ',''),{title:'Uma LIVE',description:''});
 assert.deepEqual(normalizeStudioMeta('',' Um contexto '),{title:'',description:'Um contexto'});
 assert.equal(normalizeStudioMeta('x'.repeat(61),''),null);
 assert.equal(normalizeStudioMeta('','x'.repeat(241)),null);
 assert.equal(normalizeStudioMeta(null,''),null);
});
test('studio form permits direct launch and retains the camera and release gates',()=>{
 const html=readFileSync(new URL('../live.html',import.meta.url),'utf8');
 const form=html.match(/<form id="studioForm">[\s\S]*?<\/form>/)?.[0];
 assert.ok(form);
 assert.doesNotMatch(form,/id="studioCategory"|\brequired\b|\(obrigatório\)/);
 assert.match(form,/id="studioTitle" maxlength="60"/);
 assert.match(form,/id="studioDescription" rows="2" maxlength="240"/);
 assert.match(form,/Ao iniciar, o microfone será ativado; imagem e áudio não serão transmitidos pela internet/);
 assert.match(html,/normalizeStudioMeta\(studioTitle.value,studioDescription.value\)/);
 assert.match(html,/const started=await startLocal\(meta,true\)/);
 assert.match(html,/if\(creatorShare===null\)/);
});
