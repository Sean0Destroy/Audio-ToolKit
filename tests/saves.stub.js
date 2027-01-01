'use strict';
// Stands in for the large AI models and FFmpeg in tests/saves.browser.mjs: answers at once with a short sound,
// in the same messages the real workers send. The page's own code for showing and saving results is what is tested.
const rate=48000,frames=rate*2;
function pcm(big){
 const b=new ArrayBuffer(frames*2),d=new DataView(b);
 for(let i=0;i<frames;i++)d.setInt16(i*2,Math.round(9000*Math.sin(i*.0576)),!big);
 return new Uint8Array(b);
}
const text=(d,at,s)=>{for(let i=0;i<s.length;i++)d.setUint8(at+i,s.charCodeAt(i));};
function wav(){
 const d=new DataView(new ArrayBuffer(44));
 text(d,0,'RIFF');d.setUint32(4,36+frames*2,true);text(d,8,'WAVE');text(d,12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,rate,true);d.setUint32(28,rate*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);text(d,36,'data');d.setUint32(40,frames*2,true);
 return new Blob([d.buffer,pcm(false)],{type:'audio/wav'});
}
function aiff(){
 const d=new DataView(new ArrayBuffer(54));
 text(d,0,'FORM');d.setUint32(4,46+frames*2);text(d,8,'AIFF');text(d,12,'COMM');d.setUint32(16,18);d.setUint16(20,1);d.setUint32(22,frames);d.setUint16(26,16);d.setUint16(28,16383+15);d.setUint16(30,rate);text(d,38,'SSND');d.setUint32(42,8+frames*2);
 return new Blob([d.buffer,pcm(true)],{type:'audio/aiff'});
}
// A format this browser has no player for.
const unknown=type=>new Blob([new Uint8Array(4096).fill(7)],{type});

self.onmessage=event=>{
 const m=event.data,post=x=>self.postMessage(x),script=self.location.pathname.split('/').pop();
 if(m.type==='release')return post({type:'released'});
 const output=(name,blob=wav())=>({name,blob,bytes:blob.size,outOfRangeSamples:0,clippedSamples:0});
 if(script==='stem-worker.js'||script==='roformer-worker.js'){
  const names=m.model==='vocals'||script==='roformer-worker.js'?['vocals','instrumental']:m.rows===6?['vocals','drums','bass','guitar','piano','other']:['vocals','drums','bass','other'];
  return post({type:'done',meta:{frames,chunks:1,format:'pcm24',inputGain:1,loweredDb:0},outputs:names.map(n=>output(n))});
 }
 if(script==='media-worker.js'){
  if(m.type==='quality')return post({type:'report',report:{kind:'reference-quality',siSdrDb:12}});
  const profile=m.options?.profile||m.format,ext={aiff16:'aiff',aiff24:'aiff',caf:'caf',original:'wav',wav16:'wav',wav24:'wav'}[profile]||profile;
  const blob=ext==='aiff'?aiff():ext==='caf'?unknown('audio/x-caf'):wav(),file={ok:true,source:'a.wav',name:'a.'+ext,ext,label:profile,actual:{rate,channels:1,duration:2},plan:{ext,notes:[]},notes:[]};
  if(m.type==='extract')return post({type:'done',outputs:[output('audio.'+ext,blob)],report:file});
  return post({type:'done',outputs:[output(file.name,blob)],report:{successful:1,total:1,files:[file]}});
 }
 post({type:'done',outputs:[output(script==='restore-worker.js'?'restored':'speech-enhanced.wav')],meta:{note:'Stand-in engine.'}});
};
