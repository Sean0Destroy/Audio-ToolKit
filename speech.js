/* Original PCM frame adapter for GTCRN. */
(function(root){const api=(function speechFactory(audio,tools,stems){
 'use strict';
 function prepare(buffer){
  const w=audio.openWav(buffer,256*1048576);if(w.sampleRate<8000||w.sampleRate>96000||w.frames/w.sampleRate>600)throw Error('Speech preview supports 8–96 kHz WAV, up to 10 minutes / 256 MiB.');
  const mono=new Float32Array(w.frames);let peak=0;
  for(let i=0;i<w.frames;i++){let v=0;for(let c=0;c<w.channels;c++){const x=w.readAt(i,c);if(!Number.isFinite(x))throw Error('Nonfinite speech input.');v+=x/w.channels;}mono[i]=v;peak=Math.max(peak,Math.abs(v));}
  const gain=peak>1?1/peak:1;if(gain<1)for(let i=0;i<mono.length;i++)mono[i]*=gain;
  return {samples:stems.resample(mono,w.sampleRate,16000),sourceRate:w.sampleRate,sourceChannels:w.channels,gain};
 }
 function process(input,processor,{onProgress=()=>{}}={}){
  if(!(input.samples instanceof Float32Array)||!input.samples.length||input.samples.length>16000*600||!Number.isFinite(input.gain)||input.gain<=0||!processor||typeof processor.process!=='function')throw Error('Invalid speech processing input.');
  const hop=256,n=input.samples.length,blocks=Math.ceil(n/hop),out=new Float32Array(n),frame=new Float32Array(hop);
  // The upstream 512-point STFT has a 256-sample hop; feed a final zero hop
  // and remove the initial hop. Timing compensation needs real-model parity testing.
  for(let b=0;b<=blocks;b++){
   frame.fill(0);if(b<blocks)frame.set(input.samples.subarray(b*hop,(b+1)*hop));
   const y=processor.process(frame);if(!(y instanceof Float32Array)||y.length!==hop)throw Error('Incompatible speech processor frame.');
   for(let i=0;i<hop;i++){if(!Number.isFinite(y[i]))throw Error('Nonfinite speech model output.');const pos=(b-1)*hop+i;if(pos>=0&&pos<n)out[pos]=y[i]/input.gain;}
   if(b%128===0||b===blocks)onProgress(b,blocks);
  }
  const encoded=tools.encode({frames:n,channels:1,sampleRate:16000,readAt:i=>out[i]},'wav32f');
  return {buffer:encoded.buffer,sampleRate:16000,channels:1,frames:n,sourceRate:input.sourceRate,sourceChannels:input.sourceChannels,outOfRangeSamples:encoded.outOfRangeSamples,note:'GTCRN speech noise suppression; mono 16 kHz output. Approximate one-hop compensation; actual model quality/timing unverified. Not speaker identification, blind dereverberation or music mastering.'};
 }
 return {prepare,process};
})(typeof module!=='undefined'&&module.exports?require('./analyzer.js'):root.TLAudio,typeof module!=='undefined'&&module.exports?require('./tools.js'):root.TLTools,typeof module!=='undefined'&&module.exports?require('./stems.js'):root.TLStems);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLSpeech=api;})(typeof globalThis!=='undefined'?globalThis:this);
