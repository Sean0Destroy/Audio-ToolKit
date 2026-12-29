/* Model files are checked against the SHA-256 published by their distributor. */
(function(root){
 const models={
  4:{name:'htdemucs_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/main/htdemucs_fp16weights.onnx',sha256:'d05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a',approxMB:166},
  6:{name:'htdemucs_6s_fp16weights.onnx',url:'https://huggingface.co/StemSplitio/htdemucs-6s-onnx/resolve/main/htdemucs_6s_fp16weights.onnx',sha256:'7ce55792e2231c93fbf92de95f5fd5b3a5e6c89f7db690dfd693e8f1dce56869',approxMB:136}
 };
 const CACHE='tone-legion-verified-models-v1';
 async function verify(bytes,expected,subtle=globalThis.crypto?.subtle){
  if(!(bytes instanceof ArrayBuffer)||bytes.byteLength>350000000||!subtle)throw Error('Model verification requires a supported secure browser and a valid model.');
  const digest=Array.from(new Uint8Array(await subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(digest!==expected)throw Error('Model SHA-256 mismatch. Use the published model file; no inference was started.');
  return bytes;
 }
 const api={models,CACHE,verify};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLModels=api;
})(typeof globalThis!=='undefined'?globalThis:this);
