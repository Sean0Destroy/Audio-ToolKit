'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const A=require('../analyzer.js'),T=require('../tools.js'),E=require('../editor.js'),R=require('../range-picker.js'),M=require('../trim.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const wav=(frames,readAt,{rate=8000,channels=1,format='wav32f'}={})=>new Blob([T.encode({frames,channels,sampleRate:rate,readAt},format).buffer]);
const open=async blob=>M.wavSource(blob,await T.wavInfo(blob),T);
const decode=async blob=>A.openWav(await blob.arrayBuffer(),256*1048576);
const samples=async(blob,c=0)=>{const w=await decode(blob);return Array.from({length:w.frames},(_,i)=>w.readAt(i,c));};
const bytes=async blob=>Buffer.from(await blob.arrayBuffer());
const ramp=()=>wav(8,i=>i/8);
const r=(start,end)=>({start,end});

test('keep and cut lists become sample-exact parts',async()=>{
 assert.deepEqual(E.segments('keep',[r(5,7),r(1,3)],8,8000),[r(1,3),r(5,7)]);
 assert.deepEqual(E.segments('cut',[r(2,5)],8,8000),[r(0,2),r(5,8)]);
 assert.deepEqual(E.segments('keep',[r(1,3),r(3,6)],8,8000),[r(1,6)],'touching ranges have no join');
 assert.deepEqual(E.segments('keep',[r(0,8)],8,8000),[r(0,8)]);
 const source=await open(ramp());
 const out=async(mode,ranges)=>samples((await E.renderSegments(source,E.segments(mode,ranges,8,8000),{format:'wav32f'})).blob).then(x=>x.map(v=>v*8));
 assert.deepEqual(await out('keep',[r(1,3),r(5,7)]),[1,2,5,6]);
 assert.deepEqual(await out('cut',[r(2,5)]),[0,1,5,6,7]);
 assert.deepEqual(await out('cut',[r(0,2),r(6,8)]),[2,3,4,5]);
});
test('impossible selections are refused',()=>{
 assert.throws(()=>E.segments('cut',[r(0,8)],8,8000),/entire/);assert.throws(()=>E.segments('cut',[r(0,4),r(4,8)],8,8000),/entire/);
 assert.throws(()=>E.segments('keep',[r(1,4),r(3,6)],8,8000),/overlap/);assert.throws(()=>E.segments('keep',[r(1,9)],8,8000),/inside/);
 assert.throws(()=>E.segments('keep',[r(3,3)],8,8000),/inside/);assert.throws(()=>E.segments('keep',[],8,8000),/at least one/);
 assert.throws(()=>E.segments('keep',Array.from({length:E.MAX_RANGES+1},(_,i)=>r(i*2,i*2+1)),100,8000),/up to 23/);
 const most=Array.from({length:E.MAX_RANGES},(_,i)=>r(i*4+1,i*4+3));assert.equal(E.segments('keep',most,200,8000).length,23);assert.equal(E.segments('cut',most,200,8000).length,24);
});
test('without fades the block renderer equals the editor cut operations',async()=>{
 const blob=wav(5000,(i,c)=>Math.sin(i/7+c)*.5,{channels:2}),cut=[r(100,900),r(2000,2001),r(4000,5000)];
 const old=E.render(await blob.arrayBuffer(),[...cut].reverse().map(x=>({kind:'cut',...x}))),made=await E.renderSegments(await open(blob),E.segments('cut',cut,5000,8000),{format:'wav32f'});
 assert.equal(made.frames,old.frames);
 for(const c of [0,1]){const w=A.openWav(old.buffer);assert.deepEqual(await samples(made.blob,c),Array.from({length:w.frames},(_,i)=>w.readAt(i,c)));}
});
test('fades ramp to silence only where a cut was made',async()=>{
 const source=await open(wav(16,()=>.5));
 const cut=await E.renderSegments(source,E.segments('cut',[r(6,10)],16,8000),{fade:3,format:'wav32f'});
 assert.deepEqual(await samples(cut.blob),[.5,.5,.5,.5,.25,0,0,.25,.5,.5,.5,.5]);
 const keep=await E.renderSegments(source,[r(4,12)],{fade:3,format:'wav32f'});assert.deepEqual(await samples(keep.blob),[0,.25,.5,.5,.5,.5,.25,0]);
 const edges=await E.renderSegments(source,[r(0,16)],{fade:3,format:'wav32f'});assert.deepEqual(await samples(edges.blob),Array(16).fill(.5));
 // A part shorter than two fades is split between them instead of overlapping.
 assert.deepEqual(await samples((await E.renderSegments(source,[r(4,8)],{fade:8,format:'wav32f'})).blob),[0,.5,.5,0]);
 await assert.rejects(E.renderSegments(source,[r(4,8)],{fade:401}),/Invalid export/);
});
test('unchanged audio is the source bytes, for every WAV format',async()=>{
 for(const format of ['wav16','wav24','wav32f'])for(const channels of [1,2]){
  const blob=wav(1001,(i,c)=>Math.sin(i/11+c)*.9,{channels,format}),source=await open(blob),w=await decode(blob);
  assert.equal(source.format,format);
  for(const fade of [0,5]){
   const out=await E.renderSegments(source,[r(100,901)],{fade,format}),made=await decode(out.blob);
   assert.deepEqual([made.frames,made.bits,made.channels,made.sampleRate],[801,w.bits,channels,8000]);
   for(let i=fade;i<801-fade;i++)for(let c=0;c<channels;c++)assert.equal(made.readAt(i,c),w.readAt(100+i,c));
  }
  // Decoding and re-encoding the same samples gives the same file as passing the bytes through.
  const slow=await E.renderSegments({...source,raw:undefined},[r(100,901)],{format}),fast=await E.renderSegments(source,[r(100,901)],{format});
  assert.ok((await bytes(slow.blob)).equals(await bytes(fast.blob)),format+' '+channels);
 }
});
test('the original sample rate is kept',async()=>{
 for(const rate of [8000,22050,44100,48000,88200,96000,192000]){
  const out=await E.renderSegments(await open(wav(rate,i=>Math.sin(i/50)*.3,{rate,format:'wav24'})),[r(10,rate/2)],{fade:Math.round(rate*.005),format:'wav24'}),w=await decode(out.blob);
  assert.deepEqual([out.rate,w.sampleRate,w.frames],[rate,rate,rate/2-10]);
 }
});
test('a song longer than three minutes is cut to the sample',async()=>{
 const rate=44100,frames=rate*192,value=i=>(i%1000)/2000,source=await open(wav(frames,i=>value(i),{rate,channels:2,format:'wav16'}));
 assert.ok(frames*2>E.MAX,'longer than the in-memory editor accepts');
 const cut=[r(rate*10,rate*20),r(rate*190,frames)],out=await E.renderSegments(source,E.segments('cut',cut,frames,rate),{fade:Math.round(rate*.005),format:'wav16'});
 assert.equal(out.frames,rate*(192-12));
 const info=await T.wavInfo(out.blob),at=async i=>(await M.wavSource(out.blob,info,T).read(i,1))[1][0],near=(a,b)=>assert.ok(Math.abs(a-b)<1/32768,a+' '+b);
 assert.equal(info.frames,out.frames);
 near(await at(0),0);near(await at(rate*5+123),value(rate*5+123));near(await at(rate*10),0);near(await at(rate*10+999),value(rate*20+999));near(await at(out.frames-1000),value(rate*190-1000));near(await at(out.frames-1),0);
});
test('a smaller format counts samples beyond full scale, and cancel stops a render',async()=>{
 const source=await open(wav(4,i=>[1.5,-1.5,.5,0][i])),out=await E.renderSegments(source,[r(0,4)],{format:'wav16'});
 assert.equal(out.clippedSamples,2);assert.deepEqual(await samples(out.blob),[32767/32768,-1,.5,0]);
 assert.equal(await E.renderSegments(source,[r(0,4)],{format:'wav16',live:()=>false}),null);
 // An odd number of bytes is padded so the file stays well formed.
 assert.equal((await E.renderSegments(source,[r(0,3)],{format:'wav24'})).blob.size,54);
});
test('undo and redo walk the range list',()=>{
 const h=E.history({mode:'keep',fade:5,ranges:[r(1,4)]});h.push({mode:'keep',fade:5,ranges:[r(1,4),r(6,7)]});h.push({mode:'cut',fade:5,ranges:[r(1,4),r(6,7)]});
 assert.equal(h.undo().mode,'keep');assert.deepEqual(h.undo().ranges,[r(1,4)]);assert.equal(h.canUndo,false);assert.equal(h.redo().ranges.length,2);
});
test('typed times map to exact frames',()=>{
 assert.equal(R.formatTime(44100*83+22050,44100),'1:23.500');assert.equal(R.formatTime(0,8000),'0:00.000');
 for(const [text,seconds] of [['1:23.5',83.5],['83.5',83.5],[' 83,5 ',83.5],['.5',.5],['0:07',7],['3:12.000',192]])assert.equal(R.parseTime(text,48000),seconds*48000,text);
 for(const text of ['','abc','-1','1:75','1:2:3','1e3'])assert.equal(R.parseTime(text,48000),null,text);
});
test('handles stop at their neighbours, new ranges find free space, zoom keeps its focus',()=>{
 const list=[r(10,20),r(30,40)];
 assert.deepEqual(R.moveEdge(list,0,'end',99,100)[0],r(10,30));assert.deepEqual(R.moveEdge(list,1,'start',0,100)[1],r(20,40));
 assert.deepEqual(R.moveEdge(list,0,'start',25,100)[0],r(19,20));assert.deepEqual(R.moveEdge(list,1,'end',999,100)[1],r(30,100));
 assert.deepEqual(R.markEdge(list,0,'start',25,100)[0],r(25,30));assert.deepEqual(R.markEdge(list,0,'start',50,100)[0],r(29,30));assert.deepEqual(R.markEdge(list,1,'start',60,100)[1],r(60,100));
 assert.deepEqual(R.markEdge(list,1,'end',25,100)[1],r(20,25));assert.deepEqual(R.markEdge(list,0,'start',5,100)[0],r(5,20));
 assert.deepEqual(R.freeRange(list,100,70),r(65,75));assert.deepEqual(R.freeRange(list,100,15),r(65,75));assert.equal(R.freeRange([r(0,100)],100,0),null);
 assert.deepEqual(R.zoomView({from:0,to:1000},2,250,1000,10),{from:125,to:625});assert.deepEqual(R.zoomView({from:125,to:625},.25,300,1000,10),{from:0,to:1000});assert.deepEqual(R.zoomView({from:0,to:20},8,0,1000,10),{from:0,to:10});
});
test('waveform peaks cover every sample of both channels',async()=>{
 const peaks=await R.summarize(await open(wav(70000,(i,c)=>i===300&&c===0?.75:i===69999&&c===1?-.5:0,{channels:2})));
 assert.equal(peaks.length,Math.ceil(70000/R.BUCKET)*2);assert.equal(peaks[3],.75);assert.equal(peaks.at(-2),-.5);assert.equal(peaks[1],0);
});
const blob=(...parts)=>new Blob(parts.map(p=>typeof p==='string'?Buffer.from(p,'latin1'):Buffer.from(p)));
const be=(v,n)=>Array.from({length:n},(_,i)=>Math.floor(v/256**(n-1-i))%256);
const box=(name,...body)=>{const b=Buffer.concat(body.map(x=>Buffer.from(x)));return Buffer.concat([Buffer.from(be(b.length+8,4)),Buffer.from(name),b]);};
const mp4=(rate,codec)=>blob(box('ftyp',Buffer.from('M4A \0\0\0\0')),box('moov',box('trak',box('mdia',box('mdhd',[0,0,0,0,...be(0,8),...be(rate,4),...be(0,8)]),box('hdlr',Buffer.from('\0\0\0\0\0\0\0\0soun\0\0\0\0')),box('minf',box('stbl',box('stsd',[0,0,0,0,0,0,0,1],box(codec,Buffer.alloc(28)))))))));
test('the sample rate is read from the file itself',async()=>{
 const rate=async b=>(await M.fileRate(b))?.rate??null;
 assert.deepEqual(await M.fileRate(blob('fLaC',[0,0,0,34],Array(10).fill(0),[96000>>12,(96000>>4)&255,(96000&15)<<4|2|1,0x70],Array(20).fill(0))),{rate:96000,bits:24});
 // MPEG-1 layer III, 128 kbps, 44.1 kHz: 417 bytes a frame, after an ID3 tag.
 const frame=Buffer.alloc(417);frame.set([255,251,144,0]);
 assert.equal(await rate(blob('ID3',[4,0,0,0,0,0,10],Array(10).fill(0),frame,frame)),44100);
 assert.equal(await rate(blob(frame,frame)),44100);assert.equal(await rate(blob([255,251,144,0],Array(600).fill(0))),null,'one header is not enough');
 const page=packet=>blob('OggS',Array(22).fill(0),[1,packet.length],packet);
 assert.equal(await rate(page(Buffer.from([1,...Buffer.from('vorbis'),0,0,0,0,2,0,0x7d,0,0,0,0,0,0]))),32000);
 assert.equal(await rate(page(Buffer.from('OpusHead\x01\x02\0\0\0\0\0\0\0\0\0','latin1'))),48000);
 assert.equal(await rate(blob('FORM',be(100,4),'AIFF','COMM',be(18,4),[0,2,0,0,0,9,0,16],[0x40,0x0e,0xac,0x44,0,0,0,0,0,0])),44100);
 assert.equal(await rate(blob('RIFF',[100,0,0,0],'WAVE','fmt ',[16,0,0,0,2,0,1,0,0x22,0x56,0,0],Array(8).fill(0))),22050);
 assert.equal(await rate(mp4(48000,'mp4a')),48000);assert.equal(await rate(mp4(96000,'alac')),96000);assert.equal(await rate(mp4(22050,'mp4a')),null,'SBR plays at twice this rate');
 assert.equal(await rate(blob([255,241,0x4c,0x80],Array(20).fill(0))),48000);
 assert.equal(await rate(blob('just some text, not audio')),null);assert.equal(await rate(blob([1,2])),null);
});
test('a file cut off inside its header gives no rate, never a wrong one',async()=>{
 const ogg=blob('OggS',Array(22).fill(0),[1,30],[1],'vorbis',[0,0,0,0,2,0,0x7d,0,0,0,0,0]);
 const riff=blob('RIFF',[100,0,0,0],'WAVE','fmt ',[16,0,0,0,2,0,1,0,0x22,0x56,0,0],Array(8).fill(0));
 const aiff=blob('FORM',be(100,4),'AIFF','COMM',be(18,4),[0,2,0,0,0,9,0,16],[0x40,0x0e,0xac,0x44,0,0,0,0,0,0]);
 const m4a=blob(box('ftyp',Buffer.from('M4A \0\0\0\0')),box('moov',box('trak',box('mdia',box('hdlr',Buffer.from('\0\0\0\0\0\0\0\0soun\0\0\0\0')),box('mdhd',[0,0,0,0,...be(0,8),...be(48000,4),...be(0,8)])))));
 const whole=m4a.size;assert.deepEqual(await M.fileRate(m4a),{rate:48000});
 for(const [name,file,cuts] of [['Ogg',ogg,[35,41,43]],['WAV',riff,[24,25,27]],['AIFF',aiff,[30,32,33]],['MP4',m4a,[whole-12,whole-10,whole-9]]])
  for(const n of cuts)assert.equal(await M.fileRate(file.slice(0,n)),null,name+' cut at '+n);
});
test('a decoded file keeps its own rate or goes to the converter',async()=>{
 const flac=blob('fLaC',[0,0,0,34],Array(10).fill(0),[96000>>12,(96000>>4)&255,(96000&15)<<4,0xf0],Array(20).fill(0)),asked=[];
 const decoder=hz=>async(_,rate)=>{asked.push(rate);return {sampleRate:hz||rate,length:100,numberOfChannels:1,getChannelData:()=>new Float32Array(100)};};
 const source=await M.open(flac,{tools:T,decode:decoder()});assert.deepEqual([source.rate,source.frames,source.format,asked[0]],[96000,100,'wav16',96000]);
 await assert.rejects(M.open(flac,{tools:T,decode:decoder(48000)}),e=>e.needsConverter===true&&/sample rate/.test(e.message));
 await assert.rejects(M.open(blob('unknown bytes here'),{tools:T,decode:decoder()}),e=>e.needsConverter===true);
 const made=await M.open(blob('unknown bytes here'),{tools:T,decode:decoder(),convert:async()=>wav(10,()=>0,{rate:88200,format:'wav24'})});assert.equal(made.rate,88200);
 await assert.rejects(M.open(wav(8000*601,()=>0,{format:'wav16'}),{tools:T}),/limit is 10 minutes/);
});
test('the trim card and screen have every part the script asks for',()=>{
 const home=read('index.template.html'),template=home.match(/<template id="trim-template">.*?<\/template>/s)[0];
 assert.ok(home.includes('href="#trim"'));
 const used=new Set([...read('trim.js').matchAll(/(?:\bel\(|\bsay\()'([a-z-]+)'/g)].map(m=>m[1]));assert.ok(used.size>18,String(used.size));
 for(const name of used)assert.ok(template.includes('data-el="'+name+'"'),name);
});

test('a float file with NaN or Infinity is refused when the waveform is read',async()=>{
 for(const bad of [NaN,Infinity,-Infinity])for(const channel of [0,1]){
  // encode() refuses such samples, so they are written into the finished file.
  const bytes=new Uint8Array(await wav(70000,()=>.25,{channels:2}).arrayBuffer());new DataView(bytes.buffer).setFloat32(56+(69000*2+channel)*4,bad,true);
  await assert.rejects(R.summarize(await open(new Blob([bytes]))),/NaN or Infinity/,String(bad));
 }
});
test('NaN or Infinity is never written into a saved file',async()=>{
 for(const bad of [NaN,Infinity]){
  const bytes=new Uint8Array(await wav(1000,()=>.25).arrayBuffer());new DataView(bytes.buffer).setFloat32(56+500*4,bad,true);
  const source=await open(new Blob([bytes]));
  // Same format copies the source bytes; the other formats and the fades re-encode them.
  for(const format of ['wav32f','wav24','wav16'])await assert.rejects(E.renderSegments(source,[r(0,1000)],{format}),/NaN or Infinity/,format);
  await assert.rejects(E.renderSegments(source,[r(499,900)],{fade:4,format:'wav32f'}),/NaN or Infinity/,'inside a fade');
  assert.equal((await E.renderSegments(source,[r(0,400)],{format:'wav32f'})).frames,400,'a part without them is still fine');
 }
});
