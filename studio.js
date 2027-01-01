/* Original advanced restoration workflows. */
(function(root){const api=(function factory(audio,tools){
 'use strict';
 const MODES=['dehum','declick','decrackle','declip','denoise','deess','dialogue','tail','spectral-region','reduce-center'];
 const MAX_SAMPLES=15000000;
 const presets={
  'voice-cleanup':[{mode:'declick',amount:.65,sensitivity:3},{mode:'dialogue',amount:.5},{mode:'deess',amount:.6,essThreshold:-24,essReduction:6}],
  'electrical-hum':[{mode:'dehum',amount:1,mainsHz:60,harmonics:4,q:35}],
  'light-crackle':[{mode:'decrackle',amount:.6,sensitivity:3}],
  'clipped-take':[{mode:'declip',amount:.7,clipLevel:.98,clipMax:32}]
 };
 // The same limits tools.repair() and tools.restore() enforce, so a bad preset fails on load.
 const RANGES={mainsHz:[50,60],harmonics:[1,12,true],q:[5,100],sensitivity:[1,8],clipLevel:[.1,1],clipMax:[2,256,true],noiseStart:[0,600],noiseEnd:[0,600],maxReductionDb:[0,40],essThreshold:[-60,0],essReduction:[0,24],start:[0,600],end:[0,600],bandLow:[0,96000],bandHigh:[0,96000],bandReduction:[0,60]};
 function validateChain(stages){
  if(!Array.isArray(stages)||stages.length<1||stages.length>8)throw Error('Choose 1–8 repair stages.');
  return stages.map(s=>{
   if(!s||!MODES.includes(s.mode)||typeof s.amount!=='number'||!Number.isFinite(s.amount)||s.amount<0||s.amount>1)throw Error('Invalid repair stage.');
   const out={mode:s.mode,amount:s.amount};
   const keys={dehum:['mainsHz','harmonics','q'],declick:['sensitivity'],decrackle:['sensitivity'],declip:['clipLevel','clipMax'],denoise:['noiseStart','noiseEnd','maxReductionDb'],deess:['essThreshold','essReduction'],'spectral-region':['start','end','bandLow','bandHigh','bandReduction']};
   for(const key of keys[s.mode]||[])if(s[key]!==undefined){const [min,max,whole]=RANGES[key];if(typeof s[key]!=='number'||!Number.isFinite(s[key])||s[key]<min||s[key]>max||whole&&!Number.isInteger(s[key])||key==='mainsHz'&&s[key]!==50&&s[key]!==60)throw Error('Invalid stage setting '+key);out[key]=s[key];}
   // A side left out takes the default of tools.restore() and tools.repair().
   if((out.noiseEnd??.5)<=(out.noiseStart??0)||out.end<=(out.start??0)||(out.bandHigh??4000)<=(out.bandLow??500))throw Error('Invalid stage range.');
   return out;
  });
 }
 function analyzeRepair(buffer){
  const w=audio.openWav(buffer),{frames,channels,sampleRate:rate}=w;
  if(frames*channels>MAX_SAMPLES||rate<8000||rate>192000)throw Error('Repair scan supports 15 million channel samples at 8–192 kHz.');
  let peak=0,square=0,rail=0,plateaus=0,clicks=0;const dc=[];
  for(let c=0;c<channels;c++){
   let sum=0,run=0,sign=0;
   for(let i=0;i<frames;i++){
    const v=w.readAt(i,c);if(!Number.isFinite(v))throw Error('Nonfinite source sample.');
    peak=Math.max(peak,Math.abs(v));square+=v*v;sum+=v;
    if(Math.abs(v)>=.98){rail++;if(Math.sign(v)===sign)run++;else{if(run>=2)plateaus++;run=1;sign=Math.sign(v);}}else{if(run>=2)plateaus++;run=0;sign=0;}
    if(i>=2&&i<frames-2){
     const a=w.readAt(i-2,c),b=w.readAt(i-1,c),d=w.readAt(i+1,c),e=w.readAt(i+2,c),base=Math.max(.002,Math.abs(b-a),Math.abs(e-d),Math.abs(d-b)/2);
     if(Math.abs(v-(b+d)/2)>Math.max(.02,7*base)&&Math.abs(v-b)>4*base&&Math.abs(v-d)>4*base)clicks++;
    }
   }
   if(run>=2)plateaus++;dc.push(sum/frames);
  }
  // Sample a bounded number of 0.5 s windows; compare candidate mains tones with nearby bins.
  const n=Math.min(frames,Math.round(rate*.5)),hum=[];
  if(n>=rate*.25){
   const count=Math.min(6,1+Math.floor((frames-n)/n)),freqs=[50,60];
   function energy(c,start,freq){
    const omega=2*Math.PI*freq/rate,k=2*Math.cos(omega);let s0=0,s1=0;
    for(let i=0;i<n;i++){const v=w.readAt(start+i,c)*(.5-.5*Math.cos(2*Math.PI*i/n)),s=v+k*s0-s1;s1=s0;s0=s;}
    return Math.max(0,s0*s0+s1*s1-k*s0*s1)/(n*.25)**2;
   }
   for(const hz of freqs){let p=0,b=0;
    for(let i=0;i<count;i++){const start=count===1?Math.floor((frames-n)/2):Math.round(i*(frames-n)/(count-1));for(let c=0;c<channels;c++){p+=energy(c,start,hz);b+=(energy(c,start,hz-8)+energy(c,start,hz+8))/2;}}
    const amp=Math.sqrt(p/(count*channels)),prominence=10*Math.log10(Math.max(p,1e-24)/Math.max(b,1e-24));hum.push({hz,amplitude:amp,prominenceDb:prominence});
   }
  }
  const suggested=[],notes=[];
  if(plateaus>0){suggested.push({mode:'declip',amount:.65,clipLevel:.98,clipMax:32});notes.push('Possible clipped plateaus; inspect before repair. Loud music can also trigger this check.');}
  if(clicks>0){suggested.push({mode:'declick',amount:.65,sensitivity:2});notes.push('One-sample spikes found; the scan does not count wider clicks. Verify they are not wanted transients.');}
  const strongest=hum.sort((x,y)=>y.amplitude-x.amplitude)[0];
  if(strongest&&strongest.amplitude>.002&&strongest.prominenceDb>=14){suggested.push({mode:'dehum',amount:.75,mainsHz:strongest.hz,harmonics:3,q:35});notes.push('Prominent '+strongest.hz+' Hz tone; could be mains hum or musical content.');}
  if(dc.some(x=>Math.abs(x)>.01))notes.push('DC offset detected; dialogue preset contains a high-pass filter, but it is not a transparent DC-only correction.');
  notes.push('Noise-only references, de-essing, dereverberation and voice identity cannot be reliably inferred by this scan. No processing has been applied.');
  const db=x=>x>0?20*Math.log10(x):null;
  return {sampleRate:rate,channels,frames,durationSeconds:frames/rate,peakDbfs:db(peak),rmsDbfs:db(Math.sqrt(square/(frames*channels))),railCandidates:rail,plateauCandidates:plateaus,clickCandidates:clicks,dcOffset:dc,hum,suggested,notes};
 }
 function chain(buffer,stages,{onProgress=()=>{}}={}){
  const validated=validateChain(stages),w=audio.openWav(buffer);
  if(w.frames*w.channels>MAX_SAMPLES)throw Error('Chain exceeds 15 million channel samples.');
  let current=buffer;const reports=[];
  for(let i=0;i<validated.length;i++){
   const opts=validated[i];onProgress(i,validated.length,opts.mode);
   const r=['denoise','reduce-center'].includes(opts.mode)?tools.restore(current,opts):tools.repair(current,opts);
   if(!r.outputs?.[0]?.buffer)throw Error('Repair stage did not produce audio.');
   current=r.outputs[0].buffer;reports.push({stage:i+1,settings:opts,note:r.note,edits:r.edits??null,skipped:r.skipped??null,outOfRangeSamples:r.outputs[0].outOfRangeSamples});
  }
  onProgress(validated.length,validated.length,'complete');
  // Only clipped-peak repair raises peaks on purpose. The chain is lowered once, here, not at every stage.
  let peak=0,output=audio.openWav(current);
  if(validated.some(s=>s.mode==='declip'))for(let i=0;i<output.frames;i++)for(let c=0;c<output.channels;c++)peak=Math.max(peak,Math.abs(output.readAt(i,c)));
  const {gain,loweredDb,loweredNote}=tools.lowering(peak,'The result was');
  if(gain<1){const made=output;current=tools.encode({frames:made.frames,sampleRate:made.sampleRate,channels:made.channels,readAt:(i,c)=>made.readAt(i,c)*gain},'wav32f').buffer;output=audio.openWav(current);}
  if(output.frames!==w.frames||output.sampleRate!==w.sampleRate||output.channels!==w.channels)throw Error('Chain changed source alignment unexpectedly.');
  return {buffer:current,frames:w.frames,sampleRate:w.sampleRate,channels:w.channels,stages:reports,loweredDb,loweredNote,note:'Ordered, non-destructive heuristic repair. Each stage receives the previous stage output. Listen before accepting.'+(loweredNote&&' '+loweredNote)};
 }
 function mixer(tracks,{format='pcm24',headroomDb=-1,normalize=false}={}){
  if(!Array.isArray(tracks)||tracks.length<1||tracks.length>8||!['pcm16','pcm24','float32'].includes(format)||typeof normalize!=='boolean'||!Number.isFinite(headroomDb)||headroomDb< -24||headroomDb>0)throw Error('Invalid mixer settings.');
  if(tracks.reduce((n,t)=>n+(t.buffer?.byteLength||0),0)>384*1048576)throw Error('Mixer input exceeds 384 MiB.');
  const list=tracks.map(t=>{if(!Number.isFinite(t.gainDb)||t.gainDb< -60||t.gainDb>12||!Number.isFinite(t.pan)||Math.abs(t.pan)>1)throw Error('Invalid stem fader or pan.');
   const w=audio.openWav(t.buffer,256*1048576);if(w.sampleRate<8000||w.sampleRate>192000||w.frames/w.sampleRate>600)throw Error('Mixer accepts aligned WAVs up to ten minutes.');
   // Stereo balance: preserve both channels at center. Mono: equal-power panning.
   const gain=10**(t.gainDb/20),p=t.pan,L=w.channels===1?Math.cos((p+1)*Math.PI/4):Math.sqrt(1-Math.max(0,p)),R=w.channels===1?Math.sin((p+1)*Math.PI/4):Math.sqrt(1-Math.max(0,-p));
   return {...t,w,left:gain*L,right:gain*R};});
  const {frames,sampleRate}=list[0].w;if(list.some(t=>t.w.frames!==frames||t.w.sampleRate!==sampleRate))throw Error('Stems must have identical sample rate and frame count; align them in a DAW first.');
  const solo=list.some(t=>t.solo&&!t.mute),active=list.filter(t=>!t.mute&&(!solo||t.solo));
  const width=format==='pcm16'?2:format==='pcm24'?3:4,len=frames*2*width,header=format==='float32'?56:44;
  if(len+header>128*1048576)throw Error('Mix exceeds 128 MiB output budget; choose a smaller bit depth or shorter clip.');
  function sample(i,c){let v=0;for(const t of active){const x=t.w.readAt(i,t.w.channels===1?0:c);if(!Number.isFinite(x))throw Error('Nonfinite active stem sample.');v+=x*(c?t.right:t.left);}return v;}
  let peak=0;for(let i=0;i<frames;i++)for(let c=0;c<2;c++)peak=Math.max(peak,Math.abs(sample(i,c)));
  const target=10**(headroomDb/20),scale=peak>0&&(normalize||peak>target)?target/peak:1;
  const b=new ArrayBuffer(header+len),d=new DataView(b),word=(p,s)=>{for(let i=0;i<s.length;i++)d.setUint8(p+i,s.charCodeAt(i));};
  word(0,'RIFF');d.setUint32(4,b.byteLength-8,true);word(8,'WAVE');word(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,format==='float32'?3:1,true);d.setUint16(22,2,true);d.setUint32(24,sampleRate,true);d.setUint32(28,sampleRate*2*width,true);d.setUint16(32,2*width,true);d.setUint16(34,width*8,true);
  if(format==='float32'){word(36,'fact');d.setUint32(40,4,true);d.setUint32(44,frames,true);word(48,'data');d.setUint32(52,len,true);}else{word(36,'data');d.setUint32(40,len,true);}
  let saturated=0;
  for(let i=0,p=header;i<frames;i++)for(let c=0;c<2;c++,p+=width){const v=sample(i,c)*scale;if(format==='float32'){d.setFloat32(p,v,true);continue;}const full=2**(width*8-1),q=Math.round(v*full),x=Math.max(-full,Math.min(full-1,q));if(q!==x)saturated++;if(width===2)d.setInt16(p,x,true);else{d.setUint8(p,x);d.setUint8(p+1,x>>8);d.setUint8(p+2,x>>16);}}
  return {buffer:b,frames,sampleRate,format,activeTracks:active.length,sourcePeakDbfs:peak?20*Math.log10(peak):null,appliedGainDb:20*Math.log10(scale),saturatedSamples:saturated,note:'Offline mix with common peak-headroom scaling; not a limiter or true-peak guarantee.'};
 }
 return {presets,MODES,validateChain,analyzeRepair,chain,mixer};
})(typeof module!=='undefined'&&module.exports?require('./analyzer.js'):root.TLAudio,typeof module!=='undefined'&&module.exports?require('./tools.js'):root.TLTools);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLStudio=api;})(typeof globalThis!=='undefined'?globalThis:this);
