// Shared composer shortcuts: no camera, microphone, file reads or payments.
export function mountChatTools(doc,win){
 const $=id=>doc.getElementById(id),dialog=$('mediaMenu');
 const open=(kind)=>{const media=kind==='media';$('toolTitle').textContent=media?'Fotos e vídeos':kind==='gift'?'Presentes':'Áudio';$('mediaSources').hidden=!media;$('toolMessage').textContent=media?'Envio de fotos e vídeos será liberado após a validação. Nenhum arquivo foi acessado.':kind==='gift'?'Presentes ainda estão desativados. Nenhuma moeda será cobrada.':'Áudio ainda está desativado. O microfone não será acessado.';if(!dialog.open)dialog.showModal();};
 $('attachmentMenu').addEventListener('click',()=>open('media'));$('giftShortcut').addEventListener('click',()=>open('gift'));$('audioShortcut').addEventListener('click',()=>open('audio'));$('closeMedia').addEventListener('click',()=>dialog.close());
 const resize=()=>{const height=win.visualViewport?.height;if(Number.isFinite(height))doc.documentElement.style.setProperty('--chat-viewport',Math.round(height)+'px');};win.visualViewport?.addEventListener('resize',resize);win.addEventListener('orientationchange',resize);resize();
}
if(typeof document!=='undefined')mountChatTools(document,window);
