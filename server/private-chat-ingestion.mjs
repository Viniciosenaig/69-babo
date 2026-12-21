// Server-side candidate only. No remote URLs, storage access, or acceptance of user files.
// Run FFprobe in an isolated, resource-limited worker before considering production use.
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';

const MiB=1024*1024;
const types=Object.freeze({
 'image/jpeg':['photo',15*MiB],'image/png':['photo',15*MiB],'image/webp':['photo',15*MiB],
 'video/mp4':['video',50*MiB],'video/webm':['video',50*MiB],
 'audio/wav':['audio',15*MiB],'audio/x-wav':['audio',15*MiB],'audio/mpeg':['audio',15*MiB],
 'audio/mp4':['audio',15*MiB],'audio/ogg':['audio',15*MiB],'audio/webm':['audio',15*MiB],'audio/aac':['audio',15*MiB]
});
const invalid=()=>new Error('Arquivo não corresponde ao formato permitido.');
const ascii=(buf,start,end)=>buf.subarray(start,end).toString('ascii');
function signature(b,mime){
 if(b.length<12)return false;
 switch(mime){
  case 'image/png':return b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  case 'image/jpeg':return b[0]===255&&b[1]===216&&b[2]===255;
  case 'image/webp':return ascii(b,0,4)==='RIFF'&&ascii(b,8,12)==='WEBP';
  case 'audio/wav':case 'audio/x-wav':return ascii(b,0,4)==='RIFF'&&ascii(b,8,12)==='WAVE';
  case 'audio/ogg':return ascii(b,0,4)==='OggS';
  case 'video/mp4':case 'audio/mp4':return ascii(b,4,8)==='ftyp'&&/^(isom|iso[2-9]|mp4[12]|avc1|M4A |M4V |dash|MSNV)$/.test(ascii(b,8,12));
  case 'video/webm':case 'audio/webm':return b.subarray(0,4).equals(Buffer.from([26,69,223,163]))&&b.subarray(0,256).includes(Buffer.from('webm'));
  case 'audio/mpeg':return ascii(b,0,3)==='ID3'||b[0]===255&&(b[1]&0xe0)===0xe0;
  case 'audio/aac':return b[0]===255&&(b[1]&0xf6)===0xf0;
  default:return false;
 }
}
const expectedFormat={
 'image/png':['png_pipe','image2'],'image/jpeg':['jpeg_pipe','image2'],'image/webp':['webp_pipe','image2'],
 'video/mp4':['mp4'],'audio/mp4':['mp4'],'video/webm':['webm'],'audio/webm':['webm'],
 'audio/wav':['wav'],'audio/x-wav':['wav'],'audio/mpeg':['mp3'],'audio/aac':['aac'],'audio/ogg':['ogg']
};
function probeMedia(bytes){
 return new Promise((resolve,reject)=>{
  const child=spawn('ffprobe',['-v','error','-max_alloc','67108864','-protocol_whitelist','pipe','-show_entries','format=format_name:stream=codec_type,codec_name,width,height:stream_disposition=attached_pic','-of','json','-i','pipe:0'],{stdio:['pipe','pipe','ignore']});
  let output='',done=false;
  const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);if(error){child.kill('SIGKILL');reject(error);}else resolve(value);};
  const timer=setTimeout(()=>finish(invalid()),5000);
  child.on('error',()=>finish(invalid()));
  child.stdout.on('data',chunk=>{output+=chunk.toString('utf8');if(output.length>262144)finish(invalid());});
  child.stdin.on('error',()=>{});
  child.on('close',code=>{if(code!==0)return finish(invalid());try{finish(null,JSON.parse(output));}catch{finish(invalid());}});
  child.stdin.end(bytes);
 });
}
export function mediaDeclaration({mime,size,source}){
 const entry=types[mime];
 if(!entry||!Number.isSafeInteger(size)||size<=0||size>entry[1]||!['profile','device'].includes(source))throw invalid();
 return Object.freeze({kind:entry[0],mime,size,source});
}
export async function verifyMediaBytes({bytes,mime,source='device'}){
 if(!Buffer.isBuffer(bytes))throw invalid();
 const declared=mediaDeclaration({mime,size:bytes.length,source});
 // Copy before inspecting to bind signature, parser and digest to the same byte sequence.
 const copy=Buffer.from(bytes);if(!signature(copy,mime))throw invalid();
 const metadata=await probeMedia(copy);
 const streams=metadata.streams;if(!Array.isArray(streams)||!streams.length||streams.length>8)throw invalid();
 const formats=String(metadata.format?.format_name||'').split(',');
 if(!expectedFormat[mime].some(f=>formats.includes(f)))throw invalid();
 const video=streams.filter(s=>s.codec_type==='video'&&s.disposition?.attached_pic!==1),audio=streams.filter(s=>s.codec_type==='audio');
 const photoCodec={'image/png':'png','image/jpeg':'mjpeg','image/webp':'webp'};
 if(streams.some(s=>!['video','audio'].includes(s.codec_type)||s.disposition?.attached_pic===1))throw invalid();
 if(declared.kind==='photo'&&(video.length!==1||audio.length||video[0].codec_name!==photoCodec[mime]))throw invalid();
 if(declared.kind==='video'&&video.length!==1)throw invalid();
 if(declared.kind==='audio'&&(!audio.length||video.length))throw invalid();
 // Conservative candidate ceiling against oversized image/video dimensions.
 if(video.some(v=>!Number.isSafeInteger(v.width)||!Number.isSafeInteger(v.height)||v.width<1||v.height<1||v.width>8192||v.height>8192||v.width*v.height>33554432))throw invalid();
 return Object.freeze({...declared,sha256:createHash('sha256').update(copy).digest('hex'),width:video[0]?.width??null,height:video[0]?.height??null,hasAudio:audio.length>0});
}
