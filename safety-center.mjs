export const VERSION='beta-safety-2026-12-18';
export const reportStatus=(value)=>({pending:'Pendente',reviewing:'Em análise',resolved:'Resolvida',dismissed:'Arquivada'}[value]||'Situação desconhecida');
export const reportCategory=(value)=>({harassment:'Assédio',spam:'Spam',unsafe_content:'Conteúdo inadequado ou sem autorização',impersonation:'Falsidade de identidade',underage:'Suspeita de menor de idade',other:'Outros'}[value]||'Outro');
export async function readSafety(client,userId){
 const [ack,reports]=await Promise.all([
  client.from('babo_safety_acknowledgements').select('version,recorded_at').eq('user_id',userId).eq('version',VERSION).maybeSingle(),
  client.from('babo_reports').select('id,category,status,created_at').eq('reporter_id',userId).order('created_at',{ascending:false}).limit(100)
 ]);
 return {ack,reports};
}
export async function recordSafety(client,adult,rules){
 if(adult!==true||rules!==true)throw Error('Confirme os dois campos.');
 const {error}=await client.from('babo_safety_acknowledgements').insert({version:VERSION,adult_declared:true,content_rules_accepted:true});
 if(error&&error.code!=='23505')throw Error('Não foi possível registrar a confirmação.');
}
export function mountSafety(client,doc){
 const el=id=>doc.getElementById(id);let generation=0,busy=false;
 async function refresh(){
  const run=++generation;el('ackForm').hidden=true;el('myReports').replaceChildren();
  el('ackStatus').textContent='Consultando registro...';el('reportsStatus').textContent='Consultando...';
  try{
   const {data,error}=await client.auth.getUser();if(error||!data?.user)throw Error('Entre na sua conta.');
   const {ack,reports}=await readSafety(client,data.user.id);if(run!==generation)return;
   if(ack.error){el('ackStatus').textContent='Não foi possível consultar a confirmação.';}
   else if(ack.data){el('ackStatus').textContent='Autodeclaração registrada · verificação independente pendente.';}
   else {el('ackStatus').textContent='Autodeclaração ainda não registrada.';el('ackForm').hidden=false;}
   if(reports.error){el('reportsStatus').textContent='Não foi possível consultar suas denúncias.';return;}
   const rows=reports.data||[];el('reportsStatus').textContent=rows.length?'Até 100 protocolos recentes.':'Nenhuma denúncia enviada.';
   for(const row of rows){const card=doc.createElement('article');card.textContent=reportCategory(row.category)+' · '+reportStatus(row.status)+'\nProtocolo: '+row.id+'\nData: '+new Date(row.created_at).toLocaleString('pt-BR');el('myReports').append(card);}
  }catch{if(run===generation){el('ackStatus').textContent='Acesso indisponível. Entre novamente.';el('reportsStatus').textContent='Acesso indisponível.';}}
 }
 el('ackForm').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;el('ackSubmit').disabled=true;const run=generation;try{await recordSafety(client,el('adultAck').checked,el('rulesAck').checked);await refresh();}catch(error){if(run===generation)el('ackStatus').textContent=error.message;}finally{busy=false;el('ackSubmit').disabled=false;}};
 el('reportsRefresh').onclick=refresh;
 client.auth.onAuthStateChange(()=>setTimeout(refresh,0));refresh();
}