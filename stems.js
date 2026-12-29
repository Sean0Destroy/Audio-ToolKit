/* Original Tone Legion model adapter. Model contract documented by StemSplit/demucs-onnx. */
(function(root){const api=(function stemFactory(audio,tools){
 'use strict';
 const RATE=44100,SEGMENT=343980,MAX_SECONDS=30;
 const LABELS={4:["drums","bass","other","vocals"],6:["drums","bass","other","vocals","guitar","piano"]};
 // Bounded, phase-table windowed-sinc rate conversion; no-op for a 44.1 kHz source.
 function resample(input,from,to){
  if(!Number.isInteger(from)||from<8000||from>96000||!Number.isInteger(to)||to<8000||to>96000||!(input instanceof Float32Array)||!input.length)throw Error("Unsupported resampling parameters.");
  if(from===to)return input;
  const n=Math.max(1,Math.round(input.length*to/from)),out=new Float32Array(n),radius=32,phases=256,cutoff=.94*Math.min(1,to/from),table=[];
  for(let phase=0;phase<phases;phase++){
   const frac=phase/phases,a=new Float64Array(radius*2);let sum=0;
   for(let k=0;k<a.length;k++){const x=k-radius+1-frac,s=cutoff*x;a[k]=Math.abs(x)<radius?cutoff*(s===0?1:Math.sin(Math.PI*s)/(Math.PI*s))*(.5+.5*Math.cos(Math.PI*x/radius)):0;sum+=a[k];}
   for(let k=0;k<a.length;k++)a[k]/=sum;table.push(a);
  }
  for(let i=0;i<n;i++){const p=i*from/to,base=Math.floor(p),phase=Math.floor((p-base)*phases),a=table[phase];let v=0;for(let k=0;k<a.length;k++){const j=base+k-radius+1;if(j>=0&&j<input.length)v+=input[j]*a[k];}out[i]=v;}
  return out;
 }
 function prepare(buffer){
  const w=audio.openWav(buffer);
  if(w.sampleRate<8000||w.sampleRate>96000||w.frames/w.sampleRate>MAX_SECONDS)throw Error("AI preview accepts up to 30 seconds at 8–96 kHz.");
  const channels=Array.from({length:w.channels},(_,c)=>{const x=new Float32Array(w.frames);for(let i=0;i<x.length;i++){const v=w.readAt(i,c);if(!Number.isFinite(v))throw Error("Nonfinite audio sample.");x[i]=v;}return resample(x,w.sampleRate,RATE);});
  return {mix:[channels[0],channels[1]||channels[0]],sourceRate:w.sampleRate,sourceChannels:w.channels,sourceFrames:w.frames,sampleRate:RATE};
 }
 async function separate(mix,rows,infer,{segment=SEGMENT,overlap=Math.floor(segment/4),onProgress=()=>{},isCancelled=()=>false}={}){
  if(!LABELS[rows]||!Array.isArray(mix)||mix.length!==2||!mix.every(x=>x instanceof Float32Array)||!mix[0].length||mix[0].length!==mix[1].length||mix[0].length>RATE*MAX_SECONDS||!Number.isInteger(segment)||segment<4||segment>SEGMENT||!Number.isInteger(overlap)||overlap<1||overlap>=segment/2)throw Error("Invalid separation input.");
  const frames=mix[0].length,stride=segment-overlap,starts=[0];
  while(starts.at(-1)+segment<frames)starts.push(starts.at(-1)+stride);
  const accum=Array.from({length:rows},()=>[new Float32Array(frames),new Float32Array(frames)]),weights=new Float32Array(frames);
  for(let i=0;i<starts.length;i++){
   if(isCancelled())throw Error("Separation cancelled.");
   const start=starts[i],count=Math.min(segment,frames-start),chunk=new Float32Array(2*segment);
   for(let c=0;c<2;c++)chunk.set(mix[c].subarray(start,start+count),c*segment);
   onProgress(i+1,starts.length);
   const output=await infer(chunk,[1,2,segment]);
   if(isCancelled())throw Error("Separation cancelled.");
   if(!output||!(output.data instanceof Float32Array)||output.data.length!==rows*2*segment||!Array.isArray(output.dims)||output.dims.length!==4||output.dims.some((v,j)=>v!==[1,rows,2,segment][j]))throw Error("Incompatible model output; expected [1, stems, 2, 343980].");
   for(let j=0;j<count;j++){
    // First and final edges are not faded to zero. Adjacent fades sum to one.
    const fadeIn=i>0&&j<overlap?(j+.5)/overlap:1,fadeOut=i<starts.length-1&&j>=segment-overlap?(segment-j-.5)/overlap:1,w=Math.min(fadeIn,fadeOut);
    weights[start+j]+=w;
    for(let s=0;s<rows;s++)for(let c=0;c<2;c++){const v=output.data[(s*2+c)*segment+j];if(!Number.isFinite(v))throw Error("Nonfinite model output.");accum[s][c][start+j]+=v*w;}
   }
  }
  for(let i=0;i<frames;i++){if(!(weights[i]>0))throw Error("Uncovered separation sample.");for(let s=0;s<rows;s++)for(let c=0;c<2;c++)accum[s][c][i]/=weights[i];}
  return {frames,sampleRate:RATE,stems:LABELS[rows].map((name,i)=>({name,channels:accum[i]})),chunks:starts.length};
 }
 function outputs(result,mode="all"){
  if(!["all","vocals","instrumental","both"].includes(mode))throw Error("Unknown export mode.");
  const stems=result.stems,vocals=stems.find(x=>x.name==="vocals"),instrumental={name:"instrumental",channels:[new Float32Array(result.frames),new Float32Array(result.frames)]};
  if(!vocals)throw Error("Missing vocals stem.");
  const chosen=mode==="all"?[...stems,instrumental]:mode==="vocals"?[vocals]:mode==="instrumental"?[instrumental]:[vocals,instrumental];
  if(chosen.includes(instrumental))for(const s of stems)if(s!==vocals)for(let c=0;c<2;c++)for(let i=0;i<result.frames;i++)instrumental.channels[c][i]+=s.channels[c][i];
  return chosen.map(s=>{const r=tools.encode({frames:result.frames,channels:2,sampleRate:RATE,readAt:(i,c)=>s.channels[c][i]},"wav32f");return {name:s.name,buffer:r.buffer,outOfRangeSamples:r.outOfRangeSamples};});
 }
 return {RATE,SEGMENT,MAX_SECONDS,prepare,resample,separate,outputs};
})(typeof module!=='undefined'&&module.exports?require('./analyzer.js'):root.TLAudio,typeof module!=='undefined'&&module.exports?require('./tools.js'):root.TLTools);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLStems=api;})(typeof globalThis!=='undefined'?globalThis:this);
