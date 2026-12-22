// Isolated contract model. This file has no network or database access.
// Neither browser-provided roles nor user-supplied message collections are accepted.
export function createReviewLab(){
 const sampleOwner='fictional-owner',sampleSession='fictional-verified-session';
 const messages=Object.freeze([
  Object.freeze({thread:'EX-01',time:'2026-12-21T12:00:00Z',author:'Perfil A',text:'Olá, tudo bem?'}),
  Object.freeze({thread:'EX-01',time:'2026-12-21T12:01:00Z',author:'Perfil B',text:'Tudo bem, obrigado.'}),
  Object.freeze({thread:'EX-02',time:'2026-12-21T12:02:00Z',author:'Perfil C',text:'Outra conversa fictícia.'}),
  Object.freeze({thread:'EX-01',time:'2026-12-12T12:00:00Z',author:'Perfil A',text:'Mensagem fora do período.'})
 ]);
 const audit=[],validReasons=new Set(['denuncia','suspeita_de_violacao','seguranca']);
 const verified={owner:sampleOwner,role:'owner',aal:'aal2',session:sampleSession,active:true};
 function authorize(session){
  if(!session||session.owner!==sampleOwner||session.role!=='owner'||session.aal!=='aal2'||session.session!==sampleSession||session.active!==true)throw Error('Revisão não autorizada.');
 }
 function review(session,request){
  authorize(session);
  const {caseId,thread,reason,details,start,end}=request??{};
  if(!/^REV-[1-9][0-9]{0,9}$/.test(caseId||'')||!/^EX-0[12]$/.test(thread||'')||!validReasons.has(reason)||typeof details!=='string'||details.trim().length<12||details.length>500)throw Error('Informe uma investigação específica.');
  const beginning=Date.parse(start),ending=Date.parse(end);
  if(!Number.isFinite(beginning)||!Number.isFinite(ending)||ending<=beginning||ending-beginning>7*86400000)throw Error('Informe um período relevante de até sete dias.');
  // Append a scoped review event before providing any results.
  audit.push(Object.freeze({caseId,thread,reason,details:details.trim(),start,end,actor:session.owner,action:'review_read',at:new Date().toISOString()}));
  const rows=messages.filter(m=>m.thread===thread&&Date.parse(m.time)>=beginning&&Date.parse(m.time)<ending);
  return rows.slice(0,50).map(({time,author,text})=>({time,author,text}));
 }
 return {review,sessionFixture:()=>({...verified}),audit:(session)=>{authorize(session);return structuredClone(audit);}};
}
