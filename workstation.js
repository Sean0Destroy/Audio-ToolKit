/* Original Tone Legion spectral editing, project and monitor helpers. */
(function(root){const api=(function factory(audio,tools,studio){
 'use strict';
 const clone=x=>JSON.parse(JSON.stringify(x));
 const MAX=15000000;
 function region(v,duration,nyquist){
  if(!v||![v.start,v.end,v.low,v.high,v.db].every(Number.isFinite)||v.start<0||v.end<=v.start||v.end>duration+1e-8||v.low<0||v.high<=v.low||v.high>nyquist+1e-8||v.db<0||v.db>60)throw Error('Invalid time/frequency region.');
  return {start:v.start,end:Math.min(duration,v.end),low:v.low,high:Math.min(nyquist,v.high),db:v.db};
 }
 function history(initial,limit=40){
  if(!Number.isInteger(limit)||limit<2||limit>100)throw Error('Invalid history limit.');
  let entries=[clone(initial)],index=0;
  return {get current(){return clone(entries[index]);},get canUndo(){return index>0;},get canRedo(){return index<entries.length-1;},push(value){const v=clone(value);if(JSON.stringify(v)===JSON.stringify(entries[index]))return this.current;entries=entries.slice(0,index+1);entries.push(v);if(entries.length>limit)entries.shift();index=entries.length-1;return this.current;},undo(){if(index>0)index--;return this.current;},redo(){if(index<entries.length-1)index++;return this.current;}};
 }
 function preview(buffer,{start=0,end=null,columns=512,rows=128,fftSize=2048,scale='log'}={}){
  const w=audio.openWav(buffer),duration=w.frames/w.sampleRate;end=end===null?duration:end;
  if(w.frames*w.channels>MAX||w.sampleRate<8000||w.sampleRate>192000||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>duration+1e-8||end<=start||!Number.isInteger(columns)||columns<16||columns>1024||!Number.isInteger(rows)||rows<16||rows>256||![1024,2048,4096].includes(fftSize)||!['log','linear'].includes(scale))throw Error('Invalid or oversized editor preview.');
  const lo=Math.min(w.frames-1,Math.floor(start*w.sampleRate)),hi=Math.min(w.frames,Math.max(lo+1,Math.ceil(end*w.sampleRate))),nyquist=w.sampleRate/2,n=fftSize,window=Float64Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/n)),re=new Float64Array(n),im=new Float64Array(n),p=new Float64Array(n/2+1);
  const wave=Array.from({length:w.channels},()=>new Float32Array(columns*2)),pixels=new Uint8Array(columns*rows),fMin=20;
  const freq=y=>scale==='linear'?y*nyquist: fMin*Math.pow(nyquist/fMin,y);
  for(let x=0;x<columns;x++){
   const a=lo+Math.floor(x*(hi-lo)/columns),b=Math.min(hi,Math.max(a+1,lo+Math.floor((x+1)*(hi-lo)/columns))),center=Math.min(w.frames-1,Math.round((a+b-1)/2));p.fill(0);
   for(let c=0;c<w.channels;c++){
    let low=Infinity,high=-Infinity;for(let i=Math.min(a,w.frames-1);i<b;i++){const v=w.readAt(i,c);if(!Number.isFinite(v))throw Error('Nonfinite audio sample.');low=Math.min(low,v);high=Math.max(high,v);}wave[c][2*x]=Number.isFinite(low)?low:0;wave[c][2*x+1]=Number.isFinite(high)?high:0;
    im.fill(0);for(let i=0;i<n;i++){const j=center+i-n/2,v=j>=0&&j<w.frames?w.readAt(j,c):0;if(!Number.isFinite(v))throw Error('Nonfinite audio sample.');re[i]=v*window[i];}audio.fft(re,im);for(let k=0;k<=n/2;k++)p[k]+=(re[k]*re[k]+im[k]*im[k])/(w.channels*(n/4)**2);
   }
   for(let y=0;y<rows;y++){const a=Math.max(0,Math.min(n/2,Math.floor(freq(y/rows)*n/w.sampleRate))),b=Math.min(n/2+1,Math.max(a+1,Math.ceil(freq((y+1)/rows)*n/w.sampleRate)));let pow=0;for(let k=a;k<b;k++)pow=Math.max(pow,p[k]);const db=pow>0?10*Math.log10(pow):-100;pixels[(rows-1-y)*columns+x]=Math.round(255*Math.max(0,Math.min(1,(db+100)/100)));}
  }
  return {duration,nyquist,sourceRate:w.sampleRate,channels:w.channels,frames:w.frames,start:lo/w.sampleRate,end:hi/w.sampleRate,columns,rows,fftSize,scale,fMin,wave,pixels};
 }
 function applyRegions(buffer,regions,{onProgress=()=>{}}={}){
  const w=audio.openWav(buffer),duration=w.frames/w.sampleRate;
  if(!Array.isArray(regions)||regions.length<1||regions.length>8)throw Error('Choose 1–8 spectral edits.');
  const stages=regions.map(r=>{const v=region(r,duration,w.sampleRate/2);return {mode:'spectral-region',amount:1,start:v.start,end:v.end,bandLow:v.low,bandHigh:v.high,bandReduction:v.db};});
  return studio.chain(buffer,stages,{onProgress});
 }
 function fingerprint(buffer,subtle=globalThis.crypto?.subtle){if(!(buffer instanceof ArrayBuffer)||!subtle)throw Error('Secure browser SHA-256 is unavailable.');return subtle.digest('SHA-256',buffer).then(b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join(''));}
 function project(source,regions){
  if(!source||typeof source.name!=='string'||source.name.length>256||!Number.isSafeInteger(source.size)||source.size<1||source.size>128*1048576||!/^[a-f0-9]{64}$/.test(source.sha256)||!Number.isFinite(source.duration)||source.duration<=0||!Number.isInteger(source.rate)||source.rate<8000||source.rate>192000||![1,2].includes(source.channels)||!Array.isArray(regions)||regions.length>8)throw Error('Invalid restoration project.');
  return {kind:'tone-legion-spectral-project',version:1,source:{name:source.name,size:source.size,sha256:source.sha256,duration:source.duration,rate:source.rate,channels:source.channels},regions:regions.map(r=>region(r,source.duration,source.rate/2))};
 }
 function readProject(data){if(!data||data.kind!=='tone-legion-spectral-project'||data.version!==1)throw Error('Unsupported project version.');return project(data.source,data.regions);}
 function gains(tracks,masterDb=-12){
  if(!Array.isArray(tracks)||tracks.length<1||tracks.length>8||!Number.isFinite(masterDb)||masterDb< -60||masterDb>0)throw Error('Invalid monitor settings.');
  const solo=tracks.some(t=>t.solo&&!t.mute);
  return tracks.map(t=>{if(![1,2].includes(t.channels)||!Number.isFinite(t.gainDb)||t.gainDb< -60||t.gainDb>12||!Number.isFinite(t.pan)||Math.abs(t.pan)>1)throw Error('Invalid track controls.');
   const p=t.pan,g=t.mute||solo&&!t.solo?0:10**((t.gainDb+masterDb)/20);
   return [g*(t.channels===1?Math.cos((p+1)*Math.PI/4):Math.sqrt(1-Math.max(0,p))),g*(t.channels===1?Math.sin((p+1)*Math.PI/4):Math.sqrt(1-Math.max(0,-p)))];
  });
 }
 function validateModelOutput(reference,outputs,{kind='stems'}={}){
  const input=audio.openWav(reference),rate=input.sampleRate,frames=input.frames;
  if(!Array.isArray(outputs)||!outputs.length||outputs.length>8)throw Error('Missing validation outputs.');
  const tracks=outputs.map(t=>({name:String(t.name),w:audio.openWav(t.buffer)}));
  // Speech output is DeepFilterNet3's: 48 kHz, stereo kept. Stems are 44.1 kHz stereo against the separated WAV.
  const speech=kind==='speech',wantRate=speech?48000:rate,wantFrames=speech&&rate!==48000?Math.max(1,Math.round(frames*48000/rate)):frames,wantChannels=speech?(input.channels===2?2:1):2;
  if(tracks.some(t=>t.w.sampleRate!==wantRate||t.w.frames!==wantFrames||t.w.channels!==wantChannels))throw Error('Model output frame, sample rate or channel mismatch. Expected '+wantRate+' Hz, '+wantChannels+' channel(s), '+wantFrames+' frames.');
  const metrics=tracks.map(({name,w})=>{let peak=0,sq=0;for(let i=0;i<w.frames;i++)for(let c=0;c<w.channels;c++){const v=w.readAt(i,c);if(!Number.isFinite(v))throw Error('Nonfinite model output.');peak=Math.max(peak,Math.abs(v));sq+=v*v;}return {name,frames:w.frames,channels:w.channels,rate:w.sampleRate,peak,rms:Math.sqrt(sq/(w.frames*w.channels))};});
  let residualDb=null;
  if(kind==='stems'){const isolated=tracks.filter(t=>!/instrumental$/i.test(t.name)),pair=tracks.length===2&&isolated.length===1&&/vocals$/i.test(isolated[0].name);if(!pair&&isolated.length!==4&&isolated.length!==6)throw Error('Validation requires all isolated stems, or vocals plus instrumental.');const summed=pair?tracks:isolated;let err=0,sig=0;for(let i=0;i<frames;i++)for(let c=0;c<2;c++){let v=0;for(const t of summed)v+=t.w.readAt(i,c);const x=input.readAt(i,input.channels===1?0:c);err+=(v-x)**2;sig+=x*x;}if(err>0&&sig>0)residualDb=10*Math.log10(err/sig);}
  return {kind,shapeAndFinite:true,metrics,residualRelativeDb:residualDb,note:'Runtime smoke check only. Reconstruction residual does not measure separation quality; no quality pass is inferred.'};
 }
 return {region,history,preview,applyRegions,fingerprint,project,readProject,gains,validateModelOutput};
})(typeof module!=='undefined'&&module.exports?require('./analyzer.js'):root.TLAudio,typeof module!=='undefined'&&module.exports?require('./tools.js'):root.TLTools,typeof module!=='undefined'&&module.exports?require('./studio.js'):root.TLStudio);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLWorkstation=api;})(typeof globalThis!=='undefined'?globalThis:this);
