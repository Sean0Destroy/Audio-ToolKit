/* Speech cleanup with DPDFNet-8 at 48 kHz, on the processor. No audio leaves the device. */
importScripts('analyzer.js','tools.js','stems.js','model-registry.js','dpdfnet-dsp.js','editor.js');
let busy=false;
const report=(message,progress=null,max=null,left=null)=>self.postMessage({type:'status',message,progress,max,left});
async function getModel(m){
 report('Downloading the speech model (~'+m.approxMB+' MB) from Hugging Face…');
 return TLModels.fetchVerified({url:m.url,max:m.size,sha256:m.sha256});
}
self.onmessage=async event=>{
 const m=event.data;if(m.type!=='run'||busy)return;busy=true;
 try{
  const D=TLDpdfDSP;if(!m.file||m.file.size>256*1048576)throw Error('Source WAV exceeds 256 MiB.');
  report('Reading your recording…');
  const wav=TLAudio.openWav(await m.file.arrayBuffer(),256*1048576),rate=wav.sampleRate,frames=wav.frames;
  if(rate<8000||rate>192000||frames/rate>600)throw Error('Speech cleanup supports recordings up to 10 minutes.');
  if(wav.channels>2)throw Error('Speech cleanup supports mono or stereo.');
  const input=Array.from({length:wav.channels},(_,c)=>Float32Array.from({length:frames},(_,i)=>{const v=wav.readAt(i,c);if(!Number.isFinite(v))throw Error('Nonfinite audio sample.');return v;}));
  // The stem resampler takes rates up to 96 kHz.
  if(rate>96000)throw Error('Speech cleanup supports sample rates up to 96 kHz.');
  report('Downloading and checking ONNX Runtime Web…');
  const pinned=TLModels.runtime.ort.cpu,js=await TLModels.verifiedURL(pinned.js,'text/javascript'),wasm=await TLModels.verifiedURL(pinned.wasm,'application/wasm');
  importScripts(js);URL.revokeObjectURL(js);ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths={'ort-wasm-simd.wasm':wasm};
  const bytes=await getModel(TLModels.speechBest),start=D.initialState(D.metadata(bytes));
  report('Starting the speech model…');
  const session=await ort.InferenceSession.create(new Uint8Array(bytes),{executionProviders:['wasm']});
  const [specIn,stateIn]=session.inputNames,[specOut,stateOut]=session.outputNames;
  // The model hears one channel at a time. Identical channels are done once.
  const same=input.length===2&&input[0].every((v,i)=>v===input[1][i]),work=same?[input[0]]:input;
  const began=performance.now(),cleaned=[];
  for(let c=0;c<work.length;c++){
   let state=new ort.Tensor('float32',start.slice(),[start.length]);
   const x=TLStems.resample(work[c],rate,48000);
   // Freed at once: a long recording has over a hundred thousand frames. The finally blocks cover a run that fails.
   // One buffer takes each frame's samples before they are freed: the runtime may reuse that memory. The caller reads
   // it before asking for the next frame.
   const clean=new Float32Array(2*D.BINS);let y;
   try{y=await D.enhance(x,async frame=>{
    const input=new ort.Tensor('float32',frame,[1,1,D.BINS,2]);let out;
    try{out=await session.run({[specIn]:input,[stateIn]:state});}finally{input.dispose?.();}
    state.dispose?.();state=out[stateOut];
    const made=out[specOut].data,result=made.length===clean.length?(clean.set(made),clean):made.slice();
    out[specOut].dispose?.();return result;
   },(i,n)=>{if(i%100&&i!==n)return;const done=c*n+i,total=work.length*n;report('Cleaning speech',done,total,done>=200&&done<total?(performance.now()-began)/1000/done*(total-done):null);});}
   finally{state.dispose?.();}
   const back=TLStems.resample(y,48000,rate),fit=new Float32Array(frames);fit.set(back.subarray(0,frames));cleaned.push(fit);
  }
  await session.release?.();
  // Written block by block: a long recording is larger than TLTools.encode allows. The source samples are freed first.
  const channels=input.length;input.length=work.length=0;
  const out=await TLEditor.renderSegments({frames,rate,channels,read:async(from,count)=>Array.from({length:channels},(_,c)=>cleaned[same?0:c].subarray(from,from+count))},[{start:0,end:frames}],{format:'wav24'});
  self.postMessage({type:'done',outputs:[{name:'speech-enhanced',blob:out.blob,clippedSamples:out.clippedSamples}]});
 }catch(err){self.postMessage({type:'error',message:String(err.message||err)});}
 finally{busy=false;}
};
