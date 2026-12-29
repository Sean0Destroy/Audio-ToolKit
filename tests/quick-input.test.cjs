'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),Q=require('../quick-clean.js'),T=require('../tools.js'),A=require('../analyzer.js');
function tests(test,assert,Q,T,A){
 const asFile=(buffer,name='fixture.wav')=>({name,size:buffer.byteLength,slice:(a,b)=>({arrayBuffer:async()=>buffer.slice(a,b)}),arrayBuffer:async()=>buffer});
 const wav=T.encode({sampleRate:48000,frames:8,channels:1,readAt:i=>i*.01},'wav32f').buffer;
 const mp3=asFile(Uint8Array.from([73,68,51,4,0,0,0,0,0,0,255,251,1,2,3,4]).buffer,'fixture.mp3');
 const decoded={numberOfChannels:1,length:8,sampleRate:48000,getChannelData:()=>Float32Array.from({length:8},(_,i)=>i*.01)};
 test('RIFF WAV is passed directly, no browser decode or copy',async()=>{const source=asFile(wav);const r=await Q.prepareInput(source,{decode:()=>{throw Error('Must not decode WAV');}});assert.equal(r.source,source);assert.equal(r.converted,false);});
 test('non-WAV source decodes to 48 kHz float WAV with original channels',async()=>{let count=0;const r=await Q.prepareInput(mp3,{decode:async()=>decoded,encode:T.encode,onDecode:()=>count++});assert.equal(count,1);assert.equal(r.converted,true);const w=A.openWav(r.buffer);assert.equal(w.sampleRate,48000);assert.equal(w.frames,8);assert.equal(w.channels,1);assert.ok(Math.abs(w.readAt(7,0)-.07)<1e-6);});
 test('unsupported format gives actionable error',async()=>{await assert.rejects(()=>Q.prepareInput(mp3,{decode:async()=>{throw Error('bad codec');},encode:T.encode}),/Format Lab/);await assert.rejects(()=>Q.prepareInput(mp3,{}),/Native audio decoding/);});
 test('decoded surround and oversized input are rejected',async()=>{await assert.rejects(()=>Q.prepareInput(mp3,{decode:async()=>({...decoded,numberOfChannels:6}),encode:T.encode}),/mono\/stereo/);await assert.rejects(()=>Q.prepareInput(mp3,{decode:async()=>({...decoded,length:15000001}),encode:T.encode}),/15 million/);await assert.rejects(()=>Q.prepareInput({...mp3,size:33*1048576},{decode:async()=>decoded,encode:T.encode}),/32 MiB/);await assert.rejects(()=>Q.prepareInput(mp3,{limit:12}),/size limit/);});
 test('native float conversion respects output limit',async()=>{await assert.rejects(()=>Q.prepareInput(mp3,{limit:32,decode:async()=>decoded,encode:T.encode}),/Decoded WAV exceeds/);});
}
tests(test,assert,Q,T,A);
