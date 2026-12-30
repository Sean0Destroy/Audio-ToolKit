importScripts('analyzer.js','tools.js','editor.js');
function overview(buffer){
 const w=TLAudio.openWav(buffer),cols=960,wave=Array.from({length:w.channels},()=>new Float32Array(cols*2));
 for(let c=0;c<w.channels;c++)for(let x=0;x<cols;x++){const a=Math.min(w.frames-1,Math.floor(x*w.frames/cols)),b=Math.min(w.frames,Math.max(a+1,Math.floor((x+1)*w.frames/cols)));let lo=Infinity,hi=-Infinity;for(let i=a;i<b;i++){const v=w.readAt(i,c);if(!Number.isFinite(v))throw Error('Nonfinite waveform sample.');lo=Math.min(lo,v);hi=Math.max(hi,v);}wave[c][x*2]=lo;wave[c][x*2+1]=hi;}return wave;
}
self.onmessage=async e=>{try{
 const m=e.data;if(!m.file||m.file.size>128*1048576)throw Error('Choose a WAV up to 128 MiB.');
 const source=await m.file.arrayBuffer(),meta=TLEditor.source(source);
 const fingerprint=async()=>{if(!self.crypto?.subtle)throw Error('Use HTTPS or localhost for project source verification.');return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',source)),v=>v.toString(16).padStart(2,'0')).join('');};
 if(m.type==='load'||m.type==='render'){
  let sha256=m.type==='load'?await fingerprint():null;
  if(m.expect&&(m.expect.sha256!==sha256||m.expect.frames!==meta.frames||m.expect.channels!==meta.channels||m.expect.rate!==meta.rate))throw Error('Original source fingerprint or metadata mismatch.');
  const r=TLEditor.render(source,m.ops||[],{onProgress:(i,n,kind)=>self.postMessage({status:'Rendering '+kind+' · '+i+'/'+n})}),wave=overview(r.buffer);
  self.postMessage({result:{meta:{...meta,name:m.file.name,sha256},frames:r.frames,rate:r.rate,channels:r.channels,duration:r.duration,wave,blob:new Blob([r.buffer],{type:'audio/wav'})}},wave.map(x=>x.buffer));
 }else if(m.type==='export'||m.type==='audition'){
  const r=TLEditor.render(source,m.ops||[]),o=TLEditor.exportWav(r.buffer,m.options);self.postMessage({result:{blob:new Blob([o.buffer],{type:'audio/wav'}),outOfRangeSamples:o.outOfRangeSamples,dither:o.dither}});
 }else throw Error('Unknown editor job.');
}catch(err){self.postMessage({error:String(err.message||err)});}};