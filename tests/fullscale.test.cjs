// No part may be pinned at full scale: every part is lowered by one amount, and the parts still add up.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const tools=require('../tools.js'),audio=require('../analyzer.js'),stems=require('../stems.js'),dsp=require('../mel-roformer-dsp.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const signal=(i,c)=>Math.sin(i/(11+c));
const open=parts=>{const all=Buffer.concat(parts.map(p=>Buffer.from(p)));return audio.openWav(all.buffer.slice(all.byteOffset,all.byteOffset+all.length));};
// A four-part model whose voice is `voice` times the input. In vocal-only use the music is the input minus the voice.
async function separate(voice,{level=.8,format='pcm24',frames=1000,mode='both'}={}){
 const source={frames,chunk:(start,count,segment)=>{const x=new Float32Array(2*segment);for(let c=0;c<2;c++)for(let i=0;i<count;i++)x[c*segment+i]=level*signal(start+i,c);return x;}};
 return stems.streamSeparate(source,4,async(mix,d)=>{const n=d[2],data=new Float32Array(8*n);for(let i=0;i<2*n;i++)data[6*n+i]=voice*mix[i];return {data,dims:[1,4,2,n]};},{segment:100,overlap:10,mode,format,vocalsOnly:true});
}
function check(outputs,{level,gain,step}){
 const [a,b]=outputs.map(o=>open(o.parts));let top=0;
 for(let i=0;i<a.frames;i++)for(let c=0;c<2;c++){const x=a.readAt(i,c),y=b.readAt(i,c);top=Math.max(top,Math.abs(x),Math.abs(y));
  assert.ok(Math.abs(x+y-gain*level*signal(i,c))<3*step,'parts no longer add up at '+i);}
 return top;
}
test('a part over full scale lowers all parts by one amount, and they still add up',async()=>{
 for(const [format,step] of [['pcm24',2**-23],['pcm16',2**-15]]){
  const r=await separate(1.5,{format});assert.ok(r.outputs[0].clippedSamples>0);
  const db=stems.fitFullScale(r.outputs,format),gain=10**(db/20);
  assert.ok(db<0&&Math.abs(gain-1/1.2)<.001,format+' lowered by '+db+' dB');
  assert.deepEqual(r.outputs.map(o=>o.clippedSamples),[0,0]);
  const top=check(r.outputs,{level:.8,gain,step});assert.ok(top>.999&&top<1,'peak '+top);
  // Only the true peaks reach the top: nothing is flattened there.
  const vocals=open(r.outputs.find(o=>o.name==='vocals').parts);for(let i=0;i<vocals.frames;i++)assert.ok(Math.abs(vocals.readAt(i,0)-gain*1.2*signal(i,0))<3*step,'shape changed at '+i);
 }
});
test('parts that fit are not touched',async()=>{
 const r=await separate(.5),before=r.outputs.map(o=>Buffer.concat(o.parts.map(p=>Buffer.from(p))));
 assert.equal(stems.fitFullScale(r.outputs,'pcm24'),0);
 r.outputs.forEach((o,i)=>assert.ok(Buffer.concat(o.parts.map(p=>Buffer.from(p))).equals(before[i])));
});
test('parts made by separate model runs are lowered by the same amount',async()=>{
 const loud=await separate(1.5,{mode:'vocals'}),quiet=await separate(.5,{mode:'vocals'}),outputs=[...loud.outputs,...quiet.outputs];
 const gain=10**(stems.fitFullScale(outputs,'pcm24')/20),w=open(outputs[1].parts);
 assert.ok(gain<.84);for(let i=0;i<w.frames;i++)assert.ok(Math.abs(w.readAt(i,0)-gain*.4*signal(i,0))<3*2**-23);
});
test('32-bit float parts keep their levels: a float file is not clipped',async()=>{
 const r=await separate(1.5,{format:'float32'});assert.equal(stems.fitFullScale(r.outputs,'float32'),0);
 assert.ok(open(r.outputs[0].parts).readAt(17,0)>1);
});

