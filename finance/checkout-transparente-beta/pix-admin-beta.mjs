
const labels=Object.freeze({pending:'Pendente',credited:'Creditado',review:'Em revisão',expired:'Expirado'});
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const date=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});
const fields=['orderId','status','coins','cents','openedAt','settledAt'];
function formatDate(s,optional=false){
 if(s===null&&optional)return '—';
 if(typeof s!=='string'||s.length>40||!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(s)||!Number.isFinite(Date.parse(s)))throw Error('Data inválida');
 return date.format(new Date(s));
}
function cells(r){
 if(!r||typeof r!=='object'||Object.keys(r).length!==fields.length||!fields.every(k=>Object.hasOwn(r,k))||!(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(r.orderId))||!Object.hasOwn(labels,r.status)||!Number.isSafeInteger(r.coins)||r.coins<1||!Number.isSafeInteger(r.cents)||r.cents<1||r.cents>1_000_000||(r.status==='credited'&&r.settledAt===null))throw Error('Registro inválido');
 return [r.orderId,labels[r.status],String(r.coins),money.format(r.cents/100),formatDate(r.openedAt),formatDate(r.settledAt,true)];
}
export function mountPixAdminBeta({root,environment,readTransactions}){
 if(environment!=='sandbox'||!root||typeof readTransactions!=='function')throw Error('Painel disponível apenas no Beta de testes.');
 const el=(tag,value)=>{const n=root.ownerDocument.createElement(tag);if(value)n.textContent=value;return n;};
 const panel=el('section'),heading=el('h3','Transações Pix de teste'),summary=el('p','Consulta dos últimos 50 pedidos. Sem movimentação de dinheiro.'),status=el('p','Selecione Atualizar para consultar os pedidos.'),refresh=el('button','Atualizar'),content=el('div');
 status.className='muted';status.setAttribute('role','status');refresh.type='button';content.style.overflowX='auto';panel.append(heading,summary,refresh,status,content);root.append(panel);
 let request,disposed=false;
 async function load(){
  if(disposed||request)return;
  content.replaceChildren();status.textContent='Carregando os pedidos de teste…';refresh.disabled=true;
  const abort=new AbortController();request=abort;
  try{
   const res=await readTransactions({signal:abort.signal});if(disposed)return;
   if(res?.status===401||res?.status===403){status.textContent='Acesso restrito ao proprietário com autenticação em duas etapas.';return;}
   if(res?.status!==200)throw Error('Consulta indisponível');const data=(await res.json()).data;if(disposed)return;
   if(!Array.isArray(data)||data.length>50)throw Error('Resposta inválida');const rows=data.map(cells);
   if(!rows.length){status.textContent='Nenhum pedido Pix de teste registrado.';return;}
   const table=el('table');table.className='table';const head=el('thead'),title=el('tr'),body=el('tbody');
   for(const header of ['Pedido','Situação','Moedas','Valor','Aberto em','Creditado em']){const th=el('th',header);th.scope='col';title.append(th);}
   head.append(title);for(const values of rows){const line=el('tr');for(const value of values)line.append(el('td',value));body.append(line);}
   table.append(head,body);content.append(table);status.textContent=rows.length===1?'1 pedido Pix de teste.':rows.length+' pedidos Pix de teste.';
  }catch{if(!disposed)status.textContent='Não foi possível consultar os pedidos de teste. Tente atualizar novamente.';}
  finally{request=undefined;if(!disposed)refresh.disabled=false;}
 }
 refresh.addEventListener('click',load);
 return ()=>{disposed=true;request?.abort();content.replaceChildren();refresh.removeEventListener('click',load);panel.remove();};
}
