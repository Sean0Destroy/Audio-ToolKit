'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const a=require('../analyzer.js'),t=require('../tools.js'),s=require('../speech.js');
function speechTests(test,assert,a,t,s){
 const wav=(arr,rate=16000,ch=1)=>t.encode({frames:arr.length/ch,sampleRate:rate,channels:ch,readAt:(i,c)=>arr[i*ch+c]},"wav32f").buffer;
 const close=(x,y,e=1e-6)=>assert.ok(Math.abs(x-y)<e,`${x} != ${y}`);
 test('speech prepare explicitly downmixes and retains 16 kHz',()=>{const r=s.prepare(wav([.2,.4,-.6,.2],16000,2));assert.equal(r.samples.length,2);close(r.samples[0],.3);close(r.samples[1],-.2);});
 test('speech frame adapter flushes one hop and preserves partial tail',()=>{const x=Float32Array.from({length:777},(_,i)=>.3*Math.sin(i/20)),input=s.prepare(wav(x));let previous=new Float32Array(256),calls=0;const r=s.process(input,{process(v){calls++;const y=previous;previous=new Float32Array(v);return y;}}),w=a.openWav(r.buffer);assert.equal(calls,5);assert.equal(w.frames,x.length);assert.equal(w.sampleRate,16000);for(let i=0;i<x.length;i++)close(w.readAt(i,0),x[i]);});
 test('speech adapter rejects incompatible or nonfinite frames',()=>{const input=s.prepare(wav([.1]));assert.throws(()=>s.process(input,{process(){return new Float32Array(12);}}),/Incompatible speech/);assert.throws(()=>s.process(input,{process(){return new Float32Array(256).fill(NaN);}}),/Nonfinite speech/);});
}
speechTests(test,assert,a,t,s);
