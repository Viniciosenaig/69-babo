
/** Optional owner-only page module. It must be served on the official origin, not hosted by Supabase. */
export function mountOwnerPixPilot({root,client,encodeQr}){
 const endpoint='https://kbaesuwpsrbnijtfepfz.supabase.co/functions/v1/owner-pix-checkout';
 if(location.origin!=='https://69babo.com.br'||!root||!client||typeof encodeQr!=='function')return;
 const make=(tag,text)=>{const x=root.ownerDocument.createElement(tag);if(text)x.textContent=text;return x;};
 const panel=make('section'),title=make('h2','Pix de teste do proprietário'),status=make('p'),pay=make('button','Gerar um Pix de R$ 5,99'),refresh=make('button','Verificar pagamento'),details=make('div');
 status.setAttribute('role','status');
 pay.type=refresh.type='button';panel.append(title,make('p','Um único Pix de R$ 5,99 para 100 moedas.'),pay,refresh,status,details);root.append(panel);
 let op, busy=false,disposed=false;
 const ac=new AbortController();
 async function run(create){
  if(busy||disposed)return;
  busy=true;pay.disabled=refresh.disabled=true;
  try{
   const [{data:{session}},{data:levels}]=await Promise.all([client.auth.getSession(),client.auth.mfa.getAuthenticatorAssuranceLevel()]);
   if(!session||levels?.currentLevel!=='aal2'){status.textContent='Entre com a conta autorizada e conclua a verificação em duas etapas.';return;}
   if(create){const key='babo-pix-owner-operation:'+session.user.id;op??=sessionStorage.getItem(key)||crypto.randomUUID();sessionStorage.setItem(key,op);}
   const r=await fetch(endpoint,{method:create?'POST':'GET',headers:{authorization:'Bearer '+session.access_token,...(create?{'content-type':'application/json'}:{})},
      redirect:'error',cache:'no-store',signal:ac.signal,...(create?{body:JSON.stringify({operationId:op,confirmed:true})}:{})});
   const o=await r.json();if(disposed)return;
   details.replaceChildren();
   if(!r.ok){status.textContent=r.status===409?'Pedido em revisão. Não efetue pagamento.':r.status===404?'Nenhum pedido emitido.':r.status===403?'Conta não autorizada.':'Checkout indisponível.';return;}
   if(o.status==='credited'){status.textContent='Pagamento confirmado. Confira 100 moedas no saldo e a recarga no histórico.';return;}
   if(o.status!=='pending'){status.textContent='Pedido indisponível.';return;}
   status.textContent='Aguardando pagamento.';
   if(typeof o.pixCopyPaste==='string'&&o.pixCopyPaste.length<600){
    const dataUrl=await encodeQr(o.pixCopyPaste);
    if(disposed)return;
    if(!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(dataUrl))return;
    const image=make('img');image.alt='QR Code Pix de R$ 5,99';image.src=dataUrl;image.width=240;image.height=240;
    const copy=make('button','Copiar código Pix');copy.type='button';copy.onclick=async()=>{try{await navigator.clipboard.writeText(o.pixCopyPaste);status.textContent='Código Pix copiado.';}catch{status.textContent='Não foi possível copiar.';}};
    details.append(image,copy);
   }
  }catch{if(!disposed)status.textContent='Não foi possível consultar o checkout.';}
  finally{busy=false;if(!disposed){pay.disabled=false;refresh.disabled=false;}}
 }
 pay.onclick=()=>run(true);refresh.onclick=()=>run(false);return ()=>{disposed=true;ac.abort();panel.remove();};
}
