/* Original reference-based SI-SDR evaluation. See Le Roux et al., ICASSP 2019. */
(function(root){const api=(function qualityFactory(audio){
 'use strict';
 function compare(clean,estimated,mixture=null,{offsetSamples=0}={}){
  const ref=audio.openWav(clean),est=audio.openWav(estimated),mix=mixture?audio.openWav(mixture):null;
  if(!Number.isSafeInteger(offsetSamples)||Math.abs(offsetSamples)>ref.sampleRate*2)throw Error('Offset must be an integer within ±2 seconds.');
  if(est.sampleRate!==ref.sampleRate||est.channels!==ref.channels||mix&&(mix.sampleRate!==ref.sampleRate||mix.channels!==ref.channels||mix.frames!==ref.frames))throw Error('Use aligned WAVs with identical sample rate and channel count; mixture must match clean reference length.');
  const first=Math.max(0,-offsetSamples),last=Math.min(ref.frames,est.frames-offsetSamples),n=last-first;
  if(n<Math.max(2,Math.floor(ref.sampleRate*.05))||n*ref.channels>15000000)throw Error('Comparison needs at least 50 ms of overlap, at most 15 million channel samples.');
  // Do not silently score a tiny shared portion of otherwise unrelated files.
  if(n<.9*ref.frames||n<.9*est.frames)throw Error('Less than 90% shared duration. Trim and align before comparison.');
  const sample=(w,i,c)=>{const v=w.readAt(i,c);if(!Number.isFinite(v))throw Error('Nonfinite sample.');return v;};
  const measures=(w,shift)=>{
   let ss=0,yy=0,sy=0,rawError=0,rawSignal=0,peak=0,clipped=0;
   for(let c=0;c<ref.channels;c++){let sm=0,ym=0;for(let i=first;i<last;i++){sm+=sample(ref,i,c);ym+=sample(w,i+shift,c);}sm/=n;ym/=n;for(let i=first;i<last;i++){const a=sample(ref,i,c),b=sample(w,i+shift,c),s=a-sm,y=b-ym;ss+=s*s;yy+=y*y;sy+=s*y;rawSignal+=a*a;rawError+=(a-b)**2;peak=Math.max(peak,Math.abs(b));if(Math.abs(b)>1)clipped++;}}
   if(ss<=1e-20)throw Error('Reference is silent or constant after DC removal; SI-SDR is undefined.');
   const alpha=sy/ss,target=alpha*alpha*ss;
   let residual=0;
   for(let c=0;c<ref.channels;c++){let sm=0,ym=0;for(let i=first;i<last;i++){sm+=sample(ref,i,c);ym+=sample(w,i+shift,c);}sm/=n;ym/=n;for(let i=first;i<last;i++)residual+=(sample(w,i+shift,c)-ym-alpha*(sample(ref,i,c)-sm))**2;}
   const metric=(a,b)=>a<=1e-20?{db:null,state:b<=1e-20?'undefined':'negative-infinity'}:b<=Math.max(1e-20,a*1e-14)?{db:null,state:'perfect-or-below-numerical-floor'}:{db:10*Math.log10(a/b),state:'finite'};
   return {siSdr:metric(target,residual),unscaledSnr:metric(rawSignal,rawError),gainProjection:alpha,peak,rms:Math.sqrt(yy/(n*ref.channels)),overRangeSamples:clipped};
  };
  const result=measures(est,offsetSamples),baseline=mix?measures(mix,0):null,improvement=baseline?.siSdr.state==='finite'&&result.siSdr.state==='finite'?result.siSdr.db-baseline.siSdr.db:null;
  return {framesCompared:n,rate:ref.sampleRate,channels:ref.channels,offsetSamples,estimate:result,mixture:baseline,siSdrImprovementDb:improvement,note:'DC-centered scale-invariant SDR against an explicitly supplied clean reference; one shared scale across channels. Manual sample offset only. Not perceptual quality, identity, or an automatic pass/fail. Reference must be the true isolated source, not the mixture.'};
 }
 return {compare};
})(typeof module!=='undefined'&&module.exports?require('./analyzer.js'):root.TLAudio);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLQuality=api;})(typeof globalThis!=='undefined'?globalThis:this);
