/* Signal processing around the Mel-Band RoFormer vocal model. The graph takes and returns a spectrogram, so the
   STFT, inverse STFT and segment blending are done here. They follow torch.stft/istft and the generic demix() of
   ZFTurbo/Music-Source-Separation-Training (MIT) at 84b1eac, with num_overlap 2. */
(function(root){const api=(function dspFactory(){
 'use strict';
 const N=2048,HOP=441,BINS=N/2+1,SEGMENT=352800,FRAMES=1+SEGMENT/HOP,STEP=SEGMENT/2,FADE=SEGMENT/10,BORDER=SEGMENT-STEP;
 const hann=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/N));
 const cos=Float64Array.from({length:N/2},(_,i)=>Math.cos(2*Math.PI*i/N)),sin=Float64Array.from({length:N/2},(_,i)=>Math.sin(2*Math.PI*i/N));
 const flip=Uint16Array.from({length:N},(_,i)=>{let r=0;for(let bit=0;bit<11;bit++)r|=((i>>bit)&1)<<(10-bit);return r;});
 // In-place radix-2 FFT of N points. sign -1 is forward, +1 is inverse without the 1/N.
 function fft(re,im,sign){
  for(let i=0;i<N;i++){const j=flip[i];if(j>i){let t=re[i];re[i]=re[j];re[j]=t;t=im[i];im[i]=im[j];im[j]=t;}}
  for(let size=2;size<=N;size*=2){const half=size/2,step=N/size;
   for(let start=0;start<N;start+=size)for(let k=0;k<half;k++){
    const a=start+k,b=a+half,wr=cos[k*step],wi=sign*sin[k*step],tr=re[b]*wr-im[b]*wi,ti=re[b]*wi+im[b]*wr;
    re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;
   }
  }
 }
 // Where index i of a reflected signal of length n comes from (no repeated edge sample).
 const mirror=(i,n)=>{if(n===1)return 0;const period=2*(n-1);i=((i%period)+period)%period;return i<n?i:period-i;};
 // Two channels of SEGMENT samples to [1, 4, 1025, 801]: left real, left imaginary, right real, right imaginary.
 function stft(left,right){
  const out=new Float32Array(4*BINS*FRAMES),re=new Float64Array(N),im=new Float64Array(N);
  [left,right].forEach((x,channel)=>{
   if(x.length!==SEGMENT)throw Error('A segment has the wrong length.');
   for(let f=0;f<FRAMES;f++){
    const from=f*HOP-N/2;
    for(let i=0;i<N;i++){re[i]=x[mirror(from+i,SEGMENT)]*hann[i];im[i]=0;}
    fft(re,im,-1);
    for(let b=0;b<BINS;b++){out[2*channel*BINS*FRAMES+b*FRAMES+f]=re[b];out[(2*channel+1)*BINS*FRAMES+b*FRAMES+f]=im[b];}
   }
  });
  return out;
 }
 // Back to two channels of SEGMENT samples: windowed overlap-add divided by the summed squared window.
 function istft(spec){
  if(spec.length!==4*BINS*FRAMES)throw Error('The model returned a spectrogram of the wrong size.');
  const re=new Float64Array(N),im=new Float64Array(N),total=SEGMENT+N,weight=new Float64Array(total);
  for(let f=0;f<FRAMES;f++)for(let i=0;i<N;i++)weight[f*HOP+i]+=hann[i]*hann[i];
  return [0,1].map(channel=>{
   const sum=new Float64Array(total),a=2*channel*BINS*FRAMES,b=a+BINS*FRAMES;
   for(let f=0;f<FRAMES;f++){
    for(let k=0;k<BINS;k++){re[k]=spec[a+k*FRAMES+f];im[k]=spec[b+k*FRAMES+f];}
    im[0]=0;im[N/2]=0;for(let k=1;k<N/2;k++){re[N-k]=re[k];im[N-k]=-im[k];}
    fft(re,im,1);
    for(let i=0;i<N;i++)sum[f*HOP+i]+=re[i]/N*hann[i];
   }
   const out=new Float32Array(SEGMENT);for(let i=0;i<SEGMENT;i++)out[i]=sum[i+N/2]/weight[i+N/2];return out;
  });
 }
 // Which segments a recording of `frames` samples is cut into.
 function plan(frames){
  const border=frames>2*BORDER?BORDER:0,length=frames+2*border,starts=[];
  for(let i=0;i<length;i+=STEP)starts.push(i);
  return {border,length,starts};
 }
 // Runs `vocals(left, right) -> [left, right]` over the whole recording and blends the segments.
 async function demix(mix,vocals,onProgress=()=>{}){
  const frames=mix[0].length,{border,length,starts}=plan(frames);
  const padded=mix.map(x=>{if(!border)return x;const y=new Float32Array(length);for(let i=0;i<length;i++)y[i]=x[mirror(i-border,frames)];return y;});
  const sum=[new Float32Array(length),new Float32Array(length)],weight=new Float32Array(length);
  for(let s=0;s<starts.length;s++){
   onProgress(s,starts.length);
   const start=starts[s],count=Math.min(SEGMENT,length-start);
   const part=padded.map(x=>{const y=new Float32Array(SEGMENT);y.set(x.subarray(start,start+count));
    // A short last piece is reflected to fill the segment, or left silent when it is under half of one.
    if(count<SEGMENT&&count>SEGMENT/2)for(let i=count;i<SEGMENT;i++)y[i]=y[mirror(i,count)];
    return y;});
   const out=await vocals(part[0],part[1]);
   for(let i=0;i<count;i++){
    const fadeIn=s>0&&i<FADE?i/(FADE-1):1,fadeOut=s<starts.length-1&&i>=SEGMENT-FADE?(SEGMENT-1-i)/(FADE-1):1,w=Math.min(fadeIn,fadeOut);
    weight[start+i]+=w;for(let c=0;c<2;c++){const v=out[c][i];if(!Number.isFinite(v))throw Error('The model produced invalid numbers.');sum[c][start+i]+=v*w;}
   }
   onProgress(s+1,starts.length);
  }
  return sum.map(x=>{const y=new Float32Array(frames);for(let i=0;i<frames;i++)y[i]=weight[i+border]>0?x[i+border]/weight[i+border]:0;return y;});
 }
 return {N,HOP,BINS,SEGMENT,FRAMES,STEP,FADE,BORDER,fft,mirror,stft,istft,plan,demix};
})();if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLRoformerDSP=api;})(typeof globalThis!=='undefined'?globalThis:this);
