/* Model files are checked against the SHA-256 published by their distributor. */
(function(root){
 const models={
  4:{name:'htdemucs_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/d54ed9eb60e258ea82131c6ee14578628816456a/htdemucs_fp16weights.onnx',sha256:'d05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a',size:165612636,approxMB:166},
  6:{name:'htdemucs_6s_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/49df9b6989cf2150840ea65b0bef77a2e471b678/htdemucs_6s_fp16weights.onnx',sha256:'7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869',size:136428532,approxMB:136},
  // Fine-tuned vocal specialist: only its vocals row is meaningful; the instrumental is mix minus vocals.
  vocals:{name:'htdemucs_ft_vocals_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-ft-vocals-onnx/resolve/2ef0d757d3e226d0da85fb8c71514f464fcabdd0/htdemucs_ft_vocals_fp16weights.onnx',sha256:'0cbe651f535415c9d26a7bb614f7d322dd5a080fa0298f2e50f478030a994dce',size:165612636,approxMB:166,vocalsOnly:true},
  // "Best quality" instruments: one fine-tuned model per part (HTDemucs FT, MIT). Its vocals model is `vocals` above.
  'drums-ft':{name:'htdemucs_ft_drums_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-ft-onnx/resolve/8616370ed541bc183dbe15fb0d54d5f49918f47e/htdemucs_ft_drums_fp16weights.onnx',sha256:'047764dff888cfb87da917013377d4ec7a134f7419cbe486d9c339aa17975ddd',size:165612636,approxMB:166},
  'bass-ft':{name:'htdemucs_ft_bass_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-ft-onnx/resolve/8616370ed541bc183dbe15fb0d54d5f49918f47e/htdemucs_ft_bass_fp16weights.onnx',sha256:'b533037176b14b2df31c92a5d5b3d5660d0811b9b360d3db761964768b079961',size:165612636,approxMB:166},
  'other-ft':{name:'htdemucs_ft_other_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-ft-onnx/resolve/8616370ed541bc183dbe15fb0d54d5f49918f47e/htdemucs_ft_other_fp16weights.onnx',sha256:'b739171a7057b3107bb0711c6222d4a619b41b13a8f04026431d30f32ad2bd71',size:165612636,approxMB:166}
 };
 // DeepFilterNet3 speech engine and official model (see deepfilter.js). approxMB is the download size.
 const DF='https://cdn.jsdelivr.net/npm/@workadventure/noise-suppression@0.2.0/dist/assets/deepfilternet/';
 const speech={approxMB:11,engine:{url:DF+'df_bg.wasm',max:14643565,sha256:'8ebf2b217b80fc128505b993c8d7d7d892df5a845ab7a2516fed74b76e7fe708'},model:{url:DF+'DeepFilterNet3_onnx.tar.gz',max:7983136,sha256:'c94d91f70911001c946e0fabb4aa9adc37045f45a03b56008cb0c8244cb63616'}};
 // Outside engines, pinned by exact size and SHA-256. Workers run only bytes that match.
 const ORT='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/',FF='https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.13.0/dist/umd/';
 const pin=(url,max,sha256)=>({url,max,sha256});
 const ORT130='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.30.0/dist/';
 const runtime={
  ort:{
   cpu:{js:pin(ORT+'ort.min.js',540716,'74945866728300a05746a37387ac48863a8be5cdc3760304b47d0136d7d0dc5b'),wasm:pin(ORT+'ort-wasm-simd.wasm',10595041,'f533b5f21790563d7556c611c3835ac65848ee326da2689aac54ed7d9cc8c6a4')},
   gpu:{js:pin(ORT+'ort.webgpu.min.js',724346,'931a1a4de2d06352685e025013c2cfc8254fd9755fba280a1de3ed748cf9bece'),wasm:pin(ORT+'ort-wasm-simd.jsep.wasm',18402372,'b7b662a49e0a298dabf88cf7db67eeb0ffa0894d9f72bd246455e5107aa659b6')}
  },
  // Only roformer-worker.js loads this newer version; the Fast path stays on 1.18.0.
  best:{js:pin(ORT130+'ort.webgpu.min.js',66417,'7d65dad7eb4564ad98db9924a259af2e2c68ebfbdbf254fa5d728f1c5736e07a'),mjs:pin(ORT130+'ort-wasm-simd-threaded.asyncify.mjs',53057,'3d1c85995364bb643302fc6fd877a0c3ba5ae72401815e0f24828a53d9191e28'),wasm:pin(ORT130+'ort-wasm-simd-threaded.asyncify.wasm',26781914,'39f9f0894d478800487ed9f7dbe92618498db320cf55c8e3d89adff8dce658da')},
  ffmpeg:{js:pin(FF+'ffmpeg-core.js',114283,'620c14438d1c05ca7dab489417b64fb272218b985921e5ab8b0a725d94117505'),wasm:pin(FF+'ffmpeg-core.wasm',34716119,'835a6df221f059011db44c2d3a77bdfc3028518e505e9deb05c380ccc6fd5996')}
 };
 // "Best quality" vocals: Mel-Band RoFormer by Kimberley Jensen (MIT), ONNX export by audiojs (MIT). See mel-roformer-dsp.js.
 const best={name:'mel-roformer.fp16.onnx',url:'https://huggingface.co/audiojs/mel-roformer/resolve/c1aba02c00a0bee852d6754fe6ede8164f90a4b3/mel-roformer.fp16.onnx',sha256:'adcbbb826f12453fbb86652b503242d565a9c81cdef1bca2fe0e54752eba91ef',size:464050097,approxMB:464};
 // Speech cleanup, newer model: DPDFNet-8 48 kHz by Ceva-IP (Apache-2.0). See dpdfnet-dsp.js.
 const speechBest={url:'https://huggingface.co/Ceva-IP/DPDFNet/resolve/dd6818d00f50c836fed43a6243ebe49116de5964/onnx/dpdfnet8_48khz_hr.onnx',sha256:'7b3afbb260a08fe9af3d16e3bda992971be1e7e951d1dee7c2d235f5c43f5631',size:14857107,approxMB:15};
 // Voice restoration: VoiceFixer mode 0 by Haohe Liu (weights CC BY 4.0, doi:10.5281/zenodo.5600188; code MIT),
 // ONNX export by stellars. See restore-worker.js.
 const VF='https://huggingface.co/stellars/voicefixer-onnx/resolve/f4418fa90b1228e9173fd874f3b0eb386dcd3b38/';
 const restore={analysis:{url:VF+'analysis.onnx',sha256:'6b88a3fd7741355d22d81191f1baed9c7d640a393c72446bc11fe0ce496d8e55',size:282233071,approxMB:282},vocoder:{url:VF+'vocoder.onnx',sha256:'30f47b18cd072da2eda74759f957577be72134f8aa8a9f2d7b5c3b8dbe9d68b0',size:132724845,approxMB:133}};
 const CACHE='tone-legion-verified-models-v1';
 async function verify(bytes,expected,subtle=globalThis.crypto?.subtle,max=350000000){
  if(!(bytes instanceof ArrayBuffer)||bytes.byteLength>max||!subtle)throw Error('Model verification requires a supported secure browser and a valid model.');
  const digest=Array.from(new Uint8Array(await subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(digest!==expected)throw Error('Model SHA-256 mismatch. Use the published model file; no inference was started.');
  return bytes;
 }
 // Downloads one pinned file, stopping as soon as it is larger than expected.
 async function fetchVerified({url,max,sha256},{fetcher=globalThis.fetch,subtle}={}){
  const r=await fetcher(url,{credentials:'omit',referrerPolicy:'no-referrer'});
  if(!r.ok)throw Error('A download did not finish (HTTP '+r.status+'). Try again.');
  const tooLarge=()=>Error('A download was larger than expected and was not used.');
  let data;
  if(r.body?.getReader){
   const reader=r.body.getReader(),parts=[];let size=0;
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw tooLarge();}parts.push(value);}
   const all=new Uint8Array(size);let at=0;for(const p of parts){all.set(p,at);at+=p.byteLength;}data=all.buffer;
  }else data=await r.arrayBuffer();
  if(data.byteLength>max)throw tooLarge();
  try{return await verify(data,sha256,subtle);}catch{throw Error('A downloaded file failed its SHA-256 check and was not used. Try again.');}
 }
 // A large model of exactly known size: filled into one buffer, checked, and only then kept in the browser cache.
 async function large(m,{useCache=false,report=()=>{}}={}){
  let cache=null,key='';
  if(useCache&&typeof caches!=='undefined')try{key=new URL('verified-model-cache/'+m.sha256+'.onnx',globalThis.location.href).href;cache=await caches.open(CACHE);}catch{}
  if(cache){try{const saved=await cache.match(key);if(saved){report('Checking cached model integrity…');try{return await verify(await saved.arrayBuffer(),m.sha256,undefined,m.size);}catch{await cache.delete(key);}}}catch{}}
  report('Downloading model (~'+m.approxMB+' MB) from Hugging Face…');
  const r=await fetch(m.url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'follow',cache:'no-store'});
  if(!r.ok)throw Error('Model download failed (HTTP '+r.status+').');
  if(!r.body)throw Error('The model download arrived empty. Try again.');
  const bytes=new Uint8Array(m.size),reader=r.body.getReader();let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;if(size+value.byteLength>m.size){await reader.cancel();throw Error('Model download was larger than expected and was not used.');}bytes.set(value,size);size+=value.byteLength;report('Downloading model: '+(size/1e6).toFixed(1)+' MB',size,m.size);}
  if(size!==m.size)throw Error('The model download stopped early. Try again.');
  report('Verifying model SHA-256…');await verify(bytes.buffer,m.sha256,undefined,m.size);
  if(cache)try{await cache.put(key,new Response(bytes));}catch{report('Model verified; not enough browser storage to keep it.');}
  return bytes.buffer;
 }
 const verifiedURL=async(file,type,options)=>URL.createObjectURL(new Blob([await fetchVerified(file,options)],{type}));
 const api={models,best,speechBest,restore,large,speech,runtime,CACHE,verify,fetchVerified,verifiedURL};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLModels=api;
})(typeof globalThis!=='undefined'?globalThis:this);
