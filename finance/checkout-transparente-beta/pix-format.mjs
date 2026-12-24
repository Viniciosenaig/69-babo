export function pixChecksum(part){
 let crc=0xffff;
 for(const byte of new TextEncoder().encode(part)){
  crc^=byte<<8;
  for(let i=0;i<8;i++)crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff;
 }
 return crc.toString(16).padStart(4,'0').toUpperCase();
}
export function validPixString(value){
 return typeof value==='string'&&value.length>=55&&value.length<=512&&/^[\x20-\x7e]+$/.test(value)
 &&value.startsWith('000201')&&value.toLowerCase().includes('br.gov.bcb.pix')
 &&/6304[0-9a-f]{4}$/i.test(value)&&pixChecksum(value.slice(0,-4))===value.slice(-4).toUpperCase();
}
export function pngDataUrl(value){
 if(typeof value!=='string'||value.length<80||value.length>100_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))return null;
 let bytes;try{bytes=atob(value)}catch{return null}
 if(!bytes.startsWith('\x89PNG\x0d\x0a\x1a\x0a\x00\x00\x00\x0dIHDR')||!bytes.endsWith('\x00\x00\x00\x00IEND\xae\x42\x60\x82'))return null;
 const n=i=>((bytes.charCodeAt(i)<<24)>>>0)+(bytes.charCodeAt(i+1)<<16)+(bytes.charCodeAt(i+2)<<8)+bytes.charCodeAt(i+3);
 return n(16)===n(20)&&n(16)>=21&&n(16)<=1024?'data:image/png;base64,'+value:null;
}
