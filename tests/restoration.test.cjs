'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const a=require('../analyzer.js'),t=require('../tools.js');
function restorationTests(test,assert,a,t){
 const f=(left,right=null,rate=48000)=>t.encode({frames:left.length,channels:right?2:1,sampleRate:rate,readAt:(i,c)=>c?right[i]:left[i]},"wav32f").buffer;
 const close=(x,y,e=1e-6)=>assert.ok(Math.abs(x-y)<e,`${x} != ${y}`);
 const samples=b=>a.openWav(b);
 test("center reduction eliminates identical stereo channels",()=>{const r=t.restore(f([.1,-.25,.5],[.1,-.25,.5]));const w=samples(r.outputs[0].buffer);for(let i=0;i<3;i++)for(let c=0;c<2;c++)close(w.readAt(i,c),0);});
 test("center reduction preserves opposite-polarity sides",()=>{const r=t.restore(f([.1,-.25,.5],[-.1,.25,-.5]));const w=samples(r.outputs[0].buffer);close(w.readAt(2,0),.5);close(w.readAt(2,1),-.5);});
 test("mid and side reconstruct stereo input",()=>{const l=[.1,.2,-.5],r=[.3,-.5,.9],o=t.restore(f(l,r),{mode:"mid-side"}).outputs,m=samples(o[0].buffer),s=samples(o[1].buffer);for(let i=0;i<3;i++){close(m.readAt(i,0)+s.readAt(i,0),l[i]);close(m.readAt(i,1)+s.readAt(i,1),r[i]);}});
 test("center-only output is dual mono",()=>{const w=samples(t.restore(f([.8],[-.2]),{mode:"center-only"}).outputs[0].buffer);close(w.readAt(0,0),.3);close(w.readAt(0,1),.3);});
 test("mono stereo-matrix processing rejected",()=>assert.throws(()=>t.restore(f([.1])),/stereo WAV/));
 const n=8192,rate=8192,x=Array.from({length:n},(_,i)=>.1*Math.sin(2*Math.PI*512*i/rate)+(i>=2048?.3*Math.sin(2*Math.PI*1024*i/rate):0));
 test("zero denoise strength reconstructs edges and every sample",()=>{const r=t.restore(f(x,null,rate),{mode:"denoise",amount:0,noiseEnd:.25}),w=samples(r.outputs[0].buffer);assert.equal(w.frames,n);for(let i=0;i<n;i++)close(w.readAt(i,0),x[i]);});
 test("noise reference reduces a stationary tone and preserves wanted tone",()=>{const r=t.restore(f(x,null,rate),{mode:"denoise",noiseEnd:.25,maxReductionDb:30}),w=samples(r.outputs[0].buffer);let p=0,q=0;for(let i=4096;i<7168;i++){p+=w.readAt(i,0)*Math.sin(2*Math.PI*512*i/rate);q+=w.readAt(i,0)*Math.sin(2*Math.PI*1024*i/rate);}assert.ok(Math.abs(p)<.1*3072/2*.4);assert.ok(Math.abs(q)>.3*3072/2*.85);});
 test("noise residual and cleaned signal reconstruct source",()=>{const r=t.restore(f(x,null,rate),{mode:"denoise",noiseEnd:.25}),a=samples(r.outputs[0].buffer),b=samples(r.outputs[1].buffer);for(let i=0;i<n;i++)close(a.readAt(i,0)+b.readAt(i,0),x[i]);});
 test("invalid noise region and too-short reference rejected",()=>{const b=f(x,null,rate);assert.throws(()=>t.restore(b,{mode:"denoise",noiseEnd:2}),/noise-only region/);assert.throws(()=>t.restore(b,{mode:"denoise",noiseEnd:.01}),/1024 samples/);});
}
restorationTests(test,assert,a,t);
