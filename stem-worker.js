/* Dedicated worker; no audio is posted to a remote endpoint. */
importScripts('analyzer.js','tools.js','stems.js','model-registry.js');
// Any graph optimization aborts ONNX Runtime Web 1.18.0 while it loads the fp16-weight HTDemucs model.
const GRAPH='disabled';
let session=null,sessionKey='',loadedRuntime='',busy=false;
let stage='prepare';// prepare, model or separate: tells the page which step a status belongs to.
const report=(message,progress=null,max=null)=>self.postMessage({type:'status',stage,message,progress,max});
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
 const expected=Number(r.headers.get('content-length'))||0;if(expected>350000000)throw Error('Model download too large.');
 let bytes;
 if(r.body?.getReader){const reader=r.body.getReader(),parts=[];let size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>350000000){await reader.cancel();throw Error('Model download too large.');}parts.push(value);report('Downloading model: '+(size/1e6).toFixed(1)+' MB'+(expected?' / '+(expected/1e6).toFixed(1)+' MB':''),size,expected||null);}bytes=new Uint8Array(size);let pos=0;for(const p of parts){bytes.set(p,pos);pos+=p.length;}bytes=bytes.buffer;}
 else bytes=await r.arrayBuffer();
 report('Verifying model SHA-256…');await TLModels.verify(bytes,m.sha256);
 if(cache)try{await cache.put(key,new Response(bytes));}catch{report('Model verified; cache quota unavailable.');}
 return bytes;
}
async function setup(id,file,useCache,provider){
 const key=id+':'+provider;
 if(session&&sessionKey===key&&!file){report('Reusing verified loaded model…');return;}
 await release();
 const desired=provider==='gpu'&&self.navigator.gpu?'gpu':'cpu';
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
 let bytes=await getModel(id,file,useCache);
 report('Initializing verified model ('+(desired==='gpu'?'experimental GPU + WASM fallback':'WASM CPU')+')…');
 try{session=await ort.InferenceSession.create(new Uint8Array(bytes),{executionProviders:desired==='gpu'?['webgpu','wasm']:['wasm'],graphOptimizationLevel:GRAPH});}
 catch(e){if(desired!=='gpu')throw e;report('GPU initialization failed; retrying WASM…');session=await ort.InferenceSession.create(new Uint8Array(bytes),{executionProviders:['wasm'],graphOptimizationLevel:GRAPH});}
 bytes=null;
 if(!session.inputNames.includes('mix')||!session.outputNames.includes('stems')){await release();throw Error('Incompatible model tensor names.');}
 sessionKey=key;
}
self.onmessage=async event=>{
 if(busy)return;const m=event.data;
 if(m.type==='release'){await release();self.postMessage({type:'released'});return;}
 if(m.type!=='run')return;busy=true;stage='prepare';
 try{
  const {audioFile,modelFile,mode,format,budgetMiB,useCache,provider}=m,id=m.model||m.rows,vocalsOnly=TLModels.models[id]?.vocalsOnly===true,rows=vocalsOnly?4:m.rows;
  if(vocalsOnly&&!['vocals','instrumental','both'].includes(mode))throw Error('The vocal specialist exports vocals and instrumental only.');
  if(!audioFile||audioFile.size>256*1048576)throw Error('Source WAV exceeds 256 MiB.');
  report('Inspecting local WAV and estimating output memory…');
  const source=TLStems.sourceLong(await audioFile.arrayBuffer()),plan=TLStems.estimate(source.frames,rows,mode,format,budgetMiB);
  report('Planned output '+(plan.bytes/1048576).toFixed(1)+' MiB; model memory is additional.');
  stage='model';await setup(id,modelFile,useCache,provider);stage='separate';
  const result=await TLStems.streamSeparate(source,rows,async(chunk,dims)=>{
   const tensor=new ort.Tensor('float32',chunk,dims);let out;
   try{out=await session.run({mix:tensor});if(!out.stems)throw Error('Missing model output.');return {data:new Float32Array(out.stems.data),dims:Array.from(out.stems.dims)};}
   finally{if(typeof tensor.dispose==='function')tensor.dispose();if(out)for(const t of Object.values(out))if(typeof t.dispose==='function')t.dispose();}
  },{mode,format,budgetMiB,vocalsOnly,onProgress:(i,n)=>report('Separating locally: '+i+' / '+n+' segments complete…',i,n)});
  const outputs=result.outputs.map(({parts,...meta})=>({...meta,blob:new Blob(parts,{type:'audio/wav'})}));
  const {outputs:discard,...meta}=result;
  self.postMessage({type:'done',meta,outputs});
 }catch(err){if(stage!=='prepare')await release();self.postMessage({type:'error',message:String(err.message||err)});}
 finally{busy=false;}
};
