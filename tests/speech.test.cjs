'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const a=require('../analyzer.js'),t=require('../tools.js'),s=require('../speech.js');
function speechTests(test,assert,a,t,s){
 const wav=(arr,rate=48000,ch=1)=>t.encode({frames:arr.length/ch,sampleRate:rate,channels:ch,readAt:(i,c)=>arr[i*ch+c]},"wav32f").buffer;
 const close=(x,y,e=1e-6)=>assert.ok(Math.abs(x-y)<e,`${x} != ${y}`);
 const join=parts=>{const b=new Uint8Array(parts.reduce((n,p)=>n+p.byteLength,0));let i=0;for(const p of parts){b.set(new Uint8Array(p),i);i+=p.byteLength;}return b.buffer;};
 // Stands in for the engine: passes audio through, three frames late.
 const delayed=log=>({create(){const queue=[0,1,2].map(()=>new Float32Array(480));log.created++;return {frameLength:480,process(v){queue.push(new Float32Array(v));return queue.shift();},destroy(){log.destroyed++;}};}});
 const sine=(n,f)=>Float32Array.from({length:n},(_,i)=>.3*Math.sin(i/f));
 test('speech prepare keeps stereo at 48 kHz and processes identical channels once',()=>{const r=s.prepare(wav([.2,.4,-.6,.2],48000,2));assert.equal(r.samples.length,2);close(r.samples[0][1],-.6);close(r.samples[1][1],.2);const dual=s.prepare(wav([.2,.2,-.1,-.1],48000,2));assert.equal(dual.samples[0],dual.samples[1]);assert.equal(s.prepare(wav(new Float32Array(1600),16000)).samples[0].length,4800);});
 test('speech frame adapter removes the engine delay and preserves the partial tail',()=>{const x=sine(2777,20),log={created:0,destroyed:0},r=s.process(s.prepare(wav(x)),delayed(log)),w=a.openWav(join(r.parts));assert.equal(w.frames,x.length);assert.equal(w.sampleRate,48000);assert.equal(w.channels,1);for(let i=0;i<x.length;i++)close(w.readAt(i,0),x[i]);assert.deepEqual(log,{created:1,destroyed:1});});
 test('speech adapter gives each stereo channel its own engine state',()=>{const l=sine(1000,20),r=sine(1000,7),x=new Float32Array(2000);for(let i=0;i<1000;i++){x[2*i]=l[i];x[2*i+1]=r[i];}const log={created:0,destroyed:0},out=a.openWav(join(s.process(s.prepare(wav(x,48000,2)),delayed(log)).parts));assert.equal(out.channels,2);for(let i=0;i<1000;i++){close(out.readAt(i,0),l[i]);close(out.readAt(i,1),r[i]);}assert.deepEqual(log,{created:2,destroyed:2});});
 test('speech adapter rejects incompatible or nonfinite frames and releases the engine',()=>{const input=s.prepare(wav([.1]));let destroyed=0;const bad=output=>({create:()=>({frameLength:480,process:()=>output,destroy(){destroyed++;}})});assert.throws(()=>s.process(input,bad(new Float32Array(12))),/Incompatible speech/);assert.throws(()=>s.process(input,bad(new Float32Array(480).fill(NaN))),/Nonfinite speech/);assert.equal(destroyed,2);});
}
speechTests(test,assert,a,t,s);

