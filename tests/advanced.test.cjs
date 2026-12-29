'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {analyze}=require('../analyzer.js');
function fixture(samples,{bits=16,format=1,channels=1,rate=48000}={}){
  const width=bits/8, len=samples.length*width, b=new ArrayBuffer(44+len+len%2),d=new DataView(b);
  const word=(p,s)=>{for(let i=0;i<s.length;i++)d.setUint8(p+i,s.charCodeAt(i));};
  word(0,'RIFF');d.setUint32(4,b.byteLength-8,true);word(8,'WAVE');word(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,format,true);d.setUint16(22,channels,true);d.setUint32(24,rate,true);d.setUint32(28,rate*width*channels,true);d.setUint16(32,width*channels,true);d.setUint16(34,bits,true);word(36,'data');d.setUint32(40,len,true);
  for(let i=0,p=44;i<samples.length;i++,p+=width){const v=samples[i];if(format===3)d.setFloat32(p,v,true);else if(bits===8)d.setUint8(p,v+128);else if(bits===16)d.setInt16(p,v,true);else if(bits===24){d.setUint8(p,v);d.setUint8(p+1,v>>8);d.setUint8(p+2,v>>16);}else d.setInt32(p,v,true);}
  return b;
}
function advancedTests(test,assert,analyze){
  const close=(a,b,e=1e-5)=>assert.ok(a!==null&&Number.isFinite(a)&&Math.abs(a-b)<e,`${a} != ${b}`);
  const n=8192,rate=48000,tone=(k,amp=.5,len=n)=>Array.from({length:len},(_,i)=>amp*Math.sin(2*Math.PI*k*i/n));
  const wav=(s,channels=1,sr=rate)=>fixture(s,{bits:32,format:3,channels,rate:sr});
  test('bin-centered sine: FFT frequency and coherent amplitude',()=>{const r=analyze(wav(tone(128)));assert.equal(r.spectrum.fftSize,n);close(r.spectrum.average.dominantHz,750);close(r.spectrum.average.peakBinDbfs,20*Math.log10(.5),.001);});
  test('stereo mean power retains anti-phase content',()=>{const x=tone(128),r=analyze(wav(x.flatMap(v=>[v,-v]),2));close(r.correlation,-1);assert.equal(r.monoFoldDownSilent,true);close(r.spectrum.average.peakBinDbfs,20*Math.log10(.5),.001);});
  test('one silent stereo channel lowers mean spectral power 3 dB',()=>{const x=tone(128),r=analyze(wav(x.flatMap(v=>[v,0]),2));close(r.spectrum.average.peakBinDbfs,20*Math.log10(.5)-10*Math.log10(2),.001);assert.equal(r.spectrum.perChannel[1].dominantHz,null);});
  test('constant DC is removed from FFT but reported as DC',()=>{const r=analyze(wav(Array(n).fill(.125)));assert.equal(r.spectrum.average.dominantHz,null);assert.equal(r.spectrum.average.peakBinDbfs,null);assert.ok(r.diagnostics.channels[0].flags.some(x=>x.includes('DC offset')));});
  test('silence has null amplitude and headroom, not nonfinite JSON',()=>{const r=analyze(wav(Array(n).fill(0)));assert.ok(r.spectrum.average.binDbfs.every(x=>x===null));assert.equal(r.diagnostics.channels[0].headroomDb,null);assert.equal(r.diagnostics.channels[0].quietSectionRmsDbfs,null);assert.equal(r.diagnostics.channels[0].flags[0],'Digital silence');});
  test('short clip keeps legacy metrics and marks spectrum unavailable',()=>{const r=analyze(wav([.25,-.25]));assert.equal(r.spectrum,null);assert.equal(r.diagnostics.sectionCount,1);assert.equal(r.diagnostics.coveredFrames,2);});
  test('relative energy for 6 kHz tone and normalization',()=>{const r=analyze(wav(tone(1024))),b=r.spectrum.average.bands;assert.ok(b.find(x=>x.name==='Presence').percent>99.99);close(b.reduce((s,x)=>s+(x.percent??0),0),100,1e-8);});
  test('FFT window sampling is capped at 16',()=>{const r=analyze(wav(tone(128,.2,n*20)));assert.equal(r.spectrum.windowCount,16);close(r.spectrum.average.dominantHz,750);});
  test('float overs are reported with negative sample headroom',()=>{const r=analyze(wav([1.25,-1.5,.1]));close(r.diagnostics.channels[0].headroomDb,-20*Math.log10(1.5),.00001);assert.ok(r.diagnostics.channels[0].flags.includes('Full-scale samples'));});
  test('nearest-rank section percentiles match known levels',()=>{const x=Array.from({length:500},(_,i)=>i<50?.01:.1),r=analyze(wav(x,1,1000)),d=r.diagnostics.channels[0];assert.equal(r.diagnostics.sectionFrames,50);assert.equal(r.diagnostics.sectionCount,10);close(d.quietSectionRmsDbfs,-40,.0001);close(d.loudSectionRmsDbfs,-20,.0001);close(d.sectionSpreadDb,20,.0001);});
  test('incomplete final section is excluded explicitly',()=>{const r=analyze(wav(Array(123).fill(.125),1,1000));assert.equal(r.diagnostics.sectionCount,2);assert.equal(r.diagnostics.coveredFrames,100);assert.equal(r.diagnostics.omittedTailFrames,23);});
  test('sine crest factor is 3.0103 dB',()=>{const r=analyze(wav(tone(128)));close(r.diagnostics.channels[0].crestFactorDb,10*Math.log10(2),.001);});
  test('above-Nyquist bands are unavailable, not zero energy',()=>{const r=analyze(wav(tone(128),1,1000));const b=r.spectrum.average.bands.find(x=>x.name==='Air');assert.equal(b.available,false);assert.equal(b.percent,null);});
  test('RMS section memory is bounded',()=>{const r=analyze(wav(Array(10241).fill(.125),1,1));assert.ok(r.diagnostics.sectionCount<=2048);assert.equal(r.diagnostics.coveredFrames+r.diagnostics.omittedTailFrames,r.frames);});
  test('two equally loud tones split energy between bands',()=>{const x=tone(32,.2),y=tone(512,.2),r=analyze(wav(x.map((v,i)=>v+y[i]))),b=r.spectrum.average.bands;close(b.find(v=>v.name==='Bass').percent,50,.01);close(b.find(v=>v.name==='Upper mid').percent,50,.01);});
  test('analysis is deterministic on identical buffers',()=>{const b=wav(tone(33,.4,4096));assert.deepEqual(analyze(b),analyze(b));});
  test('Nyquist magnitude receives no one-sided doubling',()=>{const r=analyze(wav(Array.from({length:n},(_,i)=>i%2?.5:-.5)));close(r.spectrum.average.dominantHz,rate/2);close(r.spectrum.average.peakBinDbfs,20*Math.log10(.5),.001);});
  test('stereo warnings and short-section caveat remain distinct',()=>{const r=analyze(wav([.2,-.2,-.2,.2],2));assert.ok(r.diagnostics.flags.some(x=>x.includes('cancels')));assert.ok(r.diagnostics.flags.some(x=>x.includes('Fewer than five')));});
  test('float maximum stays finite across new measurements',()=>{const r=analyze(wav(Array.from({length:64},(_,i)=>i%2?3e38:-3e38)));assert.ok(Number.isFinite(r.spectrum.average.peakBinDbfs));assert.ok(Number.isFinite(r.diagnostics.channels[0].crestFactorDb));});
  test('DC and low-level checks are channel-specific',()=>{const r=analyze(wav(Array.from({length:64},()=>[.02,0]).flat(),2));assert.ok(r.diagnostics.channels[0].flags.some(x=>x.includes('DC offset')));assert.deepEqual(r.diagnostics.channels[1].flags,['Digital silence']);});
}
advancedTests(test,assert,analyze);
