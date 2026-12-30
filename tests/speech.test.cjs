'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const a=require('../analyzer.js'),t=require('../tools.js'),s=require('../speech.js');
function speechTests(test,assert,a,t,s){
 const wav=(arr,rate=48000,ch=1)=>t.encode({frames:arr.length/ch,sampleRate:rate,channels:ch,readAt:(i,c)=>arr[i*ch+c]},"wav32f").buffer;
 const close=(x,y,e=1e-6)=>assert.ok(Math.abs(x-y)<e,`${x} != ${y}`);
 const join=parts=>{const b=new Uint8Array(parts.reduce((n,p)=>n+p.byteLength,0));let i=0;for(const p of parts){b.set(new Uint8Array(p),i);i+=p.byteLength;}return b.buffer;};
 // Stands in for the engine: passes audio through, three frames late.
 const delayed=log=>({create(){const queue=[0,1,2].map(()=>new Float32Array(480));log.created++;return {frameLength:480,process(v){queue.push(new Float32Array(v));return queue.shift();},destroy(){log.destroyed++;}};}});
 const sine=(n,f)=>Float32Array.from({length:n},(_,i)=>.3*Math.sin(i/f));
 test('speech prepare keeps stereo at 48 kHz and processes identical channels once',()=>{const r=s.prepare(wav([.2,.4,-.6,.2],48000,2));assert.equal(r.samples.length,2);close(r.samples[0][1],-.6);close(r.samples[1][1],.2);const dual=s.prepare(wav([.2,.2,-.1,-.1],48000,2));assert.equal(dual.samples[0],dual.samples[1]);assert.equal(s.prepare(wav(new Float32Array(1600),16000)).samples[0].length,4800);});
 test('speech frame adapter removes the engine delay and preserves the partial tail',()=>{const x=sine(2777,20),log={created:0,destroyed:0},r=s.process(s.prepare(wav(x)),delayed(log)),w=a.openWav(join(r.parts));assert.equal(w.frames,x.length);assert.equal(w.sampleRate,48000);assert.equal(w.channels,1);for(let i=0;i<x.length;i++)close(w.readAt(i,0),x[i]);assert.deepEqual(log,{created:1,destroyed:1});});
 test('speech adapter gives each stereo channel its own engine state',()=>{const l=sine(1000,20),r=sine(1000,7),x=new Float32Array(2000);for(let i=0;i<1000;i++){x[2*i]=l[i];x[2*i+1]=r[i];}const log={created:0,destroyed:0},out=a.openWav(join(s.process(s.prepare(wav(x,48000,2)),delayed(log)).parts));assert.equal(out.channels,2);for(let i=0;i<1000;i++){close(out.readAt(i,0),l[i]);close(out.readAt(i,1),r[i]);}assert.deepEqual(log,{created:2,destroyed:2});});
 test('speech adapter rejects incompatible or nonfinite frames and releases the engine',()=>{const input=s.prepare(wav([.1]));let destroyed=0;const bad=output=>({create:()=>({frameLength:480,process:()=>output,destroy(){destroyed++;}})});assert.throws(()=>s.process(input,bad(new Float32Array(12))),/Incompatible speech/);assert.throws(()=>s.process(input,bad(new Float32Array(480).fill(NaN))),/Nonfinite speech/);assert.equal(destroyed,2);});
}
speechTests(test,assert,a,t,s);
