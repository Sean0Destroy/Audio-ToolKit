/* Model files are checked against the SHA-256 published by their distributor. */
(function(root){
 const models={
  4:{name:'htdemucs_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/main/htdemucs_fp16weights.onnx',sha256:'d05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a',approxMB:166},
  6:{name:'htdemucs_6s_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/main/htdemucs_6s_fp16weights.onnx',sha256:'7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869',approxMB:136},
  // Fine-tuned vocal specialist: only its vocals row is meaningful; the instrumental is mix minus vocals.
  vocals:{name:'htdemucs_ft_vocals_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-ft-vocals-onnx/resolve/main/htdemucs_ft_vocals_fp16weights.onnx',sha256:'0cbe651f535415c9d26a7bb614f7d322dd5a080fa0298f2e50f478030a994dce',approxMB:166,vocalsOnly:true}
 };
 // DeepFilterNet3 speech engine and official model (see deepfilter.js). approxMB is the download size.
 const DF='https://cdn.jsdelivr.net/npm/@workadventure/noise-suppression@0.2.0/dist/assets/deepfilternet/';
 const speech={approxMB:11,engine:{url:DF+'df_bg.wasm',sha256:'8ebf2b217b80fc128505b993c8d7d7d892df5a845ab7a2516fed74b76e7fe708'},model:{url:DF+'DeepFilterNet3_onnx.tar.gz',sha256:'c94d91f70911001c946e0fabb4aa9adc37045f45a03b56008cb0c8244cb63616'}};
 const CACHE='tone-legion-verified-models-v1';
 async function verify(bytes,expected,subtle=globalThis.crypto?.subtle){
  if(!(bytes instanceof ArrayBuffer)||bytes.byteLength>350000000||!subtle)throw Error('Model verification requires a supported secure browser and a valid model.');
  const digest=Array.from(new Uint8Array(await subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(digest!==expected)throw Error('Model SHA-256 mismatch. Use the published model file; no inference was started.');
  return bytes;
 }
 const api={models,speech,CACHE,verify};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLModels=api;
})(typeof globalThis!=='undefined'?globalThis:this);
