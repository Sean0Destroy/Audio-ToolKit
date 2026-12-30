'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{createHash,webcrypto}=require('node:crypto');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const registry=require('../model-registry.js'),tools=require('../tools.js'),audio=require('../analyzer.js'),speech=require('../speech.js'),station=require('../workstation.js'),studio=require('../studio.js');
const sha=b=>createHash('sha256').update(b).digest('hex');
const reply=bytes=>async()=>new Response(bytes);
const wav=(frames,rate,channels)=>tools.encode({frames,sampleRate:rate,channels,readAt:(i,c)=>.2*Math.sin(i/7+c)},'wav32f').buffer;

test('outside engines: exact bytes pass; a changed or oversized file is refused',async()=>{
 const good=Buffer.from('engine bytes'),file={url:'https://example.invalid/e.js',max:good.length,sha256:sha(good)},options=b=>({fetcher:reply(b),subtle:webcrypto.subtle});
 assert.equal((await registry.fetchVerified(file,options(good))).byteLength,good.length);
 const bad=Buffer.from(good);bad[0]^=1;
 await assert.rejects(registry.fetchVerified(file,options(bad)),/SHA-256/);
 await assert.rejects(registry.fetchVerified(file,options(Buffer.concat([good,good]))),/larger than expected/);
 await assert.rejects(registry.fetchVerified(file,{fetcher:async()=>new Response('',{status:503})}),/HTTP 503/);
 for(const f of [...Object.values(registry.runtime.ort).flatMap(Object.values),...Object.values(registry.runtime.ffmpeg)]){assert.match(f.sha256,/^[a-f0-9]{64}$/);assert.ok(f.max>0);}
 for(const m of Object.values(registry.models))assert.match(m.url,/\/resolve\/[a-f0-9]{40}\//);
});

// Runs a worker script with fake browser globals. `served` is what every download returns.
function worker(script,served,extra={}){
 const posted=[],imported=[];
 const box={console,crypto:webcrypto,Blob,Response,ArrayBuffer,Uint8Array,Float32Array,Float64Array,Int16Array,DataView,TextDecoder,TextEncoder,btoa,atob,URL:{createObjectURL:()=>'blob:checked',revokeObjectURL(){}},navigator:{},fetch:reply(served),...extra};
 box.self=box;box.postMessage=m=>posted.push(m);box.location={href:'https://example.invalid/'+script};
 box.importScripts=(...names)=>{for(const n of names){if(n.startsWith('blob:')){imported.push(n);continue;}assert.ok(!/^https?:/.test(n),'unchecked remote script '+n);vm.runInContext(read(n),box);}};
 vm.createContext(box);vm.runInContext(read(script),box);
 return {box,posted,imported,send:data=>box.onmessage({data})};
}

test('the converter runs nothing when the engine bytes are wrong',async()=>{
 const w=worker('media-worker.js',Buffer.from('not ffmpeg'));
 await w.send({type:'test',consent:true});
 assert.equal(w.imported.length,0);assert.match(w.posted.at(-1).message,/SHA-256/);
});
test('the separator runs nothing when the engine bytes are wrong',async()=>{
 const w=worker('stem-worker.js',Buffer.from('not onnx'),{caches:undefined});
 await w.send({type:'run',audioFile:new Blob([wav(44100,44100,2)]),model:'vocals',rows:4,mode:'both',format:'pcm16',budgetMiB:96,provider:'cpu',useCache:false});
 assert.equal(w.imported.length,0);assert.match(w.posted.at(-1).message,/SHA-256/);
});
test('a converter engine that crashed is rebuilt, not reused',async()=>{
 const good=Buffer.from('fake core');let built=0;
 const w=worker('media-worker.js',good,{createFFmpegCore:async()=>{built++;const files={};return {FS:{writeFile:(p,v)=>{files[p]=v;},unlink:p=>{delete files[p];},stat:()=>({size:0}),readFile:()=>new Uint8Array()},exec(){},ffprobe(){throw new WebAssembly.RuntimeError('trap');},reset(){},setTimeout(){},setLogger(){}};}});
 for(const f of Object.values(vm.runInContext('TLModels.runtime.ffmpeg',w.box))){f.sha256=sha(good);f.max=good.length;}
 await w.send({type:'convert',consent:true,options:{profile:'wav32f'},files:[0,1].map(i=>Object.assign(new Blob([good]),{name:'a\u202e'+i+'.wav'}))});
 const done=w.posted.at(-1);assert.equal(done.type,'done',done.message);assert.equal(built,2);assert.equal(w.imported.length,1);
 assert.deepEqual(Array.from(done.report.files,f=>f.source),['a0.wav','a1.wav']);
});

test('speech output from the app passes its own validation, mono and stereo',()=>{
 const engine={create:()=>({frameLength:480,process:f=>Float32Array.from(f),destroy(){}})};
 for(const channels of [1,2]){
  const source=wav(4410,44100,channels),r=speech.process(speech.prepare(source),engine),out=Buffer.concat(r.parts.map(p=>Buffer.from(p.buffer||p,p.byteOffset||0,p.byteLength)));
  const v=station.validateModelOutput(source,[{name:'speech-enhanced',buffer:out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength)}],{kind:'speech'});
  assert.equal(v.shapeAndFinite,true);
 }
});
test('a vocals plus instrumental pair is accepted as a stem result',()=>{
 const b=wav(1000,44100,2),r=station.validateModelOutput(b,[{name:'Song - vocals',buffer:b},{name:'Song - instrumental',buffer:b}]);
 assert.equal(r.shapeAndFinite,true);
 assert.throws(()=>station.validateModelOutput(b,[{name:'vocals',buffer:b}]),/all isolated stems/);
});

