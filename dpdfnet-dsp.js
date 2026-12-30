/* Signal processing around DPDFNet (Ceva-IP, Apache-2.0), following its reference package: 20 ms frames every 10 ms,
   a Vorbis window, one frame per model run with the state carried over, and the output moved back by 40 ms. */
(function(root){const api=(function dpdfFactory(){
 'use strict';
 const WIN=960,HOP=480,BINS=WIN/2+1;
 const window=Float64Array.from({length:WIN},(_,i)=>{const s=Math.sin(.5*Math.PI*(i+.5)/(WIN/2));return Math.sin(.5*Math.PI*s*s);});
 const cos=Float64Array.from({length:WIN},(_,i)=>Math.cos(2*Math.PI*i/WIN)),sin=Float64Array.from({length:WIN},(_,i)=>Math.sin(2*Math.PI*i/WIN));
 // 960 is not a power of two, so it is split into 15 interleaved 64-point FFTs and then combined.
 const SPLIT=15,SIZE=WIN/SPLIT;
 function dft(re,im,sign,outRe,outIm){
  const pre=new Float64Array(SPLIT*SIZE),pim=new Float64Array(SPLIT*SIZE);
  for(let p=0;p<SPLIT;p++){
   const r=pre.subarray(p*SIZE,(p+1)*SIZE),m=pim.subarray(p*SIZE,(p+1)*SIZE);
   for(let i=0;i<SIZE;i++){let j=0;for(let bit=0;bit<6;bit++)j|=((i>>bit)&1)<<(5-bit);r[j]=re[i*SPLIT+p];m[j]=im[i*SPLIT+p];}
   for(let size=2;size<=SIZE;size*=2){const half=size/2,step=WIN/size;
    for(let start=0;start<SIZE;start+=size)for(let k=0;k<half;k++){
     const a=start+k,b=a+half,wr=cos[k*step],wi=sign*sin[k*step],tr=r[b]*wr-m[b]*wi,ti=r[b]*wi+m[b]*wr;
     r[b]=r[a]-tr;m[b]=m[a]-ti;r[a]+=tr;m[a]+=ti;
    }
   }
  }
  for(let k=0;k<outRe.length;k++){
   let x=0,y=0;
   for(let p=0;p<SPLIT;p++){const t=(k*p)%WIN,wr=cos[t],wi=sign*sin[t],at=p*SIZE+k%SIZE;x+=pre[at]*wr-pim[at]*wi;y+=pre[at]*wi+pim[at]*wr;}
   outRe[k]=x;outIm[k]=y;
  }
 }
 // The model file keeps its starting state in ONNX metadata (ModelProto field 14), which the web runtime does not show.
 function metadata(bytes){
  const u=new Uint8Array(bytes),text=new TextDecoder(),found={};let at=0;
  const varint=()=>{let v=0,scale=1,b;do{if(at>=u.length)throw Error('Damaged model file.');b=u[at++];v+=(b&127)*scale;scale*=128;}while(b&128);return v;};
  while(at<u.length){
   const tag=varint(),wire=tag&7;
   if(wire===0){varint();continue;}if(wire===1){at+=8;continue;}if(wire===5){at+=4;continue;}if(wire!==2)throw Error('Damaged model file.');
   const length=varint(),end=at+length;
   if(Math.floor(tag/8)===14){let key='',value='';while(at<end){const inner=varint(),n=varint(),s=text.decode(u.subarray(at,at+n));at+=n;if(inner>>3===1)key=s;else value=s;}found[key]=value;}
   at=end;
  }
  return found;
 }
 function initialState(meta){
  const size=Number(meta.state_size),erb=Number(meta.erb_norm_state_size),spec=Number(meta.spec_norm_state_size),a=String(meta.erb_norm_init).split(',').map(Number),b=String(meta.spec_norm_init).split(',').map(Number);
  if(!(size>0)||a.length!==erb||b.length!==spec||erb+spec>size||![...a,...b].every(Number.isFinite))throw Error('The model is missing its starting state.');
  const state=new Float32Array(size);state.set(a,0);state.set(b,erb);return state;
 }
 // One channel at 48 kHz in, cleaned channel of the same length out. `step(frame [481 x re,im])` runs the model.
 async function enhance(x,step,onProgress=()=>{}){
  // Two windows of silence at the end so that moving the output back by two loses nothing.
  const length=x.length+2*WIN,frames=1+Math.floor(length/HOP),pad=WIN/2,out=new Float64Array((frames-1)*HOP+WIN),weight=new Float64Array(out.length);
  const mirror=i=>{const period=2*(length-1);i=((i%period)+period)%period;return i<length?i:period-i;},at=i=>i<x.length?x[i]:0;
  const re=new Float64Array(WIN),im=new Float64Array(WIN),sr=new Float64Array(BINS),si=new Float64Array(BINS),yr=new Float64Array(WIN),yi=new Float64Array(WIN);
  for(let f=0;f<frames;f++){
   for(let i=0;i<WIN;i++){re[i]=at(mirror(f*HOP-pad+i))*window[i];im[i]=0;}
   dft(re,im,-1,sr,si);
   const frame=new Float32Array(2*BINS);for(let k=0;k<BINS;k++){frame[2*k]=sr[k];frame[2*k+1]=si[k];}
   const cleaned=await step(frame);
   if(!cleaned||cleaned.length!==2*BINS)throw Error('The model returned a frame of the wrong size.');
   for(let k=0;k<BINS;k++){re[k]=cleaned[2*k];im[k]=cleaned[2*k+1];if(!Number.isFinite(re[k])||!Number.isFinite(im[k]))throw Error('The model produced invalid numbers.');}
   im[0]=0;im[WIN/2]=0;for(let k=1;k<WIN/2;k++){re[WIN-k]=re[k];im[WIN-k]=-im[k];}
   dft(re,im,1,yr,yi);
   for(let i=0;i<WIN;i++){out[f*HOP+i]+=yr[i]/WIN*window[i];weight[f*HOP+i]+=window[i]*window[i];}
   onProgress(f+1,frames);
  }
  const result=new Float32Array(x.length);for(let i=0;i<x.length;i++){const j=pad+2*WIN+i;result[i]=weight[j]>1e-12?out[j]/weight[j]:0;}
  return result;
 }
 return {WIN,HOP,BINS,window,dft,metadata,initialState,enhance};
})();if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLDpdfDSP=api;})(typeof globalThis!=='undefined'?globalThis:this);
