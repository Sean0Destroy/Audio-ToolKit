importScripts('analyzer.js','tools.js','stems.js','speech.js');
const ROOT='https://cdn.jsdelivr.net/npm/@sapphi-red/gtcrn-wasm@0.0.3/dist/';
let busy=false;
self.onmessage=async e=>{
 if(busy||e.data.type!=='run')return;busy=true;let processor;
 const status=(message,progress=null,max=null)=>self.postMessage({type:'status',message,progress,max});
 try{
  const file=e.data.file;if(!file||file.size>256*1048576)throw Error('Select a WAV up to 256 MiB.');
  status('Preparing local mono speech at 16 kHz…');
  const input=TLSpeech.prepare(await file.arrayBuffer());
  status('Loading pinned GTCRN WASM runtime from jsDelivr…');
  const mod=await import(ROOT+'index.js'),r=await fetch(ROOT+'gtcrn.wasm',{credentials:'omit',referrerPolicy:'no-referrer'});
  if(!r.ok)throw Error('WASM download failed: HTTP '+r.status);
  const wasmBinary=await r.arrayBuffer();if(wasmBinary.byteLength>32*1048576)throw Error('Unexpected speech runtime size.');
  const runtime=await mod.loadGtcrnModule({wasmBinary});processor=new mod.GtcrnProcessor(runtime);
  const result=TLSpeech.process(input,processor,{onProgress:(i,n)=>status('Speech denoise: '+i+' / '+n+' frames',i,n)});
  const {buffer,...meta}=result;self.postMessage({type:'done',outputs:[{name:'speech-enhanced.wav',blob:new Blob([buffer],{type:'audio/wav'})}],meta});
 }catch(err){self.postMessage({type:'error',message:String(err.message||err)});}
 finally{if(processor)processor.destroy();busy=false;}
};
