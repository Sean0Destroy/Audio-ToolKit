/* Own loader for the DeepFilterNet3 engine: the libDF WebAssembly build and model
   shipped in @workadventure/noise-suppression 0.2.0 (MIT; DeepFilterNet itself is
   MIT OR Apache-2.0). Both files are pinned and hash-checked, none of the package's
   JavaScript runs, and the four imports below are all the engine can reach. */
(function(root){
 async function load(bytes,model){
  let wasm;
  const u8=(p,n)=>new Uint8Array(wasm.memory.buffer,p>>>0,n>>>0),f32=(p,n)=>new Float32Array(wasm.memory.buffer,p>>>0,n>>>0);
  const {instance}=await WebAssembly.instantiate(bytes,{'./df_bg.js':{
   __wbg_new_from_slice_b6858b485924da4e:(p,n)=>new Float32Array(f32(p,n)),
   __wbg_getRandomValues_cc7f052a444bb2ce:(p,n)=>{crypto.getRandomValues(u8(p,n));},
   __wbg___wbindgen_throw_6b64449b9b9ed33c:(p,n)=>{throw Error('Speech engine error: '+new TextDecoder().decode(u8(p,n).slice()));},
   __wbindgen_init_externref_table:()=>{const t=wasm.__wbindgen_externrefs,o=t.grow(4);t.set(0,undefined);[undefined,null,true,false].forEach((v,i)=>t.set(o+i,v));}
  }});
  wasm=instance.exports;wasm.__wbindgen_start();
  const copy=data=>{const p=wasm.__wbindgen_malloc_command_export(data.length,1)>>>0;u8(p,data.length).set(data);return p;};
  return {create(){
   // 100 dB attenuation limit: the model's full noise removal (the upstream default).
   const state=wasm.df_create(copy(model),model.length,100)>>>0,frameLength=wasm.df_get_frame_length(state)>>>0;
   return {frameLength,
    process(frame){const p=wasm.__wbindgen_malloc_command_export(frame.length*4,4)>>>0;f32(p,frame.length).set(frame);return wasm.df_process_frame(state,p,frame.length);},
    // This build exports no free: the caller's worker is discarded after one job.
    destroy(){}};
  }};
 }
 const api={load};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLDeepFilter=api;
})(typeof globalThis!=='undefined'?globalThis:this);
