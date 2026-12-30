'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const F=require('../quickflow.js'),Q=require('../quick-clean.js'),T=require('../tools.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const wav=(frames,format='wav24',readAt=i=>i<frames/2?.25:-.75)=>new Blob([T.encode({sampleRate:48000,frames,channels:2,readAt},format).buffer]);
test('every task card opens a real page or view',()=>{
 const home=read('index.template.html'),cards=[...home.matchAll(/<a class="task-card" id="([^"]+)" href="([^"]+)"/g)];assert.equal(cards.length,6);
 for(const [,id,href] of cards)if(href.startsWith('#'))assert.ok(home.includes('data-view="'+href.slice(1)+'"')||home.includes('id="'+href.slice(1)+'"'),id);else assert.ok(fs.existsSync(path.join(__dirname,'..',href)),id);
 for(const f of [...home.matchAll(/(?:src|href)="([a-z][a-z0-9-]*\.(?:svg|html|webmanifest))"/g)].map(m=>m[1]))assert.ok(fs.existsSync(path.join(__dirname,'..',f)),f);
 for(const f of ['favicon.svg','hero-knob.svg'])assert.ok(read('sw.js').includes("'./"+f+"'"),f);
});
test('a percentage appears only when the engine reported one',()=>{
 assert.equal(F.progressView({stage:'model',message:'Loading pinned third-party ONNX Runtime Web…',progress:null,max:null}).percent,null);
 assert.equal(F.progressView({stage:'model',message:'Downloading model: 5.0 MB',progress:5e6,max:null}).percent,null);
 const d=F.progressView({stage:'model',message:'',progress:54e6,max:166e6});assert.deepEqual([d.step,d.percent,d.detail],[1,32,'54 MB of 166 MB']);
 const s=F.progressView({stage:'separate',message:'',progress:2,max:3});assert.deepEqual([s.step,s.percent,s.detail],[2,66,'2 of 3 parts done']);
 assert.equal(F.progressView({stage:'separate',message:'',progress:0,max:3}).percent,0);
});
test('the separation worker labels every status with its step',()=>{const s=read('stem-worker.js');assert.match(s,/postMessage\(\{type:'status',stage,message,progress,max\}\)/);for(const x of ['prepare','model','separate'])assert.ok(s.includes("stage='"+x+"'"),x);});
test('downloads are named after the song with safe characters',()=>{
 assert.equal(F.outputName('Morning Light (demo).mp3','instrumental'),'Morning Light (demo) - instrumental.wav');assert.equal(F.outputName('a/b:c?.wav','vocals'),'a_b_c_ - vocals.wav');
 assert.equal(F.outputName('.wav','vocals'),'song - vocals.wav');assert.equal(F.outputName('Été 2026.flac','vocals'),'Été 2026 - vocals.wav');assert.ok(F.outputName('x'.repeat(500)+'.wav','vocals').length<100);
});
test('waveform bars are the real peaks for every WAV sample format',async()=>{
 for(const f of ['wav16','wav24','wav32f']){const r=await F.peaks(wav(4800,f),T,10);assert.equal(r.peaks.length,10);assert.ok(Math.abs(r.peaks[0]-.25)<1e-3,f);assert.ok(Math.abs(r.peaks[9]-.75)<1e-3,f);}
 assert.equal(await F.peaks(new Blob(['not a wav file']),T),null);
});
test('waveform reading stays bounded on a long file',async()=>{
 let bytes=0;const b=wav(480000),spy={size:b.size,slice:(x,y)=>{const s=b.slice(x,y);bytes+=s.size;return s;}};await F.peaks(spy,T,20);assert.ok(bytes<20*2048*6+4096,String(bytes));
});
test('files that can never work are refused at pick time',()=>{
 assert.match(Q.pickProblem({size:9e6},{seconds:660}),/11\.0 minutes; the limit is 10/);assert.match(Q.pickProblem({size:200*1048576},null),/too large to decode/);
 assert.equal(Q.pickProblem({size:900*1048576},{seconds:300}),'');assert.equal(Q.pickProblem({size:9e6},null),'');
});
test('an oversized WAV is converted in blocks, not loaded whole, and cancel stops it',async()=>{
 const p={...Q.plan({task:'voice',method:'instrumental',consent:true}),limit:1000},seen=[];
 const out=await Q.workingFile(wav(4800),p,{tools:T,progress:(i,n)=>seen.push([i,n])});assert.equal((await T.wavInfo(out)).rate,44100);assert.ok(seen.length);
 let live=true;assert.equal(await Q.workingFile(wav(4800),p,{tools:T,live:()=>{const was=live;live=false;return was&&false;}}),null);
});
test('unreadable files ask for the converter, then use it once allowed',async()=>{
 const p=Q.plan({task:'voice',method:'vocals',consent:true}),aiff=new Blob(['FORM....AIFF and more bytes']),decode=async()=>{throw Error('no');};
 await assert.rejects(()=>Q.workingFile(aiff,p,{tools:T,decode}),e=>e.needsConverter===true);
 const held=[],out=await Q.workingFile(aiff,p,{tools:T,decode,decoding:v=>held.push(v),convert:async()=>wav(480)});assert.equal((await T.wavInfo(out)).frames,480);assert.deepEqual(held,[true,false]);
});
