'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const t=require('../tools.js');
function benchTests(test,assert,t){
 const approx=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
 test("browser benchmark reports accurate injected clock durations",()=>{const times=[0,.5,1,4,5,5.25],r=t.browserBench({block:128,rate:48000,calls:3,warmup:2,workload:"gain"},()=>times.shift());approx(r.mean_ms,3.75/3);assert.equal(r.median_ms,.5);assert.equal(r.p95_ms,3);assert.equal(r.calls_over_budget,1);assert.equal(r.zero_duration_calls,0);assert.ok(r.output_checksum>0);});
 test("all three workloads produce deterministic finite checksums",()=>{for(const workload of ["gain","biquad","fft"]){const options={workload,channels:2,block:64,calls:4,warmup:2},a=t.browserBench(options,()=>0),b=t.browserBench(options,()=>0);assert.ok(Number.isFinite(a.output_checksum)&&a.output_checksum>0);assert.equal(a.output_checksum,b.output_checksum);assert.equal(a.zero_duration_calls,4);}});
 test("browser benchmark validation rejects invalid settings",()=>{for(const o of [{calls:0},{calls:1001},{block:100},{channels:3},{workload:"native"},{warmup:-1}])assert.throws(()=>t.browserBench(o,()=>0),/Invalid browser/);});
 test("nonmonotonic timer is rejected",()=>{let i=0;assert.throws(()=>t.browserBench({calls:1,warmup:0},()=>1-i++),/Invalid benchmark clock/);});
 const report={plugin:"Example.vst3",sample_rate:48000,block_size:128,channels:2,calls:10,warmup_calls:2,budget_ms:128/48,mean_ms:.2,median_ms:.15,p95_ms:.4,p99_ms:.5,max_ms:.5,mean_budget_percent:7.5,p95_budget_percent:15,calls_over_budget:0,input_frames:1280,output_frames:1280,nonfinite_output_calls:0};
 test("native report import whitelists fields and preserves data as text",()=>{const r=t.readBenchReport({...report,plugin:"<example>",internalPath:"do not retain"});assert.equal(r.kind,"imported-native-report");assert.equal(r.plugin,"<example>");assert.equal(r.input_frames,1280);assert.ok(!("internalPath" in r));});
 test("native import rejects browser results, malformed and inconsistent reports",()=>{for(const r of [null,[],{}, {...report,p95_ms:"0.4"},{...report,calls_over_budget:11},{...report,p99_ms:9}])assert.throws(()=>t.readBenchReport(r),/Expected|Invalid|Inconsistent/);});
}
benchTests(test,assert,t);

test('an imported report cannot carry hidden characters into the plug-in name',()=>{
 const t=require('../tools.js'),base={sample_rate:48000,block_size:480,channels:2,calls:10,warmup_calls:1,budget_ms:10,mean_ms:1,median_ms:1,p95_ms:2,p99_ms:2,max_ms:3,mean_budget_percent:10,p95_budget_percent:20,calls_over_budget:0,input_frames:4800,output_frames:4800,nonfinite_output_calls:0};
 assert.equal(t.readBenchReport({...base,plugin:'Good\u202egnp.\u0007vst3'}).plugin,'Goodgnp.vst3');
});
