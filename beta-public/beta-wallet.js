(function(root,factory){
 const value=factory();
 if(typeof module==='object'&&module.exports)module.exports=value;
 else root.BaboBetaWallet=value;
})(typeof window==='object'?window:globalThis,function(){
 'use strict';
 const endpoint='https://qbqwppcpihcunmdbcodv.supabase.co/functions/v1/beta-recharge';
 const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
 const PENDING=new Set(['ready','in_progress','payment_pending','review']);
 const STATES={ready:'Checkout preparado',in_progress:'Preparação em andamento',payment_pending:'Pagamento pendente',review:'Aguardando revisão',credited:'Crédito confirmado (teste)',held:'Moedas retidas',reversed:'Estorno registrado'};
 const positive=n=>Number.isSafeInteger(n)&&n>0&&n<=2147483647;
 const count=n=>Number.isSafeInteger(n)&&n>=0;
 const money=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n/100);
 const number=n=>new Intl.NumberFormat('pt-BR').format(n);
 function normalizeStatus(x){
  if(!x||x.mode!=='sandbox'||typeof x.enabled!=='boolean'||typeof x.eligible!=='boolean'||(x.enabled&&!x.eligible)||
   !Array.isArray(x.packages)||x.packages.length>40||!Array.isArray(x.history)||x.history.length>10||
   !['credited','held','reversed'].every(k=>count(x.totals?.[k]))||x.totals.held+x.totals.reversed>x.totals.credited)throw Error('invalid status');
  const packages=x.packages.map(p=>{
   if(!positive(p?.coins)||!positive(p.priceCents)||typeof p.available!=='boolean'||typeof p.firstPurchaseOnly!=='boolean')throw Error('invalid package');
   return {coins:p.coins,priceCents:p.priceCents,firstPurchaseOnly:p.firstPurchaseOnly,available:p.available};
  });
  if(new Set(packages.map(p=>p.coins)).size!==packages.length)throw Error('duplicate package');
  const pending=x.pending===null?null:x.pending;
  if(pending&&(!UUID.test(pending.orderId??'')||!UUID.test(pending.operationId??'')||!positive(pending.coins)||!positive(pending.priceCents)||!PENDING.has(pending.state)))throw Error('invalid pending');
  if(pending!==null&&(!pending||typeof pending!=='object'||Array.isArray(pending)))throw Error('missing pending');
  const history=x.history.map(h=>{
   if(!UUID.test(h?.orderId??'')||!positive(h.coins)||!positive(h.priceCents)||!Object.hasOwn(STATES,h.state)||typeof h.needsReview!=='boolean'||typeof h.createdAt!=='string'||!Number.isFinite(Date.parse(h.createdAt)))throw Error('invalid history');
   return {orderId:h.orderId,coins:h.coins,priceCents:h.priceCents,state:h.state,createdAt:h.createdAt,needsReview:h.needsReview};
  });
  return {mode:'sandbox',eligible:x.eligible,enabled:x.enabled,packages,pending:pending&&{orderId:pending.orderId,operationId:pending.operationId,coins:pending.coins,priceCents:pending.priceCents,state:pending.state},history,totals:{credited:x.totals.credited,held:x.totals.held,reversed:x.totals.reversed}};
 }
 // Checkout Pro Orders test links use the normal Brazil host with an ORDTST
 // identifier, not the legacy sandbox Preferences URL. Exact canonical form only.
 function sandboxLink(raw){
  return typeof raw==='string'&&/^https:\/\/www\.mercadopago\.com\.br\/checkout\/v1\/redirect\?order_id=ORDTST[0-9A-Z]{26}$/.test(raw)&&raw.length==='https://www.mercadopago.com.br/checkout/v1/redirect?order_id=ORDTST'.length+26?raw:null;
 }
 function purchasePayload(status,coins,confirmed,operationId){
  if(status?.mode!=='sandbox'||status.enabled!==true||!confirmed||!UUID.test(operationId??''))return null;
  if(status.pending){
   const p=status.pending;
   if(p.state!=='ready'||p.operationId!==operationId||p.coins!==coins)return null;
   return {operationId,coins:p.coins,priceCents:p.priceCents,confirmed:true};
  }
  const pack=status.packages.find(p=>p.coins===coins&&p.available===true);
  return pack?{operationId,coins:pack.coins,priceCents:pack.priceCents,confirmed:true}:null;
 }
 async function checkoutRequest(api,key,uid,payload,fetchImpl=fetch){
  const current=await api.auth.getSession();
  const session=current?.data?.session;
  if(current?.error||session?.user?.id!==uid||typeof session.access_token!=='string'||!session.access_token)throw Error('session changed');
  const response=await fetchImpl(endpoint,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+session.access_token,'content-type':'application/json'},body:JSON.stringify(payload),credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('unavailable');
  const data=await response.json();
  if(!UUID.test(data?.orderId??''))throw Error('invalid order');
  if(data.state==='ready'){
   const link=sandboxLink(data.checkoutUrl);if(!link)throw Error('invalid checkout');
   return {state:'ready',orderId:data.orderId,checkoutUrl:link};
  }
  if(['in_progress','uncertain'].includes(data.state))return {state:data.state,orderId:data.orderId};
  throw Error('invalid checkout');
 }
 // Published Buck Pix price bands, for an offline estimate only.
 // No credential, provider URL, QR code, transaction or ledger mutation.
 function buckEstimate(priceCents){
  if(!Number.isSafeInteger(priceCents)||priceCents<600||priceCents>300000)return null;
  const [bps,fixed]=priceCents<5000?[100,199]:priceCents<10000?[499,199]:[699,249];
  const feeCents=Math.floor((priceCents*bps+5000)/10000)+fixed;
  return {feeCents,netCents:priceCents-feeCents};
 }
 function mount(api,doc,key,{fetchImpl=fetch,uuid=()=>crypto.randomUUID()}={}){
  const $=id=>doc.getElementById(id);
  let uid=null,epoch=0,refreshRevision=0,status=null,chosen=null,attempt=null,busy=false,link=null,message='Recarga beta aguardando homologação.';
  const view=$('wallet-workspace'),statusEl=$('wallet-status'),grid=$('wallet-packages'),form=$('wallet-form'),confirm=$('wallet-consent'),submit=$('wallet-submit'),checkout=$('wallet-checkout'),history=$('wallet-history');
  const alive=(who,run)=>uid===who&&epoch===run;
  let buckCoins=null,buckStage='idle';
  const buckPanel=$('buck-preview'),buckSelect=$('buck-package'),buckNext=$('buck-simulate'),buckText=$('buck-result');
  function renderBuck(){
   if(!buckPanel||!buckSelect||!buckNext||!buckText)return;
   const choices=status?.eligible?status.packages:[];
   buckPanel.hidden=!choices.length;
   if(!choices.length){buckCoins=null;buckStage='idle';buckSelect.replaceChildren();buckText.textContent='';buckNext.disabled=true;return;}
   const supported=choices.filter(p=>buckEstimate(p.priceCents));
   if(!supported.some(p=>p.coins===buckCoins)){buckCoins=supported[0]?.coins??null;buckStage='idle';}
   buckSelect.replaceChildren();
   for(const p of choices){
    const opt=doc.createElement('option');opt.value=String(p.coins);
    opt.textContent=number(p.coins)+' moedas · '+money(p.priceCents)+(buckEstimate(p.priceCents)?'':' (fora dos limites da API)');
    opt.disabled=!buckEstimate(p.priceCents);buckSelect.append(opt);
   }
   buckSelect.value=buckCoins===null?'':String(buckCoins);
   const p=choices.find(x=>x.coins===buckCoins),estimate=p&&buckEstimate(p.priceCents);
   $('buck-fee').textContent=estimate?money(estimate.feeCents):'—';
   $('buck-net').textContent=estimate?money(estimate.netCents):'—';
   buckNext.disabled=!estimate;
   buckNext.textContent=buckStage==='idle'?'Simular Pix':buckStage==='pending'?'Simular confirmação':'Reiniciar simulação';
   buckText.textContent=!estimate?'Nenhum pacote dentro dos limites da API.':buckStage==='pending'?'Pix fictício aguardando confirmação. Não foi criado QR Code ou pedido.':buckStage==='paid'?'Confirmação simulada. Nenhum pagamento, pedido ou saldo real foi alterado.':'Selecione um pacote para visualizar o ensaio.';
  }
  buckSelect?.addEventListener('change',()=>{
   const p=status?.eligible&&status.packages.find(x=>String(x.coins)===buckSelect.value);
   if(p&&buckEstimate(p.priceCents)){buckCoins=p.coins;buckStage='idle';renderBuck();}
  });
  buckNext?.addEventListener('click',()=>{
   const p=status?.eligible&&status.packages.find(x=>x.coins===buckCoins);
   if(!p||!buckEstimate(p.priceCents))return;
   buckStage=buckStage==='idle'?'pending':buckStage==='pending'?'paid':'idle';renderBuck();
  });
  function addText(parent,tag,text,cls){
   const el=doc.createElement(tag);el.textContent=text;if(cls)el.className=cls;parent.append(el);return el;
  }
  function render(){
   statusEl.textContent=message;
   renderBuck();
   view.hidden=!status;
   grid.replaceChildren();history.replaceChildren();
   checkout.hidden=true;checkout.removeAttribute('href');
   form.hidden=true;$('wallet-pending').hidden=true;
   $('wallet-credited').textContent=status?number(status.totals.credited):'—';
   $('wallet-held').textContent=status?number(status.totals.held):'—';
   $('wallet-reversed').textContent=status?number(status.totals.reversed):'—';
   $('wallet-refresh').disabled=busy||!uid;
   if(!status){confirm.checked=false;return;}
   const p=status.pending;
   $('wallet-pending').hidden=!p;
   if(p)$('wallet-pending').textContent=STATES[p.state]+' · '+number(p.coins)+' moedas · '+money(p.priceCents);
   const current=p?.state==='ready'?p:!p?status.packages.find(x=>x.coins===chosen&&x.available):null;
   for(const item of status.packages){
    const btn=doc.createElement('button');btn.type='button';btn.className='wallet-package';
    btn.disabled=busy||!status.enabled||!!p||!item.available||!!attempt&&attempt.coins!==item.coins;
    btn.setAttribute('aria-pressed',String(chosen===item.coins&&!p));
    addText(btn,'strong',number(item.coins)+' moedas');addText(btn,'span',money(item.priceCents));
    if(item.firstPurchaseOnly)addText(btn,'small',item.available?'Primeira recarga':'Oferta já utilizada');
    btn.addEventListener('click',()=>{chosen=item.coins;confirm.checked=false;link=null;render();});grid.append(btn);
   }
   if(current&&status.enabled&&!link){
    form.hidden=false;
    $('wallet-selection').textContent=(p?'Reabrir checkout de teste: ':'Pacote de teste: ')+number(current.coins)+' moedas · '+money(current.priceCents);
    confirm.disabled=busy;submit.disabled=busy||!confirm.checked;
    submit.textContent=busy?'Preparando…':p?'Preparar reabertura':'Preparar checkout';
   }
   if(link&&status.enabled&&p?.state==='ready'&&p.orderId===link.orderId&&!busy){checkout.href=link.checkoutUrl;checkout.hidden=false;}
   if(!status.history.length)addText(history,'p','Nenhum pedido de teste registrado.');
   for(const row of status.history){
    const article=doc.createElement('article');article.className='wallet-order';
    addText(article,'strong',number(row.coins)+' moedas · '+money(row.priceCents));
    addText(article,'span',STATES[row.state]+(row.needsReview?' · Ocorrência em revisão':''));
    addText(article,'small',new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(new Date(row.createdAt)));
    history.append(article);
   }
  }
  function reset(){
   uid=null;epoch++;refreshRevision++;status=null;chosen=null;attempt=null;busy=false;link=null;confirm.checked=false;message='Recarga beta aguardando homologação.';render();
  }
  async function refresh(userId,{authorizedLink=null}={}){
   if(!userId){reset();return;}
   if(uid!==userId){reset();uid=userId;}
   const run=epoch, rev=++refreshRevision;
   // Remove any old checkout URL before checking the current session and ledger.
   status=null;link=null;confirm.checked=false;message='Consultando carteira de teste…';render();
   try{
    const r=await api.rpc('babo_beta_recharge_status');
    if(!alive(userId,run)||rev!==refreshRevision)return;
    if(r.error)throw Error('status');
    status=normalizeStatus(r.data);
    if(status.pending){chosen=null;attempt=null;}
    if(attempt&&!status.pending&&!status.packages.some(p=>p.coins===attempt.coins&&p.priceCents===attempt.priceCents&&p.available)){attempt=null;chosen=null;}
    if(authorizedLink&&status.enabled&&status.pending?.state==='ready'&&status.pending.orderId===authorizedLink.orderId)link=authorizedLink;
    message=!status.eligible?'Sua conta ainda não foi autorizada para recargas de teste.':!status.enabled?'Recargas de teste bloqueadas pelo servidor.':status.pending?'Acompanhe o pedido existente antes de iniciar outra recarga.':attempt?'Confira o pedido de teste anterior antes de tentar novamente.':'Escolha um pacote de teste. Não use dados de pagamento reais.';
   }catch{if(!alive(userId,run)||rev!==refreshRevision)return;status=null;link=null;message='Não foi possível consultar a carteira. Nenhum crédito é confirmado nesta tela.';}
   render();
  }
  $('wallet-refresh').addEventListener('click',async()=>{
   if(!uid||busy)return;
   if(status?.enabled&&status.pending?.state==='review'){
    const who=uid,run=epoch;busy=true;message='Consultando somente o pedido de teste existente…';render();
    let inspected=false;
    try{await checkoutRequest(api,key,who,{action:'inspect_existing'},fetchImpl);inspected=true;}catch{}
    if(!alive(who,run))return;
    busy=false;await refresh(who);
    if(alive(who,run)){message=inspected?'Consulta concluída. Pedido ainda em revisão; nenhuma nova cobrança solicitada.':'Consulta indisponível. Nenhuma nova cobrança solicitada.';render();}
   }else await refresh(uid);
  });
  confirm.addEventListener('change',()=>{submit.disabled=busy||!confirm.checked;});
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(!uid||busy||!status?.enabled)return;
   const who=uid,run=epoch,p=status.pending;
   const coins=p?.coins??chosen,operationId=p?.operationId??attempt?.operationId??uuid();
   const payload=purchasePayload(status,coins,confirm.checked,operationId);
   if(!payload||(!p&&attempt&&(attempt.coins!==payload.coins||attempt.priceCents!==payload.priceCents)))return;
   attempt=payload;busy=true;link=null;message='Preparando apenas o checkout de teste…';render();
   let result=null;
   try{result=await checkoutRequest(api,key,who,payload,fetchImpl);}
   catch{if(alive(who,run))message='Não foi possível confirmar o pedido. Consulte o status antes de tentar novamente.';}
   finally{
    if(alive(who,run)){
     busy=false;confirm.checked=false;
     // Never navigate or credit automatically; refresh the ledger before giving
     // the user a clickable sandbox link. No blind retry after uncertain result.
     await refresh(who,{authorizedLink:result?.state==='ready'?result:null});
     if(alive(who,run)&&!result){message='Não foi possível confirmar a solicitação. Consulte o pedido antes de tentar novamente; nenhuma cobrança foi confirmada nesta tela.';render();}
    }
   }
  });
  checkout.addEventListener('click',e=>{
   if(!uid||!status?.enabled||!link||status.pending?.orderId!==link.orderId||sandboxLink(checkout.getAttribute('href'))!==link.checkoutUrl){e.preventDefault();return;}
   // Keep the anchor for this event's native navigation, but guard double taps.
   const who=uid,run=epoch;link=null;message='Confira o checkout de teste e atualize o pedido.';
   setTimeout(()=>{if(alive(who,run))render();},0);
  });
  reset();
  return {refresh,reset};
 }
 return {mount,normalizeStatus,purchasePayload,sandboxLink,checkoutRequest,buckEstimate};
});
