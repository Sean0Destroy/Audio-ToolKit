/* Voice restoration with VoiceFixer mode 0, on the processor. It rebuilds the voice from a cleaned-up spectrogram,
   so the result is re-created speech, not a filtered copy. Follows voicefixer_onnx.py of stellars/voicefixer-onnx (MIT).
   Weights: Haohe Liu, VoiceFixer, CC BY 4.0, doi:10.5281/zenodo.5600188. No audio leaves the device. */
importScripts('analyzer.js','tools.js','stems.js','model-registry.js','mel-roformer-dsp.js');
const RATE=44100,HOP=441,N=2048,BINS=1025,SEGMENT=RATE*10,OVERLAP=RATE/2,MAX_SECONDS=180;
let busy=false;
const report=(message,progress=null,max=null,left=null)=>self.postMessage({type:'status',message,progress,max,left});
// Magnitude spectrogram, frames by 1025, with a periodic Hann window and reflected ends.
function magnitude(x){
 const frames=1+Math.floor(x.length/HOP),out=new Float32Array(frames*BINS),re=new Float64Array(N),im=new Float64Array(N),D=TLRoformerDSP;
 const hann=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/N));
 for(let f=0;f<frames;f++){
  for(let i=0;i<N;i++){re[i]=x[D.mirror(f*HOP-N/2+i,x.length)]*hann[i];im[i]=0;}
  D.fft(re,im,-1);
  for(let b=0;b<BINS;b++)out[f*BINS+b]=Math.sqrt(Math.max(re[b]*re[b]+im[b]*im[b],1e-8));
 }
 return {data:out,frames};
}
async function session(m,useCache){
 let bytes=await TLModels.large(m,{useCache,report});report('Starting the restoration model…');
 const s=await ort.InferenceSession.create(new Uint8Array(bytes),{executionProviders:['wasm']});bytes=null;return s;
}
self.onmessage=async event=>{
 const m=event.data;if(m.type!=='run'||busy)return;busy=true;
 try{
  if(!m.file||m.file.size>256*1048576)throw Error('Source WAV exceeds 256 MiB.');
  report('Reading your recording…');
  const wav=TLAudio.openWav(await m.file.arrayBuffer(),256*1048576),rate=wav.sampleRate;
  if(wav.frames/rate>MAX_SECONDS)throw Error('Restoration takes recordings up to 3 minutes. Select a shorter part.');
  if(rate<8000||rate>96000)throw Error('Restoration supports sample rates of 8 to 96 kHz.');
  // The model is mono.
  const mono=Float32Array.from({length:wav.frames},(_,i)=>{let v=0;for(let c=0;c<wav.channels;c++)v+=wav.readAt(i,c);if(!Number.isFinite(v))throw Error('Nonfinite audio sample.');return v/wav.channels;});
  const x=TLStems.resample(mono,rate,RATE);if(x.length<N)throw Error('This recording is too short to restore.');
  report('Downloading and checking ONNX Runtime Web…');
  const pinned=TLModels.runtime.ort.cpu,js=await TLModels.verifiedURL(pinned.js,'text/javascript'),wasm=await TLModels.verifiedURL(pinned.wasm,'application/wasm');
  importScripts(js);URL.revokeObjectURL(js);ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths={'ort-wasm-simd.wasm':wasm};
  const useCache=m.useCache===true,analysis=await session(TLModels.restore.analysis,useCache),vocoder=await session(TLModels.restore.vocoder,useCache);
  // Ten-second pieces keep memory within what a browser allows, with half a second of crossfade.
  const starts=[0];while(starts.at(-1)+SEGMENT<x.length)starts.push(starts.at(-1)+SEGMENT-OVERLAP);
  const out=new Float32Array(x.length),began=performance.now();
  for(let s=0;s<starts.length;s++){
   report('Rebuilding the voice',s,starts.length,s?(performance.now()-began)/1000/s*(starts.length-s):null);
   const start=starts[s],part=x.subarray(start,Math.min(x.length,start+SEGMENT)),spec=magnitude(part);
   const sp=new ort.Tensor('float32',spec.data,[1,1,spec.frames,BINS]);let heard;
   try{heard=(await analysis.run({sp})).mel;}finally{sp.dispose?.();}
   // The vocoder takes an even number of frames; an added frame of zeros matches the original padding.
   const frames=spec.frames+spec.frames%2,power=new Float32Array(frames*128);
   try{const mel=heard.data;for(let i=0;i<spec.frames*128;i++)power[i]=10**Math.min(mel[i],5);}finally{heard.dispose?.();}
   const input=new ort.Tensor('float32',power,[1,1,frames,128]);let voice;
   // Copied before freeing: the runtime may reuse a freed tensor's memory.
   try{const made=(await vocoder.run({mel:input})).wav;voice=made.data.slice();made.dispose?.();}finally{input.dispose?.();}
   let peak=1;for(const v of voice){if(!Number.isFinite(v))throw Error('The model produced invalid numbers.');peak=Math.max(peak,Math.abs(v));}
   const skip=Math.max(0,Math.floor((voice.length-part.length)/2));
   for(let i=0;i<part.length;i++){const v=(voice[skip+i]||0)/peak,w=s&&i<OVERLAP?(i+.5)/OVERLAP:1;out[start+i]=out[start+i]*(1-w)+v*w;}
  }
  report('Rebuilding the voice',starts.length,starts.length);
  await analysis.release?.();await vocoder.release?.();
  const file=TLTools.encode({frames:out.length,sampleRate:RATE,channels:1,readAt:i=>out[i]},'wav24');
  self.postMessage({type:'done',outputs:[{name:'restored',blob:new Blob([file.buffer],{type:'audio/wav'}),clippedSamples:file.outOfRangeSamples}]});
 }catch(err){self.postMessage({type:'error',message:String(err.message||err)});}
 finally{busy=false;}
};
