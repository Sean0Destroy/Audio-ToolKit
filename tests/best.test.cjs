// Best quality: what the graphics chip returns is checked before it is handed out. The real worker, DSP and WAV code run;
// only the model and the graphics chip are fakes, so these say nothing about sound quality.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const tools=require('../tools.js'),audio=require('../analyzer.js'),stems=require('../stems.js'),dsp=require('../mel-roformer-dsp.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const HOST={'analyzer.js':['TLAudio',audio],'tools.js':['TLTools',tools],'stems.js':['TLStems',stems],'mel-roformer-dsp.js':['TLRoformerDSP',dsp]};
const tone=(level=.2)=>new Blob([tools.encode({frames:4410,sampleRate:44100,channels:2,readAt:i=>level*Math.sin(i/9)},'wav32f').buffer]);
// `model(mixSpectrogram)` is what the chip answers with: the voice spectrogram.
async function best(model,{song=tone(),mode='both'}={}){
 const sent=[];
 const box={console,Blob,Uint8Array,Float32Array,Float64Array,Int16Array,DataView,ArrayBuffer,Promise,Math,Number,performance,
  URL:{revokeObjectURL(){}},navigator:{gpu:{requestAdapter:async()=>({isFallbackAdapter:false,info:{}})}}};
 box.self=box;box.postMessage=m=>sent.push(m);
 box.importScripts=(...names)=>{for(const n of names){
  if(n==='model-registry.js')box.TLModels={runtime:{best:{}},best:{},verifiedURL:async()=>'blob:x',large:async()=>new ArrayBuffer(8)};
  else if(HOST[n])box[HOST[n][0]]=HOST[n][1];
  else box.ort={env:{wasm:{},webgpu:{device:Promise.resolve({lost:new Promise(()=>{}),addEventListener(){}})}},Tensor:class{constructor(type,data){this.data=data;}dispose(){}},
   InferenceSession:{create:async()=>({inputNames:['mix_spec'],outputNames:['stems_spec'],run:async({mix_spec})=>({stems_spec:{data:model(mix_spec.data),dispose(){}}})})}};
 }};
 vm.createContext(box);vm.runInContext(read('roformer-worker.js'),box);
 await box.onmessage({data:{type:'run',audioFile:song,mode,useCache:false}});
 return sent.at(-1);
}
const times=k=>spec=>spec.map(v=>v*k);

test('a normal answer gives both parts with no warning',async()=>{
 const m=await best(times(.5));assert.equal(m.type,'done',m.message);assert.deepEqual(Array.from(m.outputs,o=>o.name),['vocals','instrumental']);assert.equal(m.meta.warning,'');
});
test('a nearly silent voice is handed out with a warning, not refused',async()=>{
 const m=await best(times(1e-7));assert.equal(m.type,'done',m.message);assert.equal(m.meta.warning,'Little or no voice was found. If this song has singing, listen to the result or try Fast.');
});
test('nearly silent music is handed out with a warning',async()=>{
 const m=await best(times(.999));assert.equal(m.type,'done',m.message);assert.equal(m.meta.warning,'Little or no music was found. If this song has instruments, listen to the result or try Fast.');
});
// The real model leaves faint "music" about 41 dB under a voice sung alone (measured 31 Dec 2026).
test('the faint leftover of a missing part still counts as missing, a quiet real part does not',async()=>{
 for(const [k,warning] of [[.991,/^Little or no music/],[.009,/^Little or no voice/],[.9,/^$/],[.1,/^$/]]){const m=await best(times(k));assert.equal(m.type,'done',m.message);assert.match(m.meta.warning,warning,'model × '+k);}
});
// Under 30 dB of the whole song is not the same as none: the sentence must stay true, and the line must be in the file.
test('a long song with one quiet sung line gets a true sentence and its files',async()=>{
 const frames=44100*40,level=i=>.2*Math.sin(i/9),song=new Blob([tools.encode({frames,sampleRate:44100,channels:2,readAt:level},'wav32f').buffer]);
 let segment=0;
 const m=await best(spec=>{const k=segment++===2?.05:1e-7;return spec.map(v=>v*k);},{song});
 assert.equal(m.type,'done',m.message);assert.ok(segment>5,'the song is too short to be a long one: '+segment);
 assert.equal(m.meta.warning,'Little or no voice was found. If this song has singing, listen to the result or try Fast.');
 const voice=audio.openWav(await m.outputs.find(o=>o.name==='vocals').blob.arrayBuffer(),256*1048576);let top=0;
 for(let i=0;i<voice.frames;i+=7)top=Math.max(top,Math.abs(voice.readAt(i,0)));
 assert.ok(top>.005&&top<.02,'the sung line is not in the file: '+top);
});
test('output that cannot be right is refused',async()=>{
 for(const [model,why] of [[times(10),/impossible levels/],[spec=>spec.map(()=>1e20),/impossible levels/],[spec=>spec.map(()=>NaN),/invalid numbers/],[spec=>spec.map(()=>0),/produced silence/],[times(1),/produced silence/]]){
  const m=await best(model);assert.equal(m.type,'error',why+' was handed out');assert.match(m.message,why);
 }
});
test('a silent recording is not mistaken for a broken graphics chip',async()=>{
 const m=await best(times(.5),{song:tone(0)});assert.equal(m.type,'done',m.message);assert.equal(m.meta.warning,'');
});
test('a very quiet recording is not refused for small numbers',()=>{
 const quiet=[new Float32Array(100).fill(1e-6)],back=[new Float32Array(100).fill(8e-6)];
 assert.doesNotThrow(()=>stems.refuseAbsurd(quiet,back));assert.throws(()=>stems.refuseAbsurd(quiet,[new Float32Array(100).fill(.5)]),/impossible levels/);
});
