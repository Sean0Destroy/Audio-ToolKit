/* PCM frame adapter for DeepFilterNet3: 48 kHz, 480-sample frames, mono or stereo. */
(function(root){const api=(function speechFactory(audio,tools,stems){
 'use strict';
 const RATE=48000,HOP=480,DELAY=1440; // the engine's output lags its input by three frames
 function prepare(buffer){
  const w=audio.openWav(buffer,256*1048576);if(w.sampleRate<8000||w.sampleRate>96000||w.frames/w.sampleRate>600)throw Error('Speech cleanup supports 8–96 kHz WAV, up to 10 minutes / 256 MiB.');
  // Stereo stays stereo; anything wider is downmixed.
  const count=w.channels===2?2:1,samples=Array.from({length:count},()=>new Float32Array(w.frames));let peak=0;
  for(let i=0;i<w.frames;i++)for(let c=0;c<w.channels;c++){const x=w.readAt(i,c);if(!Number.isFinite(x))throw Error('Nonfinite speech input.');if(count===w.channels)samples[c][i]=x;else samples[0][i]+=x/w.channels;}
  for(const s of samples)for(let i=0;i<s.length;i++)peak=Math.max(peak,Math.abs(s[i]));
  const gain=peak>1?1/peak:1;if(gain<1)for(const s of samples)for(let i=0;i<s.length;i++)s[i]*=gain;
  if(count===2&&samples[0].every((v,i)=>v===samples[1][i]))samples[1]=samples[0];
  const to48k=s=>stems.resample(s,w.sampleRate,RATE),first=to48k(samples[0]);
  return {samples:samples.map((s,c)=>c&&s!==samples[0]?to48k(s):first),sourceRate:w.sampleRate,sourceChannels:w.channels,gain};
 }
 function process(input,engine,{onProgress=()=>{}}={}){
  const {samples,gain}=input,n=samples?.[0]?.length;
  if(!n||samples.length>2||samples.some(s=>!(s instanceof Float32Array)||s.length!==n)||n>RATE*600+1||!Number.isFinite(gain)||gain<=0||!engine||typeof engine.create!=='function')throw Error('Invalid speech processing input.');
  const blocks=Math.ceil((n+DELAY)/HOP),frame=new Float32Array(HOP),done=new Map(),channels=new Set(samples).size;
  for(const x of samples){
   if(done.has(x))continue;
   const out=new Float32Array(n),state=engine.create();
   try{
    if(state.frameLength!==HOP)throw Error('Incompatible speech processor frame.');
    for(let b=0;b<blocks;b++){
     frame.fill(0);if(b*HOP<n)frame.set(x.subarray(b*HOP,(b+1)*HOP));
     const y=state.process(frame);if(!(y instanceof Float32Array)||y.length!==HOP)throw Error('Incompatible speech processor frame.');
     for(let i=0;i<HOP;i++){if(!Number.isFinite(y[i]))throw Error('Nonfinite speech model output.');const pos=b*HOP+i-DELAY;if(pos>=0&&pos<n)out[pos]=y[i]/gain;}
     if(b%256===0||b===blocks-1)onProgress(done.size*blocks+b+1,channels*blocks);
    }
   }finally{state.destroy();}
   done.set(x,out);
  }
  const out=samples.map(x=>done.get(x)),encoded=tools.packFloatWav({frames:n,channels:out.length,sampleRate:RATE,readAt:(i,c)=>out[c][i]});
  return {parts:encoded.parts,sampleRate:RATE,channels:out.length,frames:n,sourceRate:input.sourceRate,sourceChannels:input.sourceChannels,outOfRangeSamples:encoded.outOfRangeSamples,note:'DeepFilterNet3 speech noise suppression; 48 kHz float WAV. It is made for speech: music and other wanted sounds may be removed.'};
 }
 return {RATE,prepare,process};
})(typeof module!=='undefined'&&module.exports?require('./analyzer.js'):root.TLAudio,typeof module!=='undefined'&&module.exports?require('./tools.js'):root.TLTools,typeof module!=='undefined'&&module.exports?require('./stems.js'):root.TLStems);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLSpeech=api;})(typeof globalThis!=='undefined'?globalThis:this);