test('repair presets outside the allowed ranges fail on load',()=>{
 for(const stage of [{mode:'dehum',mainsHz:55},{mode:'declip',clipMax:999999},{mode:'spectral-region',bandLow:-500},{mode:'denoise',noiseStart:2,noiseEnd:1}])assert.throws(()=>studio.validateChain([{amount:1,...stage}]),/Invalid stage/);
 for(const preset of Object.values(studio.presets))assert.doesNotThrow(()=>studio.validateChain(preset));
});

test('a foreign extensible WAV subtype is refused',async()=>{
 const b=Buffer.alloc(72);b.write('RIFF',0);b.writeUInt32LE(64,4);b.write('WAVE',8);b.write('fmt ',12);b.writeUInt32LE(40,16);
 [65534,2].forEach((v,i)=>b.writeUInt16LE(v,20+2*i));b.writeUInt32LE(48000,24);b.writeUInt32LE(192000,28);[4,16,22,16].forEach((v,i)=>b.writeUInt16LE(v,32+2*i));b.writeUInt32LE(1,44);b.fill(7,48,60);b.write('data',60);b.writeUInt32LE(4,64);
 assert.equal(await tools.wavInfo(new Blob([b])),null);
});
test('16-bit listening copy keeps shape and level; names differing only by case clash in ZIPs',async()=>{
 const w=audio.openWav(await (await tools.pcm16Copy(new Blob([wav(500,48000,2)]))).arrayBuffer());
 assert.deepEqual([w.frames,w.channels,w.sampleRate],[500,2,48000]);assert.ok(Math.abs(w.readAt(10,0)-.2*Math.sin(10/7))<.001);
 assert.throws(()=>tools.zipStore([{name:'A.wav',buffer:new ArrayBuffer(1)},{name:'a.wav',buffer:new ArrayBuffer(1)}]),/Invalid ZIP/);
});

test('offline cache: fresh install, query strings, server errors, no takeover of open tabs',async()=>{
 const handlers={},installed=[],asked=[];let status=200,claimed=false;
 const scope='https://example.invalid/app/';
 const box={URL,Response,Request:class{constructor(url,init){this.url=url;this.cache=init.cache;}},fetch:async()=>new Response('net',{status}),
  caches:{open:async()=>({addAll:async list=>installed.push(...list),match:async url=>{asked.push(url);return new Response('saved');}}),keys:async()=>[],delete:async()=>true},
  self:{location:{origin:'https://example.invalid'},registration:{scope},clients:{claim:()=>{claimed=true;}},addEventListener:(name,fn)=>{handlers[name]=fn;}}};
 vm.createContext(box);vm.runInContext(read('sw.js'),box);
 const wait=async name=>{let p;handlers[name]({waitUntil:x=>{p=x;}});await p;};
 await wait('install');await wait('activate');
 assert.ok(installed.length>10&&installed.every(r=>r.cache==='reload'));assert.equal(claimed,false);
 const get=async url=>{let p=null;handlers.fetch({request:{method:'GET',url},respondWith:x=>{p=x;}});return p&&(await p).text();};
 assert.equal(await get(scope+'tools.js?v=2'),'net');
 status=503;assert.equal(await get(scope+'tools.js?v=2'),'saved');assert.equal(asked.at(-1),scope+'tools.js');
 assert.equal(await get(scope+'unknown.js'),null);
});

test('no tool page allows inline scripts',()=>{
 for(const page of ['editor.html','media-lab.html','restoration-studio.html','stem-separator.html','workstation.html']){
  const scripts=/script-src ([^;"]*)/.exec(read(page))[1];assert.ok(!scripts.includes("'unsafe-inline'"),page);
 }
 for(const page of ['editor.html','workstation.html'])assert.ok(!/ style="/.test(read(page)),page);
});
