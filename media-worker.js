/* Local codec worker. The pinned external core is loaded only after explicit consent. */
importScripts('analyzer.js','tools.js','formats.js','quality.js','model-registry.js');
// engine keeps the checked files, so a discarded core can be rebuilt without downloading again.
let core=null,engine=null,busy=false,logs=[];
const status=(message)=>self.postMessage({type:'status',message});
function cleanup(){if(!core)return;for(const p of ['/tl-input','/tl-output','/tl-decoded','/tl-probe.json'])try{core.FS.unlink(p);}catch{}}
async function init(){
 if(core)return;
 if(!engine){
  status('Downloading and checking FFmpeg WebAssembly 0.13.0. This first-use download may be large.');
  const pinned=TLModels.runtime.ffmpeg;
  const js=await TLModels.verifiedURL(pinned.js,'text/javascript'),wasm=await TLModels.verifiedURL(pinned.wasm,'application/wasm');
  importScripts(js);engine={js,wasm};
 }
 if(typeof self.createFFmpegCore!=='function')throw Error('FFmpeg core factory unavailable.');
 core=await self.createFFmpegCore({mainScriptUrlOrBlob:engine.js+'#'+btoa(JSON.stringify({wasmURL:engine.wasm}))});
 if(!core.FS||typeof core.exec!=='function'||typeof core.ffprobe!=='function'||typeof core.reset!=='function'||typeof core.setTimeout!=='function')throw Error('Unexpected FFmpeg core interface.');
 core.setLogger(({message})=>{logs.push(String(message).slice(0,1000));if(logs.length>24)logs.shift();});
}
async function execute(method,args,limit=180000){
 logs=[];core.setTimeout(limit);
 let ret;
 // A trap or failed run can leave WebAssembly memory corrupt, so that core is never reused.
 try{const code=await core[method](...args);ret=typeof code==='number'?code:core.ret;core.reset();}
 catch(e){core=null;throw e;}
 if(ret!==0)core=null;
 if(ret!==0)throw Error('Codec operation failed ('+ret+'): '+logs.slice(-4).join(' | '));
}
async function probe(path){
 try{core.FS.unlink('/tl-probe.json');}catch{}
 await execute('ffprobe',TLFormats.probeArgs(path));
 const bytes=core.FS.readFile('/tl-probe.json');if(bytes.byteLength>1048576)throw Error('Probe metadata too large.');
 return TLFormats.probeSummary(JSON.parse(new TextDecoder().decode(bytes)));
}
async function convertBytes(bytes,options){
 await init();cleanup();core.FS.writeFile('/tl-input',bytes);
 try{
  const input=await probe('/tl-input'),p=TLFormats.plan(input,options);
  status('Encoding '+p.profile+' · '+p.rate+' Hz · '+p.channels+' channel(s)');
  await execute('exec',p.args);
  const size=core.FS.stat('/tl-output').size;
  if(size>=TLFormats.MAX_OUTPUT)throw Error('Output limit reached; shorten the clip.');
  const actual=await probe('/tl-output');TLFormats.checkOutput(actual,p,size);
  const encoded=core.FS.readFile('/tl-output');
  return {encoded,input,actual,plan:p};
 }finally{cleanup();}
}
async function extract(file,format){
 core.FS.mkdir('/video');
 let mounted=false;
 try{
  core.FS.mount(core.FS.filesystems.WORKERFS,{blobs:[{name:'in',data:file}]},'/video');mounted=true;
  status('Reading your video…');
  const input=await probe(TLFormats.VIDEO),p=TLFormats.extractPlan(input,format);
  status(p.copied?'Taking out the sound…':'Encoding the sound…');
  await execute('exec',p.args,900000);
  const size=core.FS.stat('/tl-output').size;
  // ffmpeg stops at the size limit and leaves a shortened file, which is never handed out.
  if(size>=TLFormats.MAX_AUDIO)throw Error(TLFormats.TOO_BIG);
  if(size<64)throw Error('No sound could be taken from this video.');
  const actual=await probe('/tl-output');
  return {blob:new Blob([core.FS.readFile('/tl-output')],{type:p.mime}),ext:p.ext,label:p.label,notes:p.notes,input,actual:{...actual,duration:actual.duration??input.duration}};
 }finally{
  if(core){cleanup();if(mounted)try{core.FS.unmount('/video');}catch{}try{core.FS.rmdir('/video');}catch{}}
 }
}
async function selfTest(){
 const frames=48000,sampleRate=48000,b=TLTools.encode({frames,channels:2,sampleRate,readAt:(i,c)=>.2*Math.sin(2*Math.PI*(c?601:997)*i/sampleRate)},'wav32f').buffer;
 const results=[];
 for(const profile of Object.keys(TLFormats.profiles)){
  status('Browser codec self-test: '+profile+' ('+(results.length+1)+'/15)');
  try{
   const r=await convertBytes(new Uint8Array(b),{profile});
   core.FS.writeFile('/tl-input',r.encoded);
   await execute('exec',['-hide_banner','-v','error','-y','-protocol_whitelist','file','-i','/tl-input','-map','0:a:0','-vn','-sn','-dn','-t','1.200000','-c:a','pcm_f32le','-f','wav','/tl-decoded']);
   const bytes=core.FS.readFile('/tl-decoded'),w=TLAudio.openWav(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
   let sq=0;for(let i=0;i<w.frames;i++)for(let c=0;c<w.channels;c++){const v=w.readAt(i,c);if(!Number.isFinite(v))throw Error('Nonfinite round-trip sample.');sq+=v*v;}
   const rms=Math.sqrt(sq/(w.frames*w.channels));if(w.sampleRate!==48000||w.channels!==2||Math.abs(w.frames/w.sampleRate-1)>.15||rms<.05||rms>.4)throw Error('Round-trip shape or signal level outside test tolerance.');
   results.push({profile,status:'PASS',codec:r.actual.codec,rate:w.sampleRate,channels:w.channels,decodedSeconds:w.frames/w.sampleRate,rms});
  }catch(err){results.push({profile,status:'NOT VERIFIED',error:String(err.message||err)});}
  finally{cleanup();}
 }
 return {kind:'browser-codec-roundtrip',runtime:'@ffmpeg/core@0.13.0',fixture:'1 second synthetic stereo at 48 kHz',results,passed:results.filter(r=>r.status==='PASS').length,total:results.length,note:'On-device runtime smoke checks, not professional codec conformance, quality or universal format compatibility.'};
}
self.onmessage=async event=>{
 if(busy)return;busy=true;const m=event.data;
 try{
  if(m.type==='quality'){
   if(!m.clean||!m.estimate||[m.clean,m.estimate,m.mixture].filter(Boolean).reduce((s,f)=>s+f.size,0)>192*1048576)throw Error('Choose a reference and estimate (192 MiB combined limit).');
   const result=TLQuality.compare(await m.clean.arrayBuffer(),await m.estimate.arrayBuffer(),m.mixture?await m.mixture.arrayBuffer():null,{offsetSamples:m.offsetSamples});
   self.postMessage({type:'report',report:{kind:'reference-quality',...result}});return;
  }
  if(!m.consent)throw Error('Explicit permission to load the external codec runtime is required.');
  await init();
  if(m.type==='test'){self.postMessage({type:'report',report:await selfTest()});return;}
  if(m.type==='probe'){
   const f=m.file;if(!f||f.size>TLFormats.MAX_INPUT)throw Error('Choose a file up to 128 MiB.');
   cleanup();core.FS.writeFile('/tl-input',new Uint8Array(await f.arrayBuffer()));
   try{self.postMessage({type:'report',report:{kind:'media-probe',file:TLTools.cleanName(f.name),stream:await probe('/tl-input')}});}finally{cleanup();}
   return;
  }
  if(m.type==='extract'){
   const f=m.file;if(!f||!f.size||f.size>TLFormats.MAX_VIDEO)throw Error('Choose a video up to 4 GB.');
   const {blob,...report}=await extract(f,m.format);
   self.postMessage({type:'done',outputs:[{name:'audio.'+report.ext,blob}],report});return;
  }
  if(m.type!=='convert')throw Error('Unknown codec task.');
  const files=m.files;if(!Array.isArray(files)||!files.length||files.length>8||files.some(f=>!f||f.size>TLFormats.MAX_INPUT)||files.reduce((s,f)=>s+f.size,0)>256*1048576)throw Error('Choose 1–8 local media files, 128 MiB each and 256 MiB total.');
  const outputs=[],results=[];let total=0;
  for(let i=0;i<files.length;i++){
   const f=files[i];
   try{
    status('File '+(i+1)+'/'+files.length+': inspecting '+f.name);
    const r=await convertBytes(new Uint8Array(await f.arrayBuffer()),m.options);
    if(total+r.encoded.byteLength>256*1048576)throw Error('Combined output limit reached (256 MiB).');
    const name=TLFormats.outputName(f.name,r.plan,i),blob=new Blob([r.encoded],{type:r.plan.mime});total+=blob.size;
    outputs.push({name,blob});const {args,...plan}=r.plan;
    results.push({source:TLTools.cleanName(f.name),ok:true,name,input:r.input,actual:r.actual,plan,bytes:blob.size});
   }catch(err){results.push({source:TLTools.cleanName(f.name),ok:false,error:String(err.message||err)});}
  }
  self.postMessage({type:'done',outputs,report:{kind:'media-conversion',runtime:'@ffmpeg/core@0.13.0',successful:outputs.length,total:files.length,files:results,note:'Originals unchanged; metadata stripped; first audio stream only.'}});
 }catch(err){self.postMessage({type:'error',message:String(err.message||err)});}
 finally{cleanup();busy=false;}
};