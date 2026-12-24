import {validPixString,pngDataUrl} from './pix-format.mjs';
const labels={pending:'Aguardando a confirmação do Pix de teste.',credited:'Moedas de teste creditadas.',review:'Pedido em revisão. Não faça outro pagamento.',expired:'Pix de teste expirado.'};
export function mountPixBeta({root,button,environment,createOrder,readOrder,coins,getOperationId=()=>crypto.randomUUID(),confirm=()=>globalThis.confirm('Gerar Pix de teste?'),pollMs=3500}){
 if(environment!=='sandbox'||!root||!button||typeof createOrder!=='function'||typeof readOrder!=='function'||!Number.isInteger(coins)||coins<1)throw Error('Disponível apenas no Beta');
 const el=(tag,text)=>{const e=root.ownerDocument.createElement(tag);if(text)e.textContent=text;return e;};
 const panel=el('section');const note=el('p','Somente Pix de teste. Não faça pagamentos reais.');note.setAttribute('role','status');
 const media=el('div');panel.append(note,media);root.append(panel);
 let timer,disposed=false,busy=false,id,key,deadline=0,failures=0;
 const stop=()=>{clearTimeout(timer);timer=undefined;};
 const hide=()=>media.replaceChildren();
 const next=()=>{stop();if(!disposed&&Date.now()<deadline+60_000&&failures<5)timer=setTimeout(check,Math.max(1000,pollMs));};
 async function check(){
  try{const s=await readOrder({orderId:id});failures=0;if(!disposed)show(s);}
  catch{if(!disposed){failures++;hide();note.textContent='A confirmação está indisponível. Não gere outro pagamento.';next();}}
 }
 function show(s){
  if(!s||typeof s.orderId!=='string'||!/^[0-9a-f-]{36}$/.test(s.orderId)||!Object.hasOwn(labels,s.status)||id&&id!==s.orderId)throw Error('Pedido inválido');
  id=s.orderId;hide();note.textContent=labels[s.status];
  if(s.status!=='pending'){stop();return;}
  const exp=Date.parse(s.expiresAt??'');if(!Number.isFinite(exp))throw Error('Expiração inválida');
  deadline=exp;if(Date.now()>=exp){note.textContent='O código expirou. Aguarde a confirmação do pedido.';next();return;}
  const src=pngDataUrl(s.qrPngBase64);if(!src||!validPixString(s.copyPaste))throw Error('Código inválido');
  const img=el('img');img.alt='QR Code Pix de teste';img.width=160;img.height=160;img.src=src;
  const field=el('code',s.copyPaste);field.style.overflowWrap='anywhere';
  const copy=el('button','Copiar código Pix de teste');copy.type='button';
  copy.addEventListener('click',async()=>{if(Date.now()>=exp){hide();return}try{await navigator.clipboard.writeText(s.copyPaste);note.textContent='Código Pix de teste copiado.';}catch{note.textContent='Selecione e copie o código Pix de teste.';}});
  media.append(img,field,copy);next();
 }
 async function start(event){
  event.preventDefault();if(disposed||busy||id||!confirm())return;
  busy=true;button.disabled=true;
  try{key??=getOperationId();const res=await createOrder({operationId:key,coins,confirmed:true});if(!disposed)show(res);}
  catch{if(!disposed){hide();note.textContent='Não foi possível validar o Pix de teste.';if(id)next();else button.disabled=false;}}finally{busy=false;}
 }
 button.addEventListener('click',start);
 return ()=>{disposed=true;stop();button.removeEventListener('click',start);panel.remove();};
}
