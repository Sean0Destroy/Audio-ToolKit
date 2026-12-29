/* Original non-destructive waveform editor and bounded export engine. */
(function(root){const api=(function editorFactory(audio,tools){
 'use strict';
 const MAX=8000000,MAX_OPS=24;
 function source(buffer){
  const w=audio.openWav(buffer);
  if(w.frames*w.channels>MAX||w.sampleRate<8000||w.sampleRate>192000)throw Error('Editor supports 8 million channel samples, 8–192 kHz, mono/stereo.');
  return {frames:w.frames,rate:w.sampleRate,channels:w.channels,duration:w.frames/w.sampleRate};
 }
 function validate(ops,frames,rate){
  if(!Array.isArray(ops)||ops.length>MAX_OPS||!Number.isSafeInteger(frames)||frames<1||!Number.isInteger(rate)||rate<8000||rate>192000)throw Error('Invalid edit recipe.');
  let n=frames;const out=[];
  for(const op of ops){
   if(!op||!['trim','cut','fade-in','fade-out','gain','silence','reverse'].includes(op.kind)||!Number.isSafeInteger(op.start)||!Number.isSafeInteger(op.end)||op.start<0||op.end<=op.start||op.end>n)throw Error('Invalid edit range (coordinates refer to the current timeline).');
   const v={kind:op.kind,start:op.start,end:op.end};
   if(op.kind==='gain'){if(!Number.isFinite(op.db)||op.db< -60||op.db>24)throw Error('Gain must be −60 to +24 dB.');v.db=op.db;}
   if(op.kind==='trim')n=op.end-op.start;
   if(op.kind==='cut'){
    const remaining=n-(op.end-op.start);if(!remaining)throw Error('Cannot cut the entire recording.');
    const max=Math.min(op.start,n-op.end,Math.round(rate*.05));
    const crossfade=op.crossfade??0;if(!Number.isSafeInteger(crossfade)||crossfade<0||crossfade>max||remaining<=crossfade)throw Error('Invalid cut crossfade (max 50 ms and adjacent samples).');
    v.crossfade=crossfade;n=remaining-crossfade;
   }
   out.push(v);
  }
  return {ops:out,frames:n};
 }
 function render(buffer,ops,{onProgress=()=>{}}={}){
  const w=audio.openWav(buffer),meta=source(buffer),plan=validate(ops,w.frames,w.sampleRate);
  let tracks=Array.from({length:w.channels},(_,c)=>Float32Array.from({length:w.frames},(_,i)=>{const v=w.readAt(i,c);if(!Number.isFinite(v))throw Error('Nonfinite source sample.');return v;}));
  for(let j=0;j<plan.ops.length;j++){
   const {kind,start:a,end:b,db,crossfade:k}=plan.ops[j];onProgress(j,plan.ops.length,kind);
   tracks=tracks.map(x=>{
    if(kind==='trim')return x.slice(a,b);
    if(kind==='cut'){
     const y=new Float32Array(x.length-(b-a)-k);y.set(x.subarray(0,a-k));
     for(let i=0;i<k;i++){const u=(i+.5)/k;y[a-k+i]=x[a-k+i]*(1-u)+x[b+i]*u;}
     y.set(x.subarray(b+k),a);return y;
    }
    if(kind==='reverse'){x.subarray(a,b).reverse();return x;}
    for(let i=a;i<b;i++){const u=b-a===1?0:(i-a)/(b-a-1);const g=kind==='gain'?10**(db/20):kind==='silence'?0:kind==='fade-in'?u:1-u;x[i]*=g;if(!Number.isFinite(x[i]))throw Error('Edit overflow.');}
    return x;
   });
  }
  onProgress(plan.ops.length,plan.ops.length,'complete');
  const n=plan.frames,encoded=tools.encode({frames:n,channels:meta.channels,sampleRate:meta.rate,readAt:(i,c)=>tracks[c][i]},'wav32f');
  return {buffer:encoded.buffer,frames:n,rate:meta.rate,channels:meta.channels,duration:n/meta.rate,ops:plan.ops};
 }
 function history(initial=[],limit=40){
  const copy=x=>JSON.parse(JSON.stringify(x));let a=[copy(initial)],i=0;
  return {get current(){return copy(a[i]);},get canUndo(){return i>0;},get canRedo(){return i<a.length-1;},push(v){a=a.slice(0,i+1);a.push(copy(v));if(a.length>limit)a.shift();i=a.length-1;return this.current;},undo(){if(i>0)i--;return this.current;},redo(){if(i<a.length-1)i++;return this.current;}};
 }
 function range(start,end,rate,frames){if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||!Number.isInteger(rate)||!Number.isSafeInteger(frames))throw Error('Invalid selection.');const a=Math.round(start*rate),b=Math.round(end*rate);if(a<0||a>=b||b>frames)throw Error('Selection outside current timeline.');return {start:a,end:b};}
 function resample(x,from,to){
  if(!(x instanceof Float32Array)||!x.length||![from,to].every(v=>Number.isInteger(v)&&v>=8000&&v<=192000))throw Error('Invalid sample rate.');
  if(from===to)return x.slice();
  const n=Math.max(1,Math.round(x.length*to/from));if(n>MAX)throw Error('Resampled audio exceeds budget.');
  const out=new Float32Array(n),radius=32,phases=256,cutoff=.94*Math.min(1,to/from),table=[];
  for(let p=0;p<phases;p++){const a=new Float64Array(radius*2),f=p/phases;for(let k=0;k<a.length;k++){const d=k-radius+1-f,z=d*cutoff;a[k]=Math.abs(d)<radius?cutoff*(z===0?1:Math.sin(Math.PI*z)/(Math.PI*z))*(.5+.5*Math.cos(Math.PI*d/radius)):0;}table.push(a);}
  for(let i=0;i<n;i++){const pos=i*from/to,base=Math.floor(pos),a=table[Math.min(phases-1,Math.floor((pos-base)*phases))];let sum=0,weight=0;for(let k=0;k<a.length;k++){const j=base+k-radius+1;if(j>=0&&j<x.length){sum+=x[j]*a[k];weight+=a[k];}}out[i]=Math.abs(weight)>1e-12?sum/weight:0;}
  return out;
 }
 function exportWav(buffer,{rate='keep',format='wav24',dither=false,seed=1,start=0,end=null}={}){
  const w=audio.openWav(buffer);source(buffer);end=end??w.frames;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>w.frames||!['wav16','wav24','wav32f'].includes(format)||typeof dither!=='boolean'||!Number.isSafeInteger(seed)||seed<0||seed>4294967295)throw Error('Invalid export settings.');
  const hz=rate==='keep'?w.sampleRate:Number(rate);if(!Number.isInteger(hz)||hz<8000||hz>192000)throw Error('Invalid export sample rate.');
  const n=Math.max(1,Math.round((end-start)*hz/w.sampleRate));if(n*w.channels>MAX)throw Error('Export exceeds 8 million channel samples.');
  const x=Array.from({length:w.channels},(_,c)=>resample(Float32Array.from({length:end-start},(_,i)=>{const v=w.readAt(start+i,c);if(!Number.isFinite(v))throw Error('Nonfinite export sample.');return v;}),w.sampleRate,hz));
  let state=seed>>>0;const rand=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
  const bits=format==='wav16'?16:format==='wav24'?24:32,apply=dither&&format!=='wav32f',lsb=2**(1-bits);
  const r=tools.encode({frames:n,channels:w.channels,sampleRate:hz,readAt:(i,c)=>x[c][i]+(apply?(rand()-rand())*lsb:0)},format);
  return {...r,dither:apply,seed:apply?seed:null,note:'TPDF dither before integer quantization; no noise shaping. Windowed-sinc SRC, 64 taps / 256 phases, not independently conformance-tested.'};
 }
 function project(meta,ops){
  if(!meta||typeof meta.name!=='string'||meta.name.length>255||!/^[a-f0-9]{64}$/.test(meta.sha256)||!Number.isSafeInteger(meta.frames)||meta.frames<1||![1,2].includes(meta.channels)||meta.frames*meta.channels>MAX)throw Error('Invalid project source.');
  const p=validate(ops,meta.frames,meta.rate);
  return {kind:'tone-legion-waveform-project',version:1,source:{name:meta.name,sha256:meta.sha256,frames:meta.frames,rate:meta.rate,channels:meta.channels},ops:p.ops};
 }
 return {MAX,MAX_OPS,source,validate,render,history,range,resample,exportWav,project};
})(typeof module!=='undefined'&&module.exports?require('./analyzer.js'):root.TLAudio,typeof module!=='undefined'&&module.exports?require('./tools.js'):root.TLTools);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLEditor=api;})(typeof globalThis!=='undefined'?globalThis:this);
