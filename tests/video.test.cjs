'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const M=require('../formats.js'),F=require('../quickflow.js'),Q=require('../quick-clean.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const sound=(codec,extra={})=>({codec,rate:48000,channels:2,duration:60,...extra});
test('the original sound is copied, not re-encoded, into a file that suits it',()=>{
 for(const [codec,ext] of [['aac','m4a'],['mp3','mp3'],['opus','opus'],['vorbis','ogg'],['alac','m4a'],['flac','flac'],['pcm_s16le','wav']]){
  const p=M.extractPlan(sound(codec),'original');assert.equal(p.ext,ext,codec);assert.ok(p.copied&&p.args.join(' ').includes('-c:a copy'),codec);assert.deepEqual(p.notes,[]);
 }
});
test('a sound type that cannot be copied is saved as WAV and says so',()=>{
 const p=M.extractPlan(sound('ac3'),'original');assert.equal(p.ext,'wav');assert.equal(p.copied,false);assert.match(p.notes[0],/ac3.*saved as WAV/);
});
test('encoding mixes surround down and picks a rate the format accepts',()=>{
 const p=M.extractPlan(sound('aac',{channels:6,rate:32000}),'mp3'),a=p.args.join(' ');
 assert.match(a,/-ac 2 /);assert.match(a,/-ar 48000 /);assert.match(a,/-c:a libmp3lame/);assert.match(p.notes[0],/mixed down/);
});
test('the video is read in place, its picture is dropped and the output is capped',()=>{
 const a=M.extractPlan(sound('aac'),'m4a').args;assert.equal(a[a.indexOf('-i')+1],'/video/in');
 for(const x of ['-vn','-sn','-dn'])assert.ok(a.includes(x));assert.equal(a[a.indexOf('-fs')+1],String(M.MAX_AUDIO));
 assert.throws(()=>M.extractPlan(sound('aac'),'exe'),/Unknown/);
});
test('a WAV that cannot fit is refused before any work',()=>{
 assert.throws(()=>M.extractPlan(sound('aac',{duration:3600}),'wav16'),/too long/);assert.ok(M.extractPlan(sound('aac',{duration:3600}),'original'));
});
test('a long or large video is accepted, one over 4 GB is not',()=>{
 assert.equal(F.problem('video',{size:2*1024**3,seconds:5400},'original',Q),'');assert.match(F.problem('video',{size:5*1024**3,seconds:60},'original',Q),/4 GB/);
});
test('videos can be picked, and the homepage sends them to the video task',()=>{
 assert.match(read('index.template.html'),/id="home-input"[^>]*accept="audio\/\*,video\/\*/);assert.match(read('quickflow.js'),/location\.hash='video'/);
 assert.match(read('media-worker.js'),/WORKERFS/);
});
test('the home-screen icons exist at the sizes they claim',()=>{
 const icons=[...JSON.parse(read('manifest.webmanifest')).icons.filter(i=>i.type==='image/png').map(i=>[i.src,Number(i.sizes.split('x')[0])]),['icon-180.png',180]];
 assert.equal(icons.length,3);
 for(const [file,size] of icons){const b=fs.readFileSync(path.join(__dirname,'..',file));assert.equal(b.toString('ascii',1,4),'PNG',file);assert.deepEqual([b.readUInt32BE(16),b.readUInt32BE(20)],[size,size],file);}
});
