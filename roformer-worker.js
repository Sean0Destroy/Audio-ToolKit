/* "Best quality" vocals with Mel-Band RoFormer, on the graphics chip only. No audio leaves the device.
   It has its own ONNX Runtime version, so the Fast path in stem-worker.js is untouched. */
importScripts('analyzer.js','tools.js','stems.js','model-registry.js','mel-roformer-dsp.js');
let stage='prepare',busy=false;
const report=(message,progress=null,max=null,left=null)=>self.postMessage({type:'status',stage,message,progress,max,left,device:'gpu'});
async function getModel(m,useCache){
 let cache=null;const key=new URL('verified-model-cache/'+m.sha256+'.onnx',self.location.href).href;
 if(useCache&&typeof caches!=='undefined')try{cache=await caches.open(TLModels.CACHE);}catch{}
 if(cache){try{const saved=await cache.match(key);if(saved){report('Checking cached model integrity…');try{return await TLModels.verify(await saved.arrayBuffer(),m.sha256,undefined,m.size);}catch{await cache.delete(key);}}}catch{}}
 report('Downloading model (~'+m.approxMB+' MB) from Hugging Face…');
 const r=await fetch(m.url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'follow',cache:'no-store'});
 if(!r.ok)throw Error('Model download failed (HTTP '+r.status+').');
 // The exact size is pinned, so one buffer is filled in place: no second copy of a very large file.
 const bytes=new Uint8Array(m.size),reader=r.body.getReader();let size=0;
 while(true){const {done,value}=await reader.read();if(done)break;if(size+value.byteLength>m.size){await reader.cancel();throw Error('Model download was larger than expected and was not used.');}bytes.set(value,size);size+=value.byteLength;report('Downloading model: '+(size/1e6).toFixed(1)+' MB',size,m.size);}
 if(size!==m.size)throw Error('The model download stopped early. Try again.');
 report('Verifying model SHA-256…');await TLModels.verify(bytes.buffer,m.sha256,undefined,m.size);
 if(cache)try{await cache.put(key,new Response(bytes));}catch{report('Model verified; not enough browser storage to keep it.');}
 return bytes.buffer;
}
async function load(useCache){
 const adapter=await self.navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
 if(!adapter||adapter.isFallbackAdapter||adapter.info?.isFallbackAdapter)throw Error('No usable graphics chip was found.');
 report('Downloading and checking ONNX Runtime Web…');
 const pinned=TLModels.runtime.best,js=await TLModels.verifiedURL(pinned.js,'text/javascript');
 const mjs=await TLModels.verifiedURL(pinned.mjs,'text/javascript'),wasm=await TLModels.verifiedURL(pinned.wasm,'application/wasm');
 importScripts(js);URL.revokeObjectURL(js);
 ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths={mjs,wasm};ort.env.webgpu.adapter=adapter;
 let bytes=await getModel(TLModels.best,useCache);
 report('Initializing verified model on your graphics chip…');
 const session=await ort.InferenceSession.create(new Uint8Array(bytes),{executionProviders:['webgpu']});bytes=null;
 if(!session.inputNames.includes('mix_spec')||!session.outputNames.includes('stems_spec'))throw Error('Incompatible model tensor names.');
 return session;
}
self.onmessage=async event=>{
 const m=event.data;if(m.type!=='run'||busy)return;busy=true;stage='prepare';
 try{
  const {audioFile,mode,useCache}=m,D=TLRoformerDSP;
  if(!['vocals','instrumental','both'].includes(mode))throw Error('This model exports vocals and instrumental only.');
  if(!audioFile||audioFile.size>256*1048576)throw Error('Source WAV exceeds 256 MiB.');
  report('Reading your song…');
  const source=TLStems.sourceLong(await audioFile.arrayBuffer()),frames=source.frames;
  TLStems.estimate(frames,4,mode,'pcm24',384);
  const mix=[new Float32Array(frames),new Float32Array(frames)];
  for(let at=0;at<frames;at+=TLStems.SEGMENT){const count=Math.min(TLStems.SEGMENT,frames-at),chunk=source.chunk(at,count,TLStems.SEGMENT);for(let c=0;c<2;c++)mix[c].set(chunk.subarray(c*TLStems.SEGMENT,c*TLStems.SEGMENT+count),at);}
  stage='model';const session=await load(useCache===true);
  const gpu=await ort.env.webgpu?.device;let lost='',stop=null;
  const fail=reason=>{lost=reason;stop?.(Error(reason));};
  gpu?.lost?.then(()=>fail('The graphics chip was reset.'));gpu?.addEventListener?.('uncapturederror',e=>fail(e.error?.message||'The graphics chip reported an error.'));
  stage='separate';
  let mark=0,spent=0,measured=0;
  const vocals=await D.demix(mix,async(left,right)=>{
   if(lost)throw Error(lost);
   const tensor=new ort.Tensor('float32',D.stft(left,right),[1,4,D.BINS,D.FRAMES]);
   const out=await Promise.race([session.run({mix_spec:tensor}),new Promise((_,reject)=>{stop=reject;})]);stop=null;
   if(lost)throw Error(lost);
   const data=out.stems_spec.data;let sounds=false;for(let i=0;i<data.length;i++){if(!Number.isFinite(data[i]))throw Error('The graphics chip produced invalid numbers.');if(data[i]!==0)sounds=true;}
   if(!sounds&&(left.some(v=>Math.abs(v)>1e-4)||right.some(v=>Math.abs(v)>1e-4)))throw Error('The graphics chip produced silence.');
   const result=D.istft(data);tensor.dispose?.();out.stems_spec.dispose?.();return result;
  },(i,n)=>{
   const at=performance.now();if(mark&&i>1&&at-mark>0){spent+=at-mark;measured++;}mark=at;
   report('Separating on your graphics chip: '+i+' / '+n+' segments complete…',i,n,measured&&i<n?spent/measured*(n-i)/1000:null);
  });
  // PCM24, at the level of the source. The instrumental is the mix minus the vocals.
  const scale=1/(source.inputGain||1),names=mode==='both'?['vocals','instrumental']:[mode];
  const outputs=names.map(name=>{
   const h=TLStems.wavHeader(frames,'pcm24'),data=new Uint8Array(frames*6);let clippedSamples=0,p=0;
   for(let i=0;i<frames;i++)for(let c=0;c<2;c++){const v=(name==='vocals'?vocals[c][i]:mix[c][i]-vocals[c][i])*scale,q=Math.round(v*8388608),k=Math.max(-8388608,Math.min(8388607,q));if(k!==q)clippedSamples++;data[p++]=k;data[p++]=k>>8;data[p++]=k>>16;}
   return {name,blob:new Blob([h.buffer,data],{type:'audio/wav'}),clippedSamples};
  });
  self.postMessage({type:'done',meta:{frames},outputs});
 }catch(err){self.postMessage({type:'error',message:String(err.message||err),stage});}
 finally{busy=false;}
};
