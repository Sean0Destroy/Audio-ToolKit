'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const a=require('../analyzer.js'),t=require('../tools.js'),s=require('../studio.js');
function tests(test,assert,a,t,s){
 const wav=(arr,rate=48000,ch=1)=>t.encode({frames:arr.length/ch,sampleRate:rate,channels:ch,readAt:(i,c)=>arr[i*ch+c]},"wav32f").buffer;
 const close=(x,y,e=1e-6)=>assert.ok(Math.abs(x-y)<e,`${x} != ${y}`);
 test("zero-strength multi-stage chain preserves frame count and audio",()=>{const b=wav([.1,.2,-.1,.4]),r=s.chain(b,[{mode:'dehum',amount:0},{mode:'dialogue',amount:0}]),w=a.openWav(r.buffer);assert.equal(r.stages.length,2);assert.equal(w.frames,4);close(w.readAt(2,0),-.1);});
 test("stage order and results match explicit engine calls",()=>{const b=wav(Array.from({length:4000},(_,i)=>.2*Math.sin(i/10))),stages=[{mode:'dialogue',amount:.4},{mode:'deess',amount:.7}],r=s.chain(b,stages),manual=t.repair(t.repair(b,stages[0]).outputs[0].buffer,stages[1]).outputs[0].buffer;assert.deepEqual(Array.from(new Uint8Array(r.buffer)),Array.from(new Uint8Array(manual)));assert.equal(r.stages[1].settings.mode,'deess');});
 test("chain rejects unexpected modes and nonfinite settings",()=>{assert.throws(()=>s.validateChain([]),/1–8/);assert.throws(()=>s.validateChain([{mode:'mid-side',amount:1}]),/Invalid repair stage/);assert.throws(()=>s.validateChain([{mode:'dehum',amount:1,q:NaN}]),/Invalid stage/);});
 test("automatic scan detects mains tone without applying repairs",()=>{const b=wav(Array.from({length:48000},(_,i)=>.04*Math.sin(2*Math.PI*60*i/48000)+.1*Math.sin(2*Math.PI*1000*i/48000))),r=s.analyzeRepair(b);assert.ok(r.suggested.some(x=>x.mode==='dehum'&&x.mainsHz===60));assert.ok(!('buffer' in r));});
 test("scan detects plateaus and isolated spikes; silence has no suggestion",()=>{const r=s.analyzeRepair(wav([0,.1,.1,1,1,1,.1,.1,0,0,.7,0,0]));assert.ok(r.plateauCandidates>0);assert.ok(r.clickCandidates>0);assert.equal(s.analyzeRepair(wav(Array(64).fill(0))).suggested.length,0);});
 const tr=(buffer,gainDb=0,pan=0,mute=false,solo=false)=>({buffer,gainDb,pan,mute,solo});
 test("stereo center unity and solo excludes other tracks",()=>{const b=wav([.2,.3,.4,.5],48000,2),r=s.mixer([tr(b,0,0,false,true),tr(b)],{format:'float32',headroomDb:0}),w=a.openWav(r.buffer);assert.equal(r.activeTracks,1);close(w.readAt(1,0),.4);close(w.readAt(1,1),.5);});
 test("mono equal-power hard pan and mute",()=>{const b=wav([.25,-.5]),r=s.mixer([tr(b,0,-1),tr(b,0,0,true)],{format:'pcm24',headroomDb:0}),w=a.openWav(r.buffer);close(w.readAt(0,0),.25);close(w.readAt(0,1),0);});
 test("mixer headroom protection scales summed peaks; silence valid",()=>{const b=wav([.8,.8],48000,2),r=s.mixer([tr(b),tr(b)],{format:'float32',headroomDb:-1}),w=a.openWav(r.buffer);close(w.readAt(0,0),10**(-1/20));assert.ok(r.appliedGainDb<0);const z=s.mixer([tr(b,0,0,true)],{format:'pcm16'});assert.equal(a.openWav(z.buffer).readAt(0,0),0);});
 test("mixer rejects unaligned stems",()=>assert.throws(()=>s.mixer([tr(wav([.1])),tr(wav([.1,.2]))]),/identical sample rate and frame count/));
 test("mixer normalization optional, quieter mix remains unchanged by default",()=>{const b=wav([.1,.1],48000,2),r=s.mixer([tr(b)],{format:'float32'}),n=s.mixer([tr(b)],{format:'float32',normalize:true});close(a.openWav(r.buffer).readAt(0,0),.1);close(a.openWav(n.buffer).readAt(0,0),10**(-1/20));});
}
tests(test,assert,a,t,s);

// A side that is left out takes the repair's own default, so the pair is checked against that.
test('a half-filled range that cannot work is refused when the preset loads',()=>{
 const s=require('../studio.js'),one=(mode,extra)=>()=>s.validateChain([{mode,amount:1,...extra}]);
 for(const [mode,extra] of [['denoise',{noiseStart:5}],['denoise',{noiseEnd:0}],['spectral-region',{bandLow:10000}],['spectral-region',{bandHigh:200}]])assert.throws(one(mode,extra),/Invalid stage range/,mode+' '+JSON.stringify(extra));
 for(const [mode,extra] of [['denoise',{noiseStart:.2}],['denoise',{noiseEnd:2}],['spectral-region',{start:3}],['spectral-region',{bandLow:100}],['spectral-region',{bandHigh:8000}],['declick',{}]])assert.doesNotThrow(one(mode,extra),mode+' '+JSON.stringify(extra));
});
