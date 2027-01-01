'use strict';
// The graphics chip and ONNX Runtime are fakes: these tests cover choosing, falling back and reassembling, not GPU speed or sound.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{createHash,webcrypto}=require('node:crypto');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const stems=require('../stems.js'),runner=require('../stem-run.js'),audio=require('../analyzer.js'),tools=require('../tools.js');

/* ---- Smaller overlap ---- */
function joined(parts){const all=Buffer.concat(parts.map(p=>Buffer.from(p)));return audio.openWav(all.buffer.slice(all.byteOffset,all.byteOffset+all.length));}
const signal=(i,c)=>.4*Math.sin(i/(11+c))+.1*Math.cos(i/3);
const source=frames=>({frames,chunk:(start,count,segment)=>{const x=new Float32Array(2*segment);for(let c=0;c<2;c++)for(let i=0;i<count;i++)x[c*segment+i]=signal(start+i,c);return x;}});
const output=(n,fill)=>{const data=new Float32Array(8*n);for(let i=0;i<2*n;i++)data[6*n+i]=fill(i);return {data,dims:[1,4,2,n]};};

test('a tenth overlap rebuilds a known signal exactly, at any length',async()=>{
 for(const frames of [1,99,100,101,190,191,280,281,1000,1009]){
  const r=await stems.streamSeparate(source(frames),4,async(mix,d)=>output(d[2],i=>mix[i]),{segment:100,overlap:10,mode:'vocals',format:'float32'}),w=joined(r.outputs[0].parts);
  assert.equal(w.frames,frames);for(let i=0;i<frames;i++)for(let c=0;c<2;c++)assert.ok(Math.abs(w.readAt(i,c)-signal(i,c))<1e-6,frames+' at '+i);
 }
});
test('crossfade weights sum to one: a join between two levels is a straight ramp',async()=>{
 let part=0;
 const r=await stems.streamSeparate(source(280),4,async(mix,d)=>{const level=++part;return output(d[2],()=>level/10);},{segment:100,overlap:10,mode:'vocals',format:'float32'}),w=joined(r.outputs[0].parts);
 assert.equal(r.chunks,3);
 for(let i=0;i<280;i++){const k=Math.min(2,Math.floor(i/90)),at=i-k*90,want=k>0&&at<10?(k+(at+.5)/10)/10:(k+1)/10;assert.ok(Math.abs(w.readAt(i,0)-want)<1e-6,'at '+i+': '+w.readAt(i,0)+' != '+want);}
});
test('the real fast segment size rebuilds a known signal across its joins',async()=>{
 const frames=700000,r=await stems.streamSeparate(source(frames),4,async(mix,d)=>output(d[2],i=>mix[i]),{overlap:stems.FAST_OVERLAP,mode:'vocals',format:'float32'}),w=joined(r.outputs[0].parts);
 assert.equal(r.chunks,3);let worst=0;for(let i=0;i<frames;i++)worst=Math.max(worst,Math.abs(w.readAt(i,1)-signal(i,1)));assert.ok(worst<1e-6,String(worst));
});
test('the saving shown on screen is the real number of segments, never more',async()=>{
 assert.equal(runner.SEGMENT,stems.SEGMENT);assert.equal(runner.RATE,stems.RATE);assert.equal(stems.FAST_OVERLAP,Math.floor(stems.SEGMENT/10));
 const count=async(frames,fast)=>{let n=0;const small={frames,chunk:()=>new Float32Array(2*stems.SEGMENT)},zero=output(stems.SEGMENT,()=>0);await stems.streamSeparate(small,4,async()=>{n++;return zero;},{mode:'vocals',format:'pcm16',overlap:fast?stems.FAST_OVERLAP:undefined});return n;};
 for(const seconds of [1,7.8,8,13.7,30,75]){const s=runner.saving(seconds);assert.equal(s.normal,await count(Math.round(seconds*44100),false),seconds);assert.equal(s.fast,await count(Math.round(seconds*44100),true),seconds);}
 const song=runner.saving(210);assert.deepEqual(song,{normal:36,fast:30,percent:16});
 assert.match(runner.speedNote(210),/30 parts instead of 36, about 16% less separating/);assert.match(runner.speedNote(210),/joins may be slightly rougher/);
 assert.match(runner.speedNote(30),/saves nothing/);assert.doesNotMatch(runner.speedNote(null),/\d/);
});
test('time left is blank without a measurement and never reads like a song position',()=>{
 for(const none of [null,undefined,NaN,-1,Infinity])assert.equal(runner.timeLeft(none),'');
 assert.equal(runner.timeLeft(3),'About 5 s left');assert.equal(runner.timeLeft(95),'About 1 min 40 s left');assert.equal(runner.timeLeft(120),'About 2 min left');
 assert.equal(runner.duration(65),'1 min 5 s');assert.equal(runner.duration(.4),'0 s');
});

