'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const a=require('../analyzer.js'),t=require('../tools.js'),e=require('../editor.js');
function tests(test,assert,a,t,e){
 const wav=(x,rate=8000,ch=1)=>t.encode({frames:x.length/ch,channels:ch,sampleRate:rate,readAt:(i,c)=>x[i*ch+c]},'wav32f').buffer;
 const read=b=>{const w=a.openWav(b);return Array.from({length:w.frames},(_,i)=>w.readAt(i,0));};
 const close=(x,y,tol=1e-6)=>assert.ok(Math.abs(x-y)<tol,`${x} != ${y}`);
 test('trim, cut and reverse follow the evolving sample timeline',()=>{const b=wav([0,.125,.25,.375,.5,.625,.75,.875]),r=e.render(b,[{kind:'trim',start:1,end:7},{kind:'cut',start:1,end:3},{kind:'reverse',start:0,end:4}]);assert.equal(r.frames,4);assert.deepEqual(read(r.buffer),[.75,.625,.5,.125]);assert.equal(a.openWav(b).frames,8);});
 test('cut crossfade uses adjacent samples and exact frame count',()=>{const r=e.render(wav([0,.5,.5,0,0,-.5,-.5,0]),[{kind:'cut',start:3,end:5,crossfade:2}]);assert.equal(r.frames,4);assert.deepEqual(read(r.buffer),[0,.25,-.25,0]);});
 test('fade endpoints and unselected material preserved',()=>{const r=read(e.render(wav(Array(8).fill(.5)),[{kind:'fade-in',start:1,end:4},{kind:'fade-out',start:4,end:7}]).buffer);assert.deepEqual(r,[.5,0,.25,.5,.5,.25,0,.5]);});
 test('gain and silence affect selected frames only',()=>{const r=read(e.render(wav([.1,.2,.3,.4]),[{kind:'gain',start:0,end:2,db:6.020599913279624},{kind:'silence',start:2,end:3}]).buffer);[.2,.4,0,.4].forEach((v,i)=>close(r[i],v));});
 test('reject invalid recipe and whole-file cut',()=>{assert.throws(()=>e.validate([{kind:'cut',start:0,end:8}],8,8000),/entire/);assert.throws(()=>e.validate([{kind:'gain',start:1,end:2,db:100}],8,8000),/Gain/);assert.throws(()=>e.validate([{kind:'trim',start:1,end:6},{kind:'reverse',start:0,end:8}],8,8000),/Invalid edit range/);});
 test('history redo is discarded after branching',()=>{const h=e.history([]);h.push([1]);h.push([2]);assert.deepEqual(h.undo(),[1]);h.push([3]);assert.equal(h.canRedo,false);const r=h.current;r.push(4);assert.deepEqual(h.current,[3]);});
 test('SRC preserves DC and output duration',()=>{const r=e.resample(new Float32Array(800).fill(.25),8000,48000);assert.equal(r.length,4800);for(let i=0;i<r.length;i+=13)close(r[i],.25,1e-6);});
 test('SRC rejects above-Nyquist tone on downsampling',()=>{const x=Float32Array.from({length:9600},(_,i)=>.5*Math.sin(2*Math.PI*30000*i/96000)),y=e.resample(x,96000,44100);let s=0;for(let i=100;i<y.length-100;i++)s+=y[i]**2;assert.ok(Math.sqrt(s/(y.length-200))<.02);});
 test('export selection retains channel count and target rate',()=>{const r=e.exportWav(wav([.1,.2,.3,.4,.5,.6],8000,2),{start:1,end:3,rate:16000,format:'wav24'}),w=a.openWav(r.buffer);assert.equal(w.frames,4);assert.equal(w.channels,2);assert.equal(w.sampleRate,16000);assert.equal(w.bits,24);});
 test('seeded TPDF is deterministic and is disabled for float',()=>{const b=wav(Array(128).fill(0)),o={format:'wav16',dither:true,seed:7},x=e.exportWav(b,o),y=e.exportWav(b,o);assert.deepEqual(Array.from(new Uint8Array(x.buffer)),Array.from(new Uint8Array(y.buffer)));assert.ok(read(x.buffer).some(v=>v!==0));assert.equal(e.exportWav(b,{format:'wav32f',dither:true}).dither,false);});
 test('project stores source fingerprint and sample-exact recipe',()=>{const p=e.project({name:'source.wav',sha256:'a'.repeat(64),frames:8,rate:8000,channels:1},[{kind:'trim',start:1,end:4}]);assert.equal(p.ops[0].end,4);assert.throws(()=>e.project({...p.source,sha256:'invalid'},[]),/Invalid project/);});
}
tests(test,assert,a,t,e);
