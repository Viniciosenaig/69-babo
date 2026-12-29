const test=require('node:test'),assert=require('node:assert/strict');
const {createChat}=require('../beta-public/beta-chat.js');
class El{
 constructor(){this.children=[];this.hidden=false;this.value='';this.textContent='';this.events={};}
 replaceChildren(){this.children=[];} append(...a){this.children.push(...a);}
 addEventListener(k,f){this.events[k]=f;} setAttribute(){} focus(){}
}
function fixture(rpc,from){
 const els=new Map(),el=id=>{if(!els.has(id))els.set(id,new El());return els.get(id);};
 const chat=createChat({rpc,from},{getElementById:el,createElement:()=>new El()});
 return {chat,el:id=>el('chat-'+id)};
}
test('closed gate never reads threads or messages',async()=>{
 let reads=0;const {chat,el}=fixture(async()=>({data:false}),()=>{reads++;throw Error();});
 await chat.refresh('a');assert.equal(reads,0);assert.equal(el('workspace').hidden,true);
});
test('reset ignores stale gate response',async()=>{
 let resolve,reads=0;const {chat,el}=fixture(()=>new Promise(r=>resolve=r),()=>{reads++;throw Error();});
 const p=chat.refresh('a');chat.reset();resolve({data:true});await p;
 assert.equal(reads,0);assert.equal(el('workspace').hidden,true);assert.deepEqual(el('messages').children,[]);
});
test('list only shows participants with visible profiles and opens explicitly',async()=>{
 const calls=[];const rows=[{id:'t',requester_id:'a',recipient_id:'b',state:'accepted'},{id:'x',requester_id:'c',recipient_id:'d',state:'accepted'}];
 const {chat,el}=fixture(async name=>{calls.push(name);return {data:true};},table=>{
  calls.push(table);return {select(){return this;},order(){return this;},limit:async()=>({data:table==='beta_chat_threads'?rows:[]}),in:async()=>({data:[{user_id:'b',username:'bee',display_name:'Bee'}]}),eq(){return this;}};
 });
 await chat.refresh('a');assert.equal(el('list').children.length,1);assert.equal(el('detail').hidden,true);assert.equal(calls.includes('beta_chat_messages'),false);
 el('list').children[0].events.click();await new Promise(r=>setImmediate(r));
 assert.equal(el('detail').hidden,false);assert.equal(el('compose').hidden,false);assert.equal(calls.includes('beta_chat_messages'),true);
 chat.reset();assert.equal(el('detail').hidden,true);assert.equal(el('compose').hidden,true);
});

test('pending recipient must choose before sending',async()=>{
 const calls=[];const rows=[{id:'t',requester_id:'b',recipient_id:'a',state:'pending'}];
 const {chat,el}=fixture(async (name,args)=>{calls.push({name,args});return {data:true};},table=>({select(){return this;},order(){return this;},limit:async()=>({data:rows}),in:async()=>({data:[{user_id:'b',username:'bee'}]})}));
 await chat.refresh('a');el('list').children[0].events.click();await new Promise(r=>setImmediate(r));
 assert.equal(el('decisions').hidden,false);assert.equal(el('compose').hidden,true);
 el('body').value='hello';el('compose').events.submit({preventDefault(){}});
 assert.equal(calls.some(x=>x.name==='beta_chat_send'),false);
 el('decline').events.click();await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls.find(x=>x.name==='beta_chat_decide').args,{p_thread:'t',p_accept:false});
});
test('reply sends only selected conversation and selected message ID',async()=>{
 const calls=[];const rows=[{id:'t',requester_id:'a',recipient_id:'b',state:'accepted'}];
 const {chat,el}=fixture(async (name,args)=>{calls.push({name,args});return {data:true};},table=>({select(){return this;},eq(){return this;},order(){return this;},limit:async()=>({data:table==='beta_chat_threads'?rows:[{id:'m',sender_id:'b',body:'<img src=x onerror=alert(1)>'}]}),in:async()=>({data:[{user_id:'b',username:'bee'}]})}));
 await chat.refresh('a');el('list').children[0].events.click();await new Promise(r=>setImmediate(r));
 const bubble=el('messages').children[0];assert.equal(bubble.children[0].textContent,'<img src=x onerror=alert(1)>');
 bubble.children[1].events.click();el('body').value=' resposta ';el('compose').events.submit({preventDefault(){}});await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls.find(x=>x.name==='beta_chat_send').args,{p_thread:'t',p_body:'resposta',p_reply:'m'});
});

test('search uses only authorized loaded contacts; accents, handle and logout are handled',async()=>{
 const calls=[],rows=[{id:'a1',requester_id:'a',recipient_id:'b',state:'accepted'},{id:'a2',requester_id:'a',recipient_id:'c',state:'accepted'}];
 const profiles=[{user_id:'b',username:'mari',display_name:'María'},{user_id:'c',username:'luiz',display_name:'Luiz'}];
 const {chat,el}=fixture(async n=>{calls.push(n);return {data:true};},table=>{
  calls.push(table);return {select(){return this;},order(){return this;},limit:async()=>({data:rows}),in:async()=>({data:profiles})};
 });
 await chat.refresh('a');
 const before=calls.length;
 el('filter').value='maria';el('filter').events.input();
 assert.equal(el('list').children[0].hidden,false);assert.equal(el('list').children[1].hidden,true);
 assert.match(el('filter-status').textContent,/1 conversa/);
 el('filter').value='@luiz';el('filter').events.input();
 assert.equal(el('list').children[0].hidden,true);assert.equal(el('list').children[1].hidden,false);
 el('filter').value='nada';el('filter').events.input();assert.match(el('filter-status').textContent,/Nenhuma/);
 assert.equal(calls.length,before,'local search never queries the server');
 chat.reset();assert.equal(el('filter').value,'');assert.equal(el('filter-status').hidden,true);assert.equal(el('list').children.length,0);
});

test('same authorized thread refresh preserves draft, reply and reading position, not another session',async()=>{
 let allowed=true;const calls=[],rows=[{id:'t',requester_id:'a',recipient_id:'b',state:'accepted'}];
 let messages=[{id:'m',sender_id:'b',body:'mensagem anterior',created_at:'2026-12-29T12:00:00Z'}];
 const {chat,el}=fixture(async(n,args)=>{calls.push({n,args});return {data:allowed};},table=>({select(){return this;},eq(){return this;},order(){return this;},limit:async()=>({data:table==='beta_chat_threads'?rows:messages}),in:async()=>({data:[{user_id:'b',username:'bee',display_name:'Bee'}]})}));
 await chat.refresh('a');el('list').children[0].events.click();await new Promise(r=>setImmediate(r));
 const first=el('messages').children[0];
 assert.match(first.children[2].textContent,/09:00.*Brasília/);
 first.children[1].events.click();el('body').value='rascunho';
 Object.assign(el('messages'),{scrollTop:110,scrollHeight:700,clientHeight:230});
 await el('refresh-thread').events.click();
 assert.equal(el('body').value,'rascunho');assert.match(el('reply').textContent,/mensagem anterior/);assert.equal(el('messages').scrollTop,110);
 messages=[];await el('refresh-thread').events.click();
 assert.equal(el('body').value,'rascunho');assert.equal(el('reply').textContent,'');
 allowed=false;await el('refresh-thread').events.click();
 assert.equal(el('workspace').hidden,true);assert.equal(el('body').value,'');assert.equal(el('messages').children.length,0);
 assert(!calls.some(x=>x.n==='beta_chat_send'));
});
