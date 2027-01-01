'use strict';
// Signal processing and pins for the larger models. No real model is loaded here: see the CHANGELOG for what was run by hand.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const rof=require('../mel-roformer-dsp.js'),dpdf=require('../dpdfnet-dsp.js'),registry=require('../model-registry.js'),run=require('../stem-run.js');
let seed=1;const noise=()=>(seed=(seed*16807)%2147483647)/1073741823-1;
const worst=(a,b)=>{let w=0;for(let i=0;i<a.length;i++)w=Math.max(w,Math.abs(a[i]-b[i]));return w;};

test('RoFormer spectrogram matches a direct Fourier sum, with channels as L re, L im, R re, R im',()=>{
 assert.deepEqual([rof.SEGMENT,rof.FRAMES,rof.BINS,rof.STEP,rof.FADE],[352800,801,1025,176400,35280]);
 const left=Float32Array.from({length:rof.SEGMENT},()=>.3*noise()),right=Float32Array.from({length:rof.SEGMENT},(_,i)=>.2*Math.sin(i/9)),spec=rof.stft(left,right);
 assert.equal(spec.length,4*1025*801);
 // Frame 0 is centred on sample 0, so half of it is the signal reflected without repeating that sample.
 for(const [frame,bin] of [[0,0],[0,7],[5,100],[800,1024]])for(const [channel,x] of [left,right].entries()){
  let re=0,im=0;for(let n=0;n<2048;n++){const v=x[rof.mirror(frame*441-1024+n,x.length)]*(.5-.5*Math.cos(2*Math.PI*n/2048));re+=v*Math.cos(2*Math.PI*bin*n/2048);im-=v*Math.sin(2*Math.PI*bin*n/2048);}
  assert.ok(Math.abs(spec[(2*channel*1025+bin)*801+frame]-re)<1e-3&&Math.abs(spec[((2*channel+1)*1025+bin)*801+frame]-im)<1e-3,[channel,frame,bin].join());
 }
});
test('RoFormer inverse gives the segment back',()=>{
 const left=Float32Array.from({length:rof.SEGMENT},()=>.3*noise()),right=Float32Array.from({length:rof.SEGMENT},(_,i)=>i===5000?1:0),[a,b]=rof.istft(rof.stft(left,right));
 assert.ok(worst(a,left)<1e-5,String(worst(a,left)));assert.ok(worst(b,right)<1e-5);
});
test('RoFormer segments follow demix(): reflected ends, 4 s steps, weights that rebuild the song',async()=>{
 assert.deepEqual(rof.plan(264600),{border:0,length:264600,starts:[0,176400]});
 assert.deepEqual(rof.plan(441000),{border:176400,length:793800,starts:[0,176400,352800,529200,705600]});
 for(const frames of [1000,200000,352800,441000,600001]){
  const mix=[0,1].map(c=>Float32Array.from({length:frames},(_,i)=>.3*Math.sin(i/(7+c)))),seen=[];
  const out=await rof.demix(mix,async(l,r)=>{assert.equal(l.length,rof.SEGMENT);return [l,r];},(i,n)=>seen.push([i,n]));
  assert.ok(worst(out[0],mix[0])<1e-5&&worst(out[1],mix[1])<1e-5,String(frames));assert.equal(seen.at(-1)[0],seen.at(-1)[1]);
 }
 await assert.rejects(rof.demix([new Float32Array(10),new Float32Array(10)],async()=>[new Float32Array(rof.SEGMENT).fill(NaN),new Float32Array(rof.SEGMENT)]),/invalid numbers/);
});

test('DPDFNet frames: a model that changes nothing gives the audio back, 40 ms of model delay removed',async()=>{
 const x=Float32Array.from({length:20000},()=>.4*noise()),history=[];
 // Delay every frame by four, as the real model does.
 const step=async frame=>{history.push(frame.slice());return history.length>4?history[history.length-5]:new Float32Array(frame.length);};
 const y=await dpdf.enhance(x,step);assert.equal(y.length,x.length);
 let w=0;for(let i=1000;i<x.length;i++)w=Math.max(w,Math.abs(y[i]-x[i]));assert.ok(w<1e-4,String(w));
});
test('DPDFNet 960-point transform matches a direct Fourier sum',()=>{
 const re=Float64Array.from({length:960},()=>noise()),im=new Float64Array(960),or=new Float64Array(481),oi=new Float64Array(481);dpdf.dft(re,im,-1,or,oi);
 for(const k of [0,1,63,64,200,480]){let a=0,b=0;for(let n=0;n<960;n++){a+=re[n]*Math.cos(2*Math.PI*k*n/960);b-=re[n]*Math.sin(2*Math.PI*k*n/960);}assert.ok(Math.abs(or[k]-a)<1e-8&&Math.abs(oi[k]-b)<1e-8,String(k));}
});
test('DPDFNet starting state is read from the model metadata, and refused if it is missing',()=>{
 const field=(n,bytes)=>[n<<3|2,bytes.length,...bytes],entry=(k,v)=>field(14,[...field(1,[...Buffer.from(k)]),...field(2,[...Buffer.from(v)])]);
 const file=Uint8Array.from([8,8,...field(2,[1,2,3]),...[['state_size','6'],['erb_norm_state_size','2'],['spec_norm_state_size','1'],['erb_norm_init','1,2'],['spec_norm_init','3']].flatMap(([k,v])=>entry(k,v))]);
 assert.deepEqual(Array.from(dpdf.initialState(dpdf.metadata(file.buffer))),[1,2,3,0,0,0]);
 assert.throws(()=>dpdf.initialState({}),/starting state/);
});