/* ---- Graphics chip and fallback: the real worker and runner, fake browser around them ---- */
const BYTES=Buffer.alloc(1100000,7),HASH=createHash('sha256').update(BYTES).digest('hex');
const chip={isFallbackAdapter:false,info:{vendor:'acme',architecture:'fast'}};
const tone=(frames,level=.2)=>new Blob([tools.encode({frames,sampleRate:44100,channels:2,readAt:i=>level*Math.sin(i/9)},'wav32f').buffer]);
const LONG=700000,song=tone(LONG);// three segments, so there is a middle one
const never=new Promise(()=>{});
const HOST={'analyzer.js':'TLAudio','tools.js':'TLTools','stems.js':'TLStems'};

// `gpu`: 'none' (no WebGPU), a function, or an adapter/null. `onGpu(n)`: what segment n does on the chip.
function rig({gpu=chip,onGpu,createFails,onCpu,downloadFails,silentlyOnCpu,modelSize}={}){
 const log={workers:[],fetched:[],sessions:[],timers:new Set()};let time=0;
 class Worker{
  constructor(){
   const me=this,posted=this;this.dead=false;this.runs=0;this.lost=null;this.events={};log.workers.push(this);
   const box={console,crypto:webcrypto,Blob,Response,ArrayBuffer,Uint8Array,Float32Array,Float64Array,Int16Array,DataView,TextDecoder,TextEncoder,btoa,atob,Promise,
    URL:class extends URL{static createObjectURL(){return 'blob:checked';}static revokeObjectURL(){}},
    performance:{now:()=>time},navigator:gpu==='none'?{}:{gpu:{requestAdapter:async()=>typeof gpu==='function'?gpu():gpu}},
    fetch:async url=>{log.fetched.push(url);if(downloadFails&&/huggingface/.test(url))return new Response('',{status:503});return new Response(BYTES);}};
   box.self=box;box.location={href:'https://example.invalid/stem-worker.js'};
   box.postMessage=m=>queueMicrotask(()=>{if(m.type==='gpu-failed')log.reason=m.message;if(!posted.dead)posted.onmessage?.({data:m});});
   box.importScripts=(...names)=>{for(const n of names){if(n.startsWith('blob:'))box.ort=fakeOrt();else if(HOST[n])box[HOST[n]]=require('../'+n);else vm.runInContext(read(n),box);}};
   const fakeOrt=()=>{
    const env={wasm:{},webgpu:{}};
    return {env,Tensor:class{constructor(type,data,dims){this.data=data;this.dims=dims;}dispose(){}},InferenceSession:{create:async(model,options)=>{
     const onChip=options.executionProviders.includes('webgpu');log.sessions.push({providers:Array.from(options.executionProviders),graph:options.graphOptimizationLevel,adapter:env.webgpu.adapter});
     if(onChip){
      if(createFails)throw Error(createFails);
      if(!silentlyOnCpu)env.webgpu.device=Promise.resolve({lost:new Promise(r=>{me.lost=r;}),addEventListener:(name,fn)=>{me.events[name]=fn;}});
     }
     return {inputNames:['mix'],outputNames:['stems'],release:async()=>{},run:async({mix})=>{
      const n=mix.dims[2],index=++me.runs;time+=index===1?100000:10000;
      // The chip path returns a different, recognisable level: none of it may survive a fallback.
      const make=level=>{const o=output(n,i=>mix.data[i]*level);return {stems:{data:o.data,dims:o.dims,dispose(){}}};};
      if(!onChip){if(onCpu)return onCpu(index,make);return make(.25);}
      return onGpu?onGpu(index,make,me,n):make(.9);
     }};
    }}};
   };
   vm.createContext(box);vm.runInContext(read('stem-worker.js'),box);
   // Pins point at the fake bytes, so the real download-and-verify code still runs.
   const models=vm.runInContext('TLModels',box);for(const f of Object.values(models.runtime.ort).flatMap(Object.values)){f.sha256=HASH;f.max=BYTES.length;}for(const m of Object.values(models.models)){m.sha256=HASH;if(modelSize)m.size=modelSize;}
   this.box=box;
  }
  postMessage(data){queueMicrotask(()=>{if(!this.dead)this.box.onmessage({data});});}
  terminate(){this.dead=true;}
 }
 const engine=runner.create({make:()=>new Worker(),setTimer:f=>{const t={f};log.timers.add(t);return t;},clearTimer:t=>log.timers.delete(t)});
 const seen=[];
 const run=(extra={})=>engine.run({type:'run',audioFile:song,model:'vocals',rows:4,mode:'vocals',format:'float32',budgetMiB:384,useCache:false,provider:'auto',...extra},s=>seen.push(s));
 return {engine,run,seen,log};
}
// The vocals must be exactly a quarter (processor) or nine tenths (chip) of the input, everywhere.
async function levelIs(result,level,file=song){
 const got=audio.openWav(await result.outputs[0].blob.arrayBuffer()),from=audio.openWav(await file.arrayBuffer());
 assert.equal(got.frames,from.frames);let worst=0;for(let i=0;i<from.frames;i++)worst=Math.max(worst,Math.abs(got.readAt(i,0)-level*from.readAt(i,0)));assert.ok(worst<1e-6,'level differs by '+worst);
}
const chipFiles=log=>log.fetched.filter(u=>/webgpu|jsep/.test(u)).length,modelDownloads=log=>log.fetched.filter(u=>/huggingface/.test(u)).length;

