const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(new URL('file://'+__dirname+'/../launch-splash.js'),'utf8');
function run({installed=false,search='',hash='',path='/',seen=false,recovery=false,reduced=false}={}){
 const el={hidden:true,classList:{add(){},remove(){}}},callbacks=[],events={},storage={getItem:()=>seen?'1':null,setItem(){seen=true;}};
 const window={BaboRecoveryRedirecting:recovery,matchMedia:q=>({matches:q.includes('standalone')?installed:reduced}),addEventListener:(k,f)=>events[k]=f};
 vm.runInNewContext(source,{window,document:{getElementById:()=>el,addEventListener(){}},location:{search,hash,pathname:path},navigator:{},sessionStorage:storage,setTimeout:(f,ms)=>callbacks.push({f,ms})});
 return {el,callbacks,events};
}
test('only cold installed start and explicit visual preview display artwork',()=>{
 assert.equal(run().el.hidden,true);
 assert.equal(run({installed:true}).el.hidden,false);
 assert.equal(run({installed:true,seen:true}).el.hidden,true);
 assert.equal(run({search:'?abertura=1'}).el.hidden,false);
});
test('recovery, auth links and other routes never show artwork',()=>{
 for(const options of [{recovery:true},{hash:'#access_token=x'},{search:'?code=x'},{path:'/conta.html'}])assert.equal(run({installed:true,...options}).el.hidden,true);
});
test('artwork cannot remain visible past one second, or block interactions',()=>{
 const a=run({installed:true});a.callbacks.find(x=>x.ms===1000).f();assert.equal(a.el.hidden,true);
 const b=run({installed:true});b.events.pointerdown();assert.equal(b.el.hidden,true);
 const c=run({installed:true,reduced:true});c.callbacks.find(x=>x.ms===100).f();assert.equal(c.el.hidden,true);
});
