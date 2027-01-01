/* Dedicated worker; no audio is posted to a remote endpoint. */
importScripts('analyzer.js','tools.js','stems.js','model-registry.js');
// Any graph optimization aborts ONNX Runtime Web 1.18.0 while it loads the fp16-weight HTDemucs model.
const GRAPH='disabled';
let session=null,sessionKey='',loadedRuntime='',busy=false;
// '' until chosen, then 'gpu' or 'cpu'. `gpuFault` remembers a lost or failing graphics chip.
let device='',gpuFault='',stopOnFault=null,watched=null;
let stage='prepare';// prepare, model or separate: tells the page which step a status belongs to.
const report=(message,progress=null,max=null)=>self.postMessage({type:'status',stage,message,progress,max});
// Which device is in use, and the seconds left once that has been measured.
const engine=(left=null)=>self.postMessage({type:'engine',device,left});
const now=()=>self.performance?self.performance.now():Date.now();
const processor=()=>device==='gpu'?'graphics chip':'processor';
// A real graphics adapter, or null. A software stand-in is slower than the processor path, so "auto" skips it.
async function findAdapter(allowSoftware){
 try{
  const a=await self.navigator.gpu?.requestAdapter({powerPreference:'high-performance'});if(!a)return null;
  const info=a.info||{};
  if(!allowSoftware&&(a.isFallbackAdapter||info.isFallbackAdapter||/swiftshader|llvmpipe|software|basic render/i.test([info.vendor,info.architecture,info.device,info.description].join(' '))))return null;
  return a;
 }catch{return null;}
}
function fault(reason){gpuFault=reason;if(stopOnFault)stopOnFault(Error(reason));}
// A lost chip or a rejected command does not always make session.run throw, so listen for both.
async function watchDevice(){
 const d=await ort.env.webgpu?.device;if(!d)throw Error('The graphics chip did not start.');if(d===watched)return;watched=d;
 d.lost?.then(()=>fault('The graphics chip was reset.'));
 d.addEventListener?.('uncapturederror',e=>fault(e.error?.message||'The graphics chip reported an error.'));
}
// Output from the graphics chip must be finite, and must not be pure silence for audible input.
function checkOutput(input,data,dims,vocalsOnly){
 // Four rows of two channels: vocals are the last.
 const n=data.length/8,used=vocalsOnly?data.subarray(6*n,8*n):data;
 let heard=false,sounds=false;
 for(let i=0;i<input.length;i++)if(Math.abs(input[i])>1e-4){heard=true;break;}
 for(let i=0;i<used.length;i++){if(!Number.isFinite(used[i]))throw Error('The graphics chip produced invalid numbers.');if(used[i]!==0)sounds=true;}
 if(heard&&!sounds)throw Error('The graphics chip produced silence.');
 TLStems.refuseAbsurd([input],[data]);
}
async function release(){if(session){try{await session.release();}catch{}session=null;sessionKey='';}}
async function getModel(id,file,useCache){
 const m=TLModels.models[id];if(!m)throw Error('Unsupported model.');
 let cache=null,key=new URL('verified-model-cache/'+m.sha256+'.onnx',self.location.href).href;
 if(useCache&&typeof caches!=='undefined')try{cache=await caches.open(TLModels.CACHE);}catch{}
 if(file){if(file.size>350000000||file.size<1000000)throw Error('Unexpected model file size.');report('Verifying selected model SHA-256…');const bytes=await TLModels.verify(await file.arrayBuffer(),m.sha256);if(cache)try{await cache.put(key,new Response(bytes));}catch{report('Model verified; browser cache unavailable.');}return bytes;}
 if(cache){try{const saved=await cache.match(key);if(saved){report('Checking cached model integrity…');try{return await TLModels.verify(await saved.arrayBuffer(),m.sha256);}catch{await cache.delete(key);}}}catch{}}
 report('Downloading model (~'+m.approxMB+' MB) from Hugging Face…');
 const r=await fetch(m.url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'follow',cache:'no-store'});
 if(!r.ok)throw Error('Model download failed (HTTP '+r.status+'). Use the local model file option.');
 const expected=Number(r.headers.get('content-length'))||0;if(expected>m.size)throw Error('Model download too large.');
 let bytes;
 if(r.body?.getReader){const reader=r.body.getReader(),parts=[];let size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>m.size){await reader.cancel();throw Error('Model download too large.');}parts.push(value);report('Downloading model: '+(size/1e6).toFixed(1)+' MB'+(expected?' / '+(expected/1e6).toFixed(1)+' MB':''),size,expected||null);}bytes=new Uint8Array(size);let pos=0;for(const p of parts){bytes.set(p,pos);pos+=p.length;}bytes=bytes.buffer;}
 else bytes=await r.arrayBuffer();
 report('Verifying model SHA-256…');await TLModels.verify(bytes,m.sha256,undefined,m.size);
 if(cache)try{await cache.put(key,new Response(bytes));}catch{report('Model verified; cache quota unavailable.');}
 return bytes;
}
async function setup(id,file,useCache,provider){
 let adapter=null;
 if(provider==='cpu')device='cpu';
 else if(loadedRuntime)device=loadedRuntime;
 else{adapter=await findAdapter(provider==='gpu');device=adapter?'gpu':'cpu';if(!adapter)report('No usable graphics chip was found, so this is using your processor.');}
 engine();
 const desired=device,key=id+':'+desired;
 if(session&&sessionKey===key&&!file){report('Reusing verified loaded model…');return;}
 await release();
 if(loadedRuntime&&loadedRuntime!==desired)throw Error('Runtime changed; release/restart the worker and retry.');
 if(!loadedRuntime){
  report('Downloading and checking ONNX Runtime Web…');
  const pinned=TLModels.runtime.ort[desired];
  const js=await TLModels.verifiedURL(pinned.js,'text/javascript'),wasm=await TLModels.verifiedURL(pinned.wasm,'application/wasm');
  importScripts(js);URL.revokeObjectURL(js);
  // One thread only: the threaded build would fetch files that are not pinned here.
  ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths={'ort-wasm-simd.wasm':wasm};
  loadedRuntime=desired;
 }
 // ONNX Runtime 1.18.0 calls adapter.requestAdapterInfo(), which current browsers replaced with adapter.info.
 if(adapter){if(typeof adapter.requestAdapterInfo!=='function')adapter.requestAdapterInfo=async()=>adapter.info||{};ort.env.webgpu.adapter=adapter;}
 let bytes;
 // A model that cannot be downloaded or verified is not the graphics chip's fault.
 try{bytes=await getModel(id,file,useCache);}catch(e){e.model=true;throw e;}
 // Kept by the page while the graphics chip runs, so a fallback does not download it again.
 if(desired==='gpu')self.postMessage({type:'model',id,blob:new Blob([bytes])});
 report('Initializing verified model on your '+processor()+'…');
 // 'wasm' is listed too because a few of the model's steps have no WebGPU form. watchDevice() then makes sure the
 // graphics chip really started, so a chip that cannot is not silently replaced by the processor.
 session=await ort.InferenceSession.create(new Uint8Array(bytes),{executionProviders:desired==='gpu'?['webgpu','wasm']:['wasm'],graphOptimizationLevel:GRAPH});
 bytes=null;
 if(desired==='gpu')await watchDevice();
 if(!session.inputNames.includes('mix')||!session.outputNames.includes('stems')){await release();throw Error('Incompatible model tensor names.');}
 sessionKey=key;
}
self.onmessage=async event=>{
 if(busy)return;const m=event.data;
 if(m.type==='release'){await release();self.postMessage({type:'released'});return;}
 if(m.type!=='run')return;busy=true;stage='prepare';
 try{
  const {audioFile,modelFile,mode,format,budgetMiB,useCache,provider,fast}=m,id=m.model||m.rows,vocalsOnly=TLModels.models[id]?.vocalsOnly===true,rows=vocalsOnly||id==='ft4'?4:m.rows;
  // 'ft4' runs one fine-tuned model per part, one after the other, so only one is in memory at a time.
  const bag=id==='ft4'?['drums','bass','other','vocals']:null;
  if(bag&&(mode!=='stems'||modelFile))throw Error('The fine-tuned set exports its four parts only.');
  if(vocalsOnly&&!['vocals','instrumental','both'].includes(mode))throw Error('The vocal specialist exports vocals and instrumental only.');
  if(!audioFile||audioFile.size>256*1048576)throw Error('Source WAV exceeds 256 MiB.');
  report('Inspecting local WAV and estimating output memory…');
  const source=TLStems.sourceLong(await audioFile.arrayBuffer()),plan=TLStems.estimate(source.frames,rows,mode,format,budgetMiB);
  report('Planned output '+(plan.bytes/1048576).toFixed(1)+' MiB; model memory is additional.');
  // Time left comes from measured segments. The first one of each model includes warm-up, so it is not counted.
  let mark=0,finished=0,spent=0,measured=0,part=0;
  const passes=bag?bag.length:1;
  const onProgress=(i,n)=>{
   const at=now();
   if(i>finished){if(i>1){spent+=at-mark;measured++;}finished=i;}
   mark=at;
   const done=part*n+i,total=passes*n,left=measured&&done<total?spent/measured*(total-done)/1000:null;
   engine(left);
   report('Separating on your '+processor()+': '+done+' / '+total+' segments complete…',done,total);
  };
  const infer=async(chunk,dims)=>{
   if(gpuFault&&device==='gpu')throw Error(gpuFault);
   const tensor=new ort.Tensor('float32',chunk,dims);let out,lost=false;
   try{
    const running=session.run({mix:tensor});
    out=await(device==='gpu'?Promise.race([running,new Promise((_,reject)=>{stopOnFault=e=>{lost=true;reject(e);};})]):running);
    if(!out.stems)throw Error('Missing model output.');
    const data=new Float32Array(out.stems.data),shape=Array.from(out.stems.dims);
    if(device==='gpu'){if(gpuFault)throw Error(gpuFault);checkOutput(chunk,data,shape,vocalsOnly);}
    return {data,dims:shape};
   }
   finally{stopOnFault=null;if(!lost&&typeof tensor.dispose==='function')tensor.dispose();if(out)for(const t of Object.values(out))if(typeof t.dispose==='function')t.dispose();}
  };
  const runs=[];
  for(const name of bag||[null]){
   stage='model';await setup(bag?(name==='vocals'?name:name+'-ft'):id,modelFile,useCache,provider);stage='separate';
   finished=0;
   runs.push(await TLStems.streamSeparate(source,rows,infer,{mode:name||mode,format,budgetMiB,vocalsOnly:bag?false:vocalsOnly,overlap:fast===true?TLStems.FAST_OVERLAP:undefined,onProgress}));
   part++;
  }
  const result={...runs[0],outputs:runs.flatMap(r=>r.outputs)};
  const loweredDb=TLStems.fitFullScale(result.outputs,format);
  const outputs=result.outputs.map(({parts,rail,...meta})=>({...meta,blob:new Blob(parts,{type:'audio/wav'})}));
  const {outputs:discard,...meta}=result;
  self.postMessage({type:'done',meta:{...meta,loweredDb},outputs});
 }catch(err){
  // On the graphics chip, the page replaces this worker and runs the job again on the processor.
  // Nothing is released first: releasing a broken chip session can hang.
  if(device==='gpu'&&stage!=='prepare'&&!err.model)self.postMessage({type:'gpu-failed',message:String(err.message||err)});
  else{if(stage!=='prepare')await release();self.postMessage({type:'error',message:String(err.message||err)});}
 }
 finally{busy=false;}
};