for(const [name,gpu] of [['no navigator.gpu','none'],['a null adapter',null],['a software fallback adapter',{isFallbackAdapter:true}],['a fallback flag on adapter.info',{info:{isFallbackAdapter:true}}],['a SwiftShader adapter',{info:{architecture:'swiftshader'}}],['an adapter request that throws',()=>{throw Error('blocked');}]]){
 test('processor is used straight away with '+name,async()=>{
  const r=rig({gpu}),result=await r.run();
  assert.deepEqual([result.device,result.fellBack,r.log.workers.length,chipFiles(r.log)],['cpu',false,1,0]);
  assert.deepEqual(r.log.sessions.map(s=>s.providers),[['wasm']]);assert.ok(r.seen.some(s=>s.device==='cpu'));assert.ok(r.seen.every(s=>!s.notice));await levelIs(result,.25);
 });
}
test('impossible levels from the graphics chip are refused and the processor takes over',async()=>{
 const r=rig({onGpu:(index,make)=>make(50)}),result=await r.run();
 assert.deepEqual([result.device,result.fellBack],['cpu',true]);assert.match(r.log.reason,/impossible levels/);await levelIs(result,.25);
});
test('the worker lowers its parts together and says by how much',async()=>{
 const r=rig({gpu:'none',onCpu:(index,make)=>make(6)}),result=await r.run({mode:'both',format:'pcm24'});
 assert.ok(Math.abs(result.meta.loweredDb+1.58)<.01,'lowered by '+result.meta.loweredDb);
 assert.deepEqual(Array.from(result.outputs,o=>[o.clippedSamples,'rail' in o]),[[0,false],[0,false]]);
});
test('a model download longer than the pinned size is stopped',async()=>{
 await assert.rejects(rig({gpu:'none',modelSize:BYTES.length-1}).run(),/Model download too large/);
});
test('a working graphics chip is used, with graph optimization off',async()=>{
 const r=rig(),result=await r.run();
 assert.deepEqual([result.device,result.fellBack,r.log.workers.length],['gpu',false,1]);
 assert.deepEqual(r.log.sessions,[{providers:['webgpu','wasm'],graph:'disabled',adapter:chip}]);assert.equal(chipFiles(r.log),2);assert.ok(r.seen.some(s=>s.device==='gpu'));await levelIs(result,.9);
 assert.equal(r.log.timers.size,0);
});
test('a current browser adapter gets the requestAdapterInfo that ONNX Runtime 1.18.0 still calls',async()=>{
 const info={vendor:'acme'},adapter={info};await rig({gpu:adapter}).run();
 assert.equal(await adapter.requestAdapterInfo(),info);
});
test('picking the graphics chip by hand also tries a software adapter',async()=>{
 const r=rig({gpu:{isFallbackAdapter:true}}),result=await r.run({provider:'gpu'});assert.equal(result.device,'gpu');
});