// Best quality: the real worker, DSP and WAV code; the model and the graphics chip are fakes.
async function best(k,level){
 const sent=[],song=new Blob([tools.encode({frames:4410,sampleRate:44100,channels:2,readAt:i=>level*Math.sin(i/9)},'wav32f').buffer]);
 const box={console,Blob,Uint8Array,Float32Array,Float64Array,Int16Array,DataView,ArrayBuffer,Promise,Math,Number,performance,
  URL:{revokeObjectURL(){}},navigator:{gpu:{requestAdapter:async()=>({isFallbackAdapter:false,info:{}})}}};
 box.self=box;box.postMessage=m=>sent.push(m);
 const host={'analyzer.js':['TLAudio',audio],'tools.js':['TLTools',tools],'stems.js':['TLStems',stems],'mel-roformer-dsp.js':['TLRoformerDSP',dsp]};
 box.importScripts=(...names)=>{for(const n of names){
  if(n==='model-registry.js')box.TLModels={runtime:{best:{}},best:{},verifiedURL:async()=>'blob:x',large:async()=>new ArrayBuffer(8)};
  else if(host[n])box[host[n][0]]=host[n][1];
  else box.ort={env:{wasm:{},webgpu:{device:Promise.resolve({lost:new Promise(()=>{}),addEventListener(){}})}},Tensor:class{constructor(type,data){this.data=data;}dispose(){}},
   InferenceSession:{create:async()=>({inputNames:['mix_spec'],outputNames:['stems_spec'],run:async({mix_spec})=>({stems_spec:{data:mix_spec.data.map(v=>v*k),dispose(){}}})})}};
 }};
 vm.createContext(box);vm.runInContext(read('roformer-worker.js'),box);
 await box.onmessage({data:{type:'run',audioFile:song,mode:'both',useCache:false}});
 return sent.at(-1);
}
test('Best quality lowers both parts together when one would go over full scale',async()=>{
 const m=await best(1.5,.8);assert.equal(m.type,'done',m.message);
 const gain=10**(m.meta.loweredDb/20);assert.ok(Math.abs(gain-1/1.2)<.001,'lowered by '+m.meta.loweredDb);
 assert.deepEqual(Array.from(m.outputs,o=>o.clippedSamples),[0,0]);
 const [v,r]=await Promise.all(m.outputs.map(async o=>audio.openWav(await o.blob.arrayBuffer())));
 for(let i=200;i<4200;i++){const x=.8*Math.sin(i/9);assert.ok(Math.abs(v.readAt(i,0)-gain*1.5*x)<2e-4,'voice at '+i);assert.ok(Math.abs(v.readAt(i,0)+r.readAt(i,0)-gain*x)<1e-6,'sum at '+i);}
});
test('Best quality leaves parts that fit at their own level',async()=>{
 const m=await best(.5,.8);assert.equal(m.meta.loweredDb,0);
 const v=audio.openWav(await m.outputs[0].blob.arrayBuffer());assert.ok(Math.abs(v.readAt(1000,0)-.4*Math.sin(1000/9))<2e-4);
});

test('the note says how much the parts were lowered, and nothing when they were not',()=>{
 const {loweredNote}=require('../stem-run.js');
 assert.equal(loweredNote(0,2),'');assert.equal(loweredNote(-1.58,2),'All parts were lowered by the same 1.6 dB so nothing clips.');
 assert.equal(loweredNote(-.001,1),'The level was lowered by less than 0.1 dB so nothing clips.');
});

// Ten minutes with 5 % over full scale kept this way cost over 100 MB (31 Dec 2026).
test('the kept values cost four bytes each, and are still read back in order',async()=>{
 const r=await separate(1.5,{frames:100000}),o=r.outputs.find(x=>x.name==='vocals');
 assert.ok(o.rail.length>1&&o.rail.every(x=>x instanceof Float32Array),'kept as '+typeof o.rail[0]);
 assert.ok(o.rail.reduce((n,x)=>n+x.byteLength,0)<=4*(o.clippedSamples+2*16384),'more room than the samples need');
 const gain=10**(stems.fitFullScale(r.outputs,'pcm24')/20),w=open(o.parts);
 for(let i=0;i<w.frames;i++)for(let c=0;c<2;c++)assert.ok(Math.abs(w.readAt(i,c)-gain*1.2*signal(i,c))<3*2**-23,'wrong value at '+i);
});