test('every large download is pinned to an exact revision, hash and size',()=>{
 for(const m of [registry.best,registry.speechBest,...Object.values(registry.restore),...['drums-ft','bass-ft','other-ft'].map(k=>registry.models[k])]){assert.match(m.url,/\/resolve\/[a-f0-9]{40}\//);assert.match(m.sha256,/^[a-f0-9]{64}$/);}
 assert.equal(registry.best.size,464050097);assert.equal(registry.speechBest.size,14857107);
 for(const f of Object.values(registry.runtime.best)){assert.match(f.url,/onnxruntime-web@1\.30\.0\//);assert.match(f.sha256,/^[a-f0-9]{64}$/);}
 for(const f of Object.values(registry.runtime.ort).flatMap(Object.values))assert.match(f.url,/onnxruntime-web@1\.18\.0\//);
});
test('the model size limit is 350 MB unless a larger one is pinned',async()=>{
 const subtle={digest:async()=>new Uint8Array(32).buffer},big=new ArrayBuffer(350000001),zero='0'.repeat(64);
 await assert.rejects(registry.verify(big,zero,subtle),/Model verification/);
 assert.equal(await registry.verify(big,zero,subtle,registry.best.size),big);
 await assert.rejects(registry.verify(big,'1'.repeat(64),subtle,registry.best.size),/mismatch/);
});
test('Best quality is refused before the download on devices that cannot run it',async()=>{
 const limits={maxStorageBufferBindingSize:2**27,maxBufferSize:2**30},nav=(o={})=>({userAgent:'Mozilla/5.0 (X11; Linux x86_64)',deviceMemory:8,gpu:{requestAdapter:async()=>({limits,info:{}})},...o});
 assert.equal(await run.bestBlocker(nav(),true),'');assert.equal(await run.bestBlocker(nav({deviceMemory:undefined}),true),'');
 const cases=[[nav(),false,/secure/],[nav({userAgent:'iPhone Mobile'}),true,/phones/],[nav({userAgent:'Macintosh',maxTouchPoints:5}),true,/phones/],[nav({deviceMemory:4}),true,/8 GB/],
  [nav({gpu:undefined}),true,/graphics chip/],[nav({gpu:{requestAdapter:async()=>null}}),true,/graphics chip/],[nav({gpu:{requestAdapter:async()=>({isFallbackAdapter:true,limits})}}),true,/graphics chip/],
  [nav({gpu:{requestAdapter:async()=>({limits:{...limits,maxBufferSize:2**28}})}}),true,/too limited/]];
 for(const [n,secure,why] of cases)assert.match(await run.bestBlocker(n,secure),why);
});
test('a graphics chip that is not ready on the first request is asked again before Best is ruled out',async()=>{
 const limits={maxStorageBufferBindingSize:2**27,maxBufferSize:2**30},nav=answers=>{let calls=0;return {userAgent:'Mozilla/5.0 (Windows NT 10.0)',gpu:{requestAdapter:async()=>answers[Math.min(calls++,answers.length-1)]},calls:()=>calls};};
 const late=nav([null,{limits,info:{}}]);assert.equal(await run.bestBlocker(late,true,[1,1]),'');assert.equal(late.calls(),2);
 const never=nav([null]);assert.match(await run.bestBlocker(never,true,[1,1]),/graphics chip/);assert.equal(never.calls(),3);
});
test('the Best vocal worker is graphics-chip only and leaves the Fast runtime alone',()=>{
 const w=read('roformer-worker.js');assert.match(w,/executionProviders:\['webgpu'\]\}/);assert.ok(!w.includes("'wasm']"));
 assert.doesNotMatch(read('stem-worker.js'),/1\.30|roformer/);
 for(const f of ['roformer-worker.js','mel-roformer-dsp.js','dpdfnet-worker.js','dpdfnet-dsp.js'])assert.ok(read('sw.js').includes("'./"+f+"'"),f);
});

test('a large model is kept only when its exact size and hash match',async()=>{
 const {createHash}=require('node:crypto'),good=Buffer.from('a model of known size'),m={url:'https://example.invalid/m.onnx',size:good.length,sha256:createHash('sha256').update(good).digest('hex'),approxMB:1},real=globalThis.fetch;
 const load=body=>{globalThis.fetch=async()=>new Response(body);return registry.large(m);};
 try{
  assert.deepEqual(Buffer.from(await load(good)),good);
  await assert.rejects(load(Buffer.concat([good,good])),/larger than expected/);
  await assert.rejects(load(good.subarray(1)),/stopped early/);
  const bad=Buffer.from(good);bad[0]^=1;await assert.rejects(load(bad),/SHA-256 mismatch/);
  globalThis.fetch=async()=>new Response('',{status:503});await assert.rejects(registry.large(m),/HTTP 503/);
 }finally{globalThis.fetch=real;}
});
test('voice restoration is pinned, credited as CC BY 4.0 on the page and listed for offline use',()=>{
 for(const m of Object.values(registry.restore)){assert.match(m.url,/\/resolve\/[a-f0-9]{40}\//);assert.match(m.sha256,/^[a-f0-9]{64}$/);assert.ok(m.size<350000000);}
 const flow=read('quickflow.js');assert.match(flow,/VoiceFixer by Haohe Liu \(CC BY 4\.0, doi:10\.5281\/zenodo\.5600188/);assert.match(flow,/rebuilt by VoiceFixer \(Haohe Liu, CC BY 4\.0\)/);
 assert.ok(read('sw.js').includes("'./restore-worker.js'"));
});

// Runs the real speech worker. Only the model, its runtime and the downloads are stand-ins.
async function cleanSpeech({seconds,rate,channels}){
 const vm=require('node:vm'),posted=[],runs={model:0};
 const box={console,URL,Blob,TextDecoder,performance,self:{postMessage:m=>posted.push(m)}};vm.createContext(box);
 const stubs=()=>{box.ort={env:{wasm:{}},Tensor:class{},InferenceSession:{create:async()=>({inputNames:['a','b'],outputNames:['c','d'],release:async()=>{}})}};};
 box.importScripts=(...files)=>{for(const f of files){if(f==='model-registry.js')box.TLModels={speechBest:{approxMB:1},runtime:{ort:{cpu:{}}},verifiedURL:async()=>'blob:x',fetchVerified:async()=>new ArrayBuffer(1)};else if(f==='dpdfnet-dsp.js')box.TLDpdfDSP={BINS:481,metadata:()=>({}),initialState:()=>new Float32Array(1),enhance:async x=>{runs.model++;return x.slice();}};else if(f.startsWith('blob:'))stubs();else vm.runInContext(read(f),box,{filename:f});}};
 vm.runInContext(read('dpdfnet-worker.js'),box);
 const frames=seconds*rate,size=frames*channels*2,buffer=vm.runInContext('new ArrayBuffer('+(44+size)+')',box),d=new DataView(buffer),word=(p,s)=>{for(let i=0;i<s.length;i++)d.setUint8(p+i,s.charCodeAt(i));};
 word(0,'RIFF');d.setUint32(4,36+size,true);word(8,'WAVE');word(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,channels,true);d.setUint32(24,rate,true);d.setUint32(28,rate*channels*2,true);d.setUint16(32,channels*2,true);d.setUint16(34,16,true);word(36,'data');d.setUint32(40,size,true);
 d.setInt16(44,16384,true);d.setInt16(44+size-2,-8192,true);
 await box.self.onmessage({data:{type:'run',file:{size:44+size,arrayBuffer:async()=>buffer}}});
 return {last:posted.at(-1),runs,frames};
}
test('speech cleanup saves every recording it accepts, past the 64 MiB a single buffer allows',async()=>{
 const {last,frames}=await cleanSpeech({seconds:234,rate:48000,channels:2});
 assert.equal(last.type,'done',last.message);
 const {blob,clippedSamples}=last.outputs[0];assert.equal(clippedSamples,0);assert.ok(blob.size>64*1048576);assert.equal(blob.size,44+frames*6);
 const tools=require('../tools.js'),info=await tools.wavInfo(blob),sample=tools.sampleReader(info);
 assert.deepEqual([info.rate,info.channels,info.bits,info.frames],[48000,2,24,frames]);
 const at=async p=>sample(new DataView(await blob.slice(p,p+3).arrayBuffer()),0);
 assert.equal(await at(44),.5);assert.equal(await at(blob.size-3),-.25);assert.equal(await at(44+frames*3),0);
});

// Sizes as published by Hugging Face and jsDelivr for the pinned files (read 31 Dec 2026).
test('every downloaded model is capped at its exact size',()=>{
 const size=id=>registry.models[id].size;
 assert.deepEqual(['4','6','vocals','drums-ft','bass-ft','other-ft'].map(size),[165612636,136428532,165612636,165612636,165612636,165612636]);
 assert.deepEqual([registry.speech.engine.max,registry.speech.model.max],[14643565,7983136]);
});
test('a model download with no body is a plain error, not a crash',async()=>{
 const real=globalThis.fetch;globalThis.fetch=async()=>({ok:true,status:200,body:null});
 try{await assert.rejects(registry.large({url:'https://example.invalid/m.onnx',size:8,sha256:'0'.repeat(64),approxMB:1}),/download arrived empty/);}finally{globalThis.fetch=real;}
});