const FAILURES={
 'session creation failing':{createFails:'no suitable limits'},
 'the runtime quietly leaving the graphics chip out':{silentlyOnCpu:true},
 'the first segment throwing':{onGpu:(n,make)=>{if(n===1)throw Error('shader failed');return make(.9);}},
 'a middle segment throwing':{onGpu:(n,make)=>{if(n===2)throw Error('out of memory');return make(.9);}},
 'the last segment throwing':{onGpu:(n,make)=>{if(n===3)throw Error('out of memory');return make(.9);}},
 'non-finite output':{onGpu:(n,make)=>{const o=make(.9);if(n===2)o.stems.data[o.stems.data.length*3/4+5]=NaN;return o;}},
 'all-zero output':{onGpu:(n,make)=>make(n===2?0:.9)},
 'silent vocals while unused rows have sound':{onGpu:(n,make)=>{const o=make(0);o.stems.data.fill(.5,0,o.stems.data.length/4);return o;}},
 'the wrong output shape':{onGpu:(n,make)=>{const o=make(.9);if(n===2)o.stems.dims=[1,4,2,8];return o;}},
 'the device being lost while a segment never returns':{onGpu:(n,make,worker)=>{if(n<2)return make(.9);queueMicrotask(()=>worker.lost({reason:'unknown'}));return never;}},
 'an uncaptured GPU error on an output that looks fine':{onGpu:(n,make,worker)=>{if(n===2)worker.events.uncapturederror({error:{message:'validation'}});return make(.9);}}
};
for(const [name,how] of Object.entries(FAILURES)){
 test('falls back to the processor after '+name,async()=>{
  const r=rig(how),result=await r.run();
  assert.deepEqual([result.device,result.fellBack],['cpu',true]);
  assert.equal(r.log.workers.length,2);assert.equal(r.log.workers[0].dead,true);assert.equal(r.log.workers[1].dead,false);
  await levelIs(result,.25);assert.equal(result.meta.chunks,3);assert.equal(r.log.workers[1].runs,3);
  assert.equal(modelDownloads(r.log),1,'the verified model is handed over, not downloaded again');
  const told=r.seen.filter(s=>s.notice);assert.ok(told.length);assert.match(told[0].notice,/now using your processor/);assert.equal(told[0].device,'cpu');assert.equal(r.log.timers.size,0);
 });
}
test('a graphics chip that stops responding is given up on',async()=>{
 const r=rig({onGpu:(n,make)=>n===2?never:make(.9)}),running=r.run();
 while(!(r.log.workers[0]?.runs===2))await new Promise(setImmediate);
 assert.equal(r.log.timers.size,1);[...r.log.timers][0].f();
 const result=await running;assert.deepEqual([result.device,result.fellBack],['cpu',true]);await levelIs(result,.25);
});
test('a worker that crashes on the graphics chip is replaced',async()=>{
 const r=rig({onGpu:(n,make,worker)=>{if(n<2)return make(.9);queueMicrotask(()=>worker.onerror({message:'out of memory'}));return never;}}),result=await r.run();
 assert.equal(result.fellBack,true);await levelIs(result,.25);
});
test('silent input with silent output is not a graphics chip failure',async()=>{
 const quiet=tone(20000,0),r=rig(),result=await r.run({audioFile:quiet});
 assert.deepEqual([result.device,result.fellBack],['gpu',false]);await levelIs(result,.9,quiet);
});
test('a chip lost between two songs is noticed on the next one',async()=>{
 const r=rig();assert.equal((await r.run()).device,'gpu');
 r.log.workers[0].lost({});await new Promise(setImmediate);
 const second=await r.run();assert.deepEqual([second.device,second.fellBack],['cpu',true]);await levelIs(second,.25);
});
test('after one failure Automatic stays on the processor; choosing the chip by hand tries again',async()=>{
 let fail=true;const r=rig({onGpu:(n,make)=>{if(fail)throw Error('boom');return make(.9);}});
 await r.run();const second=await r.run();
 assert.deepEqual([second.device,second.fellBack,r.log.workers.length],['cpu',false,2]);await levelIs(second,.25);
 fail=false;const third=await r.run({provider:'gpu'});assert.deepEqual([third.device,r.log.workers.length],['gpu',3]);await levelIs(third,.9);
});
test('when the processor fails too, the job ends with its error and nothing is returned',async()=>{
 const r=rig({createFails:'no chip',onCpu:()=>{throw Error('processor ran out of memory');}});
 await assert.rejects(r.run(),/processor ran out of memory/);assert.equal(r.log.workers.length,2);
});
test('a download failure is reported as itself, not blamed on the graphics chip',async()=>{
 const r=rig({downloadFails:true});await assert.rejects(r.run(),/HTTP 503/);assert.equal(r.log.workers.length,1);assert.ok(r.seen.every(s=>!s.notice));
});
test('time left appears only after a second segment has been timed, ignoring the warm-up one',async()=>{
 const r=rig({gpu:null}),result=await r.run({audioFile:tone(1000000)});
 assert.equal(result.meta.chunks,4);
 const reports=r.seen.filter(s=>s.stage==='separate').map(s=>[s.progress,s.left]);
 assert.deepEqual(reports,[[0,null],[1,null],[1,null],[2,20],[2,20],[3,10],[3,10],[4,null]]);
});
test('Fastest really runs fewer segments',async()=>{
 const file=tone(2000000),r=rig({gpu:null});
 assert.equal((await r.run({audioFile:file})).meta.chunks,8);assert.equal((await r.run({audioFile:file,fast:true})).meta.chunks,7);
});
test('cancelling ends the worker, and the next job gets a fresh one',async()=>{
 let hang=true;const r=rig({gpu:null,onCpu:(n,make)=>hang?never:make(.25)});
 let settled=false;r.run().finally(()=>{settled=true;});
 while(!(r.log.workers[0]?.runs===1))await new Promise(setImmediate);
 r.engine.stop();assert.equal(r.log.workers[0].dead,true);hang=false;
 await levelIs(await r.run(),.25);assert.equal(r.log.workers.length,2);assert.equal(settled,false);
});

