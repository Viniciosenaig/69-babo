export const VERSION='beta-docs-2026-12-18';
export const KINDS={access:'Acesso aos dados',correction:'Correção',deletion:'Eliminação ou encerramento',consent:'Consentimento / oposição',information:'Informações',other:'Outro'};
export const STATUS={received:'Recebido',reviewing:'Em análise',responded:'Respondido'};
export async function acceptDocuments(client,terms,privacy){
 if(terms!==true||privacy!==true)throw Error('Confirme os dois documentos.');
 const {error}=await client.from('babo_beta_document_acceptances').insert({version:VERSION,terms_accepted:true,privacy_read:true});
 if(error&&error.code!=='23505')throw Error('Não foi possível registrar o aceite.');
}
export async function submitPrivacyRequest(client,kind,details){
 if(!Object.hasOwn(KINDS,kind)||typeof details!=='string'||details.length>1000)throw Error('Confira o assunto e a descrição.');
 const {data,error}=await client.from('babo_privacy_requests').insert({kind,details:details.trim()}).select('id').single();
 if(error||!data?.id)throw Error('Pedido não confirmado. Tente novamente mais tarde.');
 return data.id;
}
export async function reviewRequest(client,id,status,response){
 if(!['reviewing','responded'].includes(status)||typeof response!=='string'||response.length>2000||(status==='responded'&&response.trim().length<10)||(status==='reviewing'&&response.trim()))throw Error('Informe situação e resposta válidas.');
 const {data,error}=await client.from('babo_privacy_requests').update({status,response:response.trim()}).eq('id',id).select('id');
 if(error||data?.length!==1)throw Error('Alteração não confirmada. Confira acesso e situação.');
}
function card(doc,row,admin=false){const el=doc.createElement('article');const h=doc.createElement('h3');h.textContent=(KINDS[row.kind]||'Outro')+' · '+(STATUS[row.status]||'Desconhecido');const p=doc.createElement('p');p.textContent='Protocolo: '+row.id+' · '+new Date(row.created_at).toLocaleString('pt-BR');el.append(h,p);for(const value of [admin?'Conta: '+row.user_id:'',row.details,row.response?'Resposta: '+row.response:'']){if(value){const x=doc.createElement('p');x.textContent=value;el.append(x)}}return el;}
export function mountPrivacy(client,doc){
 const el=id=>doc.getElementById(id);let seq=0,busy=false;
 async function load(){const s=++seq;el('docsForm').hidden=true;el('privacyForm').hidden=true;el('myRequests').replaceChildren();el('docsStatus').textContent=el('requestsStatus').textContent='Consultando...';
 try{const {data,error}=await client.auth.getUser();if(error||!data?.user)throw Error('Entre na sua conta.');const id=data.user.id;
 const [a,r]=await Promise.all([client.from('babo_beta_document_acceptances').select('version,recorded_at').eq('user_id',id).eq('version',VERSION).maybeSingle(),client.from('babo_privacy_requests').select('id,kind,details,status,response,created_at').eq('user_id',id).order('created_at',{ascending:false}).limit(100)]);
 if(s!==seq)return;if(a.error)el('docsStatus').textContent='Não foi possível consultar o aceite.';else{el('docsStatus').textContent=a.data?'Aceite da beta registrado.':'Aceite ainda não registrado.';el('docsForm').hidden=!!a.data;}
 if(r.error)el('requestsStatus').textContent='Não foi possível consultar os pedidos.';else{el('privacyForm').hidden=false;el('requestsStatus').textContent=r.data.length?'Até 100 últimos pedidos.':'Nenhum pedido registrado.';r.data.forEach(row=>el('myRequests').append(card(doc,row)));}
 }catch(e){if(s===seq)el('docsStatus').textContent=el('requestsStatus').textContent=e.message;}}
 async function action(form,fn,status){if(busy)return;busy=true;const b=form.querySelector('button');b.disabled=true;try{await fn();await load()}catch(e){status.textContent=e.message}finally{busy=false;b.disabled=false}}
 el('docsForm').onsubmit=e=>{e.preventDefault();action(el('docsForm'),()=>acceptDocuments(client,el('termsAccepted').checked,el('privacyRead').checked),el('docsStatus'));};
 el('privacyForm').onsubmit=e=>{e.preventDefault();action(el('privacyForm'),async()=>{await submitPrivacyRequest(client,el('requestKind').value,el('requestDetails').value);el('privacyForm').reset()},el('requestsStatus'));};
 el('refreshRequests').onclick=load;client.auth.onAuthStateChange(()=>setTimeout(load,0));load();
}
export function mountPrivacyAdmin(client,doc){const el=id=>doc.getElementById(id);let seq=0;
 async function load(){const v=++seq;el('queue').replaceChildren();el('adminPrivacyStatus').textContent='Verificando acesso...';try{const {data,error}=await client.auth.getUser();if(error||!data?.user)throw Error('Entre na conta administrativa.');const {data:aal,error:ae}=await client.auth.mfa.getAuthenticatorAssuranceLevel();const {data:admin,error:re}=await client.rpc('is_admin');if(ae||re||!admin||aal?.currentLevel!=='aal2')throw Error('Acesso administrativo com autenticação em duas etapas necessário.');const {data:rows,error:qe}=await client.from('babo_privacy_requests').select('id,user_id,kind,details,status,response,created_at').order('created_at',{ascending:false}).limit(100);if(qe)throw Error('Não foi possível consultar os pedidos.');if(v!==seq)return;el('adminPrivacyStatus').textContent=rows.length?'Até 100 últimos pedidos.':'Nenhum pedido.';for(const row of rows){const wrap=card(doc,row,true);if(row.status!=='responded'){const form=doc.createElement('form'),sel=doc.createElement('select'),reason=doc.createElement('textarea'),btn=doc.createElement('button');for(const value of ['reviewing','responded']){const option=doc.createElement('option');option.value=value;option.textContent=STATUS[value];sel.append(option)}sel.setAttribute('aria-label','Situação');reason.setAttribute('aria-label','Resposta');reason.placeholder='Resposta ao titular (somente para Respondido)';reason.maxLength=2000;btn.textContent='Registrar decisão';form.append(sel,reason,btn);form.onsubmit=async e=>{e.preventDefault();btn.disabled=true;try{await reviewRequest(client,row.id,sel.value,reason.value);await load()}catch(error){el('adminPrivacyStatus').textContent=error.message}finally{btn.disabled=false}};wrap.append(form)}el('queue').append(wrap)}}catch(e){if(v===seq)el('adminPrivacyStatus').textContent=e.message}}
 el('refreshAdminPrivacy').onclick=load;client.auth.onAuthStateChange(()=>setTimeout(load,0));load();
}