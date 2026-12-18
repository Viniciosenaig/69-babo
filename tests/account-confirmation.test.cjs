const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const page=fs.readFileSync(require('node:path').join(__dirname,'../conta.html'),'utf8');
const source=page.slice(page.indexOf('(() => {'),page.indexOf('</script>',page.indexOf('(() => {')));
const realUser={id:'test',is_anonymous:false,email_confirmed_at:'2026-12-18'};
function boot({user=null,loginUser=realUser,loginError=null,resendError=null}={}){
 const nodes={},calls=[],redirects=[];let now=100000;
 const document={getElementById:id=>nodes[id]??=({value:'',checked:false,attrs:{},handlers:{},reportValidity(){return !!this.value;},setAttribute(k,v){this.attrs[k]=v;},addEventListener(e,f){this.handlers[e]=f;}})};
 const auth={getUser:async()=>({data:{user}}),signInWithPassword:async a=>{calls.push(['signin',a]);return {data:{session:{},user:loginUser},error:loginError};},signUp:async a=>{calls.push(['signup',a]);return {data:{session:null},error:null};},resend:async a=>{calls.push(['resend',a]);return {error:resendError};}};
 const location={search:'',origin:'https://preview.example.invalid',replace:x=>redirects.push(x)};
 vm.runInNewContext(source,{document,window:{supabase:{createClient:()=>({auth})},location},location,URLSearchParams,TextEncoder,Date:{now:()=>now},setTimeout:()=>{}});
 nodes.email.value='qa@example.test';nodes.password.value='longpassword123';
 const submit=()=>nodes.accountForm.handlers.submit({preventDefault(){}});
 const signup=()=>{nodes.signupTab.handlers.click();for(const id of ['ageConfirm','termsConfirm','betaTerms','privacyNotice'])nodes[id].checked=true;nodes.password.value='longpassword123';};
 return {nodes,calls,redirects,signup,submit,resend:()=>nodes.resendConfirmation.handlers.click(),advance:()=>now+=60001};
}
const tick=()=>new Promise(setImmediate);
test('verified existing user returns home, anonymous and unconfirmed do not',async()=>{for(const [user,want] of [[realUser,['/']],[{...realUser,is_anonymous:true},[]],[{...realUser,email_confirmed_at:null},[]]]){const x=boot({user});await tick();assert.deepEqual(x.redirects,want);}});
test('signup canonical official confirmation and minimum password',async()=>{const x=boot();x.signup();x.nodes.password.value='short';await x.submit();assert.equal(x.calls.length,0);x.nodes.password.value='longpassword123';await x.submit();assert.equal(x.calls[0][1].options.emailRedirectTo,'https://69babo.com.br/');assert.equal(x.nodes.password.value,'');});
test('signup cannot proceed without age consent',async()=>{const x=boot();x.signup();x.nodes.ageConfirm.checked=false;await x.submit();assert.equal(x.calls.length,0);});
test('resend uses official return and throttles repeated clicks',async()=>{const x=boot();await x.resend();await x.resend();assert.equal(x.calls.length,1);assert.equal(x.calls[0][1].options.emailRedirectTo,'https://69babo.com.br/');x.advance();await x.resend();assert.equal(x.calls.length,2);});
test('resend message does not disclose whether address exists',async()=>{const a=boot(),b=boot({resendError:{status:400,message:'not found'}});await a.resend();await b.resend();assert.equal(a.nodes.message.textContent,b.nodes.message.textContent);});
test('login verified account returns home and clears password',async()=>{const x=boot();await x.submit();assert.deepEqual(x.redirects,['/']);assert.equal(x.nodes.password.value,'');});
test('anonymous or unconfirmed login does not redirect',async()=>{for(const loginUser of [{...realUser,is_anonymous:true},{...realUser,email_confirmed_at:null}]){const x=boot({loginUser});await x.submit();assert.deepEqual(x.redirects,[]);}});
test('login errors do not expose raw account-specific responses',async()=>{const x=boot({loginError:{message:'private account detail'}});await x.submit();assert.doesNotMatch(x.nodes.message.textContent,/private account detail/);assert.equal(x.nodes.password.value,'');});
