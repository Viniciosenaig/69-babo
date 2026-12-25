import test from 'node:test';
import assert from 'node:assert/strict';
import {createStudioCountdown} from '../live-start-countdown.mjs';
import {readFileSync} from 'node:fs';
function clock(){
 let ms=0,id=0;const jobs=new Map();
 const countdown=createStudioCountdown({now:()=>ms,schedule:(f,delay)=>{jobs.set(++id,{f,due:ms+delay});return id;},unschedule:i=>jobs.delete(i)});
 const advance=target=>{while(true){let next=[...jobs].sort((a,b)=>a[1].due-b[1].due)[0];if(!next||next[1].due>target)break;ms=next[1].due;jobs.delete(next[0]);next[1].f();}ms=target;};
 return {countdown,advance};
}
test('counts 5,4,3,2,1 and cannot start before five seconds',async()=>{
 const c=clock(),ticks=[];let complete=false;
 const p=c.countdown.start({onTick:n=>ticks.push(n)}).then(x=>{complete=x;return x;});
 c.advance(4999);await Promise.resolve();assert.deepEqual(ticks,[5,4,3,2,1]);assert.equal(complete,false);
 c.advance(5000);assert.equal(await p,true);
});
test('explicit cancellation and invalid session prevent start',async()=>{
 const c=clock();let valid=true;
 const p=c.countdown.start({onTick(){},valid:()=>valid});c.advance(2000);c.countdown.cancel();c.advance(5000);assert.equal(await p,false);
 const q=c.countdown.start({onTick(){},valid:()=>valid});valid=false;c.advance(6000);assert.equal(await q,false);
});
test('every persistent LIVE tab points to the camera studio, while the home retains a discovery route',()=>{
 const pages=['index','explorar','area','perfil','chat','chat-demo','wallet','gifts','ranking','connect','publicar','minhas-publicacoes'];
 for(const p of pages){
  const s=readFileSync(new URL('../'+p+'.html',import.meta.url),'utf8');const nav=s.match(/<nav[^>]*aria-label="Navegação principal"[^>]*>[\s\S]*?<\/nav>/)?.[0];
  assert.ok(nav,p);assert.match(nav,/href="\/live\.html\?studio=1"/,p);assert.doesNotMatch(nav,/href="\/ao-vivo\.html"/,p);
 }
 const s=readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.match(s,/id="lives-agora"/);assert.doesNotMatch(s,/href="\/ao-vivo\.html"/);assert.match(readFileSync(new URL('../ao-vivo.html',import.meta.url),'utf8'),/url=\/live\.html\?studio=1/);
 const live=readFileSync(new URL('../live.html',import.meta.url),'utf8');assert.match(live,/id="studioCountdownNumber"/);assert.match(live,/liveStartCountdown.start/);assert.match(live,/!elapsed\|\|!ready\(\)/);
});