/* ---- The screens ---- */
test('the homepage asks for the processor, stops the worker on Cancel and shows no moving waveform while working',()=>{
 const flow=read('quickflow.js'),home=read('index.template.html'),working=home.match(/<div class="qf-work" data-step="working".*?<div class="qf-done"/s)[0];
 assert.match(flow,/provider:'cpu',fast:job\.speed==='fastest'/);assert.match(flow,/function cancel\(\)\{if\(separating\)engine\.stop\(\);stop\(\);\}/);
 assert.doesNotMatch(working,/<canvas|work-wave|Working on it|0:00/);assert.match(working,/Processing, not playing/);
 for(const key of ['remove-vocals','separate'])assert.ok(require('../quickflow.js').TASKS[key].best,key);assert.match(flow,/radio\.checked=value==='fast'/);
});
test('Stem Separator defaults to Automatic and keeps both manual choices',()=>{
 const page=read('stem-separator.html');assert.match(page,/<select id="provider"><option value="auto" selected>/);
 for(const v of ['cpu','gpu'])assert.ok(page.includes('<option value="'+v+'">'),v);
 assert.ok(page.indexOf('src="stem-run.js"')<page.indexOf('src="stem-page.mjs"'));assert.ok(read('sw.js').includes("'./stem-run.js'"));
});
