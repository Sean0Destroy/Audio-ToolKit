/* Original Tone Legion model adapter. Model contract documented by StemSplit/demucs-onnx. */
(function(root){const api=(function stemFactory(audio,tools){
 'use strict';
 const RATE=44100,SEGMENT=343980,MAX_SECONDS=30;
 // "Fastest" overlaps neighbouring segments by a tenth instead of a quarter.
 const FAST_OVERLAP=Math.floor(SEGMENT/10);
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
  for(let i=0;i<n;i++){const p=i*from/to,base=Math.floor(p),phase=Math.min(phases-1,Math.floor((p-base)*phases)),a=table[phase];let v=0;for(let k=0;k<a.length;k++){const j=base+k-radius+1;if(j>=0&&j<input.length)v+=input[j]*a[k];}out[i]=v;}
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
function sourceLong(buffer){
 const w=audio.openWav(buffer,256*1024*1024),from=w.sampleRate;
 if(from<8000||from>192000||w.frames/from>600)throw Error("Full-song preview supports 8–192 kHz WAV up to 10 minutes and 256 MiB.");
 const frames=Math.max(1,Math.round(w.frames*RATE/from));let peak=0;
 for(let i=0;i<w.frames;i++)for(let c=0;c<w.channels;c++){const v=w.readAt(i,c);if(!Number.isFinite(v))throw Error("Nonfinite audio sample.");peak=Math.max(peak,Math.abs(v));}
 const gain=peak>1?1/peak:1;
 const radius=24,phases=256,table=[],cutoff=.94*Math.min(1,RATE/from);
 if(from!==RATE)for(let p=0;p<phases;p++){
  const a=new Float64Array(radius*2),frac=p/phases;let sum=0;
  for(let k=0;k<a.length;k++){const x=k-radius+1-frac,s=cutoff*x;a[k]=Math.abs(x)<radius?cutoff*(s===0?1:Math.sin(Math.PI*s)/(Math.PI*s))*(.5+.5*Math.cos(Math.PI*x/radius)):0;sum+=a[k];}
  for(let k=0;k<a.length;k++)a[k]/=sum;table.push(a);
 }
 function chunk(start,count,segment){
  if(!Number.isInteger(start)||!Number.isInteger(count)||!Number.isInteger(segment)||start<0||count<1||count>segment||start+count>frames||segment>SEGMENT)throw Error("Invalid source window.");
  const out=new Float32Array(2*segment);
  if(from===RATE){for(let c=0;c<2;c++)for(let i=0;i<count;i++)out[c*segment+i]=w.readAt(start+i,w.channels===1?0:c)*gain;return out;}
  const first=Math.floor(start*from/RATE)-radius,last=Math.floor((start+count-1)*from/RATE)+radius;
  const temp=Array.from({length:w.channels},(_,c)=>Float32Array.from({length:last-first+1},(_,i)=>{const j=first+i;return j>=0&&j<w.frames?w.readAt(j,c)*gain:0;}));
  for(let c=0;c<2;c++)for(let i=0;i<count;i++){
   const p=(start+i)*from/RATE,base=Math.floor(p),frac=Math.min(phases-1,Math.floor((p-base)*phases)),a=table[frac],x=temp[w.channels===1?0:c];let v=0;
   for(let k=0;k<a.length;k++)v+=x[base-radius+1+k-first]*a[k];
   out[c*segment+i]=Math.max(-1,Math.min(1,v));
  }
  return out;
 }
 return {frames,sourceRate:from,sourceFrames:w.frames,sourceChannels:w.channels,inputGain:gain,sourcePeak:peak,chunk};
}
function wavHeader(frames,format){
 const bits={pcm16:16,pcm24:24,float32:32}[format],isFloat=format==="float32";
 if(!bits||!Number.isSafeInteger(frames)||frames<1||frames>RATE*600)throw Error("Invalid stem WAV header.");
 const width=bits/8,len=frames*2*width,head=isFloat?56:44,b=new ArrayBuffer(head),d=new DataView(b),word=(p,s)=>{for(let i=0;i<s.length;i++)d.setUint8(p+i,s.charCodeAt(i));};
 word(0,"RIFF");d.setUint32(4,len+head-8,true);word(8,"WAVE");word(12,"fmt ");d.setUint32(16,16,true);d.setUint16(20,isFloat?3:1,true);d.setUint16(22,2,true);d.setUint32(24,RATE,true);d.setUint32(28,RATE*2*width,true);d.setUint16(32,2*width,true);d.setUint16(34,bits,true);
 if(isFloat){word(36,"fact");d.setUint32(40,4,true);d.setUint32(44,frames,true);word(48,"data");d.setUint32(52,len,true);}else{word(36,"data");d.setUint32(40,len,true);}
 return {buffer:b,width,bits,bytes:len+head};
}
function selectOutputs(rows,mode){
 if(!LABELS[rows])throw Error("Unknown model.");
 const labels=LABELS[rows];
 if(mode==="all")return [...labels,"instrumental"];
 if(mode==="stems")return [...labels];
 if(mode==="both")return ["vocals","instrumental"];
 if(mode==="instrumental")return ["instrumental"];
 if(labels.includes(mode))return [mode];
 throw Error("Invalid export mode for the selected model.");
}
function estimate(frames,rows,mode,format,budgetMiB=384){
 if(![96,192,384,512].includes(budgetMiB))throw Error("Invalid output budget.");
 const labels=selectOutputs(rows,mode),header=wavHeader(frames,format),bytes=header.bytes*labels.length,budget=budgetMiB*1048576;
 if(bytes>budget)throw Error("Estimated outputs "+(bytes/1048576).toFixed(1)+" MiB exceed "+budgetMiB+" MiB. Choose fewer stems, PCM16/24, a shorter selection, or a larger desktop budget.");
 return {labels,bytes,budget,perFileBytes:header.bytes,format};
}
async function streamSeparate(source,rows,infer,{segment=SEGMENT,overlap=Math.floor(segment/4),mode="both",format="pcm24",budgetMiB=384,vocalsOnly=false,onProgress=()=>{},onBlock=()=>{},isCancelled=()=>false}={}){
 if(!source||!Number.isInteger(source.frames)||source.frames<1||source.frames>RATE*600||typeof source.chunk!=="function"||!Number.isInteger(segment)||segment<4||segment>SEGMENT||!Number.isInteger(overlap)||overlap<1||overlap>=segment/2)throw Error("Invalid streaming separation input.");
 if(vocalsOnly&&(rows!==4||!["vocals","instrumental","both"].includes(mode)))throw Error("The vocal specialist exports vocals and instrumental only.");
 const plan=estimate(source.frames,rows,mode,format,budgetMiB),h=wavHeader(source.frames,format),stride=segment-overlap,frames=source.frames,total=1+Math.max(0,Math.ceil((frames-segment)/stride)),scale=1/(source.inputGain||1);
 const states=plan.labels.map(name=>({name,row:LABELS[rows].indexOf(name),tail:new Float32Array(2*overlap),outOfRangeSamples:0,clippedSamples:0,rail:[],kept:0,parts:[h.buffer],framesWritten:0}));
 for(let step=0;step<total;step++){
  if(isCancelled())throw Error("Separation cancelled.");
  const start=step*stride,count=Math.min(segment,frames-start),last=step===total-1,emit=last?count:stride;
  onProgress(step,total);
  const mix=source.chunk(start,count,segment),output=await infer(mix,[1,2,segment]);
  if(isCancelled())throw Error("Separation cancelled.");
  if(!output||!(output.data instanceof Float32Array)||output.data.length!==rows*2*segment||!Array.isArray(output.dims)||output.dims.some((v,i)=>v!==[1,rows,2,segment][i])||output.dims.length!==4)throw Error("Incompatible model output tensor.");
  const raw=(s,c,i)=>{let v=0;if(s.row>=0)v=output.data[(s.row*2+c)*segment+i];else if(vocalsOnly)v=mix[c*segment+i]-output.data[(LABELS[rows].indexOf("vocals")*2+c)*segment+i];else for(let r=0;r<rows;r++)if(LABELS[rows][r]!=="vocals")v+=output.data[(r*2+c)*segment+i];if(!Number.isFinite(v))throw Error("Nonfinite model output.");return v;};
  for(const s of states){
   const block=new ArrayBuffer(emit*2*h.width),d=new DataView(block);
   for(let i=0,p=0;i<emit;i++)for(let c=0;c<2;c++,p+=h.width){
    let v=raw(s,c,i);if(step>0&&i<overlap){const a=(i+.5)/overlap;v=s.tail[c*overlap+i]*(1-a)+v*a;}v*=scale;
    if(!Number.isFinite(v))throw Error("Nonfinite restored output.");if(Math.abs(v)>1)s.outOfRangeSamples++;
    if(format==="float32"){d.setFloat32(p,v,true);if(!Number.isFinite(d.getFloat32(p,true)))throw Error("Float output overflow.");}
    else{const full=2**(h.bits-1),q=Math.round(v*full),clamped=Math.max(-full,Math.min(full-1,q));if(clamped!==q)s.clippedSamples++;if(clamped===full-1||clamped===-full){if(!(s.kept&16383))s.rail.push(new Float32Array(16384));s.rail[s.kept>>>14][s.kept++&16383]=v;}if(format==="pcm16")d.setInt16(p,clamped,true);else{d.setUint8(p,clamped);d.setUint8(p+1,clamped>>8);d.setUint8(p+2,clamped>>16);}}
   }
   if(!last)for(let c=0;c<2;c++)for(let j=0;j<overlap;j++)s.tail[c*overlap+j]=raw(s,c,stride+j);
   s.parts.push(block);s.framesWritten+=emit;onBlock(s.name,emit);
  }
  onProgress(step+1,total);
 }
 return {frames,sampleRate:RATE,chunks:total,sourceRate:source.sourceRate,sourceChannels:source.sourceChannels,inputGain:source.inputGain||1,format,estimatedBytes:plan.bytes,outputs:states.map(s=>{if(s.framesWritten!==frames)throw Error("Stem frame mismatch.");return {name:s.name,parts:s.parts,outOfRangeSamples:s.outOfRangeSamples,clippedSamples:s.clippedSamples,rail:s.rail,bytes:h.bytes};})};
}
 // When any part would clip, every part is lowered by the same amount, so they still add up. Returns the change in dB.
// `rail` holds the true value of each sample written at full scale, in writing order, in blocks of 16384.
function fitFullScale(outputs,format='pcm24'){
 if(format==='float32'||!outputs.some(o=>o.clippedSamples))return 0;
 const width=format==='pcm16'?2:3,full=2**(8*width-1);
 let peak=1;for(const o of outputs)for(const block of o.rail)for(const v of block)peak=Math.max(peak,Math.abs(v));
 const gain=(full-1)/full/peak;
 for(const o of outputs){
  let at=0;
  for(let b=1;b<o.parts.length;b++){
   const u=new Uint8Array(o.parts[b]);
   for(let p=0;p<u.length;p+=width){
    let q=width===2?(u[p]|u[p+1]<<8)<<16>>16:(u[p]|u[p+1]<<8|u[p+2]<<16)<<8>>8;
    const v=q===full-1||q===-full?o.rail[at>>>14][at++&16383]:q/full;
    q=Math.round(v*gain*full);u[p]=q;u[p+1]=q>>8;if(width===3)u[p+2]=q>>16;
   }
  }
  o.clippedSamples=0;
 }
 return 20*Math.log10(gain);
}
// A graphics chip can fail without saying so. Channels of what went in and what came back.
function refuseAbsurd(input,output){
 let loud=.01,top=0;
 for(const c of input)for(let i=0;i<c.length;i++)loud=Math.max(loud,Math.abs(c[i]));
 for(const c of output)for(let i=0;i<c.length;i++){const v=Math.abs(c[i]);if(!Number.isFinite(v))throw Error('The graphics chip produced invalid numbers.');if(v>top)top=v;}
 if(top>4*loud)throw Error('The graphics chip produced impossible levels.');
}
// Voice and music (mix minus voice) of a whole recording. A missing part is possible, so it is only mentioned.
// Missing means 30 dB under the whole song: the model leaves faint leftovers, not exact silence.
function missingPart(mix,voice){
 let all=0,v=0,rest=0,samples=0;
 for(let c=0;c<mix.length;c++){samples+=mix[c].length;for(let i=0;i<mix[c].length;i++){const x=mix[c][i],y=voice[c][i];all+=x*x;v+=y*y;rest+=(x-y)*(x-y);}}
 if(!(all>samples*1e-8))return '';
 if(rest<all*1e-10)throw Error('The graphics chip produced silence.');
 if(v<all*1e-3)return 'Little or no voice was found. If this song has singing, listen to the result or try Fast.';
 return rest<all*1e-3?'Little or no music was found. If this song has instruments, listen to the result or try Fast.':'';
}
return {refuseAbsurd,missingPart,fitFullScale,RATE,SEGMENT,MAX_SECONDS,FAST_OVERLAP,prepare,resample,separate,outputs,sourceLong,wavHeader,estimate,selectOutputs,streamSeparate};
})(typeof module!=='undefined'&&module.exports?require('./analyzer.js'):root.TLAudio,typeof module!=='undefined'&&module.exports?require('./tools.js'):root.TLTools);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLStems=api;})(typeof globalThis!=='undefined'?globalThis:this);
