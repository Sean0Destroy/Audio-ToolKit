'use strict';
// Reproducible test of the exact planned command vectors with a locally installed native FFmpeg.
// This is not a WebAssembly or neural-model test.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process'),F=require('../formats.js'),T=require('../tools.js'),A=require('../analyzer.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tl-codec-test-'));
const fix=x=>x.startsWith('/tl-')?path.join(dir,x.slice(1)):x;
function run(name,args){const r=spawnSync(name,args.map(fix),{encoding:'utf8',timeout:30000});if(r.error||r.status!==0)throw Error(String(r.error||r.stderr));}
function probe(file){run('ffprobe',F.probeArgs(file));return F.probeSummary(JSON.parse(fs.readFileSync(fix('/tl-probe.json'),'utf8')));}
let failed=0;
try{
 const source=T.encode({frames:48000,channels:2,sampleRate:48000,readAt:(i,c)=>.2*Math.sin(2*Math.PI*(c?601:997)*i/48000)},'wav32f').buffer;
 for(const profile of Object.keys(F.profiles)){
  try{
   fs.writeFileSync(fix('/tl-input'),Buffer.from(source));const p=F.plan(probe('/tl-input'),{profile});run('ffmpeg',p.args);const actual=probe('/tl-output');F.checkOutput(actual,p,fs.statSync(fix('/tl-output')).size);
   run('ffmpeg',['-v','error','-y','-protocol_whitelist','file','-i','/tl-output','-map','0:a:0','-c:a','pcm_f32le','-f','wav','/tl-decoded']);const b=fs.readFileSync(fix('/tl-decoded')),w=A.openWav(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));let sq=0;for(let i=0;i<w.frames;i++)for(let c=0;c<w.channels;c++){const v=w.readAt(i,c);if(!Number.isFinite(v))throw Error('Nonfinite sample');sq+=v*v;}const rms=Math.sqrt(sq/(w.frames*w.channels));if(w.sampleRate!==48000||w.channels!==2||Math.abs(w.frames/48000-1)>.15||rms<.05||rms>.4)throw Error('Roundtrip shape/level mismatch');console.log('PASS',profile,actual.codec);
  }catch(err){failed++;console.error('NOT VERIFIED',profile,err.message);}
 }
}finally{fs.rmSync(dir,{recursive:true,force:true});}process.exitCode=failed?1:0;
