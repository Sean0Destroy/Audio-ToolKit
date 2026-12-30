/* Dedicated worker; no audio is posted to a remote endpoint. */
importScripts('analyzer.js','tools.js','stems.js','model-registry.js','speech.js','deepfilter.js');
let busy=false;
self.onmessage=async e=>{
 if(busy||e.data.type!=='run')return;busy=true;
 const status=(message,progress=null,max=null)=>self.postMessage({type:'status',message,progress,max});
 try{
  const file=e.data.file;if(!file||file.size>256*1048576)throw Error('Select a WAV up to 256 MiB.');
  status('Preparing local 48 kHz audio…');
  const input=TLSpeech.prepare(await file.arrayBuffer());
  const {speech}=TLModels;
  status('Downloading the speech engine (~'+speech.approxMB+' MB) from jsDelivr…');
  const [wasm,model]=await Promise.all([speech.engine,speech.model].map(async f=>{
   const r=await fetch(f.url,{credentials:'omit',referrerPolicy:'no-referrer'});
   if(!r.ok)throw Error('Speech engine download failed: HTTP '+r.status);
   return TLModels.verify(await r.arrayBuffer(),f.sha256);
  }));
  const engine=await TLDeepFilter.load(wasm,new Uint8Array(model));
  const result=TLSpeech.process(input,engine,{onProgress:(i,n)=>status('Cleaning speech: '+Math.floor(100*i/n)+'%',i,n)});
  const {parts,...meta}=result;self.postMessage({type:'done',outputs:[{name:'speech-enhanced.wav',blob:new Blob(parts,{type:'audio/wav'}),outOfRangeSamples:meta.outOfRangeSamples}],meta});
 }catch(err){self.postMessage({type:'error',message:String(err.message||err)});}
 finally{busy=false;}
};
