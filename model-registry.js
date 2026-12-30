/* Model files are checked against the SHA-256 published by their distributor. */
(function(root){
 const models={
  4:{name:'htdemucs_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/d54ed9eb60e258ea82131c6ee14578628816456a/htdemucs_fp16weights.onnx',sha256:'d05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a',approxMB:166},
  6:{name:'htdemucs_6s_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/49df9b6989cf2150840ea65b0bef77a2e471b678/htdemucs_6s_fp16weights.onnx',sha256:'7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869',approxMB:136},
  // Fine-tuned vocal specialist: only its vocals row is meaningful; the instrumental is mix minus vocals.
  vocals:{name:'htdemucs_ft_vocals_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-ft-vocals-onnx/resolve/2ef0d757d3e226d0da85fb8c71514f464fcabdd0/htdemucs_ft_vocals_fp16weights.onnx',sha256:'0cbe651f535415c9d26a7bb614f7d322dd5a080fa0298f2e50f478030a994dce',approxMB:166,vocalsOnly:true}
 };
 // DeepFilterNet3 speech engine and official model (see deepfilter.js). approxMB is the download size.
 const DF='https://cdn.jsdelivr.net/npm/@workadventure/noise-suppression@0.2.0/dist/assets/deepfilternet/';
 const speech={approxMB:11,engine:{url:DF+'df_bg.wasm',max:25000000,sha256:'8ebf2b217b80fc128505b993c8d7d7d892df5a845ab7a2516fed74b76e7fe708'},model:{url:DF+'DeepFilterNet3_onnx.tar.gz',max:25000000,sha256:'c94d91f70911001c946e0fabb4aa9adc37045f45a03b56008cb0c8244cb63616'}};
 // Outside engines, pinned by exact size and SHA-256. Workers run only bytes that match.
 const ORT='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/',FF='https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.13.0/dist/umd/';
 const pin=(url,max,sha256)=>({url,max,sha256});
 const runtime={
  ort:{
   cpu:{js:pin(ORT+'ort.min.js',540716,'74945866728300a05746a37387ac48863a8be5cdc3760304b47d0136d7d0dc5b'),wasm:pin(ORT+'ort-wasm-simd.wasm',10595041,'f533b5f21790563d7556c611c3835ac65848ee326da2689aac54ed7d9cc8c6a4')},
   gpu:{js:pin(ORT+'ort.webgpu.min.js',724346,'931a1a4de2d06352685e025013c2cfc8254fd9755fba280a1de3ed748cf9bece'),wasm:pin(ORT+'ort-wasm-simd.jsep.wasm',18402372,'b7b662a49e0a298dabf88cf7db67eeb0ffa0894d9f72bd246455e5107aa659b6')}
  },
  ffmpeg:{js:pin(FF+'ffmpeg-core.js',114283,'620c14438d1c05ca7dab489417b64fb272218b985921e5ab8b0a725d94117505'),wasm:pin(FF+'ffmpeg-core.wasm',34716119,'835a6df221f059011db44c2d3a77bdfc3028518e505e9deb05c380ccc6fd5996')}
 };
 const CACHE='tone-legion-verified-models-v1';
 async function verify(bytes,expected,subtle=globalThis.crypto?.subtle){
  if(!(bytes instanceof ArrayBuffer)||bytes.byteLength>350000000||!subtle)throw Error('Model verification requires a supported secure browser and a valid model.');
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
 const verifiedURL=async(file,type,options)=>URL.createObjectURL(new Blob([await fetchVerified(file,options)],{type}));
 const api={models,speech,runtime,CACHE,verify,fetchVerified,verifiedURL};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLModels=api;
})(typeof globalThis!=='undefined'?globalThis:this);
