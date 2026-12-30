'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const F=require('../quickflow.js'),Q=require('../quick-clean.js'),T=require('../tools.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const wav=(frames,format='wav24',readAt=i=>i<frames/2?.25:-.75)=>new Blob([T.encode({sampleRate:48000,frames,channels:2,readAt},format).buffer]);
test('every task card opens a real page or view',()=>{
 const home=read('index.template.html'),cards=[...home.matchAll(/<a class="task-card" id="([^"]+)" href="([^"]+)"/g)];assert.equal(cards.length,6);
 for(const [,id,href] of cards){assert.ok(Object.hasOwn(F.TASKS,href.slice(1)),id);const more=F.TASKS[href.slice(1)].advanced[0];if(more.startsWith('#'))assert.ok(home.includes('data-view="'+more.slice(1)+'"')||home.includes('id="'+more.slice(1)+'"'),id);else assert.ok(fs.existsSync(path.join(__dirname,'..',more)),id);}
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
 assert.equal(F.outputName('.wav','vocals'),'audio - vocals.wav');assert.equal(F.outputName('take.wav','converted','mp3'),'take - converted.mp3');assert.equal(F.outputName('Été 2026.flac','vocals'),'Été 2026 - vocals.wav');assert.ok(F.outputName('x'.repeat(500)+'.wav','vocals').length<100);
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
 let checks=0;await assert.rejects(()=>Q.workingFile(wav(4800),p,{tools:T,live:()=>++checks<3}),/Cancelled/);
 assert.equal(await Q.workingFile(wav(4800),p,{tools:T,live:()=>false}),null);
});
test('unreadable files ask for the converter, then use it once allowed',async()=>{
 const p=Q.plan({task:'voice',method:'vocals',consent:true}),aiff=new Blob(['FORM....AIFF and more bytes']),decode=async()=>{throw Error('no');};
 await assert.rejects(()=>Q.workingFile(aiff,p,{tools:T,decode}),e=>e.needsConverter===true);
 const held=[],out=await Q.workingFile(aiff,p,{tools:T,decode,decoding:v=>held.push(v),convert:async()=>wav(480)});assert.equal((await T.wavInfo(out)).frames,480);assert.deepEqual(held,[true,false]);
});
test('every task choice has a plan the engines accept',()=>{
 for(const c of F.TASKS['remove-vocals'].choices)assert.equal(Q.plan({task:'voice',method:c[0],consent:true}).options.model,'vocals');
 for(const c of F.TASKS.separate.choices){const p=Q.plan({task:'stems',method:c[0],consent:true});assert.equal(p.options.rows,Number(c[0]));assert.equal(p.options.mode,'stems');}
 assert.throws(()=>Q.plan({task:'stems',method:'4'}),/download/);
 const formats=require('../formats.js');for(const c of F.TASKS.convert.choices)assert.ok(Object.hasOwn(formats.profiles,c[0]),c[0]);
 for(const c of F.TASKS.repair.choices){const r=T.repair(T.encode({sampleRate:44100,frames:4410,channels:1,readAt:i=>.3*Math.sin(i/20)},'wav24').buffer,c[0].startsWith('hum')?{mode:'dehum',mainsHz:Number(c[0].slice(3))}:{mode:c[0]});assert.equal(r.outputs.length,2,c[0]);}
});
test('limits are said at pick time, per task',()=>{
 assert.match(F.problem('separate',{size:9e6,seconds:540},'6',Q),/8 minutes 20/);assert.equal(F.problem('separate',{size:9e6,seconds:540},'4',Q),'');
 assert.match(F.problem('convert',{size:140*1048576},'mp3',Q),/128 MB/);assert.match(F.problem('levels',{size:9e6,seconds:700},'-1',Q),/limit is 10/);
 const long={seconds:200,channels:2,rate:44100};assert.match(F.problem('repair',{size:35e6,seconds:200,info:long},'declick',Q),/short clips/);assert.equal(F.problem('repair',{size:35e6,seconds:100,info:{...long,seconds:100}},'declick',Q),'');
});
test('peak level is set exactly, in blocks, at the source rate',async()=>{
 for(const f of ['wav16','wav24','wav32f']){
  const source=wav(200001,f,i=>i===150000?-.5:.1),info=await T.wavInfo(source),r=await T.peakNormalize(source,info,-1),out=await T.wavInfo(r.blob);
  assert.deepEqual([out.rate,out.channels,out.bits,out.frames],[48000,2,24,200001],f);assert.ok(Math.abs(r.sourcePeakDbfs+6.02)<.01,f);
  const peaks=await F.peaks(r.blob,T,1);const d=new DataView(await r.blob.slice(44+150000*6,44+150000*6+3).arrayBuffer());assert.ok(Math.abs(T.sampleReader(out)(d,0)+10**(-1/20))<1e-4,f);assert.ok(peaks);
 }
 const odd=new Blob([T.encode({sampleRate:44100,frames:3,channels:1,readAt:()=>.5},'wav24').buffer]),r=await T.peakNormalize(odd,await T.wavInfo(odd),-3);assert.equal(r.blob.size,54);
 const silent=wav(100,'wav16',()=>0);await assert.rejects(async()=>T.peakNormalize(silent,await T.wavInfo(silent),-1),/silent/);
});
test('the screen template has every part the script asks for',()=>{
 const home=read('index.template.html'),template=home.match(/<template id="flow-template">.*?<\/template>/s)[0];assert.ok(home.includes('id="flows"'));
 const used=new Set([...read('quickflow.js').matchAll(/\bel\((?:[\w.]+\?)?'([a-z-]+)'(?::'([a-z-]+)')?\)/g)].flatMap(m=>[m[1],m[2]].filter(Boolean)));assert.ok(used.size>30,String(used.size));
 for(const name of used)assert.ok(template.includes('data-el="'+name+'"'),name);
});
test('every page carries the hexagon logo, its favicon and no wave logo',()=>{
 const hexagon='M32 4L56.2 18V46L32 60L7.8 46V18Z';
 for(const p of ['index.template.html','editor.html','media-lab.html','workstation.html','restoration-studio.html','stem-separator.html']){const s=read(p),brand=s.match(/<a class="tl-brand".*?<\/a>/s)[0];assert.ok(brand.includes(hexagon),p);assert.ok(s.includes('href="favicon.svg"'),p);assert.doesNotMatch(s,/M2 12h3l2-7|M440 115h7/,p);}
 for(const f of ['icon.svg','favicon.svg'])assert.ok(read(f).includes(hexagon),f);
});
test('convert refuses at pick time exactly what the converter would refuse',()=>{
 const formats=require('../formats.js');
 for(const [choice] of F.TASKS.convert.choices)for(const rate of [44100,48000,96000])for(const channels of [1,2])for(const seconds of [200,340,390,460,520,600]){
  const info={rate,channels,seconds},said=F.problem('convert',{size:9e6,seconds,info},choice,Q);let refused=false;
  try{formats.plan({rate,channels,duration:seconds},{profile:choice});}catch(e){assert.match(e.message,/128 MiB/);refused=true;}
  assert.equal(!!said,refused,[choice,rate,channels,seconds].join(' '));
 }
});
test('repair refuses a long compressed file at pick time, and Cancel cannot start a worker late',()=>{
 assert.match(F.problem('repair',{size:8e6,seconds:400,info:null},'declick',Q),/short clips/);assert.equal(F.problem('repair',{size:8e6,seconds:200,info:null},'declick',Q),'');
 const s=read('quickflow.js');assert.match(s,/options\.format='pcm16';\n  if\(!job\.live\(\)\)return null;/);assert.match(s,/throw tooBig;\n   if\(!job\.live\(\)\)return null;/);
});