// Clipped-peak repair: the rebuilt peaks may pass full scale, so both files come down together.
const sine=(level,top,mode='declip',extra={})=>{
 const source=Float32Array.from({length:4410},(_,i)=>Math.max(-top,Math.min(top,level*Math.sin(i/9))));
 const r=tools.repair(tools.encode({frames:source.length,sampleRate:44100,channels:1,readAt:i=>source[i]},'wav32f').buffer,{mode,clipLevel:top,fit:true,...extra});
 const [fixed,removed]=r.outputs.map(o=>audio.openWav(o.buffer));
 return {r,source,fixed,removed,peak:Math.max(...[fixed,removed].map(w=>{let p=0;for(let i=0;i<w.frames;i++)p=Math.max(p,Math.abs(w.readAt(i,0)));return p;}))};
};
test('clipped-peak repair past full scale lowers both files by one amount and says so',()=>{
 const {r,source,fixed,removed,peak}=sine(1.5,.98);
 assert.ok(r.edits>0&&r.loweredDb<-.5,'lowered by '+r.loweredDb);const gain=10**(r.loweredDb/20);
 assert.ok(peak<=1&&peak>.999,'peak '+peak);assert.deepEqual(r.outputs.map(o=>o.outOfRangeSamples),[0,0]);
 for(let i=0;i<source.length;i++)assert.ok(Math.abs(fixed.readAt(i,0)+removed.readAt(i,0)-gain*source[i])<1e-6,'the two files no longer add up at '+i);
 assert.match(r.loweredNote,/^Both files were lowered by \d+\.\d dB so nothing goes over full scale\.$/);assert.ok(r.note.endsWith(r.loweredNote));
});
test('clipped-peak repair that fits keeps the level, and other repairs are left alone',()=>{
 const {r,source,fixed}=sine(.6,.5);assert.ok(r.edits>0);assert.equal(r.loweredDb,0);assert.equal(r.loweredNote,'');
 for(let i=0;i<source.length;i++)if(Math.abs(source[i])<.5)assert.equal(fixed.readAt(i,0),source[i]);
 const engine=sine(1.5,.98,'declip',{fit:false});assert.equal(engine.r.loweredDb,0);assert.ok(engine.peak>1,'without being asked to fit, the engine keeps the levels');
 const hum=sine(1.5,1.4,'dehum');assert.equal(hum.r.loweredDb,0);assert.ok(hum.peak>1);
});

test('a repair chain is brought under full scale once, at its end',()=>{
 const studio=require('../studio.js'),source=Float32Array.from({length:4410},(_,i)=>Math.max(-.98,Math.min(.98,1.5*Math.sin(i/9))));
 const input=tools.encode({frames:source.length,sampleRate:44100,channels:1,readAt:i=>source[i]},'wav32f').buffer;
 const r=studio.chain(input,[{mode:'declip',amount:1,clipLevel:.98,clipMax:32}]),w=audio.openWav(r.buffer);
 let peak=0;for(let i=0;i<w.frames;i++)peak=Math.max(peak,Math.abs(w.readAt(i,0)));
 assert.ok(r.loweredDb<-.5&&peak<=1&&peak>.999,'peak '+peak+', lowered by '+r.loweredDb);
 assert.match(r.loweredNote,/^The result was lowered by \d+\.\d dB so nothing goes over full scale\.$/);assert.ok(r.note.endsWith(r.loweredNote));
 assert.ok(Math.abs(w.readAt(1,0)-10**(r.loweredDb/20)*source[1])<1e-6);
});