// The real workers with a stand-in engine that counts its tensors. Freeing one destroys its samples, as a runtime may
// reuse that memory: an array read after dispose() is empty here.
async function runWorker(file,{sessions,extra={},seconds=1}){
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),posted=[],made=[];
 const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
 class Tensor{constructor(type,data){this.data=data;this.freed=false;made.push(this);}dispose(){this.freed=true;if(this.data?.buffer.byteLength)structuredClone(this.data.buffer,{transfer:[this.data.buffer]});this.data=undefined;}}
 const box={console,URL:{revokeObjectURL(){}},Blob,TextDecoder,performance,Float32Array,Float64Array,Int16Array,Uint8Array,ArrayBuffer,DataView,Math,Number,Promise};
 box.self=box;box.postMessage=m=>posted.push(m);vm.createContext(box);
 let started=0;
 box.importScripts=(...files)=>{for(const f of files){
  if(f==='model-registry.js')box.TLModels={speechBest:{approxMB:1},restore:{analysis:{},vocoder:{}},runtime:{ort:{cpu:{}}},verifiedURL:async()=>'blob:x',fetchVerified:async()=>new ArrayBuffer(1),large:async()=>new ArrayBuffer(1)};
  else if(f.startsWith('blob:'))box.ort={env:{wasm:{}},Tensor,InferenceSession:{create:async()=>sessions[started++](Tensor)}};
  else if(extra[f])Object.assign(box,extra[f]);
  else vm.runInContext(read(f),box,{filename:f});
 }};
 vm.runInContext(read(file),box);
 const audio=t.encode({frames:Math.round(48000*seconds),sampleRate:48000,channels:1,readAt:i=>.2*Math.sin(i/9)},'wav16').buffer;
 await box.onmessage({data:{type:'run',file:{size:audio.byteLength,arrayBuffer:async()=>audio},useCache:false}});
 return {last:posted.at(-1),made};
}
test('speech cleanup frees every tensor it makes, frame after frame',async()=>{
 const session=Tensor=>({inputNames:['spec','state'],outputNames:['out','next'],release:async()=>{},run:async feeds=>{
  assert.ok(feeds.spec.data&&feeds.state.data,'a freed tensor was fed back in');return {out:new Tensor('float32',feeds.spec.data.slice()),next:new Tensor('float32',feeds.state.data.slice())};}});
 const dsp={TLDpdfDSP:{BINS:481,metadata:()=>({}),initialState:()=>new Float32Array(3),enhance:async(x,frame)=>{for(let i=0;i<20;i++){const y=await frame(new Float32Array(962).fill(.1));assert.ok(y&&Math.abs(y[0]-.1)<1e-7,'the cleaned frame was lost');}return x.slice();}}};
 const {last,made}=await runWorker('dpdfnet-worker.js',{sessions:[session],extra:{'dpdfnet-dsp.js':dsp}});
 assert.equal(last.type,'done',last.message);assert.equal(made.length,61);assert.equal(made.filter(x=>!x.freed).length,0,'tensors left unfreed');
});
test('voice restoration frees every tensor it makes, piece after piece',async()=>{
 const analysis=Tensor=>({release:async()=>{},run:async({sp})=>({mel:new Tensor('float32',new Float32Array(sp.data.length/1025*128))})});
 const vocoder=Tensor=>({release:async()=>{},run:async({mel})=>({wav:new Tensor('float32',new Float32Array(mel.data.length/128*441).fill(.1))})});
 const {last,made}=await runWorker('restore-worker.js',{sessions:[analysis,vocoder],seconds:12});
 assert.equal(last.type,'done',last.message);assert.equal(made.length,8);assert.equal(made.filter(x=>!x.freed).length,0,'tensors left unfreed');
 const rebuilt=a.openWav(await last.outputs[0].blob.arrayBuffer());assert.ok(Math.abs(rebuilt.readAt(rebuilt.frames>>1,0)-.1)<1e-4,'the rebuilt voice was lost: '+rebuilt.readAt(rebuilt.frames>>1,0));
});
test('an engine that fails part way leaves no tensor behind',async()=>{
 let runs=0;
 const speech=Tensor=>({inputNames:['spec','state'],outputNames:['out','next'],release:async()=>{},run:async feeds=>{if(++runs===3)throw Error('engine broke');return {out:new Tensor('float32',feeds.spec.data.slice()),next:new Tensor('float32',feeds.state.data.slice())};}});
 const dsp={TLDpdfDSP:{BINS:481,metadata:()=>({}),initialState:()=>new Float32Array(3),enhance:async(x,frame)=>{for(let i=0;i<5;i++)await frame(new Float32Array(962));return x.slice();}}};
 const one=await runWorker('dpdfnet-worker.js',{sessions:[speech],extra:{'dpdfnet-dsp.js':dsp}});
 assert.match(one.last.message,/engine broke/);assert.equal(one.made.filter(x=>!x.freed).length,0,'speech cleanup left tensors');
 const analysis=Tensor=>({release:async()=>{},run:async({sp})=>({mel:new Tensor('float32',new Float32Array(sp.data.length/1025*128))})});
 const two=await runWorker('restore-worker.js',{sessions:[analysis,()=>({release:async()=>{},run:async()=>{throw Error('engine broke');}})],seconds:2});
 assert.match(two.last.message,/engine broke/);assert.equal(two.made.filter(x=>!x.freed).length,0,'voice restoration left tensors');
});
